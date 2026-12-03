@echo off
rem AvFast.online: first-time setup on the avfast.in server (89.116.122.175). Safe to run again.
rem Uses the same deploy key as avfast.in (C:\Users\<you>\.ssh\accountbook_deploy) if present, else asks the root password.
rem Log: avfast-online-setup-log.txt next to this file.
cd /d "%~dp0"
set KEY=
if exist "%USERPROFILE%\.ssh\accountbook_deploy" set KEY=-i "%USERPROFILE%\.ssh\accountbook_deploy"
echo.
echo ============================================================
echo  Connecting to 89.116.122.175 as root.
echo  If it asks "Are you sure... (yes/no)" type: yes
echo  If it asks a password, type the VPS root password and Enter.
echo  Takes 5-10 minutes the first time. Do not close this window.
echo ============================================================
ssh %KEY% -o StrictHostKeyChecking=accept-new root@89.116.122.175 "curl -fsSL https://raw.githubusercontent.com/dhadukmanish/avFast.online/main/deploy/first-setup.sh | bash && bash /opt/avfast-online/deploy/import-ac.sh; grep SEED_ADMIN /opt/avfast-online/.env" > avfast-online-setup-log.txt 2>&1
echo ===== exit %errorlevel% >> avfast-online-setup-log.txt
type avfast-online-setup-log.txt | findstr /C:"Admin login" /C:"SEED_ADMIN" /C:"HTTP" /C:"!!" /C:"Done" /C:"exit"
pause
