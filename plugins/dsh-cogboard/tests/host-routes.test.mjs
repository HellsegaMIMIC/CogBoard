import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { registerRoutes, STATUS_PATH, RESTART_PATH } from '../index.js'

function owner(peer = { principal: { kind: 'owner' } }) {
  return peer
}

function call(route, { method = 'GET', headers = {}, body = '', peer = owner() } = {}) {
  return new Promise((resolve, reject) => {
    const req = Readable.from(body === '' ? [] : [Buffer.from(body)])
    req.method = method
    req.headers = headers
    const result = { status: 0, headers: {}, body: '' }
    const res = {
      writeHead(status, values = {}) {
        result.status = status
        for (const [key, value] of Object.entries(values)) result.headers[key.toLowerCase()] = value
      },
      setHeader(key, value) { result.headers[key.toLowerCase()] = value },
      end(bytes) {
        result.body = Buffer.isBuffer(bytes) ? bytes.toString('utf8') : String(bytes ?? '')
        resolve(result)
      },
    }
    Promise.resolve(route.handler(req, res, peer)).catch(reject)
  })
}

test('DSH CogBoard control routes expose real status/restart with owner and same-origin checks', async () => {
  const routes = new Map()
  const cleanups = []
  const snapshot = { status: 'ready', failure: null, error: null, port: 4391, pid: 1234 }
  let restarts = 0
  const server = {
    snapshot: () => ({ ...snapshot }),
    restart: async () => {
      restarts += 1
      snapshot.status = 'ready'
      return { ...snapshot }
    },
  }
  const scope = {
    webServer: {
      register(route) {
        assert.equal(routes.has(route.path), false)
        routes.set(route.path, route)
        return () => routes.delete(route.path)
      },
    },
    effect(setup) {
      const cleanup = setup()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
    },
    logger: {},
  }
  registerRoutes(scope, server)
  try {
    assert.deepEqual([...routes.keys()].sort(), [RESTART_PATH, STATUS_PATH].sort())
    const status = await call(routes.get(STATUS_PATH))
    assert.equal(status.status, 200)
    assert.deepEqual(JSON.parse(status.body), snapshot)
    assert.equal((await call(routes.get(STATUS_PATH), { method: 'POST' })).status, 405)
    assert.equal((await call(routes.get(STATUS_PATH), { peer: { principal: { kind: 'guest' } } })).status, 403)
    assert.equal((await call(routes.get(STATUS_PATH), { headers: { 'sec-fetch-site': 'cross-site' } })).status, 403)

    assert.equal((await call(routes.get(RESTART_PATH), { method: 'GET' })).status, 405)
    assert.equal((await call(routes.get(RESTART_PATH), { method: 'POST', headers: { 'content-type': 'text/plain' } })).status, 415)
    assert.equal((await call(routes.get(RESTART_PATH), { method: 'POST', headers: { 'content-type': 'text/plain' }, peer: { principal: { kind: 'guest' } } })).status, 403)
    const restarted = await call(routes.get(RESTART_PATH), {
      method: 'POST',
      headers: { 'content-type': 'application/json; charset=utf-8', 'sec-fetch-site': 'same-origin' },
      body: '{}',
    })
    assert.equal(restarted.status, 200)
    assert.equal(restarts, 1)
    assert.equal(JSON.parse(restarted.body).status, 'ready')
  } finally {
    for (const cleanup of cleanups.reverse()) cleanup()
  }
  assert.equal(routes.size, 0)
})
