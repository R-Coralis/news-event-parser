"""初始化数据库 + 建一个管理员账号。

用法：
  cd backend
  python scripts/init_db.py                 # 只建表
  python scripts/init_db.py admin 123456    # 建表并创建/重置管理员
"""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import config, db, security  # noqa: E402


def main() -> None:
    config.ensure_dirs()
    db.init_db()
    print(f"建表完成：{config.DB_PATH}")

    if len(sys.argv) >= 3:
        username, password = sys.argv[1], sys.argv[2]
        existing = db.query_one("SELECT id FROM users WHERE username=?", (username,))
        if existing:
            db.execute(
                "UPDATE users SET password_hash=?, role='admin' WHERE id=?",
                (security.hash_password(password), existing["id"]),
            )
            print(f"已重置管理员：{username}")
        else:
            with db.transaction() as conn:
                conn.execute(
                    "INSERT INTO users (username, password_hash, display_name, role) VALUES (?,?,?,'admin')",
                    (username, security.hash_password(password), username),
                )
            print(f"已创建管理员：{username} / {password}")


if __name__ == "__main__":
    main()
