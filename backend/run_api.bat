@echo off
chcp 65001 >nul
cd /d %~dp0
echo [1/1] 启动后端 API      http://127.0.0.1:8000/docs
python -m uvicorn app.main:app --host 0.0.0.0 --port 8000
pause
