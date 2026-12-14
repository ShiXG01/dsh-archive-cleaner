import { lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { basename, dirname, isAbsolute, join } from 'node:path'

const HOUR = 3_600_000
const RECENT_WRITE = 5 * 60_000
const BATCH = 50

// The host owns the ID encoding and validates the header against the log path.
// Never turn an ID supplied by a caller into a deletion path.
function sessionDirectory(store, snapshot, id) {
  const { header, location } = snapshot
  if (header?.id !== id || location?.kind !== 'jsonl' || !isAbsolute(location.path)) return
  const dir = dirname(location.path)
  const project = dirname(dir)
  if (dirname(project) !== store.root || dirname(store.locate(header).path) !== dir) return
  if (!/^session(?:\.v\d+)?\.jsonl(?:\.zstd)?$/.test(basename(location.path))) return
  if (!lstatSync(project).isDirectory() || !lstatSync(dir).isDirectory()) return
  const log = lstatSync(location.path)
  if (log.isFile() && Date.now() - log.mtimeMs >= RECENT_WRITE) return dir
}

function load(file, logger) {
  try {
    const data = JSON.parse(readFileSync(file, 'utf8'))
    if (data.version !== 1 || !Array.isArray(data.entries)) throw new Error('计时记录格式不正确')
    return new Map(data.entries)
  } catch (error) {
    if (error.code !== 'ENOENT') logger.warn('归档计时读取失败，将重新计时：' + error.message)
    return new Map()
  }
}

export function createCleaner(ctx, config) {
  const registry = ctx.workspaceRegistry
  const store = ctx.sessionPersistence
  const file = join(ctx.profileContext.dir, 'archive-cleaner', 'state.json')
  const entries = load(file, ctx.logger)
  let stopped = false
  let dirty = false

  function save() {
    if (!dirty) return
    try {
      mkdirSync(dirname(file), { recursive: true })
      const tmp = file + '.' + process.pid + '.tmp'
      writeFileSync(tmp, JSON.stringify({ version: 1, entries: [...entries] }))
      renameSync(tmp, file)
      dirty = false
    } catch (error) {
      ctx.logger.warn('归档计时保存失败，暂停删除：' + error.message)
    }
  }

  function forget(id) {
    if (entries.delete(id)) dirty = true
    save()
  }

  function sync(ids) {
    const now = Date.now()
    const archived = new Set(config.enabled ? ids : [])
    for (const id of entries.keys()) {
      if (!archived.has(id)) {
        entries.delete(id)
        dirty = true
      }
    }
    for (const id of archived) {
      const since = entries.get(id)?.since
      if (!Number.isSafeInteger(since) || since <= 0 || since > now) {
        entries.set(id, { since: now })
        dirty = true
      }
    }
    save()
  }

  // Recheck after every asynchronous lookup. A restore followed by another
  // archive creates a new object, so an old timer can never match it.
  function due(id, entry) {
    return config.enabled && !stopped && !dirty && entries.get(id) === entry &&
      Date.now() - entry.since >= config.graceHours * HOUR &&
      registry.archivedSessionIds.includes(id) && !ctx.sessions.get(id)
  }

  async function remove(id, entry) {
    const activity = await ctx.waterfall('workspace/session-activity', { sessionId: id }, async () => [])
    if (activity.length || !due(id, entry)) return false
    const snapshot = await store.stat(id)
    if (!due(id, entry)) return false
    if (snapshot) {
      const dir = sessionDirectory(store, snapshot, id)
      if (!dir || entry.removed) return false
      const lease = await store.acquireLease(id, snapshot.header.cwd, dir)
      if (typeof lease?.release !== 'function') throw new Error('无法确认会话写锁')
      try {
        const latest = await store.stat(id)
        if (!latest || latest.revision !== snapshot.revision || sessionDirectory(store, latest, id) !== dir) return false
        if (!due(id, entry)) return false
        // No await between the final archive check and removing this one directory.
        rmSync(dir, { recursive: true })
        entry.removed = true
        dirty = true
        save()
      } finally {
        await lease.release()
      }
    }
    // A missing/invalid header does not prove a session was deleted. Only
    // retry metadata cleanup after this plugin actually removed its files.
    if (!entry.removed || !due(id, entry)) return false
    const cache = ctx.get('sessionProjectionCache')
    await cache?.table?.delete(id)
    for (const workspace of registry.list()) {
      if (!due(id, entry)) return false
      if (workspace.sessionIds.includes(id)) await workspace.detachSession(id)
    }
    if (!due(id, entry)) return false
    await registry.unarchiveSession(id)
    if (entries.get(id) === entry) forget(id)
    return true
  }

  async function check() {
    if (!config.enabled || stopped) return
    sync(registry.archivedSessionIds)
    let count = 0
    for (const [id, entry] of [...entries]) {
      if (stopped || count >= BATCH) break
      if (!due(id, entry)) continue
      try {
        if (await remove(id, entry)) count++
      } catch (error) {
        ctx.logger.warn('本轮跳过归档会话：' + error.message)
      }
    }
    if (count) ctx.logger.info('已清理 ' + count + ' 个到期归档会话')
  }

  sync(registry.archivedSessionIds)
  if (config.enabled) {
    ctx.on('workspace/session-archived', () => sync(registry.archivedSessionIds))
    ctx.on('workspace/session-unarchiving', ({ sessionId }) => {
      if (!entries.get(sessionId)?.removed) forget(sessionId)
    })
    ctx.on('domain/changed', change => {
      if (change.domain === 'workspace' && change.table === '' && change.operation === 'put' &&
          Array.isArray(change.value?.archivedSessionIds)) sync(change.value.archivedSessionIds)
    })
  }
  return { check, stop() { stopped = true } }
}
