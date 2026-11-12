import { createRoot } from 'react-dom/client'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '@xterm/xterm/css/xterm.css'
import './styles.css'
import { App } from './App'
import { MenuBar } from './components/MenuBar'

// One renderer bundle, two windows: '#main' (app window) and '#menubar' (tray dropdown).
const view = window.location.hash.replace('#', '') || 'main'
document.body.dataset.view = view

createRoot(document.getElementById('root')!).render(view === 'menubar' ? <MenuBar /> : <App />)
