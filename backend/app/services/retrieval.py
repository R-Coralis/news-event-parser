"""检索层：把"用户的一句话"变成"几个相关段落"。

流程：改写关键词 → FTS5(BM25) 召回 → 补相邻块 → 截断到 N 块。
故意不用向量检索：本场景问题多是"某事件的经过/时间"，关键词覆盖率高，
而向量库要多一份 embedding 额度和切片调参，两周内做不稳。接口留好了，
以后换实现只改这个文件。
"""
from __future__ import annotations

import jieba

from .. import config, db
from . import llm

REWRITE_SYSTEM = """你是检索助手。把用户的问题改写成用于全文检索的关键词。
只输出 JSON：{"keywords": ["词1", "词2"]}
要求：2~6 个词，包含实体名、机构名、动作词，不要整句，不要标点。"""

STOPWORDS = {
    "的", "了", "是", "在", "和", "与", "有", "什么", "如何", "哪些", "这个", "那个",
    "事件", "经过", "原因", "结果", "情况", "一下", "请问", "我们", "他们",
}


def rewrite_query(query: str) -> list[str]:
    data = llm.chat_json(REWRITE_SYSTEM, f"问题：{query}")
    words = [str(w).strip() for w in data.get("keywords", []) if str(w).strip()]
    if not words:
        words = [w for w in jieba.cut(query) if len(w) >= 2 and w not in STOPWORDS]
    # 去重、保序
    seen, result = set(), []
    for word in words:
        if word not in seen:
            seen.add(word)
            result.append(word)
    return result[:6]


def search(keywords: list[str], doc_ids: list[int], limit: int) -> list[dict]:
    if not keywords or not doc_ids:
        return []

    expr = _fts_expr(keywords)
    placeholders = ",".join("?" * len(doc_ids))
    sql = f"""
        SELECT c.*, bm25(chunks_fts) AS rank
          FROM chunks_fts
          JOIN document_chunks c ON c.id = chunks_fts.rowid
         WHERE chunks_fts MATCH ?
           AND c.doc_id IN ({placeholders})
         ORDER BY rank
         LIMIT ?
    """
    try:
        rows = db.query_all(sql, (expr, *doc_ids, limit))
    except Exception:  # FTS 语法异常（极端符号）时退化为 LIKE
        rows = _like_search(keywords, doc_ids, limit)

    for row in rows:
        row["score"] = round(-float(row.get("rank") or 0), 4)
    return rows


def _fts_expr(keywords: list[str]) -> str:
    parts = []
    for word in keywords:
        safe = word.replace('"', '""').strip()
        if safe:
            parts.append(f'"{safe}"')
    return " OR ".join(parts) or '""'


def _like_search(keywords: list[str], doc_ids: list[int], limit: int) -> list[dict]:
    placeholders = ",".join("?" * len(doc_ids))
    like = " OR ".join(["text LIKE ?"] * len(keywords))
    params = [f"%{w}%" for w in keywords] + doc_ids + [limit]
    return db.query_all(
        f"SELECT *, 0 AS rank FROM document_chunks WHERE ({like}) AND doc_id IN ({placeholders}) LIMIT ?",
        tuple(params),
    )


def expand_neighbors(chunks: list[dict]) -> list[dict]:
    """命中块的左右各带一块：事件经常跨段，只给一块会读不全。"""
    if not chunks:
        return []
    wanted: dict[int, dict] = {c["id"]: c for c in chunks}
    for chunk in list(chunks):
        for delta in (-1, 1):
            index = chunk["chunk_index"] + delta
            if index < 0:
                continue
            row = db.query_one(
                "SELECT *, 0 AS rank FROM document_chunks WHERE doc_id=? AND chunk_index=?",
                (chunk["doc_id"], index),
            )
            if row and row["id"] not in wanted:
                row["score"] = 0.0
                wanted[row["id"]] = row
    return list(wanted.values())


def retrieve(query: str, doc_ids: list[int]) -> tuple[list[dict], list[str]]:
    """三级降级，保证"任何问法都不会返回空时间线"。

    一级：LLM 改写出的关键词（去掉"报道/事件/经过"这类泛词，它们在文中不存在）
    二级：jieba 抽出的实体词
    三级：仍然没命中 → 按文档结构取每篇前几块，兜底抽取主要事件
    """
    keywords = [w for w in rewrite_query(query) if w not in GENERIC_WORDS]
    hits = search(keywords, doc_ids, config.FTS_CANDIDATES) if keywords else []

    if not hits:
        keywords = _entities(query)
        hits = search(keywords, doc_ids, config.FTS_CANDIDATES) if keywords else []

    if not hits:
        # 兜底：按文档顺序取头部若干块，至少能抽出该文的主要事件。
        # 不扩邻块——预算要均分给每篇文档，否则会被第一篇吃光。
        per_doc = max(2, (config.RETRIEVE_TOP_N + len(doc_ids) - 1) // max(1, len(doc_ids)))
        hits = _fallback_chunks(doc_ids, per_doc)
        print(f"[retrieval] 关键词与实体均未命中，退化为按文档结构取前 {per_doc} 块/篇", flush=True)
        return hits, keywords or _entities(query)

    expanded = expand_neighbors(hits)
    expanded.sort(key=lambda c: (c["doc_id"], c["chunk_index"]))
    return expanded[: config.RETRIEVE_TOP_N], keywords


GENERIC_WORDS = {
    "报道", "文章", "新闻", "消息", "内容", "事件", "经过", "情况", "主要", "整篇",
    "这篇", "那篇", "讲了", "讲述", "讲述", "告诉", "什么", "如何", "怎么", "哪些",
    "相关", "关于", "分析", "总结", "概述", "介绍", "描述", "说明", "发生", "一下",
    "以及", "还有", "这个", "那个", "本文", "笔者",
}


def _entities(query: str) -> list[str]:
    """从问题里抽实体词：去停用词、去泛词、去纯数字。"""
    words = []
    for word in jieba.cut_for_search(query):
        word = word.strip()
        if len(word) < 2 or word in GENERIC_WORDS or word in STOPWORDS or word.isdigit():
            continue
        words.append(word)
    return list(dict.fromkeys(words))[:6]


def _fallback_chunks(doc_ids: list[int], per_doc: int) -> list[dict]:
    rows: list[dict] = []
    for doc_id in doc_ids:
        chunks = db.query_all(
            "SELECT *, 0 AS rank FROM document_chunks WHERE doc_id=? ORDER BY chunk_index LIMIT ?",
            (doc_id, per_doc),
        )
        for chunk in chunks:
            chunk["score"] = 0.0
        rows.extend(chunks)
    return rows
