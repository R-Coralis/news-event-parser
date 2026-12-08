"""PDF 解析适配层。

三种后端，按优先级尝试，任何一环失败都往下退，保证"链路永远能跑通"：
  remote  → 另一台机器上的解析服务（有 32GB 内存/独显那台，质量最好）
  local   → 本机 mineru 命令行（需要 pip install mineru）
  pymupdf → 纯文本兜底（一定能跑，但双栏/表格会乱，只用于保命）

MinerU 4.3 实测踩到两个坑，这里都处理了：
  1. 不加 --format 时只输出 markdown.md，拿不到分页结构 → 溯源只能定位到第 1 页。
     所以优先用 --format zip（内含 structured_content.json / middle_json.json），失败再退回纯 md。
  2. markdown 里会把图片内联成 data:image/...;base64,...，
     一篇图文稿能撑到 300 万字符 → 切块上千、token 直接烧光。必须清洗掉。
"""
from __future__ import annotations

import json
import re
import shutil
import subprocess
import zipfile
from dataclasses import dataclass, field
from pathlib import Path

import httpx

from .. import config
from . import settings as runtime_settings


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


# 内联 base64 图片：从 data: 到右括号，长度阈值设大一点避免误伤正常文本
DATA_URI_RE = re.compile(r"!\[[^\]]*\]\(\s*data:image/[^)]*\)")
BLOB_RE = re.compile(r"data:image/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]{200,}")
IMG_LINK_RE = re.compile(r"!\[[^\]]*\]\([^)]*\)")


def _sanitize(text: str) -> str:
    """去掉图片数据，只保留文字。图片交给 OCR/版面模型处理，不进正文。"""
    if not text:
        return ""
    cleaned = DATA_URI_RE.sub("", text)
    cleaned = BLOB_RE.sub("", cleaned)
    cleaned = IMG_LINK_RE.sub("", cleaned)
    cleaned = re.sub(r"\n{3,}", "\n\n", cleaned)
    return cleaned.strip()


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
def decide_ocr_mode(pdf_path: Path) -> str:
    """决定这一篇要不要跑 OCR。

    文本型 PDF（网页另存、Word 导出）本身带文本层，硬跑 OCR 是纯浪费：
    同一篇 12 页的稿子，ocr 模式比 txt 慢一截，识别质量还未必更好。
    只有扫描件/截图型才真的需要 OCR。
    """
    mode = runtime_settings.parser_options()["ocr_mode"]
    if mode != "auto":
        return mode

    try:
        import pymupdf
    except ImportError:
        return "txt"

    try:
        with pymupdf.open(str(pdf_path)) as doc:
            chars = 0
            for index, page in enumerate(doc):
                if index >= 5:
                    break
                chars += len(page.get_text("text").strip())
        # 扫描件往往只有页码/水印，前 5 页合计通常不到 100 字；
        # 文本型稿子哪怕很短也远超这个数，所以阈值压到 100 更稳。
        return "txt" if chars >= 100 else "ocr"
    except Exception:
        return "txt"


def _mineru_commands(pdf_path: Path) -> list[tuple[str, list[str]]]:
    """按优先级返回候选命令。第一条带 --format zip，能拿到分页结构。"""
    options = runtime_settings.parser_options()
    mode = decide_ocr_mode(pdf_path)
    print(f"[parser] {pdf_path.name} 采用 tier={options['tier']} ocr-mode={mode}", flush=True)

    cmds: list[tuple[str, list[str]]] = []
    if shutil.which("mineru-kit"):
        base = [
            "mineru-kit", "parse", "{pdf}", "-o", "{out}",
            "--tier", options["tier"],
            "--ocr-mode", mode,
        ]
        cmds.append(("mineru-kit", base + ["--format", "zip"]))
        cmds.append(("mineru-kit", base))
    if shutil.which("mineru"):
        # 2.x/3.x
        cmds.append(("mineru", ["mineru", "-p", "{pdf}", "-o", "{out}", "-m", "auto", "-l", "ch"]))
    return cmds


def _parse_mineru(pdf_path: Path, work_dir: Path) -> ParseResult:
    candidates = _mineru_commands(pdf_path)
    if not candidates:
        raise RuntimeError("没有安装 mineru，命令不存在")

    last_error = ""
    for index, (engine, template) in enumerate(candidates, start=1):
        out_dir = work_dir / f"try{index}"
        out_dir.mkdir(parents=True, exist_ok=True)
        cmd = [part.format(pdf=str(pdf_path), out=str(out_dir)) for part in template]
        try:
            proc = subprocess.run(
                cmd,
                cwd=str(out_dir),
                capture_output=True,
                text=True,
                timeout=1800,
                encoding="utf-8",
                errors="replace",
            )
            if proc.returncode != 0:
                raise RuntimeError((proc.stderr or proc.stdout or "mineru 返回非零")[-400:])

            _unzip_outputs(out_dir)
            pages = _read_structured(out_dir)
            md_text = _sanitize(_read_markdown(out_dir))

            if pages:
                return ParseResult(engine=engine, pages=pages, md_text=md_text)

            if md_text:
                # 拿不到分页：退化成单页，但明确告知调用方，别装作正常
                print(
                    f"[parser] {pdf_path.name}: 只拿到 markdown，没有结构化 JSON，"
                    f"分页信息丢失（溯源将只能定位到第 1 页）",
                    flush=True,
                )
                return ParseResult(
                    engine=engine,
                    pages=[Page(page_no=1, text=md_text)],
                    md_text=md_text,
                    note="未取得分页结构，溯源只能定位到第 1 页",
                )
            raise RuntimeError("mineru 跑完但没找到可读的输出文件")
        except Exception as exc:
            last_error = str(exc)
            print(f"[parser] 尝试 {index}（{' '.join(template[:2])}）失败：{exc}"[:300], flush=True)

    raise RuntimeError(last_error or "mineru 全部尝试均失败")


def _unzip_outputs(out_dir: Path) -> None:
    """4.x 的 --format zip 会产出一个压缩包，里面有结构化 JSON。"""
    for archive in out_dir.rglob("*.zip"):
        target = archive.parent / (archive.stem + "_unzipped")
        try:
            with zipfile.ZipFile(archive) as zf:
                zf.extractall(target)
        except Exception as exc:
            print(f"[parser] 解压 {archive.name} 失败：{exc}", flush=True)


def _read_structured(work_dir: Path) -> list[Page]:
    """优先 structured_content.json（4.x），其次 middle_json.json，最后 2.x 的 content_list。"""
    for pattern in ("structured_content.json", "middle_json.json"):
        for path in sorted(work_dir.rglob(pattern)):
            pages = _pages_from_json(path)
            if pages:
                return pages

    for path in sorted(work_dir.rglob("*content_list.json")):
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError):
            continue
        if not isinstance(data, list):
            continue
        by_page: dict[int, list[str]] = {}
        for block in data:
            page_idx = int(block.get("page_idx", 0))
            text = (block.get("text") or "").strip()
            if text:
                by_page.setdefault(page_idx, []).append(text)
        if by_page:
            return [Page(page_no=k + 1, text="\n".join(v)) for k, v in sorted(by_page.items())]

    return []


def _pages_from_json(path: Path) -> list[Page]:
    """兼容 structured_content（block.content 是字符串）与 middle_json（content 是数组）。"""
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, UnicodeDecodeError):
        return []

    raw_pages = data.get("pages") if isinstance(data, dict) else None
    if not raw_pages:
        return []

    pages: list[Page] = []
    for page in raw_pages:
        text = _blocks_text(page.get("blocks", []))
        text = _sanitize(text)
        if text:
            pages.append(Page(page_no=int(page.get("page_idx", len(pages))) + 1, text=text))
    return pages


def _blocks_text(blocks) -> str:
    """把一个页面的 blocks 拼成纯文本，跳过纯图片块。"""
    pieces: list[str] = []
    for block in blocks or []:
        if not isinstance(block, dict):
            continue
        if block.get("type") in ("image", "figure", "chart"):
            continue
        content = block.get("content")
        if isinstance(content, str):
            pieces.append(content)
        elif isinstance(content, list):
            for item in content:
                if isinstance(item, dict):
                    if item.get("type") in ("image", "image_base64"):
                        continue
                    value = item.get("content")
                    if isinstance(value, str):
                        pieces.append(value)
                elif isinstance(item, str):
                    pieces.append(item)
    return "\n".join(p.strip() for p in pieces if p and p.strip())


def _read_markdown(work_dir: Path) -> str:
    for name in ("markdown.md", "full.md"):
        for path in sorted(work_dir.rglob(name)):
            return path.read_text(encoding="utf-8", errors="replace")
    candidates = sorted(work_dir.rglob("*.md"))
    return candidates[0].read_text(encoding="utf-8", errors="replace") if candidates else ""


# ---------------------------------------------------------------- 兜底
def _parse_pymupdf(pdf_path: Path, work_dir: Path) -> ParseResult:
    try:
        import pymupdf
    except ImportError:
        try:
            import fitz as pymupdf  # 老版本
        except ImportError as exc:
            raise RuntimeError("PyMuPDF 也没装，无法解析 PDF") from exc

    pages: list[Page] = []
    with pymupdf.open(str(pdf_path)) as doc:
        for index, page in enumerate(doc):
            text = page.get_text("text").strip()
            if text:
                pages.append(Page(page_no=index + 1, text=text))

    if not pages:
        raise RuntimeError("PDF 里没有文本层（可能是扫描件），请改用 OCR 档解析")

    md_text = "\n\n".join(f"<!-- page {p.page_no} -->\n{p.text}" for p in pages)
    note = "PyMuPDF 兜底：只取文本层，双栏/表格顺序可能不准"
    return ParseResult(engine="pymupdf", pages=pages, md_text=md_text, note=note)
