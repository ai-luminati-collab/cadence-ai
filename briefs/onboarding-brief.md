# BLANC build brief 3: onboarding, one step at a time

Give this whole file to the agent doing the work. It is self-contained. Sections 0 to 2 of `briefs/post-screen-pictures-brief.md` (context, rules, file map) also apply. Every change is for every brand. Gist is only the test brand.

## 0. What this is for

A new owner signs up and, in one sitting, BLANC learns their brand, their taste and their competitors. At the end it shows a short audit and builds the plan. Today onboarding is a few crowded screens (`preflight` → `drop` → research → `review`), and some steps happen later inside the studio (`VisualKitStage`). There is no way to add competitors, no taste test, and the font is two text boxes.

The goal: one step per screen, in the order a person would want, everything they enter can be changed or removed, and a new owner gets through it without help.

## 1. Rules for this brief

- Same rules as brief 1, section 1. In short: never read or print keys, never commit `.env`, do not push, commit on `feat/checked-knowledge` and tell Yash what to check.
- Spending real picture or Apify credits needs Yash's OK. Tests use fakes.
- Plain words on screen. No internal terms ("cartridge", "dossier", "verification", "deliverable", "Creative Director kickoff").
- **Do not change anything in `src/lib/competitors/`.** Claude owns that folder and is building the audit there at the same time (section 4, step 6). Build the screens against the contract in section 5 and a fake.
- Keep the onboarding route `/onboarding/v2` and the legacy redirect. Save progress after every step, so a reload or "do later" never loses work.

## 2. The look

Onboarding must look like the website (cadence-ai-one.vercel.app home page), not like the studio's grey panels.

- Use the website's tokens in `src/app/site.css`: paper background `--paper`, ink `--ink`, accents `--blue`, `--sun`, `--tomato`, `--pine`, `--blush`, `--mint`; fonts `--display` (Funnel Display) and `--text` (Funnel Sans); radii `--r-s`, `--r-m`, `--r-l`; easing `--out`.
- Reuse the website's own parts where they fit: `src/components/site/field.tsx`, `chrome.tsx`, `composer.tsx`.
- One large question per screen, generous space, soft rounded shapes like the home page. No grids of boxes, no "card inside a card", no dashboard chrome.
- Works on a phone (375 px wide) and on a desktop. Keyboard works everywhere. Every button has a clear label.
- Only the onboarding screens change their look. Do not restyle the studio.

## 3. Where things are

| What | File |
|---|---|
| Onboarding today (one 923-line page) | `src/app/(dashboard)/onboarding/v2/page.tsx` |
| Onboarding questions action | `src/actions/onboardingQuestions.ts` |
| Brand research | `src/actions/research.ts` (`researchBrand`, `startBrandDeepResearch`, `pollDeepResearch`) |
| Saving the approved research | `commitVerifiedResearch` in `src/actions/agencySuite.ts` |
| Logo, font, references (in studio today) | `src/components/studio/VisualKitStage.tsx` |
| Brand Brain screen | `src/components/studio/BrandBrainWorkspace.tsx` |
| Brand types | `src/stores/brand.ts`: `BrandInfo` (`website`, `platforms`, `platformHandles`, `competitorHandles`), `BrandVisualKit` (`font`, `fontUrl`, `logoDataUrl`, `palette`, `styleScreenshots`), `CompetitorHandle` |
| Style patterns read from pictures | `src/lib/style-patterns.ts` |
| Brand picture profile | `src/lib/image-profile.ts` (`imageProfile` on the brand) |
| Where the brand brief is cut to 220 characters | `src/lib/fal-visual-router.ts` lines ~71 and ~125 |
| Connect Meta / LinkedIn | `src/app/api/auth/meta/connect/route.ts` and the LinkedIn equivalent |
| Website tokens | `src/app/site.css` |
| Browser test | `tests/browser/truth-pass.browser.mjs` |

Split the page into one component per step under `src/components/onboarding/` (for example `StepWebsite.tsx`, `StepBrandKit.tsx`, ...). Keep `page.tsx` as the thin step controller.

## 4. The steps, in this order

Every step has: a progress bar ("Step 3 of 8"), Back, Continue, and "Do this later" where the step is optional. Everything entered or uploaded can be edited or removed (× with the label "Remove {name}").

### Step 1. Welcome

One screen: what BLANC will do, that it takes about 10 minutes, and that it works best with the owner's full attention for those minutes. One button: Start.

### Step 2. Your website

- Brand name and website. Nothing else on this screen.
- On Continue, research starts in the background (`researchBrand` / deep research, as today) and the owner moves on. Show quiet progress in the corner, not a blocking spinner.
- An optional "Add a brand deck or document" link opens the existing upload.

### Step 3. Your platforms

- Tick the platforms the brand will post on: Instagram, LinkedIn, Facebook, X. Saved to `BrandInfo.platforms`. The strategy and calendar must use exactly these (fixes BLA-19). Check where the strategy picks platforms today and make it follow the ticks.
- For each ticked platform, the brand's own page, filled in by BLANC (the same `findCompetitorPages` lookup from section 5, run on the brand's own name and website). The owner only confirms or fixes it; a page BLANC couldn't find shows an empty box to paste the link. Saved to `BrandInfo.platformHandles`. Check each link's shape on entry (use `profileLink()` from `src/lib/competitors/data.ts`: import it, do not edit it) and say plainly when one looks wrong.
- "Connect Instagram / LinkedIn" (optional) opens in a popup or new tab, never the same tab, and BLANC stays where the owner was (fixes BLA-13). After connecting, the step shows "Connected".

### Step 4. Your competitors

"Who do you watch?" Two ways in, side by side, and the owner can use both:

- **Scan for competitors.** A button. BLANC searches the web for this brand's competitors (`scanCompetitors(brandId)`, section 5, built by Claude) and shows what it found, about 5 to 8, as a list. Each one shows the name, website, why BLANC thinks it is a competitor (one line), and the pages it found per platform. While it runs: "Looking for brands like {brand} …", about 30 to 60 seconds. If it finds nothing or fails: "Couldn't find competitors this time. Add them yourself below." and the owner carries on.
  - For each found competitor the owner can **Keep** it, **Remove** it, or edit any of its fields (name, page links) before keeping. A found page link that looks wrong is shown as missing, never guessed.
  - Nothing found by the scan is added until the owner clicks Keep. "Keep all" is allowed.
  - "Scan again" runs a fresh search and never brings back ones the owner removed.
- **Add your own.** The owner types only the competitor's name (and the website if they know it). BLANC finds its pages on each ticked platform itself (`findCompetitorPages`, section 5) and shows them filled in, the same way as a scanned competitor. The owner never has to look up handles. If BLANC can't find a page, that platform shows "Not found" with an optional box to paste the link.

Both kinds end up in one list, at most 5. Saved to `BrandInfo.competitorHandles` (`CompetitorHandle`: `id`, `name`, `handles`, `addedAt`). Any of them can be edited or removed at any time.

- The owner confirms the list with one button, "These are my competitors". That sets `approvedAt` on each one. Only approved competitors are ever pulled (the competitor agent already checks `approvedAt`).
- Optional step ("Do this later").

### Step 5. Your brand kit

One editable page, drafted by BLANC from the research and the website, corrected by the owner (BLA-102). The same page lives in Brand Brain afterwards (add it to `BrandBrainWorkspace.tsx`), so the owner can change it any time.

It holds:
- **Logo.** Upload or take the one found on the website. Preview on light and dark.
- **Colours.** 3 to 6 colours, each with its job ("background", "headline", "accent"). Colour pickers, removable.
- **Font: a searchable dropdown** (BLA-103), not text boxes.
  - The list is Google Fonts (free, open licence). Ship the list as a JSON file in the repo (family, category, weights), made once by a script that reads Google's public font metadata. No API key at runtime.
  - Each option previews the brand name in that font.
  - BLANC reads the website's CSS for its font family and preselects it if it is on the list, or the closest free match (same category: serif, sans, display, mono) with the line "Your site uses {font}. The closest free match is {match}."
  - On choosing, BLANC downloads the font file (woff2 from Google's font CSS), stores it in Supabase storage, and saves `BrandVisualKit.font` and `fontUrl`. Every picture and export uses that file.
  - Paid fonts cannot be downloaded: offer the closest free match, or "Upload a font file you are licensed to use".
- **Voice.** How the brand sounds in one line, words to use, words never to use.
- **Do and don't rules.** Short, checkable lines ("Never show prices in pictures").
- Anything BLANC could not find is shown as **missing**, never invented.
- The owner approves the kit with one button.
- **Every agent gets the whole kit.** Remove the 220-character cut in `fal-visual-router.ts` for the brand brief and pass the kit in full to the copy writer, the art director and the checker. Check token size stays sane; summarise only if over a clear limit, and log when that happens.

### Step 6. Your taste: swipe cards (BLA-29)

About 20 cards, about a minute. Each card is a picture made for this brand.

- **Answers:** swipe right "Like", swipe up "Love", swipe left "No", swipe down "Skip, not sure". Buttons for the same four on desktop, and keyboard arrows.
- **The cards are made by BLANC**, with GPT Image 2, from the brand's product (logo, product photos, research), in deliberately different looks: real photo vs illustration, people vs graphics, calm vs bold, light vs dark, close-up vs wide, real people vs no faces. Each card is tagged with what it tests (use the `style-patterns.ts` keys plus `people: real | ai | none` and `mix: graphics | people | balance`).
- **Never show other brands' posts or internet pictures to users.** Cards are ours. (The 20 internet photos Yash has are for his own testing only.)
- **Narrowing:** after the first 8 cards, the next cards lean towards the looks already liked, with one contrast card in every four so the result is not locked too early.
- **Cost:** about 20 pictures at about $0.05 each, roughly $1 per brand. Show "This makes about 20 pictures" before starting. Make the cards in the background while the owner is on steps 3 to 5, so they are ready when step 6 opens.
- **Result:** loved and liked cards become the brand's style references; the combined tags become the brand's style patterns in `imageProfile`. Show one line back: "Calm, mostly graphic, no faces, warm colours. Right?" with Yes / Change. "Change" lets them flip each part.
- Build the swipe as one reusable component (`src/components/onboarding/TasteSwipe.tsx`), because the same test will later open from the navigation every 45 to 60 days (BLA-104, not part of this brief).

### Step 7. Research and audit

- While the owner was on steps 3 to 6, research ran. This screen shows what BLANC found, in plain words, section by section, each editable (what the brand sells, who for, positioning, tone, offers). This replaces today's `review` screen.
- Then the audit, from the contract in section 5: for the brand and each approved competitor, per platform: posts read, the usual interactions, the best and worst posts (thumbnail + likes + comments + link), and what the best posts share that the worst do not, worded as "Try …". When there is not enough data, say so ("Only 6 posts with likes, not enough to call winners") and show no winners.
- While the audit runs, show what is happening ("Reading 20 LinkedIn posts from Hootsuite"). If a platform fails, say "Couldn't read Facebook for {name}, moving on" and continue. Never block the owner.
- One button: "Looks right, build my plan". That calls `commitVerifiedResearch` as today and moves on to the strategy deck, which will show the audit as its first slides (the deck slides are a later task: just pass the audit result into the brand so it is saved).

### Step 8. Playback

One sentence that sums up the whole setup, with Yes / Change:
"{Brand}: calm and plain-spoken, mostly graphic with no faces, posting on LinkedIn and Instagram, watching Hootsuite and Buffer. Right?"

Yes → the strategy deck. Change → back to the step that holds that part.

### Not in this brief

- More questions for the owner (goal details, customer words, proof, voice note): that is BLA-105 and is not decided yet. Keep the one-line goal from today's form; add nothing else.
- The calendar and post-screen changes: next brief.

## 5. The scan and audit contracts (Claude builds these, you build the screens)

### Scan for competitors (step 4)

Claude is writing a server action `scanCompetitors(brandId: string, exclude?: string[])` in `src/lib/competitors/scan.ts`. `exclude` is the names the owner already removed or added, so a new scan does not repeat them. It returns:

```ts
export type FoundCompetitor = {
  name: string
  website?: string
  why: string                                   // one plain line: why it is a competitor
  handles: Partial<Record<'instagram' | 'linkedin' | 'facebook' | 'x', string>>  // only links that look right
}

export type CompetitorScan = {
  status: 'found' | 'none' | 'failed'
  competitors: FoundCompetitor[]                // empty when none or failed
}
```

Same file: `findCompetitorPages(brandId: string, name: string, website?: string): Promise<FoundCompetitor | null>` finds the pages for one competitor the owner typed by name. `null` means nothing was found; the owner can still keep the name and paste links.

### Audit (step 7)

Claude is writing `src/lib/competitors/audit.ts` and a server action `runOnboardingAudit(brandId: string)` that returns this shape. Build the screen against it with a fake that returns this shape. Import the types from `@/lib/competitors/audit` once Claude's commit lands; until then, copy the types into the fake.

```ts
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
  status: 'read' | 'failed' | 'skipped'   // failed = tried and moved on
  postsRead: number
  usual: number | null                    // median likes + comments; null when too few posts
  enoughData: boolean
  best: AuditPost[]                       // up to 5
  worst: AuditPost[]                      // up to 5
  tryThis: string[]                       // patterns in at least 3 of the best and not the worst, worded "Try ..."
  note?: string                           // plain explanation, e.g. why there is not enough data
}

export type OnboardingAudit = {
  ranAt: string           // ISO time
  accounts: AuditAccount[]
}
```

## 6. Done when

- `npx tsc --noEmit -p .`, `npx eslint <changed files>`, `npm run test:v2`, `npm run build` all pass.
- A browser test (fake research, fake pictures, fake audit) walks all 8 steps on a 375 px and a 1280 px screen: adds 2 platforms with handles, runs the competitor scan (fake), keeps one found competitor, removes another, edits a third's link, adds one by typing only its name and sees its pages filled in (fake), scans again and does not see the removed one, approves the list, picks a font from the dropdown, swipes 20 cards, sees the audit with one "not enough data" account and one "failed" platform, and lands on the strategy deck. Reload in the middle of step 5 keeps everything entered so far.
- Screenshots of every step saved to the test's output folder. Look at them.
- Removing anything (logo, colour, competitor, uploaded file) works and stays removed after a reload.
- No same-tab redirect when connecting a platform.
- The art director request in a test contains the whole brand kit, not 220 characters.
- Write what was done, what was skipped and what Yash should click to check into `briefs/onboarding-brief-handback.md`.
