@echo off
chcp 65001 >nul
rem ---------------------------------------------------------------------------
rem  YouTube Hype Radar - tek tikla baslatici
rem
rem  NEDEN VAR: sunucu, panel ve gozcu ayri surecler. Claude oturumundan
rem  baslatildiklarinda oturum kapaninca hepsi oluyor ve tarama sessizce
rem  duruyor. Bu dosya ucunu de KENDI pencerelerinde baslatir, yani
rem  bilgisayar acik kaldigi surece calisirlar.
rem
rem  Durdurmak icin: acilan uc pencereyi kapat (ya da her birinde Ctrl+C).
rem ---------------------------------------------------------------------------
cd /d "%~dp0"

echo Sunucu baslatiliyor (5178)...
start "hype-sunucu" cmd /k "cd /d ""%~dp0apps\server"" && set HYPE_HOURLY_CAP=2000&& set HYPE_HOURLY_CLASS_B_CAP=600&& npx tsx watch src/index.ts"

echo Panel baslatiliyor (5179)...
start "hype-panel" cmd /k "cd /d ""%~dp0apps\web"" && npx vite"

echo Sunucunun hazir olmasi bekleniyor...
:bekle
timeout /t 3 /nobreak >nul
curl -s -m 3 http://127.0.0.1:5178/api/health >nul 2>&1
if errorlevel 1 goto bekle

echo Gozcu baslatiliyor...
start "hype-gozcu" cmd /k "cd /d ""%~dp0"" && set HYPE_PAUSE_MIN=2&& set HYPE_COMPACT_EVERY=8&& npx tsx apps/server/tools/forever.mts"

echo.
echo Hepsi calisiyor. Panel: http://localhost:5179
echo Bu pencereyi kapatabilirsiniz; digerleri acik kalmali.
timeout /t 5 >nul
