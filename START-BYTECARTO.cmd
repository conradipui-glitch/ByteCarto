@echo off
cd /d "%~dp0"
node scripts\native-preview.mjs
if errorlevel 1 pause
