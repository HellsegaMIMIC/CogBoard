@echo off
setlocal DisableDelayedExpansion
cd /d "%~dp0" || exit /b 1
where node.exe >nul 2>nul || goto missing
if /i "%~1"=="--status" (
  node ATG-Launch.mjs --status
) else if /i "%~1"=="--browser-only" (
  node ATG-Launch.mjs --diagnose-browser
) else (
  node ATG-Launch.mjs --diagnose
)
set "MB_EXIT=%errorlevel%"
if not "%MB_EXIT%"=="0" if not "%MB_NO_PAUSE%"=="1" pause
exit /b %MB_EXIT%
:missing
echo Install Node.js 22.12 or newer with npm, then reopen this window.
if not "%MB_NO_PAUSE%"=="1" pause
exit /b 1
