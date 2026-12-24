/**
 * Host-side lifecycle for the isolated CogBoard service used by the DSH panel.
 * The service is always a child of the DSH host, bound to loopback only, and
 * uses its own data directory. It never talks to the desktop CogBoard process
 * and it never claims a server it did not start itself.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, realpathSync } from 'node:fs'
import { connect } from 'node:net'
import { homedir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

export const DEFAULT_PORT = 4391

// These ports belong to the desktop daily app, its reserved providers, and the
// CogBoard development launcher. The DSH-owned service must not take them.
const BLOCKED_PORTS = new Set([4317, 4318, 4319, 4320, 4386, 4387])
const PLUGIN_DIR = dirname(fileURLToPath(import.meta.url))
const DEFAULT_REPO_ROOT = resolve(PLUGIN_DIR, '..', '..')
const PARENT_ORIGIN = /^http:\/\/(?:127\.0\.0\.1|localhost):\d{1,5}$/

function canonicalPath(path) {
  const absolute = resolve(path)
  try {
    return realpathSync.native(absolute)
  } catch {
    const parent = dirname(absolute)
    if (parent === absolute) return absolute
    try {
      return join(realpathSync.native(parent), relative(parent, absolute))
    } catch {
      return absolute
    }
  }
}

function within(child, parent) {
  const rel = relative(parent, child)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function normalizeParentOrigin(value) {
  if (value === undefined || value === null || value === '') return null
  let url
  try {
    url = new URL(value)
  } catch {
    throw new Error('CogBoard DSH: parentOrigin must be a localhost HTTP origin')
  }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)
      || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
    throw new Error('CogBoard DSH: parentOrigin must be a localhost HTTP origin')
  }
  return url.origin
}

/**
 * Resolve and validate the runtime owned by this bundle. `options` is for the
 * module's tests; production uses the defaults and the DSH host environment.
 */
export function resolveRuntime(options = {}) {
  const env = options.env ?? process.env
  const repoRoot = canonicalPath(options.repoRoot ?? DEFAULT_REPO_ROOT)
  const port = options.port ?? DEFAULT_PORT
  if (!Number.isInteger(port) || port < 1024 || port > 65535) {
    throw new Error('CogBoard DSH: port must be an integer from 1024 to 65535')
  }
  if (BLOCKED_PORTS.has(port)) {
    throw new Error(`CogBoard DSH: port ${port} is reserved for the desktop or development CogBoard`)
  }
  const localData = env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
  const dataRoot = canonicalPath(options.dataRoot ?? env.CogBoard_DSH_DATA_DIR ?? join(localData, 'CogBoardDSH'))
  // The desktop daily app and the promoted desktop copy own these locations.
  // Keep this integration unable to read or write either board library.
  for (const daily of [join(localData, 'MathBoard'), join(localData, 'CogBoard')]) {
    if (within(dataRoot, canonicalPath(daily))) {
      throw new Error(`CogBoard DSH: data directory overlaps the desktop CogBoard area: ${dataRoot}`)
    }
  }
  const appDir = join(repoRoot, 'app')
  const serverScript = join(appDir, 'server.mjs')
  const embedScript = join(appDir, 'public', 'dsh-embed.js')
  if (!existsSync(serverScript) || !existsSync(embedScript)) {
    throw new Error('CogBoard DSH: the workspace CogBoard server or embedding handshake is missing')
  }
  return Object.freeze({
    repoRoot,
    appDir,
    serverScript,
    embedScript,
    port,
    dataRoot,
    backupsDir: join(dataRoot, 'Backups'),
    circuitsDir: join(dataRoot, 'Circuits'),
    parentOrigin: normalizeParentOrigin(options.parentOrigin ?? env.CogBoard_DSH_PARENT_ORIGIN),
  })
}

/** True only for an embed-enabled CogBoard HTML response on the given loopback port. */
export async function probeCogBoardDshServer(port, timeoutMs = 1200) {
  try {
    const response = await fetch(`http://127.0.0.1:${port}/`, {
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    })
    if (!response.ok || !String(response.headers.get('content-type')).includes('text/html')) return false
    const html = await response.text()
    return html.includes('name="mathboard-build"') && html.includes('/dsh-embed.js')
  } catch {
    return false
  }
}

function portIsOpen(port, timeoutMs = 700) {
  return new Promise((resolvePort) => {
    let settled = false
    const socket = connect({ host: '127.0.0.1', port })
    const finish = (open) => {
      if (settled) return
      settled = true
      socket.destroy()
      resolvePort(open)
    }
    socket.setTimeout(timeoutMs, () => finish(false))
    socket.once('connect', () => finish(true))
    socket.once('error', () => finish(false))
  })
}

function childEnvironment(runtime) {
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    PORT: String(runtime.port),
    MB_MANAGED: '0',
    MB_AUTO_UPDATE: '0',
    MB_DSH_EMBED: '1',
    MB_BACKUP_DIR: runtime.backupsDir,
    MB_CIRCUITS_DIR: runtime.circuitsDir,
    MB_DSH_PARENT_PID: String(process.pid),
  }
  if (runtime.parentOrigin) env.MB_DSH_PARENT_ORIGIN = runtime.parentOrigin
  else delete env.MB_DSH_PARENT_ORIGIN
  delete env.MB_DESKTOP_PROMOTED
  delete env.MB_TRIAL_PORT
  return env
}

function codedError(code, message) {
  const error = new Error(message)
  error.failureCode = code
  return error
}

export class CogBoardDshServer {
  constructor(runtime, { logger } = {}) {
    this.runtime = runtime
    this.logger = logger
    this.status = 'idle'
    this.source = null
    this.failure = null
    this.error = null
    this.child = null
    this.disposed = false
    this.startPromise = null
    this.restartPromise = null
  }

  snapshot() {
    return {
      status: this.status,
      source: this.source,
      failure: this.failure,
      error: this.error,
      port: this.runtime.port,
      pid: this.child?.pid ?? null,
      dataRoot: this.runtime.dataRoot,
      parentOrigin: this.runtime.parentOrigin,
    }
  }

  start() {
    if (this.disposed) return Promise.resolve(this.snapshot())
    if (this.startPromise !== null) return this.startPromise
    if (this.status === 'ready' && this.child !== null) return Promise.resolve(this.snapshot())
    this.startPromise = this.#start().finally(() => { this.startPromise = null })
    return this.startPromise
  }

  async #start() {
    if (this.disposed) return this.snapshot()
    this.status = 'starting'
    this.failure = null
    this.error = null
    try {
      if (await portIsOpen(this.runtime.port)) {
        throw codedError('PORT_CONFLICT', `Port ${this.runtime.port} is already in use. Stop the other local service and retry.`)
      }
      mkdirSync(this.runtime.backupsDir, { recursive: true })
      mkdirSync(this.runtime.circuitsDir, { recursive: true })
      if (this.disposed) return this.snapshot()

      let output = ''
      let spawnError = null
      const child = spawn(process.execPath, [this.runtime.serverScript], {
        cwd: this.runtime.appDir,
        env: childEnvironment(this.runtime),
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      this.child = child
      this.source = 'spawned'
      const capture = (chunk) => {
        output = (output + chunk.toString()).slice(-8000)
      }
      child.stdout.on('data', capture)
      child.stderr.on('data', capture)
      child.once('error', (error) => { spawnError = error })
      child.once('exit', (code, signal) => {
        if (this.child === child) this.child = null
        if (this.status === 'ready' && !this.disposed) {
          this.status = 'failed'
          this.failure = 'EXITED'
          this.error = `CogBoard service exited (${code ?? signal ?? 'unknown'})`
          this.logger?.warn?.(this.error)
        }
      })

      const deadline = Date.now() + 12000
      while (Date.now() < deadline) {
        if (this.disposed) return this.snapshot()
        if (spawnError !== null) throw codedError('START_FAILED', spawnError.message)
        if (child.exitCode !== null || child.signalCode !== null) {
          const tail = output.trim().slice(-1000)
          if (/EADDRINUSE|端口已占用/.test(tail)) {
            throw codedError('PORT_CONFLICT', `Port ${this.runtime.port} is already in use. Stop the other local service and retry.`)
          }
          throw codedError('START_FAILED', `CogBoard service exited (${child.exitCode ?? child.signalCode}): ${tail}`)
        }
        if (await probeCogBoardDshServer(this.runtime.port, 700)) {
          if (this.disposed) return this.snapshot()
          this.status = 'ready'
          this.failure = null
          this.error = null
          this.logger?.info?.(`CogBoard DSH: isolated service ready at http://127.0.0.1:${this.runtime.port}/`)
          return this.snapshot()
        }
        await wait(150)
      }
      throw codedError('START_TIMEOUT', `CogBoard service did not become ready on 127.0.0.1:${this.runtime.port}: ${output.trim().slice(-1000)}`)
    } catch (error) {
      if (this.disposed) return this.snapshot()
      this.status = 'failed'
      this.failure = error.failureCode || 'START_FAILED'
      this.error = error instanceof Error ? error.message : String(error)
      await this.#stopChild()
      return this.snapshot()
    }
  }

  /** Retry the actual Host service, not just the browser frame. */
  restart() {
    if (this.disposed) return Promise.resolve(this.snapshot())
    if (this.restartPromise !== null) return this.restartPromise
    this.restartPromise = this.#restart().finally(() => { this.restartPromise = null })
    return this.restartPromise
  }

  async #restart() {
    if (this.disposed) return this.snapshot()
    if (this.startPromise !== null) await this.startPromise.catch(() => {})
    if (this.disposed) return this.snapshot()
    await this.#stopChild()
    this.status = 'idle'
    this.failure = null
    this.error = null
    this.source = null
    return this.start()
  }

  async #stopChild() {
    const child = this.child
    this.child = null
    if (child === null || child.exitCode !== null || child.signalCode !== null) return
    const exited = new Promise((resolveExit) => child.once('exit', resolveExit))
    const stoppedWithin = (milliseconds) => new Promise((resolveStopped) => {
      const timer = setTimeout(() => resolveStopped(false), milliseconds)
      void exited.then(() => {
        clearTimeout(timer)
        resolveStopped(true)
      })
    })
    try { child.kill() } catch {}
    if (!await stoppedWithin(3500)) {
      try { child.kill('SIGKILL') } catch {}
      await stoppedWithin(1500)
    }
  }

  async stop() {
    this.disposed = true
    if (this.startPromise !== null) await this.startPromise.catch(() => {})
    await this.#stopChild()
    this.status = 'stopped'
    this.failure = null
    this.error = null
    this.source = null
  }
}
