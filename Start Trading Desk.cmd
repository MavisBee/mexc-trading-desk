@echo off
cd /d "%~dp0"
call npm.cmd run build
if errorlevel 1 (pause & exit /b 1)
start "" http://127.0.0.1:4317
node dist/dashboard.js
pause
