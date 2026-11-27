@echo off
setlocal
cd /d "%~dp0"
where ollama >nul 2>&1
if errorlevel 1 (
  if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" goto pull
  winget install --id Ollama.Ollama --exact --accept-package-agreements --accept-source-agreements
  if errorlevel 1 goto fail
)
:pull
set "OLLAMA_EXE=ollama"
if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" set "OLLAMA_EXE=%LOCALAPPDATA%\Programs\Ollama\ollama.exe"
"%OLLAMA_EXE%" pull qwen3:8b
if errorlevel 1 goto fail
"%OLLAMA_EXE%" pull bge-m3
if errorlevel 1 goto fail
echo Models installed. Run pnpm cluster:local 100 after export.cmd.
pause
exit /b 0
:fail
echo Installation or pull failed. Start Ollama from the Start menu and retry.
pause
exit /b 1
