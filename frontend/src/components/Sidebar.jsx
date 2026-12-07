import React from 'react'
import { Button, Popconfirm, Tooltip, message } from 'antd'
import {
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react'
import dayjs from 'dayjs'
import api from '../api'
import { docStatusOf, statusOf } from '../constants'
import UserMenu from './UserMenu'

// 按"今天/昨天/更早"分组，跟 Claude 的会话列表一个逻辑
function groupTasks(tasks) {
  const today = dayjs().format('YYYY-MM-DD')
  const yesterday = dayjs().subtract(1, 'day').format('YYYY-MM-DD')
  const buckets = { 今天: [], 昨天: [], 更早: [] }

  tasks.forEach((task) => {
    const day = (task.created_at || '').slice(0, 10)
    if (day === today) buckets.今天.push(task)
    else if (day === yesterday) buckets.昨天.push(task)
    else buckets.更早.push(task)
  })

  return Object.entries(buckets)
    .filter(([, items]) => items.length > 0)
    .map(([label, items]) => ({ label, items }))
}

export default function Sidebar({
  tasks,
  docs,
  selectedId,
  onSelect,
  onNew,
  collapsed,
  onToggle,
  user,
  onOpenAdmin,
  onSwitchAccount,
  onOpenSettings,
  onChanged,
}) {
  const groups = groupTasks(tasks)
  const parsing = docs.filter((d) => d.status === 'uploaded' || d.status === 'parsing').length

  const reparse = async (id, event) => {
    event.stopPropagation()
    await api.post(`/documents/${id}/reparse`)
    message.info('已重新排队解析')
    onChanged?.()
  }

  const remove = async (id) => {
    await api.delete(`/documents/${id}`)
    message.success('已删除')
    onChanged?.()
  }

  return (
    <aside className="sidebar">
      <div className="sb-top">
        <span className="brand-mark">事</span>
        {!collapsed && (
          <div className="brand-text">
            <div className="brand-name">新闻事件解析</div>
            <div className="brand-sub">Event Intelligence</div>
          </div>
        )}
        <Button
          type="text"
          size="small"
          className="sb-collapse"
          onClick={onToggle}
          icon={collapsed ? <PanelLeftOpen size={15} /> : <PanelLeftClose size={15} />}
        />
      </div>

      <div className="sb-new">
        <Tooltip title={collapsed ? '新建分析' : ''} placement="right">
          <Button type="primary" block icon={<Plus size={15} />} onClick={onNew}>
            {!collapsed && '新建分析'}
          </Button>
        </Tooltip>
      </div>

      <div className="sb-scroll">
        {groups.length === 0 && !collapsed && (
          <div className="sb-tip">还没有分析记录。点上方「新建分析」开始。</div>
        )}

        {tasks.length > 0 && !collapsed && (
          <div className="sb-group" style={{ paddingBottom: 2 }}>
            分析任务
            <span>{tasks.length}</span>
          </div>
        )}

        {groups.map((group) => (
          <div key={group.label}>
            <div className="sb-group">
              {group.label}
            </div>
            {group.items.map((task) => {
              const meta = statusOf(task.status)
              const tone = meta.active ? 'run' : meta.tone === 'ok' ? 'ok' : meta.tone === 'bad' ? 'bad' : ''
              return (
                <div
                  key={task.id}
                  className={`ti${task.id === selectedId ? ' active' : ''}`}
                  onClick={() => onSelect(task.id)}
                  title={task.query_text}
                >
                  <div className="ti-title">{task.query_text}</div>
                  {task.event_titles && (
                    <div className="ti-events" title={task.event_titles}>
                      {task.event_titles}
                    </div>
                  )}
                  <div className="ti-meta">
                    <i className={`dot ${tone}`} />
                    <span>{task.event_count || 0} 事件</span>
                    <span>·</span>
                    <span>{meta.text}</span>
                    <span className="ti-time">{task.created_at?.slice(5, 16)}</span>
                  </div>
                </div>
              )
            })}
          </div>
        ))}

        <div className="sb-group">
          资料库
          <button type="button" onClick={onNew}>
            <Upload size={11} />
            上传
          </button>
        </div>

        {docs.map((doc) => {
          const meta = docStatusOf(doc.status)
          return (
            <div className="doci" key={doc.id} title={`${doc.original_filename} · ${meta.text}`}>
              <i className={`dot ${doc.status === 'parsed' ? 'ok' : doc.status === 'failed' ? 'bad' : 'run'}`} />
              <span className="doci-name">{doc.original_filename}</span>
              <span className="doci-actions">
                <Tooltip title="重新解析">
                  <Button
                    type="text"
                    size="small"
                    icon={<RefreshCw size={12} />}
                    onClick={(event) => reparse(doc.id, event)}
                  />
                </Tooltip>
                <Popconfirm title="删除这篇文档？" onConfirm={() => remove(doc.id)}>
                  <Button type="text" size="small" icon={<Trash2 size={12} />} />
                </Popconfirm>
              </span>
            </div>
          )
        })}

        {docs.length === 0 && !collapsed && <div className="sb-tip">还没有文档</div>}
        {parsing > 0 && !collapsed && (
          <div className="sb-tip" style={{ color: '#2563eb' }}>
            {parsing} 篇正在解析…
          </div>
        )}
      </div>

      <div className="sb-foot">
        <UserMenu
          user={user}
          onOpenAdmin={onOpenAdmin}
          onSwitchAccount={onSwitchAccount}
          onOpenSettings={onOpenSettings}
          collapsed={collapsed}
        />
      </div>
    </aside>
  )
}
