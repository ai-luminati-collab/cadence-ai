'use client'

import * as React from 'react'
import { createClient } from '@/lib/supabase/client'
import { resetBrandSyncSession } from '@/lib/sync/brandSync'
import { START_SITE_KEY } from '@/lib/site-config'

const never = () => () => {}
function typedSite() {
  try {
    return localStorage.getItem(START_SITE_KEY) || ''
  } catch {
    return ''
  }
}

export function LoginForm({ initialSignUp = false }: { initialSignUp?: boolean }) {
  const [isLoading, setIsLoading] = React.useState<boolean>(false)
  const [isSignUp, setIsSignUp] = React.useState<boolean>(initialSignUp)
  const [message, setMessage] = React.useState<{ type: 'error' | 'success'; text: string } | null>(null)

  const site = React.useSyncExternalStore(never, typedSite, () => '')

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
        setMessage({ type: 'success', text: 'Account created. Opening your workspace.' })
        window.location.href = '/dashboard'
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({ email, password })
        if (!signInError) {
          resetBrandSyncSession()
          setMessage({ type: 'success', text: 'Account created. Opening your workspace.' })
          window.location.href = '/dashboard'
        } else if (signInError.message.toLowerCase().includes('not confirmed')) {
          setMessage({
            type: 'error',
            text: 'Account created, but your email is not confirmed yet. Check your inbox, then log in.',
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
            text: 'Wrong email or password. If you have no account yet, choose "Create account" below.',
          })
        } else {
          setMessage({ type: 'error', text: error.message })
        }
      } else {
        resetBrandSyncSession()
        setMessage({ type: 'success', text: 'Logged in. Loading your brands.' })
        window.location.href = '/dashboard'
      }
    }

    setIsLoading(false)
  }

  return (
    <div className="s-auth-form">
      <h1 className="s-h1">{isSignUp ? 'Create your account.' : 'Log in.'}</h1>
      <p className="s-lead" style={{ marginTop: 14 }}>
        {isSignUp
          ? site
            ? `Then Blanc starts with ${site}.`
            : 'Start with your email. Your brands and calendars are saved to your account.'
          : 'Your brands and calendars are saved to your account.'}
      </p>

      <form onSubmit={onSubmit}>
        <div className="s-field">
          <label htmlFor="email">Email</label>
          <input
            id="email"
            name="email"
            placeholder="you@company.com"
            type="email"
            autoCapitalize="none"
            autoComplete="email"
            autoCorrect="off"
            disabled={isLoading}
            required
          />
        </div>
        <div className="s-field">
          <label htmlFor="password">Password</label>
          <input
            id="password"
            name="password"
            type="password"
            autoComplete={isSignUp ? 'new-password' : 'current-password'}
            disabled={isLoading}
            required
            minLength={6}
            aria-describedby="password-hint"
          />
          <small id="password-hint" className="s-small">
            At least 6 characters.
          </small>
        </div>
        <button type="submit" disabled={isLoading} className="s-btn" style={{ width: '100%' }}>
          {isLoading && <span className="s-spin" aria-hidden="true" />}
          {isSignUp ? 'Create account' : 'Log in'}
        </button>
      </form>

      <p style={{ marginTop: 22 }}>
        <button
          type="button"
          className="s-link-btn"
          onClick={() => {
            setIsSignUp(!isSignUp)
            setMessage(null)
          }}
        >
          {isSignUp ? 'I already have an account' : 'Create account'}
        </button>
      </p>

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`s-msg ${message.type === 'error' ? 's-msg-error' : 's-msg-ok'}`}
          style={{ marginTop: 22 }}
        >
          {message.text}
        </div>
      )}

      {process.env.NODE_ENV === 'development' && (
        <p style={{ marginTop: 28 }} className="s-small">
          Local development only:{' '}
          <button type="button" className="s-link-btn" onClick={() => (window.location.href = '/dashboard')}>
            continue to the dashboard
          </button>
        </p>
      )}
    </div>
  )
}
