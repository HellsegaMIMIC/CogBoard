@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"
if exist "%ROOT%runtime\node.exe" (
  set "NODE_BIN=%ROOT%runtime\node.exe"
) else (
  where node >nul 2>nul
  if errorlevel 1 (
    echo [错误] 未找到内置 runtime\node.exe，且系统未安装 Node.js。
    echo 请重新下载完整的 Windows 便携压缩包，或安装 Node.js 22+ 后重试。
    pause
    exit /b 1
  )
  set "NODE_BIN=node"
)
if exist "%ROOT%launcher\portable-launch.mjs" (
  "%NODE_BIN%" "%ROOT%launcher\portable-launch.mjs" %*
) else (
  "%NODE_BIN%" "%ROOT%portable-launch.mjs" %*
)
if errorlevel 1 pause
