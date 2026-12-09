# Products Once Brief Handback (BLA-109)

## Plan (written before coding)

### Conflicts and reconciliations found against the codebase

No conflicts changed what the owner sees unexpectedly. Codebase details reconciled cleanly:

1. **`POST /api/offers` (`method: 'confirm'`) minimum array length and mutual exclusion:**
   - `confirmPayload` in `src/app/api/offers/route.ts` requires `offers` to have at least 1 item (`.min(1)`) and rejects any offer where both `priceOnRequest` and `price` are set.
   - In Step 7, if 0 new offers need creating (e.g. all kept names already exist in `BrandInfo.offers` or the list is empty), skip calling `POST /api/offers`.
   - When saving a remembered price answer from a post onto an offer, set `priceOnRequest: false` alongside `price`, `priceSource: 'owner'`, and `priceConfirmedAt`.
2. **Exact price question matching & client-safe module boundary:**
   - `PRICE_QUESTION` (`'How much does it cost?'`) lives in `src/lib/required-fact-copy.ts` (client-safe) and is imported and re-exported by `src/lib/required-facts.ts` so client code (`src/lib/offers/remember.ts`) never pulls server-only dependencies (`next/headers`, `node:async_hooks`) into the browser bundle.
   - `assessPost` returns `{ needsDetails, questions, missingFacts }`, and `missingFacts` is now passed alongside `questions` through `produceStage2PostSpecialist` -> `produceStage2PostAction` -> `studio/page.tsx` (`pendingQuestionFields`).
   - A price answer is saved to the linked offer only when the post has `offerSelection.offerId` and unambiguously had a single price question pending (matching `PRICE_QUESTION` or the single missing field `'price'`). Multiple pending questions, non-price questions, unlinked posts, and skip replies never write to the offer.
3. **Post photo upload grading fallback (`Stage2ProductionModal`):**
   - When a post is linked to an offer, `Stage2ProductionModal` renders a `"This is my own photo"` checkbox next to `"Use my own photo"`. On upload, it calls `POST /api/offers` (`method: 'photos'`) first to use the existing grading; if grading is unavailable, it saves the photo with `grade: 'use_as_is'` only when the owner ticked `"This is my own photo"`, and skips adding it otherwise.
4. **Preserving Step 7 edits across reload without modifying existing saved offers:**
   - Step 7 edits (names, renames, type picks, removals, inline imports) are stored in `BrandInfo.onboardingOfferDrafts` and kept synced with `coreProducts` + `flushBrandSync`. Existing saved offers in `BrandInfo.offers` are never deleted or duplicated.

---

## What was done

### 1. Pure offer remembering & Step 7 catalogue helpers
- `src/lib/required-fact-copy.ts` & `src/lib/required-facts.ts`: Exported `PRICE_QUESTION = 'How much does it cost?'` from one shared client-safe source.
- `src/lib/owner-facts.ts` & `src/stores/brand.ts`: Added optional `pendingQuestionFields?: string[]` on `CalendarPost` and `onboardingOfferDrafts?: OnboardingOfferDraft[]` on `BrandInfo`.
- `src/lib/offers/remember.ts`: Added `inferOfferType`, `seedOnboardingOfferDrafts`, `mergeImportedIntoDrafts`, `buildNewOffersFromOnboardingDrafts`, `isSolePriceQuestion`, `applyPriceAnswerToOffer`, and `applyUploadedPhotoToOffer`.

### 2. Shared import panel & Step 7 Offers box (Section 4.1)
- `src/components/offers/OfferImportPanel.tsx`: Shared import panel in the website look (`site.css` / `onboarding.css` tokens) supporting Shopify, menu or price list file, spreadsheet, website, photos, and manual entry using existing `/api/offers` endpoints.
- `src/components/onboarding/StepResearch.tsx` & `src/components/onboarding/onboarding.css`: Upgraded Step 7's Offers box so each item can be renamed, removed, or assigned a type (`product`, `service`, `bundle`, `event`), defaulting from research (and to `product` when unsure). Added `"Prices and photos come later, only when a post needs them."` and `"Have a shop or price list? Import it"` opening `OfferImportPanel` inline.
- `src/app/(dashboard)/onboarding/v2/page.tsx`: Persisted Step 7 offer edits across reloads via `flushBrandSync`, kept `coreProducts` synced, and on **Looks right** saved newly kept offers through `POST /api/offers` with `method: 'confirm'` and `initial: false` (never duplicating case-insensitive existing names and never deleting saved offers).

### 3. Step 8 hand-off & server-side taste brand identity (Sections 4.2 & 4.5)
- `src/app/(dashboard)/onboarding/v2/page.tsx`: Changed Step 8 **Yes** hand-off from `/offers?onboarding=1&brandId=...` to `/studio?kickoff=fork&brandId=...`.
- `src/components/onboarding/StepPlayback.tsx`: Updated copy to `"Next, BLANC plans your first month."`.
- `src/actions/taste.ts` & `src/components/onboarding/onboarding-api.ts`: Updated `startTasteCardAction` to read `brandName` and `industry` from the saved `brand_documents` record on the server via `requireUser()` (ignoring browser-provided values).

### 4. Ask when it matters, then remember (Section 4.3)
- `src/lib/specialist-agents.ts` & `src/actions/agencySuite.ts`: Returned `missingFacts` alongside `questions` when a post pauses for missing facts.
- `src/app/(dashboard)/studio/page.tsx`: In `writePost`, when a post is linked to one offer (`post.offerSelection.offerId`) and the owner answers its sole price question, saves the price (`priceSource: 'owner'`, `priceConfirmedAt: now`, `priceOnRequest: false`) onto the offer (or onto the selected variant when `variantId` is set) via `POST /api/offers` (`method: 'confirm'`, `initial: false`) and updates the store immediately so subsequent posts about the same offer never ask again.
- `src/components/studio/Stage2ProductionModal.tsx`: When uploading a photo on an offer-linked post, grades via `POST /api/offers` (`method: 'photos'`) and remembers the photo on `offer.photos` (`role: 'main'` if none yet, else `'in-use'`, `ownPhoto: true`, falling back to `use_as_is` only if `"This is my own photo"` is ticked) via `POST /api/offers` (`method: 'confirm'`, `initial: false`).

### 5. `/offers` page restyled in website look (Section 4.4)
- `src/app/(dashboard)/offers/page.tsx`: Restyled with `.site.ob-shell`, sticky header with `Logo`, warm paper background, rounded white `.ob-section` cards, and shared `OfferImportPanel` while keeping all behavior, `initial` price rules, `?offerId=` scrolling, `?shopify=` handling, and `?onboarding=1` links identical.

### 6. Tests
- `tests/products-once.test.mjs` (added to `package.json` `test:v2`): 6 unit tests covering Step 7 deduplication/non-deletion/types, Step 8 Studio hand-off, linked post price remembering for offers and variants + zero repeat price question on a second post, ambiguous/multi-question/unlinked/skip rejection, photo grading/own-photo remembering rules, existing brand preservation, and `startTasteCardAction` server-side brand lookup.
- `tests/browser/onboarding.browser.mjs`: Updated to verify Step 7 product rename/type/add + inline import panel open/close + mid-Step 7 reload persistence, `POST /api/offers` `initial: false` save on Looks right, Step 8 landing on `/studio`, and `/offers` rendered in the website look at both `1280x960` and `375x812`.

---

## What was skipped and why

- **Live Shopify OAuth / Vision grading API calls in tests:** Per Rule 1 ("tests use fakes"), browser tests intercept `/api/offers` locally rather than calling Shopify or Vision APIs.
- **No changes in `src/lib/competitors/`** and **no new npm packages added.**

---

## Checks run

- `npx tsc --noEmit -p .`: **passed** (0 errors)
- `npx eslint` on all changed and new files: **passed** (0 errors)
- `npm run test:v2`: **passed** (365 / 365 tests, including 6 new tests in `tests/products-once.test.mjs`)
- `npm run build`: **passed** (Next.js 16.2.1 Turbopack production build, 80/80 static pages)
- `node tests/browser/onboarding.browser.mjs`: **passed** at both `1280x960` and `375x812`, plus legacy brand Studio check
- Visually inspected updated screenshots at both `1280px` and `375px` for Step 7, Step 8, and `/offers`; fixed Step 7 offer row input/type-select width balance and softened catalog row dividers on `/offers`, then re-ran all checks and re-inspected screenshots.

---

## What Yash should click to check

Run locally with fakes (`NEXT_PUBLIC_ONBOARDING_FAKES=1 npm run dev`) or your normal dev setup:

1. **Step 7 (Offers box):** Walk to Step 7 of `/onboarding/v2?new=1`. Rename an offer, change its type (`Product` / `Service` / `Bundle` / `Event`), add a new one, and remove one. Click **Have a shop or price list? Import it** to open and close the inline import panel (or paste a spreadsheet row and see it join the list). Reload the page mid-Step 7 and confirm every edit survives. Click **Looks right**.
2. **Step 8 (Playback -> Studio):** Confirm the line reads `"Next, BLANC plans your first month."`, click **Yes**, and confirm it lands straight on `/studio?kickoff=fork&brandId=...` (no forced `/offers` detour).
3. **Ask once, remember forever (Studio):** Link a post to one of those unpriced offers (which has no price yet). When BLANC asks `"How much does it cost?"`, reply with a price (e.g. `$24`). Open `/offers?brandId=...` and confirm the price is saved on that offer; create a second post about the same offer and confirm BLANC does not ask for the price again. On a linked post, tick **This is my own photo**, upload a photo, and confirm it appears on that offer card.
4. **Restyled `/offers` page:** Open `/offers` at both desktop (`1280px`) and mobile (`375px`) widths to verify the warm website look, import methods, and catalog list (and `/offers?onboarding=1&brandId=...` still shows the **Continue setup** link).
