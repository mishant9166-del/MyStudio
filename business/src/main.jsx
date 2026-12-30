import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import { installBusinessFetch } from './utils/installBusinessFetch'
import App from './App.jsx'

installBusinessFetch()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
