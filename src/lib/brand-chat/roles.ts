export const chatJobs = {
  Strategist: 'autonomous_plan',
  Writer: 'copy_narrative',
  Designer: 'art_director',
  'Trend scout': 'moments',
  'Competitor watch': 'competitors',
  Analyst: 'refresh-metrics',
} as const

export type Role = keyof typeof chatJobs
