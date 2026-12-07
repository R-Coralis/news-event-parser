import React, { useEffect, useState } from 'react'
import { Alert, Drawer, Empty, Space, Spin, Tag, Timeline, Typography } from 'antd'
import dayjs from 'dayjs'
import api from '../api'
import { EVENT_TYPE_COLOR, isActive, statusOf } from '../constants'

// 时间线区：按时间顺序展示事件节点，点击节点在抽屉里看详情 + 原文高亮
export default function TimelinePanel({ task, events, summary }) {
  const [current, setCurrent] = useState(null)
  const [context, setContext] = useState(null)
  const [loading, setLoading] = useState(false)

  useEffect(() => {
    setCurrent(null)
    setContext(null)
  }, [task?.id])

  // 打开抽屉时再去取原文，避免时间线一次拉一堆正文
  useEffect(() => {
    if (!current?.source_offset) {
      setContext(null)
      return
    }
    setLoading(true)
    api
      .get(`/documents/${current.doc_id}/context`, {
        params: {
          start: current.source_offset.start,
          end: current.source_offset.end,
        },
      })
      .then(({ data }) => setContext(data))
      .catch(() => setContext(null))
      .finally(() => setLoading(false))
  }, [current])

  if (!task) {
    return (
      <div className="panel">
        <div className="panel-title">时间线摘要区</div>
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="先在上方选择一个任务" />
      </div>
    )
  }

  if (isActive(task.status)) {
    return (
      <div className="panel">
        <div className="panel-title">时间线摘要区</div>
        <Alert
          type="info"
          showIcon
          message={`任务正在处理：${task.stage || statusOf(task.status).text}`}
          description="处理完成后这里会显示按时间排序的事件节点。"
        />
      </div>
    )
  }

  if (task.status === 'failed') {
    return (
      <div className="panel">
        <div className="panel-title">时间线摘要区</div>
        <Alert
          type="error"
          showIcon
          message={`任务失败（阶段：${task.error_stage || '未知'}）`}
          description={task.error_msg || '请检查文档解析或模型配置后重试'}
        />
      </div>
    )
  }

  return (
    <div className="panel">
      <div className="panel-title">时间线摘要区</div>

      {summary && (
        <div
          style={{
            background: '#f6f8fb',
            border: '1px solid #e8ebf0',
            borderRadius: 8,
            padding: '12px 14px',
            fontSize: 13,
            lineHeight: 1.8,
            marginBottom: 16,
            color: '#374151',
          }}
        >
          {summary}
        </div>
      )}

      {events.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有抽取到事件" />
      ) : (
        <div className="timeline-scroll">
          <Timeline
            items={events.map((event) => ({
              color: {
                red: 'red',
                blue: 'blue',
                purple: 'purple',
                orange: 'orange',
                green: 'green',
              }[EVENT_TYPE_COLOR[event.event_type]] || 'gray',
              children: (
                <div
                  style={{ cursor: 'pointer', paddingBottom: 2 }}
                  onClick={() => setCurrent(event)}
                >
                  <div style={{ fontSize: 12, color: '#8a94a6', marginBottom: 2 }}>
                    {event.sort_time ? dayjs(event.sort_time).format('YYYY-MM-DD') : '时间未知'}
                  </div>
                  <div className="timeline-node-title">
                    {event.importance >= 4 && '★ '}
                    {event.event_title}
                  </div>
                  <div className="timeline-node-meta">
                    <Space size={6} wrap>
                      <Tag color={EVENT_TYPE_COLOR[event.event_type] || 'default'} style={{ marginInlineEnd: 0 }}>
                        {event.event_type || '其他'}
                      </Tag>
                      <span>{event.doc_name}</span>
                      <span>第 {event.source_page} 页</span>
                      {event.time_precision !== 'day' && (
                        <Tag color="default" style={{ marginInlineEnd: 0 }}>
                          时间{event.time_precision === 'unknown' ? '待确认' : '模糊'}
                        </Tag>
                      )}
                    </Space>
                  </div>
                </div>
              ),
            }))}
          />
        </div>
      )}

      <Drawer
        title="事件详情"
        width={560}
        open={Boolean(current)}
        onClose={() => setCurrent(null)}
      >
        {current && (
          <>
            <Typography.Title level={5} style={{ marginTop: 0 }}>
              {current.event_title}
            </Typography.Title>

            <Space size={8} wrap style={{ marginBottom: 12 }}>
              <Tag color={EVENT_TYPE_COLOR[current.event_type] || 'default'}>
                {current.event_type || '其他'}
              </Tag>
              <span style={{ fontSize: 12, color: '#8a94a6' }}>
                {current.sort_time || '时间未知'}（原文：{current.time_text || '未提及'}）
              </span>
              <span style={{ fontSize: 12, color: '#8a94a6' }}>{current.eid}</span>
            </Space>

            <Typography.Paragraph style={{ fontSize: 14, lineHeight: 1.9 }}>
              {current.event_text}
            </Typography.Paragraph>

            {current.actors?.length > 0 && (
              <Typography.Paragraph style={{ fontSize: 13 }}>
                <b>涉及主体：</b>
                {current.actors.join('、')}
              </Typography.Paragraph>
            )}

            <Typography.Paragraph style={{ fontSize: 13, color: '#5b6472' }}>
              <b>材料出处：</b>
              {current.doc_name} · 第 {current.source_page} 页
            </Typography.Paragraph>

            <Typography.Title level={5} style={{ fontSize: 13 }}>
              原文上下文（高亮为抽取依据）
            </Typography.Title>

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
              />
            )}

            {current.quote && (
              <Typography.Paragraph style={{ marginTop: 12, fontSize: 12, color: '#8a94a6' }}>
                抽取依据（原文摘抄）：{current.quote}
              </Typography.Paragraph>
            )}
          </>
        )}
      </Drawer>
    </div>
  )
}
