# Onboarding Brief Handback

## Plan (written before coding)

### Conflicts and reconciliations found against the codebase

None of the items below changed what the owner sees unexpectedly:

1. **Step 2 fields (internal note in brief):** Section 5 Step 2 mentions "Brand name and website. Nothing else. (An optional 'Add a brand deck or document' link opens the existing upload.)", while "Not in this brief" clarifies "Keep today's one-line goal as an optional field on step 2; add nothing else." Implemented Brand name, Website, optional one-line goal, and optional "Add a brand deck or document" upload. Dropped the old Industry and Instagram Handle inputs from Step 2.
2. **X (Twitter) Connect button in Step 3:** Only Meta (`/api/auth/meta/connect`, covering Instagram and Facebook) and LinkedIn (`/api/auth/linkedin/connect`) have OAuth connect endpoints in the repo (matching Section 3). There is no X OAuth route. Shown the optional "Connect" popup button for Instagram, Facebook, and LinkedIn; X shows its discovered/editable page link and a plain note ("Direct posting comes later").
3. **OAuth callback redirect vs staying on Step 3:** `/api/auth/meta/callback` and `/api/auth/linkedin/callback` redirected to `/studio?tab=connectors`. Added optional `?popup=1` support (persisted via short-lived httpOnly cookie `blanc_oauth_popup`) on Meta and LinkedIn connect/callback routes so popups from onboarding notify `window.opener` via `postMessage` and close without leaving the BLANC tab, while Studio's non-popup Connect flow still redirects to `/studio` unchanged.
4. **Platform ticks vs `selectChannelNativePlatforms` test (`tests/v2-suite.test.mjs`):** `tests/v2-suite.test.mjs` explicitly asserts that `selectChannelNativePlatforms('Mumbai QSR', 'Visits and orders', ['LinkedIn', 'Instagram'])` strips LinkedIn. Kept `selectChannelNativePlatforms` intact for legacy fallback when `brandInfo.platforms` is empty, and added `resolveBrandPlatforms` in `src/lib/brand-kit.ts` so strategy and calendar generation (`src/actions/strategy.ts`, `src/actions/agencySuite.ts`) strictly follow `BrandInfo.platforms` whenever the owner ticked them (BLA-19).
5. **`CompetitorHandle.approvedAt` and URL format:** `src/lib/competitors/data.ts` augments `CompetitorHandle` via `declare module '@/stores/brand'` with `approvedAt?: string` and validates full `https://...` URLs via `profileLink()`. Added matching optional `approvedAt`, `website`, and `why` fields directly on `CompetitorHandle` in `src/stores/brand.ts` (zero changes in `src/lib/competitors/`), and stored full `https://...` profile URLs.
6. **`tests/v2-suite.test.mjs` hygiene rules:** All created and edited `.ts`/`.tsx` files contain zero em-dashes (`\u2014`), zero en-dashes (`\u2013`), and zero legacy terms.

---

## What was done

### 1. Store, contracts, and Brand Kit plumbing
- `src/lib/onboarding-contracts.ts`: Re-exports the Section 6 competitor/audit types directly from `@/lib/competitors/scan` and `@/lib/competitors/audit`, plus defines `OnboardingProgress`, `TasteAnswer`, `TasteCard`, `BrandKitColour`, and `BrandKitVoice`.
- `src/stores/brand.ts`: Added `onboarding`, `tasteAnswers`, `onboardingAudit` to `BrandInfo`; added `colours`, `voice`, `rules`, `missing`, `approvedAt` to `BrandVisualKit` (kept all existing fields); added `website`, `why`, `approvedAt` to `CompetitorHandle`; added brand-scoped `setBrandInfoForBrand` and `setResearchDataForBrand`.
- `src/lib/image-profile.ts`: Updated `imageProfile()` to read role-tagged `kit.colours` (`background`, `accent`, `text`/`headline`) while staying backward-compatible with `kit.palette`.
- `src/lib/brand-kit.ts`: Added `formatBrandKitForAgent` (full Brand Kit with generous 4,000-char limit and logged summarisation `[BLANC:brand-kit]` when very long), `syncVisualKitPalette`, `summariseTasteAnswers`, `buildPlaybackSentence`, `isOnboardingComplete`, and `resolveBrandPlatforms`.
- `src/components/onboarding/onboarding-api.ts` & `src/components/onboarding/fakes.ts`: Single adapter importing `scanCompetitors`, `findPages`, and `runOnboardingAudit` from `@/lib/competitors/actions` (with types from `@/lib/competitors/scan` and `@/lib/competitors/audit`) plus website kit detection, font download, taste cards, and background research. Under `NEXT_PUBLIC_ONBOARDING_FAKES=1`, returns deterministic local fakes covering: 6 competitors found + `exclude` filtering + scan failure; `findPages` finding 2 of 3 platforms; audit with 1 normal account, 1 "not enough data" account, and 1 failed platform; 20 local SVG taste cards (never other brands' posts).

### 2. Full Brand Kit to every agent, platform fidelity, and popup OAuth
- `src/lib/fal-visual-router.ts`: Removed the 220-character truncation on `visualKit.externalBrief` (and widened scene field `clean` limit from 220 to 600) and wired `formatBrandKitForAgent`.
- `src/lib/art-director.ts`: Added `visualKit` to `sceneRequest`/`directScene` so the Art Director receives the entire Brand Kit.
- `src/lib/agent-runtime.ts` & `src/lib/specialist-agents.ts`: Passed the full Brand Kit (including `voice.neverWords` and `rules`) to the Copywriter via `buildScopedBrainContext`.
- `src/lib/post-audit.ts` & `src/lib/verification-agent.ts`: Passed the full Brand Kit, rules, and `neverWords` into the deterministic + adversarial Checker.
- `src/actions/agencySuite.ts`, `src/actions/strategy.ts`, `src/app/(dashboard)/studio/page.tsx`: Wired `visualKit` through production/verification/image actions and enforced `resolveBrandPlatforms` so strategy decks, social strategies, 2-week calendars, and full-month calendars follow the owner's Step 3 platform ticks verbatim.
- `src/lib/server/oauth-finish.ts`, `src/app/api/auth/meta/*`, `src/app/api/auth/linkedin/*`: Added `?popup=1` popup callback mode so connecting Meta or LinkedIn in Step 3 never navigates away from the BLANC tab.

### 3. Google Fonts catalog, website Brand Kit detection, and Taste Card actions
- `scripts/fetch-google-fonts.mjs` & `src/lib/google-fonts.json`: Script reading Google Fonts public metadata (`https://fonts.google.com/metadata/fonts`, no API key) that generated 1,961 Google Fonts (`family`, `category`, `weights`) shipped in the repo.
- `src/lib/google-fonts.ts`: Search + exact/closest-free-match helper producing `"Your site uses {font}. The closest free match is {match}."`.
- `src/actions/brandKit.ts` & `src/app/api/media/font/route.ts`: Server actions to inspect the website's HTML/CSS for font, logo, and colours (marking anything unfound in `missing`), download selected Google Font `.woff2` files into Supabase Storage `brand-media`, and upload licensed custom font files (`.woff2`, `.woff`, `.ttf`, `.otf`) into `brand-media`.
- `src/actions/taste.ts`: `getTasteCardPlanAction` (grounded in `libraryVibeClusters()`, all `STYLE_PATTERN_FIELDS` + `mix` + `faces`, first 8 diverse, cards 9-20 adaptive with 1 contrast card in every 4), plus `startTasteCardAction` and `pollTasteCardAction` calling `startFalVisualJob` / `pollFalVisualJob` with brand/billing checks and saving images into `brand-media`.

### 4. Reusable Brand Kit editor, Taste Swipe, and Brand Brain integration
- `src/components/onboarding/BrandKitEditor.tsx`: Editable Brand Kit page with logo upload + light/dark preview, 3 to 6 colours with job pickers, searchable Google Fonts dropdown previewing the brand's own name in each font + licensed font upload, product photos, voice (`oneLine`, `useWords`, `neverWords`), do/don't rules, honest missing notices, and one-click Approve.
- `src/components/studio/BrandBrainWorkspace.tsx` & `src/app/(dashboard)/studio/page.tsx`: Added a `"Brand Kit"` tab inside Brand Brain using the same `BrandKitEditor` (`variant="studio"` so Studio styling stays untouched).
- `src/components/onboarding/TasteSwipe.tsx`: Reusable pointer-event swipe deck + buttons + arrow keys (`ArrowRight` Like, `ArrowUp` Love, `ArrowLeft` No, `ArrowDown` Skip), undo, billing fallback (`BillingMessage`), `"More coming..."` quiet status, and one-line summary with Yes / Change trait flippers.

### 5. Eight-step onboarding with website look
- `src/components/onboarding/onboarding.css` & `StepWelcome.tsx` through `StepPlayback.tsx`: Website tokens from `src/app/site.css` (`--paper`, `--ink`, `--soft`, `--blue`, `--sun`, `--tomato`, `--pine`, `--blush`, `--mint`, `--display`, `--text`, `--r-s`, `--r-m`, `--r-l`, `--out`), reusing `Logo` and `Field` from `src/components/site/`.
- `src/app/(dashboard)/onboarding/v2/page.tsx`: Thin controller creating the brand straight away on Step 2 Continue, running research, Brand Kit detection, and taste card wave 1 in the background with a quiet corner pill, saving progress via `flushBrandSync` after every step/edit, resuming at the saved step after IndexedDB hydration on reload, redirecting finished/legacy brands straight to `/studio`, and finishing Step 8 into `/offers?onboarding=1&brandId=...`.
- `src/app/(dashboard)/dashboard/page.tsx`: New Brand Kickoff navigates to `/onboarding/v2?new=1`; clicking an unfinished brand resumes `/onboarding/v2?brandId=...`; finished and legacy brands open `/studio?brandId=...` as before.

---

## What was skipped and why

- **Direct X (Twitter) OAuth connect in Step 3:** No X OAuth route exists in `src/app/api/auth/` (Section 3 lists Meta and LinkedIn only). X is tickable, its page link is discovered/editable, and it shows "Direct posting comes later" instead of a broken Connect button.
- **No npm packages added.** Swipe uses native Pointer Events, Google Fonts metadata is fetched with Node's built-in `fetch`, and browser tests use headless Chrome over CDP.

---

## Checks run

- `npx tsc --noEmit -p .`: **passed** (0 errors)
- `npx eslint` on all changed and new files: **passed** (0 errors)
- `npm run test:v2`: **passed** (359 / 359 tests, including 8 tests in `tests/onboarding.test.mjs`)
- `npm run build`: **passed** (Next.js 16.2.1 Turbopack production build clean)
- `node tests/browser/onboarding.browser.mjs`: **passed** at both `1280x960` and `375x812`, including:
  - Step 1 verifying on 375px that living shapes sit cleanly below the text area with zero overlap
  - Step 2 verifying neutral `"e.g. Northwind Coffee"` placeholder
  - Step 3 ticking 2 platforms, pages auto-filled, verifying `"Paste the full LinkedIn page link"` hint on a bare handle and clearing on a full URL, Connect opening popup without leaving BLANC tab
  - Step 4 scanning 6 competitors, keeping one, removing one, editing one's link, adding one by name (`Linear`) with auto-filled pages, scanning again without seeing the removed one, confirming list
  - Step 5 verifying font search input left padding clears the search icon, verifying Google Fonts `css2` stylesheets load for visible options and chosen `Fraunces`, adding/removing a colour, removing logo, approving kit, **reloading mid-Step 5** and verifying chosen font, approval, and removals all survive reload
  - Step 6 answering all 20 cards with real pointer swipes (first 4) and arrow keys (remaining 16), flipping `Calm` -> `Bold` via `Change`, and saving
  - Step 7 verifying Research sections + Audit (normal account with thumbnails, `"1 comment"` singular formatting, `"Try ..."` tips, `"Only 6 posts with likes, not enough to call winners"`, and `"Couldn't read Facebook..."`)
  - Step 8 verifying playback sentence reflects the edited `bold` look and landing on `/offers?onboarding=1`
  - Existing legacy finished brand opening Studio directly and never re-entering onboarding

### Review pass fixes applied
- **Security:** `detectWebsiteBrandKitAction` checks `checkBrandAccess(brandId, 'edit')` first and reads the website exclusively via `extractWebsiteContent` from `@/lib/jina` (no direct server `fetch` to owner URLs); `selectGoogleFontAction` returns `{ ok: false, error }` immediately when `checkBrandAccess` fails and uses `redirect: 'manual'`; `startTasteCardAction` ignores any client `subjectPrompt`, rebuilds the plan server-side with `getTasteCardPlanAction`, and rejects unknown `cardId`s; Meta and LinkedIn connect routes delete `blanc_oauth_popup` when `popup !== '1'`.
- **UI and copy:** `BrandKitEditor` loads Google Fonts `css2` (`display=swap`, valid families without incompatible weight suffixes) via `IntersectionObserver` for visible options plus the chosen font, and adds 42px left padding so the search icon never overlaps typed text; `buildPlaybackSentence` prefers saved `imageProfile.feel` over re-summarising raw `tasteAnswers` (and `TasteSwipe` restores saved traits); `StepWelcome` places living shapes cleanly below copy on narrow screens (`<= 720px`); `StepResearch` uses singular/plural `like`/`likes`, `comment`/`comments`, `post`/`posts`; `StepWebsite` uses `"e.g. Northwind Coffee"`; `StepPlatforms` shows `"Paste the full LinkedIn page link"` when LinkedIn is not a full `/company/...` or `/in/...` URL.

---

## What Yash should click to check

Run locally with fakes (`NEXT_PUBLIC_ONBOARDING_FAKES=1 npm run dev`) or open `/onboarding/v2?new=1`:

1. **Step 1 (Welcome):** Check the website warm-paper look, Blanc logo, living shapes, and "Step 1 of 8" progress bar, then click **Start**.
2. **Step 2 (Website):** Enter a brand name and website (try typing on the home page first to see the website carry over), optionally click **Add a brand deck or document** and remove an attached file, then click **Continue**. Notice the quiet corner pill (`Reading your website...`) without blocking.
3. **Step 3 (Platforms):** Tick Instagram and LinkedIn; confirm pages fill in automatically. Click **Connect LinkedIn** or **Connect Instagram** and verify it opens a popup while BLANC stays on Step 3. Tick Facebook to see `"Not found"` + optional paste box.
4. **Step 4 (Competitors):** Click **Scan for competitors**, keep one, remove one, edit one's link, add another by name on the right, click **Scan again** to verify the removed brand does not come back, and click **These are my competitors**.
5. **Step 5 (Brand kit):** Check the logo on light/dark, add and remove a colour, open the font dropdown and search for a font (notice your brand name previewed in each font and the site-font match note), click **Approve brand kit**, then **reload the browser** and verify everything kept and removed is intact.
6. **Step 6 (Taste):** Swipe a few cards with mouse/touch and answer the rest with Left/Right/Up/Down arrow keys; on the summary card try **Change** to flip traits, then confirm.
7. **Step 7 (What BLANC found):** Try **Edit** and **Edit with AI** on a research section, review the audit cards (normal account, thin "Only 6 posts" account, failed platform notice), and click **Looks right**.
8. **Step 8 (Playback):** Try **Change** to see the step jump pills, then click **Yes** and confirm it lands on `/offers?onboarding=1&brandId=...`.
9. **Studio & Brand Brain:** Open an existing finished brand from `/dashboard` to confirm it goes straight to `/studio` untouched, then open **Brand Brain -> Brand Kit** to confirm the editable Brand Kit is available anytime.
