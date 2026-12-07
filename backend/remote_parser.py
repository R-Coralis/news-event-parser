"""远程解析服务：跑在有大内存/独显那台机器上（队友的 32GB + 4060）。

主服务通过 PARSER_BACKEND=remote + PARSER_REMOTE_URL 调它。
只暴露一个接口：POST /parse 收一个 PDF，返回每页文字 + markdown。

启动（在那台机器上）：
  cd backend
  python -m uvicorn remote_parser:app --host 0.0.0.0 --port 8100
主服务配置：
  PARSER_BACKEND=remote
  PARSER_REMOTE_URL=http://<那台机器的IP>:8100
"""
from __future__ import annotations

import tempfile
from pathlib import Path

from fastapi import FastAPI, File, UploadFile

from app.services import parser

app = FastAPI(title="MinerU 远程解析服务")


@app.get("/health")
def health():
    return {"ok": True, "engine": parser._mineru_command()}


@app.post("/parse")
async def parse(file: UploadFile = File(...)):
    with tempfile.TemporaryDirectory(prefix="mineru_") as tmp:
        tmp_path = Path(tmp)
        pdf_path = tmp_path / (file.filename or "input.pdf")
        pdf_path.write_bytes(await file.read())

        # 直接调本机 MinerU，不经过 parse_pdf()：
        # 避免这台机器自己也配了 PARSER_BACKEND=remote 时出现自我递归
        try:
            result = parser._parse_mineru(pdf_path, tmp_path / "out")
        except Exception as exc:
            print(f"[remote] MinerU 失败，降级 pymupdf：{exc}", flush=True)
            result = parser._parse_pymupdf(pdf_path, tmp_path / "out")

        return {
            "engine": result.engine,
            "md": result.md_text,
            "pages": [{"page_no": p.page_no, "text": p.text} for p in result.pages],
        }
