"""时间线：去重合并 → 排序 → 编号 → 摘要。

为什么必须去重：三篇报道会重复讲同一件事（"3 月 15 日宣布召回"），
不去重的话时间线上会出现三根一模一样的节点，一眼就是没做完。
"""
from __future__ import annotations

import difflib
import json
import re

from . import llm

SUMMARY_SYSTEM = """你是新闻编辑，请为下面这组事件写一段时间线摘要（摘要任务）。
要求：200~400 字；先概括事件整体走势，再点出 2~3 个关键转折点；
按"阶段一/阶段二"的口吻组织，不要逐条复述；不得引入材料之外的信息。"""

PUNCT = re.compile(r"[\s，。、；：！？“”‘’（）()《》·—…\-]+")


def norm_title(text: str) -> str:
    return PUNCT.sub("", text or "")


def merge_events(events: list[dict]) -> list[dict]:
    merged: list[dict] = []
    for event in events:
        target = next((m for m in merged if _is_same(m, event)), None)
        if target is None:
            merged.append(dict(event))
        else:
            _absorb(target, event)
    return merged


def _is_same(a: dict, b: dict) -> bool:
    title_a, title_b = norm_title(a["event_title"]), norm_title(b["event_title"])
    if title_a and title_b and (title_a == title_b or title_a in title_b or title_b in title_a):
        return True

    quote_a, quote_b = a.get("quote") or "", b.get("quote") or ""
    if quote_a and quote_b and (quote_a in quote_b or quote_b in quote_a):
        return True

    ratio = difflib.SequenceMatcher(None, a["event_text"], b["event_text"]).ratio()
    if ratio >= 0.85 and _same_day(a.get("sort_time"), b.get("sort_time")):
        return True

    return False


def _same_day(left: str | None, right: str | None) -> bool:
    if not left or not right:
        return False
    return left[:10] == right[:10]


def _absorb(target: dict, incoming: dict) -> None:
    """保留信息更全的一条，把另一条的主体、引用补进来。"""
    if len(incoming["event_text"]) > len(target["event_text"]):
        target["event_text"] = incoming["event_text"]
    if incoming.get("importance", 3) > target.get("importance", 3):
        target["importance"] = incoming["importance"]
    if not target.get("sort_time") and incoming.get("sort_time"):
        target["sort_time"] = incoming["sort_time"]
        target["time_start"] = incoming["time_start"]
        target["time_precision"] = incoming["time_precision"]
        target["time_source"] = incoming["time_source"]
    try:
        actors = json.loads(target.get("actors_json") or "[]")
        for actor in json.loads(incoming.get("actors_json") or "[]"):
            if actor not in actors:
                actors.append(actor)
        target["actors_json"] = json.dumps(actors, ensure_ascii=False)
    except (json.JSONDecodeError, TypeError):
        pass


def sort_events(events: list[dict]) -> list[dict]:
    """有时间的按时间升序，时间未知的沉到末尾。"""
    return sorted(events, key=lambda e: (e.get("sort_time") is None, e.get("sort_time") or "9999"))


def assign_eid(task_id: int, events: list[dict]) -> list[dict]:
    """编号由后端统一分配：E{任务号}-{序号}，可读、可追溯、不与模型串通。"""
    ordered = sort_events(events)
    for index, event in enumerate(ordered, start=1):
        event["eid"] = f"E{task_id:04d}-{index:03d}"
    return ordered


def summarize(events: list[dict], query: str) -> str:
    if not events:
        return "未从材料中抽取到与问题相关的事件，建议换用事件名称、机构名或人名重新提问。"
    lines = []
    for index, event in enumerate(events, start=1):
        lines.append(
            f"{index}. {event.get('sort_time') or '时间未知'}｜{event['event_title']}｜"
            f"{event['event_text'][:80]}"
        )
    prompt = f"问题：{query}\n事件列表：\n" + "\n".join(lines)
    return llm.chat(SUMMARY_SYSTEM, prompt, max_tokens=800).strip()
