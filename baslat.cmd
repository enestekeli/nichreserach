@echo off
chcp 65001 >nul
rem ---------------------------------------------------------------------------
rem  YouTube Hype Radar - tek tikla baslatici
rem
rem  Sunucu, panel ve gozcu GIZLI calisir (pencere yok): eskiden gorunur
rem  konsol pencerelerindeydiler ve bir pencereye tiklamak (QuickEdit secimi)
rem  o sureci donduruyordu. Ciktilar logs\ klasorunde.
rem
rem  Ayrica "HypeRadar-Nobetci" zamanlanmis gorevini kurar: oturum acilisinda
rem  ve her 5 dakikada bir, kapanan ya da donan sureci yeniden baslatir.
rem  Yani bilgisayar yeniden baslasa bile tarama kendiliginden geri gelir.
rem
rem  Durdurmak icin: durdur.cmd
rem ---------------------------------------------------------------------------
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0nobetci.ps1" -Kur
echo.
echo Panel: http://localhost:5179
echo Loglar: %~dp0logs
timeout /t 8 >nul
