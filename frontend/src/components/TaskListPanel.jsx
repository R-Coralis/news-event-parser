import React from 'react'
import { Button, Empty, Progress, Space, Table, Tag, Tooltip } from 'antd'
import { ReloadOutlined, StopOutlined } from '@ant-design/icons'
import { isActive, statusOf } from '../constants'

// 分析任务列表区：一次查询一行，五列信息齐全（查询内容/事件数量/事件名称/查询时间/状态）
export default function TaskListPanel({ tasks, selectedId, onSelect, onCancel, onRetry }) {
  const columns = [
    {
      title: '查询内容',
      dataIndex: 'query_text',
      ellipsis: true,
      render: (text) => <span title={text}>{text}</span>,
    },
    {
      title: '事件名称',
      dataIndex: 'event_titles',
      width: 200,
      ellipsis: true,
      render: (text) =>
        text ? <span style={{ fontSize: 12, color: '#5b6472' }}>{text}</span> : '—',
    },
    {
      title: '事件数',
      dataIndex: 'event_count',
      width: 80,
      align: 'center',
      render: (value) => (value ? <b>{value}</b> : '—'),
    },
    {
      title: '查询时间',
      dataIndex: 'created_at',
      width: 150,
      render: (value) => <span style={{ fontSize: 12, color: '#8a94a6' }}>{value}</span>,
    },
    {
      title: '任务状态',
      dataIndex: 'status',
      width: 160,
      render: (status, row) => {
        const meta = statusOf(status)
        return (
          <Space size={4} direction="vertical" style={{ width: '100%' }}>
            <Tag color={meta.color} style={{ marginInlineEnd: 0 }}>
              {meta.text}
            </Tag>
            {isActive(status) && (
              <Progress percent={row.progress || 0} size="small" showInfo={false} />
            )}
          </Space>
        )
      },
    },
    {
      title: '操作',
      width: 110,
      render: (_, row) => (
        <Space size={0} onClick={(event) => event.stopPropagation()}>
          <Button type="link" size="small" onClick={() => onSelect(row.id)}>
            查看
          </Button>
          {isActive(row.status) ? (
            <Tooltip title="取消任务">
              <Button type="link" size="small" danger icon={<StopOutlined />} onClick={() => onCancel(row.id)} />
            </Tooltip>
          ) : (
            (row.status === 'failed' || row.status === 'cancelled') && (
              <Tooltip title="重试">
                <Button type="link" size="small" icon={<ReloadOutlined />} onClick={() => onRetry(row.id)} />
              </Tooltip>
            )
          )}
        </Space>
      ),
    },
  ]

  return (
    <div className="panel">
      <div className="panel-title">分析任务列表区</div>
      {tasks.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有分析任务" />
      ) : (
        <Table
          rowKey="id"
          size="small"
          columns={columns}
          dataSource={tasks}
          pagination={{ pageSize: 6, size: 'small' }}
          rowClassName={(row) => (row.id === selectedId ? 'ant-table-row-selected' : '')}
          onRow={(row) => ({ onClick: () => onSelect(row.id), style: { cursor: 'pointer' } })}
        />
      )}
    </div>
  )
}
