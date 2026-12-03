@echo off
cd /d "%~dp0"
git add -A
git commit -m "Agency board with IN-OUT timesheet; attendance day table"
git push
echo ===== done
pause
