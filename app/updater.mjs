// Local live-update service for CogBoard (AI白板).
// Strictly allowlists GitHub Releases (or explicit local test feed), verifies SHA-256,
// stages extraction, and restarts portable Windows installations cleanly while preserving user data/.
import { createHash } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ALLOWED_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com',
  'uploads.github.com'
])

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

function isAllowedUrl(rawUrl, allowLocal) {
  let u
  try { u = new URL(rawUrl) } catch { return false }
  if (allowLocal && u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) return true
  if (u.protocol !== 'https:') return false
  return ALLOWED_HOSTS.has(u.hostname.toLowerCase())
}

async function safeFetch(url, opts, allowLocal, maxRedirects = 5) {
  let cur = url
  for (let i = 0; i <= maxRedirects; i++) {
    if (!isAllowedUrl(cur, allowLocal)) throw new Error('拒绝不受信任的更新下载地址')
    const r = await fetch(cur, { ...opts, redirect: 'manual' })
    if ([301, 302, 303, 307, 308].includes(r.status)) {
      const loc = r.headers.get('location')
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

export function createUpdater({ appDir, getPort }) {
  const installRoot = resolve(appDir, '..')
  let meta = { version: '1.6.0', repo: 'HellsegaMIMIC/CogBoard' }
  try {
    meta = { ...meta, ...JSON.parse(readFileSync(join(appDir, 'release-version.json'), 'utf8')) }
  } catch {}

  const allowLocal = process.env.MB_UPDATE_ALLOW_LOCAL_FEED === '1'
  const feedUrl = process.env.MB_UPDATE_FEED_URL || `https://api.github.com/repos/${meta.repo}/releases/latest`
  const autoCheck = process.env.MB_AUTO_UPDATE === '1'
  const isGitRepo = existsSync(join(installRoot, '.git'))
  const isPortableLayout = existsSync(join(installRoot, 'launcher', 'portable-launch.mjs'))
  const canApply = process.platform === 'win32' && isPortableLayout && !isGitRepo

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
    canApply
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
      canApply: state.canApply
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

        if (latest && compareSemver(latest, state.currentVersion) > 0) {
          state.state = 'available'
        } else {
          state.state = 'up-to-date'
        }
      } catch (err) {
        state.state = 'error'
        state.error = err?.message || '无法连接更新服务器'
      } finally {
        checkingPromise = null
      }
      return snapshot()
    })()
    return checkingPromise
  }

  async function download() {
    if (downloadingPromise) return downloadingPromise
    if (state.state === 'ready') return snapshot()
    if (!state.assetUrl) {
      await check()
    }
    if (state.state !== 'available' || !state.assetUrl) {
      throw new Error(state.error || '当前没有可下载的便携更新包')
    }
    downloadingPromise = (async () => {
      state.state = 'downloading'
      state.progress = 0
      state.downloadedBytes = 0
      state.totalBytes = 0
      state.error = null
      const workDir = join(stagingRoot, 'v' + state.latestVersion)
      const zipFile = join(workDir, 'package.zip')
      const extractDir = join(workDir, 'extracted')
      try {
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
          await runPowerShell(['-Command', `Expand-Archive -Path '${zipFile.replace(/'/g, "''")}' -DestinationPath '${extractDir.replace(/'/g, "''")}' -Force`])
          // Locate inner package root containing app/server.mjs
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
        try { rmSync(workDir, { recursive: true, force: true }) } catch {}
        state.state = 'error'
        state.error = err?.message || '下载更新失败'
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
    const launcherPath = join(installRoot, 'launcher', 'portable-launch.mjs')

    const ps = [
      `$ErrorActionPreference = 'SilentlyContinue'`,
      `$targetPid = ${process.pid}`,
      `$deadline = (Get-Date).AddSeconds(12)`,
      `while ((Get-Date) -lt $deadline) { if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }; Start-Sleep -Milliseconds 200 }`,
      `$src = '${state.stagedDir.replace(/'/g, "''")}'`,
      `$dst = '${installRoot.replace(/'/g, "''")}'`,
      `foreach ($dir in @('app','circuits','examples','launcher','paper')) {`,
      `  $s = Join-Path $src $dir; $d = Join-Path $dst $dir`,
      `  if (Test-Path $s) { robocopy $s $d /MIR /NFL /NDL /NJH /NJS /NP | Out-Null }`,
      `}`,
      `Get-ChildItem -Path $src -File | ForEach-Object { Copy-Item $_.FullName (Join-Path $dst $_.Name) -Force }`,
      `Start-Process -FilePath '${nodeExe.replace(/'/g, "''")}' -ArgumentList @('${launcherPath.replace(/'/g, "''")}','--no-browser','--port=${port}') -WorkingDirectory $dst -WindowStyle Hidden`,
      `Start-Sleep -Seconds 2`,
      `Remove-Item -Recurse -Force '${join(stagingRoot, 'v' + state.latestVersion).replace(/'/g, "''")}' -ErrorAction SilentlyContinue`
    ].join('\r\n')
    writeFileSync(scriptPath, ps, 'utf8')

    const helper = spawn('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', scriptPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: true
    })
    helper.unref()
    setTimeout(() => process.exit(0), 280)
    return { ok: true, restarting: true, targetVersion: state.latestVersion }
  }

  return { snapshot, check, download, applyAndRestart }
}
