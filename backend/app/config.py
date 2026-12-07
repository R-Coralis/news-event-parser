"""全局配置。

所有路径从 BASE_DIR 派生，不写绝对路径，保证项目可整体迁移到另一台机器。
敏感信息（API Key）只从环境变量 / 根目录 .env 读取，不进代码、不进 git。
"""
import os
from pathlib import Path

from dotenv import load_dotenv

# backend/ 目录
BASE_DIR = Path(__file__).resolve().parent.parent
# 项目根目录
PROJECT_ROOT = BASE_DIR.parent

load_dotenv(PROJECT_ROOT / ".env")

# ---------- 路径 ----------
DATA_DIR = Path(os.getenv("DATA_DIR") or (PROJECT_ROOT / "data"))
UPLOAD_DIR = DATA_DIR / "uploads"
PARSED_DIR = DATA_DIR / "parsed"
EXPORT_DIR = DATA_DIR / "exports"
DB_PATH = Path(os.getenv("DB_PATH") or (PROJECT_ROOT / "app.db"))
SCHEMA_PATH = BASE_DIR / "schema.sql"

# ---------- 大模型 ----------
DASHSCOPE_API_KEY = os.getenv("DASHSCOPE_API_KEY", "")
DASHSCOPE_BASE_URL = os.getenv(
    "DASHSCOPE_BASE_URL", "https://dashscope.aliyuncs.com/compatible-mode/v1"
)
LLM_MODEL = os.getenv("LLM_MODEL", "qwen-plus")

# ---------- PDF 解析 ----------
# local：调用本机 mineru 命令行；remote：调用另一台机器上的解析服务
PARSER_BACKEND = os.getenv("PARSER_BACKEND", "local")
PARSER_REMOTE_URL = os.getenv("PARSER_REMOTE_URL", "")
PARSER_TIER = os.getenv("PARSER_TIER", "flash")
# auto：先看 PDF 有没有文本层，有就走 txt（快得多），没有才跑 OCR
PARSER_OCR_MODE = os.getenv("PARSER_OCR_MODE", "auto")

# ---------- 大模型行为 ----------
# LLM_MOCK=1 时完全不发网络请求，用规则生成"像样"的结果。
# 用途：没有 key、断网、额度耗尽时仍能把整条链路演示完。
LLM_MOCK = os.getenv("LLM_MOCK", "0") in ("1", "true", "True", "yes")
LLM_TEMPERATURE = float(os.getenv("LLM_TEMPERATURE", "0.2"))
LLM_TIMEOUT = float(os.getenv("LLM_TIMEOUT", "120"))
# 单任务 token 预算（超出后停止继续抽取，防止额度被一次任务吃光）
LLM_TASK_TOKEN_BUDGET = int(os.getenv("LLM_TASK_TOKEN_BUDGET", "200000"))

# ---------- 检索 / 切块 ----------
CHUNK_SIZE = int(os.getenv("CHUNK_SIZE", "1800"))
CHUNK_OVERLAP = int(os.getenv("CHUNK_OVERLAP", "150"))
RETRIEVE_TOP_N = int(os.getenv("RETRIEVE_TOP_N", "8"))
FTS_CANDIDATES = int(os.getenv("FTS_CANDIDATES", "16"))
# 单篇文档正文上限（字符）。超过就截断，防止 base64 之类的东西把切块数撑到上千。
MAX_DOC_CHARS = int(os.getenv("MAX_DOC_CHARS", "400000"))

# ---------- 服务 ----------
SECRET_KEY = os.getenv("SECRET_KEY", "dev-only-change-me")
HOST = os.getenv("HOST", "127.0.0.1")
PORT = int(os.getenv("PORT", "8000"))
MAX_UPLOAD_MB = int(os.getenv("MAX_UPLOAD_MB", "50"))
MAX_UPLOAD_FILES = int(os.getenv("MAX_UPLOAD_FILES", "5"))
# worker 轮询间隔（秒）
WORKER_POLL_SECONDS = float(os.getenv("WORKER_POLL_SECONDS", "1.5"))
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv(
        "ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    ).split(",")
    if o.strip()
]


def ensure_dirs() -> None:
    """启动时确保运行期目录存在（git 里只保留 .gitkeep）。"""
    for path in (DATA_DIR, UPLOAD_DIR, PARSED_DIR, EXPORT_DIR):
        path.mkdir(parents=True, exist_ok=True)
