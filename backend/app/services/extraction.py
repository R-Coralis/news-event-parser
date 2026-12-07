"""事件抽取：把段落变成结构化事件。

三条纪律，直接对应答辩时会被问到的点：
  1. 只认"原文逐字摘抄"（quote）：既防模型编造，又支撑溯源高亮。
  2. 偏移由后端算，不问模型：模型数不准字符位置，让它只抄句子，程序反查。
  3. 时间三级归一：模型给规范化值 → 正则再解析 → 文档日期回填，绝不编日期。
"""
from __future__ import annotations

import difflib
import json
import re

from .. import db
from . import llm

EXTRACT_SYSTEM = """你是一名专业的新闻事件分析师，负责从文档片段中抽取事件（抽取任务）。
硬性规则：
1. 只输出 JSON，不要解释，不要 Markdown 代码块。
2. 只抽取片段中真实发生的事件，不得推测、不得补充片段之外的信息。
3. quote 必须是从片段中逐字复制的连续原文，长度不超过 120 字，不得改写、不得拼接。
4. 若片段中没有与任务相关的事件，返回 {"events": []}。
输出格式：
{"events": [{"event_title": "不超过30字",
 "event_text": "80~200字的事实描述",
 "event_type": "冲突|进展|声明|调查|处置|其他",
 "actors": ["主体1", "主体2"],
 "location": "",
 "time_text": "原文中的时间表述，没有则空字符串",
 "time_normalized": "YYYY-MM-DD 或 YYYY-MM 或 YYYY，无法判断填 null",
 "time_precision": "day|month|year|unknown",
 "quote": "原文逐字摘抄",
 "importance": 1到5的整数}]}"""


def build_user_prompt(chunk_text: str, query: str, doc_date: str | None) -> str:
    return (
        f"【文档片段】\n{chunk_text}\n【片段结束】\n"
        f"【文档日期】{doc_date or '未知'}\n"
        f"【任务要求】围绕这个问题抽取相关事件：{query}\n"
        f"注意：相对时间（昨日、次日、上周）请结合文档日期换算成绝对日期，推不出就填 null。"
    )


def extract_chunk(chunk: dict, query: str, doc_date: str | None) -> list[dict]:
    """对单个块抽取，返回已补齐偏移和时间的入库结构。"""
    prompt = build_user_prompt(chunk["text"], query, doc_date)
    data = llm.chat_json(EXTRACT_SYSTEM, prompt, max_tokens=2000)
    raw_events = data.get("events") or []
    if not isinstance(raw_events, list):
        return []

    result = []
    for raw in raw_events[:6]:
        if not isinstance(raw, dict):
            continue
        title = str(raw.get("event_title") or "").strip()
        text = str(raw.get("event_text") or "").strip()
        if not title or len(text) < 8:
            continue

        quote = str(raw.get("quote") or "").strip()
        page_no, offset = locate_quote(chunk["doc_id"], quote, chunk.get("page_start"))

        sort_time, precision, time_source = parse_time(
            str(raw.get("time_text") or ""),
            raw.get("time_normalized"),
            doc_date,
        )

        result.append(
            {
                "doc_id": chunk["doc_id"],
                "chunk_id": chunk["id"],
                "event_title": title[:60],
                "event_text": text[:600],
                "event_type": _pick(raw.get("event_type"), "其他"),
                "actors_json": json.dumps(
                    [str(a)[:20] for a in (raw.get("actors") or []) if str(a).strip()],
                    ensure_ascii=False,
                ),
                "location": str(raw.get("location") or "")[:60],
                "time_text": str(raw.get("time_text") or "")[:40],
                "time_start": sort_time,
                "time_precision": precision,
                "time_source": time_source,
                "sort_time": sort_time,
                "source_offset": json.dumps(offset, ensure_ascii=False) if offset else None,
                "source_page": page_no or chunk.get("page_start"),
                "quote": quote[:200],
                "importance": _clamp(raw.get("importance")),
            }
        )
    return result


# ---------------------------------------------------------------- 溯源
def locate_quote(doc_id: int, quote: str, page_hint: int | None) -> tuple[int | None, dict | None]:
    """在原文里反查 quote 的位置，返回 (页码, 偏移字典)。查不到就只给页码。"""
    if not quote:
        return page_hint, None

    pages = db.query_all(
        "SELECT page_no, text, char_start FROM document_pages WHERE doc_id=? ORDER BY page_no",
        (doc_id,),
    )
    if not pages:
        return page_hint, None

    # 命中概率最高的页优先（抽取时就是这一页）
    ordered = sorted(pages, key=lambda p: 0 if p["page_no"] == page_hint else 1)

    for page in ordered:
        index = page["text"].find(quote)
        if index >= 0:
            return page["page_no"], {
                "page": page["page_no"],
                "start": page["char_start"] + index,
                "end": page["char_start"] + index + len(quote),
                "quote": quote,
            }

    # 模型可能改了标点/空格：用最长公共块兜底，相似度够高才算命中
    for page in ordered[:2]:
        matcher = difflib.SequenceMatcher(None, page["text"], quote)
        block = matcher.find_longest_match(0, len(page["text"]), 0, len(quote))
        if block.size / max(1, len(quote)) >= 0.8:
            return page["page_no"], {
                "page": page["page_no"],
                "start": page["char_start"] + block.a,
                "end": page["char_start"] + block.a + block.size,
                "quote": page["text"][block.a : block.a + block.size],
            }

    return page_hint, None


# ---------------------------------------------------------------- 时间
DATE_PATTERNS = [
    (re.compile(r"(20\d{2})\s*[-年/.]\s*(\d{1,2})\s*[-月/.]\s*(\d{1,2})"), "day"),
    (re.compile(r"(20\d{2})\s*[-年/.]\s*(\d{1,2})"), "month"),
    (re.compile(r"(20\d{2})\s*年"), "year"),
]
MD_RE = re.compile(r"(\d{1,2})\s*月\s*(\d{1,2})\s*日")


def parse_time(time_text: str, normalized, hint: str | None) -> tuple[str | None, str, str]:
    """返回 (排序时间, 精度, 来源)。精度决定前端是实点还是虚线。"""
    text = str(time_text or "")

    # 1) 模型已给规范化值
    if isinstance(normalized, str):
        value = normalized.strip()
        if re.fullmatch(r"20\d{2}-\d{2}-\d{2}", value):
            return value, "day", "llm"
        if re.fullmatch(r"20\d{2}-\d{2}", value):
            return f"{value}-01", "month", "llm"
        if re.fullmatch(r"20\d{2}", value):
            return f"{value}-01-01", "year", "llm"

    # 2) 正则解析原文表述
    for pattern, precision in DATE_PATTERNS:
        match = pattern.search(text)
        if match:
            year, month, day = match.group(1), match.group(2), match.group(3) if match.lastindex >= 3 else None
            if precision == "day":
                return f"{year}-{int(month):02d}-{int(day):02d}", "day", "regex"
            if precision == "month":
                return f"{year}-{int(month):02d}-01", "month", "regex"
            return f"{year}-01-01", "year", "regex"

    # 3) 只有"3月15日"这种，年份从文档日期借
    match = MD_RE.search(text)
    if match and hint and re.match(r"20\d{2}", hint):
        year = hint[:4]
        return f"{year}-{int(match.group(1)):02d}-{int(match.group(2)):02d}", "day", "regex"

    # 4) 兜底：用文档日期，标记出来，前端显示为"时间待确认"
    if hint:
        return hint, "unknown", "doc_date"

    return None, "unknown", "fallback"


def _pick(value, default: str) -> str:
    allowed = {"冲突", "进展", "声明", "调查", "处置", "其他"}
    text = str(value or "").strip()
    return text if text in allowed else default


def _clamp(value) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return 3
    return max(1, min(5, number))
