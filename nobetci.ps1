<#
  YouTube Hype Radar - NOBETCI (surekli calisma bekcisi)

  NEDEN VAR:
  * baslat.cmd sureclerini gorunur konsol pencerelerinde aciyordu. Windows'ta
    bir konsol penceresine tiklamak onu "secim" (QuickEdit) moduna sokar ve o
    pencereye yazmaya calisan surec, secim kalkana kadar DONAR. Gozcu her adimda
    log bastigi icin canli olcumde tam bu oldu: surec yasiyor ama 86 dakika hic
    tarama acmadi. Burada her surec GIZLI aciliyor, ciktisi logs\ klasorune gidiyor.
  * Bilgisayar yeniden baslarsa (14:26'da donanim hatasiyla oldu) her sey
    kapaniyordu. Zamanlanmis gorev bu betigi oturum acilisinda ve her 5 dakikada
    bir calistiriyor.

  HER CALISMADA:
  1. Sunucu (5178) saglikli degilse -> eskisini oldur, yenisini baslat.
  2. Panel (5179) cevap vermiyorsa -> yeniden baslat.
  3. Gozcu sureci yoksa -> baslat.
  4. Gozcu var ama sunucu $StuckMinutes dakikadan uzun suredir taramasiz
     bekliyorsa (gozcunun molasi 2 dk) -> gozcu donmus demektir, yeniden baslat.

  KULLANIM:
    nobetci.ps1           bir kontrol turu (zamanlanmis gorev bunu cagirir)
    nobetci.ps1 -Kur      zamanlanmis gorevi kur/etkinlestir + hemen bir tur
    nobetci.ps1 -Durdur   gorevi devre disi birak + butun surecleri kapat
#>
param(
  [switch]$Kur,
  [switch]$Durdur
)

$ErrorActionPreference = 'Continue'
$Root = $PSScriptRoot
$Logs = Join-Path $Root 'logs'
$TaskName = 'HypeRadar-Nobetci'
$Base = 'http://127.0.0.1:5178'
$PanelUrl = 'http://127.0.0.1:5179'
$StuckMinutes = 25
$StateFile = Join-Path $Logs 'nobetci-durum.json'
$MaxLogBytes = 20MB

New-Item -ItemType Directory -Force -Path $Logs | Out-Null

function Write-Log([string]$Message) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Add-Content -Path (Join-Path $Logs 'nobetci.log') -Value $line -Encoding UTF8
  Write-Host $line
}

function Get-NodeExe {
  $cmd = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($null -ne $cmd) { return $cmd.Source }
  return 'C:\Program Files\nodejs\node.exe'
}

$Node = Get-NodeExe
$Tsx = Join-Path $Root 'node_modules\tsx\dist\cli.mjs'
$Vite = Join-Path $Root 'apps\web\node_modules\vite\bin\vite.js'

# Bilesen tanimlari. `Marker` surecin komut satirinda gecen ve onu tekil olarak
# taniyan parca: her bilesen kendi log dosyasina yazdigi icin log adi yeterli.
$Components = @{
  sunucu = @{
    Dir     = Join-Path $Root 'apps\server'
    Env     = 'set HYPE_HOURLY_CAP=2000&& set HYPE_HOURLY_CLASS_B_CAP=600&& set HYPE_TRACKING_ENABLED=1&& set HYPE_TRACKING_AUTO_ENROLL=1&& '
    Command = "`"$Node`" `"$Tsx`" src/index.ts"
    Log     = 'sunucu.log'
    Port    = 5178
  }
  panel = @{
    Dir     = Join-Path $Root 'apps\web'
    Env     = ''
    Command = "`"$Node`" `"$Vite`""
    Log     = 'panel.log'
    Port    = 5179
  }
  gozcu = @{
    Dir     = $Root
    Env     = 'set HYPE_PAUSE_MIN=15&& set HYPE_DISCOVERY_BUDGET=1000&& set HYPE_TRACKING_ENABLED=1&& set HYPE_COMPACT_EVERY=8&& '
    Command = "`"$Node`" `"$Tsx`" apps/server/tools/forever.mts"
    Log     = 'gozcu.log'
    Port    = $null
  }
}

function Get-ComponentProcesses([string]$Name) {
  $marker = [regex]::Escape($Components[$Name].Log)
  # Gozcu baska yoldan (eski baslat.cmd) acildiysa da taninmali; yoksa ikinci gozcu acilir.
  if ($Name -eq 'gozcu') { $marker = "$marker|forever\.mts" }
  Get-CimInstance Win32_Process -Filter "Name='cmd.exe' OR Name='node.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -match $marker }
}

function Stop-Tree([int]$ProcessId) {
  & taskkill.exe /PID $ProcessId /T /F 2>$null | Out-Null
}

function Stop-Component([string]$Name) {
  foreach ($p in @(Get-ComponentProcesses $Name)) { Stop-Tree $p.ProcessId }
  # Baska yoldan acilmis (eski baslat.cmd penceresi, elle calistirma) bir surec
  # portu tutuyorsa yenisi baglanamaz; portun sahibi de kapatilir.
  $port = $Components[$Name].Port
  if ($null -ne $port) {
    $owners = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue |
      Select-Object -ExpandProperty OwningProcess -Unique
    foreach ($owner in $owners) { if ($owner -gt 0) { Stop-Tree $owner } }
  }
}

function Move-LogIfLarge([string]$Path) {
  if ((Test-Path $Path) -and (Get-Item $Path).Length -gt $MaxLogBytes) {
    Move-Item -Force $Path "$Path.1"
  }
}

function Start-Component([string]$Name) {
  $c = $Components[$Name]
  $log = Join-Path $Logs $c.Log
  Move-LogIfLarge $log
  Add-Content -Path $log -Value ("`r`n===== {0} nobetci tarafindan baslatildi =====" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')) -Encoding UTF8
  # cmd /c "..." : dis tirnaklar cmd tarafindan soyulur, ic tirnaklar (bosluklu
  # yollar) korunur. Pencere GIZLI - QuickEdit donmasi imkansiz.
  $inner = "$($c.Env)$($c.Command) >> `"$log`" 2>&1"
  Start-Process -FilePath 'cmd.exe' -ArgumentList "/d /c `"$inner`"" -WorkingDirectory $c.Dir -WindowStyle Hidden
  Write-Log "$Name baslatildi"
}

function Get-Health {
  try { return Invoke-RestMethod -Uri "$Base/api/health" -TimeoutSec 10 } catch { return $null }
}

function Test-Panel {
  try {
    $r = Invoke-WebRequest -Uri $PanelUrl -UseBasicParsing -TimeoutSec 10
    return $r.StatusCode -eq 200
  } catch { return $false }
}

function Wait-Health([int]$Seconds) {
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    $h = Get-Health
    if ($null -ne $h) { return $h }
    Start-Sleep -Seconds 3
  }
  return $null
}

function Read-State {
  if (Test-Path $StateFile) {
    try { return Get-Content $StateFile -Raw | ConvertFrom-Json } catch { }
  }
  return [pscustomobject]@{ idleSince = $null }
}

function Save-State($State) {
  $State | ConvertTo-Json | Set-Content -Path $StateFile -Encoding UTF8
}

# Eski baslat.cmd'nin gorunur pencereleri - nobetci devraldiginda kapatilir.
# Pencere BASLIGIYLA aramak (`taskkill /FI "WINDOWTITLE eq hype-*"`) calismiyordu:
# baslik calisan komutla degisiyor. Komut satirindan taniniyorlar: `cmd /k` ile
# bu klasorde acilmis pencereler.
function Stop-LegacyWindows {
  $rootPattern = [regex]::Escape($Root)
  Get-CimInstance Win32_Process -Filter "Name='cmd.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -and $_.CommandLine -match '\s/k\s' -and $_.CommandLine -match $rootPattern } |
    ForEach-Object { Stop-Tree $_.ProcessId }
}

function Install-Task {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$PSCommandPath`""
  $atLogOn = New-ScheduledTaskTrigger -AtLogOn -User "$env:USERDOMAIN\$env:USERNAME"
  $every5 = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $atLogOn, $every5 `
    -Settings $settings -Description 'YouTube Hype Radar: sunucu/panel/gozcu kapanirsa ya da donarsa yeniden baslatir.' `
    -Force | Out-Null
  Write-Log "zamanlanmis gorev kuruldu: $TaskName (oturum acilisinda + her 5 dk)"
}

# ------------------------------------------------------------------ komutlar

if ($Durdur) {
  Disable-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue | Out-Null
  foreach ($name in 'gozcu', 'sunucu', 'panel') { Stop-Component $name }
  Stop-LegacyWindows
  Write-Log 'durduruldu: gorev devre disi, surecler kapatildi'
  exit 0
}

if ($Kur) {
  Stop-LegacyWindows
  Install-Task
}

# ------------------------------------------------------------------ kontrol turu

$state = Read-State
$health = Get-Health

# Tek bir yavas saglik istegi, calisan sunucuyu oldurmek icin yeterli degil.
if ($null -eq $health) {
  Start-Sleep -Seconds 3
  $health = Get-Health
}

if ($null -eq $health) {
  Write-Log 'sunucu cevap vermiyor -> yeniden baslatiliyor'
  Stop-Component 'sunucu'
  Start-Component 'sunucu'
  # Ilk acilis (derleme + oturum) bir dakikayi bulabiliyor.
  $health = Wait-Health 120
  if ($null -eq $health) { Write-Log 'UYARI: sunucu 120 sn icinde ayaga kalkmadi (logs\sunucu.log)' }
}

$panelHealthy = Test-Panel
if (-not $panelHealthy) {
  Start-Sleep -Seconds 3
  $panelHealthy = Test-Panel
}
if (-not $panelHealthy) {
  Write-Log 'panel cevap vermiyor -> yeniden baslatiliyor'
  Stop-Component 'panel'
  Start-Component 'panel'
}

$gozcu = @(Get-ComponentProcesses 'gozcu')
if ($gozcu.Count -eq 0) {
  Write-Log 'gozcu calismiyor -> baslatiliyor'
  Start-Component 'gozcu'
  $state.idleSince = $null
} elseif ($null -ne $health) {
  if ($null -ne $health.activeRunId -or $health.enginePhase -eq 'cooldown') {
    $state.idleSince = $null
  } else {
    $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    if ($null -eq $state.idleSince) {
      $state.idleSince = $now
    } elseif (($now - [int64]$state.idleSince) -gt ($StuckMinutes * 60)) {
      $idleMin = [math]::Round(($now - [int64]$state.idleSince) / 60)
      Write-Log "gozcu $idleMin dakikadir tarama acmadi (donmus) -> yeniden baslatiliyor"
      Stop-Component 'gozcu'
      Start-Component 'gozcu'
      $state.idleSince = $null
    }
  }
}

Save-State $state

if ($Kur) {
  $phase = if ($null -ne $health) { $health.enginePhase } else { 'yok' }
  Write-Log "tur tamam - motor: $phase, panel: $PanelUrl"
}

# taskkill zaten olmus surecler icin sifir-disi doner; gorev "hata" gostermesin.
exit 0
