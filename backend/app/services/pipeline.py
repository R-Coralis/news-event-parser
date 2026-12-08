"""流水线：worker 真正干活的每一步。

parse_document()  一个 PDF 从文件变成可检索的块
run_task()        一次查询从"排队"走到"报告生成完毕"
"""
from __future__ import annotations

import json
import time
import traceback
from pathlib import Path

from .. import config, db
from . import extraction, parser, postprocess, report, retrieval, timeline
from . import settings as runtime_settings

TERMINAL = {"done", "failed", "cancelled"}


# ---------------------------------------------------------------- 文档解析
def queue_parse(doc_id: int) -> None:
    exists = db.query_one(
        "SELECT id FROM parse_jobs WHERE doc_id=? AND status IN ('queued','running')", (doc_id,)
    )
    if not exists:
        db.execute("INSERT INTO parse_jobs (doc_id) VALUES (?)", (doc_id,))


def parse_document(doc_id: int) -> None:
    doc = db.query_one("SELECT * FROM documents WHERE id=?", (doc_id,))
    if not doc:
        raise ValueError(f"文档 {doc_id} 不存在")

    db.execute("UPDATE documents SET status='parsing', parse_error=NULL WHERE id=?", (doc_id,))
    work_dir = config.PARSED_DIR / str(doc_id)
    started = time.monotonic()
    try:
        result = parser.parse_pdf(Path(doc["stored_path"]), work_dir)
        elapsed = time.monotonic() - started
        options = runtime_settings.parser_options()
        stats = postprocess.store_parsed(doc_id, result, work_dir)
        md_path = work_dir / "normalized.txt"
        db.execute(
            """UPDATE documents
                  SET parse_engine=?, work_dir=?, md_path=?, parse_error=NULL,
                      char_count=?, page_count=?, parsed_at=datetime('now','localtime'),
                      parse_seconds=?, parse_tier=?, ocr_mode=?
                WHERE id=?""",
            (
                result.engine,
                str(work_dir),
                str(md_path),
                stats["chars"],
                stats["pages"],
                round(elapsed, 2),
                options["tier"],
                parser.decide_ocr_mode(Path(doc["stored_path"])),
                doc_id,
            ),
        )
    except Exception as exc:
        db.execute(
            "UPDATE documents SET status='failed', parse_error=? WHERE id=?",
            (f"{exc}"[:500], doc_id),
        )
        raise


# ---------------------------------------------------------------- 分析任务
def run_task(task_id: int) -> bool:
    """返回 True 表示这次调用把任务推进到了终态（或还在等解析）。"""
    task = db.query_one("SELECT * FROM analysis_tasks WHERE id=?", (task_id,))
    if not task or task["status"] in TERMINAL:
        return True

    try:
        docs = _task_docs(task_id)
        if not docs:
            _fail(task_id, "retrieving", "任务没有关联任何文档")
            return True

        # ---- 阶段 0：等文档解析完 ----
        failed = [d for d in docs if d["status"] == "failed"]
        if failed:
            doc = failed[0]
            _fail(task_id, "parsing", f"文档解析失败：{doc['original_filename']}（{doc.get('parse_error') or '未知原因'}）")
            return True

        pending = [d for d in docs if d["status"] != "parsed"]
        if pending:
            for doc in pending:
                if doc["status"] == "uploaded":
                    queue_parse(doc["id"])
            _set(task_id, status="parsing", stage="等待文档解析", progress=8)
            return False

        # ---- 阶段 1：检索 ----
        if task["status"] in ("queued", "parsing", "failed"):
            _set(task_id, status="retrieving", stage="检索相关片段", progress=28,
                 error_stage=None, error_msg=None)
        doc_ids = [d["id"] for d in docs]
        chunks, keywords = retrieval.retrieve(task["query_text"], doc_ids)
        if not chunks:
            _finish_empty(task_id, task)
            return True

        # ---- 阶段 2：逐块抽取 ----
        _set(task_id, status="extracting", stage=f"抽取事件（{len(chunks)} 个片段）", progress=40)
        doc_dates = _doc_dates(docs)
        collected: list[dict] = []
        total = len(chunks)
        for index, chunk in enumerate(chunks, start=1):
            if _cancelled(task_id):
                _set(task_id, status="cancelled", stage="已取消", progress=0,
                     finished_at=_now())
                return True
            # 文档级日期优先：新闻里"11月18日"常省略年份，只能靠全文第一个日期补
            doc_date = doc_dates.get(chunk["doc_id"]) or postprocess.guess_doc_date(chunk["text"])
            try:
                collected.extend(extraction.extract_chunk(chunk, task["query_text"], doc_date))
            except Exception as exc:  # 单块失败不拖垮整个任务
                print(f"[pipeline] 片段 {chunk['id']} 抽取失败：{exc}", flush=True)
            _set(task_id, progress=40 + int(40 * index / total),
                 stage=f"抽取事件（{index}/{total}）")

        # ---- 阶段 3：合并、排序、编号 ----
        _set(task_id, status="merging", stage="合并重复事件", progress=82)
        deduped = timeline.merge_events(collected)
        ordered = timeline.assign_eid(task_id, deduped)
        _save_events(task, ordered)

        # 一条事件都没抽到：直接给引导文案，不要生成"有概述却没事件"的自相矛盾报告
        if not ordered:
            _finish_empty(task_id, task)
            return True

        # ---- 阶段 4：生成报告 ----
        _set(task_id, status="reporting", stage="生成时间线摘要与报告", progress=88)
        summary = timeline.summarize(ordered, task["query_text"])
        include_forecast = json.loads(task.get("params_json") or "{}").get("include_forecast", True)
        title, markdown = report.generate(task, ordered, summary, docs, include_forecast)
        _save_report(task, title, markdown)

        _set(task_id, status="done", stage="完成", progress=100, event_count=len(ordered),
             title=title, timeline_summary=summary,
             error_stage=None, error_msg=None, finished_at=_now())
        return True

    except Exception as exc:
        traceback.print_exc()
        _fail(task_id, task.get("status") or "unknown", f"{exc}")
        return True


# ---------------------------------------------------------------- 内部
def _task_docs(task_id: int) -> list[dict]:
    return db.query_all(
        """SELECT d.* FROM documents d
             JOIN task_documents td ON td.doc_id = d.id
            WHERE td.task_id = ?""",
        (task_id,),
    )


def _doc_dates(docs: list[dict]) -> dict[int, str | None]:
    """每篇文档取第一个出现的日期，作为"事件没写年份"时的年份来源。"""
    dates: dict[int, str | None] = {}
    for doc in docs:
        path = doc.get("normalized_text_path") or doc.get("md_path")
        text = ""
        if path:
            candidate = Path(path)
            if candidate.exists():
                text = candidate.read_text(encoding="utf-8", errors="replace")[:6000]
        dates[doc["id"]] = postprocess.guess_doc_date(text) if text else None
    return dates


def _save_events(task: dict, events: list[dict]) -> None:
    docs = {d["id"]: d["original_filename"] for d in _task_docs(task["id"])}
    with db.transaction() as conn:
        conn.execute("DELETE FROM events WHERE task_id=?", (task["id"],))
        for event in events:
            conn.execute(
                """INSERT INTO events
                   (eid, user_id, doc_id, task_id, chunk_id, event_title, event_text,
                    event_type, actors_json, location, time_text, time_start, time_end,
                    time_precision, time_source, sort_time, source_offset, source_page,
                    quote, importance, confidence)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""",
                (
                    event["eid"], task["user_id"], event["doc_id"], task["id"],
                    event.get("chunk_id"), event["event_title"], event["event_text"],
                    event.get("event_type"), event.get("actors_json"), event.get("location"),
                    event.get("time_text"), event.get("time_start"), None,
                    event.get("time_precision", "unknown"), event.get("time_source", "llm"),
                    event.get("sort_time"), event.get("source_offset"), event.get("source_page"),
                    event.get("quote"), event.get("importance", 3), 0.8,
                ),
            )
    # 报告里要显示"来自哪篇文档"，这里顺手把文件名回填进内存对象
    for event in events:
        event["doc_name"] = docs.get(event["doc_id"], "")


def _save_report(task: dict, title: str, markdown: str) -> None:
    html = report.render_html(markdown)
    existing = db.query_one("SELECT id FROM reports WHERE task_id=?", (task["id"],))
    with db.transaction() as conn:
        if existing:
            report_id = existing["id"]
            conn.execute(
                """UPDATE reports SET title=?, content_md=?, content_html=?,
                          version=version+1, updated_at=datetime('now','localtime')
                    WHERE id=?""",
                (title, markdown, html, report_id),
            )
        else:
            cur = conn.execute(
                """INSERT INTO reports (task_id, user_id, title, content_md, content_html)
                   VALUES (?,?,?,?,?)""",
                (task["id"], task["user_id"], title, markdown, html),
            )
            report_id = cur.lastrowid
        conn.execute(
            "INSERT INTO report_versions (report_id, version, content_md, note) VALUES (?,?,?,?)",
            (report_id, 1, markdown, "系统生成"),
        )
        conn.execute("UPDATE analysis_tasks SET report_id=? WHERE id=?", (report_id, task["id"]))


def _finish_empty(task_id: int, task: dict) -> None:
    message = (
        "没有从这批材料里抽到与该问题直接相关的事件。"
        "本系统擅长抽取「发生了什么」，建议换一种问法，例如"
        "「这件事的起因、经过和处置结果是什么」，或直接提到事件名、机构名、人名。"
    )
    title = f"{task['query_text'][:24]} · 事件分析报告"
    markdown = (
        f"# {title}\n\n"
        f"> 关联查询：{task['query_text']}\n\n"
        f"## 未能抽取到事件\n\n{message}\n"
    )
    _save_report(task, title, markdown)
    _set(task_id, status="done", stage="未抽到事件", progress=100,
         event_count=0, timeline_summary=None, finished_at=_now())


def _cancelled(task_id: int) -> bool:
    row = db.query_one("SELECT cancel_flag FROM analysis_tasks WHERE id=?", (task_id,))
    return bool(row and row["cancel_flag"])


def _set(task_id: int, **fields) -> None:
    if not fields:
        return
    sql = "UPDATE analysis_tasks SET " + ", ".join(f"{k}=?" for k in fields) + " WHERE id=?"
    db.execute(sql, (*fields.values(), task_id))


def _fail(task_id: int, stage: str, message: str) -> None:
    _set(task_id, status="failed", stage="失败", error_stage=str(stage)[:40],
         error_msg=str(message)[:800], finished_at=_now())


def _now() -> str:
    row = db.query_one("SELECT datetime('now','localtime') AS now")
    return row["now"]
