# BLANC round 4: connect everything and close every loop

This brief is the base for this round. `briefs/sol-final-prompt.md` still applies wherever this file doesn't change it: Part 1's principles, the six moments and the rules. Copy this file into your `briefs/` folder. Re-read Part 1 of sol-final-prompt.md and Part 0 of this file at the start of every phase. Earlier rounds drifted after long builds and context compaction.

Think like a senior marketer who has run social for small businesses, and design like a premium product team. Every fix has to work for every brand: cafés, D2C stores, service businesses and software. Grey Soul is only one test.

**Why this round exists.** Yash tested the live Preview. The plumbing works: real Instagram numbers come through, and an onboarding costs about $0.25. But the new chat screen is an island:
- **It isn't connected to the engine.** `src/lib/brand-chat` calls none of the engine that already exists in this repo: the planner, post writer, picture maker, calendar, scheduler, publisher, connectors, metrics refresh, competitor watch, trends and moments, routines, or learning from edits.
- **Week and Month are placeholders.** Today they say "Your weekly notes will appear here after the first team run" and "Your monthly plan will appear here once it's ready."
- **What onboarding learns is invisible to the rest of the product.** The chat stores it in `chatOnboarding` inside the brand document, and nothing outside `brand-chat` reads it. The engine reads `brandInfo`, `visualKit` and beliefs.

So the owner sees things that lead nowhere. This round connects the new experience to the engine and closes every loop.

Yash's examples in this brief, and the ones I add, are illustrations of a lens, not the full list. Apply the lens to the whole product yourself.

---

## Part 0: the lens (applies to every screen and every step)

### The loop rule
Everything BLANC shows the owner must do one of two things:
- let them reply right there, with a text box or a clear choice
- lead to a place where they can accept, change or skip it

Every such place has a visible done state. After done, the owner sees what happens next and when. In practice:
- no dead ends
- no placeholders
- no "will appear here" without saying when and why
- no button that opens a page with nothing to do on it
- no list of items with no way to act on them

### What "done" means for an owner, in marketing terms
BLANC's job is to get the owner's business found, trusted and chosen, using as little of their time as possible. Every month runs the same five steps:

| Step | Done means | Owner's part | BLANC's part | What the owner sees next |
|---|---|---|---|---|
| **Understood** | Kit Ready | Confirms or fixes what BLANC found (minutes) | Researches, writes the kit, flags only what it's unsure about | The first month's plan |
| **Planned** | Month approved | One session: approve all, change any | Plans a varied month that fits the numbers and the goal, and designs every post | "Your first post goes out Tue 9:00 on Instagram" |
| **Out** | Each post published, or shared where auto-posting isn't possible | Nothing, or one tap to share | Publishes on time, or reminds with a ready-to-share post | A live link and early numbers |
| **Learned** | Weekly note read; the one decision made, or the default applied at its deadline | Reads for 1 minute and answers at most one question | Refreshes the numbers, watches competitors and trends, adjusts next week | What changed and why |
| **Improved** | Next month approved with changes driven by the results | The next month's session | Says plainly "because X happened, we're doing Y" | The cycle repeats |

Every element in the product should sit somewhere in this cycle. If something doesn't move the owner or BLANC along it, cut it.

### First deliverable: the loop map
Before building, write `briefs/sol-loop-map.md`. It has one row for every element on every screen and every background step: onboarding, Home, Week, Month, Kit, post detail, chat, connectors, the weekly run, errors and limits. Each row covers:
- what it shows
- where it leads
- what the owner can do there
- what done looks like
- what happens next
- what the owner sees if it fails

Send the map in your first status update, then keep building. Yash may redirect from it. The final test clicks every element against this map.

### One brain, one engine
- **One brand brain.** The kit onboarding builds is the same data the planner, writer, picture maker and checker read. Either migrate the chat's facts into the engine's brand data, or make the engine read the new kit. Choose one, explain why in your report, and make sure no part reads a stale copy.
- **Reuse the engine.** Wire it in; don't rebuild it. Where an engine part is weak, fix it in place, for every brand.

---

## Part 1: what's broken (all of it gets fixed)

### 1. The chat has no memory
The owner asked "what do you mean?" and BLANC replied "I don't see an earlier message from me here". The cause is in code: `claim_chat_run` already returns the last 10 messages as `history`, but `reply()` in `src/lib/brand-chat/production.ts` only sends `question: run.body`. It also sends only `facts.slice(0, 8)` and no kit.
- **Context:** every owner-facing reply gets the thread history, the kit, the numbers, the goal and the plan.
- **Model:** owner-facing replies use Claude. Right now small turns go to Scaleway first. Owners write rarely, so quality wins. Scaleway is only a fallback for outages.
- **Actions:** BLANC does what the owner asks ("make Tuesday's post about the new bowl", "less emojis") and says it's done. It never asks again for things it can find itself.
- **No internal states:** never show anything like "I couldn't finish checking the kit, so I'll wait". Say what's happening, and what the owner can do, in plain words.
- **Formatting:** 8,258, not 8258. ₹799, not 799.00.

### 2. The chat decides what a message means with text patterns, not understanding
`runChatWork` in `workflow.ts` moves between stages using regexes and "does it end with a question mark". Yash's audit ran your exact `routeTurn` and stage rules on real owner messages:

| Stage | Owner says | What happens now |
|---|---|---|
| Waiting for the goal | "Hi there", "hmm let me think", "Wait, first tell me what you found", "Can you explain the numbers first", "sounds good, go ahead", "My Instagram has 12k followers actually" | Saved as the goal. Then a recommendation and a kit check run on it. |
| Waiting on a kit question | "retry the kit", "Retry kit please", "I don't know", "what do you mean", "skip this for now" | Saved as the kit answer |
| Account read failed | "retry please", "try again" | Not understood. Only the exact word "retry" works. |

Fix it properly:
- Claude understands every owner message in context and turns it into one action from a defined set, using structured output. The actions include:
  - answer a question
  - set or change the goal (any time later too)
  - answer a kit question
  - retry a step
  - change a post
  - change platforms, frequency or formats
  - pause or resume BLANC
  - remember a preference
- If a message is unclear, BLANC asks one short question.
- Patterns may stay only as a cheap shortcut for plain greetings.

### 3. The brand kit is a raw dump, not a kit
Right now the kit page shows scraped evidence line by line. Among it:
- JavaScript code (`{let n=v(Lt,t)…`) and shop UI text ("Log in to check out faster.") listed as voice
- the brand's replies to comments ("Thank you so much for your kind feedback") listed as voice
- bare social links listed as facts
- CSS defaults (#000000, #FFFFFF, #333) listed as brand colours, and the logo shown as a URL
- "Awaiting confirmation" on every line, with no way to confirm anything
- Customers, Why us, Gold examples, Archetypes, Calendar and Guardrails all empty, each asking the owner a question

The kit is BLANC's understanding of the brand, written by Claude from the evidence. It is not the evidence itself.

**Synthesise every section.** Claude reads everything collected and writes each section in plain language. A small source tag on each item shows the evidence when tapped. Raw evidence is never the main view.

**Clean the evidence first:**
- Drop code, CSS, JSON, platform and shop UI strings, cookie banners and navigation text.
- Use the brand's replies to comments only as evidence of community tone.
- Flag collaboration posts with another brand.
- Pick colours from the logo, the product photos and the site's accents, never from neutral CSS defaults.
- Show the logo as an image.

**Fill sections from evidence before asking the owner:**
- Customers: from reviews, comments and who appears in posts.
- Why us: from reviews and the site.
- Archetypes: from the brand's recurring post types.
- Calendar: from the business type, city and past posts.
- Guardrails: start from category defaults (for a café, for example: no health claims, no prices that aren't on the menu, no naming competitors). Always include: never put a customer's name, photo or review in a post without permission. Reviews contain real names, like "Mr. Kothari" in Grey Soul's.
- Ask the owner only for what can't be found, and only when it changes the work.

**Show it like a marketer would:**
- colours as swatches
- the font as a specimen
- products with their photos
- voice as 3–4 traits plus 2 real captions, including the language mix the brand actually uses (English, Hinglish, Hindi or a regional language). Captions are then written in that mix.
- customers as 2–3 short portraits
- why us as reasons, each with a real quote
- archetypes as named recurring post types, each with an example
- the calendar as dated moments
- guardrails as do and don't lines

Light UI, no nested cards, readable in about a minute. **Every section has an obvious way to add, edit or remove items.** Yash couldn't find any way to add anything.

**The numbers move out of the kit and onto Home.** The kit is who the brand is; the numbers change weekly. The strategist still reads both.

### 4. Tasks never finish
"Review what I found for your kit" opens the kit page, and the owner doesn't know what to review, what to approve, or how to finish. Every task needs:
- a specific action
- the place to do it, inside the task
- a visible done state
- to leave Home once done, with a line saying what happens next

For the kit review:
- Show at most 8 items BLANC is unsure about or that are sensitive (prices, claims, guardrails, thin evidence), each with Keep, Fix or Remove.
- Everything else counts as accepted, and the owner can edit it any time.
- Show progress ("3 of 6 checked"). Done marks the kit Ready.
- Owner time: under 3 minutes.

### 5. Onboarding starts wrong and skips the scope Yash asked for twice
- **Start with one box: the website.** That's all. No Instagram field and no time zone field.
  - BLANC finds the platforms itself: links on the site, searches for the brand's profiles, its Google Business Profile, and listings like Zomato, Swiggy, Justdial or a marketplace.
  - It infers the time zone from the location.
  - If someone has no website, the same box accepts an Instagram, Google Maps or listing link.
  - Pasting a full link works.
  - Match brands on something truly unique. Today two brands on linktr.ee in one workspace would count as the same brand.
- **Show the findings, and let the owner correct them.** "Here's what I found" in readable form:
  - each platform with its numbers
  - the products
  - the look
  - 2–3 competitors, with the platforms they're active on
  - what customers say

  The owner can add or remove platforms, fix handles, add or remove competitors, and drop wrong products. Each item gets Keep, Fix or Remove, plus a text box for anything else.
- **Then the scope.** BLANC proposes an answer for each item from the numbers and the stage, so the owner mostly confirms:
  - the goal
  - platforms
  - posts per week on each platform
  - the split between statics, carousels and reels, with one line on what each is for
  - how hands-on the owner wants to be (the autopilot level)
  - what to push, and what never to say

  It's a conversation, not a form, with at most 5 owner replies.
- **Product photos.** Show the products and photos found on the site or store. The owner confirms, replaces, adds better ones (drag and drop, or a phone camera), and names each product. This step is optional, and Kit → Products works any time after.
- **Then** the Pinterest look picks, connecting accounts where possible, and the first month.
- **Onboarding ends in a clear done:**
  - the kit is Ready and the first month is approved
  - "Your first post goes out on Tue at 9:00 on Instagram. I'll send a note every Monday."
  - Owner time: 10 minutes or less.
  - If they leave halfway, they pick up exactly where they left off.

### 6. Pictures must show the exact product
- **Today:** the engine's picture maker does send product photos to GPT Image 2's edit endpoint as real references. But `post-pictures.ts` passes all of a brand's product shots into every post, not the one product the post is about. The chat onboarding has no product upload at all.
- **Fix:**
  - Claude picks which product a post features, and writes the picture brief.
  - Only that product's photos go to GPT Image 2 edit as references.
  - A vision check confirms it's the same product (shape, label, colour, packaging) before the owner sees it.
  - If the check fails, retry once. If it fails again, use the real product photo in a designed layout instead.
- The owner can also drop a photo in chat ("use this for Tuesday") or in the post detail.

### 7. The team does no weekly work for chat brands, and competitors aren't watched anywhere
- **Why:** the old routines only run for brands that have `schedules`, and chat brands are created without any. So `agentItems` stays empty. The weekly note can only report published posts, and there are none until Meta verification. Every week would get the "quiet week" note, and nothing watches competitors.
- **Build a weekly team run** that uses the existing engine (`src/lib/competitors`, moments, routines) and actually:
  - refreshes the brand's numbers on every platform it's on (cost-capped)
  - **watches the confirmed competitors across every platform they're active on**, not only Instagram: what they posted, what worked for them, any offers or launches
  - finds trends and dates that matter to this category and city
  - checks next week's posts against all of that, and adjusts them if needed
  - writes the weekly note from what it actually found, crediting which teammate did what

  On the Preview, a protected "run the team now" trigger runs it, because Vercel doesn't run scheduled jobs on preview links.
- **The numbers are read once at onboarding and never refreshed today.** This run fixes that. Show when the numbers were last updated.

### 8. Long steps can get stuck forever
- Each request is capped at 180 seconds. The onboarding read, and the recommendation plus a 3-post kit check, each run inside one request.
- If a request is cut off, its run sits in "running" until the owner sends another message or the 03:00 daily job runs, and daily jobs never run on Previews.
- The owner would see "I'm reading your website" forever.
- **Fix:** split the work into short steps, each well under the limit. The page nudges the server to resume a run that's still pending after its lease. Show step-by-step progress. After 2 failed attempts, say so plainly and carry on with what's available.

### 9. Still open from earlier
- Find why Claude's onboarding recommendation was rejected and fix the cause. The fallback is for outages only.
- The writer made an unsupported claim and switched products between drafts. Posts may only use kit facts that have a source. Fix the writer, not the checker.
- Don't ask the owner for the menu, address or hours. Find them, cite the source, and ask only for what you truly can't find.
- The Apify cost shows $0. Record the real run cost.
- Hide tasks and open questions until onboarding is finished.
- Fill the numbers instead of showing "Unavailable":
  - posts per week, from the sample
  - strongest format, from the sample
  - views, from reels
  - Google rating and review count, via the Places API or an Apify Maps actor, whichever is cheaper and works
  - anything still missing: one quiet line saying how to get it

### 10. Before launch (just list these in your final report; don't build them now)
- Production runs chat work only when `BLANC_CHAT_ONBOARDING=1`.
- Weekly notes go out from the 04:00 UTC daily job. Deliver them at each brand's local morning instead.
- `chat_enabled` can only be set when a brand is created, so existing brands need a migration plan.
- Check that onboarding works with production's workspace AI budgets.

---

## Part 2: the screens

### Home: full width, independent sections
- **Layout:** today Home is one white panel with empty space on both sides. Use the whole width: several distinct sections side by side, like a calm control room, not a generic grid of rounded cards. In Proof Map's style, light, with BLANC's colours and fonts. On a phone, the sections stack in priority order. Every section is its own closed loop:

| Section | Shows | Leads to | Done |
|---|---|---|---|
| What's next | "Next post: Tue 9:00, Instagram reel" | That post | — |
| Schedule | The next 7 days: thumbnails, platform, time, status | Post detail; the full Week | — |
| Last 30 days | 3–4 numbers right for the stage, with trend and one plain line each | Trend view + BLANC's take + an "ask about this" box | — |
| Top post and quietest post | Real thumbnails, numbers, BLANC's one-line lesson | Post detail. "Make more like this" adds the idea to the next plan and shows where it landed | Idea added |
| Tasks (0–3) | Only real, finishable tasks | Finished in place | Leaves Home, says what happens next |
| Connectors | Every platform, with an honest status | Connect, Fix, or Share | Says what BLANC can now do |
| Competitors this week | Their best post across platforms, plus BLANC's take | "Make our version" adds the idea to Month; "Not for us" dismisses it | Idea added or dismissed |
| Team this week | What each teammate did | Each one's output | — |
| Chat | Full memory, always available | — | — |

- **Ask about this:** every section has "Ask about this", which opens the chat with that item attached.
- **Empty sections:** if a section has no data yet, it shows one line saying when it will.
- **Connector statuses:** check `src/lib/channels` and the publish code for what truly works today. For example, Instagram and Facebook posting switches on after Meta verification, while their numbers come from public data now. LinkedIn may already post. WhatsApp status is a one-tap share. Show exactly that, nothing more.

### Week
- Shows the 7 days, with every post's preview, platform, time, status and actions.
- Below it, the weekly notes.
- **Done:** every post this week is approved, scheduled or out.

### Month
- Shows the plan: weekly themes, format mix, key dates, and every post.
- The month session happens here: approve all, change any, and the picture concepts sit inside it.
- The next month's session opens 5 days before the month ends, as a task.
- **Done:** the month is approved and the posts are scheduled.

### Kit
- The brand brain at the top (Part 3), then the sections, the products with their photos, the guardrails and the review flow.
- Add and edit work everywhere.
- **Done:** the kit is Ready. Later changes apply straight away, with a line saying which upcoming posts they affect.

### Post detail (opened from everywhere)
- **Before publishing:**
  - a preview of exactly how it will look on each platform
  - the caption and the picture
  - "why this post": the goal, the numbers and the kit facts used, each with its source
  - actions: Approve, Change (a text box: "tell BLANC what to change"), Swap picture, Use my photo, Move, Remove, Share now
- **After publishing:** the live link, the numbers, and the lesson.

---

## Part 3: the brand brain (3 options, on the Kit page)

Yash wants a 3D "brain" showing BLANC's understanding of the brand, built around the brand's own logo. It doesn't have to look like a human brain.
- Build 3 clearly different options on `/lab/brand-brain` using Grey Soul's logo plus one other test brand's. Possible directions (illustrations, not specs):
  - the logo as a solid object with the kit's sections orbiting it, lighting up as they're filled and checked
  - a cloud of particles forming the logo, getting denser as BLANC learns more
  - the logo at the core with a ring for each kit section
- It shows how complete and checked the kit is, and tapping a part opens that section.
- It works with any logo: SVG or PNG, wordmark or symbol, light or dark marks.
- Light base, BLANC's colours and fonts, no black UI.
- It loads after the page is usable, and falls back to a still image on slow phones and for reduced motion.
- A 3D library is fine.
- Put screenshots in the report and keep going. Don't wait for Yash's pick.

---

## Part 4: system loops (nothing stops silently)

- **Learning:** owner edits → lesson → confirmed in a batch in the weekly note → applied → visible in Kit under "Learned from your edits".
- **Results:** they shape next month, and the plan says "because X happened, we're doing Y".
- **Failures:** any of these gets a plain message, plus one button to fix it or a line saying what BLANC will do and when:
  - publishing failed (token expired, or Meta not yet verified)
  - picture failed
  - spend cap reached
  - plan limit reached
  - provider outage
  - competitor or number refresh failed
- **Pause and resume:** for a closed shop or a holiday. Scheduled posts are held and pick up again on resume.
- **Outside the app:** the weekly note, and any decision with a deadline, must reach owners who don't open the app. Build email delivery behind a flag, with an in-app preview of the email. Don't send real emails this round. WhatsApp comes later.
- **Several brands and team members:** switching brands, who approves, and who gets the notes.
- **Data rights:** disconnecting an account, or deleting a brand, tells the owner plainly what happens to scheduled posts and data.
- **Formats:** only plan formats the engine can produce well. Reels go through the existing reel pipeline if it's good enough; otherwise don't offer them yet, and say why.

---

## Part 5: the full journey Yash will test

Build until all of this passes on the Preview for 3 different real businesses: a café or restaurant, a D2C store, and a service business. Use only public data. Contact no one and post nothing.

1. **Website in:** within about 2 minutes, "Here's what I found", with the platforms and their real numbers, products, look, competitors and customer voice. The owner corrects it.
2. **Goal and scope:** the goal plus the scope from Part 1 item 5, with BLANC proposing each answer, in at most 5 owner replies. Then a recommendation grounded in the numbers and stage, from Claude, not the fallback.
3. **Products:** the photos found are confirmed, and one better photo is uploaded.
4. **Look:** the Pinterest picker. Build it from `/Users/premai/agentic/blanc-knowledge/briefs/gemini-picture-picker-final.md`. Gemini's unfinished start is on branch `v1/onboarding-pictures` in `/Users/premai/agentic/blanc-knowledge`; bring that in. The brief's budget applies.
5. **Kit:** synthesised and readable. The review has at most 8 items, and Done marks it Ready.
6. **Month:**
   - one session with a varied month that fits the numbers: no repeated picture, no festival spam, post count right for the stage
   - designed posts: a GPT Image 2 picture that fits the copy, with the headline and the logo
   - posts that feature a product show that exact product
   - approve all at once
7. **Edit and learn:** edit one post. The lesson is offered in the weekly note, batched. Undo works.
8. **Out:** approved posts are scheduled in the real calendar. Publishing is shown truthfully for each platform, and posts can be shared where auto-posting isn't connected.
9. **Week:** "run the team now" refreshes the numbers, scans competitors across platforms, finds trends, adjusts next week, and writes a weekly note from real findings. A quiet week gets the quiet version. At most one decision, with a default and a deadline.
10. **Home:** every section in Part 2 works with that brand's real data.
11. **Chat:** "what do you mean?", "why Instagram?", "make Tuesday's post about X" and "retry the kit" all get sensible answers that use the earlier messages, and the requested actions happen.
12. **Every loop:** click every element listed in `sol-loop-map.md`. Each one leads where the map says, has its actions and its done state, and shows what happens next. Nothing dead-ends.
13. **Owner stress test.** Each of these must behave sensibly:
    - every message in the table in Part 1 item 2, at the stage shown
    - changing the goal a week later
    - typos, and a Hinglish message
    - a private Instagram
    - a business with no website
    - pasting full links
    - closing the tab mid-onboarding and coming back
    - sending the same message twice fast
    - two people on the same brand at once
14. **Nothing broken:**
    - no wait over 2 seconds without visible progress
    - no internal words like "fixture", "fallback", "sample" or "awaiting confirmation"
    - no raw URLs or code in the UI
    - no walls of "Unavailable"
    - nothing black
    - it reads well at 1440 and 390

---

## Part 6: rules for this round

- **Phases.** Work autonomously, in this order:
  - Phase 0: the loop map (Part 0), and the one-brain decision
  - Phase 1: the foundations. Part 1 items 1 (memory), 2 (understanding messages), 8 (no stuck steps) and 9
  - Phase 2: onboarding (item 5), the kit (item 3), tasks (item 4), product photos (item 6), the picker
  - Phase 3: wire the engine: plan, write, pictures, calendar, schedule, publish, connectors
  - Phase 4: Home, Week, Month, Kit and post detail (Part 2)
  - Phase 5: the weekly team run, competitors and numbers (item 7), and the system loops (Part 4)
  - Phase 6: the brand brain options (Part 3)
  - Phase 7: the full test on 3 brands (Part 5)

  Commit after each phase.
- **Database.** The database is shared with production, so changes must be additive only. Plan all the schema changes this round needs first. Send Yash every SQL file at once, with a one-line reason for each, and wait for his approval of the exact SQL before applying any. Keep working on non-database parts while you wait. Never run `migrateBrandPostsToTable` on existing brands, and never touch existing brands' data.
- **Pushing:** you may push `blanc-chat` to GitHub whenever you need a fresh Preview. Never push main, never merge, never open a PR.
- **Spend:** about $30 in total provider spend for this whole round (Claude, Apify, Scaleway, fal, Google). Report the spend in each update. Stop and ask before going past it.
- **Nothing outward:**
  - no posting to any real account
  - no messages or emails sent
  - no contacting the test businesses
  - no sign-ups
- **Keys:** never print or commit them.
- **Status updates:** in 5 lines, with screenshots, after each phase. Don't stop for anything else unless you're truly blocked. Make sensible calls and note them.

## Done when
All 14 steps in Part 5 pass on the Preview for all 3 brands. Then send Yash:
- the Preview link
- screenshots of every step for one brand, and the Home and kit screens for the other two
- the final loop map
- the real cost per brand (onboarding, and a month of designed posts)
- the 3 brand brain options
- the before-launch list
- anything that still doesn't meet this brief, said plainly
