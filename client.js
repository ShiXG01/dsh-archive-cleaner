window.__ModuleLoader__.load({
  id: 'dsh-archive-cleaner',
  factory(require) {
    const { createElement: h, useEffect, useState } = require('react')
    const api = '/archive-cleaner/api/config'
    const styles = `.dac-settings {
  display: grid; gap: 16px; width: 100%; max-width: 760px; min-width: 0;
  font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-primary);
}
.dac-settings p { margin: 0; padding: 0 2px; color: var(--dsw-alias-label-tertiary); }
.dac-settings section {
  min-width: 0; padding: 20px; border-radius: 16px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-3);
}
.dac-settings h3 { font: inherit; font-weight: 600; margin: 0 2px 8px; }
.dac-settings .dac-overview { container-type: inline-size; }
.dac-settings .dac-head { display: flex; align-items: center; justify-content: space-between; }
.dac-settings .dac-head h3 { margin-bottom: 0; }
.dac-settings .dac-head button {
  display: inline-flex; align-items: center; gap: 5px; padding: 3px 8px;
  background: transparent; font-size: 12px; color: var(--dsw-alias-label-secondary);
}
.dac-settings .dac-head button:disabled { cursor: wait; opacity: .65; }
.dac-settings .dac-stats {
  display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); margin: 18px 2px 2px;
}
.dac-settings .dac-stats > div + div { border-left: 1px solid var(--dsw-alias-border-l2); padding-left: 16px; }
.dac-settings .dac-stats dt { color: var(--dsw-alias-label-tertiary); font-size: 12px; }
.dac-settings .dac-stats dd {
  margin: 5px 0 0; font-size: 21px; font-weight: 600; line-height: 28px;
  font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
}
.dac-settings .dac-stats dd span { font-size: 13px; font-weight: 500; color: var(--dsw-alias-label-secondary); }
.dac-settings .dac-overview p { margin-top: 12px; font-size: 12px; }
@container (max-width: 350px) {
  .dac-settings .dac-stats { grid-template-columns: 1fr; margin-top: 10px; }
  .dac-settings .dac-stats > div { display: flex; justify-content: space-between; align-items: center; padding: 6px 0; }
  .dac-settings .dac-stats > div + div { border: none; border-top: 1px solid var(--dsw-alias-border-l2); padding-left: 0; }
  .dac-settings .dac-stats dd { font-size: 16px; margin: 0; }
}
.dac-settings label {
  display: flex; align-items: center; justify-content: space-between;
  flex-wrap: wrap; gap: 10px 16px; padding: 15px 2px;
}
.dac-settings label + label { border-top: 1px solid var(--dsw-alias-border-l2); }
.dac-settings label:last-child { padding-bottom: 8px; }
.dac-settings label > span:first-child { flex: 1 1 180px; font-weight: 500; }
.dac-settings small {
  display: block; font-weight: 400; font-size: 12px; line-height: 18px;
  margin-top: 5px; color: var(--dsw-alias-label-tertiary);
}
.dac-settings input, .dac-settings button {
  box-sizing: border-box; font: inherit; color: inherit; margin: 0;
  border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px;
  background: var(--dsw-alias-bg-layer-2); padding: 5px 10px;
}
.dac-settings input:focus-visible, .dac-settings button:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary); outline-offset: 2px;
}
.dac-settings .dac-switch {
  flex: none; appearance: none; width: 36px; height: 20px; border-radius: 12px;
  padding: 2px; cursor: pointer; display: flex; align-items: center;
}
/* 使用 button[role=switch][aria-checked] 以符合 DSH 与主题对开关的约定。 */
.dac-settings .dac-switch::before {
  content: ''; width: 14px; height: 14px; border-radius: 50%;
  background: var(--dsw-alias-label-tertiary); transition: transform .15s;
}
.dac-settings .dac-switch[aria-checked=true] {
  background: var(--dsw-alias-button-primary-fill); border-color: transparent;
}
.dac-settings .dac-switch[aria-checked=true]::before {
  transform: translateX(16px); background: var(--dsw-alias-bg-layer-3);
}
.dac-settings .dac-number { display: flex; gap: 8px; align-items: center; color: var(--dsw-alias-label-secondary); }
.dac-settings input[type=number] {
  width: 90px; text-align: center; font-variant-numeric: tabular-nums; color: var(--dsw-alias-label-primary);
}
.dac-settings input:disabled, .dac-settings .dac-switch:disabled { opacity: .55; cursor: default; }
.dac-settings button { cursor: pointer; }
.dac-settings button:not(.dac-switch):hover { background: var(--dsw-alias-interactive-bg-hover); }
.dac-settings [role=alert] { color: var(--dsw-alias-state-error-primary, inherit); }
@media (max-width: 500px) { .dac-settings section { padding: 14px; } }
@media (prefers-reduced-motion: reduce) { .dac-settings .dac-switch::before { transition: none; } }
/* dsh-closure-skin 用 [aria-checked] 绘制自己的开关滑块；隐藏插件的圆形滑块，避免两个滑块叠在一起。 */
html[data-dsh-closure-skin] .dac-settings .dac-switch::before { content: none; }`

    async function request(next) {
      const response = await fetch(api, next ? {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(next),
      } : { cache: 'no-store' })
      if (!response.ok) throw new Error('设置请求失败')
      return response.json()
    }

    function formatSize(bytes) {
      const units = ['B', 'KB', 'MB', 'GB', 'TB', 'PB']
      let i = 0
      while (bytes >= 1024 && i < units.length - 1) { bytes /= 1024; i++ }
      return [bytes.toLocaleString('zh-CN', { maximumFractionDigits: 1 }), units[i]]
    }

    function Overview() {
      const [stats, setStats] = useState(null)
      const [loading, setLoading] = useState(true)
      const [failed, setFailed] = useState(false)
      const [revision, refresh] = useState(0)
      useEffect(() => {
        const controller = new AbortController()
        const { signal } = controller
        setLoading(true)
        setFailed(false)
        fetch('/archive-cleaner/api/stats', { cache: 'no-store', signal })
          .then(response => {
            if (!response.ok) throw new Error('统计请求失败')
            return response.json()
          })
          .then(data => { if (!signal.aborted) setStats(data) })
          .catch(() => { if (!signal.aborted) setFailed(true) })
          .finally(() => { if (!signal.aborted) setLoading(false) })
        return () => controller.abort()
      }, [revision])

      function metric(label, value, unit) {
        return h('div', null, h('dt', null, label),
          h('dd', null, value ?? '—', unit && h('span', null, ' ' + unit)))
      }
      return h('section', { className: 'dac-overview', 'aria-label': '对话概况' },
        h('div', { className: 'dac-head' },
          h('h3', null, '对话概况'),
          h('button', { type: 'button', disabled: loading, onClick: () => refresh(n => n + 1) },
            h('svg', { width: 13, height: 13, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
              strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
              h('path', { d: 'M20 11a8 8 0 1 0-2 6M20 5v6h-6' })),
            loading ? '统计中…' : '刷新')),
        h('dl', { className: 'dac-stats', 'aria-live': 'polite', 'aria-busy': loading },
          metric('对话总数', stats?.sessions.toLocaleString('zh-CN')),
          metric('已归档', stats?.archived.toLocaleString('zh-CN')),
          metric('占用空间', ...(stats ? formatSize(stats.totalBytes) : []))),
        failed && h('p', { role: 'alert' }, stats ? '刷新失败，当前显示上次统计结果。' : '无法读取对话概况，请刷新重试。'))
    }

    function Settings() {
      const [config, setConfig] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [attempt, retry] = useState(0)
      useEffect(() => {
        let active = true
        setError('')
        request().then(value => { if (active) setConfig(value) })
          .catch(() => { if (active) setError('无法读取归档清理设置。') })
        return () => { active = false }
      }, [attempt])

      async function save(key, value) {
        if (busy || config[key] === value) return
        setBusy(true)
        setError('')
        try { setConfig(await request({ ...config, [key]: value })) }
        catch { setError('保存失败，已恢复原设置。请重试。') }
        finally { setBusy(false) }
      }

      function number(key, title, hint, max, unit) {
        return h('label', null,
          h('span', null, title, h('small', null, hint)),
          h('span', { className: 'dac-number' },
            h('input', {
              type: 'number', min: 1, max, step: 1, required: true, disabled: busy,
              'aria-label': title + '（' + unit + '）', defaultValue: config[key],
              onKeyDown(event) {
                if (event.key === 'Escape') event.currentTarget.value = config[key]
                if (event.key === 'Enter' || event.key === 'Escape') event.currentTarget.blur()
              },
              onBlur(event) {
                const input = event.currentTarget
                const value = input.valueAsNumber
                input.value = config[key]
                if (!Number.isInteger(value) || value < 1 || value > max) {
                  setError(title + '请输入 1 至 ' + max + ' 的整数。')
                  return
                }
                save(key, value)
              }, key: config[key],
            }), unit))
      }

      return h('div', { className: 'dac-settings' },
        h('style', null, styles),
        h('p', null, '只清理已归档的对话。未归档的对话不会被删除。'),
        h(Overview),
        config ? h('section', null,
          h('h3', null, '自动清理'),
          h('label', null,
            h('span', null, '自动删除到期对话', h('small', null, '到期后永久删除，无法恢复。取消归档会停止计时。')),
            h('button', { type: 'button', className: 'dac-switch', role: 'switch',
              'aria-label': '自动删除到期对话', 'aria-checked': config.enabled,
              disabled: busy, onClick: () => save('enabled', !config.enabled) })),
          number('graceHours', '归档保留时长', '从归档时开始计算。启用前已归档的对话从启用时起算。', 87600, '小时'),
          number('intervalMinutes', '检查间隔', '在保留期结束后的下一次检查中删除。', 10080, '分钟'),
        ) : !error && h('p', { role: 'status' }, '正在读取设置…'),
        error && h('p', { role: 'alert' }, error, !config && h('button', { onClick: () => retry(attempt + 1) }, '重试')),
        config && h('p', { role: 'status' }, busy ? '正在保存…' : config.enabled
          ? '设置自动保存。正在使用或刚写入的对话会跳过本次检查。'
          : '自动删除已关闭。重新开启后，已归档的对话将重新计时。'))
    }

    function ArchiveIcon({ size = 16 }) {
      return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true },
        h('rect', { x: 2, y: 4, width: 20, height: 5, rx: 1.5 }),
        h('path', { d: 'M4 9v9a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9M10 13h4' }))
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        for (const [name, view] of [['settings.section', Settings], ['settings.section.icon', ArchiveIcon]]) {
          ctx.slots.inject(name, () => ctx.slots.register({ name, id: 'archive-cleaner', order: 460, label: '归档清理' }, view))
        }
      },
    }
  },
})
