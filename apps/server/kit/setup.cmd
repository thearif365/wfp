@echo off
rem Runs setup.ps1 (Windows asks for administrator rights).
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1" %*
if errorlevel 1 pause
