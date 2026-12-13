@echo off
set LOG=C:\my_apps\BMStube\logs\verify-out.log
echo ==== verify %DATE% %TIME% ==== > "%LOG%"
powershell -NoProfile -ExecutionPolicy Bypass -File "C:\Users\djzxcq\AppData\Local\hermes\cache\scratch\verify-autostart.ps1" >> "%LOG%" 2>&1
echo EXITCODE=%ERRORLEVEL% >> "%LOG%"
