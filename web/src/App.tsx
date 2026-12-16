import { lazy, Suspense, useState } from 'react'
import { Moon, Search, Sun } from 'lucide-react'
import { Link, NavLink, Navigate, Route, Routes, useNavigate } from 'react-router'
import { NjtLogo } from '@/components/NjtLogo'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { isDark, setTheme } from '@/lib/theme'

// Each page's code loads when it's first opened (the map and D3 only load for All routes).
const AllRoutesPage = lazy(() => import('@/pages/AllRoutesPage'))
const HubsPage = lazy(() => import('@/pages/HubsPage'))
const PersonalPage = lazy(() => import('@/pages/PersonalPage'))
const AskPage = lazy(() => import('@/pages/AskPage'))

const PAGES = [
  { to: '/personal', label: 'Independent Analysis' },
  { to: '/routes', label: 'All routes' },
  { to: '/hubs', label: 'Hubs' },
  { to: '/ask', label: 'Ask the data' },
]

// Search box in the header: sends the question to the Ask page from anywhere.
function AskBox() {
  const [q, setQ] = useState('')
  const navigate = useNavigate()
  return (
    <form
      role="search"
      className="hidden items-center gap-2 rounded-md border bg-background px-2 lg:flex"
      onSubmit={(e) => { e.preventDefault(); if (q.trim()) { navigate(`/ask?q=${encodeURIComponent(q.trim())}`); setQ('') } }}
    >
      <Search className="size-4 text-muted-foreground" />
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask about NJ Transit buses…" aria-label="Ask a question about NJ Transit buses"
        className="h-8 w-56 bg-transparent text-sm outline-none placeholder:text-muted-foreground xl:w-72" />
    </form>
  )
}

function ThemeToggle() {
  const [dark, setDark] = useState(isDark())
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
      onClick={() => {
        setTheme(!dark)
        setDark(!dark)
        // The map basemap is chosen at load; reload so it matches the new theme.
        if (location.hash.startsWith('#/routes')) location.reload()
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </Button>
  )
}

export default function App() {
  return (
    <div className="viz-root min-h-screen bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b bg-background/90 backdrop-blur supports-[backdrop-filter]:bg-background/75">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link to="/routes" className="flex items-center gap-3 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2" title="Go to All routes">
            <div className="grid size-9 place-items-center rounded-lg bg-primary text-primary-foreground">
              <NjtLogo className="size-6" />
            </div>
            <div>
              <h1 className="text-base leading-tight font-semibold tracking-tight sm:text-lg">
                NJ Transit Bus Visual Analysis System
              </h1>
              <p className="text-xs text-muted-foreground">Real-time reliability from NJ Transit's live bus feed</p>
            </div>
          </Link>
          <nav className="flex flex-1 flex-wrap items-center gap-1 rounded-lg bg-muted p-1 sm:flex-none" aria-label="Pages">
            {PAGES.map((p) => (
              <NavLink
                key={p.to}
                to={p.to}
                className={({ isActive }) =>
                  cn(
                    'rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
                    isActive && 'bg-background text-foreground shadow-sm',
                  )
                }
              >
                {p.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            <AskBox />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1600px] px-4 py-6">
        <Suspense fallback={<div className="flex flex-col gap-4"><Skeleton className="h-8 w-1/2" /><Skeleton className="h-64" /></div>}>
          <Routes>
            <Route path="/" element={<Navigate to="/routes" replace />} />
            <Route path="/personal" element={<PersonalPage />} />
            <Route path="/routes" element={<AllRoutesPage />} />
            <Route path="/hubs" element={<HubsPage />} />
            <Route path="/ask" element={<AskPage />} />
            <Route path="*" element={<Navigate to="/routes" replace />} />
          </Routes>
        </Suspense>
      </main>

      <div id="tooltip" role="tooltip" hidden />
    </div>
  )
}
