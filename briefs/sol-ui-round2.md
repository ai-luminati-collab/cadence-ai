# Blanc UI round 2

The previews open at 9 a.m. Blanc is the sender. The finished paneer post names the Writer and Designer. The competitor move names Competitor watch. The Christmas Eve plan names the Trend scout. Agents shows all six teammates, the work they do, their cadence, their last result and a switch.

| Direction | In one sentence | Best for | Trade-off |
| --- | --- | --- | --- |
| **Thread** | A plain conversation with work big enough to review directly in the stream. | Reading the morning briefing and rolling through plans and approvals with minimal navigation. | A long conversation relies more on object links and the unlocked rail to return to earlier work. |
| **Workbench** | A 400 px conversation opens small handles into a separate review stage and a full-screen sheet on phones. | Reviewing and comparing a designed post or working through a long brand kit. | On phones, the owner moves between the chat and the sheet. |
| **Messenger** | A desktop inbox and phone-first chat use a pinned week, rich media and a voice note with its transcript. | Fast replies from the shop and one-tap approvals from the morning message. | The monthly view is a list of planned dates. It takes more scrolling to see the whole plan. |

The layout and density change with the object. Thread uses larger, plain text and a fading turn, followed by a short check line and an inline learning note. Workbench uses compact handles, a stage that slides into place, and a separate progress and edit record. Messenger uses bubbles, a slight incoming lift, a receipt-like progress checklist and a quiet learning message in the conversation. They share brand tokens and fixture data.

## Critique and fixes

[Side-by-side reference comparison](sol-ui-round2/reference-comparison.jpg) pairs the first render of each direction with an official product image. These references informed composition, navigation and action placement.

### Thread

**Reference.** ChatGPT’s centered composition and Claude’s one-conversation reading order. Blanc brings a horizontal run of dates and physical work into that space. [ChatGPT composition](https://cdn.openai.com/API/docs/deep_research_blog.pdf#page=1) · [Claude](https://claude.ai/new)

1. The text at the top read like a headline. Reduced its scale and weight so it reads as a spoken turn. Kept the first question or the finished object as the strongest local emphasis.
2. The month looked like disconnected food images. Added dated work thumbnails with a price or the actual post line. Mobile has a snapping strip and 44 px earlier and later buttons.
3. On mobile the timestamp and long opening copy pushed the festival plan below the first view. Compressed the date margin and the morning content spacing so the third credited finding is easier to reach.
4. The caption editor fell behind phone-sized artwork. In the narrow review layout, the proof sits beside the caption. Opening the post itself still shows the large artwork.
5. The kit’s cover took room away from its index and the calibration entry lacked its own Undo. Tightened the mobile cover, kept the section links visible, and put Undo beside the recorded caption evidence.

### Workbench

**Reference.** Claude Artifacts keeps the object beside the conversation. Figma gives the object its own canvas. Blanc uses that separation for proofs, the calendar and the sourced kit. [Claude Artifacts](https://www.anthropic.com/news/projects) · [Figma canvas](https://help.figma.com/hc/en-us/articles/15297425105303-Explore-design-files)

1. The morning proof had two active Approve buttons on desktop. Kept approval in the conversation there. The mobile sheet exposes it only while the underlying chat is inert.
2. The small morning handles did too much hiding on phones. Added a paneer thumbnail, publication time and one concrete line each for the competitor response and festival plan. Added the menu findings to the mobile onboarding chat as well.
3. The month grid squeezed post names at 390 px and lost context when opening a proof. Added a readable date agenda on mobile and a December return in the stage toolbar. Kept the full grid for scanning cross-week timing.
4. The editable caption came after a full-height phone preview on mobile. Kept the phone larger for ordinary review and used a compact proof with the caption field for the editing state. Added the named feed-proof step next to the editor.
5. The kit’s horizontal list concealed sections offscreen. Replaced it on mobile with a labeled ten-section selector. The desktop stage keeps its document index, and section changes remain through a close and reopen in the current session.

### Messenger

**Reference.** WhatsApp’s pin and rich media, and Apple Messages’ readable audio transcript. Blanc uses a counter-week pin and its own layout, typography and colour. [WhatsApp messaging](https://www.whatsapp.com/messaging) · [Apple Messages voice notes](https://support.apple.com/en-asia/guide/iphone/iph2e42d3117/27/ios/27)

1. The pinned week read like a line of metadata. Gave it a date range, post count and three small previews so it has a clear job.
2. The desktop ready post felt like a file thumbnail. Enlarged the artwork in the rich message and kept the approval label separate from the image tap that opens the full post.
3. The caption editor showed an isolated field. Added the actual artwork and placement alongside the edit, and matched the saved voice note’s duration to its audio.
4. Opening the kit revealed Facts and hid the existence of most other sections at 390 px. Open the kit on all ten section names and entry counts. Facts and each of the other sections are one tap away.
5. Desktop exposed Agents in both the inbox and the conversation header. Kept it in the desktop inbox and the phone header. The six switches still operate in both layouts.

## Skill decisions

| Skill | Decision it changed |
| --- | --- |
| frontend-design | Assigned a separate visual anchor to each layout. Thread uses the date strip, Workbench the proof stage, and Messenger the pinned week and media message. Each is independently implemented. |
| design-critique | Reviewed the rendered first pass for attention, usability, hierarchy, consistency and accessibility, then made the five fixes above for each route. |
| ux-copy | Used outcome labels such as “Approve post,” “Open full kit” and “Save caption.” Made the first onboarding question about who should come in. |
| product-marketing | Put proof of “team” on the work credit, and proof of “proactive” in a finished 9 a.m. dispatch as the default view. |
| design-principles | Kept the post and next decision at the top of the hierarchy. Reduced type that read like a document heading inside a conversation. |
| web-design | Tested the actual rendered routes on two widths and designed different transitions for the inline thread, stage sheet and messenger overlay. |
| creative-direction | Used Blanc’s logo A and Funnel type and made Little Stack’s counter paper, press photos and crop direction consistent across all three. |
| minimalist-review | Put the daily run immediately after the chat foundation and reused existing scheduler and jobs. Demo state stays local. |
| humanizer and no-ai-slop | Cut filler from the morning note and used the owner’s concrete instructions for the caption, time and pickup. |
| accessibility-review | Kept visible focus, named actions, a keyboard-operable calendar, transcripts for audio, labeled switches and reduced-motion support. |
| imagegen | Reused the original paneer reference and created two supporting fixtures, the press and takeaway box. The Messenger voice note is a local speech fixture. |

The skills listed above were read from the Codex folder and the available local Claude folders. No global install was needed for this round.

## Evidence and scope

- [Before critique](sol-ui-round2/before/) · [After critique](sol-ui-round2/after/) · [Month contact sheet](sol-ui-round2/month-contact.jpg). There are 30 core images per pass. The 24 additional images per pass show the kit open, post open, learned state and Agents at both widths.
- The business, competitors, review quotes, analytics and dates are demo data. The kit has all ten sections with dated source excerpts, confidence and confirmation status. “Learned from your edits” starts empty and fills when a demo edit is saved. Kit notes and confirmation switches are session fixtures.
- The technical plan now orders **A, A2, B, C, D, E** and covers scheduler deduplication, real-object resolution, the kit item shape and sources, storage reuse, readiness tests, prompt caching and estimated cost. [Technical plan](sol-technical-plan.md)
- Browser checks covered opening kit and post, saving a caption and undoing it, one-tap approval, keyboard operation of the Agent switches, and Messenger voice-note playback at 1440 and 390 px. TypeScript and ESLint passed. The browser check recorded zero Blanc backend API requests. `npm run test:v2` passed all 463 tests.
- Phase A, exact SQL, disposable database migration tests and live A2 delivery are pending the design choice and SQL review gates. The current work is a local prototype round.
