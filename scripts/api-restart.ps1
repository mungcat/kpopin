# BMS.tube API server restart (reapply dist) - 2026-10-30
# usage: powershell -ExecutionPolicy Bypass -File scripts\api-restart.ps1
# NOTE: keep this file ASCII-only. PowerShell 5.1 reads BOM-less files as ANSI,
#       so non-ASCII text here corrupts the parser.
$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$pids = @(
  Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue |
    Select-Object -ExpandProperty OwningProcess -Unique
)
if (-not $pids) { Write-Host "[api-restart] no listener on 8080 - starting fresh" }
foreach ($procId in $pids) {
  try {
    $p = Get-Process -Id $procId -ErrorAction Stop
    Write-Host "[api-restart] stopping PID $procId ($($p.ProcessName))"
    Stop-Process -Id $procId -Force -ErrorAction Stop
  } catch {
    Write-Host "[api-restart] kill FAILED PID $procId : $($_.Exception.Message)" -ForegroundColor Red
  }
}
for ($i = 0; $i -lt 12; $i++) {
  Start-Sleep -Milliseconds 700
  $still = Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue
  if (-not $still) { break }
}
$still = Get-NetTCPConnection -LocalPort 8080 -State Listen -ErrorAction SilentlyContinue
if ($still) {
  Write-Host "[api-restart] port 8080 still busy - abort" -ForegroundColor Red
  exit 1
}

$apiLog = Join-Path $logDir "api.log"
$apiErr = Join-Path $logDir "api.err.log"

# 2026-12-13 review: restart used to overwrite the logs, erasing incident evidence.
# Now append. When a file passes 20MB it is rotated once to .1.
foreach ($f in @($apiLog, $apiErr)) {
  if ((Test-Path $f) -and ((Get-Item $f).Length -gt 20MB)) {
    Move-Item -Force $f "$f.1"
  }
}
$stamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Add-Content -Path $apiLog -Value "===== restart $stamp =====" -Encoding UTF8
Add-Content -Path $apiErr -Value "===== restart $stamp =====" -Encoding UTF8

$cmd = "node --enable-source-maps ./dist/index.mjs >> `"$apiLog`" 2>> `"$apiErr`""
Start-Process -FilePath "cmd.exe" -ArgumentList "/c", $cmd -WorkingDirectory (Join-Path $root "artifacts\api-server") -WindowStyle Hidden

Start-Sleep -Seconds 6
try {
  $h = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:8080/api/healthz' -TimeoutSec 10
  Write-Host "[api-restart] healthz = $($h.StatusCode)"
} catch {
  Write-Host "[api-restart] healthz FAILED: $($_.Exception.Message)" -ForegroundColor Red
  Get-Content $apiErr -Tail 15 -ErrorAction SilentlyContinue
  exit 1
}
$manageUrl = 'http://127.0.0.1:8080/api/manage/list?status=pre' + [char]38 + 'limit=1'
try {
  $m = Invoke-WebRequest -UseBasicParsing -Uri $manageUrl -TimeoutSec 25
  Write-Host "[api-restart] manage-list = $($m.StatusCode)"
  Write-Host $m.Content.Substring(0, [Math]::Min(300, $m.Content.Length))
} catch {
  Write-Host "[api-restart] manage-list FAILED: $($_.Exception.Message)" -ForegroundColor Red
  Get-Content $apiErr -Tail 15 -ErrorAction SilentlyContinue
  exit 1
}
Write-Host "[api-restart] OK"
