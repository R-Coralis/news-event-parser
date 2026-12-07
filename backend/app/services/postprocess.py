"""解析产物后处理：把"每页一段文字"变成可检索、可溯源的结构。

产物三样：
  normalized.txt        所有页按顺序拼成的全文（偏移基准，溯源全靠它）
  document_pages        每页的起止偏移 → 能把"偏移"还原成"第几页"
  document_chunks       1800 字一块 + jieba 分词进 FTS5 → 检索的检索单元
"""
from __future__ import annotations

import re
from pathlib import Path

import jieba

from .. import config, db
from .parser import ParseResult

PAGE_SEP = "\n\n"
HEADING_RE = re.compile(r"^\s*(?:[一二三四五六七八九十]+[、.]|\d+[、.]|#+)\s*\S")
SENT_END = "。！？；"


def store_parsed(doc_id: int, result: ParseResult, work_dir: Path) -> dict:
    """把解析结果写进库，返回统计信息。重复调用会覆盖旧数据。"""
    pages = [p for p in result.pages if p.text.strip()]
    if not pages:
        raise ValueError("解析结果为空")

    # 0) 先按字符上限裁剪页，再算偏移——顺序反了会让 source_offset 全部错位
    kept, total = [], 0
    for page in pages:
        size = len(page.text.strip())
        if kept and total + size > config.MAX_DOC_CHARS:
            break
        kept.append(page)
        total += size + len(PAGE_SEP)
    if len(kept) < len(pages):
        print(
            f"[postprocess] 文档 {doc_id} 共 {len(pages)} 页，超过字符上限 "
            f"{config.MAX_DOC_CHARS}，只保留前 {len(kept)} 页",
            flush=True,
        )
    pages = kept

    # 1) 归一化全文 + 每页偏移
    pieces: list[str] = []
    cursor = 0
    page_rows: list[tuple[int, str, int, int]] = []
    for page in pages:
        text = page.text.strip()
        start = cursor
        cursor += len(text)
        page_rows.append((page.page_no, text, start, cursor))
        pieces.append(text)
        cursor += len(PAGE_SEP)

    normalized = PAGE_SEP.join(pieces)
    text_path = work_dir / "normalized.txt"
    text_path.write_text(normalized, encoding="utf-8")

    # 2) 切块
    spans = _split_spans(normalized)
    chunks = []
    for index, (start, end) in enumerate(spans):
        body = normalized[start:end].strip()
        if not body:
            continue
        page_no = _page_of(start, page_rows)
        tokens = " ".join(jieba.cut_for_search(body))
        chunks.append(
            {
                "chunk_index": index,
                "page_start": page_no,
                "page_end": _page_of(end - 1, page_rows),
                "char_start": start,
                "char_end": end,
                "heading_path": _heading_of(body),
                "text": body,
                "fts_text": tokens,
                "token_est": max(1, len(body) // 2),
            }
        )

    # 3) 落库（整体替换，保证重复解析不产生脏数据）
    with db.transaction() as conn:
        conn.execute("DELETE FROM document_chunks WHERE doc_id = ?", (doc_id,))
        conn.execute("DELETE FROM document_pages WHERE doc_id = ?", (doc_id,))
        conn.executemany(
            "INSERT INTO document_pages (doc_id, page_no, text, char_start, char_end) VALUES (?,?,?,?,?)",
            [(doc_id, p, t, s, e) for p, t, s, e in page_rows],
        )
        for chunk in chunks:
            cur = conn.execute(
                """INSERT INTO document_chunks
                   (doc_id, chunk_index, page_start, page_end, char_start, char_end,
                    heading_path, text, fts_text, token_est)
                   VALUES (?,?,?,?,?,?,?,?,?,?)""",
                (
                    doc_id,
                    chunk["chunk_index"],
                    chunk["page_start"],
                    chunk["page_end"],
                    chunk["char_start"],
                    chunk["char_end"],
                    chunk["heading_path"],
                    chunk["text"],
                    chunk["fts_text"],
                    chunk["token_est"],
                ),
            )
            conn.execute(
                "INSERT INTO chunks_fts (rowid, fts_text) VALUES (?, ?)",
                (cur.lastrowid, chunk["fts_text"]),
            )
        conn.execute(
            """UPDATE documents
                  SET status='parsed', page_count=?, char_count=?,
                      normalized_text_path=?, parsed_at=datetime('now','localtime')
                WHERE id=?""",
            (len(page_rows), len(normalized), str(text_path), doc_id),
        )

    return {"pages": len(page_rows), "chars": len(normalized), "chunks": len(chunks)}


# ---------------------------------------------------------------- 切块
def _split_spans(text: str) -> list[tuple[int, int]]:
    """按"段落边界优先、句子边界次之"切块，带固定重叠，避免事件被切断。"""
    size = config.CHUNK_SIZE
    overlap = config.CHUNK_OVERLAP
    spans: list[tuple[int, int]] = []
    start = 0
    total = len(text)

    while start < total:
        end = min(start + size, total)
        if end < total:
            window_low = start + size // 2
            cut = text.rfind("\n\n", window_low, end)
            if cut == -1:
                cut = max(text.rfind(ch, window_low, end) for ch in SENT_END)
            if cut > start:
                end = cut + 1
        spans.append((start, end))
        if end >= total:
            break
        start = max(end - overlap, start + 1)

    return spans


def _page_of(offset: int, page_rows: list[tuple[int, str, int, int]]) -> int:
    for page_no, _text, start, end in page_rows:
        if start <= offset < end:
            return page_no
    return page_rows[-1][0] if page_rows else 1


def _heading_of(body: str) -> str:
    for line in body.splitlines()[:6]:
        if HEADING_RE.match(line):
            return line.strip()[:60]
    return ""


DATE_RE = re.compile(
    r"(20\d{2})\s*年\s*(\d{1,2})\s*月(?:\s*(\d{1,2})\s*日)?"
    r"|(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})"
)


def guess_doc_date(text: str) -> str | None:
    """取全文第一个出现的日期，作为"事件时间未知时的回填值"。"""
    match = DATE_RE.search(text[:4000])
    if not match:
        return None
    if match.group(1):
        year, month, day = match.group(1), match.group(2), match.group(3)
        return f"{year}-{int(month):02d}-{int(day):02d}" if day else f"{year}-{int(month):02d}"
    return f"{match.group(4)}-{int(match.group(5)):02d}-{int(match.group(6)):02d}"
