"""报告：读取、在线编辑保存、导出 DOCX。

保存接口同时返回渲染后的 HTML，前端拿到就能直接刷新预览区，
满足"保存后实时在预览区查看编辑后的内容"这条硬性要求。
"""
from __future__ import annotations

from datetime import datetime
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import FileResponse

from .. import config, db, deps
from ..models import ReportUpdateIn
from ..services import exporter, report as report_service

router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.get("/by-task/{task_id}")
def get_by_task(task_id: int, user: dict = Depends(deps.current_user)):
    if deps.is_admin(user):
        row = db.query_one("SELECT * FROM reports WHERE task_id=?", (task_id,))
    else:
        row = db.query_one(
            "SELECT * FROM reports WHERE task_id=? AND user_id=?", (task_id, user["id"])
        )
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "该任务还没有生成报告")
    return _public(row)


@router.get("/{report_id}")
def get_report(report_id: int, user: dict = Depends(deps.current_user)):
    return _public(_get(report_id, user))


@router.put("/{report_id}")
def update_report(report_id: int, payload: ReportUpdateIn, user: dict = Depends(deps.current_user)):
    _get(report_id, user)
    html = report_service.render_html(payload.content_md)
    with db.transaction() as conn:
        conn.execute(
            """UPDATE reports
                  SET content_md=?, content_html=?, version=version+1,
                      status='edited', updated_at=datetime('now','localtime')
                WHERE id=?""",
            (payload.content_md, html, report_id),
        )
        row = conn.execute("SELECT version FROM reports WHERE id=?", (report_id,)).fetchone()
        conn.execute(
            "INSERT INTO report_versions (report_id, version, content_md, note) VALUES (?,?,?,?)",
            (report_id, row["version"], payload.content_md, "用户编辑"),
        )
    return _public(_get(report_id, user))


@router.get("/{report_id}/versions")
def versions(report_id: int, user: dict = Depends(deps.current_user)):
    _get(report_id, user)
    rows = db.query_all(
        "SELECT id, version, note, created_at FROM report_versions WHERE report_id=? ORDER BY version DESC",
        (report_id,),
    )
    return {"items": rows}


@router.get("/{report_id}/export")
def export_docx(report_id: int, user: dict = Depends(deps.current_user)):
    row = _get(report_id, user)
    config.ensure_dirs()
    stamp = datetime.now().strftime("%Y%m%d")
    safe_title = "".join(c for c in row["title"] if c not in '\\/:*?"<>|')[:40] or "报告"
    out_path = config.EXPORT_DIR / f"{safe_title}_{stamp}.docx"

    exporter.md_to_docx(row["content_md"], out_path, doc_title=row["title"])
    db.execute("UPDATE reports SET status='exported' WHERE id=?", (report_id,))
    return FileResponse(
        path=str(out_path),
        filename=f"{safe_title}_{stamp}.docx",
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    )


@router.delete("/{report_id}")
def delete_report(report_id: int, user: dict = Depends(deps.current_user)):
    _get(report_id, user)
    db.execute("DELETE FROM reports WHERE id=?", (report_id,))
    return {"ok": True}


# ---------------------------------------------------------------- 内部
def _get(report_id: int, user: dict) -> dict:
    if deps.is_admin(user):
        row = db.query_one("SELECT * FROM reports WHERE id=?", (report_id,))
    else:
        row = db.query_one(
            "SELECT * FROM reports WHERE id=? AND user_id=?", (report_id, user["id"])
        )
    if not row:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "报告不存在")
    return row


def _public(row: dict) -> dict:
    data = dict(row)
    data["html"] = row.get("content_html") or report_service.render_html(row.get("content_md") or "")
    return data
