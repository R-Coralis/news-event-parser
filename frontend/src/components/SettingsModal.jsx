import React from 'react'
import { Button, Modal, Slider } from 'antd'
import { Check } from 'lucide-react'
import { useTheme } from '../theme'

/** 账号设置：主题、字号、字体 */
export default function SettingsModal({ open, onClose }) {
  const { pref, setPref, themes, stops, fonts } = useTheme()

  const swatch = (key) => {
    if (key === 'glass') {
      return {
        background: 'linear-gradient(135deg, #cfe0ff 0%, #f0e2ff 45%, #cdf0e0 100%)',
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

  const marks = {}
  stops.forEach((value) => {
    marks[value] = { label: [12, 15, 18.5, 22].includes(value) ? `${value}` : '' }
  })

  return (
    <Modal open={open} onCancel={onClose} title="账号设置" width={560} centered footer={null}>
      <div className="form-label" style={{ marginTop: 2 }}>
        界面风格
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12 }}>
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

      <div
        className="form-label"
        style={{ marginTop: 24, display: 'flex', justifyContent: 'space-between' }}
      >
        <span>字号</span>
        <span style={{ fontWeight: 400, color: 'var(--ink-4)' }}>当前 {pref.size}px</span>
      </div>
      <div className="size-slider">
        <Slider
          min={stops[0]}
          max={stops[stops.length - 1]}
          step={null}
          dots
          marks={marks}
          value={pref.size}
          onChange={(value) => setPref({ size: value })}
          tooltip={{ formatter: (value) => `${value}px` }}
        />
      </div>

      <div className="form-label" style={{ marginTop: 20 }}>
        字体
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
        {Object.entries(fonts).map(([key, item]) => {
          const active = pref.font === key
          return (
            <button
              key={key}
              type="button"
              onClick={() => setPref({ font: key })}
              className={`font-card${active ? ' active' : ''}`}
              style={{ fontFamily: item.stack }}
            >
              {item.name}
            </button>
          )
        })}
      </div>
      <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 6, lineHeight: 1.7 }}>
        只列出各系统常见字体；本机没装的会自动回退到系统默认，不会变成方块。
      </div>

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
        <span style={{ fontSize: 11.5, color: 'var(--ink-4)' }}>设置只保存在这台浏览器</span>
        <Button size="small" onClick={() => setPref({ theme: 'simple', size: 14, font: 'system' })}>
          恢复默认
        </Button>
      </div>
    </Modal>
  )
}
