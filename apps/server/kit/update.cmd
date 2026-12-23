@echo off
rem Runs update.ps1 (Windows asks for administrator rights).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1" %*
if errorlevel 1 pause
