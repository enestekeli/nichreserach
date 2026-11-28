@echo off
chcp 65001 >nul
cd /d "%~dp0"
node "%~dp0node_modules\tsx\dist\cli.mjs" apps\server\tools\export-channels.mts --llm-only
if errorlevel 1 (
  echo Export failed.
  pause
  exit /b 1
)
explorer.exe /select,"%~dp0exports\llm-arastirma.json"
