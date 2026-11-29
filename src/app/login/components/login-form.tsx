'use client'

import * as React from 'react'
import { createClient } from '@/lib/supabase/client'
import { resetBrandSyncSession } from '@/lib/sync/brandSync'

export function LoginForm() {
  const [isLoading, setIsLoading] = React.useState<boolean>(false)
  const [isSignUp, setIsSignUp] = React.useState<boolean>(false)
  const [message, setMessage] = React.useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const supabase = React.useMemo(() => createClient(), [])

  async function onSubmit(event: React.SyntheticEvent) {
    event.preventDefault()
    setIsLoading(true)
    setMessage(null)

    const target = event.target as typeof event.target & {
      email: { value: string }
      password: { value: string }
    }
    const email = target.email.value.trim()
    const password = target.password.value

    if (isSignUp) {
      const { error: signUpError, data: signUpData } = await supabase.auth.signUp({
        email,
        password,
        options: {
          emailRedirectTo: `${location.origin}/auth/callback`,
        },
      })
      if (signUpError) {
        setMessage({ type: 'error', text: signUpError.message })
      } else if (signUpData.session) {
        resetBrandSyncSession()
        setMessage({ type: 'success', text: 'Account created. Opening your BLANC workspace...' })
        window.location.href = '/dashboard'
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
        if (!signInError) {
          resetBrandSyncSession()
          setMessage({ type: 'success', text: 'Account created. Opening your BLANC workspace...' })
          window.location.href = '/dashboard'
        } else if (signInError.message.toLowerCase().includes('not confirmed')) {
          setMessage({
            type: 'error',
            text: 'Account created, but email confirmation is required. Check your inbox or disable "Confirm email" in Supabase Auth settings.',
          })
        } else {
          setMessage({ type: 'error', text: signInError.message })
        }
      }
    } else {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      })
      if (error) {
        if (error.message.includes('Invalid login credentials')) {
          setMessage({
            type: 'error',
            text: 'Invalid email or password. If you have not created an account yet, click "Create an account" below.',
          })
        } else {
          setMessage({ type: 'error', text: error.message })
        }
      } else {
        resetBrandSyncSession()
        setMessage({ type: 'success', text: 'Signed in. Loading your saved brands...' })
        window.location.href = '/dashboard'
      }
    }

    setIsLoading(false)
  }

  return (
    <div className="space-y-5">
      <form onSubmit={onSubmit}>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="email" className="text-xs font-medium text-white/70">
              Work Email
            </label>
            <input
              id="email"
              placeholder="founder@company.com"
              type="email"
              autoCapitalize="none"
              autoComplete="email"
              autoCorrect="off"
              disabled={isLoading}
              required
              className="flex h-11 w-full rounded-xl border border-white/15 bg-black px-3.5 py-2 text-sm text-white placeholder:text-white/30 focus-visible:outline-none focus-visible:border-white/50 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="password" className="text-xs font-medium text-white/70">
              Password
            </label>
            <input
              id="password"
              placeholder="Minimum 6 characters"
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              disabled={isLoading}
              required
              minLength={6}
              className="flex h-11 w-full rounded-xl border border-white/15 bg-black px-3.5 py-2 text-sm text-white placeholder:text-white/30 focus-visible:outline-none focus-visible:border-white/50 disabled:cursor-not-allowed disabled:opacity-50"
            />
          </div>
          <button
            type="submit"
            disabled={isLoading}
            className="mt-1 inline-flex items-center justify-center rounded-xl text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50 disabled:pointer-events-none bg-white text-black h-11 py-2 px-4 w-full"
          >
            {isLoading && (
              <svg
                className="mr-2 h-4 w-4 animate-spin text-black"
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </svg>
            )}
            {isSignUp ? 'Create BLANC Account' : 'Sign In to BLANC'}
          </button>
        </div>
      </form>

      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => {
            setIsSignUp(!isSignUp)
            setMessage(null)
          }}
          className="text-xs text-white/60 hover:text-white transition-colors"
        >
          {isSignUp ? 'Already have an account? Sign in' : 'New to BLANC? Create an account'}
        </button>
      </div>

      {message && (
        <div
          className={`p-3.5 rounded-xl text-xs border font-medium leading-relaxed ${
            message.type === 'error'
              ? 'bg-red-500/10 border-red-500/30 text-red-400'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
          }`}
        >
          {message.text}
        </div>
      )}

      {process.env.NODE_ENV === 'development' && (
        <div className="pt-4 border-t border-white/10 text-center">
          <p className="text-[10px] text-white/40 mb-2 uppercase tracking-widest font-mono">Local Dev Mode</p>
          <button
            type="button"
            onClick={() => {
              window.location.href = '/dashboard'
            }}
            className="text-xs px-4 py-2 border border-white/20 bg-white/5 text-white/80 rounded-lg hover:bg-white/10 transition-colors"
          >
            Continue to Dashboard (Local Dev)
          </button>
        </div>
      )}
    </div>
  )
}
