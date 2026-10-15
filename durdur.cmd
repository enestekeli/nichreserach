@echo off
chcp 65001 >nul
rem  Nobetci gorevini devre disi birakir ve sunucu/panel/gozcu sureclerini kapatir.
rem  Tekrar baslatmak icin: baslat.cmd
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0nobetci.ps1" -Durdur
echo Durduruldu.
timeout /t 3 >nul
