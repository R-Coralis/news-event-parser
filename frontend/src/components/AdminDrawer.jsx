import React, { useEffect, useState } from 'react'
import { App as AntApp, Button, Drawer, Empty, Modal, Spin, Table, Tag } from 'antd'
import { ArrowLeft, Eye, ShieldCheck, ShieldOff } from 'lucide-react'
import api from '../api'
import { statusOf } from '../constants'

/**
 * 管理员界面（选做要求）：
 *  1) 查看所有用户及其用户名、任务数、文档数、事件数
 *  2) 把某个用户设为 / 取消管理员
 *  3) 下钻到某个用户的分析任务，并查看每条任务的时间线摘要与报告
 * 后端对应接口对管理员放开了跨用户读取，普通用户仍然只能看自己的。
 */
export default function AdminDrawer({ open, onClose }) {
  const { message } = AntApp.useApp()
  const [users, setUsers] = useState([])
  const [current, setCurrent] = useState(null)
  const [tasks, setTasks] = useState([])
  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(false)

  const loadUsers = () => {
    if (!open) return
    api.get('/admin/users').then(({ data }) => setUsers(data.items))
  }

  useEffect(() => {
    loadUsers()
  }, [open])

  const drill = async (row) => {
    setCurrent(row)
    const { data } = await api.get(`/admin/users/${row.id}/tasks`)
    setTasks(data.items)
  }

  const toggleRole = async (row) => {
    const next = row.role === 'admin' ? 'user' : 'admin'
    await api.post(`/admin/users/${row.id}/role`, null, { params: { role: next } })
    message.success(`${row.username} 已设为${next === 'admin' ? '管理员' : '普通用户'}`)
    loadUsers()
  }

  const openTask = async (task) => {
    setLoading(true)
    setDetail(null)
    try {
      const [t, ev, rpt] = await Promise.all([
        api.get(`/tasks/${task.id}`),
        api.get(`/tasks/${task.id}/events`),
        api.get(`/reports/by-task/${task.id}`).catch(() => null),
      ])
      setDetail({ task: t.data, events: ev.data.items, report: rpt?.data || null })
    } catch (error) {
      message.error('读取任务详情失败')
    } finally {
      setLoading(false)
    }
  }

  const userColumns = [
    { title: '用户名', dataIndex: 'username', width: 130 },
    { title: '显示名', dataIndex: 'display_name', width: 110 },
    {
      title: '角色',
      dataIndex: 'role',
      width: 90,
      render: (value) => (
        <Tag color={value === 'admin' ? 'gold' : 'default'} style={{ marginInlineEnd: 0 }}>
          {value === 'admin' ? '管理员' : '用户'}
        </Tag>
      ),
    },
    { title: '文档', dataIndex: 'doc_count', width: 66, align: 'center' },
    { title: '任务', dataIndex: 'task_count', width: 66, align: 'center' },
    { title: '事件', dataIndex: 'event_count', width: 66, align: 'center' },
    {
      title: '操作',
      width: 190,
      render: (_, row) => (
        <div style={{ display: 'flex', gap: 4 }}>
          <Button type="link" size="small" icon={<Eye size={13} />} onClick={() => drill(row)}>
            查看任务
          </Button>
          <Button
            type="link"
            size="small"
            icon={row.role === 'admin' ? <ShieldOff size={13} /> : <ShieldCheck size={13} />}
            onClick={() => toggleRole(row)}
          >
            {row.role === 'admin' ? '取消管理员' : '设为管理员'}
          </Button>
        </div>
      ),
    },
  ]

  const taskColumns = [
    { title: '任务', dataIndex: 'query_text', ellipsis: true },
    { title: '状态', dataIndex: 'status', width: 90, render: (v) => statusOf(v).text },
    { title: '事件数', dataIndex: 'event_count', width: 76, align: 'center' },
    { title: '创建时间', dataIndex: 'created_at', width: 150 },
    {
      title: '',
      width: 70,
      render: (_, row) => (
        <Button type="link" size="small" onClick={() => openTask(row)}>
          查看
        </Button>
      ),
    },
  ]

  return (
    <>
      <Drawer
        title={
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {current && (
              <Button
                type="text"
                size="small"
                icon={<ArrowLeft size={15} />}
                onClick={() => {
                  setCurrent(null)
                  setTasks([])
                }}
              />
            )}
            <span>{current ? `${current.username} 的分析任务` : '管理员视图'}</span>
          </div>
        }
        width={860}
        open={open}
        onClose={onClose}
      >
        {!current ? (
          <Table
            rowKey="id"
            size="small"
            pagination={false}
            columns={userColumns}
            dataSource={users}
          />
        ) : (
          <Table
            rowKey="id"
            size="small"
            pagination={false}
            columns={taskColumns}
            dataSource={tasks}
            locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该用户还没有任务" /> }}
          />
        )}
      </Drawer>

      <Modal
        open={Boolean(detail) || loading}
        onCancel={() => setDetail(null)}
        footer={null}
        width={880}
        title={detail?.task?.query_text || '任务详情'}
        styles={{ body: { maxHeight: '70vh', overflow: 'auto' } }}
      >
        {loading && <Spin />}
        {detail && (
          <>
            <div style={{ display: 'flex', gap: 12, fontSize: 12, color: '#78828f', marginBottom: 14 }}>
              <span className={detail.task.status === 'done' ? 'pill pill-ok' : 'pill pill-idle'}>
                {statusOf(detail.task.status).text}
              </span>
              <span>{detail.events.length} 个事件</span>
              <span>·</span>
              <span>{detail.task.created_at}</span>
            </div>

            {detail.task.timeline_summary && (
              <>
                <div className="form-label">时间线摘要</div>
                <div className="tl-summary expanded" style={{ cursor: 'default', marginBottom: 18 }}>
                  {detail.task.timeline_summary}
                </div>
              </>
            )}

            <div className="form-label">事件节点</div>
            {detail.events.length === 0 ? (
              <div style={{ fontSize: 12.5, color: '#a7aeb9', marginBottom: 16 }}>没有事件</div>
            ) : (
              <div style={{ marginBottom: 18 }}>
                {detail.events.map((event) => (
                  <div key={event.event_id} style={{ display: 'flex', gap: 10, padding: '6px 0', fontSize: 12.5 }}>
                    <span style={{ width: 78, color: '#a7aeb9', textAlign: 'right', flex: 'none' }}>
                      {event.sort_time || '待确认'}
                    </span>
                    <span style={{ color: '#0f1115' }}>{event.event_title}</span>
                    <span style={{ color: '#c9ced6', fontSize: 11 }}>第 {event.source_page} 页</span>
                  </div>
                ))}
              </div>
            )}

            <div className="form-label">报告</div>
            {detail.report ? (
              <div
                className="report-preview"
                style={{ border: '1px solid #e9eaee', borderRadius: 10, padding: '18px 20px' }}
                dangerouslySetInnerHTML={{ __html: detail.report.html }}
              />
            ) : (
              <div style={{ fontSize: 12.5, color: '#a7aeb9' }}>该任务没有生成报告</div>
            )}
          </>
        )}
      </Modal>
    </>
  )
}
