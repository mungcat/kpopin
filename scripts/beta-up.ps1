# ============================================================
#  BMS.tube — 베타 서버 시작 (단일 포트 + 터널)
#  사용:  powershell -ExecutionPolicy Bypass -File scripts\beta-up.ps1
#         (초대코드 지정)  ... -Code bmsbeta-9x4q
#         (재빌드 생략)    ... -SkipBuild
#
#  ⚠ 구현 노트: Start-Process -RedirectStandardOutput 은 PowerShell 5.1에서
#    자식 프로세스가 끝날 때까지 스크립트를 블로킹한다. 그래서 cmd /c 로
#    리다이렉션을 위임하고, 프로세스 핸들은 cmd(래퍼) 기준으로 관리한다.
# ============================================================
param(
  [int]$Port = 8080,
  [ValidateSet("auto", "cloudflare", "tailscale", "none")]
  [string]$Tunnel = "auto",
  [string]$Code = "",
  [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$logDir = Join-Path $root "logs"
New-Item -ItemType Directory -Force -Path $logDir | Out-Null

$env:PATH = "$env:APPDATA\npm;$env:PATH"

function Write-Step($m) { Write-Host "[BMS.tube] $m" -ForegroundColor Cyan }
function Write-Ok($m) { Write-Host "[BMS.tube] $m" -ForegroundColor Green }
function Write-Warn2($m) { Write-Host "[BMS.tube] $m" -ForegroundColor Yellow }

# ---------- 0. .env 보정 (PORT, BETA_INVITE_CODE) ----------
$envFile = Join-Path $root ".env"
if (-not (Test-Path $envFile)) {
  Copy-Item (Join-Path $root ".env.example") $envFile
  Write-Step ".env 생성 (.env.example 복사)"
}
$lines = Get-Content $envFile
$lines = $lines | ForEach-Object {
  if ($_ -match '^PORT=') { "PORT=$Port" }
  elseif ($Code -ne "" -and $_ -match '^BETA_INVITE_CODE=') { "BETA_INVITE_CODE=$Code" }
  else { $_ }
}
Set-Content -Path $envFile -Value $lines -Encoding UTF8

# ---------- 1. 빌드 ----------
if (-not $SkipBuild) {
  Write-Step "프론트 빌드..."
  & pnpm --filter '@workspace/rhythm-game' run build | Out-Host
  if ($LASTEXITCODE -ne 0) { throw "프론트 빌드 실패" }

  Write-Step "백엔드 빌드..."
  Push-Location (Join-Path $root "artifacts\api-server")
  & pnpm run build | Out-Host
  $rc = $LASTEXITCODE
  Pop-Location
  if ($rc -ne 0) { throw "백엔드 빌드 실패" }
}

# ---------- 2. 기존 서버/터널 정리 ----------
function Stop-Tree($pidFile) {
  $f = Join-Path $logDir $pidFile
  if (Test-Path $f) {
    $old = (Get-Content $f -ErrorAction SilentlyContinue | Select-Object -First 1)
    if ($old) {
      try { & cmd /c "taskkill /PID $old /T /F" 2>&1 | Out-Null } catch {}
    }
    Remove-Item $f -ErrorAction SilentlyContinue
  }
}
Stop-Tree "api.pid"
Stop-Tree "cloudflared.pid"

Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue |
  Select-Object -ExpandProperty OwningProcess -Unique |
  ForEach-Object { try { & cmd /c "taskkill /PID $_ /T /F" 2>&1 | Out-Null } catch {} }
Start-Sleep -Milliseconds 500

# ---------- 3. 백엔드(+정적 프론트) 시작 ----------
Write-Step "Express 서버 시작 (포트 $Port)..."
$apiLog = Join-Path $logDir "api.log"
$apiErr = Join-Path $logDir "api.err.log"
$apiCmd = "node --enable-source-maps ./dist/index.mjs > `"$apiLog`" 2> `"$apiErr`""
$api = Start-Process -FilePath "cmd.exe" -ArgumentList "/c", $apiCmd `
  -WorkingDirectory (Join-Path $root "artifacts\api-server") `
  -WindowStyle Hidden -PassThru
$api.Id | Set-Content (Join-Path $logDir "api.pid")

$healthOk = $false
$h = $null
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  try {
    $h = Invoke-RestMethod "http://127.0.0.1:$Port/api/healthz" -TimeoutSec 2
    if ($h.status -eq "ok") { $healthOk = $true; break }
  } catch {}
}
if (-not $healthOk) { throw "서버가 $Port 에서 응답하지 않습니다. logs\api.err.log 확인" }
Write-Ok "서버 OK (pid $($api.Id)) — DB 차트 $($h.db.charts)개"

# ---------- 4. 터널 ----------
$publicUrl = ""
$useTailscale = $false
$cf = Join-Path $root ".tools\cloudflared.exe"

if ($Tunnel -eq "tailscale") { $useTailscale = $true }
elseif ($Tunnel -eq "auto") { $useTailscale = -not (Test-Path $cf) }

if ($Tunnel -eq "none") {
  Write-Warn2 "터널 생략 — 로컬 전용"
} elseif ($useTailscale) {
  $ts = "C:\Program Files\Tailscale\tailscale.exe"
  if (-not (Test-Path $ts)) { $ts = "tailscale" }
  Write-Step "Tailscale Funnel 시작..."
  & $ts funnel --bg --https=443 "http://127.0.0.1:$Port" | Out-Host
  $dns = (& $ts status --json | ConvertFrom-Json).Self.DNSName
  $publicUrl = "https://$($dns.TrimEnd('.'))"
} else {
  Write-Step "Cloudflare 터널 시작..."
  $cfLog = Join-Path $logDir "cloudflared.log"
  # 중첩 따옴표/리다이렉션 문제를 피하려고 cloudflared 자체 --logfile 옵션을 사용
  Remove-Item $cfLog -ErrorAction SilentlyContinue
  $tun = Start-Process -FilePath $cf `
    -ArgumentList "tunnel", "--url", "http://localhost:$Port", "--no-autoupdate", "--logfile", $cfLog `
    -WorkingDirectory $root -WindowStyle Hidden -PassThru
  $tun.Id | Set-Content (Join-Path $logDir "cloudflared.pid")

  for ($i = 0; $i -lt 90; $i++) {
    Start-Sleep -Milliseconds 500
    if (Test-Path $cfLog) {
      $m = Select-String -Path $cfLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -AllMatches |
        Select-Object -First 1
      if ($m) { $publicUrl = $m.Matches[0].Value; break }
    }
  }
  if ($publicUrl -eq "") {
    Write-Warn2 "터널 URL을 아직 못 받았습니다. logs\cloudflared.log 확인"
    Write-Warn2 "터널 프로세스 alive: $(-not $tun.HasExited)"
  }
}

# ---------- 5. 결과 ----------
$codeInfo = (Select-String -Path $envFile -Pattern '^BETA_INVITE_CODE=(.*)$').Matches.Groups[1].Value
if ($publicUrl -ne "") {
  $publicUrl | Set-Content (Join-Path $logDir "current-url.txt")
  Write-Host ""
  Write-Ok "외부 접속 주소 : $publicUrl"
  if ($codeInfo) { Write-Ok "초대 링크       : $publicUrl/?code=$codeInfo" }
  Write-Host "  로컬 접속       : http://localhost:$Port"
  Write-Host "  (터널 재시작 시 주소가 바뀔 수 있습니다)"
} else {
  Write-Host "  로컬 접속       : http://localhost:$Port"
}
Write-Host ""
Write-Host "중지: powershell -ExecutionPolicy Bypass -File scripts\beta-down.ps1" -ForegroundColor DarkGray