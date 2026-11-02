@echo off
rem Execution policy applies only to this helper process; system policy is unchanged.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0server.ps1" %*
exit /b %errorlevel%
