import React, { useState } from 'react'
import { Button, Empty, Popconfirm, Tooltip, Upload, message } from 'antd'
import { DeleteOutlined, InboxOutlined, ReloadOutlined } from '@ant-design/icons'
import api from '../api'
import { docStatusOf, pillClass } from '../constants'

// 文件上传区：拖入 PDF，后台自动解析；状态由 App 定时刷新，无需手动刷新页面
export default function UploadPanel({ docs, onChanged }) {
  const [fileList, setFileList] = useState([])
  const [uploading, setUploading] = useState(false)

  const upload = async () => {
    if (!fileList.length) {
      message.warning('请先选择 PDF 文件')
      return
    }
    const form = new FormData()
    fileList.forEach((file) => form.append('files', file.originFileObj || file))

    setUploading(true)
    try {
      const { data } = await api.post('/documents', form)
      const ok = data.documents?.length || 0
      const reused = data.documents?.filter((d) => d.reused).length || 0
      message.success(`已提交 ${ok} 个文件${reused ? `，其中 ${reused} 个命中缓存` : ''}`)
      if (data.errors?.length) message.warning(data.errors.join('；'))
      setFileList([])
      onChanged?.()
    } catch (error) {
      message.error(error.response?.data?.detail || '上传失败')
    } finally {
      setUploading(false)
    }
  }

  const reparse = async (id) => {
    await api.post(`/documents/${id}/reparse`)
    message.info('已重新排队解析')
    onChanged?.()
  }

  const remove = async (id) => {
    await api.delete(`/documents/${id}`)
    message.success('已删除')
    onChanged?.()
  }

  const parsing = docs.filter((d) => d.status === 'uploaded' || d.status === 'parsing').length

  return (
    <section className="panel">
      <div className="panel-head">
        <div className="panel-title">
          文件上传区
          {docs.length > 0 && <span className="panel-badge">{docs.length}</span>}
        </div>
        {parsing > 0 && <span className={pillClass('run')}>解析中 {parsing}</span>}
      </div>

      <div className="panel-body">
        <Upload.Dragger
          multiple
          accept=".pdf"
          fileList={fileList}
          beforeUpload={() => false}
          onChange={({ fileList: next }) => setFileList(next)}
          className="dropzone"
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">点击或拖入 PDF</p>
          <p className="ant-upload-hint">一次最多 5 个 · 单个不超过 50MB</p>
        </Upload.Dragger>

        <div style={{ marginTop: 14 }}>
          {docs.length === 0 ? (
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有文档" />
          ) : (
            docs.map((doc) => {
              const meta = docStatusOf(doc.status)
              const busy = doc.status === 'uploaded' || doc.status === 'parsing'
              return (
                <div className="doc-row" key={doc.id}>
                  <div className="doc-main">
                    <div className="doc-name" title={doc.original_filename}>
                      {doc.original_filename}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 3 }}>
                      <span className={pillClass(meta.tone)}>{meta.text}</span>
                      <span className="doc-meta">
                        {doc.status === 'parsed'
                          ? `${doc.page_count} 页 · ${doc.char_count} 字 · ${doc.parse_engine}`
                          : doc.parse_error || (busy ? '正在解析…' : '等待调度')}
                      </span>
                    </div>
                    {busy && (
                      <div className="mini-progress">
                        <i />
                      </div>
                    )}
                  </div>

                  <div className="doc-actions">
                    <Tooltip title="重新解析">
                      <Button type="text" size="small" icon={<ReloadOutlined />} onClick={() => reparse(doc.id)} />
                    </Tooltip>
                    <Popconfirm title="删除这篇文档及其解析结果？" onConfirm={() => remove(doc.id)}>
                      <Button type="text" size="small" icon={<DeleteOutlined />} />
                    </Popconfirm>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      <div className="panel-foot">
        {fileList.length ? (
          <div style={{ display: 'flex', gap: 8 }}>
            <Button type="primary" onClick={upload} loading={uploading} block>
              开始上传（{fileList.length}）
            </Button>
            <Button onClick={() => setFileList([])}>清空</Button>
          </div>
        ) : (
          <div style={{ textAlign: 'center', fontSize: 11.5, color: '#9aa2ad' }}>
            拖入或点击上方虚线区域选择文件
          </div>
        )}
      </div>
    </section>
  )
}
