import React, { useEffect, useState } from 'react'
import { Alert, Drawer, Empty, Spin, Tag } from 'antd'
import dayjs from 'dayjs'
import api from '../api'
import { EVENT_DOT, isActive, statusOf } from '../constants'

function formatWhen(event) {
  if (!event.sort_time) return '待确认'
  const precision = event.time_precision
  if (precision === 'year') return dayjs(event.sort_time).format('YYYY')
  if (precision === 'month') return dayjs(event.sort_time).format('YYYY-MM')
  if (precision === 'unknown') return '待确认'
  return dayjs(event.sort_time).format('YYYY-MM-DD')
}

// 时间线摘要区：按时间排序的事件节点，点击查看详情与原文高亮
export default function TimelinePanel({ task, events, summary }) {
  const [current, setCurrent] = useState(null)
  const [context, setContext] = useState(null)
  const [loading, setLoading] = useState(false)
  const [summaryOpen, setSummaryOpen] = useState(false)

  useEffect(() => {
    setCurrent(null)
    setContext(null)
    setSummaryOpen(false)
  }, [task?.id])

  // 打开抽屉时再去取原文，避免一次拉一堆正文
  useEffect(() => {
    if (!current?.source_offset) {
      setContext(null)
      return
    }
    setLoading(true)
    api
      .get(`/documents/${current.doc_id}/context`, {
        params: { start: current.source_offset.start, end: current.source_offset.end },
      })
      .then(({ data }) => setContext(data))
      .catch(() => setContext(null))
      .finally(() => setLoading(false))
  }, [current])

  const head = (extra) => (
    <div className="panel-head">
      <div className="panel-title">
        时间线摘要区
        {events.length > 0 && <span className="panel-badge">{events.length} 个节点</span>}
      </div>
      {extra}
    </div>
  )

  if (!task) {
    return (
      <section className="panel">
        {head()}
        <div className="panel-body">
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="先在上方选择一个任务" />
        </div>
      </section>
    )
  }

  if (isActive(task.status)) {
    return (
      <section className="panel">
        {head()}
        <div className="panel-body">
          <Alert
            type="info"
            showIcon
            message={`处理中：${task.stage || statusOf(task.status).text}`}
            description="完成后这里会按时间顺序列出事件节点。"
            style={{ borderRadius: 10 }}
          />
        </div>
      </section>
    )
  }

  if (task.status === 'failed') {
    return (
      <section className="panel">
        {head()}
        <div className="panel-body">
          <Alert
            type="error"
            showIcon
            message={`任务失败（阶段：${task.error_stage || '未知'}）`}
            description={task.error_msg || '请检查文档解析或模型配置后重试'}
            style={{ borderRadius: 10 }}
          />
        </div>
      </section>
    )
  }

  return (
    <section className="panel">
      {head()}
      <div className="panel-body" style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
        {summary && (
          <>
            <div
              className={`tl-summary${summaryOpen ? ' expanded' : ''}`}
              onClick={() => setSummaryOpen((prev) => !prev)}
              title={summaryOpen ? '点击收起' : '点击展开全文'}
            >
              {summary}
            </div>
            <div className="tl-summary-more" onClick={() => setSummaryOpen((prev) => !prev)}>
              {summaryOpen ? '收起摘要' : '展开摘要'}
            </div>
          </>
        )}

        {events.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有抽取到事件" />
        ) : (
          <div className="timeline-scroll">
            {events.map((event) => (
              <div className="tl-item" key={event.event_id} onClick={() => setCurrent(event)}>
                <div className="tl-date">{formatWhen(event)}</div>
                <div className="tl-body">
                  <span className={`tl-dot ${EVENT_DOT[event.event_type] || ''}`} />
                  <div className="tl-title">{event.event_title}</div>
                  <div className="tl-meta">
                    <span>{event.event_type || '其他'}</span>
                    <span>·</span>
                    <span style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {event.doc_name}
                    </span>
                    <span>·</span>
                    <span>第 {event.source_page} 页</span>
                    {event.time_precision !== 'day' && <Tag style={{ marginInlineEnd: 0, fontSize: 10 }}>时间待确认</Tag>}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <Drawer
        title={null}
        width={560}
        open={Boolean(current)}
        onClose={() => setCurrent(null)}
        styles={{ body: { padding: '24px 26px' } }}
      >
        {current && (
          <>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <span style={{ fontSize: 11.5, color: '#9aa2ad', fontVariantNumeric: 'tabular-nums' }}>
                {formatWhen(current)}
              </span>
              <Tag style={{ marginInlineEnd: 0 }}>{current.event_type || '其他'}</Tag>
              <span style={{ fontSize: 11.5, color: '#c9ced6' }}>{current.eid}</span>
            </div>

            <h2 style={{ fontSize: 18, fontWeight: 600, margin: '0 0 12px', lineHeight: 1.5, letterSpacing: '-0.01em' }}>
              {current.event_title}
            </h2>

            <p style={{ fontSize: 13.5, lineHeight: 1.9, color: '#3d4653', marginBottom: 16 }}>{current.event_text}</p>

            <div style={{ fontSize: 12.5, color: '#6b7480', lineHeight: 2, marginBottom: 6 }}>
              {current.actors?.length > 0 && <div>涉及主体：{current.actors.join('、')}</div>}
              {current.location && <div>发生地点：{current.location}</div>}
              <div>
                材料出处：{current.doc_name} · 第 {current.source_page} 页
              </div>
              {current.time_text && <div>原文时间：{current.time_text}</div>}
            </div>

            <div style={{ fontSize: 12, color: '#9aa2ad', margin: '18px 0 8px' }}>原文上下文（高亮为抽取依据）</div>

            {loading ? (
              <Spin />
            ) : context ? (
              <div className="source-context">
                {context.text.slice(0, context.highlight_start)}
                <mark>{context.text.slice(context.highlight_start, context.highlight_end)}</mark>
                {context.text.slice(context.highlight_end)}
              </div>
            ) : (
              <Alert
                type="warning"
                showIcon
                message="原文位置未能精确定位"
                description={`该事件只能定位到第 ${current.source_page} 页，可能是模型摘抄与原文有出入。`}
                style={{ borderRadius: 10 }}
              />
            )}
          </>
        )}
      </Drawer>
    </section>
  )
}
