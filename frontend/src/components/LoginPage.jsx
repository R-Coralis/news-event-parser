import React, { useState } from 'react'
import { Button, Form, Input, Segmented, message } from 'antd'
import api from '../api'

// 登录 / 注册
export default function LoginPage({ onSuccess }) {
  const [mode, setMode] = useState('login')
  const [loading, setLoading] = useState(false)

  const submit = async (values) => {
    setLoading(true)
    try {
      const url = mode === 'login' ? '/auth/login' : '/auth/register'
      const payload =
        mode === 'login'
          ? { username: values.username, password: values.password }
          : {
              username: values.username,
              password: values.password,
              display_name: values.display_name || values.username,
            }
      const { data } = await api.post(url, payload)
      localStorage.setItem('token', data.token)
      localStorage.setItem('user', JSON.stringify(data.user))
      message.success(mode === 'login' ? '登录成功' : '注册成功')
      onSuccess(data.user)
    } catch (error) {
      message.error(error.response?.data?.detail || '操作失败，请重试')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="login-wrap">
      <div className="login-card">
        <div className="login-mark">事</div>
        <div className="login-title">新闻事件智能解析</div>
        <div className="login-sub">上传新闻 PDF，自动抽取事件、生成时间线与分析报告。</div>

        <Segmented
          block
          value={mode}
          onChange={setMode}
          options={[
            { label: '登录', value: 'login' },
            { label: '注册', value: 'register' },
          ]}
          style={{ marginBottom: 20 }}
        />

        <Form layout="vertical" onFinish={submit} requiredMark={false}>
          <Form.Item name="username" label="用户名" rules={[{ required: true, message: '请输入用户名' }]}>
            <Input placeholder="至少 3 个字符" autoComplete="username" />
          </Form.Item>

          {mode === 'register' && (
            <Form.Item name="display_name" label="显示名称">
              <Input placeholder="可留空" />
            </Form.Item>
          )}

          <Form.Item name="password" label="密码" rules={[{ required: true, message: '请输入密码' }]}>
            <Input.Password placeholder="至少 6 位" autoComplete="current-password" />
          </Form.Item>

          <Button type="primary" htmlType="submit" block loading={loading} style={{ height: 38, marginTop: 4 }}>
            {mode === 'login' ? '登录' : '注册并登录'}
          </Button>
        </Form>

        <div style={{ marginTop: 18, fontSize: 11.5, color: '#9aa2ad', textAlign: 'center' }}>
          首次使用请先注册；管理员账号由 scripts/init_db.py 创建
        </div>
      </div>
    </div>
  )
}
