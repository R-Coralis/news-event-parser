import React, { useEffect, useRef, useState } from 'react'
import { Button, Popover, Select, Switch, message } from 'antd'
import { ArrowUp, FileText, Paperclip, Plus } from 'lucide-react'
import api from '../api'

/**
 * 新建分析的输入区，摆在主区正中（agent 式）：
 * 一个大输入框 + 底部工具条（上传、文档、预测开关、发送），下面是几个快捷提示。
 * 上传完的文档直接进资料库，选中即用。
 */
export default function Composer({ docs, onCreated, onDocsChanged, compact }) {
  const [query, setQuery] = useState('')
  const [docIds, setDocIds] = useState([])
  const [forecast, setForecast] = useState(true)
  const [uploading, setUploading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const inputRef = useRef(null)
  const fileRef = useRef(null)

  const parsedDocs = docs.filter((d) => d.status === 'parsed')
  const busyDocs = docs.filter((d) => d.status === 'uploaded' || d.status === 'parsing')

  // 首次有可用文档时全选，少点一步
  useEffect(() => {
    if (parsedDocs.length > 0 && docIds.length === 0) {
      setDocIds(parsedDocs.map((doc) => doc.id))
    }
  }, [parsedDocs.length]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const upload = async (event) => {
    const files = Array.from(event.target.files || [])
    if (!files.length) return
    const form = new FormData()
    files.forEach((file) => form.append('files', file))
    setUploading(true)
    try {
      const { data } = await api.post('/documents', form)
      const count = data.documents?.length || 0
      message.success(`已上传 ${count} 个文件，正在后台解析`)
      if (data.errors?.length) message.warning(data.errors.join('；'))
      await onDocsChanged?.()
    } catch (error) {
      message.error(error.response?.data?.detail || '上传失败')
    } finally {
      setUploading(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const submit = async () => {
    if (!docIds.length) {
      message.warning('请先选择至少一篇已解析的文档')
      return
    }
    if (query.trim().length < 2) {
      message.warning('请描述要分析的事件')
      return
    }
    setSubmitting(true)
    try {
      const { data } = await api.post('/tasks', {
        query_text: query.trim(),
        doc_ids: docIds,
        include_forecast: forecast,
      })
      setQuery('')
      onCreated?.(data)
    } catch (error) {
      message.error(error.response?.data?.detail || '创建任务失败')
    } finally {
      setSubmitting(false)
    }
  }

  const picker = (
    <div style={{ width: 340 }}>
      <Select
        mode="multiple"
        style={{ width: '100%' }}
        placeholder="选择已解析的文档"
        value={docIds}
        onChange={setDocIds}
        optionFilterProp="label"
        maxTagCount="responsive"
        options={parsedDocs.map((doc) => ({ value: doc.id, label: doc.original_filename }))}
      />
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginTop: 10,
        }}
      >
        <span style={{ fontSize: 11.5, color: 'var(--ink-4)' }}>
          {busyDocs.length > 0 ? `${busyDocs.length} 篇正在解析` : `${parsedDocs.length} 篇可用`}
        </span>
        <Button
          size="small"
          icon={<Paperclip size={13} />}
          loading={uploading}
          onClick={() => fileRef.current?.click()}
        >
          上传 PDF
        </Button>
      </div>
    </div>
  )

  const suggestions = [
    '这起事件的起因、经过和处置结果是什么',
    '按时间顺序梳理主要事件',
    '各方分别是怎么表态的',
    '有哪些关键时间节点',
  ]

  return (
    <div className={`composer-wrap${compact ? ' compact' : ''}`}>
      <h1 className="composer-title">想分析哪起事件？</h1>
      <p className="composer-sub">上传新闻 PDF，描述你想知道什么，系统抽取事件并排成时间线。</p>

      <div className="composer">
        <textarea
          ref={inputRef}
          rows={3}
          value={query}
          placeholder="例如：这起电池召回事件的起因、经过和结果是什么？"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
        />

        <div className="composer-toolbar">
          <input
            ref={fileRef}
            type="file"
            accept=".pdf"
            multiple
            hidden
            onChange={upload}
          />

          <Popover
            content={picker}
            trigger="click"
            placement="topLeft"
            title={null}
          >
            <Button size="small" type="text" icon={<Plus size={15} />}>
              文档
              <span className="composer-count">{docIds.length}</span>
            </Button>
          </Popover>

          <span className="composer-switch">
            趋势预测
            <Switch size="small" checked={forecast} onChange={setForecast} />
          </span>

          <button
            type="button"
            className="composer-send"
            onClick={submit}
            disabled={submitting}
            title="开始分析（Enter）"
          >
            <ArrowUp size={17} />
          </button>
        </div>
      </div>

      <div className="suggestion-row">
        {suggestions.map((text) => (
          <button
            key={text}
            type="button"
            className="chip"
            onClick={() => {
              setQuery(text)
              inputRef.current?.focus()
            }}
          >
            {text}
          </button>
        ))}
      </div>

      {parsedDocs.length === 0 && (
        <div className="composer-empty">
          <FileText size={14} /> 还没有可用文档，点左下角「文档 → 上传 PDF」先传一份
        </div>
      )}
    </div>
  )
}
