@echo off
REM BMS.tube 베타 자동 시작 (로그온 시) — 고정 주소(Tailscale Funnel)로 서비스 시작
REM 등록: schtasks /Create /TN "BMStube Beta AutoStart" /TR "C:\my_apps\BMStube\scripts\start-beta.cmd" /SC ONLOGON /RL HIGHEST /F
cd /d C:\my_apps\BMStube
powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\my_apps\BMStube\scripts\beta-up.ps1" -Tunnel tailscale >> "C:\my_apps\BMStube\logs\autostart.log" 2>&1
