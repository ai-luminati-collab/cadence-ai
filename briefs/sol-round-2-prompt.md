# Sol, round 2: three real directions and a full brand kit

Don't start Phase A yet, and ignore the "go with A" suggestion in the composer. I'm not picking A, B or C. Here's why, and what I need instead.

**What BLANC is:** a team of proactive AI marketing agents. That's the claim we'll make, so the product has to prove both words on screen:

- **Team:** the owner can see which teammate did each piece of work.
- **Proactive:** BLANC starts conversations on its own, with the work already done.

Every direction below has to show both.

## What missed in round 1

1. **A, B and C are one design in three colours.** They share one component (`preview.tsx`) and one stylesheet. The layout, order, cards and composer are identical. I asked for different products, not different skins.
2. **None of them looks premium yet:**
   - There are document headlines inside a chat ("Plan your first month", "Brand kit").
   - C nests a card inside a card. The sidebar is tinted. The preview toolbar sits inside the design.
   - The post appears as a photo plus text, not as the finished post the way it would look on Instagram or WhatsApp.
   - The app frame is generic: logo top-left, brand badge, Chat/Search nav. Nothing in it is memorable.
3. **The brand kit card is five one-line rows.** That works as a cover, but there is nothing behind it. The kit is the most important object in BLANC. See section B.

## Before you start: skills

I installed these into `~/.codex/skills`:

- frontend-design, design-critique, ux-copy, accessibility-review, design-system, user-research
- product-marketing, onboarding, social, copywriting, marketing-psychology, customer-research, humanizer, no-ai-slop

Read frontend-design, design-critique, ux-copy and product-marketing before you design anything. Also use the ones you already have: design-principles, web-design, creative-direction, minimalist-review. In the report, say which skill changed which decision.

## A. Three directions that are actually different

Each direction gets its own folder, components and styles: `src/app/lab/chat-v2/<slug>/`. Only the fixture data and BLANC's brand tokens are shared. If two directions would look the same with the colours swapped, one of them isn't a direction yet. Leave round 1 where it is.

The directions must differ on all five of these:

- **Layout:** where the conversation sits and where the work appears.
- **Objects:** how a post, the calendar and the kit appear.
- **Navigation:** what happens as tabs unlock.
- **Type and density.**
- **Motion:** how new messages, running jobs and "learned" moments appear.

Start from the three below. You may replace one with a better idea if it stays structurally different from the other two. Tell me why if you do.

### 1. Quiet

**Reference:** the Claude and ChatGPT home screens.

- The screen is just the conversation. There is no sidebar until a tab unlocks, then a thin icon rail.
- BLANC's turns are plain text, with no bubbles.
- Work shows up as large objects in the stream:
  - a post: a real phone-size preview
  - the month: a horizontal strip of days with thumbnails
  - the kit: a short cover with "Open full kit"
- The premium feel comes from type, space and restraint.

### 2. Chat + Stage

**Reference:** Claude artifacts and Figma.

- A narrow chat column on the left (380 to 420 px) and a large stage on the right.
- The stage always shows the thing being worked on: the month, the post at true size in a phone frame, or the full kit as a document.
- Cards in the chat are small handles that open on the stage.
- On a phone, the stage becomes a full-screen sheet over the chat.
- This direction is built for reviewing and editing.

### 3. Messenger

**Reference:** WhatsApp and iMessage, done well.

- Owners already run their business on WhatsApp, so BLANC should feel like a very good messaging app: bubbles, quick-reply chips and voice notes.
- Posts arrive as rich media messages that open full screen.
- "This week" is pinned at the top.
- Design for phone first. On desktop, use the messenger web layout.

### Moments to show

Show only five moments, at full polish, each at 1440 px and 390 px:

1. **Onboarding:** BLANC has read the site and asks its first real question, showing what it found.
2. **Brand kit:** the cover card in the chat, then the full kit open (see B).
3. **Month:** the calendar card, then tapping a day to open that post.
4. **Review:** the owner edits a caption, BLANC says what it learned, and Undo is there.
5. **BLANC starts it.** It's 9am and the owner hasn't said anything. BLANC opens the conversation with three things, each credited to the teammate who found it:
   - today's post, ready to approve with one tap
   - a competitor move worth answering
   - a festival coming up, with a plan

### Make the team visible

- **One conversation, one lead voice (BLANC).** The teammates don't chat with each other in front of the owner.
- **Every piece of work says who did it,** with a small role label: Strategist, Writer, Designer, Trend scout, Competitor watch or Analyst.
  - Map each role to a job that really exists in the code: `autonomous_plan`, `copy_narrative`, `art_director`, moments, competitors, `refresh-metrics`.
  - Don't invent roles that have no job behind them.
- **The Agents tab lists every teammate:** what it does, when it runs, what it did last, and an on/off switch.
- **Running work names who's on it.** For example: "Designer is making the feed post and the status version."

### Premium bar

Check every screen against these before you take screenshots.

**Structure**
- No page titles inside the chat.
- No card inside a card, and no more than two levels of containers.

**Content**
- Use real, finished content.
- Render posts as the real designed post, in HTML/CSS, the way the production pipeline will make them.
- Captions must sound believable and read in Little Stack's voice.
- No placeholder text and no stock-photo look.
- Every line of copy reads like a person talking (use ux-copy and humanizer).

**Type and colour**
- One display face and one text face, on a strict type scale, with at most two weights per screen.
- One accent colour, used sparingly, on warm light neutrals.
- No dark or black UI.

**Layout**
- An 8 pt spacing grid with generous margins.
- One primary button per card.
- One icon family.

**Motion**
- Quiet and quick. Messages ease in.
- Running jobs show real progress steps, not spinners.
- The "learned" moment is calm.

**Dev controls and brand**
- Put the direction switch and moment picker in a small floating dev bar, and hide it in screenshots.
- Use BLANC's own kit: `/Users/premai/agentic/blanc-brand/kit/BRAND.md` and `tokens/`, with logo A. Follow its type and colour rules unless a direction has a clear reason not to.

[Optional, Yash: paste 2 or 3 screenshots of apps you think look premium here. Treat them as the taste target, not something to copy.]

### Self-critique loop

Do this for each direction:

1. Build it.
2. Take screenshots.
3. Run design-critique on them.
4. Put them side by side with the reference product.
5. Fix the five biggest problems.
6. Take screenshots again.

Keep both rounds of screenshots so I can see what changed.

## B. Every brand needs a kit as deep as Prem's

At my last company (Prem) the brand kit was a document of about 1,800 lines, in three layers:

1. **Rules:** voice, banned words and structures, and formats per channel.
2. **Calibration:** 276 real reviewer comments, turned into patterns, before/after pairs and settled decisions.
3. **Positive signal:** published posts in full, voice references, a fact sheet, a list of claims we never make, post archetypes and cadence.

On top of that it had a look system (marks, colours, type and layouts) and a log of everything that was rejected and why.

Every BLANC brand needs that depth. A sandwich shop doesn't need 1,800 lines, but the structure and the discipline still apply.

**What BLANC has today**
- The writer gets colours, font, a one-line voice, word lists, rules and an art brief, cut off at 4,000 characters (`formatBrandKitForAgent` in `src/lib/brand-kit.ts`).
- Audience, products, offers and competitors sit in other fields (`BrandInfo`) and in the beliefs table, mostly without sources.
- Nothing holds examples, archetypes or calibration.

Write the kit the way a senior brand strategist would brief a new copywriter on day one.

### The ten sections

Every brand gets all ten. If a section can't be filled yet, it says "Not known yet" and gives the one question BLANC will ask the owner to fill it.

1. **Facts**
   - Products or menu, with prices, photos and what's special about each.
   - Hours, locations, delivery apps and offers.
   - What we can claim, and what we can't.
2. **Customers**
   - Who comes in, when and why (the moments).
   - What customers say, in their own words, quoted from Google reviews and comments.
   - Their objections.
3. **Why us**
   - The alternatives near them.
   - The real difference.
   - Proof: ratings, years in business, review quotes.
4. **Voice**
   - A one-line summary.
   - Do's and don'ts, each with an example line.
   - Words to use and words never to use.
   - The language mix: English, Hinglish, local language.
   - Emoji and hashtag rules.
   - Five lines in voice and five off voice.
5. **Look**
   - Logo, colours (hex and the job each colour does) and type.
   - Photo style and product reference photos.
   - A summary of the owner's Pinterest picks.
   - What never to do visually.
6. **Gold examples:** their own best posts and competitor posts that worked, each with why it worked, from engagement data where we have it.
7. **Post archetypes** for this brand, each with a short wireframe and an example. For example: today's special, behind the counter, a regular's order, a festival post.
8. **Calendar**
   - Their dates: festivals, local events, anniversaries.
   - Posts per week, the platform split, and the static/carousel/reel split. These come from the onboarding scope questions.
9. **Guardrails:** the never-say list, health and legal claims, competitor mentions, people and consent.
10. **Learned from your edits:** every owner edit or rejection, with the before and after, the reason, and the rule it became.
    - This section is empty on day one and grows over time. It is our calibration layer.
    - Every rule here can be undone.

### What every item carries

- Its source: website, Google profile, review, their Instagram, a competitor, the owner said it, or an owner edit.
- A link or a quote.
- A date.
- A confidence level.
- Whether the owner has confirmed it.

Nothing is invented. An item without a source doesn't go in.

### How the kit gets made

- During onboarding, Claude writes the full kit from everything we read: the site, the Google profile and reviews, their Instagram, competitors, the owner's answers, uploaded photos and the Pinterest picks.
- Claude follows the fixed ten-section template. Writing it in several passes, section by section, is fine.
- The owner sees the cover in the chat and can open, edit and confirm any section.
- Every owner edit is a learning event.

### How the kit gets used

- The full kit goes to Claude on every post, picture brief, design, calendar and report call.
- Remove the 4,000-character cap on Claude paths. Use prompt caching on the kit block so it stays cheap.
- Small Scaleway turns get a compact version.
- Every post stores the version of the kit it was written with.

### The kit test

This gate keeps the kit on point.

1. Before the kit is marked ready, Claude writes three test posts from it.
2. A separate Claude check grades each post against the kit:
   - real product names and prices from Facts
   - voice match
   - no never-words
   - no claim without a source
   - fits a customer moment
3. If any check fails, find the thin section and ask the owner one question in the chat.
4. Run the same request twice. Both answers should land on the same product, angle and voice.
5. Log the scores.

### Storage

Propose storage in the technical plan. Prefer reusing `beliefs` and `belief_evidence` for sourced items, and the existing brand document for the look. No new table without my yes.

### Demo

Write a complete kit for Little Stack, with all ten sections filled with believable detail. It must be visible on the full-kit screen in every direction, so I can judge the depth.

## C. Your migration plan

I've reviewed it. It is all additive, `chat_enabled` is off by default and there's no backfill, so it's approved in principle on four conditions:

1. Nothing touches the shared database until I say yes to the exact SQL files.
2. Run the migrations in a disposable database first, with your integration tests.
3. New brands only:
   - No existing legacy-calendar brand opts in.
   - Never call `migrateBrandPostsToTable` on existing brands.
4. Add whatever the kit needs to the plan, and flag it as new.

The build itself waits until I pick a direction.

## D. Build order: proactive moves up

In your phase table, the morning note, moments, competitor watch and the monthly report are all in Phase E, the last phase. If the weekend runs short, that's what gets cut. BLANC would then only answer and never start anything, and we can't call it proactive.

The new order is A, then A2 (the daily run), then B, C and D, then the rest of E (the monthly report and deeper competitor work).

A2 means:

1. **One message per brand per local day,** sent by BLANC with no input from the owner. It always contains at least one finished thing: a ready post, an alert with a drafted reply, or a festival plan.
2. **Competitor-watch and trend alerts post into the chat.** Deduplicate them, and send at most one extra message a day unless it's urgent.
3. **Build it on what already runs.**
   - The existing crons in `vercel.json`: `run-routines`, `morning-ping`, `refresh-metrics`.
   - The existing moments and competitor code.
   - No new paid services.
4. **Proof:**
   - Two scheduler runs on the same day still produce one message per brand.
   - Every message links to the real objects it mentions.

If time is short, A, A2, B and C must be finished.

## Rules

- Stay on `blanc-chat`. Never push, merge or deploy.
- Use fixtures only. No calls through BLANC's paid providers this round.
- For demo photos, use the same image tool as round 1, at most six images.
- `npm run test:v2` must still pass.

## Stop and report

Done when:

- [ ] You've read the skills, and the report says which skill changed which decision.
- [ ] There are three directions, each with its own folder, components and styles.
- [ ] `briefs/sol-ui-round2/` has five moments × two widths × three directions, with screenshots from before and after the critique.
- [ ] Every direction shows the team: work credited to roles, and the Agents tab.
- [ ] The technical plan shows the new order (A, A2, B, C, D, E) and A2's proof.
- [ ] There's one contact sheet image showing the three directions side by side for moment 3 (Month).
- [ ] `briefs/sol-ui-round2.md` covers each direction:
  - the idea in one sentence
  - the reference
  - what it's best at
  - the trade-off
  - the five fixes from the critique
- [ ] The full Little Stack kit, all ten sections, is visible in every direction.
- [ ] The kit spec is added to `briefs/sol-technical-plan.md`:
  - the sections
  - the item shape
  - the storage proposal
  - the kit test
  - caching
  - an estimated cost per brand
- [ ] `test:v2` is green.

Then stop and wait for my pick.
