import { AsyncLocalStorage } from 'node:async_hooks'

type Reservation = (amount: number) => Promise<boolean>
export const agentBudget = new AsyncLocalStorage<{ reserve: Reservation; exhausted: boolean; deadline?: number }>()

export function dailyAgentBudget() {
  const raw = process.env.BLANC_DAILY_AI_BUDGET_EUR
  const value = Number(raw)
  return raw?.trim() && Number.isFinite(value) && value >= 0 ? value : 0.50
}

// Conservative EUR ceiling per million tokens for the named Scaleway models.
// Scope automatic calls to reviewed models so an override cannot bypass the cap.
const ceilings: Readonly<Record<string, number>> = {
  'glm-5.3': 8,
  'gemma-4-26b-a4b-it': 1,
  'qwen3-235b-a22b-instruct-2507': 6,
  'deepseek-v4.1-flash-1017': 6,
  'qwen3.5-397b-a17b': 6,
  'mistral-small-3.2-24b-instruct-2506': 3,
}

export async function reserveAgentCost(amount: number) {
  const context = agentBudget.getStore()
  if (!context) throw new Error('The daily AI budget could not be checked.')
  if (context.deadline && context.deadline - Date.now() < 1500) throw new Error('There is no time left in this agent run.')
  if (!await context.reserve(amount)) throw new Error('The daily AI budget has been reached.')
}

export function modelReservation(model: string, textBytes: number, maxTokens: number) {
  const rate = Object.hasOwn(ceilings, model) ? ceilings[model] : 8
  return Math.ceil((textBytes + 512 + maxTokens) * rate) / 1_000_000
}

export async function reserveAutomaticModelCall(provider: string, model: string, textBytes: number, maxTokens: number) {
  const context = agentBudget.getStore()
  if (!context) return
  if (context.deadline && context.deadline - Date.now() < 1500) throw new Error('There is no time left in this agent run.')
  const rate = Object.hasOwn(ceilings, model) ? ceilings[model] : undefined
  if (provider !== 'scaleway' || !rate) throw new Error('This model has no automatic budget rate.')
  const reserve = modelReservation(model, textBytes, maxTokens)
  if (context.exhausted || !await context.reserve(reserve)) {
    context.exhausted = true
    throw new Error('The daily AI budget has been reached.')
  }
}
