// The free Carto basemap (light or dark, following the site theme), with a plain background if it can't load.
export async function basemapStyle(dark: boolean) {
  const url = dark
    ? 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'
    : 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json'
  try {
    const ctl = new AbortController()
    const t = setTimeout(() => ctl.abort(), 6000)
    const r = await fetch(url, { signal: ctl.signal })
    clearTimeout(t)
    if (r.ok) return r.json()
  } catch { /* plain background below */ }
  return { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': dark ? '#111318' : '#F4F6F9' } }] }
}
export const isDarkTheme = () => document.documentElement.classList.contains('dark')
