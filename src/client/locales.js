// Runtime strings. Registered with the DSH locale service when it exists, with a
// navigator-language fallback so the panel never renders a key.

export const zh = {
  title: '数据看板',
  'empty.title': '还没有看板',
  'empty.body': '在对话里跟 agent 说，例如：“把 D:/data/prices.csv 做成看板，价格用折线图，各厂商销量用柱状图，其它你自己定。”',
  'empty.copy': '复制这句示例',
  'empty.copied': '已复制',
  'empty.hint': 'agent 建好后会自动出现在这里。',
  'source.file': '文件',
  'source.sqlite': 'SQLite',
  'source.http': 'HTTP',
  'source.script': '脚本',
  'freshness.never': '从未刷新',
  'freshness.justNow': '刚刚更新',
  'freshness.minutes': '{count} 分钟前更新',
  'freshness.hours': '{count} 小时前更新',
  'freshness.days': '{count} 天前更新',
  'freshness.next': '下次 {time}',
  'card.empty': '暂无数据',
  'card.stale': '数据可能已过期',
  'card.truncated': '已截断',
  'card.rows': '{count} 行',
  'actions.refresh': '立即刷新',
  'actions.refreshing': '刷新中…',
  'actions.fullscreen': '全屏',
  'actions.exitFullscreen': '退出全屏',
  'filters.active': '临时筛选',
  'filters.widgets': '筛选',
  'filters.all': '全部',
  'filters.reset': '清除筛选',
  'filters.remove': '点击移除该筛选',
  'filters.clearAll': '清除全部',
  'controls.all': '全部',
  'controls.empty': '无候选值',
  'date.placeholder': '选择日期',
  'date.from': '开始日期',
  'date.to': '结束日期',
  'date.fromLabel': '{label} 起',
  'date.toLabel': '{label} 止',
  'date.today': '今天',
  'date.clear': '清除',
  'date.prev': '上个月',
  'date.next': '下个月',
  'date.monthTitle': '{year} 年 {month} 月',
  'date.weekdays': '一,二,三,四,五,六,日',
  'table.groupEmpty': '（未分组）',
  'table.more': '显示前 {count} 行',
  'table.total': '合计',
  'status.ok': '正常',
  'status.stale': '已过期',
  'status.error': '刷新失败',
  'error.load': '加载失败：{message}',
  'hint.create': '让 agent 帮你建看板',
}

export const en = {
  title: 'BI dashboard',
  'empty.title': 'No dashboards yet',
  'empty.body': 'Ask the agent in a conversation, e.g. “Make a dashboard from D:/data/prices.csv — price over time as a line chart, volume by vendor as a bar chart, the rest is up to you.”',
  'empty.copy': 'Copy this example',
  'empty.copied': 'Copied',
  'empty.hint': 'The dashboard shows up here as soon as the agent creates it.',
  'source.file': 'File',
  'source.sqlite': 'SQLite',
  'source.http': 'HTTP',
  'source.script': 'Script',
  'freshness.never': 'Never refreshed',
  'freshness.justNow': 'Updated just now',
  'freshness.minutes': 'Updated {count} min ago',
  'freshness.hours': 'Updated {count} h ago',
  'freshness.days': 'Updated {count} d ago',
  'freshness.next': 'next {time}',
  'card.empty': 'No data yet',
  'card.stale': 'Data may be out of date',
  'card.truncated': 'Truncated',
  'card.rows': '{count} rows',
  'actions.refresh': 'Refresh now',
  'actions.refreshing': 'Refreshing…',
  'actions.fullscreen': 'Fullscreen',
  'actions.exitFullscreen': 'Exit fullscreen',
  'filters.active': 'Filters',
  'filters.widgets': 'Filter by',
  'filters.all': 'All',
  'filters.reset': 'Clear filters',
  'filters.remove': 'Remove this filter',
  'filters.clearAll': 'Clear all',
  'controls.all': 'All',
  'controls.empty': 'No options',
  'date.placeholder': 'Pick a date',
  'date.from': 'Start date',
  'date.to': 'End date',
  'date.fromLabel': '{label} from',
  'date.toLabel': '{label} to',
  'date.today': 'Today',
  'date.clear': 'Clear',
  'date.prev': 'Previous month',
  'date.next': 'Next month',
  'date.monthTitle': '{year}-{month}',
  'date.weekdays': 'Mo,Tu,We,Th,Fr,Sa,Su',
  'table.groupEmpty': '(ungrouped)',
  'table.more': 'showing first {count} rows',
  'table.total': 'Total',
  'status.ok': 'Healthy',
  'status.stale': 'Stale',
  'status.error': 'Failed',
  'error.load': 'Failed to load: {message}',
  'hint.create': 'Ask the agent to build one',
}

/** Format a template with `{name}` placeholders. */
export function format(template, params) {
  if (params === undefined) return template
  return String(template).replace(/\{(\w+)\}/g, (match, key) => (params[key] === undefined ? match : String(params[key])))
}

/** Bind a translator, preferring the host locale service. */
export function createTranslator(ctx) {
  let bound
  try {
    const locale = ctx.get('locale')
    if (locale !== undefined && typeof locale.register === 'function' && typeof locale.bind === 'function') {
      ctx.effect(() => locale.register('biDashboard', { zh, en }))
      bound = locale.bind('biDashboard')
    }
  } catch {
    bound = undefined
  }
  const fallback = typeof navigator !== 'undefined' && /^zh/i.test(navigator.language ?? '') ? zh : en
  return (key, params) => {
    let value
    if (typeof bound === 'function') {
      try {
        value = bound(key, params)
      } catch {
        value = undefined
      }
    }
    if (typeof value !== 'string' || value === key) value = fallback[key] ?? key
    return format(value, params)
  }
}
