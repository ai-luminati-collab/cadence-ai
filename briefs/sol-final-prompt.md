# Sol: the final brief

This is the last big brief. If it disagrees with `sol-build-plan.md` or `sol-round-2-prompt.md`, this one wins. Everything in those two that this doesn't change still stands.

**Before anything else:**

1. Copy these three files into your `briefs/` folder:
   - `/Users/premai/agentic/blanc-knowledge/briefs/sol-build-plan.md`
   - `/Users/premai/agentic/blanc-knowledge/briefs/sol-round-2-prompt.md`
   - this file
2. Re-read Part 1 at the start of every phase and before every report. It's how I think about BLANC, and it beats any example I've ever given you.

---

## Part 1. How to think

BLANC is a team of proactive AI marketing agents for small business owners. These are the rules behind every screen, message and feature.

### 1. The owner's time is the product.

- **Time targets:**
  - Onboarding takes 10 minutes or less of the owner's time.
  - After that, about 10 minutes a week on average.
- **Approvals:**
  - One short monthly session approves the whole month in one go.
  - No daily approvals and no daily chores.
- **Batch everything:** approvals, picture concepts, learning confirmations and questions.
- **Default to doing.** Inside the approved plan, the brand kit's guardrails and the owner's autopilot level, the team acts without asking.
- **Ask only when the owner is the only one who can answer.** That means a fact we can't find, a price, consent for a person in a picture, a new product, or something risky. Every question says why it's being asked.

### 2. Every recommendation fits the account's numbers.

**Read the account first.** Before recommending anything, read:

- followers
- posts per week
- average likes, comments and views on recent posts
- which formats get reach
- the Google rating and the number of reviews

Get these from the connected account if there is one, from the public profile through Apify if not, and from the owner if neither works.

**Recommend only what can work at that size.** Give the reason in one line, with the number behind it.

**An example of the reasoning (not a rule to copy):**

- A sandwich shop with about 250 Instagram followers and about 10 likes a post won't fill today's lunch orders with an Instagram post.
- Its Instagram job this month is getting found and earning trust.
- Same-day offers belong where it already reaches customers directly: WhatsApp status to saved customers, its Google profile, and delivery apps.

**Never promise or imply an outcome the channel can't deliver.** Set honest expectations at the start, and report against them.

### 3. Strategy follows the account's stage.

| Stage | What to do |
| --- | --- |
| New or small (few followers, low engagement) | Introduce the brand. Show real products and the people behind them. Add proof: reviews and the craft. Use formats that reach new people: reels, location tags, and collaborations with nearby businesses. No hard selling and no games. |
| Growing | Build habits: recurring series, community, and posts from customers. |
| Established | Conversion and retention: offers, launches, loyalty. |

Work out the stage from the numbers, the type of business and the owner's goal. Don't hard-code thresholds.

### 4. Proactive means done, not asked.

- **The team works every day** on competitors, trends, results and the calendar.
- **It speaks only when something is worth the owner's attention:** a result, a problem or an opportunity.
  - Each one comes with a recommendation, plus what BLANC will do by default and when. For example: "I'll swap Friday's post for this unless you say no by Thursday at 6 pm."
- **The default rhythm is a short weekly note:**
  - what went out
  - what happened, with honest numbers
  - at most one decision
- **Quiet weeks** get a two-line note. On most days there's no message at all.
- **Never send a message just to look busy.**

### 5. Design for how the owner feels.

- **The goal:** the owner should feel looked after, understood, proud of their brand, and in control.
- **How it shows up:**
  - Show their product at its best.
  - Speak warmly and plainly.
  - Let them see the team quietly at work.
  - Celebrate real wins honestly.
- **Never guilt them.** No streaks, no red badges, no "you haven't posted".
- **Every action says exactly what happens when it's tapped.** For example: "Approve the month: posts go out on the dates shown".
- **Undo is everywhere.**

### 6. Tell the truth, always.

- **Never invent** facts, prices, reviews, results or numbers. Label estimates as estimates.
- **Say plainly what BLANC can't do yet, and what the owner has to tap.**
  - **WhatsApp status:** as far as we know, it can't be posted through an API. So BLANC prepares it and the owner shares it in one tap.
  - **Instagram and Facebook:** posting only works once Meta verification clears. Until then, it's "ready to post".
  - Check before claiming otherwise.

### 7. Every month looks different.

- **No repeats within a month.** No two posts share the same picture, scene or layout.
- **Spread out:**
  - products
  - people and places
  - formats: feed, carousel, reel, story, status
  - moods
- **The demo has to show this too.** Round 2's December used one sandwich photo six times. That's exactly what I hate.

### 8. The owner never waits on a blank screen or sees something broken.

- **Keep things moving:**
  - Work in the background.
  - Keep talking while research runs.
  - Show progress in plain words.
- **Recover quietly:**
  - Swap in fallbacks without fuss.
  - Never leave a dead end or a broken image.
- **Anything slower than about 2 seconds shows visible progress.**

### 9. Every brand, every business.

- **Every fix and every bit of logic works for:** cafés, shops, D2C brands, services and software companies, not just Little Stack.
- **India-first** (₹, WhatsApp, Hinglish, festivals, Swiggy and Zomato), **but not India-only.**

### 10. Examples are illustrations.

- **Every example in my briefs shows reasoning.**
- **Never copy one into the product or the demo as a rule.**
  - Don't build around the lunch rush just because I once mentioned lunch.
  - Don't put a post up for approval every morning because round 2 drew one.
- **Reason fresh for each brand.**

### 11. Premium, and human.

- **Premium:** keep the premium bar from round 2. No black UI.
- **Human:** everything BLANC says reads like a person talking.

### Check before you ship anything

Before you design a screen, write a message or finish a feature, answer these:

1. Does this save the owner time or spend it? If it spends time, is it worth it?
2. Is it grounded in this account's numbers and stage?
3. Would a senior marketer recommend this to this business?
4. Is everything on it true, with a source?
5. How will the owner feel looking at it?
6. Does it look premium next to Linear, Claude or Airbnb?
7. Does it work for a business that isn't a sandwich shop?

If any answer is no, fix it before you move on.

---

## Part 2. UI round 3

### My verdict on round 2

- **Thread and Workbench are the real contenders.** Drop Messenger; it works, but it's boring.
- **Thread:** I like it. Three fixes:
  - connectors aren't visible anywhere
  - the space beside the conversation is wasted (big empty sides on desktop)
  - it needs more emotion
- **Workbench:** good. Using the same colours as Thread is fine; that's our brand.
- **Repeated photos:** every December post uses the same sandwich photo. That never happens again (rule 7).
- **The 9 a.m. "approve today's post" moment is wrong** (rules 1 and 4). Replace it with the weekly note below.

### Build four directions

Each direction gets its own folder and its own components. Leave rounds 1 and 2 where they are.

**1. Thread v3**

- **Use the space.** On desktop, put a calm, live side panel beside the conversation. It holds:
  - this week at a glance
  - what the team is doing right now
  - the connectors and their status
  - the latest honest result

  It's quiet context, not a dashboard. On phones, it folds into one tappable line at the top.
- **Make connectors visible**, in the side panel and in the rail. Each one shows what it does (posts for you, ready to share in one tap, or reads your numbers) and its current state.
- **Add emotion** (rule 5):
  - their product shown big and beautiful
  - warm, human copy
  - the team's quiet presence
  - honest small wins

**2. Workbench v3**

Apply the same fixes wherever they fit: connectors on the stage and the handles, better use of space, emotion, and a varied month.

**3 and 4. Future A and Future B**

- **The aim:** something unique and innovative, with an experience nobody has seen in a marketing tool.
- **Only two restrictions:**
  - **Colours:** BLANC's only, from `/Users/premai/agentic/blanc-brand/kit/tokens/`, on a light base. No black UI.
    - blue `#2A3BFF`, ink `#1B1B1F`
    - creams `#FFF8EE` and `#FFF3DC`
    - pinks `#FFD9E8` and `#FF8FC7`
    - yellow `#FFC83D`, red-orange `#FF5A36`
    - mint `#C9F2D5`, green `#0F7B5A`
    - white
  - **Fonts:** Funnel Display and Funnel Sans only.
- **Everything else is open:**
  - layout and navigation
  - the interaction model and motion
  - gestures
  - spatial or canvas ideas
  - voice-first
  - generated screens

  Take real risks.
- **A and B must be different ideas,** not one idea done twice.
- **They still have to follow Part 1:**
  - The owner talks to BLANC in plain words.
  - The owner spends very little time.
  - Everything is grounded in the numbers, and everything is true.

### Six moments

Show each moment in all four directions, at 1440 px and 390 px.

1. **Onboarding.**
   - BLANC has read the site and the account's numbers.
   - It gives an honest first recommendation, based on those numbers.
   - It asks one question whose answer changes the plan, and says why it's asking.
2. **Brand kit.** The cover appears in the chat, then the full ten-section kit opens. All ten sections from round 2 still apply, plus the "Where we stand" numbers (Part 3, item 3).
3. **The month session.**
   - The whole month is on one screen. Every post shows its concept, picture idea, channel and date, and no two are alike.
   - The owner approves the month in one go, or changes one post by typing.
   - The aim is under 10 minutes.
4. **Edit and learn.**
   - The owner changes something.
   - BLANC applies the change and notes what it learned.
   - Learning confirmations are batched into the weekly note, unless the owner said "always" or "never".
   - Undo is there.
5. **The weekly note (proactive).**
   - It says what went out and what happened, in honest small numbers.
   - It brings at most one decision, with a default action and a deadline, and credits the teammates who did the work.
   - Also show the quiet-week version: two lines.
6. **Connectors and results.**
   - What's connected, what each connector does, and what's waiting on whom.
   - "Is this working?" in plain words: honest numbers, and what BLANC is changing because of them.

### Fixture and process

**Little Stack's numbers.** Give the account real-looking numbers so the demo shows rule 2. For example:

- 280 followers
- about 11 likes a post
- 4.4 on Google, with 120 reviews

**Pictures.** December needs six different pictures. Use the image tool, at most 8 images.

**Process.** Run the same critique loop as round 2. Then stop and send:

- screenshots
- `briefs/sol-ui-round3.md`
- one contact sheet showing all four directions on moment 3 and moment 5

---

## Part 3. Changes to the product

Add these to the technical plan now.

### 1. Approvals

- **The default:**
  - One monthly planning session that approves the whole month, with "change one post" available.
  - The finished posts for each week are then checked in one batch.
- **Picture concepts are part of the month session.** Each post card shows its concept and the photo it will use.
- **Ask about a single post only for exceptions:**
  - a person's face
  - a new product
  - a price or a claim
  - anything sensitive
- **Autopilot levels.** The owner picks one and can change it any time:
  1. "I check the month and the finished posts." (This is the default.)
  2. "I check the month; finished posts go out."
  3. "Full autopilot; weekly note only."
- **Moving between levels:**
  - BLANC can suggest moving up a level once the owner has approved most posts unchanged for a few weeks.
  - It never moves up on its own.

### 2. The daily run (A2) changes

- **The team still runs every day.**
- **What the owner sees:**
  - the weekly note by default
  - event messages only when they're worth it, at most 2 extra a week unless something is urgent
- **Deduplicate the messages.**
- **Every message carries a recommendation and a default action.**

### 3. Numbers first

- **When:** read the account's numbers during onboarding, and again before every monthly plan.
- **Where they come from, in this order:**
  1. the connected account
  2. the public profile, through Apify
  3. the owner
- **Store them in the kit's Facts section** under a "Where we stand" heading, with the source and date for each:
  - the channel
  - followers
  - average engagement
  - the best format
  - the Google rating and number of reviews
- **Each channel gets a goal for the month,** worked out from these numbers. The Strategist has to cite them.
- **Add to the kit test:** any recommendation that ignores the numbers fails.

### 4. Results

- **Every week, show honest numbers for each channel.**
- **Compare them with last week and with the goal.**
- **Explain them in plain words, plus what BLANC will change.**

### 5. Connectors, told honestly

| Connector | What it does |
| --- | --- |
| Instagram and Facebook | Posts once Meta verification clears. Until then, it's "ready to post". |
| Google Business Profile | Posting needs API access. Check what we have; otherwise it's "ready to post". |
| WhatsApp status | One-tap share. No posting through an API. |
| Website | BLANC reads it. |
| Shopify | Uses the existing webhook. |
| Delivery apps | Manual. |

- **Each connector card says:**
  - what it does
  - what it needs
  - its status
- **Connectors are visible from day one.**
- **Onboarding asks at least for the Instagram handle,** so BLANC can read the public numbers.

### 6. Variety check

- **The planner and the designer never repeat a picture, scene or layout within a month.**
- **Check for repeats before the month is shown to the owner.**

### 7. Photo from the owner

- The owner can send a photo in the chat (for example, today's special), and BLANC does the rest.
- This reuses the picture flow.

### 8. Festivals and trends

- **Only use the ones that matter to this business's customers.**
- **No festival spam.**

### 9. The weekly note outside the app

Propose sending it by WhatsApp or email in the plan, but don't build that yet.

---

## Part 4. After I pick: build everything

### Phase order

| Phase | What it covers |
| --- | --- |
| A | Foundation, and onboarding with the numbers (Part 3, item 3) |
| A2 | The team's daily run and the weekly note (Part 3, item 2) |
| B | The month session, batch approvals, pictures and Claude designs (Part 3, items 1 and 6) |
| C | Edits, learning and Undo |
| D | Connectors, results and suggested replies (Part 3, items 4 and 5) |
| E | The monthly report and deeper competitor watch |

**A, A2, B and C must be finished before Sunday.**

### The Sunday test

This is what I'll do on Sunday, so build for it.

1. **Start.**
   - Paste a real business's website and Instagram handle.
   - Answer at most 5 questions.
2. **Get the essentials, in under 10 minutes of my time:**
   - a brand kit with sources
   - honest goals based on the numbers
   - a varied month plan
   - the first 3 posts, designed with real product photos
3. **Approve and edit.**
   - Approve the month in one go.
   - Change one post by typing.
   - See BLANC learn from it, then undo it.
4. **See the team work.**
   - Start the team's run.
   - Get one weekly note with one decision and a default.
5. **Quality.**
   - Nothing is broken and nothing is invented.
   - Every wait is explained.
   - It works on my phone.

### How to work

- **Work through the phases on your own.** Stop only for:
  - spending above the caps
  - migrations on the shared database (show me the SQL)
  - deleting anything
  - anything that reaches the outside world: push, deploy, publish, email or payment
  - any change to Part 1
- **Before you say a flow works,** click through it yourself at 390 px and at 1440 px.
- **When A to C pass the Sunday test locally,** ask me to approve a push to a preview branch.
- **After each phase, report in 5 lines or fewer, plus screenshots:**
  - what works
  - what doesn't
  - the cost per onboarding so far
  - the cost per brand per month so far

---

## Part 5. Rules that still stand

**Git**

- Stay on `blanc-chat`.
- Never push, merge or deploy without my yes.

**Database and tests**

- Migrations:
  - Run them in a disposable database first.
  - Show me the SQL before anything touches the shared database.
  - New brands only.
  - Never call `migrateBrandPostsToTable` on existing brands.
- No `test:db` without my OK.
- `test:v2` stays green.

**Secrets and the outside world**

- Never print or commit secrets.
- While testing: no publishing, no connecting real social accounts, no emails, no payments.

**What else still stands from `sol-build-plan.md`**

- The model split: Claude handles onboarding, big moments, copy, pictures, learning, plans and reports; Scaleway handles small turns, suggestions and metrics.
- The 40-message routing test and the cost caps.
- The picture flow, rescheduled per Part 3, item 1: concepts are approved in the month session, then GPT Image 2 makes them with the real product photo, then Claude designs them.

**The brand kit**

The ten-section brand kit spec from round 2 stands, plus "Where we stand".

**The Pinterest picker**

- Gemini is building it on `v1/onboarding-pictures`. The brief is `/Users/premai/agentic/blanc-knowledge/briefs/gemini-picture-picker-final.md`.
- Leave a slot for it.
- If I tell you Gemini couldn't build it, build it yourself from that brief.
