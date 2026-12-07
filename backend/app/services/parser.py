"""PDF 解析适配层。

三种后端，按优先级尝试，任何一环失败都往下退，保证"链路永远能跑通"：
  remote  → 另一台机器上的解析服务（有 32GB 内存/独显那台，质量最好）
  local   → 本机 mineru 命令行（需要 pip install mineru）
  pymupdf → 纯文本兜底（一定能跑，但双栏/表格会乱，只用于保命）

对外只暴露 parse_pdf()，返回"每页一段文字"，上层不关心是谁解析的。
"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from dataclasses import dataclass, field
from pathlib import Path

import httpx

from .. import config


@dataclass
class Page:
    page_no: int
    text: str


@dataclass
class ParseResult:
    engine: str
    pages: list[Page] = field(default_factory=list)
    md_text: str = ""
    note: str = ""


def parse_pdf(pdf_path: Path, work_dir: Path) -> ParseResult:
    work_dir.mkdir(parents=True, exist_ok=True)

    if config.PARSER_BACKEND == "remote" and config.PARSER_REMOTE_URL:
        try:
            return _parse_remote(pdf_path, work_dir)
        except Exception as exc:  # 远端挂了不能拖垮任务
            print(f"[parser] 远程解析失败，转本机：{exc}", flush=True)

    try:
        return _parse_mineru(pdf_path, work_dir)
    except Exception as exc:
        print(f"[parser] MinerU 不可用，降级 pymupdf：{exc}", flush=True)

    return _parse_pymupdf(pdf_path, work_dir)


# ---------------------------------------------------------------- 远程
def _parse_remote(pdf_path: Path, work_dir: Path) -> ParseResult:
    url = f"{config.PARSER_REMOTE_URL.rstrip('/')}/parse"
    with httpx.Client(timeout=1800) as client:
        with pdf_path.open("rb") as fh:
            resp = client.post(url, files={"file": (pdf_path.name, fh, "application/pdf")})
    resp.raise_for_status()
    data = resp.json()
    pages = [Page(page_no=i + 1, text=p.get("text", "")) for i, p in enumerate(data.get("pages", []))]
    if not pages:
        raise RuntimeError("远程服务没返回任何页")
    return ParseResult(engine="mineru-remote", pages=pages, md_text=data.get("md", ""))


# ---------------------------------------------------------------- 本机 MinerU
def _mineru_command() -> list[str] | None:
    """兼容 4.x（mineru-kit）与 2.x（mineru）两套命令。"""
    if shutil.which("mineru-kit"):
        return [
            "mineru-kit", "parse", "{pdf}",
            "-o", "{out}",
            "--tier", config.PARSER_TIER,
            "--ocr-mode", config.PARSER_OCR_MODE,
        ]
    if shutil.which("mineru"):
        return ["mineru", "-p", "{pdf}", "-o", "{out}", "-m", "auto", "-l", "ch"]
    return None


def _parse_mineru(pdf_path: Path, work_dir: Path) -> ParseResult:
    template = _mineru_command()
    if not template:
        raise RuntimeError("没有安装 mineru，命令不存在")

    cmd = [part.format(pdf=str(pdf_path), out=str(work_dir)) for part in template]
    proc = subprocess.run(
        cmd,
        cwd=str(work_dir),
        capture_output=True,
        text=True,
        timeout=1800,
        encoding="utf-8",
        errors="replace",
    )
    if proc.returncode != 0:
        raise RuntimeError((proc.stderr or proc.stdout or "mineru 返回非零")[-400:])

    pages = _read_structured(work_dir)
    md_text = _read_markdown(work_dir)
    if not pages and md_text:
        pages = [Page(page_no=1, text=md_text)]
    if not pages:
        raise RuntimeError("mineru 跑完但没找到可读的输出文件")

    engine = "mineru" if template[0] == "mineru" else "mineru-kit"
    return ParseResult(engine=engine, pages=pages, md_text=md_text)


def _read_structured(work_dir: Path) -> list[Page]:
    """兼容 4.x structured_content.json 与 2.x/3.x *_content_list.json。"""
    pages: list[Page] = []

    for path in sorted(work_dir.rglob("structured_content.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        for page in data.get("pages", []):
            blocks = page.get("blocks", [])
            text = "\n".join(
                str(block.get("content", "")).strip()
                for block in blocks
                if str(block.get("content", "")).strip()
            )
            if text:
                pages.append(Page(page_no=int(page.get("page_idx", len(pages))) + 1, text=text))
        if pages:
            return pages

    for path in sorted(work_dir.rglob("*content_list.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        by_page: dict[int, list[str]] = {}
        for block in data if isinstance(data, list) else []:
            page_idx = int(block.get("page_idx", 0))
            text = (block.get("text") or "").strip()
            if text:
                by_page.setdefault(page_idx, []).append(text)
        if by_page:
            return [Page(page_no=k + 1, text="\n".join(v)) for k, v in sorted(by_page.items())]

    return pages


def _read_markdown(work_dir: Path) -> str:
    for name in ("markdown.md", "full.md"):
        for path in sorted(work_dir.rglob(name)):
            return path.read_text(encoding="utf-8", errors="replace")
    candidates = sorted(work_dir.rglob("*.md"))
    return candidates[0].read_text(encoding="utf-8", errors="replace") if candidates else ""


# ---------------------------------------------------------------- 兜底
def _parse_pymupdf(pdf_path: Path, work_dir: Path) -> ParseResult:
    try:
        import fitz  # PyMuPDF
    except ImportError as exc:
        raise RuntimeError("PyMuPDF 也没装，无法解析 PDF") from exc

    pages: list[Page] = []
    with fitz.open(str(pdf_path)) as doc:
        for index, page in enumerate(doc):
            text = page.get_text("text").strip()
            if text:
                pages.append(Page(page_no=index + 1, text=text))

    if not pages:
        raise RuntimeError("PDF 里没有文本层（可能是扫描件），请改用 OCR 档解析")

    md_text = "\n\n".join(f"<!-- page {p.page_no} -->\n{p.text}" for p in pages)
    note = "PyMuPDF 兜底：只取文本层，双栏/表格顺序可能不准"
    return ParseResult(engine="pymupdf", pages=pages, md_text=md_text, note=note)
