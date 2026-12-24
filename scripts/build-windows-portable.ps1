<#
.SYNOPSIS
  Build a standalone, zero-install Windows x64 portable ZIP release of CogBoard (AI白板).
.DESCRIPTION
  Bundles app/ (zero npm runtime deps), circuits/, examples/, paper/, portable one-click
  launchers, and a standalone Node.js runtime (runtime\node.exe) so any Windows 10/11 user
  can extract and double-click "启动 AI白板.cmd" or "静默启动 AI白板.vbs" out of the box.
#>
param(
  [string]$Version = 'v1.6.0',
  [string]$NodeExePath = '',
  [string]$OutDir = ''
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
if (-not $OutDir) { $OutDir = Join-Path $root 'dist' }

if (-not $NodeExePath) {
  $cmd = Get-Command node -ErrorAction Stop
  $NodeExePath = $cmd.Source
}
if (-not (Test-Path $NodeExePath)) {
  throw "Node.js executable not found: $NodeExePath"
}

$pkgName = "CogBoard-$Version-win-x64-portable"
$stageRoot = Join-Path $OutDir $pkgName
$zipPath = Join-Path $OutDir "$pkgName.zip"
$shaPath = "$zipPath.sha256"

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
if (Test-Path $stageRoot) { Remove-Item -Recurse -Force $stageRoot }
if (Test-Path $zipPath) { Remove-Item -Force $zipPath }
New-Item -ItemType Directory -Force -Path $stageRoot | Out-Null

Write-Host "[1/5] Copying clean application runtime (excluding node_modules / tests / local backups)..."
$appDst = Join-Path $stageRoot 'app'
$rc = Start-Process -FilePath 'robocopy' -ArgumentList @(
  (Join-Path $root 'app'), $appDst, '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP',
  '/XD', 'node_modules', '.venv', '.runtime', '.backups', 'workspace-evidence', 'tests',
  '/XF', '*.log', '*.tmp'
) -NoNewWindow -Wait -PassThru
if ($rc.ExitCode -ge 8) { throw "robocopy app failed with exit code $($rc.ExitCode)" }

# Bundle minimal browser vendor assets (KaTeX, Lucide, math.js) so portable package runs 100% offline with zero node_modules
$vendorDst = Join-Path $appDst 'public\vendor'
New-Item -ItemType Directory -Force -Path (Join-Path $vendorDst 'katex\fonts') | Out-Null
$nm = Join-Path $root 'app\node_modules'
Copy-Item (Join-Path $nm 'katex\dist\katex.min.js') (Join-Path $vendorDst 'katex\katex.min.js') -Force
Copy-Item (Join-Path $nm 'katex\dist\katex.min.css') (Join-Path $vendorDst 'katex\katex.min.css') -Force
Copy-Item (Join-Path $nm 'katex\dist\fonts\*') (Join-Path $vendorDst 'katex\fonts\') -Force
Copy-Item (Join-Path $nm 'mathjs\lib\browser\math.js') (Join-Path $vendorDst 'mathjs.js') -Force
Copy-Item (Join-Path $nm 'lucide\dist\umd\lucide.min.js') (Join-Path $vendorDst 'lucide.js') -Force

Write-Host "[2/5] Copying built-in circuits, examples, and Apache-2.0 preprint..."
foreach ($dir in @('circuits', 'examples', 'paper')) {
  $src = Join-Path $root $dir
  if (Test-Path $src) {
    $r2 = Start-Process -FilePath 'robocopy' -ArgumentList @(
      $src, (Join-Path $stageRoot $dir), '/E', '/NFL', '/NDL', '/NJH', '/NJS', '/NP'
    ) -NoNewWindow -Wait -PassThru
    if ($r2.ExitCode -ge 8) { throw "robocopy $dir failed with exit code $($r2.ExitCode)" }
  }
}

Write-Host "[3/5] Installing portable one-click Windows launchers & docs..."
$launcherDst = Join-Path $stageRoot 'launcher'
New-Item -ItemType Directory -Force -Path $launcherDst | Out-Null
Copy-Item (Join-Path $root 'launcher\portable-launch.mjs') (Join-Path $launcherDst 'portable-launch.mjs') -Force
foreach ($f in @('启动 AI白板.cmd', '静默启动 AI白板.vbs', '停止 AI白板.cmd', '创建桌面快捷方式.cmd')) {
  Copy-Item (Join-Path $root "launcher\$f") (Join-Path $stageRoot $f) -Force
}
foreach ($doc in @('README.md', 'LICENSE')) {
  $p = Join-Path $root $doc
  if (Test-Path $p) { Copy-Item $p (Join-Path $stageRoot $doc) -Force }
}

Write-Host "[4/5] Bundling standalone Node.js runtime ($NodeExePath)..."
$rtDir = Join-Path $stageRoot 'runtime'
New-Item -ItemType Directory -Force -Path $rtDir | Out-Null
Copy-Item $NodeExePath (Join-Path $rtDir 'node.exe') -Force
$nodeLicense = Join-Path (Split-Path -Parent $NodeExePath) 'LICENSE'
if (Test-Path $nodeLicense) {
  Copy-Item $nodeLicense (Join-Path $rtDir 'NODE-LICENSE.txt') -Force
}

Write-Host "[5/5] Compressing $zipPath ..."
Compress-Archive -Path $stageRoot -DestinationPath $zipPath -CompressionLevel Optimal
$hash = (Get-FileHash $zipPath -Algorithm SHA256).Hash.ToLower()
"$hash  $pkgName.zip" | Set-Content -Path $shaPath -Encoding Ascii

$mb = [math]::Round((Get-Item $zipPath).Length / 1MB, 2)
Write-Host "Built: $zipPath ($mb MB)"
Write-Host "SHA256: $hash"
