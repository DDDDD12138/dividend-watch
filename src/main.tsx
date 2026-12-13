import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/global.css'
import App from './App.tsx'

// createRoot replaces #root but leaves the static page metadata in <head>.
document.head
  .querySelectorAll('title, meta[name="description"], meta[property^="og:"]')
  .forEach((tag) => tag.remove())

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
