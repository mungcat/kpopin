@echo off
set LOG=C:\my_apps\BMStube\logs\kill-ts.log
echo ==== kill stale tailscale %DATE% %TIME% ==== > "%LOG%"
taskkill /PID 4568 /F >> "%LOG%" 2>&1
echo EXITCODE=%ERRORLEVEL% >> "%LOG%"
