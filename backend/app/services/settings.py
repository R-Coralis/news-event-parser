"""运行期可改的配置。

.env 里有 API Key，不能进 git，改一次要登服务器手改，很别扭。
所以"解析档位""OCR 模式"这类纯参数放数据库：管理员在网页里点一下就行，
优先级高于 .env（.env 当默认值）。

读取时机是"每次解析"，所以改完只影响下一次解析，不需要重启服务。
"""
from __future__ import annotations

from .. import config, db

# 允许的取值，防止前端传脏数据
ALLOWED = {
    "parser_ocr_mode": {"auto", "txt", "ocr"},
    "parser_tier": {"flash", "standard"},
}


def get_value(key: str) -> str | None:
    try:
        row = db.query_one("SELECT value FROM settings WHERE key=?", (key,))
        return row["value"] if row else None
    except Exception:
        # 老库还没建 settings 表时不要炸
        return None


def set_value(key: str, value: str) -> None:
    if key not in ALLOWED:
        raise ValueError(f"不支持的配置项：{key}")
    if value not in ALLOWED[key]:
        raise ValueError(f"{key} 只能是 {'/'.join(sorted(ALLOWED[key]))}")
    db.execute(
        """INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now','localtime'))
           ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at""",
        (key, value),
    )


def parser_options() -> dict:
    """解析相关参数的最终取值：数据库优先，没有就用 .env。"""
    return {
        "ocr_mode": get_value("parser_ocr_mode") or config.PARSER_OCR_MODE,
        "tier": get_value("parser_tier") or config.PARSER_TIER,
    }


def env_defaults() -> dict:
    return {"ocr_mode": config.PARSER_OCR_MODE, "tier": config.PARSER_TIER}
