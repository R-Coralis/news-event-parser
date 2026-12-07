import React from 'react'
import ReactDOM from 'react-dom/client'
import { ConfigProvider, App as AntApp } from 'antd'
import zhCN from 'antd/locale/zh_CN'
import App from './App'
import './styles.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <ConfigProvider
    locale={zhCN}
    theme={{
      token: {
        colorPrimary: '#2563eb',
        colorInfo: '#2563eb',
        colorText: '#111418',
        colorTextSecondary: '#6b7480',
        colorTextTertiary: '#9aa2ad',
        colorBorder: '#e4e7ec',
        colorBorderSecondary: '#ebedf0',
        colorBgContainer: '#ffffff',
        borderRadius: 10,
        borderRadiusLG: 12,
        controlHeight: 34,
        fontSize: 13.5,
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        boxShadow: 'none',
        boxShadowSecondary: '0 8px 24px rgba(16,24,40,0.08)',
        wireframe: false,
      },
      components: {
        Button: { primaryShadow: 'none', defaultShadow: 'none' },
        Table: { headerBg: 'transparent', rowHoverBg: '#fafbfc' },
        Segmented: { itemSelectedBg: '#ffffff' },
        Drawer: { paddingLG: 24 },
      },
    }}
  >
    <AntApp>
      <App />
    </AntApp>
  </ConfigProvider>,
)
