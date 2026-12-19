import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'
import { createCleaner } from '../cleaner.js'
import { apply, inject } from '../index.js'
import { conversationStats } from '../stats.js'

const config = { enabled: true, graceHours: 24, intervalMinutes: 10 }
const day = 86_400_000

function fixture(t) {
  const prefix = join(tmpdir(), 'dac-test-')
  const dir = mkdtempSync(prefix)
  t.after(() => {
    assert.equal(dirname(resolve(dir)), resolve(tmpdir()))
    assert.ok(dir.startsWith(prefix))
    rmSync(dir, { recursive: true, force: true })
  })
  let now = Date.now()
  t.mock.method(Date, 'now', () => now)
  const root = join(dir, 'sessions')
  const path = id => join(root, '--project--', id, 'session.v4.jsonl.zstd')
  const cached = new Set(['a', 'b'])
  const workspace = {
    sessionIds: ['a', 'b'],
    async detachSession(id) { this.sessionIds = this.sessionIds.filter(x => x !== id) },
  }
  for (const id of workspace.sessionIds) {
    mkdirSync(dirname(path(id)), { recursive: true })
    writeFileSync(path(id), id)
    utimesSync(path(id), 10, 10)
  }
  const ctx = new EventEmitter()
  const registry = {
    archivedSessionIds: ['a'], list: () => [workspace],
    async unarchiveSession(sessionId) {
      ctx.emit('workspace/session-unarchiving', { sessionId })
      this.archivedSessionIds = this.archivedSessionIds.filter(x => x !== sessionId)
      ctx.emit('domain/changed', { domain: 'workspace', table: '', operation: 'put', value: this })
    },
    archive(sessionId) {
      this.archivedSessionIds.push(sessionId)
      ctx.emit('workspace/session-archived', { sessionId })
    },
  }
  const store = {
    root, locate: ({ id }) => ({ kind: 'jsonl', path: path(id) }),
    async stat(id) {
      if (existsSync(path(id))) return { header: { id }, location: this.locate({ id }), revision: '1' }
    },
    async acquireLease() { return { release() {} } },
  }
  Object.assign(ctx, {
    profileContext: { dir }, workspaceRegistry: registry, sessionPersistence: store,
    waterfall: (_, args, fallback) => fallback(),
    sessions: new Map(), logger: { info() {}, warn() {} },
    get: name => name === 'sessionProjectionCache' ? { table: cached } : undefined,
  })
  return { ctx, registry, store, workspace, cached, path, advance(ms) { now += ms } }
}

test('only deletes expired archives, survives restart and clears references', async t => {
  const f = fixture(t)
  const cleaner = createCleaner(f.ctx, config)
  f.advance(day - 1)
  await cleaner.check()
  assert.ok(existsSync(f.path('a')))
  cleaner.stop()
  f.ctx.removeAllListeners()
  f.advance(1)
  await createCleaner(f.ctx, config).check()
  assert.ok(!existsSync(dirname(f.path('a'))))
  assert.ok(existsSync(f.path('b')))
  assert.deepEqual(f.registry.archivedSessionIds, [])
  assert.deepEqual(f.workspace.sessionIds, ['b'])
  assert.deepEqual([...f.cached], ['b'])
})

test('restore and rearchive between polls resets the full timer', async t => {
  const f = fixture(t)
  const cleaner = createCleaner(f.ctx, config)
  f.advance(day)
  await f.registry.unarchiveSession('a')
  f.registry.archive('a')
  await cleaner.check()
  assert.ok(existsSync(f.path('a')))
  f.advance(day)
  await cleaner.check()
  assert.ok(!existsSync(f.path('a')))
})

test('restore during the lease wait prevents deletion and releases the lock', async t => {
  const f = fixture(t)
  const cleaner = createCleaner(f.ctx, config)
  f.advance(day)
  let released = false
  f.store.acquireLease = async id => {
    await f.registry.unarchiveSession(id)
    return { release() { released = true } }
  }
  await cleaner.check()
  assert.ok(released && existsSync(f.path('a')))
  assert.ok(f.cached.has('a'))
})

test('protects live, recently written, mismatched, busy and unloaded sessions', async t => {
  const f = fixture(t)
  const cleaner = createCleaner(f.ctx, config)
  f.advance(day)
  f.ctx.sessions.set('a', {})
  await cleaner.check()
  f.ctx.sessions.clear()
  utimesSync(f.path('a'), 10, Date.now() / 1000)
  await cleaner.check()
  f.advance(600_000)
  const locate = f.store.locate
  f.store.locate = () => ({ kind: 'jsonl', path: join(f.store.root, 'outside.v4.jsonl') })
  await cleaner.check()
  f.store.locate = locate
  f.store.acquireLease = async () => { throw new Error('busy') }
  await cleaner.check()
  cleaner.stop()
  await cleaner.check()
  assert.ok(existsSync(f.path('a')))
  assert.deepEqual(f.registry.archivedSessionIds, ['a'])
})

test('activity and changed log revisions defer removal until the next safe check', async t => {
  const f = fixture(t)
  const cleaner = createCleaner(f.ctx, config)
  f.advance(day)
  f.ctx.waterfall = async () => [{ kind: 'task' }]
  await cleaner.check()
  assert.ok(existsSync(f.path('a')))
  f.ctx.waterfall = async () => []
  const stat = f.store.stat.bind(f.store)
  let revision = 0
  f.store.stat = async id => ({ ...await stat(id), revision: ++revision })
  await cleaner.check()
  assert.ok(existsSync(f.path('a')))
  f.store.stat = stat
  await cleaner.check()
  assert.ok(!existsSync(f.path('a')))
})

test('metadata cleanup retries without removing any other directory', async t => {
  const f = fixture(t)
  const cleaner = createCleaner(f.ctx, config)
  f.advance(day)
  const detach = f.workspace.detachSession
  f.workspace.detachSession = async () => { throw new Error('temporary failure') }
  await cleaner.check()
  assert.ok(!existsSync(f.path('a')))
  assert.deepEqual(f.registry.archivedSessionIds, ['a'])
  f.workspace.detachSession = detach
  await cleaner.check()
  assert.deepEqual(f.registry.archivedSessionIds, [])
  assert.deepEqual(f.workspace.sessionIds, ['b'])
  assert.ok(existsSync(f.path('b')))
})

test('disabling stops deletion and re-enabling starts a fresh clock', async t => {
  const f = fixture(t)
  createCleaner(f.ctx, config).stop()
  f.ctx.removeAllListeners()
  f.advance(day)
  await createCleaner(f.ctx, { ...config, enabled: false }).check()
  await createCleaner(f.ctx, config).check()
  assert.ok(existsSync(f.path('a')))
})

test('only exposes authenticated reads and strict settings writes', async t => {
  const { ctx } = fixture(t)
  const routes = new Map()
  let saved
  ctx.effect = effect => t.after(effect())
  ctx.webServer = { register(route) { routes.set(route.path, route); return () => {} } }
  ctx.fiber = { entry: {} }
  ctx.configEditor = { async edit(entry, change) { saved = change({}) } }
  apply(ctx, config)
  assert.deepEqual(inject, ['webServer', 'configEditor', 'profileContext', 'workspaceRegistry', 'sessionPersistence', 'sessions'])
  assert.ok([...routes.values()].every(route => route.auth === 'required'))
  async function request(body, endpoint = 'config') {
    const req = Readable.from([JSON.stringify(body) || ''])
    req.method = body ? 'POST' : 'GET'
    req.headers = { 'content-type': 'application/json' }
    req.url = '/archive-cleaner/api/' + endpoint
    const res = { writeHead(status) { this.status = status }, end(data) { this.data = JSON.parse(data) } }
    const handler = routes.get(req.url)?.handler
    if (!handler) return { status: 404 }
    await handler(req, res)
    return res
  }
  assert.deepEqual((await request()).data, config)
  assert.deepEqual((await request(null, 'stats')).data, { sessions: 2, archived: 1, totalBytes: 2 })
  assert.equal((await request(config, 'stats')).status, 405)
  assert.equal((await request({}, 'delete')).status, 404)
  assert.equal((await request({}, 'preview')).status, 404)
  assert.equal((await request({ ...config, graceHours: 0 })).status, 400)
  assert.equal((await request({ ...config, extra: true })).status, 400)
  assert.equal(saved, undefined)
  const next = { ...config, enabled: false, graceHours: 12 }
  assert.equal((await request(next)).status, 200)
  assert.deepEqual(saved, next)
})

test('overview counts each log directory once and includes nested files, not unrelated directories', async t => {
  const f = fixture(t)
  const a = dirname(f.path('a'))
  mkdirSync(join(a, 'assets'))
  writeFileSync(join(a, 'assets', 'image.bin'), Buffer.alloc(1024))
  writeFileSync(join(a, 'session.v3.jsonl'), 'old')
  mkdirSync(dirname(f.path('other')))
  writeFileSync(join(dirname(f.path('other')), 'note.txt'), 'ignored')
  const other = join(f.store.root, '--second--', 'c')
  mkdirSync(other, { recursive: true })
  writeFileSync(join(other, 'session.v4.jsonl'), 'abc')
  f.registry.archivedSessionIds.push('a', 'c')
  assert.deepEqual(await conversationStats(f.ctx), { sessions: 3, archived: 2, totalBytes: 1032 })
  await f.registry.unarchiveSession('a')
  assert.equal((await conversationStats(f.ctx)).archived, 1)
  f.store.root = join(f.ctx.profileContext.dir, 'empty')
  f.registry.archivedSessionIds = []
  assert.deepEqual(await conversationStats(f.ctx), { sessions: 0, archived: 0, totalBytes: 0 })
})

test('web entry registers the matching settings and icon slots', async () => {
  let module
  globalThis.window = { __ModuleLoader__: { load(entry) { module = entry } } }
  try { await import('../client.js') } finally { delete globalThis.window }
  const slots = []
  let render, data = config
  const react = {
    createElement(type, props, ...children) { return { type, props, children } },
    useState(value) { return [value === null ? data : value, () => {}] },
    useEffect() {},
  }
  module.factory(() => react).apply({ slots: {
    inject(name, cb) { cb() }, register(meta, view) {
      slots.push(meta)
      if (meta.name === 'settings.section') render = view
    },
  } })
  const tree = render()
  const overview = tree.children.find(node => typeof node?.type === 'function')
  data = { sessions: 300, archived: 0, totalBytes: 1536 * 1024 }
  const card = overview.type()
  const metrics = card.children.find(child => child?.type === 'dl').children
  assert.deepEqual(metrics.map(row => row.children[0].children[0]), ['对话总数', '已归档', '占用空间'])
  assert.deepEqual(metrics.map(row => row.children[1].children[0]), ['300', '0', '1.5'])
  assert.equal(metrics[2].children[1].children[1].children[0], ' MB')
  const controls = []
  const switches = []
  function inspect(node) {
    if (node?.type === 'input') controls.push(node.props)
    if (node?.type === 'button' && node.props?.role === 'switch') switches.push(node.props)
    node?.children?.forEach(inspect)
  }
  inspect(tree)
  assert.deepEqual(controls.map(x => x.type), ['number', 'number'])
  assert.deepEqual(controls.map(x => x.defaultValue), [24, 10])
  assert.equal(switches.length, 1)
  assert.equal(switches[0].type, 'button')
  assert.equal(switches[0].className, 'dac-switch')
  assert.equal(switches[0]['aria-checked'], true)
  assert.equal(switches[0].disabled, false)
  const css = tree.children[0].children[0]
  assert.match(css, /--dsw-alias-bg-layer-3/)
  assert.match(css, /\.dac-settings \.dac-switch\[aria-checked=true\]/)
  assert.match(css, /html\[data-dsh-closure-skin\] \.dac-settings \.dac-switch::before \{ content: none; \}/)
  assert.equal(module.id, 'dsh-archive-cleaner')
  assert.deepEqual(slots.map(x => x.name), ['settings.section', 'settings.section.icon'])
  assert.ok(slots.every(x => x.label === '归档清理' && x.id === 'archive-cleaner'))
})
