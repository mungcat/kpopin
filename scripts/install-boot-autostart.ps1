$ErrorActionPreference = "Stop"
$log = "C:\my_apps\BMStube\logs\install-autostart.log"
function L($m) { "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') $m" | Out-File -FilePath $log -Append -Encoding utf8 }

L "=== install begin (elevated=$(([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator))) ==="

$taskName = "BMS.tube Boot Autostart"
$psExe = "C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe"
$psArgs = '-NoProfile -ExecutionPolicy Bypass -File "C:\my_apps\BMStube\scripts\boot-autostart.ps1"'

Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue

$action = New-ScheduledTaskAction -Execute $psExe -Argument $psArgs
$trigger = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 2)
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
L "task registered: $taskName"

# Windows Update: download automatically, but do NOT install/reboot without consent
$au = "HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU"
if (-not (Test-Path $au)) { New-Item -Path $au -Force | Out-Null }
Set-ItemProperty -Path $au -Name AUOptions -Value 3 -Type DWord
Set-ItemProperty -Path $au -Name NoAutoRebootWithLoggedOnUsers -Value 1 -Type DWord
Set-ItemProperty -Path $au -Name NoAutoUpdate -Value 0 -Type DWord
L "update policy: AUOptions=3, NoAutoRebootWithLoggedOnUsers=1"

# keep the machine awake at machine level too
powercfg /change standby-timeout-ac 0
powercfg /change hibernate-timeout-ac 0
powercfg /setacvalueindex SCHEME_CURRENT SUB_SLEEP UNATTENDSLEEP 0
powercfg /setactive SCHEME_CURRENT
L "powercfg applied"

L "=== install done ==="

Add-Type -AssemblyName System.Windows.Forms
[System.Windows.Forms.MessageBox]::Show(
    "설치 완료`n`n- 부팅 시 자동 실행: BMS.tube Boot Autostart (SYSTEM)`n- 윈도우 업데이트: 다운로드만, 설치는 알림 후`n- 절전 방지 적용",
    "K-pop'in 자동 복구 설정",
    [System.Windows.Forms.MessageBoxButtons]::OK,
    [System.Windows.Forms.MessageBoxIcon]::Information
) | Out-Null
