'use client'

import { useCallback, useSyncExternalStore } from 'react'

export type StudioTheme = 'black' | 'white'
const KEY = 'blanc_studio_theme'
const listeners = new Set<() => void>()
let memory: StudioTheme | null = null

function read(): StudioTheme {
  if (memory) return memory
  try {
    memory = localStorage.getItem(KEY) === 'white' ? 'white' : 'black'
  } catch {
    memory = 'black'
  }
  return memory
}

/** Black or White, remembered in this browser across reloads. */
export function useStudioTheme(): [StudioTheme, (next: (current: StudioTheme) => StudioTheme) => void] {
  const theme = useSyncExternalStore<StudioTheme>(
    (onChange) => {
      listeners.add(onChange)
      return () => listeners.delete(onChange)
    },
    read,
    () => 'black'
  )
  const setTheme = useCallback((next: (current: StudioTheme) => StudioTheme) => {
    memory = next(read())
    try {
      localStorage.setItem(KEY, memory)
    } catch {
      // Private mode: the choice lasts until reload
    }
    for (const l of listeners) l()
  }, [])
  return [theme, setTheme]
}
