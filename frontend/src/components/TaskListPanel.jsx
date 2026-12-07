import React from 'react'
import { Button, Empty, Table, Tooltip } from 'antd'
import { ReloadOutlined, StopOutlined } from '@ant-design/icons'
import { isActive, pillClass, statusOf } from '../constants'

// 分析任务列表区：一次查询一行，五列信息齐全
export default function TaskListPanel({ tasks, selectedId, onSelect, onCancel, onRetry }) {
  const columns = [
    {
      title: '查询内容',
      dataIndex: 'query_text',
      render: (text) => (
        <span className="task-query" title={text}>
          {text}
        </span>
      ),
    },
    {
      title: '事件名称',
      dataIndex: 'event_titles',
      width: 250,
      render: (text) =>
        text ? (
          <span className="task-events" title={text}>
            {text}
          </span>
        ) : (
          <span style={{ color: '#c9ced6' }}>—</span>
        ),
    },
    {
      title: '事件数',
      dataIndex: 'event_count',
      width: 76,
      align: 'center',
      render: (value) =>
        value ? (
          <span style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>{value}</span>
        ) : (
          <span style={{ color: '#c9ced6' }}>—</span>
        ),
    },
    {
      title: '查询时间',
      dataIndex: 'created_at',
      width: 140,
      render: (value) => <span className="task-time">{value?.slice(5, 16)}</span>,
    },
    {
      title: '任务状态',
      dataIndex: 'status',
      width: 132,
      render: (status, row) => {
        const meta = statusOf(status)
        const active = isActive(status)
        return (
          <div>
            <span className={pillClass(meta.tone)}>{meta.text}</span>
            {active && row.progress > 0 && (
              <div className="mini-progress" style={{ marginTop: 6, width: 84 }}>
                <i style={{ width: `${Math.max(8, row.progress)}%`, animation: 'none' }} />
              </div>
            )}
          </div>
        )
      },
    },
    {
      title: '',
      width: 84,
      align: 'right',
      render: (_, row) => (
        <div onClick={(event) => event.stopPropagation()}>
          {isActive(row.status) ? (
            <Tooltip title="取消任务">
              <Button type="text" size="small" icon={<StopOutlined />} onClick={() => onCancel(row.id)} />
            </Tooltip>
          ) : (
            (row.status === 'failed' || row.status === 'cancelled') && (
              <Tooltip title="重试">
                <Button type="text" size="small" icon={<ReloadOutlined />} onClick={() => onRetry(row.id)} />
              </Tooltip>
            )
          )}
        </div>
      ),
    },
  ]

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title">
          分析任务列表区
          {tasks.length > 0 && <span className="panel-badge">{tasks.length}</span>}
        </div>
        <span style={{ fontSize: 11.5, color: '#9aa2ad' }}>点击任意一行查看时间线与报告</span>
      </div>

      <div className="panel-body flush">
        {tasks.length === 0 ? (
          <div style={{ padding: '32px 0' }}>
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有分析任务" />
          </div>
        ) : (
          <Table
            className="task-table"
            rowKey="id"
            size="small"
            columns={columns}
            dataSource={tasks}
            pagination={tasks.length > 6 ? { pageSize: 6, size: 'small', showSizeChanger: false } : false}
            rowClassName={(row) => (row.id === selectedId ? 'row-active' : '')}
            onRow={(row) => ({ onClick: () => onSelect(row.id), style: { cursor: 'pointer' } })}
          />
        )}
      </div>
    </section>
  )
}
