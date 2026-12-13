@echo off
set LOG=C:\my_apps\BMStube\logs\install-out.log
echo ==== run %DATE% %TIME% ==== > "%LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\my_apps\BMStube\scripts\install-boot-autostart.ps1" >> "%LOG%" 2>&1
echo EXITCODE=%ERRORLEVEL% >> "%LOG%"
