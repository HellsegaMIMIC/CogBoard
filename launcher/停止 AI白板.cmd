@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"
if exist "%ROOT%runtime\node.exe" (
  set "NODE_BIN=%ROOT%runtime\node.exe"
) else (
  set "NODE_BIN=node"
)
if exist "%ROOT%launcher\portable-launch.mjs" (
  "%NODE_BIN%" "%ROOT%launcher\portable-launch.mjs" --stop
) else (
  "%NODE_BIN%" "%ROOT%portable-launch.mjs" --stop
)
timeout /t 2 >nul
