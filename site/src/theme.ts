import { useEffect, useState } from 'react'

type Pref = 'light' | 'dark' | 'system'
const KEY = 'browsy-site-theme'

/** Thème du site : clair, sombre ou celui du système (appliqué avant le premier affichage par index.html). */
export function useTheme() {
  const [pref, setPref] = useState<Pref>(() => (localStorage.getItem(KEY) as Pref | null) ?? 'system')
  const [systemDark, setSystemDark] = useState(() => matchMedia('(prefers-color-scheme: dark)').matches)
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const onChange = () => setSystemDark(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])
  const resolved = pref === 'system' ? (systemDark ? 'dark' : 'light') : pref
  useEffect(() => {
    document.documentElement.dataset.theme = resolved
  }, [resolved])
  return {
    resolved,
    setPref: (p: Pref) => {
      localStorage.setItem(KEY, p)
      setPref(p)
    },
  }
}
