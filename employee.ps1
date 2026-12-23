# Al-Jumaily: install on an employee PC (pull only, never uploads). ASCII only.
$ErrorActionPreference = 'Stop'
if ((Test-Path 'C:\my-ext\.git') -and -not $env:HX_TEST) { Write-Host 'This is the developer PC. Do not install here.' -ForegroundColor Yellow; return }

$base = "$env:LOCALAPPDATA\AlJumaily"
New-Item -ItemType Directory -Force "$base\ext" | Out-Null

@'
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$base = "$env:LOCALAPPDATA\AlJumaily"
$ext = Join-Path $base 'ext'
$tmp = Join-Path $base 'tmp'
try {
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
  New-Item -ItemType Directory -Force $tmp | Out-Null
  $zip = Join-Path $tmp 'main.zip'
  Invoke-WebRequest -UseBasicParsing -TimeoutSec 60 -Uri 'https://codeload.github.com/amaraljumaily2002-beep/hx-ext/zip/refs/heads/main' -OutFile $zip
  Expand-Archive $zip -DestinationPath $tmp -Force
  $src = Join-Path $tmp 'hx-ext-main'
  $new = Get-Content (Join-Path $src 'build.txt') -Raw
  $cur = Join-Path $ext 'build.txt'
  if ((Test-Path $cur) -and ((Get-Content $cur -Raw) -eq $new)) { return }
  foreach ($d in 'core', 'scripts', 'icons') {
    $to = Join-Path $ext $d
    New-Item -ItemType Directory -Force $to | Out-Null
    Copy-Item (Join-Path (Join-Path $src $d) '*') $to -Recurse -Force
  }
  Copy-Item (Join-Path $src 'background.js') $ext -Force
  Copy-Item (Join-Path $src 'manifest.json') $ext -Force
  # build.txt goes last: the extension reloads only when all files are in place
  Copy-Item (Join-Path $src 'build.txt') $ext -Force
} finally {
  if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue }
}
'@ | Set-Content "$base\update.ps1" -Encoding ASCII

# run hidden through wscript so no window flashes
"CreateObject(""WScript.Shell"").Run ""powershell -NoProfile -ExecutionPolicy Bypass -File """"$base\update.ps1"""""", 0, False" |
  Set-Content "$base\run.vbs" -Encoding Unicode

& "$base\update.ps1"
if (-not (Test-Path "$base\ext\manifest.json")) { throw 'Download failed' }

$set = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$act = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$base\run.vbs`""
$trg = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 2)
Register-ScheduledTask -TaskName 'AlJumaily-Update' -Action $act -Trigger $trg -Settings $set -Force | Out-Null

Set-Clipboard -Value "$base\ext"
try { Start-Process chrome } catch {}
Write-Host ''
Write-Host 'INSTALLED. Last step, one time only, inside Chrome:' -ForegroundColor Green
Write-Host '  1) Type in the address bar:  chrome://extensions'
Write-Host '  2) Turn ON "Developer mode" (top right)'
Write-Host '  3) Click "Load unpacked", press Ctrl+V in the folder box, then Select Folder'
