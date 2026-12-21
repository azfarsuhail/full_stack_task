import { useCallback, useState } from 'react'

export type Theme = 'dark' | 'light'

/** Theme lives on <html class="dark"> (set before paint by index.html) and in localStorage. */
export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
  const toggle = useCallback(() => {
    setTheme((current) => {
      const next = current === 'dark' ? 'light' : 'dark'
      document.documentElement.classList.toggle('dark', next === 'dark')
      localStorage.setItem('theme', next)
      return next
    })
  }, [])
  return { theme, toggle }
}
