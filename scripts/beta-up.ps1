# ============================================================
#  BMS.tube — 베타 서버 시작 (단일 포트 + 터널)
#  사용:  powershell -ExecutionPolicy Bypass -File scripts\beta-up.ps1
#         (초대코드 지정)  ... -Code bmsbeta-XXXX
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
  elseif ($Code -ne "" -and $_ -match '^BETA_INVITE_CODE=') {
    # ⚠️ 기존 코드를 지우지 않고 **추가**한다 — BETA_INVITE_CODE는 쉼표로 여러 개를 허용한다
    #    (예: bmsbeta-XXXX,betacode2). 예전엔 -Code 로 덮어써서 다른 코드가 조용히 사라졌다.
    $existing = ($_ -replace '^BETA_INVITE_CODE=', '').Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ -ne "" }
    if ($existing -contains $Code) { $_ } else { "BETA_INVITE_CODE=$((@($existing) + $Code) -join ',')" }
  }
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
$apiCmd = "node --enable-source-maps ./dist/index.mjs >> `"$apiLog`" 2>> `"$apiErr`""
Add-Content -Path $apiLog -Value "===== beta-up $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') =====" -Encoding UTF8
Add-Content -Path $apiErr -Value "===== beta-up $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') =====" -Encoding UTF8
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

$tsExe = "C:\Program Files\Tailscale\tailscale.exe"
if (-not (Test-Path $tsExe)) { $tsExe = "tailscale" }

if ($Tunnel -eq "tailscale") { $useTailscale = $true }
elseif ($Tunnel -eq "auto") {
  # ✅ 고정 주소 우선: Tailscale Funnel(재시작해도 주소 안 바뀜) → 없으면 cloudflared(주소 바뀜) → none
  $useTailscale = (Test-Path "C:\Program Files\Tailscale\tailscale.exe")
  if (-not $useTailscale) {
    Write-Warn2 "Tailscale 미설치 → cloudflared 퀵터널 사용(주소가 매번 바뀝니다)"
  }
}

if ($Tunnel -eq "none") {
  Write-Warn2 "터널 생략 — 로컬 전용"
} elseif ($useTailscale) {
  $ts = "C:\Program Files\Tailscale\tailscale.exe"
  if (-not (Test-Path $ts)) { $ts = "tailscale" }
  Write-Step "Tailscale Funnel 시작..."
  & $ts funnel --bg --https=443 "http://127.0.0.1:$Port" | Out-Host
  # ⚠️ 2026-11-15 실측: `tailscale status --json` 은 계정 DisplayName 의 비ASCII 가 깨져
  #    ConvertFrom-Json 이 ArgumentException 으로 죽는다 → 자동 재시작(beta-up)이 통째로 실패하고
  #    서버가 죽은 채 방치됐다(워치독이 50분 뒤 복구). 파싱은 관대하게: try/catch → 정규식 → 이전 주소 재사용.
  $dns = ""
  try { $dns = ((& $ts status --json | Out-String) | ConvertFrom-Json).Self.DNSName } catch { $dns = "" }
  if (-not $dns) {
    try { $dns = [regex]::Match((& $ts status --json | Out-String), '"DNSName"\s*:\s*"([^"]+)"').Groups[1].Value } catch { $dns = "" }
  }
  if ($dns) {
    $publicUrl = "https://$($dns.TrimEnd('.'))"
  } else {
    $prevFile = Join-Path $logDir "current-url.txt"
    if (Test-Path $prevFile) {
      $prevUrl = (Get-Content $prevFile -Raw).Trim()
      if ($prevUrl -match 'ts\.net') { $publicUrl = $prevUrl }
    }
    Write-Warn2 "DNSName 파싱 실패 → 주소 유지: $publicUrl"
  }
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
# ⚠️ 2026-11-20 수정: 코드가 여러 개면 **첫 번째 하나만** 링크에 넣는다.
#   예전엔 쉼표로 전부 붙여(`?code=a,b`) 출력했는데, 그 링크로 들어온 사람은
#   "a,b" 가 통째로 저장돼 **발행이 403 으로 거부**됐다(실측 확인: 채널 프로필 링크가 이 형태면 모든 시청자가 발행 불가).
$inviteCode = ($codeInfo -split ',')[0].Trim()
if ($publicUrl -ne "") {
  $publicUrl | Set-Content (Join-Path $logDir "current-url.txt")
  Write-Host ""
  Write-Ok "외부 접속 주소 : $publicUrl"
  if ($inviteCode) { Write-Ok "초대 링크       : $publicUrl/?code=$inviteCode" }
  Write-Host "  로컬 접속       : http://localhost:$Port"
  Write-Host "  (터널 재시작 시 주소가 바뀔 수 있습니다)"
} else {
  Write-Host "  로컬 접속       : http://localhost:$Port"
}
Write-Host ""
Write-Host "중지: powershell -ExecutionPolicy Bypass -File scripts\beta-down.ps1" -ForegroundColor DarkGray