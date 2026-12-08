-- ============================================================
--  新闻事件智能解析系统 · 数据库结构（SQLite）
--  说明：
--   1. 时间统一存 TEXT，格式 'YYYY-MM-DD HH:MM:SS'（本地时间），
--      字典序即时间序，排序不用额外转换。
--   2. events.sort_time 是"排序专用"字段，允许为 NULL（时间未知）。
--   3. chunks_fts 是独立 FTS5 表，rowid 与 document_chunks.id 一一对应，
--      存的是 jieba 分词后的文本，用于 BM25 检索。
-- ============================================================

PRAGMA foreign_keys = ON;

-- ---------- 用户 ----------
CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    username      TEXT    NOT NULL UNIQUE,
    password_hash TEXT    NOT NULL,
    display_name  TEXT,
    role          TEXT    NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    last_login_at TEXT
);

-- ---------- 文档（一篇 PDF 一行） ----------
CREATE TABLE IF NOT EXISTS documents (
    id                   INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id              INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    original_filename    TEXT    NOT NULL,
    stored_path          TEXT    NOT NULL,
    file_hash            TEXT    NOT NULL,              -- sha1，用于秒传去重
    file_size            INTEGER NOT NULL DEFAULT 0,
    page_count           INTEGER NOT NULL DEFAULT 0,
    char_count           INTEGER NOT NULL DEFAULT 0,
    status               TEXT    NOT NULL DEFAULT 'uploaded'
                         CHECK (status IN ('uploaded', 'parsing', 'parsed', 'failed')),
    parse_engine         TEXT,                          -- mineru / mineru-remote / pymupdf
    parse_error          TEXT,
    work_dir             TEXT,                          -- 解析产物目录
    md_path              TEXT,
    structured_path      TEXT,                           -- structured_content.json 或 content_list.json
    normalized_text_path TEXT,                           -- 归一化全文 normalized.txt
    created_at           TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    parsed_at            TEXT,
    -- 下面三列用于"解析耗时按档位分档统计"，前端据此估进度
    ocr_mode             TEXT,                           -- 这篇实际用的 txt / ocr
    parse_tier           TEXT,                           -- flash / standard
    parse_seconds        REAL                            -- 解析实际耗时（秒）
);

CREATE INDEX IF NOT EXISTS idx_documents_user_status ON documents (user_id, status);
CREATE INDEX IF NOT EXISTS idx_documents_hash ON documents (user_id, file_hash);

-- ---------- 页（溯源用，记录每页在归一化全文中的偏移） ----------
CREATE TABLE IF NOT EXISTS document_pages (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id     INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page_no    INTEGER NOT NULL,                        -- 从 1 开始
    text       TEXT    NOT NULL,
    char_start INTEGER NOT NULL,                        -- 在 normalized.txt 中的起始偏移
    char_end   INTEGER NOT NULL,
    extra_json TEXT,                                    -- bbox 等版面信息，预留
    UNIQUE (doc_id, page_no)
);

CREATE INDEX IF NOT EXISTS idx_pages_doc ON document_pages (doc_id, page_no);

-- ---------- 文本块（检索与抽取的最小单元） ----------
CREATE TABLE IF NOT EXISTS document_chunks (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id       INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    chunk_index  INTEGER NOT NULL,
    page_start   INTEGER,
    page_end     INTEGER,
    char_start   INTEGER NOT NULL,
    char_end     INTEGER NOT NULL,
    heading_path TEXT,                                  -- 如 "二、事件经过 > 2.1"
    text         TEXT    NOT NULL,
    fts_text     TEXT    NOT NULL,                      -- jieba 分词后空格连接
    token_est    INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    UNIQUE (doc_id, chunk_index)
);

CREATE INDEX IF NOT EXISTS idx_chunks_doc ON document_chunks (doc_id, chunk_index);

-- 全文检索表（独立表，rowid = document_chunks.id）
CREATE VIRTUAL TABLE IF NOT EXISTS chunks_fts USING fts5 (
    fts_text,
    tokenize = 'unicode61'
);

-- ---------- 分析任务（一次查询 = 一个任务） ----------
CREATE TABLE IF NOT EXISTS analysis_tasks (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       TEXT    NOT NULL,                       -- 事件名称（由首个事件或查询生成）
    query_text  TEXT    NOT NULL,
    status      TEXT    NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued', 'parsing', 'retrieving', 'extracting',
                                  'merging', 'reporting', 'done', 'failed', 'cancelled')),
    stage       TEXT,
    progress    INTEGER NOT NULL DEFAULT 0,
    event_count INTEGER NOT NULL DEFAULT 0,             -- 受控冗余：列表页高频读
    report_id   INTEGER,
    timeline_summary TEXT,                              -- 时间线摘要（报告第二章的原文）
    params_json TEXT,                                   -- 模型、top_k、是否含趋势预测
    error_stage TEXT,
    error_msg   TEXT,
    cancel_flag INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    started_at  TEXT,
    finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_tasks_user_created ON analysis_tasks (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON analysis_tasks (status);

-- ---------- 任务 ↔ 文档（多对多） ----------
CREATE TABLE IF NOT EXISTS task_documents (
    task_id INTEGER NOT NULL REFERENCES analysis_tasks(id) ON DELETE CASCADE,
    doc_id  INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    PRIMARY KEY (task_id, doc_id)
);

-- ---------- 事件 ----------
CREATE TABLE IF NOT EXISTS events (
    event_id       INTEGER PRIMARY KEY AUTOINCREMENT,
    eid            TEXT    NOT NULL UNIQUE,             -- 形如 E0007-012，后端分配
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    doc_id         INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    task_id        INTEGER NOT NULL REFERENCES analysis_tasks(id) ON DELETE CASCADE,
    chunk_id       INTEGER REFERENCES document_chunks(id) ON DELETE SET NULL,
    event_title    TEXT    NOT NULL,
    event_text     TEXT    NOT NULL,
    event_type     TEXT,                                -- 冲突/进展/声明/调查/处置/其他
    actors_json    TEXT,                                -- ["主体A","主体B"]
    location       TEXT,
    time_text      TEXT,                                -- 原文时间表述，如"3月中旬"
    time_start     TEXT,                                -- 归一化后的标准时间
    time_end       TEXT,
    time_precision TEXT    NOT NULL DEFAULT 'unknown'
                   CHECK (time_precision IN ('year', 'month', 'day', 'hour', 'unknown')),
    time_source    TEXT    NOT NULL DEFAULT 'llm'
                   CHECK (time_source IN ('llm', 'regex', 'doc_date', 'manual', 'fallback')),
    sort_time      TEXT,                                -- 排序专用，可为 NULL
    source_offset  TEXT,                                -- JSON: {"page":3,"start":4321,"end":4450}
    source_page    INTEGER,
    quote          TEXT,                                -- 原文逐字摘抄
    importance     INTEGER NOT NULL DEFAULT 3,
    confidence     REAL,
    create_time    TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_events_task_sort ON events (task_id, sort_time);
CREATE INDEX IF NOT EXISTS idx_events_doc ON events (doc_id);
CREATE INDEX IF NOT EXISTS idx_events_task_type ON events (task_id, event_type);

-- ---------- 报告 ----------
CREATE TABLE IF NOT EXISTS reports (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id      INTEGER NOT NULL UNIQUE REFERENCES analysis_tasks(id) ON DELETE CASCADE,
    user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title        TEXT    NOT NULL,
    content_md   TEXT    NOT NULL DEFAULT '',           -- 唯一真源
    content_html TEXT,                                  -- 渲染缓存
    version      INTEGER NOT NULL DEFAULT 1,
    status       TEXT    NOT NULL DEFAULT 'draft'
                 CHECK (status IN ('draft', 'edited', 'exported')),
    updated_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    created_at   TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

-- ---------- 报告版本历史 ----------
CREATE TABLE IF NOT EXISTS report_versions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    report_id  INTEGER NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
    version    INTEGER NOT NULL,
    content_md TEXT    NOT NULL,
    note       TEXT,
    created_at TEXT    NOT NULL DEFAULT (datetime('now', 'localtime'))
);

CREATE INDEX IF NOT EXISTS idx_versions_report ON report_versions (report_id, version DESC);

-- ---------- 解析队列 ----------
CREATE TABLE IF NOT EXISTS parse_jobs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_id      INTEGER NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    status      TEXT    NOT NULL DEFAULT 'queued'
                CHECK (status IN ('queued', 'running', 'done', 'failed')),
    worker_id   TEXT,
    attempts    INTEGER NOT NULL DEFAULT 0,
    error       TEXT,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now', 'localtime')),
    started_at  TEXT,
    finished_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_jobs_status ON parse_jobs (status, id);

-- 运行期可改的配置（管理员在网页里改，优先于 .env）
-- 放数据库而不是 .env：.env 含密钥不能进 git，改一次要登服务器手改，太麻烦
CREATE TABLE IF NOT EXISTS settings (
    key        TEXT PRIMARY KEY,
    value      TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
);
