// CogBoard Portable Windows / Cross-platform Launcher
// Zero hardcoded paths; runs with bundled .\runtime\node.exe or system Node.js >= 22.12.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import { join, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'

const root = resolve(import.meta.dirname, '..')
const appDir = join(root, 'app')
const dataDir = join(root, 'data')
const runtimeDir = join(dataDir, 'runtime')
const profileDir = join(dataDir, 'profile')
const backupDir = join(dataDir, 'backups')
const circuitsDir = join(root, 'circuits')
const stateFile = join(runtimeDir, 'state.json')

const args = new Set(process.argv.slice(2))
const portArg = process.argv.slice(2).find(a => a.startsWith('--port='))
const requestedPort = Number(portArg ? portArg.slice('--port='.length) : (process.env.PORT || 4320))
const mode = args.has('--stop') ? 'stop' : args.has('--status') ? 'status' : 'start'
const noBrowser = args.has('--no-browser')

function readState() {
  try {
    return JSON.parse(readFileSync(stateFile, 'utf8'))
  } catch {
    return null
  }
}

function isPidAlive(pid) {
  if (!pid || !Number.isInteger(pid)) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function isServerHealthy(port) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/manifest.json`, { signal: AbortSignal.timeout(1200) })
    return r.ok
  } catch {
    return false
  }
}

function isPortFree(port) {
  return new Promise(resolvePort => {
    const srv = net.createServer()
    srv.unref()
    srv.on('error', () => resolvePort(false))
    srv.listen(port, '127.0.0.1', () => {
      srv.close(() => resolvePort(true))
    })
  })
}

async function pickPort(preferred) {
  const start = Number.isInteger(preferred) && preferred > 0 ? preferred : 4320
  for (let p = start; p < start + 60; p++) {
    if (await isPortFree(p)) return p
  }
  return 0
}

function detectLtspice() {
  if (process.env.MB_EXTERNAL_LTSPICE_EXE && existsSync(process.env.MB_EXTERNAL_LTSPICE_EXE)) {
    return process.env.MB_EXTERNAL_LTSPICE_EXE
  }
  if (process.platform !== 'win32') return ''
  const candidates = [
    join(process.env.ProgramFiles || 'C:\\Program Files', 'ADI', 'LTspice', 'LTspice.exe'),
    join(process.env.LOCALAPPDATA || '', 'Programs', 'ADI', 'LTspice', 'LTspice.exe'),
    join(process.env.ProgramFiles || 'C:\\Program Files', 'LTC', 'LTspiceXVII', 'XVIIx64.exe'),
    join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'LTC', 'LTspiceIV', 'scad3.exe')
  ]
  return candidates.find(p => p && existsSync(p)) || ''
}

function detectAppBrowser() {
  if (process.platform !== 'win32') return null
  const roots = [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
  const candidates = [
    ...roots.map(r => join(r, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    ...roots.map(r => join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
  ]
  return candidates.find(p => existsSync(p)) || null
}

function openWindow(url) {
  if (noBrowser) return
  if (process.platform === 'win32') {
    const browser = detectAppBrowser()
    if (browser) {
      mkdirSync(profileDir, { recursive: true })
      const child = spawn(browser, [
        '--app=' + url,
        '--start-maximized',
        '--user-data-dir=' + profileDir,
        '--no-first-run',
        '--no-default-browser-check'
      ], { detached: true, stdio: 'ignore', windowsHide: false })
      child.unref()
      const iconScript = join(appDir, 'win-taskbar-icon.ps1')
      const iconFile = join(appDir, 'public', 'favicon.ico')
      if (existsSync(iconScript) && existsSync(iconFile)) {
        const psExe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
        const launchCmd = "Start-Process -FilePath $env:MB_PS_EXE -WindowStyle Hidden -ArgumentList @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',([char]34+$env:MB_ICON_SCRIPT+[char]34),'-IconPath',([char]34+$env:MB_ICON_FILE+[char]34))"
        spawnSync(psExe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', launchCmd], {
          windowsHide: true,
          stdio: 'ignore',
          timeout: 5000,
          env: { ...process.env, MB_PS_EXE: psExe, MB_ICON_SCRIPT: iconScript, MB_ICON_FILE: iconFile }
        })
      }
      return
    }
    const fallback = spawn('cmd.exe', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true })
    fallback.unref()
  } else if (process.platform === 'darwin') {
    spawn('open', [url], { detached: true, stdio: 'ignore' }).unref()
  } else {
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
  }
}

async function stopServer() {
  const st = readState()
  if (!st || !st.pid) {
    console.log('AI白板当前未运行。')
    return
  }
  if (isPidAlive(st.pid)) {
    try {
      process.kill(st.pid, 'SIGTERM')
      await wait(400)
      if (isPidAlive(st.pid)) process.kill(st.pid, 'SIGKILL')
    } catch {}
    console.log(`已停止 AI白板服务（PID ${st.pid}，端口 ${st.port}）。`)
  } else {
    console.log('AI白板服务已退出，正在清理状态文件。')
  }
  try { rmSync(stateFile, { force: true }) } catch {}
}

async function statusServer() {
  const st = readState()
  if (st && isPidAlive(st.pid) && await isServerHealthy(st.port)) {
    console.log(`运行中：http://127.0.0.1:${st.port}/?view=home (PID ${st.pid})`)
    return
  }
  console.log('未运行')
  process.exitCode = 1
}

function parseProxy(raw) {
  const text = String(raw || '').trim()
  if (!text) return null
  let c = text
  if (text.includes('=') && !/^https?:\/\//i.test(text)) {
    const m = {}
    for (const part of text.split(';')) {
      const i = part.indexOf('=')
      if (i > 0) m[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim()
    }
    c = m.https || m.http || ''
    if (!c) return null
  }
  if (/^socks/i.test(c)) return null
  try {
    const u = new URL(/^https?:\/\//i.test(c) ? c : 'http://' + c)
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? u.toString() : null
  } catch {
    return null
  }
}

function withProxyEnv(baseEnv) {
  if (baseEnv.NODE_USE_ENV_PROXY === '0') return baseEnv
  let proxy = parseProxy(baseEnv.HTTPS_PROXY || baseEnv.https_proxy || baseEnv.HTTP_PROXY || baseEnv.http_proxy)
  if (!proxy && process.platform === 'win32') {
    try {
      const r = spawnSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'], {
        encoding: 'utf8',
        windowsHide: true,
        timeout: 1500
      })
      if (r.status === 0 && /ProxyEnable\s+REG_DWORD\s+0x0*1\b/i.test(r.stdout || '')) {
        const m = r.stdout.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i)
        if (m) proxy = parseProxy(m[1])
      }
    } catch {}
  }
  if (!proxy) return baseEnv
  const existingNoProxy = (baseEnv.NO_PROXY || baseEnv.no_proxy || '').split(',').map(s => s.trim()).filter(Boolean)
  for (const h of ['127.0.0.1', 'localhost']) {
    if (!existingNoProxy.includes(h)) existingNoProxy.push(h)
  }
  return {
    ...baseEnv,
    NODE_USE_ENV_PROXY: '1',
    ...(baseEnv.HTTPS_PROXY || baseEnv.https_proxy ? {} : { HTTPS_PROXY: proxy }),
    NO_PROXY: existingNoProxy.join(',')
  }
}

async function startServer() {
  mkdirSync(runtimeDir, { recursive: true })
  mkdirSync(backupDir, { recursive: true })

  // Reuse already-running portable instance for this directory (unless disk version upgraded)
  const prev = readState()
  if (prev && isPidAlive(prev.pid) && await isServerHealthy(prev.port)) {
    let stale = false
    try {
      const diskVersion = JSON.parse(readFileSync(join(appDir, 'release-version.json'), 'utf8')).version || null
      const r = await fetch(`http://127.0.0.1:${prev.port}/api/update/status`, { cache: 'no-store', signal: AbortSignal.timeout(1500) })
      if (r.ok) {
        const data = await r.json().catch(() => null)
        if (diskVersion && data?.currentVersion && data.currentVersion !== diskVersion) stale = true
      }
    } catch {}
    if (stale) {
      console.log('检测到后台服务版本过旧，正在自动重启以加载新版…')
      await stopServer()
    } else {
      const url = `http://127.0.0.1:${prev.port}/?view=home`
      console.log('检测到 AI白板已在运行，正在打开窗口：' + url)
      openWindow(url)
      return
    }
  }

  const port = await pickPort(requestedPort)
  const ltspice = detectLtspice()
  const env = withProxyEnv({
    ...process.env,
    PORT: String(port),
    MB_MANAGED: '0',
    MB_AUTO_UPDATE: process.env.MB_AUTO_UPDATE ?? '1',
    MB_BACKUP_DIR: backupDir,
    MB_CIRCUITS_DIR: circuitsDir,
    ...(ltspice ? { MB_EXTERNAL_LTSPICE_EXE: ltspice } : {})
  })

  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: appDir,
    env,
    windowsHide: true,
    detached: true,
    stdio: 'ignore'
  })
  child.unref()

  let ready = false
  for (let i = 0; i < 45; i++) {
    await wait(250)
    if (await isServerHealthy(port)) {
      ready = true
      break
    }
    if (child.exitCode !== null) break
  }
  if (!ready) {
    throw new Error(`AI白板本机服务未能在端口 ${port} 上就绪，请检查杀毒软件或防火墙拦截。`)
  }

  writeFileSync(stateFile, JSON.stringify({ pid: child.pid, port, startedAt: new Date().toISOString() }, null, 2))
  const url = `http://127.0.0.1:${port}/?view=home`
  console.log('AI白板已启动：' + url + (ltspice ? '（已自动识别本机 LTspice）' : '（离线验证快照模式）'))
  openWindow(url)
}

try {
  if (mode === 'stop') await stopServer()
  else if (mode === 'status') await statusServer()
  else await startServer()
} catch (err) {
  console.error('错误：' + (err?.message || err))
  process.exitCode = 1
}
