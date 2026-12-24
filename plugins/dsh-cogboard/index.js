/** Host half of the CogBoard DSH bundle: owns the isolated local service. */
import { CogBoardDshServer, resolveRuntime } from './server-manager.js'

export const name = 'cogboard-dsh'
export const STATUS_PATH = '/api/cogboard-dsh/status'
export const RESTART_PATH = '/api/cogboard-dsh/restart'

function sendJson(res, status, body) {
  const bytes = Buffer.from(JSON.stringify(body))
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': bytes.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(bytes)
}

function isOwner(peer) {
  return peer?.principal?.kind === 'owner'
}

async function drainSmallBody(req, limit = 2048) {
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('request body too large')
  }
}

export function registerRoutes(scope, server) {
  scope.effect(() => scope.webServer.register({
    kind: 'exact',
    path: STATUS_PATH,
    auth: 'required',
    handler: (req, res, peer) => {
      if (!isOwner(peer)) return sendJson(res, 403, { error: 'owner access required' })
      if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') {
        return sendJson(res, 403, { error: 'same-origin access required' })
      }
      if (req.method !== 'GET') {
        res.setHeader('allow', 'GET')
        return sendJson(res, 405, { error: 'method not allowed' })
      }
      sendJson(res, 200, server.snapshot())
    },
  }), `cogboard-dsh: GET ${STATUS_PATH}`)

  scope.effect(() => scope.webServer.register({
    kind: 'exact',
    path: RESTART_PATH,
    auth: 'required',
    handler: async (req, res, peer) => {
      if (!isOwner(peer)) return sendJson(res, 403, { error: 'owner access required' })
      if (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin') {
        return sendJson(res, 403, { error: 'same-origin access required' })
      }
      if (req.method !== 'POST') {
        res.setHeader('allow', 'POST')
        return sendJson(res, 405, { error: 'method not allowed' })
      }
      if (!String(req.headers['content-type']).toLowerCase().startsWith('application/json')) {
        return sendJson(res, 415, { error: 'application/json required' })
      }
      try {
        await drainSmallBody(req)
      } catch {
        return sendJson(res, 413, { error: 'request body too large' })
      }
      try {
        sendJson(res, 200, await server.restart())
      } catch (error) {
        scope.logger?.error?.(`CogBoard DSH restart failed: ${error instanceof Error ? error.message : String(error)}`)
        sendJson(res, 500, { ...server.snapshot(), error: error instanceof Error ? error.message : String(error) })
      }
    },
  }), `cogboard-dsh: POST ${RESTART_PATH}`)
}

export function apply(ctx) {
  // A headless profile has no web surface and therefore no CogBoard panel.
  ctx.inject(['webServer'], (scope) => {
    let runtime
    try {
      runtime = resolveRuntime({ parentOrigin: scope.webServer.getOrigin() })
    } catch (error) {
      scope.logger?.error?.(`CogBoard DSH: ${error instanceof Error ? error.message : String(error)}`)
      return
    }
    const server = new CogBoardDshServer(runtime, { logger: scope.logger })
    scope.effect(() => {
      let active = true
      void server.start().then((snapshot) => {
        if (active && snapshot.status === 'failed') {
          scope.logger?.warn?.(`CogBoard DSH is unavailable: ${snapshot.error}`)
        }
      })
      return async () => {
        active = false
        await server.stop()
      }
    }, 'cogboard-dsh: isolated local service')
    registerRoutes(scope, server)
  })
}
