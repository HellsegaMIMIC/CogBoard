@echo off
chcp 65001 >nul
setlocal
set "ROOT=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$root = '%ROOT%'.TrimEnd('\');" ^
  "$vbs = Join-Path $root '静默启动 AI白板.vbs';" ^
  "$ico = Join-Path $root 'app\public\favicon.ico';" ^
  "$desktop = [Environment]::GetFolderPath('Desktop');" ^
  "$lnkPath = Join-Path $desktop 'AI白板.lnk';" ^
  "$ws = New-Object -ComObject WScript.Shell;" ^
  "$sc = $ws.CreateShortcut($lnkPath);" ^
  "$sc.TargetPath = $vbs;" ^
  "$sc.WorkingDirectory = $root;" ^
  "if (Test-Path $ico) { $sc.IconLocation = $ico + ',0' };" ^
  "$sc.Description = 'AI白板（CogBoard）本地交互式白板';" ^
  "$sc.Save();" ^
  "Write-Host '已创建桌面快捷方式：' $lnkPath"
pause
