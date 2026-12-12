export const BRAND_KIT_NAME = 'Brand Kit'

export const onboardingSteps = [
  ['research', 'Business research', 'Getting to know your business', 'In about 2 minutes, I’ll bring back what I found and ask about your goal.'],
  ['findings', 'Review findings', 'Check what BLANC found', 'Keep or correct the accounts, products and customer details I found.'],
  ['goal', 'Goal and measurement', 'Choose a goal for this month', 'We’ll pick a goal and one number to watch.'],
  ['scope', 'Posting plan', 'Agree on what to post', 'Next we’ll settle your channels, posts per week, formats, competitors, autopilot, and what to promote or avoid.'],
  ['photos', 'Product photos', 'Choose product photos', 'You can keep the photos I found, add your own, or skip this step.'],
  ['look', 'Look and feel', 'Pick a look you like', 'Choose a few pictures that feel right for your business, or skip this step.'],
  ['brand_kit', BRAND_KIT_NAME, 'Review your Brand Kit', 'Set aside about 3 minutes to check the facts and voice I’ll use.'],
  ['connect', 'Connect accounts', 'Choose which accounts to connect', 'You can connect your accounts for insights or skip this step. You’ll share each post yourself.'],
  ['prepare_month', 'Month preparation', 'Preparing your first month', 'I’ll let you know here when your designs are ready. You can leave this page while I work.'],
  ['approve_month', 'Month approval', 'Approve your first month', 'You can review the finished designs all at once. Set aside about 2 minutes.'],
] as const

export type OnboardingStep = (typeof onboardingSteps)[number][0]

export function setupProgressFor(setup?: {
  stage: 'reading' | 'goal' | 'kit_review' | 'ready'
  onboardingStep?: OnboardingStep
  firstMonthReadyAt?: string
} | null) {
  const legacyStep = { reading: 'research', goal: 'goal', kit_review: 'scope', ready: 'brand_kit' } as const
  const active = setup?.firstMonthReadyAt ? 'approve_month' : setup?.onboardingStep ?? legacyStep[setup?.stage ?? 'reading']
  const index = onboardingSteps.findIndex(([id]) => id === active)
  const [id, label, heading, next] = onboardingSteps[Math.max(0, index)]
  return { id, label, heading, next, number: Math.max(0, index) + 1, total: onboardingSteps.length }
}

/** The planning worker supplies this only after a complete, live Preview month run. */
export type MeasuredMonthWait = { source: 'live_preview'; startedAt: string; readyAt: string }

export function monthWaitCopy(wait?: MeasuredMonthWait) {
  if (wait?.source !== 'live_preview') return null
  const minutes = (Date.parse(wait.readyAt) - Date.parse(wait.startedAt)) / 60_000
  if (!Number.isFinite(minutes) || minutes <= 0) return null
  if (minutes < 1) return 'The last full month took under a minute to prepare.'
  const rounded = Math.round(minutes)
  return `The last full month took about ${rounded} ${rounded === 1 ? 'minute' : 'minutes'} to prepare.`
}
