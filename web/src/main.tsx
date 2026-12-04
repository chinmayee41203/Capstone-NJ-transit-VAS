import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router'
import { TooltipProvider } from '@/components/ui/tooltip'
import { initTheme } from '@/lib/theme'
import './index.css'
import './viz/viz.css'
import App from './App.tsx'

initTheme()

// No StrictMode: the D3/MapLibre views are imperative and must be created exactly once per page.
createRoot(document.getElementById('root')!).render(
  <HashRouter>
    <TooltipProvider delayDuration={200}>
      <App />
    </TooltipProvider>
  </HashRouter>,
)
