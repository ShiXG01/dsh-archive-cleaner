import { createCleaner } from './cleaner.js'
import { conversationStats } from './stats.js'

export const name = 'archive-cleaner'
export const inject = ['webServer', 'connection', 'configEditor', 'profileContext', 'workspaceRegistry', 'sessionPersistence', 'sessions']

const route = '/archive-cleaner/api/config'
const statsRoute = '/archive-cleaner/api/stats'
const defaults = { enabled: true, graceHours: 24, intervalMinutes: 10 }

function valid(value) {
  return typeof value?.enabled === 'boolean' &&
    Number.isInteger(value.graceHours) && value.graceHours >= 1 && value.graceHours <= 87600 &&
    Number.isInteger(value.intervalMinutes) && value.intervalMinutes >= 1 && value.intervalMinutes <= 10080
}

function settingsHandler(ctx, config) {
  let pendingStats
  return async (req, res) => {
    function reply(status, data) {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    try {
      const rejection = ctx.connection.requestRejection(req)
      if (rejection != null) return reply(rejection, { error: '请求未获授权' })
      const path = req.url.split('?')[0]
      if (path === statsRoute) {
        if (req.method !== 'GET') return reply(405, { error: '仅支持读取' })
        pendingStats ??= conversationStats(ctx).finally(() => { pendingStats = undefined })
        return reply(200, await pendingStats)
      }
      if (path !== route) return reply(404, { error: '接口不存在' })
      if (req.method === 'GET') return reply(200, config)
      if (req.method !== 'POST') return reply(405, { error: '不支持此请求方式' })
      if (req.headers['content-type']?.split(';')[0].trim() !== 'application/json') {
        return reply(415, { error: '需要 JSON 格式' })
      }
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 1024) return reply(413, { error: '请求过大' })
      }
      let next
      try { next = JSON.parse(body) } catch { return reply(400, { error: '无效的 JSON' }) }
      if (!valid(next) || Object.keys(next).some(key => !Object.hasOwn(defaults, key))) {
        return reply(400, { error: '请检查保留时长和检查间隔' })
      }
      await ctx.configEditor.edit(ctx.fiber.entry, () => next)
      return reply(200, next)
    } catch (error) {
      ctx.logger.warn('归档清理设置请求失败：' + error.message)
      return reply(500, { error: '设置请求失败，请重试' })
    }
  }
}

export function apply(ctx, raw = {}) {
  const config = Object.fromEntries(Object.entries(defaults).map(([key, fallback]) =>
    [key, Object.hasOwn(raw, key) ? raw[key] : fallback]))
  if (!valid(config)) {
    ctx.logger.warn('归档清理设置无效，已停用自动删除，请重新设置')
    Object.assign(config, defaults, { enabled: false })
  }
  const handler = settingsHandler(ctx, config)
  for (const path of [route, statsRoute]) {
    ctx.effect(() => ctx.webServer.register({ kind: 'exact', path, handler }), 'archive-cleaner: ' + path)
  }

  const cleaner = createCleaner(ctx, config)
  if (!config.enabled) return
  let timer
  let stopped = false
  function schedule(delay) {
    timer = setTimeout(async () => {
      try { await cleaner.check() }
      catch (error) { ctx.logger.warn('归档检查失败：' + error.message) }
      if (!stopped) schedule(config.intervalMinutes * 60_000)
    }, delay)
    timer.unref?.()
  }
  schedule(30_000)
  ctx.effect(() => () => {
    stopped = true
    cleaner.stop()
    clearTimeout(timer)
  }, 'archive-cleaner: timer')
}
