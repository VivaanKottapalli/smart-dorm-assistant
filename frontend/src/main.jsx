import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { MotionConfig } from 'framer-motion'
import './index.css'
import './styles/motion.css'
import App from './App.jsx'
import { RouterProvider } from './navigation'

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <RouterProvider>
        <App />
      </RouterProvider>
    </MotionConfig>
  </StrictMode>,
)
