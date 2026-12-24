import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { AuthGate } from './auth'
import { applyTextSize, readTextSize } from './textSize'
import './styles.css'

// 表示する前に反映して、開いた直後に大きさが変わらないようにする
applyTextSize(readTextSize())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthGate>{(user) => <App user={user} />}</AuthGate>
  </StrictMode>,
)
