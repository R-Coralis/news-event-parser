@echo off
chcp 65001 >nul
cd /d %~dp0
echo [1/1] 启动后台 worker（解析 + 事件抽取 + 报告生成）
python -m app.worker
pause
