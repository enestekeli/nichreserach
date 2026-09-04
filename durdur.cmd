@echo off
chcp 65001 >nul
rem  Baslatici ile acilan uc pencereyi de kapatir.
taskkill /FI "WINDOWTITLE eq hype-sunucu*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq hype-panel*"  /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq hype-gozcu*"  /T /F >nul 2>&1
echo Durduruldu.
timeout /t 2 >nul
