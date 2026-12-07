"""依赖注入：从请求头里取出当前用户。

约定：前端每个请求带 `Authorization: Bearer <token>`。
用户不存在、令牌过期、越权访问，统一在这里拦掉。
"""
from fastapi import Header, HTTPException, status

from . import db, security


def current_user(authorization: str | None = Header(default=None)) -> dict:
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "未登录")
    token = authorization.split(" ", 1)[1].strip()
    user_id = security.parse_token(token)
    if not user_id:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "登录已失效，请重新登录")
    user = db.query_one("SELECT * FROM users WHERE id = ? AND is_active = 1", (user_id,))
    if not user:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "用户不存在")
    return user


def require_admin(user: dict) -> dict:
    if user.get("role") != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, "需要管理员权限")
    return user


def is_admin(user: dict) -> bool:
    """管理员需要能看所有人的任务与报告，各资源读取处统一用这个判断。"""
    return bool(user) and user.get("role") == "admin"
