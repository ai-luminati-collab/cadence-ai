import { AsyncLocalStorage } from 'node:async_hooks'
import type { SupabaseClient, User } from '@supabase/supabase-js'

/**
 * Lets a background job, already authorised by the cron secret, run the same code a person would.
 * Only ever set on the server by `runAsSystem`; nothing a browser sends can set it.
 */
const store = new AsyncLocalStorage<{ supabase: SupabaseClient; user: User }>()

export const getSystemContext = () => store.getStore()
export const runAsSystem = <T>(supabase: SupabaseClient, userId: string, work: () => Promise<T>): Promise<T> =>
  store.run({ supabase, user: { id: userId } as User }, work)
