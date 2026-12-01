import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/** Service-role client. Only for code that has already checked who is asking. */
export function getAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  return url && key ? createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }) : null
}

/** True when the publishing migration has not been run yet. */
export function isMissingTable(error: { code?: string; message?: string } | null | undefined): boolean {
  return Boolean(error && (error.code === '42P01' || error.code === 'PGRST205' || /schema cache|does not exist/i.test(error.message || '')))
}

export const SETUP_NEEDED = 'One setup step is missing: run supabase/migrations/20261202_publishing.sql in Supabase.'
