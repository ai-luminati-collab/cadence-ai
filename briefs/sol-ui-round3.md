# Blanc UI round 3

Four previews follow the same fictional Little Stack account. The 284 followers, 510 median Reel views and 4.4 Google rating shape the opening recommendation. Six different concepts make up the December session. The weekly note shows work already done, an accountable change for 18 December, and a quieter prior week with nothing to decide.

| Direction | Interaction | Best for | Trade-off |
| --- | --- | --- | --- |
| **Thread v3** | Conversation in the main column, with this week, team progress, connectors and the latest result beside it. On phones the side panel opens from one line. | A founder who wants one place to read, reply and approve a month. | The conversation does more work on a phone, where the context panel takes one tap to open. |
| **Workbench v3** | Conversation on the left, a separate proof on the right. On phones the proof opens as a full-screen review sheet. | Close review of the kit, picture proofs, and caption edits. | Switching between the chat and proof takes more space or another tap. |
| **Proof Map** | A visual route from what the account can do to the channel plan, then from results to the next decision. The owner can still type at every stop. | Explaining why Instagram, Google and WhatsApp have distinct jobs. | Owners who prefer a straight transcript need to learn the routes once. |
| **Voice Brief** | A short, playable weekly note with a transcript, set beside the proofs and a chapter dock. | Owners who can listen between orders and open the month later when they have time to review it. | An accessible transcript and a text composer are essential for use in a noisy shop. |

## The six moments

1. **Onboarding.** The business is read first. The first question asks whether regulars already see Status and says how the answer changes the plan. The full baseline shows followers, recent cadence, likes, comments and views, format comparison, rating, count and dated source.
2. **Brand kit.** Each direction exposes all ten sections and a sourced “Where we stand” in Facts. The presentation changes between an in-thread document, a review document with index, an evidence map, and an expandable chapter book.
3. **Month session.** Review all six concepts together. Each has a date, channel, intended picture and a distinct layout proof. Choose an autopilot level, approve the concepts in one click, or name an individual post and change its caption. The preview models the approval and leaves handoff behavior visible.
4. **Edit and learn.** The edit applies within its post. Blanc explains that any lasting rule is queued for weekly review, and Undo restores the caption.
5. **Weekly note.** The image, shares and numbers explain what happened. The note links the sole decision to the 18 Dec Reel, with a Thursday 6 p.m. default. The quiet variant has two lines and zero decisions.
6. **Connectors and results.** Results compare with the prior week and a goal. Full connector details say what works today, what is needed and who acts next. Agent credit is visible on work and an Agents directory sits with these details.

## Critique and fixes

Reviewed the first-pass renders at 1440 and 390 px for first read, hierarchy, credibility, touch interaction and the owner’s next move. The screenshot folders retain both passes.

### Thread v3

- Added connector capability text to the desktop context panel, alongside capability state and a details link.
- Made the weekly result and the finished food photo the focal point. Put the actual next post behind a direct link in the note.
- Tightened the mobile month cards so all six concepts and the approval action remain visible together.
- Gave the opened proofs individual image/text placements. The owner can still identify the same six entries on the month sheet.
- Renamed the quiet-week control to “Open previous week,” a useful conversation history action.

The reference is the quiet, readable single-conversation composition, with Blanc’s own context panel. [OpenAI’s published ChatGPT composition](https://cdn.openai.com/API/docs/deep_research_blog.pdf#page=1)

### Workbench v3

- The mobile stage showed the chat through its background. Gave the stage an opaque surface and made the background chat inert while the sheet is open.
- Put the photo and the result together near the top of the weekly stage and reduced the mobile image height so the decision stays close.
- Added a direct stage link from the weekly decision to the corresponding 18 Dec Reel.
- Added six layout treatments to the opened proofs so caption review can happen next to the actual placement.
- Improved date and channel legibility in the phone contact sheet, and kept the capability state a tap away in the stage toolbar.

The reference is a dedicated review surface beside the conversation, with the object’s own controls. [Claude Artifacts](https://www.anthropic.com/news/projects) · [Figma canvas](https://help.figma.com/hc/en-us/articles/15297425105303-Explore-design-files)

### Proof Map

- The single-post routes stretched a photo across the full desktop map. Contained their proofs and used a route line to carry the path forward.
- Gave evidence, results and the next move visibly different weights and added a vertical connection on phones.
- Put the team credit next to the purpose of each route and the exact Friday object next to the default action.
- Kept Google’s rating in the onboarding view alongside Instagram scale and reach, with the complete evidence a tap away in the kit.
- Turned the opened concept into a layout proof and stayed in the same map while the selected caption changed.

The reference is a transport diagram’s ability to give every route a job and every stop a name. [Transport for London’s map](https://tfl.gov.uk/maps/track/tube)

### Voice Brief

- Gave playback a clear duration and stronger waveform contrast. The full text remains available in the transcript.
- Stretched the phone composer across the dock so typing is as easy to find as listening.
- Varied the desktop spread’s tile widths and proof layouts so the six concepts read as a sequence of distinct pieces.
- Credited Designer and Strategist on the only decision and linked it to the 18 Dec Reel.
- Made the two-line quiet note part of the previous-week navigation, with one action to return.

The reference is a short show with an optional transcript and chapter navigation. [Apple Podcasts transcripts](https://support.apple.com/en-ca/127831)

## Evidence and scope

- [Before screenshots](sol-ui-round3/before/) and [after screenshots](sol-ui-round3/after/). Each pass includes 48 core views and 40 detail views. Details show the opened kit, opened post, saved edit, quiet note, and expanded connector. The refined pass also includes eight Agents views.
- [Month and weekly note contact sheet](sol-ui-round3/contact-sheet.jpg) shows all four on desktop and at 390 px, including the opened post and quiet note on phone.
- The technical plan adds the approval levels, one local weekly note, two ordinary extra alerts per local week, source precedence for numbers, connector capability checks, results, variety tests, the owner photo path, relevant moments, and a proposed future opt-in delivery extension. [Updated technical plan](sol-technical-plan.md)
- Round 3 uses six generated image fixtures and a local synthetic voice recording. Every December photo is unique. Account numbers, content and team actions are fictional fixtures. The browseable pages run locally and remain separate from the earlier preview rounds.
- TypeScript, ESLint, the 463-test regression suite, and local browser interaction checks passed. Browser checks included month approval and Undo, typed caption replacement, caption Undo, the full kit, the weekly and quiet note, connector details, keyboard-operated Agent switches and audio playback. The preview pages issued zero Blanc backend API requests.
- Production implementation, exact SQL review and disposable database testing remain behind the direction choice. The source briefs were copied into the checkout before the build.
