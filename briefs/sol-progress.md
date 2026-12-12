# BLANC Round 4 progress

## Built locally on blanc-chat

- Phase 0 loop map and one-brand-brain decision. `3132db6`, `8525af7`. Phase 1 recoverable chat, Apify receipts, goal measurement and scope confirmation. `88ff181`, `2f76070`, `29d2650`, `201e86c`.
- Phase 2 one-link onboarding, findings review, photo selection and uploads, Gemini’s Pinterest picker, and the sourced ten-section Brand Kit. Owner review sets Ready. Test drafts have their own checks. `3d79922`, `6819d41`, `1b72e2d`.
- Phase 3 background Month production and approval of finished revisions. Yash’s permanent picture rule is in AGENTS.md. One still-picture pipeline uses Claude for briefs, checks and design. GPT Image 2 makes photo bases and edits owner references for real products. Graphic slides are rendered directly from Claude’s code. `f75fbea`, `fee750b`, `6819d41`, `dc8a5e6`.
- Phase 4 Home from Antigravity, `80f33ea`, merged locally in `43dbbee`. Home reads real messages, tasks, open questions, scheduled posts, delivery states and team activity. Post links open their existing Studio threads pending Antigravity’s post detail. `6819d41`, `1b72e2d`.
- Phase 5 daily deduplication, weekly checks and email previews, Month reminders, dated updates, one rethink, held-post deadlines, evergreen continuity and pause recovery with Undo. The weekly note waits for the team run to finish and includes a dated idea if there is one. Home shows sourced channel readings and marks posts shared only after the owner records a share. Brand Kit edits can be reviewed together and undone. `6819d41`, `dc8a5e6`, `1b72e2d`, `462aca6`.
- Phase 6 three [brand brain options and 12 screenshots](sol-brand-brain.md). The live Brand Kit link uses the selected brand’s own logo and kit. `56a85be`, `1b72e2d`. Funnel fonts are served locally. `7bac39e`.

## Verification and remaining work

- Local `npm run test:v2` passed 490 tests, including guided setup through owner Brand Kit review, one daily message across two scheduler passes, one weekly note after the team run, exact Month revision approval, the atomic timely swap, the spend cap and the still-picture policy. `npm run test:db` passed 82 checks. TypeScript and a local production build passed. The build emitted the existing Reel renderer warning about the `opentype.js` default import.
- All six Antigravity screens are merged in `f29c824`, and live screen wiring is in `aceb2ed`. Home leads with results and tasks, uses a compact connector list and pause control, and has one share action per post. Brand Kit uses Orbit as the provisional map with a simpler navigation grid on constrained devices. Remaining acceptance includes screen actions, the complete weekly and connector paths, the full posting review at phone and desktop widths, and third-party behavior on Preview. Reels are excluded from new setup while their automatic Month review path is incomplete.
- The eight approved migrations applied in order to the shared SMM App Supabase project. Verify access on Preview. Use one new business to measure website, public Instagram and onboarding through a finished Month first. Reconcile provider receipts before estimating the other two. If three full months exceed $30, test two weeks each for the other two businesses. Use public data, and keep every Preview post in review or share-only.

## Spend and approvals

- Round 4 live provider spend is **$0 of $30**. The spend figure in this line predates the live run. See Preview run for live validation. No Preview test brands were connected to any real social accounts.
- Yash approved the [eight SQL files](sol-sql-batch.md) with Claude and Fal each raised to the shared $30 cap. Verified the refreshed spend-file hash and ran 82 database checks plus seven Round 4 disposable tests before shared Supabase. Reinstate narrower per-owner provider caps before launch.

## Preview run

- The initial Vercel branch deployment succeeded at `9207811`. The stable [blanc-chat Preview](https://cadence-ai-git-blanc-chat-ai-luminati-collabs-projects.vercel.app/brand-chat) is the test entry. The [Preview deployment at `aceb2ed`](https://vercel.com/ai-luminati-collabs-projects/cadence-ai/8AYrUnJDK3i8JcqWutmtXW758yoM) completed successfully with the live workspace screens. The 490-test regression suite passed on that commit. Instagram, Facebook and LinkedIn OAuth initiation for chat brands is disabled on Preview.
- Brand 1 is the Bombay Island Coffee Company café and roastery. [Official website](https://www.bombayisland.com/) · [Full City Roast product reference](https://www.bombayisland.com/products/full-city-roast). Preview sign-in succeeded. The website-only setup created [the new test brand](https://cadence-ai-git-blanc-chat-ai-luminati-collabs-projects.vercel.app/brand-chat?brandId=brand_chat_584c942b0bdc4db08c0f0f193030cad3) and research began. The previous $0 spend was measured before this run. No social accounts were connected.
- Confirm the full Month and its actual receipts before starting brands 2 and 3. The cross-platform weekly and delivery paths still need live acceptance. Until Yash picks a Brand Kit visualization, Orbit is the provisional one.

- Bombay Island completed the Preview research step. BLANC surfaced the official public Instagram profile and 11,939 followers. The goal message failed twice before Claude returned a usage receipt. Four attempts reserved a combined $0.47711 against the cap. Confirmed Apify spend at this checkpoint was $0.046, with the Instagram run’s charge and the Claude attempts still unreconciled. None of these pending reservations are counted as measured provider charges. Simplified the goal and scope response grammar and retained local validation before retrying the same test brand.

- The exact Vikhroli goal still failed on Preview at `d47dda6`. The new receipts show both Claude requests were rejected with HTTP 400 and each cost $0. The older receipts did not retain the provider’s reason. The next build records a safe reason and request ID, names the retry in chat, and saves a clear goal with an explicit metric independently of the model.
