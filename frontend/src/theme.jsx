import React, { createContext, useContext, useEffect, useMemo, useState } from 'react'
import { App as AntApp, ConfigProvider, theme as antdTheme } from 'antd'
import zhCN from 'antd/locale/zh_CN'

/**
 * 外观偏好：主题 + 字号 + 字体。
 *
 * 字号不是"改个 font-size"就完事——字号一变，行高、侧栏宽度、时间线的日期列、
 * 各处的 padding 都得跟着走，否则就会"字大了但排版没动"。
 * 所以这里同时写两样东西：
 *   --fs-1..5   字号阶梯（小字/辅助/正文/小标题/大标题）
 *   --ui-scale  结构缩放系数，CSS 里用 calc(… * var(--ui-scale)) 跟着放大
 */

export const THEMES = {
  simple: { name: '简约', desc: '白底、发丝线、克制' },
  glass: { name: '液态玻璃', desc: '半透明磨砂、柔和渐变' },
  dark: { name: '深色', desc: '低亮度，长时间看不刺眼' },
}

// 离散档位，不连续：小字密一点，大字稀一点
export const SIZE_STOPS = [12, 13, 14, 15, 16, 17, 18.5, 20, 22]

// 只列各系统上大概率能落到真实字形的字体；没装会自动回退，不会变方块
export const FONTS = {
  system: {
    name: '系统默认',
    stack:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif',
  },
  source: {
    name: '思源黑体',
    stack:
      '"Source Han Sans SC", "Noto Sans SC", "Noto Sans CJK SC", "Microsoft YaHei", sans-serif',
  },
  yahei: { name: '微软雅黑', stack: '"Microsoft YaHei", "PingFang SC", sans-serif' },
  deng: { name: '等线', stack: 'DengXian, "Microsoft YaHei", sans-serif' },
  song: { name: '宋体', stack: 'SimSun, "Songti SC", "STSong", serif' },
  kai: { name: '楷体', stack: 'KaiTi, "Kaiti SC", "STKaiti", serif' },
}

const DEFAULTS = { theme: 'simple', size: 14, font: 'system' }
const ThemeCtx = createContext({ pref: DEFAULTS, setPref: () => {} })

// 字号阶梯比例：小字 / 辅助 / 正文 / 小标题 / 大标题
const RATIOS = [0.79, 0.88, 1, 1.11, 1.4]

function normalize(pref) {
  const next = { ...DEFAULTS, ...pref }
  // 兼容老版本存的 's' / 'm' / 'l'
  if (typeof next.size === 'string') {
    next.size = { s: 13, m: 14, l: 17 }[next.size] || 14
  }
  if (!SIZE_STOPS.includes(next.size)) {
    next.size = SIZE_STOPS.reduce((a, b) => (Math.abs(b - next.size) < Math.abs(a - next.size) ? b : a))
  }
  if (!FONTS[next.font]) next.font = 'system'
  if (!THEMES[next.theme]) next.theme = 'simple'
  return next
}

function loadPref() {
  let pref = { ...DEFAULTS }
  try {
    pref = { ...pref, ...JSON.parse(localStorage.getItem('pref') || '{}') }
  } catch {
    /* 坏配置用默认 */
  }
  // 允许 ?theme=dark&size=18&font=kai 直接指定，方便分享和演示
  const params = new URLSearchParams(window.location.search)
  const theme = params.get('theme')
  const size = Number(params.get('size'))
  const font = params.get('font')
  if (theme && THEMES[theme]) pref.theme = theme
  if (size) pref.size = size
  if (font && FONTS[font]) pref.font = font
  return normalize(pref)
}

function paint(pref) {
  const root = document.documentElement
  root.setAttribute('data-theme', pref.theme)
  const style = root.style
  RATIOS.forEach((ratio, index) => {
    style.setProperty(`--fs-${index + 1}`, `${(pref.size * ratio).toFixed(1)}px`)
  })
  style.setProperty('--ui-scale', (pref.size / 14).toFixed(3))
  style.setProperty('--font-ui', FONTS[pref.font]?.stack || FONTS.system.stack)
}

/** 在 React 渲染之前就把外观写上去，避免首屏闪一下默认样式 */
export function applyInitialTheme() {
  const pref = loadPref()
  paint(pref)
  return pref
}

export function ThemeProvider({ children }) {
  const [pref, setPrefState] = useState(loadPref)

  useEffect(() => {
    paint(pref)
    localStorage.setItem('pref', JSON.stringify(pref))
  }, [pref])

  const setPref = (patch) => setPrefState((prev) => normalize({ ...prev, ...patch }))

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
        controlHeight: Math.round(pref.size * 2.5),
        fontSize: pref.size,
        fontFamily: FONTS[pref.font]?.stack,
        boxShadow: 'none',
        wireframe: false,
        ...(dark
          ? { colorBgContainer: '#14171c', colorBgElevated: '#171b21' }
          : glass
            ? { colorBgContainer: 'rgba(255,255,255,0.72)', colorBgElevated: 'rgba(255,255,255,0.9)' }
            : {
                colorText: '#0f1115',
                colorTextSecondary: '#6b7480',
                colorBorder: '#e4e7ec',
                colorBgContainer: '#ffffff',
              }),
      },
      components: {
        Button: { primaryShadow: 'none', defaultShadow: 'none' },
        Table: { headerBg: 'transparent' },
        Segmented: { itemSelectedBg: dark ? '#232830' : '#ffffff' },
      },
    }
  }, [pref])

  return (
    <ThemeCtx.Provider value={{ pref, setPref, themes: THEMES, stops: SIZE_STOPS, fonts: FONTS }}>
      <ConfigProvider locale={zhCN} theme={config}>
        <AntApp>{children}</AntApp>
      </ConfigProvider>
    </ThemeCtx.Provider>
  )
}

export function useTheme() {
  return useContext(ThemeCtx)
}
