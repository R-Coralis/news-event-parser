// 状态文案与色调，全站统一
export const STATUS_META = {
  queued: { text: '排队中', tone: 'idle', active: true },
  parsing: { text: '解析文档', tone: 'run', active: true },
  retrieving: { text: '检索片段', tone: 'run', active: true },
  extracting: { text: '抽取事件', tone: 'run', active: true },
  merging: { text: '合并去重', tone: 'run', active: true },
  reporting: { text: '生成报告', tone: 'run', active: true },
  done: { text: '已完成', tone: 'ok', active: false },
  failed: { text: '失败', tone: 'bad', active: false },
  cancelled: { text: '已取消', tone: 'idle', active: false },
}

export const DOC_STATUS = {
  uploaded: { text: '待解析', tone: 'idle' },
  parsing: { text: '解析中', tone: 'run' },
  parsed: { text: '已解析', tone: 'ok' },
  failed: { text: '解析失败', tone: 'bad' },
}

export function statusOf(status) {
  return STATUS_META[status] || { text: status || '未知', tone: 'idle', active: false }
}

export function docStatusOf(status) {
  return DOC_STATUS[status] || { text: status || '未知', tone: 'idle' }
}

export function isActive(status) {
  return Boolean(statusOf(status).active)
}

export function pillClass(tone) {
  return `pill pill-${tone || 'idle'}`
}

// 事件节点的圆点色调：冲突/调查偏暖，处置偏绿，进展/声明用主色
export const EVENT_DOT = {
  冲突: 'warn',
  调查: 'warn',
  其他: 'warn',
  处置: 'ok',
  进展: '',
  声明: '',
}
