"""大模型调用层。

三件事：
  1. 统一出口：所有地方都只调 chat() / chat_json()，换模型只改这里。
  2. 断网保命：LLM_MOCK=1 或没配 key 时，用规则生成结果，整条链路照样能演示。
  3. 省钱：同样的 prompt 走内存缓存，开发时反复调试不会重复计费。
"""
from __future__ import annotations

import hashlib
import json
import re
import time

import httpx

from .. import config

_cache: dict[str, str] = {}


# ---------------------------------------------------------------- 出口
def chat(
    system: str,
    user: str,
    *,
    json_mode: bool = False,
    temperature: float | None = None,
    max_tokens: int = 2000,
) -> str:
    key = hashlib.sha256(
        f"{system}\x00{user}\x00{json_mode}".encode("utf-8")
    ).hexdigest()
    if key in _cache:
        return _cache[key]

    if config.LLM_MOCK or not config.DASHSCOPE_API_KEY:
        result = _mock(system, user, json_mode)
    else:
        result = _call_api(system, user, json_mode, temperature, max_tokens)

    _cache[key] = result
    return result


def chat_json(system: str, user: str, **kwargs) -> dict:
    """要求模型返回 JSON，并做一次容错修复（模型偶尔会包一层 ```json）。"""
    raw = chat(system, user, json_mode=True, **kwargs)
    return loads_json(raw)


def loads_json(raw: str) -> dict:
    text = (raw or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        pass
    # 从一堆废话里抠出第一个完整的 {...}
    start = text.find("{")
    end = text.rfind("}")
    if start >= 0 and end > start:
        try:
            return json.loads(text[start : end + 1])
        except json.JSONDecodeError:
            pass
    return {}


# ---------------------------------------------------------------- 真实调用
def _call_api(system, user, json_mode, temperature, max_tokens) -> str:
    url = f"{config.DASHSCOPE_BASE_URL.rstrip('/')}/chat/completions"
    headers = {
        "Authorization": f"Bearer {config.DASHSCOPE_API_KEY}",
        "Content-Type": "application/json",
    }
    payload = {
        "model": config.LLM_MODEL,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user},
        ],
        "temperature": config.LLM_TEMPERATURE if temperature is None else temperature,
        "max_tokens": max_tokens,
    }
    if json_mode:
        payload["response_format"] = {"type": "json_object"}

    last_error = ""
    for attempt in range(3):
        try:
            with httpx.Client(timeout=config.LLM_TIMEOUT) as client:
                resp = client.post(url, headers=headers, json=payload)
            if resp.status_code == 200:
                data = resp.json()
                return data["choices"][0]["message"]["content"] or ""
            # 某些模型不支持 response_format，去掉再来一次
            if resp.status_code == 400 and "response_format" in payload:
                payload.pop("response_format", None)
                continue
            last_error = f"HTTP {resp.status_code}: {resp.text[:200]}"
            if resp.status_code in (429, 500, 502, 503):
                time.sleep(2**attempt)
                continue
            break
        except httpx.HTTPError as exc:  # 超时 / 断网
            last_error = str(exc)
            time.sleep(2**attempt)

    # 调用失败也不让整个任务挂掉：退化为规则结果，并在日志里留痕
    print(f"[llm] 调用失败，已降级为本地生成：{last_error}", flush=True)
    return _mock(system, user, json_mode)


# ---------------------------------------------------------------- 本地生成（演示兜底）
DATE_RE = re.compile(
    r"(20\d{2})\s*年\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*日)?"
    r"|(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})"
)

SPLIT_RE = re.compile(r"[。！？；\n]+")


def _mock(system: str, user: str, json_mode: bool) -> str:
    if "关键词" in system:
        return json.dumps({"keywords": _mock_keywords(user)}, ensure_ascii=False)
    if "抽取" in system or "事件" in system and json_mode:
        return json.dumps({"events": _mock_events(user)}, ensure_ascii=False)
    if "摘要" in system:
        return _mock_summary(user)
    if "报告" in system or "章节" in system:
        return _mock_paragraph(user)
    return "（本地生成内容，未调用大模型）"


def _mock_keywords(user: str) -> list[str]:
    import jieba

    body = user.split("问题：")[-1]
    stop = {
        "的", "了", "是", "在", "和", "与", "有", "什么", "如何", "哪些", "这个", "那个",
        "事件", "经过", "原因", "结果", "情况", "起因", "这起", "一下",
    }
    picked = [w for w in jieba.cut(body) if len(w) >= 2 and w.strip() and w not in stop]
    return list(dict.fromkeys(picked))[:6] or ["事件"]


def _mock_events(user: str) -> list[dict]:
    """从【文档片段】里按句子切，带日期的句子各成一条事件。

    只认带日期的句子：本地生成没有语义判断能力，宁少勿滥，
    否则时间线上会混进标题行，看起来像没做完。
    """
    match = re.search(r"【文档片段】\n?(.+?)\n?【片段结束】", user, re.S)
    text = match.group(1) if match else user
    sentences = [s.strip() for s in SPLIT_RE.split(text) if len(s.strip()) >= 12]

    dated = [(s, DATE_RE.search(s)) for s in sentences]
    dated = [(s, m) for s, m in dated if m]
    if not dated:
        dated = [(sentences[0], None)] if sentences else []

    events = []
    for sent, date in dated[:4]:
        # 去掉句首的时间，再取第一个逗号前的部分当标题，避免标题变成"2024年2月10日"
        head = DATE_RE.sub("", sent, count=1).lstrip("，,、。 　")
        head = re.split(r"[，,]", head)[0].strip()
        title = (head if 6 <= len(head) <= 30 else re.sub(r"\s+", "", sent)[:24])[:30]
        events.append(
            {
                "event_title": title,
                "event_text": sent[:200],
                "event_type": "进展",
                "actors": [],
                "location": "",
                "time_text": date.group(0) if date else "",
                "time_normalized": _normalize(date) if date else None,
                "time_precision": (
                    "day" if date and date.group(3) else ("month" if date else "unknown")
                ),
                "quote": sent[:120],
                "importance": 4 if date else 3,
            }
        )
    return events


def _normalize(match: re.Match) -> str:
    if match.group(1):
        y, m, d = match.group(1), match.group(2), match.group(3)
        return f"{y}-{int(m):02d}-{int(d):02d}" if d else f"{y}-{int(m):02d}"
    y, m, d = match.group(4), match.group(5), match.group(6)
    return f"{y}-{int(m):02d}-{int(d):02d}"


def _mock_summary(user: str) -> str:
    titles = re.findall(r"^\d+\.\s*(.+)$", user, re.M)
    cleaned = []
    for line in titles:
        parts = [p.strip() for p in line.split("｜")]
        if len(parts) >= 2:
            cleaned.append(parts[1])
        elif line.strip():
            cleaned.append(line.strip()[:24])
    if not cleaned:
        return "本组材料记录了一条事件的完整经过，可结合时间线节点逐条查看。"
    return (
        f"从材料看，事件共有 {len(cleaned)} 个关键节点，依次为："
        + "、".join(cleaned[:6])
        + "。整体呈现由起因到处置的推进过程，其中带明确日期的节点可作为时间线主干。"
    )


def _mock_paragraph(user: str) -> str:
    return (
        "根据已抽取的事件节点，可以看出一条较为清晰的因果链：早期以相关方的表态与初步反应为主，"
        "中期出现关键动作（调查、公告或处置），后期进入结果落地阶段。"
        "以上判断均基于材料中已抽取的事件，未引入材料之外的信息。"
    )
