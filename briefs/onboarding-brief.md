# BLANC build brief 3: onboarding, one step at a time

Give this whole file to the agent doing the work. It is self-contained: everything you need is here or in a file it names.

## 0. Context

- **Product:** BLANC, an AI social media team for brands. It researches a brand, plans a month, writes every post and makes the pictures.
- **Repo:** `ai-luminati-collab/cadence-ai`. Local copy: `~/agentic/blanc-knowledge`. Branch: `feat/checked-knowledge`. Vercel deploys `main` to cadence-ai-one.vercel.app.
- **Stack:** Next.js 16. This is NOT the Next.js you know: read the guide in `node_modules/next/dist/docs/` for anything you touch (server actions, routing, client components) before writing code. Also Supabase, Vercel and zustand (`src/stores/brand.ts`). Text models go through `callZdrChat` in `src/lib/zdr-provider.ts`. Pictures go through fal.ai GPT Image 2.
- **Every change is for every brand.** Gist is only the test brand. Never hard-code a brand, a sector or a platform.
- **Every AI step thinks first** (a `thinking` field before its answer). Prompts ask for judgement, not checklists.

## 1. Rules

- Never read, print or commit `.env` values or keys.
- No real picture, Apify or web-search calls while building. Tests use fakes (section 7). Spending real credits needs Yash's OK.
- **Do not change anything in `src/lib/competitors/`.** Claude owns that folder and is building the competitor scan, the page lookup and the audit there at the same time. Build the screens against the contracts in section 6.
- **Existing brands must keep working.** Brands that already finished onboarding never see the new flow. The studio's `VisualKitStage` keeps working and reads the same fields you write.
- Do not add an npm package unless there is no reasonable way without it. Say why in the handback if you do.
- Plain words on screen. No internal terms ("cartridge", "dossier", "verification", "deliverable", "kickoff with a senior Creative Director").
- Commit in small commits (one per step is fine) on `feat/checked-knowledge`, adding only files you changed (never `git add -A`). **Do not push.**
- **Before you write code:** read every file in section 3, then write a short plan into `briefs/onboarding-brief-handback.md`, including anything in this brief that conflicts with the code. If a conflict would change what the owner sees, stop and say so instead of guessing.

## 2. What this is for

A new owner signs up and, in one sitting, BLANC learns their brand, their taste and their competitors, shows a short audit, and moves on to products and the plan.

Today onboarding is a few crowded screens in one 923-line page (`preflight` → `drop` → research → `review`), then `/offers?onboarding=1` (products and prices), then the studio. There is no way to add competitors, no taste test, the font is two text boxes, and the logo, font and reference pictures are only asked for later inside the studio.

The goal: one step per screen, in the order a person would want. Everything entered can be changed or removed. Progress is saved after every step. A new owner gets through it without help.

## 3. Read these first

| What | File |
|---|---|
| Onboarding today | `src/app/(dashboard)/onboarding/v2/page.tsx` (legacy `/onboarding` redirects here, keep that) |
| Onboarding questions | `src/actions/onboardingQuestions.ts` |
| Brand research | `src/actions/research.ts` (`researchBrand`, `startBrandDeepResearch`, `pollDeepResearch`, `synthesizeResearchReport`) |
| Saving approved research | `commitVerifiedResearch` in `src/actions/agencySuite.ts` |
| Brand store and types | `src/stores/brand.ts`: `createBrand`, `BrandInfo` (`website`, `platforms`, `platformHandles`, `competitorHandles`, `imageProfile`), `BrandVisualKit` (`font`, `fontUrl`, `logoDataUrl`, `palette`, `productShots`, `styleScreenshots`), `CompetitorHandle` |
| Saving to the server | `flushBrandSync`, `getSyncStatus` in `src/lib/sync/brandSync.ts` (a billing block shows up as `lastError` ending in `/studio?tab=billing`; show it with `BillingMessage`) |
| Logo, font, references in the studio | `src/components/studio/VisualKitStage.tsx` |
| Brand Brain | `src/components/studio/BrandBrainWorkspace.tsx` |
| Products and prices (comes after onboarding) | `src/app/(dashboard)/offers/page.tsx` |
| Picture profile | `src/lib/image-profile.ts` (`ImageProfile`: `palette`, `font`, `feel`, `people`, `settings`, `avoid`, `lessons`) |
| Style pattern keys | `STYLE_PATTERN_FIELDS` in `src/lib/style-patterns.ts` |
| Looks from the curated reference library | `libraryVibeClusters()` in `src/lib/reference-library.ts` |
| Making a picture (GPT Image 2, queued) | `POST /api/studio/production` with `step: 'picture_start'` then `'picture_poll'` (`src/app/api/studio/production/route.ts`, `startFalVisualAction` / `pollFalVisualAction` in `src/actions/agencySuite.ts`) |
| Where the brand brief is cut to 220 characters | `src/lib/fal-visual-router.ts` lines ~71 and ~125 |
| Connecting Meta and LinkedIn | `src/app/api/auth/meta/connect/route.ts`, `src/app/api/auth/linkedin/` |
| File storage | Supabase bucket `brand-media` (already used for brand uploads) |
| Website look | `src/app/site.css`, `src/components/site/` |
| Browser test to copy from | `tests/browser/truth-pass.browser.mjs` (shows how the app runs against local fakes) |

## 4. The look

Onboarding must look like the website (the cadence-ai-one.vercel.app home page), not like the studio.

- Use the website's tokens in `src/app/site.css`: background `--paper`, text `--ink` and `--soft`, accents `--blue`, `--sun`, `--tomato`, `--pine`, `--blush`, `--mint`; fonts `--display` (Funnel Display) and `--text` (Funnel Sans); radii `--r-s`, `--r-m`, `--r-l`; easing `--out`. The Funnel fonts are already loaded for the whole app in `src/app/layout.tsx`; use their CSS variables.
- Reuse the website's parts where they fit: `src/components/site/field.tsx`, `chrome.tsx`, `composer.tsx`.
- One large question per screen, generous space, soft rounded shapes like the home page. No grids of boxes, no card inside a card, no dashboard chrome.
- Works at 375 px wide and at 1280 px. Keyboard works everywhere. Every button and input has a clear label.
- Only onboarding changes its look. Do not restyle the studio.

## 5. The steps

Split the page into one component per step in `src/components/onboarding/` (`StepWelcome.tsx`, `StepWebsite.tsx`, `StepPlatforms.tsx`, `StepCompetitors.tsx`, `StepBrandKit.tsx`, `StepTaste.tsx`, `StepResearch.tsx`, `StepPlayback.tsx`). `page.tsx` becomes the thin controller.

Every step has a progress bar ("Step 3 of 8"), Back and Continue. Steps 4 and 6 also have "Do this later". Anything entered or uploaded can be edited or removed (× labelled "Remove {name}").

**Saving progress.** Add `onboarding?: { step: number; done: string[]; startedAt: string; finishedAt?: string }` to `BrandInfo`. Write it, and the step's data, after every Continue, then call `flushBrandSync`. Opening `/onboarding/v2` with an unfinished brand resumes at its saved step. Set `finishedAt` at the end. A brand with `finishedAt`, or a brand made before this change (no `onboarding` field but research already approved), never sees onboarding again. Do not confuse this with `BrandData.onboardingStage` (the studio's own setup stages: research, fork, strategy, visual_kit, calendar, live): leave that field and its logic as they are.

### Step 1. Welcome

What BLANC will do, that it takes about 10 minutes, and that it works best with the owner's full attention for those minutes. One button: Start.

### Step 2. Your website

- Brand name and website. Nothing else. (An optional "Add a brand deck or document" link opens the existing upload.)
- **On Continue, create the brand straight away** with `createBrand` (name, website, the rest empty) and `flushBrandSync`, so every later step has a brand to save into. Today the brand is only created after research finishes; that must change, because research now runs in the background while the owner carries on.
- Start research in the background (the same calls as today). When it finishes, write its results into the brand exactly as today's code does (`platforms` excepted: the owner chooses those in step 3). Show quiet progress in a corner ("Reading your website…"), never a blocking spinner.
- If the save hits a billing block, show `BillingMessage` and stop there, as today.

### Step 3. Your platforms

- Tick the platforms the brand will post on: Instagram, LinkedIn, Facebook, X. Saved to `BrandInfo.platforms`. The strategy and the calendar must use exactly these (BLA-19). Find where the strategy chooses platforms today (`suggestedPlatforms`, `generateSocialStrategy` in `src/actions/strategy.ts`) and make it follow the ticks.
- For each ticked platform, the brand's own page, **filled in by BLANC** with `findPages` (section 6) on the brand's name and website. The owner confirms or fixes it. A page BLANC couldn't find shows "Not found" and an optional box to paste the link. Saved to `BrandInfo.platformHandles`.
- "Connect" (optional, per platform) opens in a popup or a new tab, never the same tab, and BLANC stays on this step (BLA-13). After connecting, the row shows "Connected".

### Step 4. Your competitors

"Who do you watch?" Two ways in, side by side. The owner can use both.

- **Scan for competitors.** A button. BLANC searches the web (`scanCompetitors`, section 6) and shows 5 to 8 it found. Each shows the name, website, one line on why it is a competitor, and its page per ticked platform. While it runs: "Looking for brands like {brand}…" (30 to 60 seconds). If it finds nothing or fails: "Couldn't find competitors this time. Add them yourself below." and the owner carries on.
  - For each one: **Keep**, **Remove**, or edit (name, page links) before keeping. "Keep all" is allowed. Nothing found is added until the owner clicks.
  - "Scan again" runs a fresh search and passes the names already kept or removed as `exclude`, so removed ones never come back.
- **Add your own.** The owner types only the name (and the website if they know it). BLANC fills in the pages with `findPages`. Not found → "Not found" plus an optional paste box. The owner never has to look up handles.
- One list, at most 5. Saved to `BrandInfo.competitorHandles` (`CompetitorHandle`: `id`, `name`, `handles`, `addedAt`). Handles use the keys `instagram`, `linkedin`, `facebook`, `x`.
- The owner confirms the list with "These are my competitors". That sets `approvedAt` on each. Only approved competitors are ever pulled (the competitor agent already checks `approvedAt`).
- Optional ("Do this later").

### Step 5. Your brand kit

One editable page, drafted by BLANC from the research and the website, corrected by the owner (BLA-102). The same page is added to Brand Brain (`BrandBrainWorkspace.tsx`) so it can be changed any time.

Store it in `BrandVisualKit`, adding these fields (keep the existing ones and keep them in sync, so the studio keeps working):

```ts
colours?: Array<{ hex: string; job: 'background' | 'text' | 'headline' | 'accent' | 'other'; note?: string }>  // also write palette = colours.map(c => c.hex)
voice?: { oneLine: string; useWords: string[]; neverWords: string[] }
rules?: string[]            // short do and don't lines that can be checked
missing?: string[]          // what BLANC could not find
approvedAt?: string
```

The page holds:

- **Logo.** Upload, or take the one found on the website. Preview on light and dark.
- **Colours.** 3 to 6, each with its job. Colour pickers. Removable.
- **Font: a searchable dropdown** (BLA-103).
  - The list is Google Fonts (free, open licence). Ship it as a JSON file in the repo (family, category, weights), made once by a script in `scripts/` that reads Google's public font metadata. Write the source URL into the script. No API key at runtime.
  - Each option previews the brand's name in that font.
  - A server action reads the brand website's CSS for its font family and preselects it if it is on the list, otherwise the closest free match in the same category (serif, sans, display, mono), with the line "Your site uses {font}. The closest free match is {match}."
  - On choosing, the server downloads the font file (woff2, from Google's font CSS) into the `brand-media` bucket and saves `font` and `fontUrl`. Every picture and export then uses that file.
  - Paid fonts can't be downloaded: offer the closest free match, or "Upload a font file you're licensed to use".
- **Product photos** (optional). Upload real photos of the product. Saved to `productShots`. The taste cards use them.
- **Voice:** one line, words to use, words never to use.
- **Do and don't rules.**
- Anything BLANC could not find is shown as **missing**, never invented.
- One button approves the kit (`approvedAt`).
- **Every agent gets the whole kit.** Remove the 220-character cut in `fal-visual-router.ts` for the brand brief and pass the kit in full to the copy writer, the art director and the checker. If the kit is very long, summarise it with a clear limit and log when that happens.

### Step 6. Your taste: swipe cards (BLA-29)

About 20 cards, about a minute.

- **Answers:** swipe right "Like", up "Love", left "No", down "Skip, not sure". Buttons for the same four, and the arrow keys. Use pointer events; no swipe library unless really needed.
- **What the cards are.** Pictures made for this brand with GPT Image 2, through the same `picture_start` / `picture_poll` route the post screen uses, using the logo, product photos (if any) and research. Each card deliberately differs on the choices being tested: real photo vs illustration, people vs graphics, calm vs bold, light vs dark, close-up vs wide, real people vs no faces. Take the starting looks from `libraryVibeClusters()` (the curated library's clusters) so they are real, distinct looks. If `startFalVisualAction` needs a whole post and doesn't fit a card, add a small server action `startTasteCard` / `pollTasteCard` in `src/actions/taste.ts` that calls `startFalVisualJob` / `pollFalVisualJob` from `fal-visual-router.ts` directly, with the same brand checks and billing checks the post route uses.
- Tag each card with what it tests: the `STYLE_PATTERN_FIELDS` keys plus `mix: 'graphics' | 'people' | 'balance'` and `faces: 'real' | 'none'`.
- **Never show other brands' posts or internet pictures to the owner.** Cards are ours. Store them in `brand-media`.
- **When they are made.** Start making them in the background as soon as step 2 is done (the logo and product photos from step 5 improve later cards; it is fine if early cards don't have them). Make the first 8 spread across the looks. After the owner's first 8 answers, the next cards lean towards the liked looks, with one contrast card in every four.
- **Cost:** about 20 pictures at about $0.05, roughly $1 per brand. Say "BLANC is making about 20 pictures for you" on the step. If billing blocks pictures, say so with `BillingMessage` and let the owner skip.
- **If cards aren't ready yet**, show the ones that are and a quiet "More coming…".
- **Result.**
  - Loved and liked cards are added to `styleScreenshots` (they become the brand's style references).
  - The combined tags are written into `imageProfile` (`feel`, `people`, `settings`, `avoid`).
  - Every answer is saved as `BrandInfo.tasteAnswers: Array<{ cardId: string; url: string; tags: Record<string, string>; answer: 'love' | 'like' | 'no' | 'skip'; at: string }>` (the later "taste test anytime", BLA-104, builds on this).
  - Show one line back: "Calm, mostly graphic, no faces, warm colours. Right?" Yes / Change. "Change" lets them flip each part.
- Build the swipe as one reusable component, `src/components/onboarding/TasteSwipe.tsx`, because BLA-104 will open it from the navigation later.

### Step 7. What BLANC found

- Research ran in the background. Show it section by section in plain words (what the brand sells, who for, positioning, tone, offers), each editable, keeping today's "edit or refine with AI" behaviour from the `review` screen. If research isn't finished, show its progress here.
- Then the audit (`runOnboardingAudit`, section 6): for the brand and each approved competitor, per platform: posts read, the usual likes plus comments, the best and worst posts (thumbnail, likes, comments, link), and what the best posts share that the worst don't, worded "Try …".
  - Not enough data: say so ("Only 6 posts with likes, not enough to call winners") and show no winners.
  - While it runs, say what is happening ("Reading 20 LinkedIn posts from Hootsuite").
  - A platform that failed: "Couldn't read Facebook for {name}, moving on." Never block the owner.
- One button: "Looks right". It calls `commitVerifiedResearch` as today and saves the audit to `BrandInfo.onboardingAudit`.

### Step 8. Playback

One sentence that sums up the setup, with Yes / Change:

"{Brand}: calm and plain-spoken, mostly graphic with no faces, posting on LinkedIn and Instagram, watching Hootsuite and Buffer. Right?"

- Change → back to the step that holds that part.
- Yes → set `onboarding.finishedAt` and go to `/offers?onboarding=1&brandId=…` exactly as today. Products and prices stay a separate step after onboarding; the offers page already continues into the studio.

### Not in this brief

- More questions (goal details, customer words, proof, voice note): BLA-105, not decided. Keep today's one-line goal as an optional field on step 2; add nothing else.
- The audit as slides in the strategy deck: later, by Claude.
- The calendar and post-screen changes: the next brief.

## 6. Contracts for Claude's code

Claude is writing these in `src/lib/competitors/` with matching server actions. Until they land, call them through one adapter file, `src/components/onboarding/onboarding-api.ts`, which returns canned data from `src/components/onboarding/fakes.ts` when `process.env.NEXT_PUBLIC_ONBOARDING_FAKES === '1'`. When Claude's code lands, the adapter imports the real actions and nothing else changes.

```ts
// src/lib/competitors/scan.ts
export type Platform = 'instagram' | 'linkedin' | 'facebook' | 'x'

export type FoundPages = {
  name: string
  website?: string
  why?: string                                   // one plain line, only for scanned competitors
  handles: Partial<Record<Platform, string>>     // only links that look right; a missing key means not found
}

export type CompetitorScan = {
  status: 'found' | 'none' | 'failed'
  competitors: FoundPages[]                      // empty when none or failed
}

// Search the web for this brand's competitors. exclude = names already kept or removed.
scanCompetitors(brandId: string, exclude?: string[]): Promise<CompetitorScan>

// Find the pages of one brand by name (and website if known). Used for competitors and for the brand itself.
findPages(brandId: string, name: string, website?: string): Promise<FoundPages | null>
```

```ts
// src/lib/competitors/audit.ts
export type AuditPost = {
  link: string
  date: string            // YYYY-MM-DD
  format: string          // 'Static' | 'Carousel' | 'Reel' | 'Video' | 'Text' | ...
  firstLine?: string
  likes?: number
  comments?: number
  picture?: string        // thumbnail URL, may be missing
}

export type AuditAccount = {
  side: 'brand' | 'competitor'
  name: string
  platform: 'instagram' | 'linkedin' | 'facebook'
  status: 'read' | 'failed' | 'skipped'
  postsRead: number
  usual: number | null    // median likes + comments; null when too few posts
  enoughData: boolean
  best: AuditPost[]       // up to 5
  worst: AuditPost[]      // up to 5
  tryThis: string[]       // seen in at least 3 of the best and none of the worst, worded "Try ..."
  note?: string           // plain explanation, e.g. why there is not enough data
}

export type OnboardingAudit = { ranAt: string; accounts: AuditAccount[] }

runOnboardingAudit(brandId: string): Promise<OnboardingAudit>
```

The fakes must cover: a scan that finds 6, a scan that fails, `findPages` finding 2 of 3 platforms, and an audit with one normal account, one "not enough data" account and one failed platform.

## 7. Done when

- `npx tsc --noEmit -p .`, `npx eslint <changed files>`, `npm run test:v2` and `npm run build` all pass.
- A new browser test, `tests/browser/onboarding.browser.mjs`, run like `truth-pass.browser.mjs` (local fakes, plus `NEXT_PUBLIC_ONBOARDING_FAKES=1`), walks all 8 steps at 375 px and at 1280 px:
  - ticks 2 platforms and sees the brand's pages filled in;
  - runs the competitor scan, keeps one, removes one, edits one's link, adds one by name and sees its pages filled in, scans again and does not see the removed one, confirms the list;
  - picks a font from the dropdown, adds and removes a colour, approves the kit;
  - answers 20 cards with swipes and keys;
  - sees the audit with one "not enough data" account and one failed platform;
  - says Yes on the playback and lands on `/offers?onboarding=1`;
  - reloads in the middle of step 5 and finds everything entered so far.
- Screenshots of every step at both widths saved to the test's output folder. Look at every one.
- Removing anything (logo, colour, competitor, uploaded file) stays removed after a reload.
- Connecting a platform never leaves the BLANC tab.
- An art director request in a test contains the whole brand kit, not 220 characters.
- An existing brand that finished onboarding before this change opens the studio as before.
- `briefs/onboarding-brief-handback.md` says what was done, what was skipped and why, any package added, and what Yash should click to check.
