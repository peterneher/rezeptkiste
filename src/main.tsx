import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { registerSW } from 'virtual:pwa-register'
import { App } from './App.tsx'
import { loadState } from './lib/store.ts'
import { setRegistration } from './lib/appVersion.ts'
import './lib/install.ts' // früh laden: fängt den Installationsdialog ab
import './styles.css'

registerSW({ immediate: true, onRegisteredSW: (_url, r) => setRegistration(r) })
loadState()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
