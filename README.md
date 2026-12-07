# 新闻事件智能解析系统

B/S 架构课程设计。上传新闻 PDF → MinerU 解析 → 大模型按范式抽取事件 → 时间线摘要 + 结构化报告（可在线编辑、导出 DOCX）。

- 后端：Python + FastAPI + SQLite（WAL）
- 前端：React 18 + Ant Design 5 + Vite
- 解析：MinerU（可选，没装则自动降级 PyMuPDF）
- 大模型：阿里云百炼（OpenAI 兼容接口，默认 qwen-plus）

## 当前部署

| 环境 | 地址 | 说明 |
|---|---|---|
| 正式（服务器） | `http://100.93.2.90:8000` | 组员那台 32GB + 4060，Tailscale 内网可达，装 MinerU 4.3 走 GPU |
| 本地（开发） | `http://127.0.0.1:8000` | 自己写代码时自测，数据独立 |

> 两个环境数据不互通。给别人用、截图写报告，一律用服务器那个地址。

---

## 一、启动（Windows，三步）

### 1. 装依赖

```bash
cd backend
pip install -r requirements.txt
```

> 需要 Python 3.11–3.15。用 conda 建环境更稳：`conda create -n news python=3.12 -y && conda activate news`

### 2. 配置

把根目录的 `.env.example` 复制成 `.env`，至少填 API Key：

```
DASHSCOPE_API_KEY=sk-你的key
# Base URL 用百炼控制台"创建成功"弹窗里给的那个，带业务空间前缀，例如：
DASHSCOPE_BASE_URL=https://ws-xxxxxxxxxxxx.cn-beijing.maas.aliyuncs.com/compatible-mode/v1
LLM_MODEL=qwen-plus
```

> 没填 key 也能跑：`.env` 里 `LLM_MOCK=1` 时用本地规则生成结果，整条链路照常演示。

### 3. 建库 + 起服务

```bash
cd backend
python scripts/init_db.py admin admin123   # 建表 + 建管理员（可改密码）
python -m uvicorn app.main:app --port 8000  # 终端 A：API
python -m app.worker                        # 终端 B：后台 worker
```

浏览器打开 <http://127.0.0.1:8000>，先注册一个普通账号。

`backend/run_api.bat`、`backend/run_worker.bat` 是上面两条命令的快捷方式。

---

## 二、目录结构

```
backend/
  app/
    main.py            FastAPI 入口（含前端静态托管）
    config.py          全部配置从 .env 读，路径全部相对，可整目录搬走
    db.py              SQLite 连接（WAL / busy_timeout / 外键）
    schema.sql         10 张表
    security.py        口令哈希 + 自签令牌
    deps.py            当前用户注入
    models.py          请求体校验
    worker.py          后台进程：串行消费解析队列与任务
    api/               auth / documents / tasks / reports / admin
    services/
      parser.py        解析适配层：remote → mineru → pymupdf 三级降级
      postprocess.py   归一化全文 + 分页偏移 + 切块 + FTS5
      retrieval.py     查询改写 + BM25 召回 + 邻块扩展
      extraction.py    事件抽取 + quote 反查定位 + 时间归一化
      timeline.py      去重合并 + 排序 + eid 分配 + 摘要
      report.py        六章 Markdown 报告 + HTML 渲染
      exporter.py      Markdown → DOCX
      pipeline.py      上面这些的编排
      llm.py           模型调用（含 mock 与本地缓存）
  remote_parser.py     给另一台机器用的解析服务（POST /parse）
  scripts/             建库、生成测试 PDF
frontend/              Vite + React + AntD
data/                  运行期产物（上传件、解析结果、导出文件），不进 git
app.db                 SQLite 数据库，不进 git
```

---

## 三、前端

```bash
cd frontend
npm install
npm run dev      # 开发：http://localhost:5173，/api 自动代理到 8000
npm run build    # 构建：产物在 frontend/dist，由 FastAPI 直接托管
```

改完前端要重新 `npm run build` 才能通过 8000 端口访问。

---

## 四、装 MinerU（可选，但强烈建议）

不装也能跑（走 PyMuPDF），但双栏论文、表格会串行，抽取质量明显下降。

```bash
# 4.x，Python 3.11+，基础包无需 torch
pip install -U "mineru>=4.0,<5" -i https://mirrors.aliyun.com/pypi/simple

# 国内必须先设模型源，否则从 HuggingFace 拉会卡死
set MINERU_MODEL_SOURCE=modelscope     # Git Bash 用 export

# 先拿一篇小 PDF 试
mineru-kit parse test.pdf -o out.md --tier flash --ocr-mode txt
```

`.env` 里 `PARSER_TIER=flash`（省内存）、`PARSER_OCR_MODE=txt`（只读文本层，不跑 OCR）。
有 8GB 以上显存时可改 `PARSER_TIER=standard`，扫描件改 `PARSER_OCR_MODE=ocr`。

---

## 五、部署到"服务器"（32GB + 独显那台机器）

> 给组员看的逐步操作文档（含装 Python、装 MinerU、配 Tailscale、故障速查）：
> **[docs/服务器部署手册.md](docs/服务器部署手册.md)**

两种模式，默认走 A。

### 模式 A：整台服务器（推荐，团队共用）

那台机器承担全部：API + worker + MinerU + SQLite + 前端静态文件。其他人只用浏览器访问。

**1. 拉代码**（已提交 dist，不需要装 Node）

```bash
git clone git@github.com:R-Coralis/news-event-parser.git
cd news-event-parser
pip install -r backend/requirements.txt
pip install -U "mineru>=4.0,<5" -i https://mirrors.aliyun.com/pypi/simple
set MINERU_MODEL_SOURCE=modelscope
```

**2. 配置 `.env`**（放在仓库根目录，不要提交）

```
DASHSCOPE_API_KEY=sk-...
DASHSCOPE_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
LLM_MODEL=qwen-plus
LLM_MOCK=0

PARSER_BACKEND=local
PARSER_TIER=standard
PARSER_OCR_MODE=ocr

SECRET_KEY=换一段随机字符串
HOST=0.0.0.0
PORT=8000
```

> `HOST=0.0.0.0` 是关键，写 `127.0.0.1` 只有本机能访问。

**3. 建库 + 起两个进程**

```bash
cd backend
python scripts/init_db.py admin 你的密码
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000    # 窗口一
python -m app.worker                                          # 窗口二
```

放行端口（管理员 PowerShell）：

```powershell
netsh advfirewall firewall add rule name="news-parser" dir=in action=allow protocol=TCP localport=8000
```

**4. 跨网段访问用 Tailscale**

校园网不同楼层的机器常常互相 ping 不通（实测 10.17.x 与 10.19.x 之间 TCP 全超时）。
两端装 [Tailscale](https://tailscale.com/download)、登录同一账号，各得一个固定的 `100.x.x.x`，
然后直接访问 `http://100.x.x.x:8000`，不需要改任何代码。

### 模式 B：只把解析外置（本机内存够用时）

本机跑 API + worker + 数据库，只把 PDF 解析丢给那台机器。

服务器端：

```bash
cd backend
python -m uvicorn remote_parser:app --host 0.0.0.0 --port 8100
```

主服务 `.env`：

```
PARSER_BACKEND=remote
PARSER_REMOTE_URL=http://<那台机器>:8100
```

地址留空或那台机器没开时，自动降级为 PyMuPDF（结果差但不会报错）。

### 两种模式怎么选

| | 模式 A 整机 | 模式 B 只外置解析 |
|---|---|---|
| 内存压力 | 全在那台机器，本机零负担 | 本机要扛 API + 数据库 |
| 数据在哪 | 服务器一处，团队共享同一份 | 各自一份，容易分叉 |
| 演示依赖 | 要有网络到那台机器 | 本机断网也能演（解析结果已落库） |
| 适合 | 三个人一起用、统一数据 | 单机演示为主 |

> 无论哪种模式，"断网也能演示"都靠同一招：提前把要用的 PDF 解析好，
> 结果留在 `data/` 和 `app.db` 里，演示时命中缓存秒出。

---

## 六、接口一览

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` `/login` | 注册 / 登录，返回令牌 |
| POST | `/api/documents` | 多文件上传（`files` 字段，≤5 个） |
| GET | `/api/documents` `/api/documents/{id}/pages` | 文档列表 / 分页正文 |
| GET | `/api/documents/{id}/context?start=&end=` | 溯源：返回原文上下文与高亮区间 |
| POST | `/api/tasks` | 创建分析任务（查询 + 文档 id） |
| GET | `/api/tasks` `/api/tasks/{id}` `/events` `/progress` | 列表 / 详情 / 事件 / 进度 |
| POST | `/api/tasks/{id}/cancel` `/retry` | 取消 / 重试 |
| GET | `/api/reports/by-task/{task_id}` | 取报告 |
| PUT | `/api/reports/{id}` | 保存编辑（返回渲染后的 HTML） |
| GET | `/api/reports/{id}/export` | 导出 DOCX |
| GET | `/api/admin/users` | 管理员：用户列表与任务数 |

完整交互式文档：<http://127.0.0.1:8000/docs>

---

## 七、几个设计上的取舍（答辩会被问）

1. **解析与抽取都在独立 worker 进程**：MinerU 吃内存、耗时长，放 API 进程会把整站卡死。
2. **队列用 SQLite 表**：单机单用户量级，可持久化、可重跑，不需要 Redis/Celery。
3. **`source_offset` 不让模型算**：模型只逐字摘抄 `quote`，后端用 `find` + `difflib` 反查偏移，失配就降级为"仅页码"，绝不显示错位高亮。
4. **事件时间三级归一**：模型规范化 → 正则二次解析 → 文档日期回填，并标记 `time_precision` / `time_source`，模糊时间在前端显示为虚线标签，不编造日期。
5. **检索用 BM25 而非向量**：场景是实体/事件关键词型查询，向量需额外 embedding 额度和调参；`retrieval.py` 已留抽象，可平滑替换。
6. **Markdown 是报告唯一真源**：编辑、预览、导出都围绕 `content_md`，不会出现"预览和导出的 docx 不一致"。

---

## 八、常见问题

| 现象 | 原因 / 处理 |
|---|---|
| 上传后一直"待解析" | worker 没启动，或 `parse_jobs` 里状态是 failed（看文档行的 parse_error） |
| 任务卡在"解析文档" | 关联文档解析失败；在文档列表点"重新解析" |
| 抽不到事件 | 问题太笼统，换成事件名/机构名/人名；或文档没解析成功 |
| 报告导出 404 | 用报告 id，不是任务 id（`GET /api/reports/by-task/{task_id}` 拿到 id） |
| 页面空白 | 没 `npm run build`，或浏览器缓存；强刷 Ctrl+F5 |
| `database is locked` | 已开 WAL + busy_timeout=5000，正常不会出现；若出现说明有其它进程长时间占用 |
