// Local live-update service for CogBoard (AI白板).
// Strictly allowlists GitHub Releases (or explicit local test feed), verifies SHA-256,
// supports HTTP CONNECT proxies (env + Windows system proxy), stages extraction,
// and restarts portable or nested desktop Windows installations cleanly while preserving user data.
import { createHash } from 'node:crypto'
import { spawn, spawnSync } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { join, resolve } from 'node:path'
import tls from 'node:tls'

const ALLOWED_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'uploads.github.com'
])

const psq = s => String(s).replace(/'/g, "''")

export function parseSemver(v) {
  const m = String(v || '').trim().replace(/^v/i, '').match(/^(\d+)\.(\d+)\.(\d+)/)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0]
}

export function compareSemver(a, b) {
  const pa = parseSemver(a), pb = parseSemver(b)
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1
  }
  return 0
}

export function parseProxyServer(raw) {
  const text = String(raw || '').trim()
  if (!text) return null
  let candidate = text
  if (text.includes('=') && !/^https?:\/\//i.test(text)) {
    const map = {}
    for (const part of text.split(';')) {
      const idx = part.indexOf('=')
      if (idx <= 0) continue
      const k = part.slice(0, idx).trim().toLowerCase()
      const v = part.slice(idx + 1).trim()
      if (v) map[k] = v
    }
    candidate = map.https || map.http || ''
    if (!candidate) return null
  }
  if (/^socks/i.test(candidate)) return null
  const withScheme = /^https?:\/\//i.test(candidate) ? candidate : `http://${candidate}`
  try {
    const u = new URL(withScheme)
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null
    if (!u.hostname) return null
    return u.toString()
  } catch {
    return null
  }
}

export function detectWindowsSystemProxy() {
  if (process.platform !== 'win32') return null
  try {
    const r = spawnSync('reg.exe', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 1500
    })
    if (r.status !== 0 || !r.stdout) return null
    const enabled = /ProxyEnable\s+REG_DWORD\s+0x0*1\b/i.test(r.stdout)
    if (!enabled) return null
    const m = r.stdout.match(/ProxyServer\s+REG_SZ\s+([^\r\n]+)/i)
    return m ? parseProxyServer(m[1]) : null
  } catch {
    return null
  }
}

export function resolveProxyUrl(env = process.env) {
  const fromEnv = parseProxyServer(env.HTTPS_PROXY || env.https_proxy || env.HTTP_PROXY || env.http_proxy)
  if (fromEnv) return fromEnv
  if (env.MB_UPDATE_DISABLE_SYSTEM_PROXY === '1') return null
  return detectWindowsSystemProxy()
}

export function formatFetchError(err) {
  if (!err) return '无法连接更新服务器'
  const cause = err.cause
  const detail = cause?.code || cause?.message || err.code || ''
  const msg = String(err.message || '').trim()
  if (msg && msg !== 'fetch failed') {
    return detail && !msg.includes(detail) ? `${msg}（${detail}）` : msg
  }
  if (detail) return `网络请求失败（${detail}），请检查网络或代理设置`
  return '无法连接更新服务器，请检查网络或代理设置'
}

export function detectInstallLayout(appDir) {
  const installRoot = resolve(appDir, '..')
  const desktopRoot = resolve(appDir, '..', '..', '..')
  if (existsSync(join(installRoot, '.git'))) {
    return { mode: 'source', canApply: false, installRoot }
  }
  if (existsSync(join(installRoot, 'launcher', 'portable-launch.mjs'))) {
    return { mode: 'portable', canApply: process.platform === 'win32', installRoot }
  }
  if (existsSync(join(desktopRoot, 'Desktop.mjs')) && !existsSync(join(desktopRoot, '.git'))) {
    return { mode: 'desktop', canApply: process.platform === 'win32', installRoot, desktopRoot }
  }
  return { mode: 'source', canApply: false, installRoot }
}

export function buildApplyScript({ layout, stagedDir, installRoot, desktopRoot, nodeExe, port, pid, stagingWorkDir, logPath }) {
  const lines = [
    `$ErrorActionPreference = 'SilentlyContinue'`,
    ...(logPath ? [
      `$logFile = '${psq(logPath)}'`,
      `function Log-Step([string]$msg) { try { Add-Content -LiteralPath $logFile -Value ("[" + (Get-Date -Format 's') + "] " + $msg) -Encoding UTF8 } catch {} }`,
      `try { Set-Content -LiteralPath $logFile -Value ("[" + (Get-Date -Format 's') + "] apply-update start mode=${layout.mode} pid=${pid}") -Encoding UTF8 } catch {}`
    ] : [
      `function Log-Step([string]$msg) {}`
    ]),
    `$targetPid = ${pid}`,
    `$deadline = (Get-Date).AddSeconds(12)`,
    `while ((Get-Date) -lt $deadline) { if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Milliseconds 200 }`,
    `Start-Sleep -Milliseconds 350`,
    `Log-Step 'target process wait finished'`,
    `$src = '${psq(stagedDir)}'`
  ]
  if (layout.mode === 'desktop') {
    const desk = desktopRoot || layout.desktopRoot
    const appDst = join(installRoot, 'app')
    lines.push(
      `$installRoot = '${psq(installRoot)}'`,
      `$desktopRoot = '${psq(desk)}'`,
      `$appDst = '${psq(appDst)}'`,
      `$srcApp = Join-Path $src 'app'`,
      `if (Test-Path -LiteralPath $srcApp) {`,
      `  robocopy $srcApp $appDst /E /IS /IT /XD node_modules .venv .runtime .backups __pycache__ .pytest_cache workspace-evidence 'evidence*' tests /XF build-atg-courses.mjs atg-native-course.test.mjs atg-wide-boards.test.mjs /NFL /NDL /NJH /NJS /NP | Out-Null`,
      `  Log-Step ("robocopy app exit=" + $LASTEXITCODE)`,
      `}`,
      `$srvPath = Join-Path $appDst 'server.mjs'`,
      `if (Test-Path -LiteralPath $srvPath) {`,
      `  $srvTxt = [System.IO.File]::ReadAllText($srvPath, [System.Text.Encoding]::UTF8)`,
      `  $legacy = "file=join(base,'..','paper','paper.pdf');"`,
      `  if ($srvTxt.Contains($legacy)) {`,
      `    $srvTxt = $srvTxt.Replace($legacy, "file=join(base,'..','..','..','paper','paper.pdf');")`,
      `    [System.IO.File]::WriteAllText($srvPath, $srvTxt, (New-Object System.Text.UTF8Encoding($false)))`,
      `    Log-Step 'patched legacy server.mjs paper.pdf path'`,
      `  }`,
      `}`,
      `foreach ($dir in @('examples','circuits')) {`,
      `  $s = Join-Path $src $dir; $d = Join-Path $installRoot $dir`,
      `  if (Test-Path -LiteralPath $s) { robocopy $s $d /E /NFL /NDL /NJH /NJS /NP | Out-Null; Log-Step ("robocopy " + $dir + " exit=" + $LASTEXITCODE) }`,
      `}`,
      `$srcPaper = Join-Path $src 'paper'`,
      `if (Test-Path -LiteralPath $srcPaper) { robocopy $srcPaper (Join-Path $desktopRoot 'paper') /E /NFL /NDL /NJH /NJS /NP | Out-Null; Log-Step ("robocopy paper exit=" + $LASTEXITCODE) }`,
      `Start-Process -FilePath '${psq(nodeExe)}' -ArgumentList @('"${psq(join(desk, 'Desktop.mjs'))}"','--check') -WorkingDirectory $desktopRoot -WindowStyle Hidden`,
      `Log-Step 'launched Desktop.mjs --check'`
    )
  } else {
    const launcherPath = join(installRoot, 'launcher', 'portable-launch.mjs')
    lines.push(
      `$dst = '${psq(installRoot)}'`,
      `foreach ($dir in @('app','examples','launcher','paper')) {`,
      `  $s = Join-Path $src $dir; $d = Join-Path $dst $dir`,
      `  if (Test-Path -LiteralPath $s) { robocopy $s $d /MIR /IS /IT /XD node_modules .venv .runtime .backups __pycache__ /NFL /NDL /NJH /NJS /NP | Out-Null; Log-Step ("robocopy " + $dir + " exit=" + $LASTEXITCODE) }`,
      `}`,
      `$srcCircuits = Join-Path $src 'circuits'`,
      `if (Test-Path -LiteralPath $srcCircuits) { robocopy $srcCircuits (Join-Path $dst 'circuits') /E /NFL /NDL /NJH /NJS /NP | Out-Null; Log-Step ("robocopy circuits exit=" + $LASTEXITCODE) }`,
      `Get-ChildItem -Path $src -File | ForEach-Object { Copy-Item $_.FullName (Join-Path $dst $_.Name) -Force }`,
      `Start-Process -FilePath '${psq(nodeExe)}' -ArgumentList @('"${psq(launcherPath)}"','--no-browser','--port=${port}') -WorkingDirectory $dst -WindowStyle Hidden`,
      `Log-Step 'launched portable-launch.mjs'`
    )
  }
  lines.push(
    `Start-Sleep -Seconds 2`,
    `Remove-Item -Recurse -Force '${psq(stagingWorkDir)}' -ErrorAction SilentlyContinue`,
    `Log-Step 'cleanup done'`
  )
  return lines.join('\r\n')
}

function isAllowedUrl(rawUrl, allowLocal) {
  let u
  try { u = new URL(rawUrl) } catch { return false }
  if (allowLocal && u.protocol === 'http:' && isLoopbackHost(u.hostname)) return true
  if (u.protocol !== 'https:') return false
  return ALLOWED_HOSTS.has(u.hostname.toLowerCase())
}

function isLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase()
  return h === '127.0.0.1' || h === 'localhost' || h === '::1' || h === '[::1]'
}

function fetchViaHttpProxy(targetUrl, opts, proxyUrl) {
  const target = new URL(targetUrl)
  const proxy = new URL(proxyUrl)
  const targetPort = Number(target.port || 443)
  const targetAuthority = `${target.hostname}:${targetPort}`
  const signal = opts?.signal

  return new Promise((resolveRes, rejectRes) => {
    let settled = false
    let connectReq = null
    let req = null
    let tlsSocket = null
    let rawSocket = null

    const cleanupAbort = () => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort)
    }
    const fail = err => {
      if (settled) return
      settled = true
      cleanupAbort()
      try { req?.destroy() } catch {}
      try { connectReq?.destroy() } catch {}
      try { tlsSocket?.destroy() } catch {}
      try { rawSocket?.destroy() } catch {}
      rejectRes(err)
    }
    const onAbort = () => {
      const err = signal.reason instanceof Error ? signal.reason : new Error('The operation was aborted')
      err.name = err.name || 'AbortError'
      fail(err)
    }
    if (signal?.aborted) return onAbort()
    if (signal) signal.addEventListener('abort', onAbort, { once: true })

    const connectHeaders = { Host: targetAuthority }
    if (proxy.username || proxy.password) {
      const creds = `${decodeURIComponent(proxy.username)}:${decodeURIComponent(proxy.password)}`
      connectHeaders['Proxy-Authorization'] = `Basic ${Buffer.from(creds).toString('base64')}`
    }
    const proxyTransport = proxy.protocol === 'https:' ? https : http
    connectReq = proxyTransport.request({
      host: proxy.hostname,
      port: Number(proxy.port || (proxy.protocol === 'https:' ? 443 : 80)),
      method: 'CONNECT',
      path: targetAuthority,
      headers: connectHeaders,
      agent: false
    })
    connectReq.once('error', fail)
    connectReq.once('connect', (cRes, socket, head) => {
      rawSocket = socket
      if (cRes.statusCode !== 200) {
        return fail(new Error(`代理 CONNECT 失败（HTTP ${cRes.statusCode}）`))
      }
      if (head && head.length > 0) socket.unshift(head)
      tlsSocket = tls.connect({ socket, servername: target.hostname })
      tlsSocket.once('error', fail)

      req = https.request({
        host: target.hostname,
        port: targetPort,
        method: opts?.method || 'GET',
        path: `${target.pathname}${target.search}`,
        headers: { Host: target.host, ...(opts?.headers || {}) },
        createConnection: () => tlsSocket,
        agent: false
      }, res => {
        if (settled) {
          res.resume()
          return
        }
        settled = true
        cleanupAbort()
        const status = res.statusCode || 0
        const readText = () => new Promise((r, j) => {
          const chunks = []
          res.on('data', d => chunks.push(d))
          res.once('end', () => r(Buffer.concat(chunks).toString('utf8')))
          res.once('error', j)
        })
        resolveRes({
          ok: status >= 200 && status < 300,
          status,
          headers: {
            get(name) {
              const val = res.headers[String(name).toLowerCase()]
              return Array.isArray(val) ? val.join(', ') : (val ?? null)
            }
          },
          body: res,
          text: readText,
          async json() { return JSON.parse(await readText()) }
        })
      })
      req.once('error', fail)
      req.end()
    })
    connectReq.end()
  })
}

async function safeFetch(url, opts, allowLocal, maxRedirects = 5) {
  let cur = url
  for (let i = 0; i <= maxRedirects; i++) {
    if (!isAllowedUrl(cur, allowLocal)) throw new Error('拒绝不受信任的更新下载地址')
    const u = new URL(cur)
    const proxyUrl = (!isLoopbackHost(u.hostname) && u.protocol === 'https:') ? resolveProxyUrl() : null
    let r
    if (proxyUrl) {
      try {
        r = await fetchViaHttpProxy(cur, opts, proxyUrl)
      } catch (err) {
        if (opts?.signal?.aborted) throw err
        r = await fetch(cur, { ...opts, redirect: 'manual' })
      }
    } else {
      r = await fetch(cur, { ...opts, redirect: 'manual' })
    }
    if ([301, 302, 303, 307, 308].includes(r.status)) {
      const loc = r.headers.get('location')
      if (r.body?.resume) r.body.resume()
      else if (r.body?.cancel) r.body.cancel().catch(() => {})
      if (!loc) throw new Error('更新重定向缺少目标地址')
      cur = new URL(loc, cur).toString()
      continue
    }
    return r
  }
  throw new Error('更新下载重定向次数过多')
}

function runPowerShell(args) {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', ...args], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let err = ''
    child.stderr.on('data', d => { err += d.toString() })
    child.once('error', rejectRun)
    child.once('exit', code => {
      if (code === 0) resolveRun()
      else rejectRun(new Error(err.trim() || `PowerShell 退出码 ${code}`))
    })
  })
}

export function createUpdater({ appDir, getPort, onBeforeRestart }) {
  const layout = detectInstallLayout(appDir)
  const installRoot = layout.installRoot
  let meta = { version: '1.6.0', repo: 'HellsegaMIMIC/CogBoard' }
  try {
    meta = { ...meta, ...JSON.parse(readFileSync(join(appDir, 'release-version.json'), 'utf8')) }
  } catch {}

  const allowLocal = process.env.MB_UPDATE_ALLOW_LOCAL_FEED === '1'
  const feedUrl = process.env.MB_UPDATE_FEED_URL || `https://api.github.com/repos/${meta.repo}/releases/latest`
  const autoCheck = process.env.MB_AUTO_UPDATE === '1'
  const canApply = layout.canApply

  const dataDir = join(installRoot, 'data')
  const stagingRoot = join(dataDir, 'update-staging')

  const state = {
    currentVersion: meta.version,
    repo: meta.repo,
    state: 'idle', // idle | checking | up-to-date | available | downloading | ready | applying | error
    latestVersion: null,
    releaseUrl: `https://github.com/${meta.repo}/releases`,
    releaseTitle: null,
    releaseNotes: null,
    assetName: null,
    assetUrl: null,
    sha256Url: null,
    progress: 0,
    downloadedBytes: 0,
    totalBytes: 0,
    stagedDir: null,
    checkedAt: null,
    error: null,
    autoCheck,
    canApply,
    installMode: layout.mode
  }

  let checkingPromise = null
  let downloadingPromise = null

  function snapshot() {
    return {
      currentVersion: state.currentVersion,
      repo: state.repo,
      state: state.state,
      latestVersion: state.latestVersion,
      releaseUrl: state.releaseUrl,
      releaseTitle: state.releaseTitle,
      assetName: state.assetName,
      progress: state.progress,
      downloadedBytes: state.downloadedBytes,
      totalBytes: state.totalBytes,
      checkedAt: state.checkedAt,
      error: state.error,
      autoCheck: state.autoCheck,
      canApply: state.canApply,
      installMode: state.installMode
    }
  }

  async function fetchLatestRelease() {
    const res = await safeFetch(feedUrl, {
      headers: {
        'Accept': 'application/vnd.github+json',
        'User-Agent': `CogBoard-Updater/${state.currentVersion}`
      },
      signal: AbortSignal.timeout(8000)
    }, allowLocal)
    if (!res.ok) throw new Error(`检查更新失败（HTTP ${res.status}）`)
    const rel = await res.json()
    const tag = String(rel.tag_name || '').trim()
    const latest = tag.replace(/^v/i, '')
    const assets = Array.isArray(rel.assets) ? rel.assets : []
    const zipAsset = assets.find(a => /win-x64-portable\.zip$/i.test(a.name || ''))
      || assets.find(a => /\.zip$/i.test(a.name || ''))
    const shaAsset = zipAsset ? assets.find(a => a.name === zipAsset.name + '.sha256') : null

    state.checkedAt = Date.now()
    state.latestVersion = latest || null
    state.releaseUrl = rel.html_url || state.releaseUrl
    state.releaseTitle = rel.name || tag
    state.releaseNotes = String(rel.body || '').slice(0, 1200)
    state.assetName = zipAsset?.name || null
    state.assetUrl = zipAsset?.browser_download_url || null
    state.sha256Url = shaAsset?.browser_download_url || null

    return {
      latest,
      hasUpdate: Boolean(latest && compareSemver(latest, state.currentVersion) > 0),
      assetUrl: state.assetUrl
    }
  }

  async function check() {
    if (checkingPromise) return checkingPromise
    if (state.state === 'downloading' || state.state === 'ready' || state.state === 'applying') {
      return snapshot()
    }
    checkingPromise = (async () => {
      state.state = 'checking'
      state.error = null
      try {
        const info = await fetchLatestRelease()
        state.state = info.hasUpdate ? 'available' : 'up-to-date'
      } catch (err) {
        state.state = 'error'
        state.error = formatFetchError(err)
      } finally {
        checkingPromise = null
      }
      return snapshot()
    })()
    return checkingPromise
  }

  function download() {
    if (downloadingPromise) return downloadingPromise
    if (state.state === 'ready') return Promise.resolve(snapshot())
    // Immediately transition to 'downloading' so callers returning 202 snapshot trigger polling.
    state.state = 'downloading'
    state.progress = 0
    state.downloadedBytes = 0
    state.totalBytes = 0
    state.error = null

    downloadingPromise = (async () => {
      let workDir = null
      try {
        if (!state.assetUrl) {
          const info = await fetchLatestRelease()
          if (!info.hasUpdate || !info.assetUrl) {
            throw new Error('当前没有可下载的便携更新包')
          }
        }
        workDir = join(stagingRoot, 'v' + state.latestVersion)
        const zipFile = join(workDir, 'package.zip')
        const extractDir = join(workDir, 'extracted')

        rmSync(workDir, { recursive: true, force: true })
        mkdirSync(workDir, { recursive: true })

        const res = await safeFetch(state.assetUrl, {
          headers: { 'User-Agent': `CogBoard-Updater/${state.currentVersion}` },
          signal: AbortSignal.timeout(300_000)
        }, allowLocal)
        if (!res.ok || !res.body) throw new Error(`下载更新包失败（HTTP ${res.status}）`)
        const total = Number(res.headers.get('content-length') || 0)
        state.totalBytes = total

        const hash = createHash('sha256')
        const out = createWriteStream(zipFile)
        for await (const chunk of res.body) {
          const buf = Buffer.from(chunk)
          hash.update(buf)
          out.write(buf)
          state.downloadedBytes += buf.length
          if (total > 0) state.progress = Math.min(95, Math.round((state.downloadedBytes / total) * 95))
        }
        await new Promise((r, j) => { out.end(err => err ? j(err) : r()) })
        const actualSha = hash.digest('hex').toLowerCase()

        if (state.sha256Url) {
          const sRes = await safeFetch(state.sha256Url, {
            headers: { 'User-Agent': `CogBoard-Updater/${state.currentVersion}` },
            signal: AbortSignal.timeout(15_000)
          }, allowLocal)
          if (!sRes.ok) throw new Error('无法下载 SHA-256 校验文件')
          const expected = (await sRes.text()).trim().split(/\s+/)[0].toLowerCase()
          if (!/^[a-f0-9]{64}$/.test(expected) || expected !== actualSha) {
            throw new Error('更新包 SHA-256 校验不匹配，已中止安装')
          }
        }

        state.progress = 97
        if (process.platform === 'win32') {
          mkdirSync(extractDir, { recursive: true })
          await runPowerShell(['-Command', `Expand-Archive -Path '${psq(zipFile)}' -DestinationPath '${psq(extractDir)}' -Force`])
          let innerRoot = extractDir
          if (!existsSync(join(innerRoot, 'app', 'server.mjs'))) {
            const sub = readdirSync(extractDir, { withFileTypes: true }).find(d => d.isDirectory())
            if (sub && existsSync(join(extractDir, sub.name, 'app', 'server.mjs'))) {
              innerRoot = join(extractDir, sub.name)
            } else {
              throw new Error('更新包结构无效（缺少 app/server.mjs）')
            }
          }
          state.stagedDir = innerRoot
        } else {
          state.stagedDir = workDir
        }

        state.progress = 100
        state.state = 'ready'
      } catch (err) {
        if (workDir) {
          try { rmSync(workDir, { recursive: true, force: true }) } catch {}
        }
        state.state = 'error'
        state.error = formatFetchError(err)
      } finally {
        downloadingPromise = null
      }
      return snapshot()
    })()
    return downloadingPromise
  }

  function applyAndRestart() {
    if (state.state !== 'ready' || !state.stagedDir || !existsSync(state.stagedDir)) {
      throw new Error('没有已就绪的更新包')
    }
    if (!canApply) {
      throw new Error('当前为源码开发目录，请前往发布页手动获取或使用 git pull 更新')
    }
    state.state = 'applying'
    const port = getPort()
    const runtimeDir = join(dataDir, 'runtime')
    mkdirSync(runtimeDir, { recursive: true })
    const scriptPath = join(runtimeDir, 'apply-update.ps1')
    const nodeExe = existsSync(join(installRoot, 'runtime', 'node.exe'))
      ? join(installRoot, 'runtime', 'node.exe')
      : process.execPath
    const stagingWorkDir = join(stagingRoot, 'v' + state.latestVersion)

    const ps = buildApplyScript({
      layout,
      stagedDir: state.stagedDir,
      installRoot,
      desktopRoot: layout.desktopRoot,
      nodeExe,
      port,
      pid: process.pid,
      stagingWorkDir,
      logPath: join(runtimeDir, 'apply-update.log')
    })
    writeFileSync(scriptPath, ps, 'utf8')

    const helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    })
    helper.unref()
    setTimeout(() => {
      try { onBeforeRestart?.() } catch {}
      process.exit(0)
    }, 280)
    return { ok: true, restarting: true, targetVersion: state.latestVersion }
  }

  return { snapshot, check, download, applyAndRestart }
}
