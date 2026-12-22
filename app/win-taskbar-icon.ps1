param(
  [string]$IconPath = (Join-Path $PSScriptRoot 'public\favicon.ico'),
  [string]$TitleMatch = 'AI白板（CogBoard）',
  [int]$WaitSeconds = 30,
  [int]$PollSeconds = 3,
  [string]$MutexName = 'Local\CogBoardTaskbarIconWatcher',
  [int]$TargetPid = 0
)

$ErrorActionPreference = 'SilentlyContinue'
if (-not $IconPath -or -not (Test-Path -LiteralPath $IconPath)) { exit 0 }

$createdNew = $false
$mutex = New-Object System.Threading.Mutex($true, $MutexName, [ref]$createdNew)
if (-not $createdNew) { exit 0 }

Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class CogBoardTaskbarIcon {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

  [DllImport("user32.dll")] public static extern bool SetProcessDpiAwarenessContext(IntPtr value);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern uint GetDpiForWindow(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern int GetSystemMetricsForDpi(int nIndex, uint dpi);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr LoadImage(IntPtr hinst, string lpszName, uint uType, int cxDesired, int cyDesired, uint fuLoad);
  [DllImport("user32.dll")] public static extern bool DestroyIcon(IntPtr hIcon);
  [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam, uint fuFlags, uint uTimeout, out IntPtr lpdwResult);

  public static HashSet<uint> GetBrowserPids() {
    var set = new HashSet<uint>();
    foreach (string name in new[] { "chrome", "msedge" }) {
      System.Diagnostics.Process[] procs = null;
      try {
        procs = System.Diagnostics.Process.GetProcessesByName(name);
        foreach (var p in procs) {
          try { set.Add((uint)p.Id); } finally { p.Dispose(); }
        }
      } catch {}
    }
    return set;
  }

  public static List<IntPtr> FindMatchingWindows(string titleMatch, int targetPid) {
    var targetPids = targetPid > 0 ? new HashSet<uint> { (uint)targetPid } : GetBrowserPids();
    var list = new List<IntPtr>();
    if (targetPids.Count == 0) return list;
    EnumWindows((hWnd, lParam) => {
      if (!IsWindowVisible(hWnd)) return true;
      uint pid;
      GetWindowThreadProcessId(hWnd, out pid);
      if (!targetPids.Contains(pid)) return true;
      int len = GetWindowTextLength(hWnd);
      if (len <= 0) return true;
      var sb = new StringBuilder(len + 1);
      GetWindowText(hWnd, sb, sb.Capacity);
      string title = sb.ToString();
      if (title == titleMatch || title.EndsWith(titleMatch, StringComparison.Ordinal)) {
        list.Add(hWnd);
      }
      return true;
    }, IntPtr.Zero);
    return list;
  }
}
'@

[void][CogBoardTaskbarIcon]::SetProcessDpiAwarenessContext([IntPtr](-4))

$iconCache = @{} # dpi -> @{ small = HICON; big = HICON }

function Get-DpiIcons([uint32]$dpi) {
  if ($dpi -lt 72) { $dpi = 96 }
  if ($iconCache.ContainsKey($dpi)) { return $iconCache[$dpi] }
  $smallPx = [CogBoardTaskbarIcon]::GetSystemMetricsForDpi(49, $dpi) # SM_CXSMICON
  if ($smallPx -lt 16) { $smallPx = [Math]::Max(16, [int][Math]::Round(16 * $dpi / 96.0)) }
  $bigPx = [CogBoardTaskbarIcon]::GetSystemMetricsForDpi(11, $dpi) # SM_CXICON
  if ($bigPx -lt 32) { $bigPx = [Math]::Max(32, [int][Math]::Round(32 * $dpi / 96.0)) }
  $hSmall = [CogBoardTaskbarIcon]::LoadImage([IntPtr]::Zero, $IconPath, 1, $smallPx, $smallPx, 0x10)
  $hBig = [CogBoardTaskbarIcon]::LoadImage([IntPtr]::Zero, $IconPath, 1, $bigPx, $bigPx, 0x10)
  if ($hSmall -eq [IntPtr]::Zero -and $hBig -eq [IntPtr]::Zero) { return $null }
  $entry = @{ small = $hSmall; big = $hBig }
  $iconCache[$dpi] = $entry
  return $entry
}

$WM_GETICON = [uint32]0x007F
$WM_SETICON = [uint32]0x0080
$SMTO_ABORTIFHUNG = [uint32]0x0002
$seenAny = $false
$firstSeenAt = $null
$deadline = (Get-Date).AddSeconds([Math]::Max(5, $WaitSeconds))

try {
  while ($true) {
    $wins = [CogBoardTaskbarIcon]::FindMatchingWindows($TitleMatch, $TargetPid)
    if ($wins.Count -gt 0) {
      if (-not $seenAny) {
        $seenAny = $true
        $firstSeenAt = Get-Date
      }
      foreach ($h in $wins) {
        $dpi = [CogBoardTaskbarIcon]::GetDpiForWindow($h)
        $pair = Get-DpiIcons $dpi
        if (-not $pair) { continue }
        $res = [IntPtr]::Zero
        if ($pair.small -ne [IntPtr]::Zero) {
          $ok = [CogBoardTaskbarIcon]::SendMessageTimeout($h, $WM_GETICON, [IntPtr]::Zero, [IntPtr]::Zero, $SMTO_ABORTIFHUNG, 500, [ref]$res)
          if ($ok -eq [IntPtr]::Zero -or $res -ne $pair.small) {
            [void][CogBoardTaskbarIcon]::SendMessageTimeout($h, $WM_SETICON, [IntPtr]::Zero, $pair.small, $SMTO_ABORTIFHUNG, 500, [ref]$res)
          }
        }
        if ($pair.big -ne [IntPtr]::Zero) {
          $res = [IntPtr]::Zero
          $ok = [CogBoardTaskbarIcon]::SendMessageTimeout($h, $WM_GETICON, [IntPtr]1, [IntPtr]::Zero, $SMTO_ABORTIFHUNG, 500, [ref]$res)
          if ($ok -eq [IntPtr]::Zero -or $res -ne $pair.big) {
            [void][CogBoardTaskbarIcon]::SendMessageTimeout($h, $WM_SETICON, [IntPtr]1, $pair.big, $SMTO_ABORTIFHUNG, 500, [ref]$res)
          }
        }
      }
      if ($firstSeenAt -and ((Get-Date) - $firstSeenAt).TotalSeconds -lt 12) {
        Start-Sleep -Milliseconds 400
      } else {
        Start-Sleep -Seconds ([Math]::Max(2, $PollSeconds))
      }
    } elseif ($seenAny) {
      break
    } elseif ((Get-Date) -ge $deadline) {
      break
    } else {
      Start-Sleep -Seconds 1
    }
  }
} finally {
  foreach ($entry in $iconCache.Values) {
    if ($entry.small -ne [IntPtr]::Zero) { [void][CogBoardTaskbarIcon]::DestroyIcon($entry.small) }
    if ($entry.big -ne [IntPtr]::Zero) { [void][CogBoardTaskbarIcon]::DestroyIcon($entry.big) }
  }
  if ($mutex) {
    try { $mutex.ReleaseMutex() } catch {}
    $mutex.Dispose()
  }
}
