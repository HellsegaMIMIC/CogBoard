import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CogBoardDshServer, resolveRuntime } from '../server-manager.js'

async function waitUntil(check, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await check()) return
    if (Date.now() >= deadline) throw new Error('condition timed out')
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
}

test('desktop handshake targets the actual DSH window and rejects lookalikes', async () => {
  const script = await readFile(new URL('../../../app/public/dsh-embed.js', import.meta.url), 'utf8')
  for (const ancestor of ['dsh-app://app', 'dsh-app://app.invalid', 'http://127.0.0.1:4493']) {
    const messages = []
    const parent = { postMessage: (data, target) => messages.push([data.type, target]) }
    runInNewContext(script, {
      document: {
        documentElement: { dataset: {} }, readyState: 'complete',
        querySelector: (sel) => sel === '#tools'
          ? { getBoundingClientRect: () => ({ height: 64 }) }
          : { getAttribute: () => 'http://127.0.0.1:4492' },
      },
      location: { ancestorOrigins: [ancestor] }, window: { parent }, addEventListener() {},
    })
    assert.deepEqual(messages, ancestor === 'dsh-app://app' ? [['cogboard-dsh:ready', ancestor], ['cogboard-dsh:toolbar-height', ancestor]] : [])
  }
})

test('runtime validation keeps the desktop daily app out of reach', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'cogboard-dsh-validation-'))
  try {
    const local = join(temp, 'LocalAppData')
    const env = { ...process.env, LOCALAPPDATA: local }
    await mkdir(join(local, 'MathBoard', 'MathBoard-1.5.0-rc.2'), { recursive: true })
    await mkdir(join(local, 'CogBoard'), { recursive: true })
    assert.throws(() => resolveRuntime({ env, port: 4320 }), /reserved/)
    assert.throws(() => resolveRuntime({ env, port: 4387 }), /reserved/)
    assert.throws(() => resolveRuntime({ env, dataRoot: join(local, 'MathBoard', 'Boards') }), /overlaps/)
    assert.throws(() => resolveRuntime({ env, dataRoot: join(local, 'CogBoard', 'Backups') }), /overlaps/)
    assert.throws(() => resolveRuntime({ env, parentOrigin: 'https://example.com' }), /parentOrigin/)
    const normal = resolveRuntime({ env, parentOrigin: 'http://127.0.0.1:56886' })
    assert.equal(normal.port, 4391)
    assert.equal(normal.dataRoot, join(local, 'CogBoardDSH'))
    assert.equal(normal.parentOrigin, 'http://127.0.0.1:56886')
  } finally {
    await rm(temp, { recursive: true, force: true })
  }
})

test('embed runtime starts on isolation port and keeps normal servers locked down', async () => {
  const temp = await mkdtemp(join(tmpdir(), 'cogboard-dsh-runtime-'))
  const dataRoot = join(temp, 'CogBoardDSH')
  const parentOrigin = 'http://127.0.0.1:4492'
  const runtime = resolveRuntime({ port: 4491, dataRoot, parentOrigin })
  const service = new CogBoardDshServer(runtime)
  let normal
  try {
    const initial = await service.start()
    assert.equal(initial.status, 'ready')
    assert.equal(initial.source, 'spawned')
    assert.ok(initial.pid > 0)

    const embedded = await fetch('http://127.0.0.1:4491/')
    assert.equal(embedded.status, 200)
    assert.equal(embedded.headers.get('x-frame-options'), null)
    const csp = embedded.headers.get('content-security-policy')
    assert.match(csp, /frame-ancestors http:\/\/127\.0\.0\.1:4492 dsh-app:\/\/app;/)
    assert.match(embedded.headers.get('set-cookie'), /HttpOnly; SameSite=None; Secure; Partitioned/)
    assert.doesNotMatch(csp, /frame-ancestors .*\*/)
    const html = await embedded.text()
    assert.match(html, /<meta name="mathboard-build" content="[^"]+">/)
    assert.match(html, /<meta name="cogboard-dsh-parent" content="http:\/\/127\.0\.0\.1:4492">/)
    assert.match(html, /<script src="\/dsh-embed\.js" defer><\/script>/)
    const handshake = await fetch('http://127.0.0.1:4491/dsh-embed.js')
    assert.equal(handshake.status, 200)
    assert.match(await handshake.text(), /cogboard-dsh:ready/)
    assert.equal(runtime.backupsDir, join(dataRoot, 'Backups'))
    assert.equal(runtime.circuitsDir, join(dataRoot, 'Circuits'))

    // The same server without MB_DSH_EMBED retains the normal framing guards.
    normal = spawn(process.execPath, [runtime.serverScript], {
      cwd: runtime.appDir,
      env: {
        ...process.env,
        PORT: '4494',
        MB_MANAGED: '0',
        MB_AUTO_UPDATE: '0',
        MB_DISABLE_AI: '1',
        MB_DISABLE_PYTHON: '1',
        MB_BACKUP_DIR: join(temp, 'normal-backups'),
        MB_CIRCUITS_DIR: join(temp, 'normal-circuits'),
        MB_EXTERNAL_LTSPICE_ENABLE: '0',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    })
    const normalUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('normal CogBoard server did not start')), 15000)
      let buffer = ''
      normal.stdout.setEncoding('utf8').on('data', (chunk) => {
        buffer += chunk
        const matched = buffer.match(/http:\/\/127\.0\.0\.1:4494\//)
        if (matched) {
          clearTimeout(timer)
          resolve(matched[0])
        }
      })
      normal.once('exit', (code) => {
        clearTimeout(timer)
        reject(new Error(`normal CogBoard server exited ${code}`))
      })
    })
    const locked = await fetch(normalUrl)
    assert.equal(locked.headers.get('x-frame-options'), 'DENY')
    assert.match(locked.headers.get('content-security-policy'), /frame-ancestors 'none'/)
    assert.doesNotMatch(await locked.text(), /cogboard-dsh-parent|dsh-embed\.js/)

    await service.stop()
    assert.equal(service.status, 'stopped')
    await assert.rejects(fetch('http://127.0.0.1:4491/'), /fetch failed|ECONNREFUSED/)

    // A child that dies after becoming ready is reported as EXITED; Retry (restart) recovers it.
    const exitedService = new CogBoardDshServer(runtime)
    const running = await exitedService.start()
    assert.equal(running.status, 'ready')
    process.kill(running.pid)
    await waitUntil(() => exitedService.status === 'failed')
    assert.equal(exitedService.failure, 'EXITED')
    const recovered = await exitedService.restart()
    assert.equal(recovered.status, 'ready')
    await exitedService.stop()

    // A foreign listener is never adopted as CogBoard. Once it releases the port, Retry recovers.
    const foreign = http.createServer((request, response) => response.end('not CogBoard'))
    await new Promise((resolve) => foreign.listen(4491, '127.0.0.1', resolve))
    const blocked = new CogBoardDshServer(runtime)
    const conflict = await blocked.start()
    assert.equal(conflict.status, 'failed')
    assert.equal(conflict.failure, 'PORT_CONFLICT')
    assert.equal(conflict.source, null)
    assert.equal(conflict.pid, null)
    await new Promise((resolve) => foreign.close(resolve))
    const afterConflict = await blocked.restart()
    assert.equal(afterConflict.status, 'ready')
    assert.equal(afterConflict.failure, null)
    await blocked.stop()
  } finally {
    await service.stop()
    if (normal && normal.exitCode === null) {
      normal.kill()
      await new Promise((resolve) => normal.once('exit', resolve))
    }
    await rm(temp, { recursive: true, force: true })
  }
})
