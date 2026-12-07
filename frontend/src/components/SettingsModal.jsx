import React from 'react'
import { Button, Modal, Segmented } from 'antd'
import { Check } from 'lucide-react'
import { useTheme } from '../theme'

/** 账号设置：目前只放外观偏好，后续可扩账号信息、快捷键等 */
export default function SettingsModal({ open, onClose }) {
  const { pref, setPref, themes, sizes } = useTheme()

  const preview = (key) => {
    if (key === 'glass') {
      return 'linear-gradient(135deg, #e8f0ff 0%, #f6f0ff 40%, #eefaf4 100%)'
    }
    if (key === 'dark') {
      return 'linear-gradient(135deg, #1b1f26 0%, #0f1115 100%)'
    }
    return 'linear-gradient(135deg, #ffffff 0%, #f4f6f9 100%)'
  }

  return (
    <Modal open={open} onCancel={onClose} title="账号设置" width={480} centered footer={null}>
      <div className="form-label" style={{ marginTop: 4 }}>
        界面风格
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, marginBottom: 22 }}>
        {Object.entries(themes).map(([key, item]) => {
          const active = pref.theme === key
          return (
            <button
              key={key}
              type="button"
              onClick={() => setPref({ theme: key })}
              className={`theme-card${active ? ' active' : ''}`}
            >
              <span className="theme-swatch" style={{ background: preview(key) }}>
                {active && (
                  <span className="theme-check">
                    <Check size={12} />
                  </span>
                )}
              </span>
              <span className="theme-name">{item.name}</span>
              <span className="theme-desc">{item.desc}</span>
            </button>
          )
        })}
      </div>

      <div className="form-label">字号</div>
      <Segmented
        block
        value={pref.size}
        onChange={(value) => setPref({ size: value })}
        options={Object.entries(sizes).map(([key, item]) => ({ value: key, label: item.name }))}
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 24 }}>
        <span style={{ fontSize: 11.5, color: '#a7aeb9' }}>设置保存在本地浏览器，换设备需重设</span>
        <Button size="small" onClick={() => setPref({ theme: 'simple', size: 'm' })}>
          恢复默认
        </Button>
      </div>
    </Modal>
  )
}
