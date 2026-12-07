import React, { useCallback, useEffect, useState } from 'react'
import { Button, Col, Layout, Row, Space, Tag, message } from 'antd'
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

// 主界面：上传区 + 查询区 + 任务列表 + 时间线 + 报告，五个区域同屏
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

  // 首屏与登录后加载
  useEffect(() => {
    if (!token) return
    refreshDocs()
    refreshTasks()
  }, [token, refreshDocs, refreshTasks])

  // 任务列表每 5 秒刷新一次
  useEffect(() => {
    if (!token) return undefined
    const timer = setInterval(refreshTasks, 5000)
    return () => clearInterval(timer)
  }, [token, refreshTasks])

  // 选中任务时加载详情
  useEffect(() => {
    if (selectedId) loadTask(selectedId)
  }, [selectedId, loadTask])

  // 处理中的任务每 2 秒查一次进度，到终态自动停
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

  return (
    <Layout style={{ minHeight: '100vh', background: '#f5f7fa' }}>
      <div className="app-header">
        <div className="app-title">
          新闻事件<span>智能解析</span>系统
        </div>
        <Space>
          {user?.role === 'admin' && (
            <Button size="small" icon={<SafetyCertificateOutlined />} onClick={() => setAdminOpen(true)}>
              管理员
            </Button>
          )}
          <Tag>{user?.display_name || user?.username}</Tag>
          <Button size="small" icon={<LogoutOutlined />} onClick={logout}>
            退出
          </Button>
        </Space>
      </div>

      <div className="app-body">
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={9}>
            <UploadPanel docs={docs} onChanged={() => { refreshDocs(); refreshTasks() }} />
          </Col>
          <Col xs={24} xl={15}>
            <QueryPanel docs={docs} onCreated={onTaskCreated} />
          </Col>
        </Row>

        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
          <Col span={24}>
            <TaskListPanel
              tasks={tasks}
              selectedId={selectedId}
              onSelect={setSelectedId}
              onCancel={cancelTask}
              onRetry={retryTask}
            />
          </Col>
        </Row>

        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
          <Col xs={24} xl={10}>
            <TimelinePanel task={task} events={events} summary={task?.timeline_summary} />
          </Col>
          <Col xs={24} xl={14}>
            <ReportPanel
              task={task}
              report={report}
              onSaved={(data) => setReport((prev) => ({ ...prev, ...data }))}
            />
          </Col>
        </Row>
      </div>

      <AdminDrawer open={adminOpen} onClose={() => setAdminOpen(false)} />
    </Layout>
  )
}
