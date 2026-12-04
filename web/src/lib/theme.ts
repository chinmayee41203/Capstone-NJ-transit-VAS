// Light / dark theme: follows the system unless the viewer picks one (remembered per browser).
const KEY = 'njt-vas-theme'

function systemDark() {
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

function stored(): 'light' | 'dark' | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

export function isDark() {
  return document.documentElement.classList.contains('dark')
}

export function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark)
}

export function initTheme() {
  const s = stored()
  applyTheme(s ? s === 'dark' : systemDark())
}

export function setTheme(dark: boolean) {
  applyTheme(dark)
  try {
    localStorage.setItem(KEY, dark ? 'dark' : 'light')
  } catch {
    /* private mode: theme still applies for this visit */
  }
}
