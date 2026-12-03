@echo off
cd /d "%~dp0"
git add -A
git commit -m "Police forms: one PDF for many workers with Aadhaar/PAN copies, WhatsApp share, police-stamp photo marks verified; PAN on worker"
git push
echo ===== done
pause
