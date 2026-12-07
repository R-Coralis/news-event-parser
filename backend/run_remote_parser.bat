@echo off
chcp 65001 >nul
cd /d %~dp0
echo 本机解析服务（给主服务远程调用）
echo 绑定 0.0.0.0，局域网内其它机器可访问；请确认 Windows 防火墙已放行 8100
python -m uvicorn remote_parser:app --host 0.0.0.0 --port 8100
pause
