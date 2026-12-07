import React, { useCallback, useEffect, useState } from 'react'
import { Button, Tooltip, message } from 'antd'
import { MessageSquarePlus, RotateCcw, X } from 'lucide-react'
import api from './api'
import { isActive, pillClass, statusOf } from './constants'
import Sidebar from './components/Sidebar'
import NewAnalysisModal from './components/NewAnalysisModal'
import TimelinePanel from './components/TimelinePanel'
import ReportPanel from './components/ReportPanel'
import AdminDrawer from './components/AdminDrawer'
import LoginPage from './components/LoginPage'
import SwitchAccountModal from './components/SwitchAccountModal'
import SettingsModal from './components/SettingsModal'

/**
 * 布局：左侧会话历史 + 右侧工作区。
 * 交互参考 Claude / Cursor：一次分析 = 一个会话，历史常驻左栏，
 * 上传与提问收进「新建分析」，主区只呈现当前这一次的结果。
 */
export default function App() {
  const [user] = useState(() => {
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
  const [modalOpen, setModalOpen] = useState(false)
  const [adminOpen, setAdminOpen] = useState(false)
  const [switchOpen, setSwitchOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('sb') === '1')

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

  // 文档状态轮询：上传后不用手动刷新
  useEffect(() => {
    if (!token) return undefined
    const timer = setInterval(refreshDocs, 2500)
    return () => clearInterval(timer)
  }, [token, refreshDocs])

  useEffect(() => {
    if (!token) return undefined
    const timer = setInterval(refreshTasks, 4000)
    return () => clearInterval(timer)
  }, [token, refreshTasks])

  // 支持 ?task=12 直接打开某个任务；?settings=1 直接打开账号设置
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const tid = params.get('task')
    if (tid) setSelectedId(Number(tid))
    if (params.get('settings') === '1') setSettingsOpen(true)
  }, [])

  useEffect(() => {
    if (selectedId) loadTask(selectedId)
  }, [selectedId, loadTask])

  useEffect(() => {
    if (!task || !isActive(task.status)) return undefined
    const timer = setInterval(() => loadTask(task.id), 2000)
    return () => clearInterval(timer)
  }, [task, loadTask])

  if (!token) {
    return <LoginPage onSuccess={() => window.location.reload()} />
  }

  const toggleSidebar = () => {
    setCollapsed((prev) => {
      localStorage.setItem('sb', prev ? '0' : '1')
      return !prev
    })
  }

  const selectTask = (id) => {
    setSelectedId(id)
    const url = new URL(window.location.href)
    url.searchParams.set('task', id)
    window.history.replaceState({}, '', url)
  }

  const onCreated = (created) => {
    refreshTasks()
    selectTask(created.id)
  }

  const cancelTask = async () => {
    await api.post(`/tasks/${task.id}/cancel`)
    message.info('已请求取消')
    loadTask(task.id)
  }

  const retryTask = async () => {
    await api.post(`/tasks/${task.id}/retry`)
    message.info('已重新排队')
    loadTask(task.id)
  }

  const meta = task ? statusOf(task.status) : null
  const canCancel = task && isActive(task.status)
  const canRetry = task && (task.status === 'failed' || task.status === 'cancelled')

  return (
    <div className={`shell${collapsed ? ' collapsed' : ''}`}>
      <Sidebar
        tasks={tasks}
        docs={docs}
        selectedId={selectedId}
        onSelect={selectTask}
        onNew={() => setModalOpen(true)}
        collapsed={collapsed}
        onToggle={toggleSidebar}
        user={user}
        onOpenAdmin={() => setAdminOpen(true)}
        onSwitchAccount={() => setSwitchOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onChanged={() => {
          refreshDocs()
          refreshTasks()
        }}
      />

      <main className="main">
        {task ? (
          <>
            <div className="taskbar">
              <div className="taskbar-main">
                <h1 title={task.query_text}>{task.query_text}</h1>
                <div className="taskbar-meta">
                  <span className={pillClass(meta.tone)}>{meta.text}</span>
                  <span>{task.event_count || 0} 个事件</span>
                  <span>·</span>
                  <span>{task.documents?.length || 0} 篇材料</span>
                  <span>·</span>
                  <span>{task.created_at?.slice(0, 16)}</span>
                  {isActive(task.status) && task.stage && (
                    <>
                      <span>·</span>
                      <span style={{ color: '#2563eb' }}>{task.stage}</span>
                    </>
                  )}
                </div>
              </div>

              <div className="taskbar-actions">
                {canRetry && (
                  <Button size="small" icon={<RotateCcw size={13} />} onClick={retryTask}>
                    重试
                  </Button>
                )}
                {canCancel && (
                  <Button size="small" danger icon={<X size={13} />} onClick={cancelTask}>
                    取消
                  </Button>
                )}
                <Tooltip title="新建分析">
                  <Button size="small" icon={<MessageSquarePlus size={14} />} onClick={() => setModalOpen(true)} />
                </Tooltip>
              </div>
            </div>

            <div className="work">
              <TimelinePanel task={task} events={events} summary={task?.timeline_summary} />
              <ReportPanel
                task={task}
                report={report}
                onSaved={(data) => setReport((prev) => ({ ...prev, ...data }))}
              />
            </div>
          </>
        ) : (
          <div className="hero">
            <div className="hero-inner">
              <div className="hero-icon">
                <MessageSquarePlus size={20} />
              </div>
              <h2>从一个问题开始</h2>
              <p>
                上传新闻 PDF，提问「这起事件的起因、经过和处置结果是什么」，
                系统会抽取事件、排出时间线，并生成可编辑的报告。
              </p>
              <Button type="primary" icon={<MessageSquarePlus size={15} />} onClick={() => setModalOpen(true)}>
                新建分析
              </Button>
            </div>
          </div>
        )}
      </main>

      <NewAnalysisModal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        docs={docs}
        onCreated={onCreated}
        onDocsChanged={refreshDocs}
      />
      <AdminDrawer open={adminOpen} onClose={() => setAdminOpen(false)} />
      <SwitchAccountModal open={switchOpen} onClose={() => setSwitchOpen(false)} currentUser={user} />
      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  )
}
