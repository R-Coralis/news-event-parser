"""分析任务：创建、列表、进度查询、事件列表、取消、重试。

一次查询 = 一个任务 = 列表里的一行，这是课程要求里"分析任务列表区"的实体。
"""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, status

from .. import db, deps
from ..models import TaskCreateIn
from ..services import pipeline

router = APIRouter(prefix="/api/tasks", tags=["tasks"])


@router.post("")
def create_task(payload: TaskCreateIn, user: dict = Depends(deps.current_user)):
    placeholders = ",".join("?" * len(payload.doc_ids))
    docs = db.query_all(
        f"SELECT id FROM documents WHERE user_id=? AND id IN ({placeholders})",
        (user["id"], *payload.doc_ids),
    )
    if len(docs) != len(set(payload.doc_ids)):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "包含不存在或不属于你的文档")

    params = json.dumps({"include_forecast": payload.include_forecast}, ensure_ascii=False)
    with db.transaction() as conn:
        cur = conn.execute(
            "INSERT INTO analysis_tasks (user_id, title, query_text, params_json) VALUES (?,?,?,?)",
            (user["id"], payload.query_text[:40], payload.query_text, params),
        )
        task_id = cur.lastrowid
        conn.executemany(
            "INSERT INTO task_documents (task_id, doc_id) VALUES (?,?)",
            [(task_id, doc_id) for doc_id in payload.doc_ids],
        )
    return _get(task_id, user)


@router.get("")
def list_tasks(user: dict = Depends(deps.current_user)):
    rows = db.query_all(
        """SELECT t.*,
                  (SELECT GROUP_CONCAT(e.event_title, '｜')
                     FROM (SELECT event_title FROM events WHERE task_id = t.id
                            ORDER BY importance DESC, sort_time LIMIT 3) e) AS event_titles,
                  (SELECT COUNT(*) FROM task_documents td WHERE td.task_id = t.id) AS doc_count
             FROM analysis_tasks t
            WHERE t.user_id = ?
            ORDER BY t.id DESC
            LIMIT 100""",
        (user["id"],),
    )
    return {"items": [dict(row) for row in rows]}


@router.get("/{task_id}")
def get_task(task_id: int, user: dict = Depends(deps.current_user)):
    return _get(task_id, user)


@router.get("/{task_id}/events")
def get_events(task_id: int, user: dict = Depends(deps.current_user)):
    _get(task_id, user)
    rows = db.query_all(
        """SELECT e.*, d.original_filename AS doc_name
             FROM events e JOIN documents d ON d.id = e.doc_id
            WHERE e.task_id = ?
            ORDER BY (e.sort_time IS NULL), e.sort_time, e.event_id""",
        (task_id,),
    )
    return {"items": [_event_public(row) for row in rows]}


@router.post("/{task_id}/cancel")
def cancel_task(task_id: int, user: dict = Depends(deps.current_user)):
    _get(task_id, user)
    db.execute(
        "UPDATE analysis_tasks SET cancel_flag=1 WHERE id=? AND status NOT IN ('done','failed','cancelled')",
        (task_id,),
    )
    return {"ok": True}


@router.post("/{task_id}/retry")
def retry_task(task_id: int, user: dict = Depends(deps.current_user)):
    task = _get(task_id, user)
    if task["status"] not in ("failed", "cancelled"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "只有失败或已取消的任务可以重试")
    db.execute(
        """UPDATE analysis_tasks
              SET status='queued', stage=NULL, progress=0, cancel_flag=0,
                  error_stage=NULL, error_msg=NULL, finished_at=NULL
            WHERE id=?""",
        (task_id,),
    )
    return {"ok": True}


@router.get("/{task_id}/progress")
def progress(task_id: int, user: dict = Depends(deps.current_user)):
    task = _get(task_id, user)
    return {
        "id": task["id"],
        "status": task["status"],
        "stage": task["stage"],
        "progress": task["progress"],
        "event_count": task["event_count"],
        "error_msg": task["error_msg"],
    }


# ---------------------------------------------------------------- 内部
def _get(task_id: int, user: dict) -> dict:
    # 管理员可以查看任意用户的任务（选做要求），普通用户只能看自己的
    if deps.is_admin(user):
        task = db.query_one("SELECT * FROM analysis_tasks WHERE id=?", (task_id,))
    else:
        task = db.query_one(
            "SELECT * FROM analysis_tasks WHERE id=? AND user_id=?", (task_id, user["id"])
        )
    if not task:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "任务不存在")
    docs = db.query_all(
        """SELECT d.id, d.original_filename, d.status
             FROM documents d JOIN task_documents td ON td.doc_id = d.id
            WHERE td.task_id=?""",
        (task_id,),
    )
    task["documents"] = docs
    return task


def _event_public(row: dict) -> dict:
    event = dict(row)
    try:
        event["actors"] = json.loads(event.get("actors_json") or "[]")
    except json.JSONDecodeError:
        event["actors"] = []
    try:
        event["source_offset"] = json.loads(event["source_offset"]) if event.get("source_offset") else None
    except json.JSONDecodeError:
        event["source_offset"] = None
    return event
