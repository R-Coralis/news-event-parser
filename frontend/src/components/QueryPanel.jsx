import React, { useState } from 'react'
import { Button, Input, Select, Switch, Tooltip, message } from 'antd'
import { ArrowRightOutlined } from '@ant-design/icons'
import api from '../api'

// 查询事件区：选文档 + 提问 → 生成一个分析任务
export default function QueryPanel({ docs, onCreated }) {
  const [query, setQuery] = useState('')
  const [docIds, setDocIds] = useState([])
  const [forecast, setForecast] = useState(true)
  const [loading, setLoading] = useState(false)

  const parsedDocs = docs.filter((d) => d.status === 'parsed')

  const submit = async () => {
    if (!docIds.length) {
      message.warning('请至少选择一篇已解析的文档')
      return
    }
    if (query.trim().length < 2) {
      message.warning('请输入要查询的事件')
      return
    }
    setLoading(true)
    try {
      const { data } = await api.post('/tasks', {
        query_text: query.trim(),
        doc_ids: docIds,
        include_forecast: forecast,
      })
      message.success('已创建分析任务')
      onCreated?.(data)
      setQuery('')
    } catch (error) {
      message.error(error.response?.data?.detail || '创建任务失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title">查询事件区</div>
        <span className="panel-badge">{parsedDocs.length} 篇可用</span>
      </div>

      <div className="panel-body">
        <Select
          mode="multiple"
          placeholder="选择要从哪些文档中抽取事件"
          style={{ width: '100%', marginBottom: 12 }}
          value={docIds}
          onChange={setDocIds}
          optionFilterProp="label"
          maxTagCount="responsive"
          options={parsedDocs.map((doc) => ({ value: doc.id, label: doc.original_filename }))}
        />

        <Input.TextArea
          rows={4}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="例如：这起事件的起因、经过和处置结果是什么？"
          onPressEnter={(event) => {
            if (!event.shiftKey) {
              event.preventDefault()
              submit()
            }
          }}
          style={{ marginBottom: 12, resize: 'none' }}
        />

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Tooltip title="在报告里额外写一章「影响评估与未来趋势预测」">
            <span style={{ fontSize: 12, color: '#6b7480' }}>生成趋势预测章节</span>
          </Tooltip>
          <Switch size="small" checked={forecast} onChange={setForecast} />
        </div>
      </div>

      <div className="panel-foot">
        <Button
          type="primary"
          block
          icon={<ArrowRightOutlined />}
          loading={loading}
          onClick={submit}
          disabled={!parsedDocs.length}
        >
          {parsedDocs.length ? '开始分析' : '请先上传并等待解析完成'}
        </Button>
      </div>
    </section>
  )
}
