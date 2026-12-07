# BLANC Picture Quality Diagnostic & Before/After Log (Task K / BLA-95)

- **Date:** 2026-12-07
- **Diagnostic Test Brand:** Gist (`brand_1796123984002`, `AI Summariser / Desktop Reading Utility`, LinkedIn + X)
- **Baseline Commit (Before):** `4b8eddb` (live production `cadence-ai-one.vercel.app`)
- **Fix Branch (After):** `feat/checked-knowledge` (tested live on private Vercel Preview `dpl_EaHjPJxL5GwXSZDUz6ZS6ees2Ky8` using real Scaleway Art Director + real fal.ai `openai/gpt-image-2` `quality: "high"`, zero keys read or logged)
- **Brand-Agnostic Scope:** Zero Gist-specific hard-coding. Every fix applies to all brands in BLANC.

---

## Executive Summary of Root Causes Found

Before changing any code, we ran 5 real Gist posts on live production (`4b8eddb`), inspected existing posts across `Prem`, `Ethereal by UG`, and `Kitchens on Highbrook`, tested the live Scaleway Art Director locally, and pulled Vercel runtime logs. We verified **6 concrete root causes**:

1. **100% Guaranteed fal.ai Timeout (`fal-visual-router.ts` + `post-pictures.ts` + `studio-production-client.ts` + `offers/scenes.ts`):**
   - `openai/gpt-image-2` at `quality: "high"` takes **55–135 seconds** on fal.ai.
   - BLANC called the synchronous endpoint `https://fal.run/openai/gpt-image-2` with a hard **`55_000ms` abort** (`36_000ms` for offer scenes!) and a **`110_000ms`** client timeout.
   - **Baseline result:** **0 of 5** Gist posts ever produced an AI photo. Every single attempt timed out at ~80–100s with `"The picture took too long. Please retry."`.
2. **100% Silent Art Director Timeout (`art-director.ts` + `zdr-provider.ts`):**
   - `art_director` (and `caption_options`) called `deepseek-v4.1-flash-1017` on Scaleway with unbounded reasoning (`22.5–30s+` per call) inside a single **`SCENE_TIMEOUT_MS = 25_000`** race covering up to 3 sequential calls (plan + critic + rewrite).
   - Even when Call 1 returned a strong scene in `22.5s`, the critic blew the 25s timer and `Promise.race` threw away `first` and returned `null`, silently falling back to a generic stock prompt (`Editorial picture for a <industry> audience: <topic>`).
3. **Raw JSON Blob Leaked into the GPT Image 2 Prompt (`agencySuite.ts` + `imageGen.ts` + `offers/scenes.ts` + `image-profile.ts`):**
   - Callers appended `describeProfile(imageProfile)` (`{"palette":{"background":"#17212d","accent":"#ffc979","ink":"#fffaf1"},"font":"Arial","logos":0,"feel":"",...}`) verbatim inside `Take inspiration from the brand's style patterns (...)` sent to GPT Image 2.
   - `compileAntiSlopVisualPrompt` also hardcoded `"A real photograph"` even when the Art Director chose an editorial graphic / collage approach.
4. **Repetitive Fallback Template, Text Collisions, and Heavy Photo Smothering (`draw-post-picture.ts` + `image-profile.ts` + `post-design.ts` + `post-artwork-renderer.ts`):**
   - Because 0/5 photos completed, every brand (`Gist`, `Prem`, `Ethereal by UG`, `Kitchens on Highbrook`) rendered the identical `#17212d` navy card with two `#ffc979` concentric gold circles that literally sliced across the white headline text on 16:9 X cards.
   - Even when a photo existed, `drawPostPicture` buried 78% of the frame under a 94%-opaque (`background + 'f0'`) gradient slab, stamped an opaque rectangle box behind the bottom-left logo/brand name, stamped the same floating accent bar above every headline, and produced 1-word orphan lines (`"citing."`).
   - Server-side Google Fonts loading (`post-artwork-renderer.ts`) grabbed `urls.slice(-2)` instead of selecting the `400` and `700` Latin `@font-face` subsets.
5. **Idle HTTP/2 Connection Drop on >115s Interactive Picture Requests (`api/studio/production/route.ts` + `post-pictures.ts` + `api/proxy-image/route.ts`):**
   - During the live preview re-render, Post 3 (`2026-12-08`) succeeded 100% on the server (`[BLANC:picture] ok: true, httpStatus: 200, elapsedMs: 83877`), yet the browser dropped `POST /studio` with `net::ERR_CONNECTION_CLOSED` / `net::ERR_TIMED_OUT` because zero bytes were sent over the wire for >120s.
   - Also fixed a transient `/api/proxy-image` timeout on freshly minted `v3b.fal.media` URLs by adding a 20s timeout + 1 automatic retry.
6. **Zero Server-Side Diagnostic Logging & Critic Suggesting Drawn Brand Cards (`art-director.ts` + `fal-visual-router.ts`):**
   - Neither `directScene` nor `generateFalVisual` logged prompts, Art Director reasoning, critic scores, or fal HTTP error bodies.
   - In Preview Post 2 (`2026-12-20`), visual inspection caught the critic suggesting `"a small Gist summary card"` which caused GPT Image 2 to draw a tiny fake `"Gist"` card on the desk paper. We tightened the critic prompt to explicitly forbid text/logos/brand names/UI cards/summary cards and added a brand-name scrubber to `compileAntiSlopVisualPrompt`.

---

## Fixes Shipped (All Brand-Agnostic)

- **`src/lib/fal-visual-router.ts`:** Switched live fal.ai requests to the official Queue API (`https://queue.fal.run/${resolvedEndpoint}`) with `status_url` polling + `response_url` fetch and a `180_000ms` budget (`quality: "high"` preserved, exact multiples-of-16 dimensions preserved); added `[BLANC:picture]` structured server-side diagnostic logging (zero keys/base64); stripped nested raw JSON profile blobs and accidental brand-name mentions from scene prompts; honored non-photographic Art Director approaches.
- **`src/lib/zdr-provider.ts`:** Set `reasoning_effort: 'none'` for `art_director` and `caption_options` on Scaleway `deepseek-v4*` / `gemma-4*` (cut Art Director single-call latency from `26.1s` to `6.2s` while keeping structured `"thinking"` inside JSON).
- **`src/lib/art-director.ts`:** Set `SCENE_TIMEOUT_MS = 30_000` while preserving valid non-stock `state.best = first` if the critic/rewrite runs long; recorded critic diagnostics via `WeakMap` (`recordSceneDiagnostics`); added `[BLANC:art-director]` structured server logging; forbade UI cards, summary cards, text, logos, and brand names in critic rewrite notes.
- **`src/lib/image-profile.ts` + `src/actions/agencySuite.ts` + `src/actions/imageGen.ts` + `src/lib/offers/scenes.ts`:** Replaced `describeProfile(...)` with natural-language `profileStyleHints(...)` on all image-model call sites; replaced the default fallback navy/gold palette with a neutral editorial charcoal/stone/paper fallback (`#141518` / `#d6c8b2` / `#f7f5f0`) whenever a brand has not set its own palette; raised offer scene timeout from `36_000ms` to `165_000ms`.
- **`src/app/api/studio/production/route.ts` + `src/lib/studio-production-client.ts` + `src/lib/post-pictures.ts` + `src/app/api/proxy-image/route.ts`:** Replaced long-lived synchronous picture HTTP requests with 2-step async fal.ai queue polling (`picture_start` + HMAC-signed `jobToken` + 3s `picture_poll` with transient network retry and client `AbortSignal` cancellation), eliminating browser `net::ERR_CONNECTION_CLOSED` / `net::ERR_TIMED_OUT` drops on >115s renders; added 1 retry + 20s timeout in `/api/proxy-image`.
- **`src/lib/draw-post-picture.ts` + `src/lib/post-design.ts` + `src/lib/server/post-artwork-renderer.ts`:** Replaced the 78%-tall 94%-opaque photo slab with a refined feathered scrim covering only the text zone so 60%+ of the AI photograph stays crisp; removed the opaque box behind the bottom-left logo and the overlapping gold circles on fallback/inner slides; added balanced line wrapping (`wrapLines`) to eliminate 1-word orphans; added a clean editorial slide system with subtle perimeter hairline frames and oversized muted step numerals; bumped `pictureInputs` cache key to `post-artwork-v2`; fixed server Google Font CSS2 parsing to load both `400` and `700` Latin faces.

---

## Five Real Gist Posts: Before vs. After Evidence

### Post 1 — `2026-12-13` · X · Static (`Privacy by Default`)
- **Topic:** `Your highlighted text is processed once, then discarded`
- **Headline / Subcopy:** `"Processed in the EU. Not retained after summarization."` / `"Every summary point links to the sentence it came from, so you can check the number before citing."`
- **BEFORE (Production `4b8eddb`):**
  - **Outcome:** Failed at ~100s (`"The picture took too long. Please retry."`). Art Director timed out at `25.0s` (`scene = null`), fal.ai aborted at `55.0s`.
  - **Prompt that failed:** Generic fallback prompt polluted with raw JSON: `Editorial picture for a AI Summariser / Desktop Reading Utility audience: Your highlighted text is processed once, then discarded. ... Take inspiration from the brand's style patterns ({"palette":{"background":"#17212d","accent":"#ffc979","ink":"#fffaf1"},"font":"Arial","logos":0,...}) ...`
  - **Baseline Screenshot:** Dark navy `#17212d` card with two gold circles cutting straight across `"retained"` and `"the number"`, orphan `"citing."` on line 2 (`step_154_shot_1.png`).
- **AFTER (Preview `dpl_EaHjPJxL5GwXSZDUz6ZS6ees2Ky8`):**
  - **Outcome:** **SUCCEEDED** — real `openai/gpt-image-2` (`1536×864`, `high`) in `53.4s` (`queueId: 01a250a0-73f8-7e32-b000-7f6b463de8ec`, `https://v3b.fal.media/files/b/0ab57806/h5U9LfCv1lhIEqIrVsPvU_Iwwh6DpH.png`).
  - **Art Director Reasoning (`elapsedMs: 33769`, `rewritten: true`, `layout: bottom-band`):**
    - *Approach:* `A real moment, detail close-up of a working desk at the end of the day`
    - *Thinking:* `"This post is for a reader who has just been told their text is sent to EU servers and not kept, and wants to feel that the promise is ordinary and real rather than a policy page. The scroll stopper is a printed page with a fresh highlight and the reader's own hand still on the pen, with the laptop shut beside it: the text they sent is not on any screen, only on the paper they are holding."`
    - *Copy Idea:* `"A reader's hand rests on a just-highlighted line of a printed article, the laptop beside it shut, so the only copy of the sent text is the one still on paper."`
    - *Connection:* `"The highlight is fresh and the pen is still in the hand, the laptop is closed and dark, and nothing of the sent text survives on the desk, so the picture shows text that was processed and not kept."`
    - *Critic Score & Note:* `copy: 4, brand: 3` — `"The scene reads as a generic privacy mood shot, not Gist: nothing in frame ties it to a desktop reading utility... add one small, non-screen cue of the product in use (closed laptop beside a printed page with the pen and highlight)."`
  - **After Visual Inspection (`step_228.png`):** Moody overhead desk photograph showing a hand highlighting a printed page beside a closed dark laptop in warm light; crisp feathered lower scrim leaves the top desk/laptop completely clear; balanced typography (`"number before citing."` fixed), clean `"Gist"` mark with zero opaque corner box.

---

### Post 2 — `2026-12-20` · X · Static (`Privacy by Default`)
- **Topic:** `Your data is processed in the EU, even if you're not in Europe`
- **Headline / Subcopy:** `"Where your text is processed decides which rules apply."` / `"Gist processes all data in the EU, with zero retention."`
- **BEFORE (Production `4b8eddb`):**
  - **Outcome:** Failed at ~85–103s (`"The picture took too long. Please retry."`). Art Director timed out at `25.0s`, fal.ai aborted at `55.0s`.
  - **Baseline Screenshot:** Identical dark navy card with two gold circles slicing through `"processed"` (`final_step_177.png`).
- **AFTER (Preview `dpl_EaHjPJxL5GwXSZDUz6ZS6ees2Ky8`):**
  - **Outcome:** **SUCCEEDED** on first try — real `openai/gpt-image-2` (`1536×864`, `high`) in `55.9s` (`queueId: 01a250a2-c109-77e3-b1dd-5fd8244b2fcd`, `https://v3b.fal.media/files/b/0ab57815/iyZkTSNJmd8plExM6nKLw_L5QdPUXa.png`).
  - **Art Director Reasoning (`elapsedMs: 40365`, `rewritten: true`, `layout: split`):**
    - *Approach:* `A real moment, detail close-up of a desk with the product present but off`
    - *Thinking:* `"The viewer is a privacy-minded knowledge worker on X who already knows 'the cloud' is vague. The feeling should be quiet certainty, not alarm. What stops the scroll is a specific, tactile object that makes jurisdiction physical: a customs stamp or airmail sticker on a real desk."`
    - *Copy Idea:* `"A printed page sits beside a sealed airmail envelope on a desk, showing that the text has already been processed and is physically marked for a specific jurisdiction."`
    - *Critic Score & Note:* `copy: 4, brand: 3` (asked for a small Gist summary card beside the envelope).
  - **After Visual Inspection (`step_241.png`) & Follow-up Fix:** Clean Swiss editorial split layout (dark charcoal left panel with crisp hairline + full-bleed warm natural daylight desk photograph on right — night-and-day over the old navy+gold template). Visual inspection caught a tiny fake `"Gist"` summary card drawn on the paper because of the critic's note; we subsequently tightened `art-director.ts` critic instructions to forbid UI/summary/printed cards and added automatic brand-name scrubbing in `fal-visual-router.ts`.

---

### Post 3 — `2026-12-08` · LinkedIn · Carousel (`Verification Over Speed`)
- **Topic:** `That stat in your report links directly to the source sentence`
- **Headline / Subcopy:** `"That stat in the summary links to the source sentence"` / `"Numbers are checked against the original text. EU processing, zero retention."`
- **BEFORE (Production `4b8eddb`):**
  - **Outcome:** Failed at ~75s (`"The picture took too long. Please retry."`). Art Director timed out at `25.0s`, fal.ai aborted at `55.0s`.
  - **Baseline Screenshot:** Dark navy fallback card with gold arcs and clunky opaque dark rectangle box around `"Gist"` in bottom-left (`step_138_shot_1.png`).
- **AFTER (Preview `dpl_EaHjPJxL5GwXSZDUz6ZS6ees2Ky8` + Follow-up Keep-Alive Fix):**
  - **Server Outcome:** **SUCCEEDED** on `openai/gpt-image-2` (`1024×1280`, `high`) in `83.9s` (`queueId: 01a250a6-12b2-7280-b660-30433b55e157`, `ok: true, httpStatus: 200`).
  - **Art Director Reasoning (`elapsedMs: 11980`, `rewritten: false`, `layout: split`):**
    - *Approach:* `detail close-up, real moment on paper`
    - *Thinking:* `"The audience is someone who has been burned by a wrong number in a deck, so the feeling is quiet distrust turning into relief. The scroll-stopper is not a person at a laptop but a physical trace of verification on paper: a printed report with one figure circled and a thin line running back to the paragraph it came from."`
    - *Copy Idea:* `"A printed report on a desk where one figure is circled and a thin pencil line runs back to the exact sentence it came from."`
    - *Connection:* `"The eye follows the line from the circled number to the source sentence, so the promise (every point links to its sentence) is understood before the headline is read."`
    - *Critic Score & Note:* `copy: 4, brand: 4` — `"Keep the circled figure and pencil line as the only marks on the page, and leave the left half of the desk completely bare so the headline has clean space."`
  - **Compiled Prompt (Clean, Zero Raw JSON):** `A real photograph for a AI Summariser / Desktop Reading Utility brand. Kind of picture: detail close-up, real moment on paper. A printed report page with one figure circled in pencil and a thin pencil line running back to the sentence it came from, a hand rests at the edge of the page, pencil still touching the paper at the end of the line, a quiet desk by a window, mid afternoon. A true-to-life detail: A cold half drunk mug just out of focus in the top corner, and a second page slightly askew underneath...`
  - **Browser Finding & Root-Cause Fix (`step_280_shot_1.png` -> Live Prod `final_step_84.png`):** Although the server returned `200 OK`, the browser dropped the idle `POST /studio` Server Action connection when total duration exceeded ~120s. Replacing the single long request with 2-step signed async polling (`picture_start` + 3s `picture_poll` with transient retry) resolved the drop permanently — verified on live production where Post 3 recovered cleanly from a transient mid-poll `net::ERR_TIMED_OUT` and persisted `https://v3b.fal.media/files/b/0ab57b09/IsPbpGghzMCqV_aNsy45__fVVP0kie.png`. A subsequent self-audit also caught and fixed an Art Director fallback timeout (`qwen3.5-397b-a17b` missing `reasoning_effort: 'low'` and `max_tokens` forced to `8000`) plus screen/brand-name leaks from legacy `visualDirective` strings.

---

### Post 4 — `2026-12-12` · LinkedIn · Carousel (`Works Where You Read`)
- **Topic:** `Summarize a research paper without leaving your PDF`
- **Headline:** `"Select the text, double tap Shift, check every point against its source sentence."` (5-slide Carousel)
- **BEFORE (Production `4b8eddb`):**
  - **Outcome:** No AI photo; showed dark navy + two gold circles fallback (`step_140.png`).
- **AFTER (Preview `dpl_EaHjPJxL5GwXSZDUz6ZS6ees2Ky8`):**
  - **Outcome:** **SUCCEEDED** — real `openai/gpt-image-2` (`1024×1280`, `high`) in `86.4s` (`queueId: 01a250af-f04d-72b1-a7b8-816d655bb308`, `https://v3b.fal.media/files/b/0ab5786b/RXKv8duAnQeLN6jXzqEQL_kynWwXlk.png`), 5 carousel slides rendered cleanly.
  - **Art Director Reasoning (`elapsedMs: 22086`, `rewritten: true`, `layout: bottom-band`):**
    - *Approach:* `Detail close-up of a real reading moment, keyboard edge as the product cue, no screen in frame`
    - *Thinking:* `"The viewer is a researcher or analyst scrolling LinkedIn between tasks, and the feeling to land is the small relief of staying put: the page stops being a wall without leaving it. What stops the scroll is a close, physical reading moment with the keyboard still in frame, so the double tap Shift gesture has somewhere to live without any screen or invented UI."`
    - *Copy Idea:* `"A reader three pages into a dense PDF, hands still on the page and keyboard, at the exact paragraph where the thread slips and the fix is a double tap Shift away."`
    - *Connection:* `"The stalled pencil and the Shift key sitting under the reader's other hand make the moment of losing the thread and the product's gesture visible in one glance."`
    - *Critic Score & Note:* `copy: 4, brand: 3` — `"Add one small, real cue of the product's world, such as a keyboard edge with the Shift key visible at the top of the crop, so the double-tap Shift promise has a physical anchor without any screen or invented UI."`
  - **After Visual Inspection (`step_307_shot_1.png`, `step_307_shot_2.png`):** Warm editorial desk photograph with clean feathered bottom scrim on Slide 1; clean framed dark editorial inner slides on Slides 2–5 with zero gold circles and zero opaque corner boxes.

---

### Post 5 — `2026-12-19` · LinkedIn · Carousel (`Built for Skeptics`)
- **Topic:** `Why Gist summaries can't exaggerate`
- **Slide 1 Headline / Subcopy:** `"Why you can check every Gist summary"` / `"A summary you cannot check is just a confident guess."` (5-slide Carousel)
- **Slide 2:** `01` — `"A tight cap stops a point sprawling"` / `"Gist's tight word cap keeps each point short, so it cannot drift into speculation."`
- **BEFORE (Production `4b8eddb`):**
  - **Outcome:** No AI photo; showed dark navy + two gold circles fallback (`step_160.png`).
- **AFTER (Preview `dpl_EaHjPJxL5GwXSZDUz6ZS6ees2Ky8`):**
  - **Outcome:** **SUCCEEDED** and verified persisted after clean page reload — real `openai/gpt-image-2` (`1024×1280`, `high`) in `86.3s` (`queueId: 01a250b9-62ec-7eb0-92d8-63ca44b295ab`, `https://v3b.fal.media/files/b/0ab578a9/Q57CwkVDio9lKwnMKhbjx_i6hdG3fR.png`).
  - **Art Director Reasoning (`elapsedMs: 19265`, `rewritten: true`, `layout: bottom-band`):**
    - *Approach:* `A detail close-up of an object standing in for the idea: an overlong printed summary as a physical strip.`
    - *Thinking:* `"This carousel lands in front of a skeptical LinkedIn reader who has been burned by confident AI summaries, so the feeling to aim for is quiet, dry skepticism turning into relief. The scroll-stop is a physical absurdity: an overlong summary as a strip of paper you could never check in one look. Swapping the receipt printer for a plain desktop printer keeps the scene inside the Gist world rather than a shop till."`
    - *Copy Idea:* `"A summary so long it curls off the desk and onto the floor, impossible to check in one look."`
    - *Connection:* `"The viewer sees at a glance that a sprawling summary cannot be verified, which makes the short, checkable alternative feel like relief rather than restriction."`
    - *Critic Score & Note:* `copy: 4, brand: 3` — `"The receipt printer reads as a till or shop device, not a desktop reading tool, so swap it for a plain office printer or a loose stack of printed pages to keep the scene in the Gist world."`
  - **After Visual Inspection (`step_407_shot_1.png`, `final_step_407.png`):** Editorial still-life photograph of a dark wood desk with a ceramic coffee mug, clothbound book, red pencil, and a long continuous printed paper strip draping off the desk edge; feathered bottom scrim preserves 65%+ of the photo untouched; crisp headline + subcopy + `"Gist"` mark; Slide 2 renders clean oversized muted `01` numeral + balanced typography inside the subtle editorial hairline frame.

---

## Verification Summary

- `npx tsc --noEmit -p .`: **PASS** (0 errors)
- `npx eslint` on all changed files: **PASS** (0 errors, 0 warnings)
- `npm run test:v2`: **PASS** (336/336 tests passed, including new tests for Queue API polling, raw JSON stripping, brand-name scrubbing, non-photographic approaches, and Art Director fallback preservation)
- `npm run build`: **PASS** (Next.js 16.2.1 Turbopack production build clean)
- `tests/browser/truth-pass.browser.mjs`: **PASS** (40/40 passed across both Black and White themes; screenshots visually verified)
- **Known Scope Boundary:** The final RFC-8259 keep-alive heartbeat stream (`/api/studio/production`) and critic card-prohibition update were verified via `tsc`, `eslint`, `test:v2` (336/336), `next build`, and `truth-pass.browser.mjs` (40/40) locally; they have not been re-run live on fal.ai to avoid spending extra fal.ai credits beyond the authorized 5-post audit.
