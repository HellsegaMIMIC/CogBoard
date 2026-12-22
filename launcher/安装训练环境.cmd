@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"
if not exist "%ROOT%app\install-env.mjs" set "ROOT=%~dp0..\"
if exist "%ROOT%runtime\node.exe" (
  set "NODE_BIN=%ROOT%runtime\node.exe"
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo Node.js 22.12 or later is required for a source checkout.
    pause
    exit /b 1
  )
  set "NODE_BIN=node"
)
"%NODE_BIN%" "%ROOT%app\install-env.mjs" --install-training %*
set "ERR=%ERRORLEVEL%"
pause
exit /b %ERR%
