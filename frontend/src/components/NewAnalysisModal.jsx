import React, { useEffect, useState } from 'react'
import { Button, Input, Modal, Select, Switch, Upload, message } from 'antd'
import { ArrowRight, Inbox } from 'lucide-react'
import api from '../api'

/**
 * 新建分析：把"上传 + 选文档 + 提问"收进一个弹层。
 * 原来这三块常驻占满首屏，而它们其实每次分析只用一次。
 */
export default function NewAnalysisModal({ open, onClose, docs, onCreated, onDocsChanged }) {
  const [query, setQuery] = useState('')
  const [docIds, setDocIds] = useState([])
  const [forecast, setForecast] = useState(true)
  const [fileList, setFileList] = useState([])
  const [submitting, setSubmitting] = useState(false)
  const [uploading, setUploading] = useState(false)

  const parsedDocs = docs.filter((d) => d.status === 'parsed')
  const busy = docs.filter((d) => d.status === 'uploaded' || d.status === 'parsing')

  // 打开时默认全选已解析文档，少一步操作
  useEffect(() => {
    if (open && docIds.length === 0) setDocIds(parsedDocs.map((d) => d.id))
  }, [open, docs]) // eslint-disable-line react-hooks/exhaustive-deps

  const upload = async () => {
    if (!fileList.length) return
    const form = new FormData()
    fileList.forEach((file) => form.append('files', file.originFileObj || file))
    setUploading(true)
    try {
      const { data } = await api.post('/documents', form)
      const ok = data.documents?.length || 0
      message.success(`已提交 ${ok} 个文件，正在后台解析`)
      if (data.errors?.length) message.warning(data.errors.join('；'))
      setFileList([])
      onDocsChanged?.()
    } catch (error) {
      message.error(error.response?.data?.detail || '上传失败')
    } finally {
      setUploading(false)
    }
  }

  const submit = async () => {
    if (!docIds.length) {
      message.warning('请至少选择一篇已解析的文档')
      return
    }
    if (query.trim().length < 2) {
      message.warning('请输入要查询的事件')
      return
    }
    setSubmitting(true)
    try {
      const { data } = await api.post('/tasks', {
        query_text: query.trim(),
        doc_ids: docIds,
        include_forecast: forecast,
      })
      message.success('已创建分析任务')
      setQuery('')
      onCreated?.(data)
      onClose()
    } catch (error) {
      message.error(error.response?.data?.detail || '创建任务失败')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title="新建分析"
      width={640}
      centered
      destroyOnClose={false}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, color: '#a7aeb9' }}>
            {parsedDocs.length ? `已选 ${docIds.length} / ${parsedDocs.length} 篇` : '还没有可用文档'}
          </span>
          <div style={{ display: 'flex', gap: 8 }}>
            <Button onClick={onClose}>取消</Button>
            <Button type="primary" onClick={submit} loading={submitting} icon={<ArrowRight size={14} />}>
              开始分析
            </Button>
          </div>
        </div>
      }
    >
      <div style={{ paddingTop: 6 }}>
        <div className="form-label">文件上传区（PDF，可多选，至少支持 3 个）</div>
        <Upload.Dragger
          multiple
          accept=".pdf"
          fileList={fileList}
          beforeUpload={() => false}
          onChange={({ fileList: next }) => setFileList(next)}
          style={{ background: '#fcfcfd', borderRadius: 10 }}
        >
          <p style={{ margin: '4px 0 2px' }}>
            <Inbox size={20} color="#a7aeb9" />
          </p>
          <p style={{ fontSize: 12.5, color: '#4a5462', margin: 0 }}>点击或拖入 PDF</p>
          <p style={{ fontSize: 11, color: '#a7aeb9', margin: 0 }}>一次最多 5 个，单个不超过 50MB</p>
        </Upload.Dragger>

        {fileList.length > 0 && (
          <Button size="small" onClick={upload} loading={uploading} style={{ marginTop: 8 }}>
            上传 {fileList.length} 个文件
          </Button>
        )}

        {busy.length > 0 && (
          <div style={{ fontSize: 11.5, color: '#2563eb', marginTop: 8 }}>
            {busy.length} 篇正在解析，完成后会出现在下面的选择框里
          </div>
        )}

        <div className="form-label" style={{ marginTop: 18 }}>
          选择要分析的文档（仅已解析）
        </div>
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

        <div className="form-label" style={{ marginTop: 18 }}>
          查询事件区
        </div>
        <Input.TextArea
          rows={3}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="例如：这起事件的起因、经过和处置结果是什么？"
          style={{ resize: 'none' }}
        />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginTop: 14,
          }}
        >
          <span style={{ fontSize: 12, color: '#78828f' }}>生成趋势预测章节</span>
          <Switch size="small" checked={forecast} onChange={setForecast} />
        </div>
      </div>
    </Modal>
  )
}
