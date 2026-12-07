"""管理员：看全部用户与其任务（选做加分项）。

普通用户的每个接口都强制按 user_id 过滤，只有这里走管理员分支。
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status

from .. import db, deps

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
