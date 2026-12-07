import React, { useEffect, useRef, useState } from 'react'
import { Alert, Button, Empty, Input, Space, Tag, message } from 'antd'
import { CloudUploadOutlined, DownloadOutlined, SaveOutlined } from '@ant-design/icons'
import api from '../api'
import { isActive, statusOf } from '../constants'

// 报告预览区：左边改 Markdown，右边实时看效果；保存后服务端返回渲染结果
export default function ReportPanel({ task, report, onSaved }) {
  const [markdown, setMarkdown] = useState('')
  const [html, setHtml] = useState('')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState('')
  const timer = useRef(null)

  useEffect(() => {
    setMarkdown(report?.content_md || '')
    setHtml(report?.html || '')
    setSavedAt(report?.updated_at || '')
  }, [report?.id, report?.content_md, report?.html, report?.updated_at])

  if (!task) {
    return (
      <div className="panel">
        <div className="panel-title">报告预览区</div>
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="先在上方选择一个任务" />
      </div>
    )
  }

  if (isActive(task.status)) {
    return (
      <div className="panel">
        <div className="panel-title">报告预览区</div>
        <Alert type="info" showIcon message={`任务处理中：${task.stage || statusOf(task.status).text}`} />
      </div>
    )
  }

  if (!report) {
    return (
      <div className="panel">
        <div className="panel-title">报告预览区</div>
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="该任务还没有生成报告" />
      </div>
    )
  }

  const save = async (silent = false) => {
    setSaving(true)
    try {
      const { data } = await api.put(`/reports/${report.id}`, { content_md: markdown })
      setHtml(data.html)
      setSavedAt(data.updated_at)
      if (!silent) message.success(`已保存（版本 v${data.version}）`)
      onSaved?.(data)
    } catch (error) {
      message.error(error.response?.data?.detail || '保存失败')
    } finally {
      setSaving(false)
    }
  }

  // 停止输入 1.5 秒自动存草稿，避免手滑丢内容
  const onChange = (value) => {
    setMarkdown(value)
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
      message.success('已开始下载 DOCX')
    } catch (error) {
      message.error('导出失败')
    }
  }

  return (
    <div className="panel">
      <div className="panel-title">报告预览区</div>

      <Space style={{ marginBottom: 12 }} wrap>
        <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={() => save(false)}>
          保存
        </Button>
        <Button icon={<DownloadOutlined />} onClick={exportDocx}>
          导出 DOCX
        </Button>
        <Tag color="blue">版本 v{report.version}</Tag>
        <span style={{ fontSize: 12, color: '#8a94a6' }}>
          {savedAt ? `已保存 ${savedAt}` : '尚未保存'}
        </span>
      </Space>

      <div style={{ display: 'flex', gap: 16 }}>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, color: '#8a94a6', marginBottom: 6 }}>
            <CloudUploadOutlined /> 编辑区（Markdown，停止输入 1.5 秒自动保存）
          </div>
          <Input.TextArea
            value={markdown}
            onChange={(event) => onChange(event.target.value)}
            style={{ height: 520, fontFamily: 'Consolas, monospace', fontSize: 13 }}
          />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, color: '#8a94a6', marginBottom: 6 }}>
            预览区（保存后即时刷新）
          </div>
          <div className="report-preview" dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      </div>
    </div>
  )
}
