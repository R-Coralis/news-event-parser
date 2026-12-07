import React from 'react'
import { App as AntApp, Dropdown } from 'antd'
import { ChevronDown, LogOut, Repeat, Settings, Shield } from 'lucide-react'

/**
 * 账号菜单。
 * 之前是一个没有文字、点了就退出的图标 —— 典型的破坏性操作误触。
 * 现在：头像即按钮 → 展开菜单 → 「退出登录」带文字、放在最后、红色，并且二次确认。
 */
export default function UserMenu({ user, onOpenAdmin, onSwitchAccount, onOpenSettings, collapsed }) {
  const { modal } = AntApp.useApp()
  const name = user?.display_name || user?.username || '用户'
  const isAdmin = user?.role === 'admin'

  const confirmLogout = () => {
    modal.confirm({
      title: '退出登录',
      content: '退出后需要重新输入用户名和密码。',
      okText: '退出',
      cancelText: '取消',
      okButtonProps: { danger: true },
      centered: true,
      onOk: () => {
        localStorage.removeItem('token')
        localStorage.removeItem('user')
        window.location.reload()
      },
    })
  }

  const items = [
    {
      key: 'info',
      disabled: true,
      label: (
        <div style={{ padding: '2px 0 4px', lineHeight: 1.5 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: '#0f1115' }}>{name}</div>
          <div style={{ fontSize: 11.5, color: '#a7aeb9' }}>
            {isAdmin ? '管理员' : '普通用户'} · {user?.username}
          </div>
        </div>
      ),
    },
    { type: 'divider' },
    ...(isAdmin
      ? [{ key: 'admin', icon: <Shield size={14} />, label: '管理员视图' }]
      : []),
    {
      key: 'settings',
      icon: <Settings size={14} />,
      label: '账号设置',
    },
    { key: 'switch', icon: <Repeat size={14} />, label: '切换账号' },
    { type: 'divider' },
    { key: 'logout', icon: <LogOut size={14} />, label: '退出登录', danger: true },
  ]

  const onClick = ({ key }) => {
    if (key === 'logout') confirmLogout()
    if (key === 'admin') onOpenAdmin?.()
    if (key === 'switch') onSwitchAccount?.()
    if (key === 'settings') onOpenSettings?.()
  }

  return (
    <Dropdown
      menu={{ items, onClick }}
      trigger={['click']}
      placement="topLeft"
      overlayStyle={{ minWidth: 210 }}
    >
      <button className="user-btn" type="button">
        <span className="avatar">{name.slice(0, 1).toUpperCase()}</span>
        {!collapsed && (
          <>
            <span className="user-name">{name}</span>
            <ChevronDown size={14} color="#a7aeb9" />
          </>
        )}
      </button>
    </Dropdown>
  )
}
