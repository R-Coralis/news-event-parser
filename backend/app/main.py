"""FastAPI 入口。

启动：
  cd backend
  python -m uvicorn app.main:app --reload --port 8000
自动生成的接口文档在 http://127.0.0.1:8000/docs ，开发期先用它调后端，不用等前端。
"""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import config, db
from .api import admin, auth, documents, reports, tasks


@asynccontextmanager
async def lifespan(_: FastAPI):
    config.ensure_dirs()
    db.init_db()
    print(f"[startup] DB={config.DB_PATH}  PARSER={config.PARSER_BACKEND}  LLM_MOCK={config.LLM_MOCK}")
    yield


app = FastAPI(title="新闻事件智能解析系统", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.ALLOWED_ORIGINS or ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

for router in (auth.router, documents.router, tasks.router, reports.router, admin.router):
    app.include_router(router)


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "parser_backend": config.PARSER_BACKEND,
        "llm_mock": config.LLM_MOCK,
        "model": config.LLM_MODEL,
    }


# ---------------------------------------------------------------- 前端静态文件（构建后）
DIST: Path = config.PROJECT_ROOT / "frontend" / "dist"
if DIST.exists():
    if (DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(DIST / "assets")), name="assets")

    @app.get("/{full_path:path}")
    def spa(full_path: str):
        if full_path.startswith("api"):
            raise HTTPException(status_code=404, detail="接口不存在")
        candidate = DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(str(candidate))
        return FileResponse(str(DIST / "index.html"))
