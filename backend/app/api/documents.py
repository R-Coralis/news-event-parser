"""文档：上传、列表、正文查看、重新解析、删除。

上传要点：
  - 一次最多 5 个、单个 ≤50MB、必须是真的 PDF（查 magic bytes 而不是只看后缀）
  - 同用户同文件 sha1 相同 → 直接复用已解析结果，演示时秒出
"""
from __future__ import annotations

import hashlib
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status

from .. import config, db, deps
from ..services import parser, pipeline
from ..services import settings as runtime_settings

router = APIRouter(prefix="/api/documents", tags=["documents"])


@router.post("")
async def upload(files: list[UploadFile] = File(...), user: dict = Depends(deps.current_user)):
    if len(files) > config.MAX_UPLOAD_FILES:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, f"一次最多上传 {config.MAX_UPLOAD_FILES} 个文件")
    config.ensure_dirs()

    saved, errors = [], []
    for item in files:
        name = item.filename or "unnamed.pdf"
        if not name.lower().endswith(".pdf"):
            errors.append(f"{name}：只接受 PDF")
            continue

        content = await item.read()
        if len(content) > config.MAX_UPLOAD_MB * 1024 * 1024:
            errors.append(f"{name}：超过 {config.MAX_UPLOAD_MB}MB")
            continue
        if not content[:5].startswith(b"%PDF-"):
            errors.append(f"{name}：不是有效的 PDF 文件")
            continue

        digest = hashlib.sha1(content).hexdigest()
        existing = db.query_one(
            "SELECT * FROM documents WHERE user_id=? AND file_hash=?", (user["id"], digest)
        )
        if existing:
            if existing["status"] in ("uploaded", "failed"):
                db.execute("UPDATE documents SET status='uploaded' WHERE id=?", (existing["id"],))
                pipeline.queue_parse(existing["id"])
            saved.append({**_doc_public(existing), "reused": True})
            continue

        stored_name = f"{uuid.uuid4().hex}.pdf"
        stored_path = config.UPLOAD_DIR / stored_name
        stored_path.write_bytes(content)

        # 上传时先读一次页数：解析前就能给前端一个"总页数"，用来估进度
        page_count = _count_pages(stored_path)
        ocr_mode = parser.decide_ocr_mode(stored_path)

        with db.transaction() as conn:
            cur = conn.execute(
                """INSERT INTO documents (user_id, original_filename, stored_path, file_hash,
                                          file_size, page_count, ocr_mode)
                   VALUES (?,?,?,?,?,?,?)""",
                (user["id"], name, str(stored_path), digest, len(content), page_count, ocr_mode),
            )
            doc_id = cur.lastrowid
        pipeline.queue_parse(doc_id)
        saved.append({**_doc_public(_get(doc_id, user)), "reused": False})

    return {"documents": saved, "errors": errors}


@router.get("")
def list_documents(user: dict = Depends(deps.current_user)):
    rows = db.query_all(
        """SELECT d.*,
                  (SELECT COUNT(*) FROM document_chunks c WHERE c.doc_id = d.id) AS chunk_count
             FROM documents d
            WHERE d.user_id = ?
            ORDER BY d.id DESC""",
        (user["id"],),
    )
    return {"items": [_doc_public(r) for r in rows]}


@router.get("/parse-stats")
def parse_stats(user: dict = Depends(deps.current_user)):
    """按「档位 + OCR 模式」统计历史解析速度（秒/页），前端用它算进度条。

    standard/ocr 和 flash/txt 能差十倍，写死一个常数必然对不上。
    用中位数而不是平均数：worker 刚启动时第一次解析要加载模型（几十秒），
    这种冷启动样本会把平均值拉得没法看。
    """
    from datetime import datetime

    from statistics import median

    rows = db.query_all(
        """SELECT COALESCE(parse_tier, 'unknown') AS tier,
                  COALESCE(ocr_mode, 'unknown')   AS mode,
                  parse_seconds, page_count, parsed_at
             FROM documents
            WHERE parse_seconds IS NOT NULL AND parse_seconds > 0 AND page_count > 0
              -- 只统计 MinerU：PyMuPDF 是兜底方案，快得离谱，混进来会把估算拉偏
              AND parse_engine LIKE '%mineru%'"""
    )

    buckets: dict[str, list[float]] = {}
    all_rates: list[float] = []
    latest = None
    for row in rows:
        rate = row["parse_seconds"] / row["page_count"]
        buckets.setdefault(f"{row['tier']}|{row['mode']}", []).append(rate)
        all_rates.append(rate)
        stamp = row.get("parsed_at")
        if stamp and (latest is None or stamp > latest):
            latest = stamp

    groups = {key: round(median(values), 2) for key, values in buckets.items()}

    # 冷启动判断：15 分钟内没解析过，说明模型没在显存里，第一篇要多等一截
    cold = True
    if latest:
        try:
            cold = (datetime.now() - datetime.strptime(latest, "%Y-%m-%d %H:%M:%S")).total_seconds() > 900
        except ValueError:
            cold = True

    return {
        "options": runtime_settings.parser_options(),
        "groups": groups,
        "overall": round(median(all_rates), 2) if all_rates else None,
        "cold": cold,
        "samples": len(rows),
    }


@router.get("/{doc_id}")
def get_document(doc_id: int, user: dict = Depends(deps.current_user)):
    doc = _get(doc_id, user)
    return _doc_public(doc)


@router.get("/{doc_id}/pages")
def get_pages(
    doc_id: int,
    page: int | None = Query(default=None),
    user: dict = Depends(deps.current_user),
):
    _get(doc_id, user)
    if page:
        row = db.query_one(
            "SELECT page_no, text, char_start, char_end FROM document_pages WHERE doc_id=? AND page_no=?",
            (doc_id, page),
        )
        return {"page": row}
    rows = db.query_all(
        "SELECT page_no, char_start, char_end, length(text) AS chars FROM document_pages WHERE doc_id=? ORDER BY page_no",
        (doc_id,),
    )
    return {"pages": rows}


@router.get("/{doc_id}/context")
def get_context(
    doc_id: int,
    start: int = Query(...),
    end: int = Query(...),
    user: dict = Depends(deps.current_user),
    window: int = Query(default=300),
):
    """溯源用：给定全文偏移，返回该页的文字和要被高亮的区间。"""
    _get(doc_id, user)
    page = db.query_one(
        "SELECT page_no, text, char_start FROM document_pages WHERE doc_id=? AND char_start<=? ORDER BY char_start DESC LIMIT 1",
        (doc_id, start),
    )
    if not page:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "偏移不在任何页内")

    offset = max(0, start - page["char_start"])
    left = max(0, offset - window)
    right = min(len(page["text"]), max(offset, end - page["char_start"]) + window)
    return {
        "page": page["page_no"],
        "text": page["text"][left:right],
        "highlight_start": offset - left,
        "highlight_end": max(offset + 1, end - page["char_start"]) - left,
    }


@router.post("/{doc_id}/reparse")
def reparse(doc_id: int, user: dict = Depends(deps.current_user)):
    _get(doc_id, user)
    db.execute("UPDATE documents SET status='uploaded', parse_error=NULL WHERE id=?", (doc_id,))
    pipeline.queue_parse(doc_id)
    return {"ok": True}


@router.delete("/{doc_id}")
def delete_document(doc_id: int, user: dict = Depends(deps.current_user)):
    # 删除是破坏性操作，只允许本人执行；管理员看得到但不代删
    doc = db.query_one(
        "SELECT * FROM documents WHERE id=? AND user_id=?", (doc_id, user["id"])
    )
    if not doc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "文档不存在")
    db.execute("DELETE FROM documents WHERE id=?", (doc_id,))
    Path(doc["stored_path"]).unlink(missing_ok=True)
    return {"ok": True}


# ---------------------------------------------------------------- 内部
def _count_pages(path: Path) -> int:
    """上传时数一下页数，纯本地操作，几十毫秒。拿不到就返回 0。"""
    try:
        import pymupdf

        with pymupdf.open(str(path)) as doc:
            return doc.page_count
    except Exception:
        return 0


def _get(doc_id: int, user: dict) -> dict:
    if deps.is_admin(user):
        doc = db.query_one("SELECT * FROM documents WHERE id=?", (doc_id,))
    else:
        doc = db.query_one(
            "SELECT * FROM documents WHERE id=? AND user_id=?", (doc_id, user["id"])
        )
    if not doc:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "文档不存在")
    return doc


def _doc_public(row: dict) -> dict:
    return {
        "id": row["id"],
        "original_filename": row["original_filename"],
        "file_size": row.get("file_size", 0),
        "page_count": row.get("page_count", 0),
        "char_count": row.get("char_count", 0),
        "status": row["status"],
        "parse_engine": row.get("parse_engine"),
        "parse_error": row.get("parse_error"),
        "chunk_count": row.get("chunk_count"),
        "created_at": row.get("created_at"),
        "ocr_mode": row.get("ocr_mode"),
        "parse_tier": row.get("parse_tier"),
        "parse_seconds": row.get("parse_seconds"),
    }
