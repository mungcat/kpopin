@echo off
set LOG=C:\my_apps\BMStube\logs\run-task-out.log
echo ==== run task %DATE% %TIME% ==== > "%LOG%"
schtasks /run /tn "BMS.tube Boot Autostart" >> "%LOG%" 2>&1
echo EXITCODE=%ERRORLEVEL% >> "%LOG%"
