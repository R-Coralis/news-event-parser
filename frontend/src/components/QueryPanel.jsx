import React, { useState } from 'react'
import { Button, Input, Select, Space, Switch, Tooltip, message } from 'antd'
import { SearchOutlined } from '@ant-design/icons'
import api from '../api'

// 查询事件区：选文档 + 输入问题，提交后生成一个"分析任务"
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
      message.success('分析任务已创建，正在后台处理')
      onCreated?.(data)
      setQuery('')
    } catch (error) {
      message.error(error.response?.data?.detail || '创建任务失败')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="panel">
      <div className="panel-title">查询事件区</div>

      <Select
        mode="multiple"
        placeholder="选择要从哪些文档中抽取事件（已解析的才能选）"
        style={{ width: '100%', marginBottom: 10 }}
        value={docIds}
        onChange={setDocIds}
        optionFilterProp="label"
        options={parsedDocs.map((doc) => ({
          value: doc.id,
          label: doc.original_filename,
        }))}
      />

      <Input.TextArea
        rows={3}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder="例如：这起电池召回事件的起因、经过和结果是什么？"
        onPressEnter={(event) => {
          if (!event.shiftKey) {
            event.preventDefault()
            submit()
          }
        }}
        style={{ marginBottom: 10 }}
      />

      <Space style={{ marginBottom: 8 }}>
        <Tooltip title={'生成报告时额外写一章「未来趋势预测」'}>
          <span style={{ fontSize: 12, color: '#5b6472' }}>含趋势预测</span>
        </Tooltip>
        <Switch size="small" checked={forecast} onChange={setForecast} />
      </Space>

      <Button
        type="primary"
        block
        icon={<SearchOutlined />}
        loading={loading}
        onClick={submit}
        disabled={!parsedDocs.length}
      >
        开始分析
      </Button>

      {!parsedDocs.length && (
        <div style={{ marginTop: 8, fontSize: 12, color: '#8a94a6' }}>
          先在上方上传 PDF 并等待解析完成。
        </div>
      )}
    </div>
  )
}
