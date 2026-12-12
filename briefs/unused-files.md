# Files outside the live chat flow

Keep all files through Sunday’s test. This is a scoped list of candidates for later cleanup. None is confirmed safe to remove across the entire repository.

- briefs/sol-ui-options/, briefs/sol-ui-round2/ and briefs/sol-ui-round3/ contain design comparisons and screenshots. Retain them as review evidence.
- src/app/lab/chat-v3/screens/sample-data.ts and LabShell.tsx serve the example screen routes. The live /brand-chat entry uses proof-map/live.tsx and real dashboard data. The example routes still import both files.
- src/app/lab/chat-v3/proof-map/preview.tsx serves the lab preview. Keep the live sibling and the shared screens, styles and ../data module. The live view uses the logo from that module.
- briefs/sol-build-plan.md, sol-final-prompt.md, sol-round-2-prompt.md and sol-round-4-prompt.md are handoff records, separate from the application build.

## Static source scan on 13 December

Of 542 TypeScript and TSX files under src, 46 had no incoming literal import from another source file after excluding conventional Next.js entry points and declarations. This check includes relative imports, the @/ alias, literal dynamic imports and index modules. Tests, scripts, string-built paths, public routes and runtime file reads may still require them. Nothing was removed.

- `src/actions/analytics.ts`
- `src/actions/analyzeRefs.ts`
- `src/actions/auditRules.ts`
- `src/actions/chat.ts`
- `src/actions/clarify.ts`
- `src/actions/concept.ts`
- `src/actions/content.ts`
- `src/actions/editLearning.ts`
- `src/actions/epiphany.ts`
- `src/actions/extractBrandUniverse.ts`
- `src/actions/onboardingQuestions.ts`
- `src/actions/productExtractor.ts`
- `src/actions/references.ts`
- `src/actions/toneFingerprint.ts`
- `src/actions/traction.ts`
- `src/actions/trends.ts`
- `src/components/BrandOSEvolution.tsx`
- `src/hooks/useBrandOSSignals.ts`
- `src/hooks/useStudioTheme.ts`
- `src/lib/design-recipe-reader.ts`
- `src/lib/exportPdf.ts`
- `src/lib/layout-director.ts`
- `src/lib/post-compositor.ts`
- `src/lib/streaming-fetch.ts`
- `src/lib/visual-renderer.ts`
- `src/scripts/ocr.ts`
- `src/components/layout/Sidebar.tsx`
- `src/components/layout/Topbar.tsx`
- `src/components/onboarding/StepBrandKit.tsx`
- `src/components/onboarding/StepCompetitors.tsx`
- `src/components/onboarding/StepPlatforms.tsx`
- `src/components/onboarding/StepPlayback.tsx`
- `src/components/onboarding/StepResearch.tsx`
- `src/components/onboarding/StepTaste.tsx`
- `src/components/onboarding/StepWebsite.tsx`
- `src/components/onboarding/StepWelcome.tsx`
- `src/components/studio/VisualKitStage.tsx`
- `src/components/ui/AskAIButton.tsx`
- `src/components/ui/CreativeDirectorChat.tsx`
- `src/components/ui/PatternPrompt.tsx`
- `src/components/ui/PublishStatusBadge.tsx`
- `src/components/ui/ResearchWaiting.tsx`
- `src/components/ui/ThemeToggle.tsx`
- `src/components/ui/VisualReferences.tsx`
- `src/lib/channels/planning.ts`
- `src/services/performance-intel/editTracker.ts`
