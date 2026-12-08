"""SQLite 连接管理。

统一出口，保证每条连接都带同样的 PRAGMA：
  journal_mode=WAL   读写不互相阻塞（worker 写、API 读）
  busy_timeout=5000  遇到锁等待 5 秒而不是立刻报错
  foreign_keys=ON    SQLite 默认不开外键约束，必须显式打开
"""
import sqlite3
from contextlib import contextmanager

from . import config

# 每行按列名访问（row["status"]），返回 dict 时更方便前端
ROW_FACTORY = sqlite3.Row


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(config.DB_PATH), timeout=5.0)
    conn.row_factory = ROW_FACTORY
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=5000")
    conn.execute("PRAGMA foreign_keys=ON")
    conn.execute("PRAGMA synchronous=NORMAL")
    return conn


@contextmanager
def transaction():
    """写操作统一用这个：正常提交，异常回滚，最后关连接。"""
    conn = get_conn()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def query_all(sql: str, params: tuple = ()) -> list[dict]:
    conn = get_conn()
    try:
        rows = conn.execute(sql, params).fetchall()
        return [dict(r) for r in rows]
    finally:
        conn.close()


def query_one(sql: str, params: tuple = ()) -> dict | None:
    conn = get_conn()
    try:
        row = conn.execute(sql, params).fetchone()
        return dict(row) if row else None
    finally:
        conn.close()


def execute(sql: str, params: tuple = ()) -> int:
    """单条写操作，返回受影响行数。"""
    conn = get_conn()
    try:
        cur = conn.execute(sql, params)
        conn.commit()
        return cur.rowcount
    finally:
        conn.close()


def init_db() -> None:
    """执行 schema.sql。脚本里全是 IF NOT EXISTS，重复执行安全。"""
    sql = config.SCHEMA_PATH.read_text(encoding="utf-8")
    conn = get_conn()
    try:
        conn.executescript(sql)
        # 老库补列：SQLite 没有 ADD COLUMN IF NOT EXISTS，只能试一次、失败就跳过
        for statement in (
            "ALTER TABLE documents ADD COLUMN ocr_mode TEXT",
            "ALTER TABLE documents ADD COLUMN parse_tier TEXT",
            "ALTER TABLE documents ADD COLUMN parse_seconds REAL",
        ):
            try:
                conn.execute(statement)
            except Exception:
                pass
        conn.commit()
    finally:
        conn.close()
