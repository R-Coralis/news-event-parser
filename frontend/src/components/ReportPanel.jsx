import React, { useEffect, useRef, useState } from 'react'
import { Alert, Button, Empty, Input, message } from 'antd'
import { DownloadOutlined, SaveOutlined } from '@ant-design/icons'
import api from '../api'
import { isActive, statusOf } from '../constants'

// 报告预览区：左边改 Markdown，右边即时看效果
export default function ReportPanel({ task, report, onSaved }) {
  const [markdown, setMarkdown] = useState('')
  const [html, setHtml] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState('')
  const [dirty, setDirty] = useState(false)
  const timer = useRef(null)

  useEffect(() => {
    setMarkdown(report?.content_md || '')
    setHtml(report?.html || '')
    setSavedAt(report?.updated_at || '')
    setDirty(false)
  }, [report?.id, report?.content_md, report?.html, report?.updated_at])

  if (!task) {
    return (
      <section className="panel">
        <div className="panel-head">
          <div className="panel-title">报告预览区</div>
        </div>
        <div className="panel-body">
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="先在上方选择一个任务" />
        </div>
      </section>
    )
  }

  if (isActive(task.status)) {
    return (
      <section className="panel">
        <div className="panel-head">
          <div className="panel-title">报告预览区</div>
        </div>
        <div className="panel-body">
          <Alert
            type="info"
            showIcon
            message={`处理中：${task.stage || statusOf(task.status).text}`}
            description="报告生成后可以在此在线编辑并导出 DOCX。"
            style={{ borderRadius: 10 }}
          />
        </div>
      </section>
    )
  }

  if (!report) {
    return (
      <section className="panel">
        <div className="panel-head">
          <div className="panel-title">报告预览区</div>
        </div>
        <div className="panel-body">
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该任务还没有生成报告" />
        </div>
      </section>
    )
  }

  const save = async (silent = false) => {
    setSaving(true)
    try {
      const { data } = await api.put(`/reports/${report.id}`, { content_md: markdown })
      setHtml(data.html)
      setSavedAt(data.updated_at)
      setDirty(false)
      if (!silent) message.success('已保存')
      onSaved?.(data)
    } catch (error) {
      message.error(error.response?.data?.detail || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  // 停止输入 1.5 秒自动存草稿
  const onChange = (value) => {
    setMarkdown(value)
    setDirty(true)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => save(true), 1500)
  }

  const exportDocx = async () => {
    try {
      const response = await api.get(`/reports/${report.id}/export`, { responseType: 'blob' })
      const url = URL.createObjectURL(response.data)
      const link = document.createElement('a')
      link.href = url
      link.download = `${report.title}.docx`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      message.success('已开始下载')
    } catch (error) {
      message.error('导出失败')
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title">
          报告预览区
          <span className="panel-badge">v{report.version}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11, color: '#9aa2ad' }}>
            {dirty ? '编辑中…' : savedAt ? `已保存 ${savedAt.slice(11, 16)}` : '未保存'}
          </span>
          <Button size="small" icon={<SaveOutlined />} loading={saving} onClick={() => save(false)}>
            保存
          </Button>
          <Button size="small" type="primary" icon={<DownloadOutlined />} onClick={exportDocx}>
            导出 DOCX
          </Button>
        </div>
      </div>

      <div className="panel-body" style={{ overflow: 'hidden' }}>
        <div className="report-split">
          <div className="report-pane report-editor">
            <div className="pane-label">
              <span>编辑区 · Markdown</span>
              <span>停止输入 1.5 秒自动保存</span>
            </div>
            <Input.TextArea value={markdown} onChange={(event) => onChange(event.target.value)} />
          </div>

          <div className="report-pane">
            <div className="pane-label">
              <span>预览区</span>
              <span>保存后即时刷新</span>
            </div>
            <div className="report-preview" dangerouslySetInnerHTML={{ __html: html }} />
          </div>
        </div>
      </div>
    </section>
  )
}
