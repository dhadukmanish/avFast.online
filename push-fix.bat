@echo off
cd /d "%~dp0"
git add deploy/first-setup.sh
git commit -m "deploy: cron step no longer stops first-setup when root has no crontab"
git push
echo ===== done
pause
