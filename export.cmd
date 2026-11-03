@echo off
chcp 65001 >nul
rem  Kanal listesini exports\kanallar-<tarih>.csv ve .html olarak disa aktarir,
rem  sonra en yeni HTML sayfasini varsayilan tarayicida acar.
rem  Istek atmaz; tarama surerken de calistirilabilir.
cd /d "%~dp0"
node "%~dp0node_modules\tsx\dist\cli.mjs" apps\server\tools\export-channels.mts
for /f "delims=" %%f in ('dir /b /o-d "%~dp0exports\kanallar-*.html" 2^>nul') do (
  start "" "%~dp0exports\%%f"
  goto :acildi
)
:acildi
echo.
echo Klasor: %~dp0exports
timeout /t 5 >nul
