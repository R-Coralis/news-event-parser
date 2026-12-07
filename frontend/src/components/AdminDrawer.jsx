import React, { useEffect, useState } from 'react'
import { Drawer, Table, Tag } from 'antd'
import api from '../api'

// 管理员视图（选做）：看所有用户、任务数，并能下钻到某个用户的任务
export default function AdminDrawer({ open, onClose }) {
  const [users, setUsers] = useState([])
  const [tasks, setTasks] = useState([])
  const [current, setCurrent] = useState(null)

  useEffect(() => {
    if (!open) return
    api.get('/admin/users').then(({ data }) => setUsers(data.items))
  }, [open])

  const drill = async (row) => {
    setCurrent(row)
    const { data } = await api.get(`/admin/users/${row.id}/tasks`)
    setTasks(data.items)
  }

  const userColumns = [
    { title: '用户名', dataIndex: 'username' },
    { title: '显示名', dataIndex: 'display_name' },
    { title: '角色', dataIndex: 'role', render: (v) => <Tag color={v === 'admin' ? 'gold' : 'default'}>{v}</Tag> },
    { title: '文档数', dataIndex: 'doc_count', align: 'center' },
    { title: '任务数', dataIndex: 'task_count', align: 'center' },
    { title: '事件数', dataIndex: 'event_count', align: 'center' },
    {
      title: '操作',
      render: (_, row) => <a onClick={() => drill(row)}>查看任务</a>,
    },
  ]

  const taskColumns = [
    { title: '任务', dataIndex: 'title', ellipsis: true },
    { title: '状态', dataIndex: 'status' },
    { title: '事件数', dataIndex: 'event_count', align: 'center' },
    { title: '创建时间', dataIndex: 'created_at', width: 160 },
  ]

  return (
    <Drawer title="管理员视图" width={720} open={open} onClose={onClose}>
      <Table
        rowKey="id"
        size="small"
        pagination={false}
        columns={userColumns}
        dataSource={users}
        style={{ marginBottom: 20 }}
      />
      {current && (
        <>
          <div style={{ marginBottom: 8, fontWeight: 600 }}>{current.username} 的任务</div>
          <Table rowKey="id" size="small" pagination={false} columns={taskColumns} dataSource={tasks} />
        </>
      )}
    </Drawer>
  )
}
