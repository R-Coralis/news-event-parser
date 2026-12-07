import React from 'react'
import { Button, Modal, Segmented } from 'antd'
import { Check } from 'lucide-react'
import { useTheme } from '../theme'

/** 账号设置：目前只放外观偏好，后续可扩账号信息、快捷键等 */
export default function SettingsModal({ open, onClose }) {
  const { pref, setPref, themes, sizes } = useTheme()

  const swatch = (key) => {
    if (key === 'glass') {
      return {
        background:
          'linear-gradient(135deg, #cfe0ff 0%, #f0e2ff 45%, #cdf0e0 100%)',
        side: 'rgba(255,255,255,0.55)',
        line: 'rgba(17,20,21,0.16)',
      }
    }
    if (key === 'dark') {
      return {
        background: 'linear-gradient(135deg, #1b2029 0%, #0f1115 100%)',
        side: 'rgba(255,255,255,0.08)',
        line: 'rgba(255,255,255,0.28)',
      }
    }
    return {
      background: 'linear-gradient(135deg, #ffffff 0%, #f3f5f8 100%)',
      side: 'rgba(0,0,0,0.04)',
      line: 'rgba(17,20,21,0.18)',
    }
  }

  return (
    <Modal open={open} onCancel={onClose} title="账号设置" width={520} centered footer={null}>
      <div className="form-label" style={{ marginTop: 2 }}>
        界面风格
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 24 }}>
        {Object.entries(themes).map(([key, item]) => {
          const active = pref.theme === key
          const s = swatch(key)
          return (
            <button
              key={key}
              type="button"
              onClick={() => setPref({ theme: key })}
              className={`theme-card${active ? ' active' : ''}`}
            >
              <span className="theme-swatch" style={{ background: s.background }}>
                <span className="sw-side" style={{ background: s.side }} />
                <span className="sw-line" style={{ top: '38%', width: '46%', background: s.line }} />
                <span className="sw-line" style={{ top: '58%', width: '64%', background: s.line }} />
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

      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginTop: 22,
          paddingTop: 16,
          borderTop: '1px solid var(--line)',
        }}
      >
        <span style={{ fontSize: 11.5, color: '#a7aeb9' }}>设置只保存在这台浏览器，换设备需重设</span>
        <Button size="small" onClick={() => setPref({ theme: 'simple', size: 'm' })}>
          恢复默认
        </Button>
      </div>
    </Modal>
  )
}
