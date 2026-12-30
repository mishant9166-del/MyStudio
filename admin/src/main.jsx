import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { installAdminFetch } from './utils/installAdminFetch'
import App from './App.jsx'

installAdminFetch()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
