'use client'

import React from 'react'

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="min-h-screen w-full font-sans"
      style={{ backgroundColor: 'var(--studio-bg)', color: 'var(--studio-ink)' }}
    >
      {children}
    </div>
  )
}
