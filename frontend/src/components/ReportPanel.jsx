import React, { useEffect, useRef, useState } from 'react'
import { Alert, Button, Input, Segmented, message } from 'antd'
import { Download, Save } from 'lucide-react'
import api from '../api'
import { isActive, statusOf } from '../constants'

/**
 * 报告列：空间只有半屏，所以编辑与预览用切换而不是并排。
 * 默认看预览，点"编辑"才进 Markdown，避免一进来就是一屏代码。
 */
export default function ReportPanel({ task, report, onSaved }) {
  const [markdown, setMarkdown] = useState('')
  const [html, setHtml] = useState('')
  const [mode, setMode] = useState('preview')
  const [saving, setSaving] = useState(false)
  const [savedAt, setSavedAt] = useState('')
  const [dirty, setDirty] = useState(false)
  const timer = useRef(null)

  useEffect(() => {
    setMarkdown(report?.content_md || '')
    setHtml(report?.html || '')
    setSavedAt(report?.updated_at || '')
    setDirty(false)
    setMode('preview')
  }, [report?.id, report?.content_md, report?.html, report?.updated_at])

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

  if (isActive(task.status) || !report) {
    return (
      <div className="col">
        <div className="col-head">
          <span className="col-title">报告预览区</span>
        </div>
        <Alert
          type={isActive(task.status) ? 'info' : 'warning'}
          showIcon
          message={isActive(task.status) ? `处理中：${task.stage || statusOf(task.status).text}` : '该任务没有生成报告'}
          description={
            isActive(task.status)
              ? '报告生成后可以在这里查看、编辑并导出 DOCX。'
              : '通常是因为没有抽取到事件，可以换一种问法重新分析。'
          }
          style={{ borderRadius: 10 }}
        />
      </div>
    )
  }

  return (
    <div className="col">
      <div className="col-head">
        <span className="col-title">报告预览区</span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11, color: '#a7aeb9' }}>
            v{report.version}
            {dirty ? ' · 编辑中…' : savedAt ? ` · 已保存 ${savedAt.slice(11, 16)}` : ''}
          </span>
          <Button size="small" icon={<Save size={13} />} loading={saving} onClick={() => save(false)}>
            保存
          </Button>
          <Button size="small" type="primary" icon={<Download size={13} />} onClick={exportDocx}>
            导出
          </Button>
        </div>
      </div>

      <div style={{ marginBottom: 14 }}>
        <Segmented
          size="small"
          value={mode}
          onChange={setMode}
          options={[
            { label: '预览', value: 'preview' },
            { label: '编辑', value: 'edit' },
          ]}
        />
      </div>

      {mode === 'edit' ? (
        <div className="report-editor">
          <Input.TextArea
            value={markdown}
            onChange={(event) => onChange(event.target.value)}
            placeholder="报告正文（Markdown），停止输入 1.5 秒自动保存"
          />
        </div>
      ) : (
        <div className="report-preview" dangerouslySetInnerHTML={{ __html: html }} />
      )}
    </div>
  )
}
