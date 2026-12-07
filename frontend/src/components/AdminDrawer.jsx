import React, { useEffect, useState } from 'react'
import {
  App as AntApp,
  Button,
  Drawer,
  Empty,
  Modal,
  Popconfirm,
  Segmented,
  Spin,
  Table,
  Tabs,
  Tag,
} from 'antd'
import { ArrowLeft, Database, Eye, ShieldCheck, ShieldOff, Trash2 } from 'lucide-react'
import api from '../api'
import { statusOf } from '../constants'

function human(bytes) {
  if (!bytes) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let index = 0
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024
    index += 1
  }
  return `${value.toFixed(value >= 10 || index === 0 ? 0 : 1)} ${units[index]}`
}

/**
 * 管理员界面（选做要求）：
 *  1) 所有用户及其任务数、文档数、事件数，可设为/取消管理员
 *  2) 下钻到某个用户，看他每条任务的时间线摘要与报告
 *  3) 数据与存储：服务器上到底存了什么、占多少空间、怎么清
 */
export default function AdminDrawer({ open, onClose }) {
  const { message, modal } = AntApp.useApp()
  const [tab, setTab] = useState('users')
  const [users, setUsers] = useState([])
  const [current, setCurrent] = useState(null)
  const [tasks, setTasks] = useState([])
  const [detail, setDetail] = useState(null)
  const [loading, setLoading] = useState(false)
  const [storage, setStorage] = useState(null)
  const [docs, setDocs] = useState([])
  const [parserCfg, setParserCfg] = useState(null)

  const loadUsers = () => {
    if (!open) return
    api.get('/admin/users').then(({ data }) => setUsers(data.items))
  }

  const loadParserCfg = () => {
    if (!open) return
    api.get('/admin/parser').then(({ data }) => setParserCfg(data))
  }

  const loadStorage = () => {
    if (!open) return
    Promise.all([api.get('/admin/storage'), api.get('/admin/documents')]).then(([s, d]) => {
      setStorage(s.data)
      setDocs(d.data.items)
    })
  }

  useEffect(() => {
    if (!open) return
    loadUsers()
    loadStorage()
    loadParserCfg()
  }, [open])

  const patchParser = async (patch) => {
    const { data } = await api.put('/admin/parser', patch)
    setParserCfg(data)
    message.success('已保存，下一篇解析生效')
  }

  const resetParser = async () => {
    const { data } = await api.delete('/admin/parser')
    setParserCfg(data)
    message.success('已恢复为 .env 的默认值')
  }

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
    } catch {
      message.error('读取任务详情失败')
    } finally {
      setLoading(false)
    }
  }

  const deleteDoc = async (row) => {
    await api.delete(`/admin/documents/${row.id}`)
    message.success('已删除该文档及其解析产物')
    loadStorage()
    loadUsers()
  }

  const cleanup = (target, label) => {
    modal.confirm({
      title: `清理${label}`,
      content: '删除后不可恢复。数据库里的文档记录不会受影响。',
      okText: '清理',
      cancelText: '取消',
      centered: true,
      onOk: async () => {
        const { data } = await api.post('/admin/storage/cleanup', null, { params: { target } })
        message.success(`已清理 ${data.removed} 项，释放 ${human(data.freed_bytes)}`)
        loadStorage()
      },
    })
  }

  const userColumns = [
    { title: '用户名', dataIndex: 'username', width: 120 },
    { title: '显示名', dataIndex: 'display_name', width: 100 },
    {
      title: '角色',
      dataIndex: 'role',
      width: 84,
      render: (value) => (
        <Tag color={value === 'admin' ? 'gold' : 'default'} style={{ marginInlineEnd: 0 }}>
          {value === 'admin' ? '管理员' : '用户'}
        </Tag>
      ),
    },
    { title: '文档', dataIndex: 'doc_count', width: 60, align: 'center' },
    { title: '任务', dataIndex: 'task_count', width: 60, align: 'center' },
    { title: '事件', dataIndex: 'event_count', width: 60, align: 'center' },
    {
      title: '操作',
      width: 200,
      render: (_, row) => (
        <div style={{ display: 'flex', gap: 2 }}>
          <Button type="link" size="small" icon={<Eye size={13} />} onClick={() => drill(row)}>
            任务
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
    { title: '状态', dataIndex: 'status', width: 88, render: (v) => statusOf(v).text },
    { title: '事件', dataIndex: 'event_count', width: 64, align: 'center' },
    { title: '创建时间', dataIndex: 'created_at', width: 146 },
    {
      title: '',
      width: 60,
      render: (_, row) => (
        <Button type="link" size="small" onClick={() => openTask(row)}>
          查看
        </Button>
      ),
    },
  ]

  const docColumns = [
    { title: '文档', dataIndex: 'original_filename', ellipsis: true },
    { title: '所有者', dataIndex: 'username', width: 90 },
    {
      title: '状态',
      dataIndex: 'status',
      width: 84,
      render: (v) => statusOf(v).text,
    },
    {
      title: '大小',
      dataIndex: 'file_size',
      width: 80,
      align: 'right',
      render: (v) => human(v),
    },
    { title: '页数', dataIndex: 'page_count', width: 60, align: 'center' },
    {
      title: '',
      width: 56,
      render: (_, row) => (
        <Popconfirm title="删除该文档与其解析产物？" onConfirm={() => deleteDoc(row)}>
          <Button type="text" size="small" danger icon={<Trash2 size={13} />} />
        </Popconfirm>
      ),
    },
  ]

  const stat = (label, data) => (
    <div className="stat-card" key={label}>
      <div className="stat-label">{label}</div>
      <div className="stat-value">{human(data?.bytes || 0)}</div>
      <div className="stat-sub">{data?.files ?? data?.count ?? 0} 个文件</div>
    </div>
  )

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
        width={880}
        open={open}
        onClose={onClose}
      >
        {current ? (
          <Table rowKey="id" size="small" pagination={false} columns={taskColumns} dataSource={tasks} />
        ) : (
          <Tabs
            activeKey={tab}
            onChange={setTab}
            items={[
              {
                key: 'users',
                label: '用户与任务',
                children: (
                  <Table rowKey="id" size="small" pagination={false} columns={userColumns} dataSource={users} />
                ),
              },
              {
                key: 'storage',
                label: '数据与存储',
                children: (
                  <div>
                    <div className="stat-row">
                      {stat('数据库', storage?.db)}
                      {stat('原始 PDF', storage?.uploads)}
                      {stat('解析产物', storage?.parsed)}
                      {stat('导出文件', storage?.exports)}
                    </div>

                    <div className="storage-actions">
                      <Button size="small" onClick={() => cleanup('exports', '导出文件')}>
                        清理导出文件
                      </Button>
                      <Button size="small" onClick={() => cleanup('orphans', '孤儿数据')}>
                        清理孤儿数据
                      </Button>
                      <span style={{ fontSize: 11.5, color: '#a7aeb9' }}>
                        导出文件可重新生成；孤儿数据指没有对应文档的残留解析目录与 PDF
                      </span>
                    </div>

                    <div className="form-label" style={{ marginTop: 18 }}>
                      全部文档（{docs.length}）
                    </div>
                    <Table
                      rowKey="id"
                      size="small"
                      pagination={docs.length > 8 ? { pageSize: 8, size: 'small' } : false}
                      columns={docColumns}
                      dataSource={docs}
                      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有文档" /> }}
                    />
                  </div>
                ),
              },
              {
                key: 'parser',
                label: '解析设置',
                children: !parserCfg ? (
                  <Spin />
                ) : (
                  <div>
                    <div className="form-label">OCR 模式</div>
                    <Segmented
                      value={parserCfg.ocr_mode}
                      onChange={(value) => patchParser({ ocr_mode: value })}
                      options={[
                        { label: '自动（推荐）', value: 'auto' },
                        { label: '只用文本层', value: 'txt' },
                        { label: '强制 OCR', value: 'ocr' },
                      ]}
                    />
                    <div style={{ fontSize: 11.5, color: '#a7aeb9', marginTop: 8, lineHeight: 1.8 }}>
                      自动：先读前 5 页判断有没有文本层，有就直接取文字（快），
                      只有扫描件才跑 OCR。文本型 PDF 上强制 OCR 只会更慢。
                    </div>

                    <div className="form-label" style={{ marginTop: 22 }}>
                      解析档位
                    </div>
                    <Segmented
                      value={parserCfg.tier}
                      onChange={(value) => patchParser({ tier: value })}
                      options={[
                        { label: 'flash 轻量', value: 'flash' },
                        { label: 'standard 高质量', value: 'standard' },
                      ]}
                    />
                    <div style={{ fontSize: 11.5, color: '#a7aeb9', marginTop: 8, lineHeight: 1.8 }}>
                      standard 启用视觉模型，表格和复杂版面更准，但更吃显存、更慢；<br />
                      flash 适合纯文本稿件和快速演示。
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginTop: 24,
                        paddingTop: 14,
                        borderTop: '1px solid var(--line)',
                      }}
                    >
                      <span style={{ fontSize: 11.5, color: '#a7aeb9' }}>
                        当前覆盖了 .env 默认：tier={parserCfg.env.tier} · ocr={parserCfg.env.ocr_mode}
                      </span>
                      <Button size="small" onClick={resetParser}>
                        恢复 .env 默认
                      </Button>
                    </div>
                  </div>
                ),
              },
            ]}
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
