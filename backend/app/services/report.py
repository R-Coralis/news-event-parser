"""报告生成：把事件列表变成一份有章节结构的 Markdown。

Markdown 是唯一真源（content_md），HTML 只是渲染缓存。
这样"在线编辑 → 保存 → 预览更新 → 导出 docx"四件事都围绕同一份文本，不会对不上。
"""
from __future__ import annotations

import re

from markdown_it import MarkdownIt

from . import llm

OVERVIEW_SYSTEM = """你是新闻编辑，为一份事件分析报告写"事件概述"（报告任务）。
要求：120~200 字，交代事件主体、核心冲突、目前进展；只用给定材料，不得推测。
直接输出正文：不要重复章节标题，不要写"（120~200字）"这类字数说明，不要加引号包裹。"""
ACTORS_SYSTEM = """你是新闻编辑，为报告写"相关主体与立场"（报告任务）。
要求：按"主体名：立场或动作"的形式给 3~6 条，每条一行，以 - 开头；只用给定材料。
直接输出列表：不要重复章节标题，不要写字数说明。"""
FORECAST_SYSTEM = """你是新闻编辑，为报告写"影响评估与未来趋势预测"（报告任务）。
要求：200~300 字；先讲已发生事件造成的影响，再给 2~3 条可证伪的短期判断；
明确区分"材料支持的事实"和"基于事实的推断"。
直接输出正文：不要重复章节标题，不要写字数说明。"""


def generate(task: dict, events: list[dict], summary: str, docs: list[dict],
             include_forecast: bool = True) -> tuple[str, str]:
    title = _make_title(task, events)
    event_block = _event_lines(events)
    doc_names = "、".join(d["original_filename"] for d in docs) or "（无）"

    overview = _clean_section(
        llm.chat(
            OVERVIEW_SYSTEM,
            f"查询：{task['query_text']}\n材料：{doc_names}\n事件列表：\n{event_block}",
            max_tokens=600,
        )
    )

    actors = _normalize_list(
        _clean_section(
            llm.chat(
                ACTORS_SYSTEM,
                f"查询：{task['query_text']}\n事件列表：\n{event_block}",
                max_tokens=600,
            )
        )
    )

    sections = [
        f"# {title}",
        "",
        f"> 关联查询：{task['query_text']}　｜　材料：{len(docs)} 篇　｜　事件：{len(events)} 条",
        "",
        "## 一、事件概述",
        "",
        overview,
        "",
        "## 二、时间线摘要",
        "",
        summary,
        "",
        "## 三、关键事件分析",
        "",
    ]

    for index, event in enumerate(events, start=1):
        when = event.get("sort_time") or "时间未知"
        sections.append(f"### {index}. {event['event_title']}（{when}）")
        sections.append("")
        sections.append(event["event_text"])
        sections.append("")
        actors_text = _actors(event)
        if actors_text:
            sections.append(f"- 涉及主体：{actors_text}")
        if event.get("location"):
            sections.append(f"- 发生地点：{event['location']}")
        sections.append(f"- 事件类型：{event.get('event_type') or '其他'}")
        origin = _origin(event)
        if origin:
            sections.append(f"- 材料出处：{origin}")
        sections.append("")

    sections += ["## 四、相关主体与立场", "", actors, ""]

    if include_forecast:
        forecast = _clean_section(
            llm.chat(
                FORECAST_SYSTEM,
                f"查询：{task['query_text']}\n事件列表：\n{event_block}",
                max_tokens=800,
            )
        )
        sections += ["## 五、影响评估与未来趋势预测", "", forecast, ""]
    else:
        sections += ["## 五、影响评估与未来趋势预测", "", "（本报告未启用趋势预测章节）", ""]

    sections += ["## 六、资料来源", ""]
    for doc in docs:
        sections.append(f"- {doc['original_filename']}（{doc.get('page_count') or 0} 页）")
    sections.append("")
    sections.append("以上内容由系统依据上述材料自动抽取与生成，事件条目均可回溯到原文页码。")

    return title, "\n".join(sections).strip() + "\n"


def render_html(markdown_text: str) -> str:
    md = _parser()
    return md.render(markdown_text or "")


def _parser() -> MarkdownIt:
    # gfm-like 会顺带开 linkify，需要额外依赖；报告里用不到自动链接，直接关掉
    try:
        return MarkdownIt("gfm-like", {"linkify": False})
    except ValueError:  # 老版本没有 gfm-like
        return MarkdownIt("commonmark")


SECTION_LABEL = re.compile(r"^\s*(事件概述|相关主体与立场|影响评估与未来趋势预测)\s*[:：]\s*")
LEADING_NOISE = re.compile(r"^\s*[^\n]{0,24}?[（(]\s*\d+\s*[~\-–—至到]\s*\d+\s*字\s*[)）]\s*[:：]?\s*")


def _clean_section(text: str) -> str:
    """模型偶尔会把"事件概述（120~200字）："这类提示语一起吐出来，这里剥掉。"""
    value = (text or "").strip()
    for _ in range(3):
        cleaned = LEADING_NOISE.sub("", SECTION_LABEL.sub("", value))
        if cleaned == value:
            break
        value = cleaned
    return value.strip().strip('"').strip("“”").strip()


def _normalize_list(text: str) -> str:
    """统一成 - 开头的列表，前端和 docx 都好渲染。"""
    lines = [line.strip(" 　") for line in (text or "").splitlines() if line.strip()]
    return "\n".join("- " + line.lstrip("-•*· 　") for line in lines)


def _make_title(task: dict, events: list[dict]) -> str:
    if events:
        return f"{events[0]['event_title']} · 事件分析报告"
    return f"{task['query_text'][:24]} · 事件分析报告"


def _event_lines(events: list[dict]) -> str:
    if not events:
        return "（无）"
    return "\n".join(
        f"{i}. {e.get('sort_time') or '时间未知'}｜{e['event_title']}｜{e['event_text'][:100]}"
        for i, e in enumerate(events, start=1)
    )


def _actors(event: dict) -> str:
    import json

    try:
        return "、".join(json.loads(event.get("actors_json") or "[]"))
    except (json.JSONDecodeError, TypeError):
        return ""


def _origin(event: dict) -> str:
    parts = []
    if event.get("doc_name"):
        parts.append(event["doc_name"])
    if event.get("source_page"):
        parts.append(f"第 {event['source_page']} 页")
    if event.get("eid"):
        parts.append(event["eid"])
    return " · ".join(parts)
