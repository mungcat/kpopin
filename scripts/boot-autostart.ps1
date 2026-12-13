$ErrorActionPreference = "Continue"
$log = "C:\my_apps\BMStube\logs\boot-autostart.log"
function L($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Out-File -FilePath $log -Append -Encoding utf8 }

L "=== boot autostart begin (user=$env:USERNAME) ==="

# 1) wait for the Tailscale adapter (max 150s)
$ts = "C:\Program Files\Tailscale\tailscale.exe"
for ($i = 0; $i -lt 30; $i++) {
    $na = Get-NetAdapter -Name "Tailscale" -ErrorAction SilentlyContinue
    if ($na -and $na.Status -eq "Up") { L "tailscale adapter up after $($i*5)s"; break }
    Start-Sleep -Seconds 5
}

# 2) WAIT ONLY for the backend. Never run 'tailscale up' here:
#    under SYSTEM it starts a second daemon and logs the node out (measured 2026-12-13).
$bs = ""
for ($i = 0; $i -lt 24; $i++) {
    try {
        $raw = & $ts status --json 2>$null
        if ($raw) { $bs = ($raw | ConvertFrom-Json).BackendState }
    } catch { $bs = "" }
    if ($bs -eq "Running") { break }
    Start-Sleep -Seconds 5
}
L "tailscale backend: $bs"

# 3) start the game server (+ funnel). beta-up handles tunnel setup.
& powershell -NoProfile -ExecutionPolicy Bypass -File "C:\my_apps\BMStube\scripts\beta-up.ps1" -SkipBuild -Tunnel tailscale *>> $log
L "=== boot autostart end ==="
