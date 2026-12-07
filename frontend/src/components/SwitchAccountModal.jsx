import React, { useState } from 'react'
import { Button, Form, Input, Modal, message } from 'antd'
import { LogIn } from 'lucide-react'
import api from '../api'

/**
 * 切换账号：不用先退出再登录。
 * 直接在这里输另一组账号密码，成功后替换令牌并重载页面
 * （重载是为了把上一个账号的任务、文档等内存状态全部清掉，避免串号）。
 */
export default function SwitchAccountModal({ open, onClose, currentUser }) {
  const [form] = Form.useForm()
  const [loading, setLoading] = useState(false)
  const current = currentUser?.display_name || currentUser?.username || '当前账号'

  const submit = async (values) => {
    setLoading(true)
    try {
      const { data } = await api.post('/auth/login', {
        username: values.username,
        password: values.password,
      })
      localStorage.setItem('token', data.token)
      localStorage.setItem('user', JSON.stringify(data.user))
      message.success(`已切换为 ${data.user.display_name || data.user.username}`)
      window.location.href = '/'
    } catch (error) {
      message.error(error.response?.data?.detail || '用户名或密码错误')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal
      open={open}
      onCancel={onClose}
      title="切换账号"
      width={400}
      centered
      footer={null}
      destroyOnHidden
    >
      <div style={{ fontSize: 12, color: '#78828f', marginBottom: 16 }}>
        当前登录：<b style={{ color: '#0f1115' }}>{current}</b>
        <br />
        输入另一组账号密码即可直接切换，无需先退出。
      </div>

      <Form form={form} layout="vertical" onFinish={submit} requiredMark={false}>
        <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
          <Input placeholder="另一个账号的用户名" autoComplete="username" />
        </Form.Item>
        <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
          <Input.Password placeholder="密码" autoComplete="current-password" />
        </Form.Item>
        <Button type="primary" htmlType="submit" block loading={loading} icon={<LogIn size={14} />}>
          切换
        </Button>
      </Form>
    </Modal>
  )
}
