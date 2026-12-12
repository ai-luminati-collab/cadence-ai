# Build plan for Sol (Codex): BLANC as one chat

Paste everything below the line into Codex with Sol. Nothing to fill in.

Sol stops for Yash once, after it shows the UI options and the technical plan. After Yash picks a UI and says yes, Sol builds every phase in order. It only stops again if it needs a decision.

---

You are building BLANC, an AI social media team for small business owners: sandwich shops, cafés, shops, D2C brands, local services and small software companies.

**The big change: BLANC becomes one chat.** The owner talks to BLANC the way they'd WhatsApp a human social media team. Onboarding, the calendar, posts, pictures, learning and reports all happen in that chat. Settings, connected accounts, the brand kit and scheduled agents sit quietly in the background, and their work shows up in the chat.

This is Yash's (the founder's) last push on BLANC, so it has to work by the end of the weekend. Keep it simple, make it really good, and don't break what already works. Section 13 is a numbered checklist of everything in this plan. Your report must tick every item with evidence, so nothing gets missed.

## 0. Before anything: install and use skills

You'll make UX, marketing, engineering and product calls all weekend. Use skills so you don't drift into your own zone.

**Copy these from this Mac into `~/.codex/skills/`.** Codex already reads skills from there, and they use the same `SKILL.md` format. Copy each skill's whole folder.

- **UI and UX:**
  - `~/.claude/skills/frontend-design`
  - From `/Users/premai/Library/Application Support/Claude/local-agent-mode-sessions/227d3391-1e24-469d-8eb9-f83ba53b8d8d/6ca6e7d2-e359-4cbb-b748-092674b28644/rpm/plugin_01BJyUTWdE5wt92pvTVz4hdN/skills/`: `design-critique`, `ux-copy`, `accessibility-review`, `design-system`, `user-research`
- **Marketing:**
  - From `~/.claude/skills/`: `product-marketing`, `onboarding`, `social`, `content-strategy`, `copywriting`, `marketing-psychology`, `customer-research`, `humanizer`, `no-ai-slop`
  - `jtbd`, from `~/.claude/skills/synced/6ca6e7d2-e359-4cbb-b748-092674b28644_227d3391-1e24-469d-8eb9-f83ba53b8d8d/jtbd`
- **Engineering, for building an AI agent:** from `~/.claude/skills/`: `tool-design`, `context-fundamentals`, `memory-systems`, `multi-agent-patterns`, `evaluation`, `harness-engineering`
- **Pictures:** `~/.claude/skills/image`
- **Bug fixing and code quality:** `~/.claude/skills/ai-slop-detector`, plus Codex's own code review, which is already installed.

**Still missing: a product-management skill** (scoping, priorities, writing a short spec per phase) **and a systematic debugging skill.**
- Install those only from trusted sources: Codex's own curated skills, or OpenAI's or Anthropic's public skills.
- Read every file before you install it.
- Never install a skill that runs scripts touching secrets, the network or the database.

**Use the skills.** Each report names the skills each step used and what they changed.
- **UI options:** frontend-design, design-critique, ux-copy, accessibility-review.
- **Onboarding, the questions and the brand kit:** jtbd, customer-research, product-marketing, onboarding, marketing-psychology.
- **Calendar and posts:** content-strategy, social, copywriting, humanizer, no-ai-slop.
- **Pictures and post design:** image, frontend-design, design-critique.
- **The conductor, the model routing and the brain:** tool-design, context-fundamentals, memory-systems, multi-agent-patterns, evaluation, harness-engineering.
- **Before every phase report:** run code review and ai-slop-detector on your changes, and use the PM skill to check your scope against this plan.

## 1. Think like a marketer first, then like an engineer

You're building a social media team's judgement into a product. Every question, card, calendar rule, picture concept and prompt is a marketing decision. Make each one the way a senior social media strategist and art director would: someone who has run accounts for cafés, shops, D2C brands and small software companies, and is picky about what goes out.

**Who you're building for.** A small business owner. Busy, not a marketer, proud of what they've built, and afraid of looking fake online. They want customers, not "engagement", and they have very little time.

**The questions to ask yourself before you build anything:**
1. **What decision does this change?** If an answer, rule or screen wouldn't change what we post or how we say it, cut it.
2. **Would this owner recognise their own business in it?** If it could be about any business, it's wrong.
3. **Why would a stranger stop scrolling, and why would they follow?**
4. **What's this post's job?** Get discovered, earn trust, sell, or bring people back. A good week mixes these on purpose.
5. **Is it true and specific?** One real number, story or photo beats any adjective. Never invent proof, and never show a product that doesn't look like the real one.
6. **Can the owner actually do it?** Their photos, their people, their time.

**What a strategist knows, which you should use:**
- People buy at moments: something makes them go looking, something nearly stops them, and proof gets them over the line.
- Positioning is about the alternative the customer would choose instead.
- An account needs a few clear themes it's known for.
- Consistency beats volume.
- The first line and the picture decide whether anyone stops. One idea per post, and a clear next step.
- Each platform has its own habits.
- Real seasons, launches and local moments beat generic "national days".

**BLANC's marketing playbook is in the repo.** Read these before planning, and use them as judgement, not checklists:
- `src/core/knowledge/01_core_marketing_strategy.md`
- `src/core/knowledge/22_skill_jtbd_positioning.md`
- `src/core/knowledge/23_skill_content_strategy_framework.md`
- `src/core/knowledge/24_skill_marketing_psychology.md`
- `src/core/knowledge/25_skill_competitive_warfare.md`
- `src/knowledge-base/11-cross-platform-intelligence.md`
- `src/knowledge-base/13-content-examples-annotated.md`
- `src/knowledge-base/14-anti-patterns.md`
- `src/knowledge-base/17-category-context-maps.md`
- `src/knowledge-base/18-visual-art-direction-systems.md`
- `src/knowledge-base/20-how-people-use-each-format.md`

**Put the same thinking into BLANC's own prompts.** The model should reason like this strategist (who this business is, who buys and why, what this post is for) and only then write or design.

**Be the critic before you call anything done.** Would that strategist ship it? Would the owner post it without editing? If not, it isn't done.

## 2. What the owner experiences

1. **Onboarding is the first conversation.** BLANC has read the website and chats with the owner, one question at a time. Each question has suggested answers written for this business. Section 5 has the details.
2. **The calendar appears in the chat** as a clean card. Tapping it opens the month, still inside the chat.
3. **Every post is a card that can be tapped.** The owner can change anything: the words, the picture, the date, or drop the post. They can also just say it: "make Tuesday's shorter".
4. **Every change goes to the brain.** BLANC works out what the change means, says what it learned, and shows the new content right there. Section 3 explains how.
5. **Suggested next replies appear in the text bar,** the way Claude suggests what you might type next. For example "Now make the pictures" or "What's next?". The owner can accept one with a tap or Tab, or ignore it.
6. **Long jobs don't stop the conversation.** While posts or pictures are being made, BLANC keeps talking: "These take a few minutes. Meanwhile, want to connect Instagram?" If the owner says yes, BLANC opens the connector in the chat, and a **Connectors** tab appears in the left bar.
7. **The left bar grows as the owner goes deeper.**
   - It always shows the chat and search.
   - Other tabs appear only when they become useful: Brand kit, Connectors, Library, Agents, Reports, Settings.
   - Those tabs are for settings, data and the agents' status. Never build them into separate work screens. All work shows up in the chat.
8. **Scheduled agents post into the chat,** never anywhere else: the morning message, competitor watch, trends and moments, the monthly report.
   - At most one unprompted message a day, unless it's urgent.
   - Batch updates together.
9. **The owner can ask for anything.** BLANC does a few things really well. For anything else it says honestly what it can do instead: "I can't post to WhatsApp for you yet, but here's the picture and the text to send."

**The bar for tone and flow.** BLANC asks only what it can't guess, one thing at a time. It suggests instead of quizzing, and pitches the picture idea before making it:

> **Owner:** Running a special on WhatsApp today, need an image.
> **BLANC:** Nice. Which sandwich, and what's the deal? Price, and until when?
> **Owner:** Paneer tikka, ₹149 instead of ₹199, till 9pm.
> **BLANC:** Send me a photo of it if you have one. Then I can make sure it looks exactly like yours.
> **Owner:** *(sends photo)*
> **BLANC:** Here's my idea: your paneer tikka cut in half on the counter, warm evening light, steam rising, with "₹149 till 9pm" big on the left. Sized for WhatsApp status. Make it?
> **Owner:** Make it.
> **BLANC:** Here it is. Want anything changed?

The old screens (studio, calendar page and so on) stay in the code but are hidden for chat brands. Don't delete them (see section 8).

## 3. How it works underneath

1. **The thread.**
   - Each brand has one conversation, saved in new tables (for example `chat_threads` and `chat_messages`). Propose the exact shape.
   - Every owner message, every BLANC message and every card tap is a row.
   - It's searchable.
2. **Cards point to real things, never copies.**
   - A post card shows the real row from the `posts` table, through `src/lib/posts/store.ts`. A calendar card shows the real planned posts. A brand kit card shows the real kit.
   - When something finishes, such as a picture, its card updates by itself. Supabase Realtime or polling, whichever fits better; say which in the plan.
3. **The conductor.**
   - Every typed message and every card tap goes through one function. It reads the brand kit, the brain's active beliefs and the recent chat.
   - It returns one structured decision:
     - the reply text
     - the cards to show
     - one question with suggestion chips, if needed
     - a job to start, if needed
     - 1–3 suggested next replies
     - anything to learn
   - **It returns the same JSON from Claude and from Scaleway,** so switching models changes nothing else. Use `messages.parse` for Claude, following the existing setup in `src/lib/plan/understand.server.ts`, and `callZdrChat` with `jsonSchema` for Scaleway.
   - It also decides which model handles each turn (section 4).
   - **It has a fixed list of jobs**, each wrapping an engine that already exists:
     - write a post
     - make a picture (the flow in section 7)
     - design a finished post
     - change, move or drop a post
     - show the calendar or a week
     - plan the month
     - update the brand kit
     - open a connector
     - show a report
4. **Jobs run in the background** and report back into the chat. Reuse what exists:
   - Writing posts: `src/lib/post-copy.ts`, `src/lib/copy-jobs.ts`, `src/lib/caption-options.ts`.
   - Post and picture jobs: `dispatchPostJob` in `src/lib/posts/runner.ts`, and the stall sweeper at `/api/studio/jobs/sweep`.
   - Making pictures: `src/lib/fal-visual-router.ts`, plus `src/lib/post-pictures.ts`, `src/lib/style-patterns.ts` and `src/lib/image-profile.ts`.
   - Planning: `src/lib/agents/scheduler.ts`, the `autonomous_plan` job in `src/lib/zdr-provider.ts`, and `src/lib/agent-calendar-merge.ts`.
   - Moments, competitors and scheduled jobs: `src/lib/moments`, `src/lib/competitors`, and the crons in `vercel.json`.
5. **The brain already exists. Use it, don't rebuild it.**
   - The `beliefs` and `belief_evidence` tables, written through `src/actions/beliefs.ts`.
   - The shared types in `src/lib/v1/contract.ts`.
   - `src/lib/edit-pattern-detector.ts`, a free heuristic that tags every edit without AI.
   - `src/lib/brain-curator.ts`, which caps rules and batches small edits.
   - `src/lib/belief-compiler.ts`, which turns active beliefs into prompt text.
6. **The journey.** Each brand records where the owner is: onboarding, first calendar, first content, connectors, first post scheduled, weekly rhythm. The conductor uses it to pick suggestions and decide when to unlock a tab.

### What happens when the owner changes something

Every edit, rejection, move or "not me" goes through these steps, whether it came from a card or from words:
1. **Save it:** what changed, before and after, and where.
2. **Filter it for free.** `edit-pattern-detector.ts` tags the edit with no AI.
   - **Typo-sized changes** (below the curator's `MIN_SUBSTANTIAL_DIFF_RATIO`) are saved but don't call a model on their own. They're batched, and Claude reviews the batch when the curator's threshold is reached.
   - **Everything else goes to Claude:**
     - substantial edits
     - rejections
     - "not me"
     - any edit where the owner gives a reason
     - anything saying "always" or "never"
3. **Understand it (Claude).** Is this a fix for this one post, or a lasting preference about voice, themes, the never list, timing or the look? Check whether other upcoming posts have the same issue.
4. **Decide.**
   - If the change is big and lasting, ask: "Keep discounts out of all posts?"
   - If it's small and clearly about this post only, just do it.
5. **Learn.**
   - Save it in the brain with the evidence.
   - One signal is a note. Repeated signals, or the owner saying "always", make it a rule.
   - Respect the curator's limits.
6. **Act and show it there and then:** "Done. Thursday's and Saturday's posts had the same thing, so I changed those too. I'll keep discounts out from now on. [Undo]"

Everything BLANC learns is visible and can be undone. That's what stops the brain from quietly drifting the wrong way.

## 4. Who does what (Yash's decisions)

| Job | Model | If it fails |
|---|---|---|
| Onboarding: site read, questions, follow-ups, brand kit | Claude | Scaleway |
| Chat, **small moments** | Scaleway | Claude |
| Chat, **big moments** | Claude | Scaleway |
| Suggested next replies | Scaleway | Show none |
| Learning from owner edits (after the free filter) | Claude | Save it and retry later. Never let Scaleway decide a lasting rule. |
| Understanding metrics (pulling numbers, small summaries) | Code, or Scaleway | Show the numbers alone |
| Monthly calendar plan | Claude | Scaleway |
| Writing posts (caption, headline, carousel text) | Claude | Scaleway |
| Picture concept, product choice, the pitch | Claude | Use the owner's real photo with existing layouts, or say it'll be ready shortly and retry. Never Scaleway. |
| Picture brief for GPT Image 2 | Claude | Same as above |
| Making the picture | GPT Image 2, with the real product photo as reference | The owner's real photo |
| Checking the picture (same product, nothing weird) | Claude, looking at the image | Don't show it, and use the real photo |
| Designing the finished post as code | Claude | Existing layouts |
| Checking the finished design | Claude, looking at the image | Existing layouts |
| Moments, monthly report, direction | Claude | Scaleway |
| Morning message, small scheduled updates | Scaleway | Claude |
| Pinterest search and fit check (Gemini's piece) | Apify, then Claude | Scaleway |
| Competitor search | Apify, no AI model | |

**Claude** means `claude-opus-5-5` through the existing setup. For the image checks and the design code, test whether `claude-sonnet-5-5` or `claude-haiku-5-5` does as well, and propose with numbers. Yash decides.

**Scaleway:**
- Use the model chain in `src/lib/zdr-provider.ts`.
- Today the `owner_edit` job runs on `gemma-4-26b-a4b-it`, a small model. That's fine for tagging, but not for judgement.
- The conductor's small moments need one of the large models (for example `qwen3.5-397b-a17b` or `deepseek-v4.1-flash-1017`). Measure speed and quality, and pick.

**Small moments vs big moments.** Start from these lists, refine them, and write the final lists in the technical plan.
- **Small:**
  - greetings and thanks
  - "what's going out this week?"
  - a simple text tweak to one post ("make it shorter", "remove the emoji")
  - moving a date
  - scheduling
  - connector help
  - questions about how BLANC works
  - confirmations
  - looking up a number
- **Big:**
  - any change of direction (new goal, new audience, a new product to push, pausing a theme, a rebrand)
  - any campaign, promotion or special offer (the sandwich special is a big moment)
  - anything that needs a picture concept
  - writing posts
  - strategy questions ("why aren't we getting customers?")
  - an unhappy or confused owner
  - anything involving money, prices or legal risk
  - anything the small model isn't sure about
- **How it decides:**
  - Known big jobs are always big.
  - Otherwise, the first look runs on Scaleway and labels the turn small or big, with a reason.
  - When unsure, it's big.
  - If a turn is big, Claude writes the reply.
- **Test it.** Build a set of 40 real-sounding owner messages, each labelled small or big, and route at least 38 correctly.

**Caps and costs, from Phase A:**
- one monthly cap per owner for Claude spend, and one for pictures
- when an owner hits a cap, BLANC says so plainly
- log the model and the cost of every turn and every job
- in the plan, estimate the cost per owner per month and the cost per finished post

## 5. Onboarding, the brand kit and the 20 pictures

**The conversation.**
- One question at a time, short and in plain words, like two people talking. No AI phrases, no hype, no emojis, no exclamation marks.
- Every question offers 2–4 suggested answers as chips, written for *this* business from what BLANC read.
- The owner can tap one, tap several, type, or talk using the existing mic input (`src/components/onboarding/Voice.tsx`).
- **Ask for stories and reactions, not definitions.** "Tell me about a customer who made your day" works. "Describe your target audience" doesn't. If a busy owner couldn't answer it in ten seconds, BLANC should work it out itself.
- **Confirm instead of asking** when the site already answers something: "From your site, most orders look like gifts. Right?"
- **Follow up once** when an answer is thin. For example, after "everyone": "Who bought from you last week?"
- **Voice: show, don't name.** Offer 3 sample lines about this business in different voices, and ask "Which of these sounds like you?". Never name another brand anywhere.
- **Product photos.** Ask the owner for photos of their key products, or confirm the ones found on their site. These are the references that keep every generated picture true to the real product.
- **Length and speed.**
  - 8–12 owner replies, about 3–5 minutes.
  - After the first 5 replies, offer "That's enough, show me my posts".
  - Each next message appears within about 3 seconds, with a typing indicator.
  - Answers save in the background; this is already built in `Read.tsx`, so keep it.
- **Resume.** A reload continues where the owner left off. Never pay for the site read twice.

**What BLANC finds out.** These are topics, not wording. BLANC picks the order and skips what the site already answered:
1. why now
2. who actually buys
3. why they buy, and what nearly stops them
4. who they're up against
5. what to push
6. proof
7. what's coming
8. what they can supply (photos, people on camera, time)
9. voice
10. the never list

Optional, only if it comes up naturally: what they posted before and what happened, and what would make this worth it in 90 days.

**The brand kit.** Onboarding produces it, it's shown as a card in the chat with "Edit" on each part, and it's stored on the brand. There's an existing `src/lib/brand-kit.ts`; extend it rather than making a second kit. It holds:
- **who it's for:** 1–3 kinds of customer
- **why people buy, and what nearly stops them**
- **what to push now**
- **3–4 post themes**, each with an example idea
- **proof bank:** real facts only, each with its source
- **voice:** the picked line, 3–5 plain rules, and 2 example lines
- **never list**
- **look:** the picked pictures and a one-line summary
- **product photos:** the reference photos for each key product
- **what they can supply**
- **coming up:** dates and launches

The calendar, the post writer and the picture flow must all read from the kit. Keep old brands working.

**The first three posts.**
- At the end of onboarding, BLANC pitches three concepts together in one card ("Here's what I'm thinking for your first three posts"), each a different theme and a different look.
- The owner approves them all, or changes some. Then they're made through the picture flow in section 7.
- No picture is made before the owner approves.

**The 20 pictures.** Gemini is building `src/components/onboarding/PicturePicker.tsx` on branch `v1/onboarding-pictures`, from `briefs/gemini-picture-picker-prompt.md`.
- It shows 20 Pinterest pictures that fit the business, and the owner taps the ones that feel like their brand.
- Mount it as one card in the onboarding chat, after the voice question.
- Put the picks into the kit's "Look". They're style references only and are never posted.
- Until Gemini's branch is merged, use a placeholder card.
- If Yash tells you Gemini can't do it, build it yourself from that brief.

**Where onboarding lives today:**
- `src/app/(dashboard)/onboarding/v2/page.tsx`
- `src/components/onboarding/Read.tsx`, `FirstPosts.tsx` and `owner.ts`
- `src/lib/plan/understand.server.ts`, the Claude site read
- `src/lib/plan/understanding.ts` and `src/lib/plan/questions.ts`
- `src/app/api/onboarding/understand/route.ts` and `src/app/api/onboarding/questions/route.ts`

## 6. Calendar and posts in the chat

**The calendar** (planned by Claude).
- Every planned post comes from a theme in the kit and serves a goal the owner gave. The card says both in plain words, for example "Behind the counter, for new customers".
- The mix follows the owner's answers: posts per week, platforms, and the static/carousel/reel split. Where they didn't answer, use sensible defaults for that kind of business.
- Launches and dates from "Coming up" land on the right days, with build-up posts before them.
- Every idea is specific to this business. No "Share a tip" filler.
- It only plans posts the owner can supply.
- **The month's picture concepts are pitched together inside the calendar card.** The owner approves all, or changes some. Pictures are made only for approved concepts.

**Posts** (written by Claude).
- Each post uses the kit's theme, voice rules and example lines, and real proof, and never anything from the never list.
- No invented facts. Every number, customer, award or feature comes from the proof bank, the site read or the owner.
- Posts read like the owner wrote them. Reuse `BANNED_WORDS` from `src/lib/ideas/voice` and extend it.

## 7. The picture flow

Every picture BLANC makes goes through these steps. That includes one-off chat requests, the first three posts and the monthly batch.

**Step 1: choose the source (Claude).**
- **The owner's real photo.** If there's a good one for this post (sent in chat, in the library, or a product photo from their site), it's the first choice. It still gets Claude's design in step 7.
- **A new picture.** Generate one when there's no suitable photo, or when the concept needs a scene.
- **Design only.** A typographic post, when the look calls for a flat graphic or the post is an announcement or a quote.

**Step 2: the concept (Claude).** Think like an art director for this business, and decide:
- **Which product, if any,** and why, in one line. Base it on the kit's "what to push", the post's theme and goal, what's coming, and the season.
- **Whether a person is in it,** and who.
  - People are generic and look like the brand's real customers from the kit.
  - Never make an identifiable real person (the owner, staff, a celebrity) unless the owner sent that person's photo and said it's OK to use.
  - No children unless the owner asks.
  - Prefer hands and partial views when that works.
- **The scene:** setting, light, angle, mood, and where the headline and price will sit (leave space for them).
- It must follow the kit's look (the picked pictures and style patterns) and the never list.

**Step 3: pitch it and get a yes (chat).**
- Show a concept card with:
  - the idea in one or two plain sentences
  - a thumbnail of the real product photo it will use
  - where the text will go
  - chips: "Make it", "Different idea", "Change something"
- The owner can also type changes.
- **Nothing is generated before a yes.** For the monthly batch, the concepts are approved together in the calendar card (section 6).

**Step 4: the brief (Claude).** Turn the approved concept into a precise brief for GPT Image 2:
- **The subject**, with an exact description of the product: shape, colours, packaging, label, garnish, cut.
- **Composition:** where the empty space for text is, plus camera, lens, light, background and mood.
- **The aspect ratio** for where it will be posted.
- **What to avoid:**
  - text inside the picture (our design adds all text)
  - other brands' logos
  - extra fingers, plastic-looking food
  - anything on the never list
- **Reference images attached:**
  - the real product photo, required whenever a product is in it
  - the picked look pictures, for style
  - the owner's photos of a place or person, if they supplied them

**Step 5: make it (GPT Image 2).**
- Use the image API with the reference images, so the product comes out looking the same. Find how GPT Image 2 is called today (`src/lib/fal-visual-router.ts`) and reuse it.
- Check the current API docs for reference-image support and its settings. Don't guess.
- Make one picture per approved concept. Make two only if the owner asks.

**Step 6: check it (Claude, looking at the picture next to the real product photo).**
- **Is it clearly the same product?** Same shape, colours, packaging and label, and nothing added or missing.
- **Does food look appetising and real?**
- **Any AI weirdness?** Hands, faces, garbled text, stray logos.
- If it fails, retry once with the fix written into the brief.
- If it fails again, don't show it. Use the owner's real photo in the design instead, and tell them plainly.

**Step 7: our magic (Claude designs the finished post as code).**
- Claude writes the post's design as HTML/CSS around the picture: crop and position, the headline, the price or offer, the logo, brand colours and fonts, and the call to action.
- Make it at every size the post needs: feed 4:5, square, story and WhatsApp status 9:16, and carousel slides.
- BLANC renders the code to PNG, reusing `src/lib/code-visual-engine.ts`, `src/lib/post-compositor.ts`, `src/lib/layout-director.ts` and `src/lib/post-layouts.ts`.
- **Then check the rendered PNG (Claude, looking at it):**
  - text readable, with enough contrast
  - nothing cut off
  - nothing covering the product's key part
  - logo placed
  - story safe zones respected
- If the check fails, fix and re-render once. If it fails again, use the existing layouts.

**Step 8: show it and learn.**
- The finished post card shows the picture, the caption, and where and when it goes out, with Approve and Change.
- **Changes only re-run the step they need:**
  - "move the price" → redo step 7 only
  - "lighter background" → redo steps 4–7
  - "different idea" → back to step 2

  Never pay for a new picture when a re-design will do.
- Every change goes through the learning steps in section 3. BLANC also learns which concepts this owner says yes and no to.
- **Save everything on the post,** so nothing is lost on a reload and nothing is made twice:
  - the concept
  - the brief
  - the references used
  - the picture
  - the final PNGs
  - the check results
  - the costs

## 8. Don't break what works

- **Chat mode is per brand.**
  - Brands created through the new chat onboarding use chat mode.
  - Yash's existing brands stay on the current screens until he switches them himself.
  - Store the flag on the brand, not in a Vercel env variable.
- **The live app runs from `main` on the same database.** Nothing you change may alter what existing tables mean, or what the live app reads.
- **Run `npm run test:v2` before you start, and after every phase.** Anything that passed before must still pass. Don't run `npm run test:db` without Yash's OK, because it touches the database.
- **Posts storage.**
  - `listBrandPosts` in `src/lib/posts/store.ts` ignores the old `brand_documents.data.calendar` once a brand has any `posts` row.
  - `migrateBrandPostsToTable` empties that old calendar, which the live app still reads.
  - It runs from `src/app/api/studio/posts/route.ts`, both on the 'migrate' action and on drop/replace for a brand that hasn't been migrated.
  - **Never trigger it for an existing brand.** Test with new test brands only.
- **Linting.** The repo has about 191 old lint errors. Only your changed files must pass.
- **Next.js 16 has breaking changes.** Read the relevant guide in `node_modules/next/dist/docs/` before writing Next code.

## 9. Bugs to fix along the way

1. **Voice options name other brands** ("Like Notion: calm and clear"), from the prompt in `src/lib/plan/understand.server.ts`. Section 5 replaces this.
2. **A Claude failure drops onboarding to the basic questions.** It should fall back to Scaleway, as in section 4.
3. **Competitor search always fails.** Apify refuses it with "Maximum cost per run is less than the allowed minimum of $0.50", because `src/lib/competitors/apify.ts` (~line 133) sends `maxTotalChargeUsd=0.1`.
   - Raise it to the actor's minimum.
   - Check the posts call (~line 87, `0.15`) against its actor's minimum too.
   - It's a cap, not a charge.
4. **A reload restarts onboarding and pays again.**
   - It re-runs the site read.
   - At the first-posts step, it calls `adapter.clear()` and makes 3 new samples with new pictures.
   - Onboarding the same website again creates a second brand.
   - Fix all three: resume where the owner was, reuse what was saved, and reuse the existing brand.
5. **The onboarding pictures are bad.**
   - Yash saw a car at a petrol pump for his software brand, then a picture that didn't load, and samples that all had the same background.
   - Never show a picture that doesn't fit the business, and never show a broken image.
   - Samples go through the picture flow in section 7.

## 10. How you work

**Step 1: set up.**
- Install the skills from section 0.
- Run `npm run test:v2` and record what passes.
- Read the code named in this plan and the playbook files from section 1.

**Step 2: UI options and the technical plan. Then stop for Yash.**

*UI options.* Make **3 clearly different design directions** for the whole chat-first BLANC. Each one shows the same 9 moments, using the same fake sandwich-shop data:
1. the onboarding chat, with chips and the picture card
2. the brand kit card
3. the calendar card, and the month opened up
4. a picture concept pitch, then the finished post
5. editing a post card, then "here's what I learned [Undo]"
6. a job-in-progress card
7. a suggested next reply in the text bar
8. connectors unlocking, with the new tab in the left bar
9. a scheduled agent's morning message

How to make and deliver them:
- Build them as real pages at `/lab/chat-options/a`, `/b` and `/c`, using fake data and no backend calls. They exist on your branch only.
- Save screenshots of each moment at desktop width and at 375px to `briefs/sol-ui-options/`.
- Write `briefs/sol-ui-options.md`: each direction's idea in two lines, what it's good and bad at, and which one you recommend and why.

Rules for the directions:
- **Original.** Not a copy of ChatGPT, Claude, WhatsApp or any other product.
- **Light, soft and rounded. No black UI.**
- **Use BLANC's brand kit** in `~/agentic/blanc-brand/kit`: logo, colours, type and `BRAND.md`.
- **Every word reads like a person talking.**
- **Thumb-friendly on a phone.** Most owners will use BLANC on their phone.

*Technical plan.* Write `briefs/sol-technical-plan.md` with:
- the new tables, and the migrations needed (additive only)
- the conductor's JSON shape
- the jobs list
- your choice for live updates
- the final small-moment and big-moment lists, and how routing decides
- the Scaleway models you picked, and why
- the picture flow's data shape
- where Sonnet or Haiku could replace Opus, with test numbers
- the cost per owner per month and the cost per finished post
- the skills you installed and where each came from
- anything in this plan that doesn't fit the code

Then **stop**. Yash picks a UI direction (or mixes them) and approves the plan and the migrations.

**Step 3: build all phases in order, after Yash's yes.**
- **Phase A:**
  - the chat itself and the thread
  - the conductor with model routing
  - caps and cost logging
  - chat mode per brand
  - onboarding as the first conversation
  - the brand kit, with product photos
  - the picture card slot
  - bugs 1–4
- **Phase B:**
  - the picture flow, steps 1–8
  - Claude's post design
  - post cards you can edit, including the first three posts
  - bug 5
- **Phase C:**
  - the calendar card, with monthly concepts
  - the learning loop
  - cards that update by themselves
- **Phase D:**
  - suggested next replies
  - the journey
  - the left bar growing
  - connectors in the chat
- **Phase E:**
  - scheduled agents posting into the chat
  - moments
  - the monthly report

After each phase:
- run `npm run test:v2`, the phase's tests, code review and ai-slop-detector
- commit
- send Yash a few plain lines on what works and what to look at

Then keep going.

**Stop only to ask Yash when:**
- spending would go over the caps
- you need a migration he hasn't approved
- you'd delete anything
- anything would go outside BLANC (posting, emails, payments)
- you want to change this plan in a big way

**If time runs short:** finish Phases A, B and C properly before starting D. A, B and C together are the product Yash tests on Sunday.

## 11. Rules

- **Branch.** Create `blanc-chat` from `v1/integration`, at commit `114211b` or later. Commit there in small, clear commits.
  - **Never push, never merge, never deploy.** Yash approves each of those himself.
  - Commit only your own files, never `git add -A`, and never commit anything in `briefs/` except your plans, the UI options and your reports.
  - End each commit message with a line saying which model wrote it.
- **Database.**
  - Migrations add new tables or columns only. Never alter or drop existing ones.
  - Apply a migration only after Yash approves it.
  - No other SQL writes and no deleting data.
  - Never open or change Yash's existing brands. Use new test brands.
- **Secrets.** Never print, log or commit secrets or `.env` values. Read keys only through the existing helpers.
- **Spending in testing.**
  - Use the fake/test paths while building.
  - Make at most 12 real pictures in total, for the picture-flow and design checks.
  - Keep real model calls to what you need.
  - Report the counts and the costs.
- **No publishing, no connecting real social accounts, no emails, no payments.**
- **Don't add features beyond this plan.** Put ideas in the report as suggestions.

## 12. Testing

- `npx tsc --noEmit` passes, and `npx eslint` passes on every file you changed.
- `npm run test:v2` passes everything that passed before.
- Run the app locally and go end to end with three test businesses:
  - a sandwich shop, using any real sandwich shop's public website, with one real product photo
  - a small Shopify store
  - `readthegist.app`, a Mac app that summarises your screen
- For each one, check that:
  - the questions fit that business
  - the chips are written for it
  - no brand names appear
  - each next message appears within about 3 seconds
  - the brand kit sounds like the business
  - the calendar and the posts come from the kit
- **The sandwich special:** run the request from section 2 end to end.
  - The concept is pitched before anything is made.
  - The picture shows the same sandwich as the real photo.
  - The finished design has the price readable, at WhatsApp status size.
- **Product check:** feed the picture check one picture of a different product. It must fail, retry once, then fall back to the real photo.
- **No picture before a yes:** confirm by checking the cost log.
- **Re-design only:** "move the price" must not make a new picture (check the cost log).
- **Routing:** run the 40-message set from section 4, and get at least 38 routed correctly.
- **Learning:** edit a post to remove a discount line. Check that:
  - the free filter lets it through
  - Claude asks or acts
  - BLANC learns it, and shows the change with Undo
  - the next posts follow it

  Then make a typo-only edit, and check that it doesn't call Claude on its own.
- **Fallbacks:**
  - Force a Claude failure locally (for example, a wrong model name, never a Vercel env change).
  - Onboarding and chat must answer through Scaleway in the same shape.
  - Picture concepts must fall back to the real photo, not to Scaleway.
  - Revert the forced failure.
- **Reload:** reload mid-chat and in the middle of making a picture. Nothing restarts, and nothing is made or paid for twice.
- **Old brands:** an existing-style test brand still opens the old screens, and works as before.
- **Screens:** check every screen at desktop width and at 375px, and run the accessibility-review skill on the main screens.

## 13. Report, checklist and done when

Write `briefs/sol-report.md` and add to it after each phase:
- what you built, in plain words
- files changed
- the skills used and what they changed
- the test results, with screenshots in `briefs/sol-shots/`
- model calls and costs
- what's unfinished
- what worries you

End the report with this checklist. Mark each item done, partly or not done, with the evidence (a test, a screenshot or a file):

- **C1** Skills installed and listed, with sources.
- **C2** Three UI directions delivered. Yash picked one before you built.
- **C3** Technical plan approved, including the migrations.
- **C4** The thread is saved and searchable. Every message and card tap is a row.
- **C5** Cards show real objects and update by themselves.
- **C6** The conductor returns the same JSON from Claude and Scaleway.
- **C7** Small-moment and big-moment routing works on the 40-message test.
- **C8** Onboarding chat:
  - topics, chips written for the business, stories not definitions
  - confirm instead of asking, one follow-up
  - voice as sample lines, no brand names
  - product photos
  - under 3 seconds per turn, resume, no paying twice
- **C9** The brand kit is complete, editable, and read by the calendar, posts and pictures.
- **C10** The picture picker card is mounted, or the placeholder is in place.
- **C11** The first three posts are pitched together and made only after a yes.
- **C12** The calendar is built from the kit, and the monthly concepts are approved together.
- **C13** Posts are written by Claude from the kit, with no invented facts.
- **C14** The picture flow, steps 1–8, including the product match, checks, fallbacks and re-running only the needed step.
- **C15** Claude designs finished posts as code, at every size, with the design check.
- **C16** The learning loop:
  - free filter, then Claude
  - visible, with Undo
  - a typo edit doesn't call Claude
- **C17** Suggested next replies appear in the text bar.
- **C18** The journey works and the left bar grows. Connectors work in the chat.
- **C19** Scheduled agents post into the chat, at most once a day unless urgent.
- **C20** Monthly plan, moments and monthly report run on Claude.
- **C21** Every fallback in section 4 works.
- **C22** Caps work and costs are logged.
- **C23** Bugs 1–5 are fixed.
- **C24** Chat mode is per brand. Old brands still work, and `test:v2` passes as before.
- **C25** No posts-storage migration ran on any existing brand.
- **C26** Every test in section 12 passes.
- **C27** Yash's Sunday test passes:
  - he onboards a real business in under 5 minutes, and the brand kit sounds like them
  - he asks for 3 real things, and would post at least 2 of the results without editing

**Done when:**
- Every checklist item is done, or honestly marked with what's missing.
- Everything is on `blanc-chat`, committed and not pushed.
- You've given Yash a short plain summary in chat.
