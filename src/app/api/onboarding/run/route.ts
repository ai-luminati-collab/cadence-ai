import { pollDeepResearch, researchBrand, startBrandDeepResearch, synthesizeResearchReport } from '@/actions/research'
import { detectWebsiteBrandKitAction, selectGoogleFontAction } from '@/actions/brandKit'
import { getTasteCardPlanAction, pollTasteCardAction, startTasteCardAction } from '@/actions/taste'
import { findPages, runOnboardingAudit, scanCompetitors } from '@/lib/competitors/actions'
import { runListedJob } from '@/lib/parallel-call'

export const runtime = 'nodejs'
export const maxDuration = 300

/** Onboarding's slow server actions, run side by side (see parallelCall). Only these can be called. */
const JOBS = {
  startBrandDeepResearch, pollDeepResearch, synthesizeResearchReport, researchBrand,
  detectWebsiteBrandKitAction, selectGoogleFontAction,
  getTasteCardPlanAction, startTasteCardAction, pollTasteCardAction,
  scanCompetitors, findPages, runOnboardingAudit,
}

export async function POST(req: Request) {
  return runListedJob(req, JOBS)
}
