# ============================================================
#  BMS.tube — 베타 서버 중지 (Express + 터널)
#  사용: powershell -ExecutionPolicy Bypass -File scripts\beta-down.ps1
# ============================================================
param([int]$Port = 8080)

$root = Split-Path -Parent $PSScriptRoot
$logDir = Join-Path $root "logs"

function Stop-ByPidFile($file) {
  $p = Join-Path $logDir $file
  if (Test-Path $p) {
    $procId = (Get-Content $p -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($procId) {
      try { & cmd /c "taskkill /PID $procId /T /F" 2>&1 | Out-Null } catch {}
      Write-Host "중지: $file (pid $procId)"
    }
    Remove-Item $p -ErrorAction SilentlyContinue
  }
}

Stop-ByPidFile "api.pid"
Stop-ByPidFile "cloudflared.pid"

Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
  Select-Object -ExpandProperty OwningProcess -Unique |
  ForEach-Object { try { & cmd /c "taskkill /PID $_ /T /F" 2>&1 | Out-Null } catch {} }

try { & cmd /c "taskkill /IM cloudflared.exe /F" 2>&1 | Out-Null } catch {}

Write-Host "BMS.tube 베타 서버를 중지했습니다." -ForegroundColor Yellow