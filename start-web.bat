@echo off
chcp 65001 >nul
cd /d "%~dp0"
title STRATA Studio Web (127.0.0.1:8788)
node dist\server.mjs --web-only --web-port 8788 %*
pause
