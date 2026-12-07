import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { App as AntApp, ConfigProvider, theme as antdTheme } from 'antd'
import zhCN from 'antd/locale/zh_CN'

/**
 * 外观偏好：主题 + 字号。
 * 主题靠 <html data-theme> 驱动一组 CSS 变量，字号靠 <html data-size> 驱动 --fs-* 变量；
 * AntD 组件同步切 token（深色走 darkAlgorithm），保证原生控件不打架。
 */
export const THEMES = {
  simple: { name: '简约', desc: '白底、发丝线、克制' },
  glass: { name: '液态玻璃', desc: '半透明磨砂、柔和渐变' },
  dark: { name: '深色', desc: '低亮度，长时间看不刺眼' },
}

export const SIZES = {
  s: { name: '小', font: 13 },
  m: { name: '中', font: 13.5 },
  l: { name: '大', font: 15 },
}

const DEFAULTS = { theme: 'simple', size: 'm' }
const ThemeCtx = createContext({ pref: DEFAULTS, setPref: () => {} })

function loadPref() {
  let pref = { ...DEFAULTS }
  try {
    pref = { ...pref, ...JSON.parse(localStorage.getItem('pref') || '{}') }
  } catch {
    /* 配置坏了就用默认 */
  }
  // 允许用 ?theme=dark&size=l 直接指定，方便分享和演示
  const params = new URLSearchParams(window.location.search)
  const theme = params.get('theme')
  const size = params.get('size')
  if (theme && THEMES[theme]) pref.theme = theme
  if (size && SIZES[size]) pref.size = size
  return pref
}

/** 在 React 渲染之前就把主题属性写到 <html> 上，避免首屏闪一下浅色 */
export function applyInitialTheme() {
  const pref = loadPref()
  document.documentElement.setAttribute('data-theme', pref.theme)
  document.documentElement.setAttribute('data-size', pref.size)
  return pref
}

export function ThemeProvider({ children }) {
  const [pref, setPrefState] = useState(loadPref)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', pref.theme)
    document.documentElement.setAttribute('data-size', pref.size)
    localStorage.setItem('pref', JSON.stringify(pref))
  }, [pref])

  const setPref = (patch) => setPrefState((prev) => ({ ...prev, ...patch }))

  const config = useMemo(() => {
    const dark = pref.theme === 'dark'
    const glass = pref.theme === 'glass'
    return {
      algorithm: dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
      token: {
        colorPrimary: '#2563eb',
        colorInfo: '#2563eb',
        borderRadius: glass ? 12 : 10,
        borderRadiusLG: glass ? 16 : 12,
        controlHeight: 34,
        fontSize: SIZES[pref.size]?.font || 13.5,
        fontFamily:
          '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
        boxShadow: 'none',
        wireframe: false,
        ...(dark
          ? { colorBgContainer: '#14171c', colorBgElevated: '#171b21' }
          : glass
            ? { colorBgContainer: 'rgba(255,255,255,0.72)', colorBgElevated: 'rgba(255,255,255,0.9)' }
            : { colorText: '#0f1115', colorTextSecondary: '#6b7480', colorBorder: '#e4e7ec', colorBgContainer: '#ffffff' }),
      },
      components: {
        Button: { primaryShadow: 'none', defaultShadow: 'none' },
        Table: { headerBg: 'transparent' },
        Segmented: { itemSelectedBg: dark ? '#232830' : '#ffffff' },
        Modal: { contentBg: dark ? '#14171c' : undefined },
      },
    }
  }, [pref])

  return (
    <ThemeCtx.Provider value={{ pref, setPref, themes: THEMES, sizes: SIZES }}>
      <ConfigProvider locale={zhCN} theme={config}>
        <AntApp>{children}</AntApp>
      </ConfigProvider>
    </ThemeCtx.Provider>
  )
}

export function useTheme() {
  return useContext(ThemeCtx)
}
