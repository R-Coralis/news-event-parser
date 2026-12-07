"""注册 / 登录 / 当前用户。"""
from fastapi import APIRouter, Depends, HTTPException, status

from .. import db, deps, security
from ..models import LoginIn, RegisterIn

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register")
def register(payload: RegisterIn):
    if db.query_one("SELECT id FROM users WHERE username=?", (payload.username,)):
        raise HTTPException(status.HTTP_409_CONFLICT, "用户名已存在")
    with db.transaction() as conn:
        cur = conn.execute(
            "INSERT INTO users (username, password_hash, display_name) VALUES (?,?,?)",
            (
                payload.username,
                security.hash_password(payload.password),
                payload.display_name or payload.username,
            ),
        )
        user_id = cur.lastrowid
    return {"token": security.create_token(user_id), "user": _public(user_id)}


@router.post("/login")
def login(payload: LoginIn):
    user = db.query_one("SELECT * FROM users WHERE username=?", (payload.username,))
    if not user or not security.verify_password(payload.password, user["password_hash"]):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "用户名或密码错误")
    db.execute("UPDATE users SET last_login_at=datetime('now','localtime') WHERE id=?", (user["id"],))
    return {"token": security.create_token(user["id"]), "user": _public(user["id"])}


@router.get("/me")
def me(user: dict = Depends(deps.current_user)):
    return _public(user["id"])


def _public(user_id: int) -> dict:
    user = db.query_one(
        "SELECT id, username, display_name, role, created_at FROM users WHERE id=?", (user_id,)
    )
    return user or {}
