import React, { useEffect, useRef, useState } from 'react'
import { Button, Popover, Switch, message } from 'antd'
import { ArrowUp, FileText, Plus, X } from 'lucide-react'
import api from '../api'

/**
 * 新建分析的输入区（agent 式）：
 *   标题 + 一个带附件卡片的大输入框 + 工具条 + 快捷提示。
 * 「+」直接展开资料库里的文档勾选，不再套一层下拉；
 * 选中后显示为输入框内的卡片，跟 DeepSeek/WorkBuddy 的附件一样。
 * 上传入口统一放在左侧资料库的「上传」，这里只做跳转。
 */
export default function Composer({ docs, onCreated, onUpload }) {
  const [query, setQuery] = useState('')
  const [docIds, setDocIds] = useState([])
  const [forecast, setForecast] = useState(true)
  const [picking, setPicking] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const inputRef = useRef(null)

  const parsedDocs = docs.filter((d) => d.status === 'parsed')
  const selected = docs.filter((doc) => docIds.includes(doc.id))

  // 首次有可用文档时全选，少点一步
  useEffect(() => {
    if (parsedDocs.length > 0 && docIds.length === 0) {
      setDocIds(parsedDocs.map((doc) => doc.id))
    }
  }, [parsedDocs.length]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  const toggleDoc = (id) => {
    setDocIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]))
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
    <div className="doc-picker">
      {parsedDocs.length === 0 ? (
        <div className="doc-picker-empty">
          还没有已解析的文档
          <button type="button" onClick={onUpload}>
            去上传
          </button>
        </div>
      ) : (
        <>
          <div className="doc-picker-list">
            {parsedDocs.map((doc) => {
              const on = docIds.includes(doc.id)
              return (
                <div
                  className={`doc-pick${on ? ' on' : ''}`}
                  key={doc.id}
                  onClick={() => toggleDoc(doc.id)}
                  role="checkbox"
                  aria-checked={on}
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      toggleDoc(doc.id)
                    }
                  }}
                >
                  <span className="doc-pick-check">{on ? '✓' : ''}</span>
                  <span className="doc-pick-name" title={doc.original_filename}>
                    {doc.original_filename}
                  </span>
                  <span className="doc-pick-meta">{doc.page_count} 页</span>
                </div>
              )
            })}
          </div>
          <div className="doc-picker-foot">
            <button type="button" onClick={onUpload}>
              上传新文档（左侧资料库）
            </button>
          </div>
        </>
      )}
    </div>
  )

  const suggestions = [
    '这起事件的起因、经过和处置结果是什么',
    '按时间顺序梳理主要事件',
    '各方分别是怎么表态的',
    '有哪些关键时间节点',
  ]

  return (
    <div className="composer-wrap">
      <h1 className="composer-title">想分析哪起事件？</h1>
      <p className="composer-sub">上传新闻 PDF，描述你想知道什么，系统抽取事件并排成时间线。</p>

      <div className="composer">
        {selected.length > 0 && (
          <div className="attach-row">
            {selected.map((doc) => (
              <div className="attach-card" key={doc.id}>
                <span className="attach-icon">
                  <FileText size={15} />
                </span>
                <span className="attach-main">
                  <span className="attach-name" title={doc.original_filename}>
                    {doc.original_filename}
                  </span>
                  <span className="attach-meta">
                    PDF · {doc.page_count} 页 · {Math.max(1, Math.round(doc.char_count / 1000))}k 字
                  </span>
                </span>
                <button type="button" className="attach-x" title="移除" onClick={() => toggleDoc(doc.id)}>
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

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
          <Popover
            content={picker}
            trigger="click"
            placement="bottomLeft"
            open={picking}
            onOpenChange={setPicking}
            arrow={false}
            styles={{ body: { padding: 0 } }}
          >
            <Button size="small" type="text" icon={<Plus size={16} />} className="composer-plus">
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
    </div>
  )
}
