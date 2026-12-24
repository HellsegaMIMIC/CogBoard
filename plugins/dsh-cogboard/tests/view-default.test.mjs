import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { runInNewContext } from 'node:vm'

const code = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const prefix = 'dsh.conversation.'
const marker = 'cogboardDsh.viewDefault.v1'

function harness(initial = {}) {
  const storage = new Map(Object.entries(initial))
  const localStorage = {
    get length() { return storage.size },
    key(index) { return [...storage.keys()][index] ?? null },
    getItem(key) { return storage.has(key) ? storage.get(key) : null },
    setItem(key, value) { storage.set(String(key), String(value)) },
  }
  const timers = []
  let reloads = 0
  let subscriber = null
  let ids = []
  const cleanups = []
  const window = {
    __ModuleLoader__: { load(entry) { window.entry = entry } },
    setTimeout(callback) { timers.push(callback); return timers.length },
    location: { reload() { reloads += 1 } },
  }
  const ctx = {
    effect(setup) {
      const cleanup = setup()
      if (typeof cleanup === 'function') cleanups.push(cleanup)
      return cleanup
    },
    locale: { register() { return () => {} }, bind() { return (key) => key } },
    sessions: {
      list: {
        getSnapshot: () => ({ ids: [...ids], byId: {} }),
        subscribe(listener) { subscriber = listener; return () => { subscriber = null } },
      },
    },
    // The view component itself is covered by client-browser.mjs; this test
    // only exercises the preference migration and Session-list subscriber.
    slots: { inject() {} },
  }
  runInNewContext(code, { window, localStorage, setTimeout, console })
  const fakeReact = {
    createElement() {}, useEffect() {}, useRef() {}, useState() {},
    Fragment: {},
  }
  const plugin = window.entry.factory(() => fakeReact)
  const apply = (sessionIds) => {
    ids = sessionIds
    plugin.apply(ctx)
  }
  const read = (id) => JSON.parse(storage.get(prefix + id))
  const write = (id, value) => storage.set(prefix + id, JSON.stringify(value))
  const fireTimers = () => {
    while (timers.length) timers.shift()()
  }
  const notify = (sessionIds) => {
    ids = sessionIds
    subscriber?.()
  }
  return { apply, read, write, fireTimers, notify, storage, get reloads() { return reloads }, markerExists: () => storage.has(marker) }
}

test('first load makes board the default view once without forcing a page reload', () => {
  const h = harness({
    [prefix + 'session-keep']: JSON.stringify({ draft: 'keep me', view: null, viewRequest: null }),
    [prefix + 'session-chat']: JSON.stringify({ view: 'chat', viewRequest: null }),
  })
  h.apply(['session-keep', 'session-chat', 'session-new'])
  assert.deepEqual(h.read('session-keep'), { draft: 'keep me', view: 'cogboard', viewRequest: null })
  assert.equal(h.read('session-chat').view, 'cogboard')
  assert.equal(h.read('session-new').view, 'cogboard')
  assert.equal(h.markerExists(), true)
  h.fireTimers()
  assert.equal(h.reloads, 0, 'no page reload is forced during a live client update')

  // After the one-time migration, a user's explicit Chat choice is respected.
  h.write('session-chat', { view: 'chat', viewRequest: null })
  h.write('session-keep', { draft: 'keep me', view: 'cogboard', viewRequest: null })
  h.apply(['session-keep', 'session-chat', 'session-new'])
  assert.equal(h.read('session-chat').view, 'chat')
  assert.equal(h.read('session-keep').view, 'cogboard')
  h.fireTimers()
  assert.equal(h.reloads, 0)

  // A Session discovered later has no preference: seed it without overriding
  // one that already carries an explicit choice.
  h.write('session-explicit', { view: 'chat', viewRequest: null })
  h.notify(['session-keep', 'session-chat', 'session-new', 'session-later', 'session-explicit'])
  assert.equal(h.read('session-later').view, 'cogboard')
  assert.equal(h.read('session-explicit').view, 'chat')
})
