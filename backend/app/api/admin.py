"""管理员：全部用户、任务，以及服务器上的数据与存储。

普通用户的每个接口都强制按 user_id 过滤，只有这里走管理员分支。
存储相关的接口都要求管理员权限，删除类操作在前端二次确认。
"""
from __future__ import annotations

import shutil
from pathlib import Path

from fastapi import APIRouter, Body, Depends, HTTPException, status

from .. import config, db, deps
from ..services import settings as runtime_settings

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/users")
def list_users(user: dict = Depends(deps.current_user)):
    deps.require_admin(user)
    rows = db.query_all(
        """SELECT u.id, u.username, u.display_name, u.role, u.created_at, u.last_login_at,
                  (SELECT COUNT(*) FROM analysis_tasks t WHERE t.user_id = u.id) AS task_count,
                  (SELECT COUNT(*) FROM documents d WHERE d.user_id = u.id) AS doc_count,
                  (SELECT COUNT(*) FROM events e WHERE e.user_id = u.id) AS event_count
             FROM users u
            ORDER BY u.id"""
    )
    return {"items": rows}


@router.get("/users/{user_id}/tasks")
def user_tasks(user_id: int, user: dict = Depends(deps.current_user)):
    deps.require_admin(user)
    target = db.query_one("SELECT id, username FROM users WHERE id=?", (user_id,))
    if not target:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "用户不存在")
    rows = db.query_all(
        """SELECT id, title, query_text, status, progress, event_count, created_at
             FROM analysis_tasks WHERE user_id=? ORDER BY id DESC""",
        (user_id,),
    )
    return {"user": target, "items": rows}


@router.get("/tasks")
def all_tasks(user: dict = Depends(deps.current_user)):
    deps.require_admin(user)
    rows = db.query_all(
        """SELECT t.id, t.title, t.query_text, t.status, t.event_count, t.created_at,
                  u.username
             FROM analysis_tasks t JOIN users u ON u.id = t.user_id
            ORDER BY t.id DESC LIMIT 200"""
    )
    return {"items": rows}


@router.post("/users/{user_id}/role")
def set_role(user_id: int, role: str, user: dict = Depends(deps.current_user)):
    deps.require_admin(user)
    if role not in ("user", "admin"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "角色只能是 user 或 admin")
    db.execute("UPDATE users SET role=? WHERE id=?", (role, user_id))
    return {"ok": True}


# ---------------------------------------------------------------- 数据与存储
def _dir_stat(path: Path) -> dict:
    files, total = 0, 0
    if path.exists():
        for item in path.rglob("*"):
            if item.is_file():
                files += 1
                total += item.stat().st_size
    return {"files": files, "bytes": total}


def _db_stat() -> dict:
    total = 0
    for suffix in ("", "-wal", "-shm"):
        candidate = Path(str(config.DB_PATH) + suffix)
        if candidate.exists():
            total += candidate.stat().st_size
    return {"bytes": total, "path": str(config.DB_PATH)}


@router.get("/storage")
def storage_summary(user: dict = Depends(deps.current_user)):
    """服务器上到底占了多少地方：数据库、原始 PDF、解析产物、导出文件。"""
    deps.require_admin(user)
    counts = db.query_one(
        """SELECT (SELECT COUNT(*) FROM users)             AS users,
                  (SELECT COUNT(*) FROM documents)         AS documents,
                  (SELECT COUNT(*) FROM analysis_tasks)    AS tasks,
                  (SELECT COUNT(*) FROM events)            AS events,
                  (SELECT COUNT(*) FROM reports)           AS reports,
                  (SELECT COUNT(*) FROM document_chunks)   AS chunks,
                  (SELECT COUNT(*) FROM document_pages)    AS pages"""
    )
    return {
        "db": _db_stat(),
        "uploads": _dir_stat(config.UPLOAD_DIR),
        "parsed": _dir_stat(config.PARSED_DIR),
        "exports": _dir_stat(config.EXPORT_DIR),
        "counts": counts,
    }


@router.get("/documents")
def all_documents(user: dict = Depends(deps.current_user), limit: int = 200):
    deps.require_admin(user)
    rows = db.query_all(
        """SELECT d.id, d.original_filename, d.file_size, d.page_count, d.char_count,
                  d.status, d.parse_engine, d.created_at, u.username
             FROM documents d JOIN users u ON u.id = d.user_id
            ORDER BY d.id DESC
            LIMIT ?""",
        (limit,),
    )
    return {"items": rows}


@router.delete("/documents/{doc_id}")
def force_delete_document(doc_id: int, user: dict = Depends(deps.current_user)):
    """管理员强制删除：数据库行 + 原始 PDF + 解析产物目录一起清掉。"""
    deps.require_admin(user)
    doc = db.query_one("SELECT * FROM documents WHERE id=?", (doc_id,))
    if not doc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "文档不存在")
    db.execute("DELETE FROM documents WHERE id=?", (doc_id,))
    Path(doc["stored_path"]).unlink(missing_ok=True)
    parsed_dir = config.PARSED_DIR / str(doc_id)
    if parsed_dir.exists():
        shutil.rmtree(parsed_dir, ignore_errors=True)
    return {"ok": True}


@router.delete("/tasks/{task_id}")
def delete_task(task_id: int, user: dict = Depends(deps.current_user)):
    deps.require_admin(user)
    if not db.query_one("SELECT id FROM analysis_tasks WHERE id=?", (task_id,)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "任务不存在")
    db.execute("DELETE FROM analysis_tasks WHERE id=?", (task_id,))
    return {"ok": True}


@router.post("/storage/cleanup")
def cleanup_storage(target: str = "all", user: dict = Depends(deps.current_user)):
    """清理可再生的东西：导出的 DOCX、没有对应文档的解析目录、没有被引用的 PDF。

    target: exports | orphans | all
    """
    deps.require_admin(user)
    if target not in ("exports", "orphans", "all"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "target 只能是 exports / orphans / all")

    removed, freed = 0, 0

    if target in ("exports", "all") and config.EXPORT_DIR.exists():
        for item in config.EXPORT_DIR.glob("*.docx"):
            freed += item.stat().st_size
            item.unlink(missing_ok=True)
            removed += 1

    if target in ("orphans", "all"):
        known_ids = {row["id"] for row in db.query_all("SELECT id FROM documents")}
        if config.PARSED_DIR.exists():
            for folder in config.PARSED_DIR.iterdir():
                if folder.is_dir() and folder.name.isdigit() and int(folder.name) not in known_ids:
                    freed += _dir_stat(folder)["bytes"]
                    shutil.rmtree(folder, ignore_errors=True)
                    removed += 1

        known_files = {
            Path(row["stored_path"]).name
            for row in db.query_all("SELECT stored_path FROM documents")
        }
        if config.UPLOAD_DIR.exists():
            for item in config.UPLOAD_DIR.glob("*.pdf"):
                if item.name not in known_files:
                    freed += item.stat().st_size
                    item.unlink(missing_ok=True)
                    removed += 1

    return {"removed": removed, "freed_bytes": freed}


# ---------------------------------------------------------------- 解析参数
@router.get("/parser")
def get_parser_config(user: dict = Depends(deps.current_user)):
    """当前解析参数：数据库里的设置 + .env 的默认值，方便对照。"""
    deps.require_admin(user)
    return {**runtime_settings.parser_options(), "env": runtime_settings.env_defaults()}


@router.put("/parser")
def set_parser_config(payload: dict = Body(...), user: dict = Depends(deps.current_user)):
    deps.require_admin(user)
    mapping = {"ocr_mode": "parser_ocr_mode", "tier": "parser_tier"}
    try:
        for key, value in payload.items():
            if key in mapping:
                runtime_settings.set_value(mapping[key], value)
    except ValueError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc)) from exc
    return {**runtime_settings.parser_options(), "env": runtime_settings.env_defaults()}


@router.delete("/parser")
def reset_parser_config(user: dict = Depends(deps.current_user)):
    """清掉数据库里的覆盖值，回到 .env 的设定。"""
    deps.require_admin(user)
    db.execute("DELETE FROM settings WHERE key IN ('parser_ocr_mode','parser_tier')")
    return {**runtime_settings.parser_options(), "env": runtime_settings.env_defaults()}
