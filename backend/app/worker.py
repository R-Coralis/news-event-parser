"""后台 worker：独立进程，串行干活。

为什么要独立进程：解析一篇 PDF 要几十秒到几分钟、吃几百 MB 到几 GB 内存，
放在 API 进程里会让整个网站卡死。这里串行消费，也是为了 GPU 显存只有 8GB 时不互相挤爆。

启动：
  cd backend
  python -m app.worker
"""
from __future__ import annotations

import time
import traceback
import uuid

from . import config, db
from .services import pipeline

WORKER_ID = f"w-{uuid.uuid4().hex[:6]}"
ACTIVE_STATUS = ("queued", "parsing", "retrieving", "extracting", "merging", "reporting")


def run_once() -> bool:
    """干一件活就返回 True；没活返回 False。"""
    job = db.query_one("SELECT * FROM parse_jobs WHERE status='queued' ORDER BY id LIMIT 1")
    if job:
        claimed = db.execute(
            """UPDATE parse_jobs
                  SET status='running', worker_id=?, attempts=attempts+1,
                      started_at=datetime('now','localtime')
                WHERE id=? AND status='queued'""",
            (WORKER_ID, job["id"]),
        )
        if not claimed:
            return True
        try:
            pipeline.parse_document(job["doc_id"])
            db.execute(
                "UPDATE parse_jobs SET status='done', finished_at=datetime('now','localtime') WHERE id=?",
                (job["id"],),
            )
            print(f"[worker] 文档 {job['doc_id']} 解析完成", flush=True)
        except Exception as exc:
            traceback.print_exc()
            db.execute(
                "UPDATE parse_jobs SET status='failed', error=?, finished_at=datetime('now','localtime') WHERE id=?",
                (str(exc)[:500], job["id"]),
            )
            print(f"[worker] 文档 {job['doc_id']} 解析失败：{exc}", flush=True)
        return True

    placeholders = ",".join("?" * len(ACTIVE_STATUS))
    task = db.query_one(
        f"SELECT id FROM analysis_tasks WHERE status IN ({placeholders}) ORDER BY id LIMIT 1",
        ACTIVE_STATUS,
    )
    if task:
        pipeline.run_task(task["id"])
        return True

    return False


def main() -> None:
    config.ensure_dirs()
    db.init_db()
    print(f"[worker] {WORKER_ID} 已启动，轮询间隔 {config.WORKER_POLL_SECONDS}s", flush=True)
    while True:
        try:
            if run_once():
                continue
            time.sleep(config.WORKER_POLL_SECONDS)
        except KeyboardInterrupt:
            print("[worker] 已停止", flush=True)
            break
        except Exception:
            traceback.print_exc()
            time.sleep(2)


if __name__ == "__main__":
    main()
