# BLANC build brief 4: ask about products once (BLA-109)

Give this whole file to the agent doing the work. It is self-contained: everything you need is here or in a file it names.

## 0. Context

- **Product:** BLANC, an AI social media team for brands. It researches a brand, plans a month, writes every post and makes the pictures.
- **Repo:** `ai-luminati-collab/cadence-ai`. Local copy: `~/agentic/blanc-knowledge`. Branch: `feat/checked-knowledge`. Vercel deploys `main`.
- **Stack:** Next.js 16. This is NOT the Next.js you know: read the guide in `node_modules/next/dist/docs/` for anything you touch before writing code. Supabase, Vercel, zustand (`src/stores/brand.ts`).
- **Every change is for every brand** and every kind of offer: product, service, bundle, event. Never hard-code a brand, a sector or a platform.
- This builds on brief 3 (`briefs/onboarding-brief.md`), which you already built. Same rules.

## 1. Rules

- Never read, print or commit `.env` values or keys. No real picture, Apify or web-search calls while building; tests use fakes.
- Do not change anything in `src/lib/competitors/`.
- **Existing brands keep their offers exactly as they are.** Nothing here rewrites a saved catalogue. Brands that already finished onboarding never see onboarding again.
- **A post never states a price the owner has not confirmed.** Keep every current price and claim rule in `src/lib/offers/checks.ts`, `src/lib/required-facts.ts` and the checker.
- No new npm packages. Plain words on screen.
- Small commits on `feat/checked-knowledge`, only files you changed (never `git add -A`). **Do not push.**
- **Before you write code:** read every file in section 3, then write your plan into `briefs/products-once-handback.md`, including anything here that conflicts with the code. If a conflict would change what the owner sees, stop and say so.

## 2. The problem

An owner is asked about their products twice:
1. Onboarding step 7 ("What BLANC found") shows an **Offers** box: product names BLANC guessed from the website, saved only as `BrandInfo.coreProducts` (a list of names).
2. Right after step 8, Yes sends them to `/offers?onboarding=1`, a second full page asking for the products again, with price required for every one before saving.

The offers catalogue (`BrandInfo.offers`, schema in `src/lib/offers/catalog.ts`) is needed. It holds price, real photos and rights, variants, stock, allowed and banned claims, focus (hero/push) and availability, and the picture maker, copywriter and checker all read it. Forcing it as a second chore after a 10-minute onboarding is the problem.

**The fix:** one product list, started in onboarding. No forced offers page. Price and photo asked per product only when a post about that product needs them, and remembered after that.

## 3. Read these first

| What | File |
|---|---|
| Onboarding controller, step 8 hand-off (`router.push('/offers?onboarding=1…')`, about line 834) | `src/app/(dashboard)/onboarding/v2/page.tsx` |
| Step 7 Offers box (edits `coreProducts`) | `src/components/onboarding/StepResearch.tsx` |
| Offers catalogue schema and helpers (`newOffer`, `readOffers`, `offerFacts`, `selectedPrice`) | `src/lib/offers/catalog.ts` |
| Offers page (import methods: website, photos, menu/price list, spreadsheet, Shopify, manual; save) | `src/app/(dashboard)/offers/page.tsx` |
| Offers API (`method: 'confirm'`; with `initial: true` it requires prices and drafts offer posts; with `initial` false it only saves) | `src/app/api/offers/route.ts`, `src/lib/offers/website.ts`, `src/lib/offers/shopify.ts` |
| Questions a post asks when facts are missing (`requiredFacts`, `defaultQuestions` incl. "How much does it cost?", `savedFacts`, `assessPost`) | `src/lib/required-facts.ts` |
| "Which Offer card is this post about?" (`pickOfferQuestion`), offer linking | `src/lib/offers/checks.ts`, `src/lib/specialist-agents.ts` (about line 485) |
| Where the owner's answer to a post question is saved (`appendOwnerFact`, `post.ownerFacts`, `post.pendingQuestions`) | `src/app/(dashboard)/studio/page.tsx` (about line 1359), `src/lib/owner-facts.ts`, `src/components/studio/Stage2ProductionModal.tsx` |
| Studio first-run (`?kickoff=fork`) | `src/app/(dashboard)/studio/page.tsx` (about line 1017) |
| Website look | `src/app/site.css`, `src/components/onboarding/onboarding.css` |

## 4. What to build

### 4.1 Step 7: the Offers box starts the real catalogue

- The box keeps its look: names the owner can add, rename or remove. Each name gets a type picker (product, service, bundle, event). Default it from the research, and to product when unsure.
- When the owner clicks **Looks right**, turn the kept names into offers with `newOffer(...)` and save them through `POST /api/offers` with `method: 'confirm'` and `initial: false` (save only: no price required, no drafts made here).
  - Never duplicate an offer that already exists with the same name (case-insensitive).
  - A removed name is not created. If it already existed as an offer, it is left alone: never delete saved offers from onboarding.
- Keep `coreProducts` in sync with the kept names, because `savedFacts` and older code still read it.
- Under the box add one quiet line: **"Have a shop or price list? Import it"**. It opens the same import methods the offers page has (Shopify, menu or price list file, spreadsheet) in a panel on the same screen, reusing the existing `/api/offers` calls. Imported offers show in the same list. Build a shared component instead of copying the offers page. This is optional: the owner can ignore it.
- Copy under the box: "Prices and photos come later, only when a post needs them."

### 4.2 Step 8: no forced offers page

- **Yes** goes to `/studio?kickoff=fork&brandId=…` (where the offers page's "Continue setup" link goes today) instead of `/offers?onboarding=1…`.
- Change the step 8 line "Next, add your products and prices…" to something true, such as "Next, BLANC plans your first month."
- `/offers` stays available from the studio for anyone who wants to fill everything in. Keep `?onboarding=1` working there for old links.

### 4.3 Ask when it matters, then remember

Today, when a post needs a missing fact, BLANC asks the owner (for example "How much does it cost?") and saves the answer only on that post (`post.ownerFacts`). So the next post about the same product asks again.

- When a post is linked to exactly one offer (`post.offerSelection.offerId`) and the owner answers that post's **price** question, also save the answer to that offer: `price` = the answer trimmed (at most 500 characters), `priceSource: 'owner'`, `priceConfirmedAt` = now, through the same `confirm` call with `initial: false`.
  - If the post was for a variant (`offerSelection.variantId`), set the variant's price instead.
  - Find the exact question text used for price in `required-facts.ts` and `assessPost`. Match on that, never on a guess.
  - If more than one question was pending and the answer can't be tied to the price question alone, don't write to the offer.
- When the owner adds a photo of the product in that post (their own upload), also add it to the offer's `photos` with `ownPhoto: true` and `role: 'main'` if the offer has no main photo yet (otherwise `'in-use'`). Use the grade the existing photo grading gives. If there is none, mark it `use_as_is` only when the owner ticked that it's their own photo; otherwise don't add it.
- Never overwrite a price that is already owner-confirmed without the owner changing it. A newer owner answer replaces an older one.
- A second post about the same offer must not ask for the price again. Add a test for exactly this.

### 4.4 Offers page in the website look

- Restyle `/offers` with the website tokens (`site.css`, `onboarding.css`), the same way onboarding looks. Today it is the old dark studio style, which is jarring after onboarding.
- Behaviour stays identical: same import methods, same save rules, same `initial` price rule when someone uses it as a first full import.

### 4.5 Small leftover from the last review

- `startTasteCardAction` in `src/actions/taste.ts` still takes `brandName` and `industry` from the browser and puts them into the picture prompt. Read both from the saved brand on the server instead (the same way `checkBrandAccess` reads the brand), and ignore the browser values.

## 5. Done when

- `npx tsc --noEmit -p .`, `npx eslint` on changed files, `npm run test:v2` and `npm run build` all pass.
- Unit tests cover:
  - step 7 names become offers with no duplicates, and nothing is deleted;
  - Yes on step 8 goes to the studio, not `/offers`;
  - a price answer on a linked post is saved to the offer (and to the variant when there is one), and a second post about the same offer asks no price question;
  - an answer is not saved when it can't be tied to the price question;
  - existing brands' offers are unchanged.
- `tests/browser/onboarding.browser.mjs` updated and passing at 375 px and 1280 px:
  - step 7 product edits survive a reload;
  - the import panel opens and closes;
  - step 8 lands on the studio.
- `/offers` checked at 375 px and 1280 px in the new look.
- `briefs/products-once-handback.md` lists what you did, what you skipped and why, the checks you ran, and what Yash should click.
