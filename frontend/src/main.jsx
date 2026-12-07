import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App'
import { ThemeProvider, applyInitialTheme } from './theme'
import './styles.css'

// 先落主题，再挂载，避免打开瞬间闪一下白色
applyInitialTheme()

ReactDOM.createRoot(document.getElementById('root')).render(
  <ThemeProvider>
    <App />
  </ThemeProvider>,
)
