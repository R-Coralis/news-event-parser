import React, { useCallback, useEffect, useState } from 'react'
import { Button, Layout, Space, message } from 'antd'
import { LogoutOutlined, SafetyCertificateOutlined } from '@ant-design/icons'
import api from './api'
import { isActive } from './constants'
import LoginPage from './components/LoginPage'
import UploadPanel from './components/UploadPanel'
import QueryPanel from './components/QueryPanel'
import TaskListPanel from './components/TaskListPanel'
import TimelinePanel from './components/TimelinePanel'
import ReportPanel from './components/ReportPanel'
import AdminDrawer from './components/AdminDrawer'

// 主界面：上传 → 查询 → 任务列表 → 时间线 → 报告
export default function App() {
  const [user, setUser] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('user') || 'null')
    } catch {
      return null
    }
  })
  const [docs, setDocs] = useState([])
  const [tasks, setTasks] = useState([])
  const [selectedId, setSelectedId] = useState(null)
  const [task, setTask] = useState(null)
  const [events, setEvents] = useState([])
  const [report, setReport] = useState(null)
  const [adminOpen, setAdminOpen] = useState(false)

  const token = localStorage.getItem('token')

  const refreshDocs = useCallback(async () => {
    const { data } = await api.get('/documents')
    setDocs(data.items)
  }, [])

  const refreshTasks = useCallback(async () => {
    const { data } = await api.get('/tasks')
    setTasks(data.items)
  }, [])

  const loadTask = useCallback(async (id) => {
    const { data } = await api.get(`/tasks/${id}`)
    setTask(data)
    const ev = await api.get(`/tasks/${id}/events`)
    setEvents(ev.data.items)
    try {
      const rpt = await api.get(`/reports/by-task/${id}`)
      setReport(rpt.data)
    } catch {
      setReport(null)
    }
  }, [])

  useEffect(() => {
    if (!token) return
    refreshDocs()
    refreshTasks()
  }, [token, refreshDocs, refreshTasks])

  // 文档状态轮询：上传后不用手动刷新，解析完成会自己变
  useEffect(() => {
    if (!token) return undefined
    const timer = setInterval(refreshDocs, 2500)
    return () => clearInterval(timer)
  }, [token, refreshDocs])

  // 任务列表轮询
  useEffect(() => {
    if (!token) return undefined
    const timer = setInterval(refreshTasks, 4000)
    return () => clearInterval(timer)
  }, [token, refreshTasks])

  useEffect(() => {
    if (selectedId) loadTask(selectedId)
  }, [selectedId, loadTask])

  // 支持 ?task=12 直接打开某个任务，方便演示和分享
  useEffect(() => {
    const tid = new URLSearchParams(window.location.search).get('task')
    if (tid) setSelectedId(Number(tid))
  }, [])

  // 处理中的任务 2 秒查一次，到终态自动停
  useEffect(() => {
    if (!task || !isActive(task.status)) return undefined
    const timer = setInterval(() => loadTask(task.id), 2000)
    return () => clearInterval(timer)
  }, [task, loadTask])

  if (!token) {
    return (
      <LoginPage
        onSuccess={(nextUser) => {
          setUser(nextUser)
          window.location.reload()
        }}
      />
    )
  }

  const logout = () => {
    localStorage.removeItem('token')
    localStorage.removeItem('user')
    window.location.reload()
  }

  const onTaskCreated = (created) => {
    refreshTasks()
    setSelectedId(created.id)
  }

  const cancelTask = async (id) => {
    await api.post(`/tasks/${id}/cancel`)
    message.info('已请求取消')
    refreshTasks()
    if (id === selectedId) loadTask(id)
  }

  const retryTask = async (id) => {
    await api.post(`/tasks/${id}/retry`)
    message.info('已重新排队')
    refreshTasks()
    if (id === selectedId) loadTask(id)
  }

  const focusOnTask = (id) => {
    setSelectedId(id)
    const url = new URL(window.location.href)
    url.searchParams.set('task', id)
    window.history.replaceState({}, '', url)
    document.getElementById('detail-area')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const name = user?.display_name || user?.username || '用户'

  return (
    <Layout style={{ minHeight: '100vh', background: 'transparent' }}>
      <header className="app-header">
        <div className="brand">
          <span className="brand-mark">事</span>
          新闻事件智能解析
          <span className="brand-sub">Event Intelligence</span>
        </div>

        <div className="header-right">
          {user?.role === 'admin' && (
            <Button size="small" type="text" icon={<SafetyCertificateOutlined />} onClick={() => setAdminOpen(true)}>
              管理员
            </Button>
          )}
          <span className="user-chip">
            <span className="user-avatar">{name.slice(0, 1).toUpperCase()}</span>
            {name}
          </span>
          <Button size="small" type="text" icon={<LogoutOutlined />} onClick={logout} />
        </div>
      </header>

      <div className="app-body">
        <div className="grid-top">
          <UploadPanel docs={docs} onChanged={refreshDocs} />
          <QueryPanel docs={docs} onCreated={onTaskCreated} />
        </div>

        <div className="stack-gap">
          <TaskListPanel
            tasks={tasks}
            selectedId={selectedId}
            onSelect={focusOnTask}
            onCancel={cancelTask}
            onRetry={retryTask}
          />
        </div>

        <div className="grid-main stack-gap" id="detail-area">
          <TimelinePanel task={task} events={events} summary={task?.timeline_summary} />
          <ReportPanel
            task={task}
            report={report}
            onSaved={(data) => setReport((prev) => ({ ...prev, ...data }))}
          />
        </div>
      </div>

      <AdminDrawer open={adminOpen} onClose={() => setAdminOpen(false)} />
    </Layout>
  )
}
