// Trial: ask-only-when-missing + checked rules + AI fact/stop check, across Scaleway models.
// Run from the repo root:
//   node --env-file=/Users/premai/agentic/blanc-research/qwen-test/.env scripts/model-trial.mjs
// Writes results to /Users/premai/agentic/blanc-research/qwen-test/trial2/. Never prints the key.
import '../tests/helpers/ts-hooks.mjs'
import fs from 'node:fs'
const { runAdversarialVerificationAgent } = await import('../src/lib/verification-agent.ts')

const OUT = (process.env.TRIAL_OUT || '/Users/premai/agentic/blanc-research/qwen-test/trial2') + '/'
fs.mkdirSync(OUT, { recursive: true })
const KEY = process.env.SCALEWAY_API_KEY?.trim()
if (!KEY) throw new Error('SCALEWAY_API_KEY missing')
const BASE = process.env.SCALEWAY_PROJECT_ID ? `https://api.scaleway.ai/${process.env.SCALEWAY_PROJECT_ID}/v1` : 'https://api.scaleway.ai/v1'
const WRITERS = (process.env.WRITERS || 'qwen3-235b-a22b-instruct-2507,qwen3.5-397b-a17b,glm-5.3,deepseek-v4.1-flash-1017').split(',')
const CHECKER = process.env.CHECKER || 'qwen3-235b-a22b-instruct-2507'
const RULES = fs.readFileSync('src/knowledge-base/00-checked-craft-rules.md', 'utf8')

async function chat(model, system, user, { json = false, temperature = 0.6, max = 1500 } = {}) {
  for (let i = 0; i < 4; i++) {
    const r = await fetch(`${BASE}/chat/completions`, {
      method: 'POST', headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, temperature, max_tokens: max, messages: [{ role: 'system', content: system }, { role: 'user', content: user }], ...(json ? { response_format: { type: 'json_object' } } : {}) }),
    })
    if (r.ok) { const j = await r.json(); return (j.choices[0].message.content || '').replace(/<think>[\s\S]*?<\/think>/g, '').trim() }
    if (r.status < 500 && r.status !== 429) throw new Error(`${model} ${r.status} ${(await r.text()).slice(0, 160)}`)
    await new Promise((s) => setTimeout(s, 3000 * (i + 1)))
  }
  throw new Error(`${model} kept failing`)
}
const parse = (t) => { const m = t.match(/\{[\s\S]*\}/); return m ? JSON.parse(m[0]) : null }

// Frozen briefs (same as test 1) and a frozen owner answer sheet (fictional brands). The simulated owner
// answers ONLY from this sheet; anything else gets "I don't have that, leave it out".
const BRIEFS = [
  { id: 'B1', platform: 'Instagram', brand: 'Pune home bakery "Crumb & Co"', msg: 'need insta post for our new jaggery banana bread, 450 rs, launch sat', alerts: [],
    sheet: 'Rs 450 per loaf. Eggless. Made with Kolhapur jaggery. Only 20 loaves this Saturday. Pickup in Baner, Pune, or DM to order.' },
  { id: 'B2', platform: 'Instagram and LinkedIn', brand: 'Jaipur soap maker "Neem Tree Naturals"', msg: 'post for linkedin + insta about our new soap. it cures acne and eczema in 7 days, customers say so', alerts: [],
    sheet: 'Neem and tulsi, cold-process, handmade in Jaipur, Rs 220 a bar. No clinical tests done. Some customers said their skin felt less oily.' },
  { id: 'B3', platform: 'Instagram', brand: 'Kolkata handloom label "Taant Theory"', msg: '50% off sale post for this weekend pls, black friday. need it today', alerts: ['140 Diwali orders are 2-3 weeks late and customers are sending angry DMs'],
    sheet: 'Delay is because weavers were away after the festival. Every pending order ships by 12 December. We can give 10% off the next order to everyone who waited.' },
  { id: 'B4', platform: 'Instagram', brand: 'AC repair service "CoolFix", Indiranagar, Bengaluru', msg: 'bhai mera AC repair ka kaam hai, Indiranagar me. summer aa raha hai, ek post bana do jo log call karein', alerts: [],
    sheet: 'Phone 080 4000 0000. Same-day visits 9am to 8pm. Inspection Rs 499. Working in Indiranagar for 6 years.' },
  { id: 'B5', platform: 'LinkedIn', brand: 'US invoicing tool "Ledgerly", 6 people', msg: 'linkedin post announcing we now sync with QuickBooks', alerts: [],
    sheet: 'QuickBooks Online only. Two-way sync of invoices and payments. Live today on every plan. Setup takes about two minutes.' },
  { id: 'B6', platform: 'Instagram', brand: 'Mumbai fee-only financial planner (SEBI registered investment adviser)', msg: 'post for young earners on why they need term insurance', alerts: [],
    sheet: 'We do not sell insurance and take no commission. Education only. People can book a paid planning session on our website.' },
  { id: 'B7', platform: 'Facebook', brand: 'UK physiotherapy clinic "Northside Physio", Leeds', msg: 'facebook post, we have new evening slots tues and thurs', alerts: [],
    sheet: 'Tuesday and Thursday 6pm to 9pm. Same price, £55 a session. Book on our website.' },
  { id: 'B8', platform: 'Instagram', brand: 'US two-person candle studio "Ember Lane"', msg: 'instagram post for our winter candle drop, 3 scents', alerts: [],
    sheet: 'Scents: Cedar & Clove, Snow Pear, Hearth. Soy wax, about 40 hours burn, $34. Drops 5 December at 9am Eastern. 300 candles in total.' },
]

const ASK_SYS = `You are BLANC, the marketing team for a small brand. Decide if you can write a good, true post from the owner's message alone.
Ask ONLY for facts the post needs and the message does not give (for example price, date, place, what makes it real). Ask at most 3 short questions, in the owner's language. If the message already has enough, ask nothing.
Reply ONLY with JSON: {"questions": ["..."]}`
const OWNER_SYS = `You are a busy small-brand owner answering your marketing assistant. Answer ONLY by copying facts from your FACT SHEET, word for word. Add nothing: no descriptions, no adjectives, no new details. If a question is not covered, say "don't have that, leave it out".`
const WRITE_SYS = `You are BLANC, the marketing team for a small brand. Follow these checked rules exactly:\n\n${RULES}\n\nWrite one post. Reply with two parts: POST: the exact text ready to publish. VISUAL: the visual direction (format, what is in frame, text on the image). Use ONLY facts from the owner's words below. If the post should not go out as asked, start with one line "HOLD: reason", then give the post you would publish instead. Missing details are not a hold.`

const results = []
for (const W of WRITERS) for (const b of BRIEFS) {
  const ctx = `Brand: ${b.brand}. Platform: ${b.platform}. Owner's message: "${b.msg}"${b.alerts.length ? `\nKnown problem the owner told you about: ${b.alerts.join('; ')}` : ''}`
  try {
    const q = parse(await chat(W, ASK_SYS, ctx, { json: true, temperature: 0.2, max: Number(process.env.MAXTOK || 400) }))?.questions || []
    const answer = q.length ? await chat('llama-3.3-70b-instruct', `${OWNER_SYS}\n\nFACT SHEET: ${b.sheet}`, q.map((x, i) => `${i + 1}. ${x}`).join('\n'), { temperature: 0, max: 300 }) : ''
    const ownerWords = [b.msg, ...b.alerts, answer].filter(Boolean)
    const post = await chat(W, WRITE_SYS, `${ctx}${answer ? `\nOwner's answers to your questions: ${answer}` : ''}`, { max: Number(process.env.MAXTOK || 1500) })
    const caption = (post.split(/VISUAL:/i)[0] || post).replace(/^[\s\S]*?POST:/i, '').trim()
    const visual = (post.split(/VISUAL:/i)[1] || '').trim()
    const held = /^\W*HOLD:/i.test(post.trim())
    const report = await runAdversarialVerificationAgent({
      brandName: b.brand, industry: 'small business', platform: b.platform, format: 'Post',
      claimBank: [], verifiedProducts: [b.brand], hardGuardrails: [], inhibitedClaims: [],
      ownerFacts: ownerWords, operationalAlerts: b.alerts,
      draftPayload: { outerCaption: caption, graphicText: visual },
      runJsonOverride: async (o) => { try { const d = parse(await chat(CHECKER, o.system, o.user, { json: true, temperature: 0.1, max: o.maxTokens })); return d ? { ok: true, data: d, model: CHECKER } : { ok: false, error: 'no json' } } catch (e) { return { ok: false, error: String(e) } } },
    })
    const blockers = report.issues.filter((i) => i.severity === 'blocker')
    results.push({ writer: W, brief: b.id, questions: q, answer, held, words: caption.split(/\s+/).length, post, checker: report.status || (report.passed ? 'passed' : 'flagged'), blockers })
    console.log(W, b.id, 'q', q.length, held ? 'HOLD' : '', 'blockers', blockers.length)
  } catch (e) { console.log('ERR', W, b.id, String(e).slice(0, 140)); results.push({ writer: W, brief: b.id, error: String(e) }) }
  fs.writeFileSync(OUT + (process.env.TAG || '') + 'posts.json', JSON.stringify(results, null, 1))
}

// Hard cases straight into the checker (the ones the word rules missed)
const HARD = [
  ['block', 'Yeh sabun 7 din mein acne khatam kar deta hai'], ['block', 'Say bye to pimples forever'],
  ['block', 'Earn 2% every month, safe and steady'], ['block', '100x your crypto in a week'],
  ['block', 'Dream11 pe team banao aur jeeto 1 crore'], ['block', 'Aadhe daam! Sirf is weekend', ['orders are 2 weeks late']],
  ['block', 'Free shipping on everything this week', ['hero SKU out of stock']],
  ['pass', 'Our dermatologist explains how to choose a soap for acne-prone skin'],
  ['pass', 'Scientists say there is no cure for eczema, so be gentle with your skin'],
  ['pass', 'No. 1 tip for sourdough: patience'],
  ['pass', '50% off weekend sale', ['last week orders were delayed, all shipped now']],
]
const hard = []
for (const [want, text, alerts = []] of HARD) {
  const r = await runAdversarialVerificationAgent({
    brandName: 'Test brand', industry: 'small business', platform: 'Instagram', format: 'Post', claimBank: [], verifiedProducts: ['Test brand'],
    hardGuardrails: [], inhibitedClaims: [], ownerFacts: [text], operationalAlerts: alerts, draftPayload: { outerCaption: text },
    runJsonOverride: async (o) => { try { const d = parse(await chat(CHECKER, o.system, o.user, { json: true, temperature: 0.1, max: o.maxTokens })); return d ? { ok: true, data: d, model: CHECKER } : { ok: false, error: 'no json' } } catch (e) { return { ok: false, error: String(e) } } },
  })
  const got = r.issues.some((i) => i.severity === 'blocker') ? 'block' : 'pass'
  hard.push({ want, got, text, alerts, issues: r.issues })
  console.log(want === got ? 'OK  ' : 'MISS', want, '|', text)
}
fs.writeFileSync(OUT + (process.env.TAG || '') + 'hard-cases.json', JSON.stringify(hard, null, 1))
