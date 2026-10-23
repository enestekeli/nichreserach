@echo off
chcp 65001 >nul
rem  Kanal listesini exports\kanallar-<tarih>.csv olarak disa aktarir.
rem  Istek atmaz; tarama surerken de calistirilabilir.
cd /d "%~dp0"
node "%~dp0node_modules\tsx\dist\cli.mjs" apps\server\tools\export-channels.mts
echo.
echo Klasor: %~dp0exports
timeout /t 8 >nul
