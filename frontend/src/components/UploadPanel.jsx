import React, { useState } from 'react'
import {
  Button,
  Empty,
  List,
  Popconfirm,
  Space,
  Tag,
  Tooltip,
  Upload,
  message,
} from 'antd'
import { InboxOutlined, ReloadOutlined, DeleteOutlined } from '@ant-design/icons'
import api from '../api'
import { DOC_STATUS } from '../constants'

// 文件上传区：支持一次拖入多个 PDF，上传后由后台 worker 解析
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
      message.success(
        `已提交 ${ok} 个文件${reused ? `（其中 ${reused} 个命中缓存，秒出）` : ''}`,
      )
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

  return (
    <div className="panel">
      <div className="panel-title">文件上传区</div>

      <Upload.Dragger
        multiple
        accept=".pdf"
        fileList={fileList}
        beforeUpload={() => false}
        onChange={({ fileList: next }) => setFileList(next)}
        style={{ marginBottom: 12 }}
      >
        <p className="ant-upload-drag-icon">
          <InboxOutlined />
        </p>
        <p className="ant-upload-text">点击或拖入 PDF 文件</p>
        <p className="ant-upload-hint">一次最多 5 个，单个不超过 50MB</p>
      </Upload.Dragger>

      <Space style={{ marginBottom: 12 }}>
        <Button type="primary" onClick={upload} loading={uploading} disabled={!fileList.length}>
          开始上传（{fileList.length}）
        </Button>
        <Button onClick={() => setFileList([])} disabled={!fileList.length}>
          清空
        </Button>
      </Space>

      {docs.length === 0 ? (
        <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有文档" />
      ) : (
        <List
          size="small"
          dataSource={docs}
          style={{ maxHeight: 240, overflow: 'auto' }}
          renderItem={(doc) => {
            const meta = DOC_STATUS[doc.status] || { text: doc.status, color: 'default' }
            return (
              <List.Item
                actions={[
                  <Tooltip title="重新解析" key="re">
                    <Button
                      type="text"
                      size="small"
                      icon={<ReloadOutlined />}
                      onClick={() => reparse(doc.id)}
                    />
                  </Tooltip>,
                  <Popconfirm
                    key="del"
                    title="删除这篇文档及其解析结果？"
                    onConfirm={() => remove(doc.id)}
                  >
                    <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                  </Popconfirm>,
                ]}
              >
                <List.Item.Meta
                  title={
                    <Space size={6}>
                      <span style={{ fontSize: 13 }}>{doc.original_filename}</span>
                      <Tag color={meta.color}>{meta.text}</Tag>
                    </Space>
                  }
                  description={
                    <span style={{ fontSize: 12, color: '#8a94a6' }}>
                      {doc.status === 'parsed'
                        ? `${doc.page_count} 页 · ${doc.char_count} 字 · ${doc.parse_engine}`
                        : doc.parse_error || '等待解析'}
                    </span>
                  }
                />
              </List.Item>
            )
          }}
        />
      )}
    </div>
  )
}
