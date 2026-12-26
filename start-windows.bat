@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul || (echo Please install Node.js from https://nodejs.org then run again & start https://nodejs.org & pause & exit /b)
if not exist node_modules call npm install
node server.js
pause
