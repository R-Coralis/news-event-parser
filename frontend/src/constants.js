// 任务状态 → 中文文案 / 颜色，前端各处共用
export const STATUS_META = {
  queued: { text: '排队中', color: 'default', active: true },
  parsing: { text: '解析文档', color: 'processing', active: true },
  retrieving: { text: '检索片段', color: 'processing', active: true },
  extracting: { text: '抽取事件', color: 'processing', active: true },
  merging: { text: '合并去重', color: 'processing', active: true },
  reporting: { text: '生成报告', color: 'processing', active: true },
  done: { text: '已完成', color: 'success', active: false },
  failed: { text: '失败', color: 'error', active: false },
  cancelled: { text: '已取消', color: 'default', active: false },
}

export const DOC_STATUS = {
  uploaded: { text: '待解析', color: 'default' },
  parsing: { text: '解析中', color: 'processing' },
  parsed: { text: '已解析', color: 'success' },
  failed: { text: '解析失败', color: 'error' },
}

export const EVENT_TYPE_COLOR = {
  冲突: 'red',
  进展: 'blue',
  声明: 'purple',
  调查: 'orange',
  处置: 'green',
  其他: 'default',
}

export function statusOf(status) {
  return STATUS_META[status] || { text: status || '未知', color: 'default', active: false }
}

export function isActive(status) {
  return Boolean(statusOf(status).active)
}
