@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
where node.exe >nul 2>nul || goto missing
node ATG-Launch.mjs --install %*
set "MB_EXIT=%errorlevel%"
if not "%MB_EXIT%"=="0" if not "%MB_NO_PAUSE%"=="1" pause
exit /b %MB_EXIT%
:missing
echo Install Node.js 22.12 or newer with npm, then reopen this window.
if not "%MB_NO_PAUSE%"=="1" pause
exit /b 1
