export const logo = "/brand/blanc-logo.svg";
export const mark = "/brand/blanc-avatar.svg";
export const photos = {
  paneer: { src: "/lab/chat-options/paneer-tikka.webp", alt: "Toasted sourdough cut open to show charred paneer tikka" },
  grill: { src: "/lab/chat-v2/grill.webp", alt: "Two toasties on Little Stack’s cast iron press" },
  box: { src: "/lab/chat-v2/takeaway.webp", alt: "Cut toasties in a kraft takeaway box on checked paper" },
};

export const moments = {
  setup: "Onboarding",
  kit: "Brand kit",
  month: "Month",
  review: "Review",
  morning: "9 a.m. message",
} as const;
export type Moment = keyof typeof moments;

export const menuFindings = [
  { product: "Paneer tikka toastie", detail: "₹199 • charred paneer, green chutney" },
  { product: "Chilli cheese toastie", detail: "₹169 • cheddar, green chilli" },
  { product: "Counter pickup", detail: "11 am to 8 pm • Deccan, Pune" },
];
export const firstQuestion = "Who should we get through the door first?";
export const replies = ["Office lunch breaks", "Students after class", "The usuals on Saturdays"];
export const answer = "I’ll put the first posts around their next visit. We can change that once we see what brings people in.";
export const firstMessage = "Morning. The paneer post is ready for lunch. I also spotted a new combo nearby and put together a plan for Christmas week.";
export const feedbackSource = "Keep the price on the picture and out of the caption.";
export const learning = "I’ll keep the price on the picture for Little Stack’s specials. The caption can tell people when to come in.";
export const editPrompt = "Can you take the price out of the caption? It’s already on the picture.";
export const jobSteps = ["Caption checked", "Feed proof ready", "Status proof being checked"];
export const running = "Designer is making the feed post and the status version.";

export const posts = [
  { id: "paneer", day: 12, weekday: "Sat", hour: "11:30 am", title: "Paneer off the grill", platform: "Instagram feed", channel: "Feed", format: "static", role: "Designer", photo: photos.paneer, line: "Paneer off the grill.", note: "Today, from 11:30", sticker: "₹149", caption: "Paneer tikka off the grill for ₹149 till 8 tonight. Reply and we’ll put one aside.", revised: "Paneer tikka off the grill till 8 tonight. Reply and we’ll put one aside." },
  { id: "grill", day: 15, weekday: "Tue", hour: "12:10 pm", title: "That first crunch", platform: "Instagram stories", channel: "Story", format: "static", role: "Designer", photo: photos.grill, line: "That first crunch.", note: "Straight off the press", sticker: "", caption: "Both sides hit the hot press. That’s where the crunch comes from." },
  { id: "lunch", day: 17, weekday: "Thu", hour: "11:45 am", title: "Ten minutes for lunch", platform: "WhatsApp status", channel: "Status", format: "static", role: "Designer", photo: photos.paneer, line: "Ten minutes for lunch?", note: "Reply before you walk over", sticker: "", caption: "On a short break? Reply with your order before you walk over." },
  { id: "box", day: 19, weekday: "Sat", hour: "11:30 am", title: "A box for two", platform: "Instagram feed", channel: "Feed", format: "carousel", role: "Designer", photo: photos.box, line: "A box for two.", note: "Pick two toasties", sticker: "", caption: "One paneer, one chilli cheese? We’ll cut both in half so you can swap." },
  { id: "christmas", day: 24, weekday: "Thu", hour: "12:00 pm", title: "Christmas Eve lunch", platform: "Instagram feed", channel: "Feed", format: "static", role: "Designer", photo: photos.box, line: "Christmas Eve lunch.", note: "Order by 4 pm on 23 Dec", sticker: "", caption: "Bringing lunch to the office on the 24th? Reply with how many people by 4 pm on the 23rd." },
  { id: "usuals", day: 26, weekday: "Sat", hour: "11:30 am", title: "Back at the press", platform: "Instagram stories", channel: "Story", format: "static", role: "Designer", photo: photos.grill, line: "Back at the press.", note: "From 11 am", sticker: "", caption: "Back at the press from 11. If you want your usual, tell us when you’re coming." },
] as const;
export type Post = (typeof posts)[number];

export const competitor = {
  title: "Bread Stop added a ₹199 lunch combo",
  detail: "It goes out at noon. We can reach the office crowd at 11:30 with pickup before they walk over.",
  draft: "Short lunch break? Reply with your paneer order before you leave the office. We’ll put one aside.",
  source: "Bread Stop’s 11 Dec menu post",
};
export const festival = {
  title: "Christmas Eve office lunch",
  detail: "Show the split toastie box on the 19th, take replies through the 23rd and hand over at the counter on the 24th.",
  plan: ["19 Dec · Show two toasties cut to share.", "23 Dec · Remind offices to reply by 4 pm.", "24 Dec · Post the pickup window with a packed box."],
};

export const teammates = [
  { role: "Strategist", job: "autonomous_plan", work: "Plans the month and chooses what each post should do.", when: "At the start of each month, and when you ask", last: "Planned six December posts." },
  { role: "Writer", job: "copy_narrative", work: "Writes captions, post headlines and reply drafts.", when: "When a post or reply needs words", last: "Wrote today’s paneer caption." },
  { role: "Designer", job: "art_director", work: "Plans the picture and lays out each format.", when: "When a draft needs artwork", last: "Made the paneer feed and status proofs." },
  { role: "Trend scout", job: "moments", work: "Checks what’s coming up and turns it into a plan.", when: "Checks daily", last: "Planned Christmas Eve office lunch." },
  { role: "Competitor watch", job: "competitors", work: "Checks nearby shops for moves worth answering.", when: "Checks weekly", last: "Found Bread Stop’s ₹199 lunch combo." },
  { role: "Analyst", job: "refresh-metrics", work: "Refreshes the numbers on published posts.", when: "Checks daily", last: "Updated saves on the 5 Dec toastie reel." },
] as const;

export type Evidence = {
  type: string;
  excerpt: string;
  date: string;
  confidence: "High" | "Medium";
  confirmed: boolean;
};
export type KitItem = { title: string; text: string; evidence: Evidence; photo?: keyof typeof photos };
export type KitSection = { id: string; title: string; intro: string; items: KitItem[]; question?: string };
const evidence = (type: string, excerpt: string, date = "11 Dec 2026", confirmed = true, confidence: Evidence["confidence"] = "High"): Evidence =>
  ({ type, excerpt, date, confirmed, confidence });
const owner = (excerpt: string) => evidence("Owner interview", excerpt);
const site = (excerpt: string) => evidence("Menu website", excerpt);
const review = (excerpt: string, date: string) => evidence("Google review", excerpt, date, false);
const instagram = (excerpt: string, date: string) => evidence("Instagram post and Insights", excerpt, date);
const item = (title: string, text: string, source: Evidence, photo?: KitItem["photo"]): KitItem => ({ title, text, evidence: source, ...(photo ? { photo } : {}) });

export const kit: KitSection[] = [
  {
    id: "facts", title: "Facts", intro: "Use the current menu and the day’s hours before writing an offer.",
    items: [
      item("Paneer tikka toastie · ₹199", "Sourdough with charred paneer, green chutney and pickled onion. The 12 Dec counter special is ₹149 through 8 pm, subject to stock.", site("Paneer tikka ₹199. Saturday 12 Dec, ₹149 at the counter till 8."), "paneer"),
      item("Chilli cheese toastie · ₹169", "Cheddar and chopped green chilli on sourdough, toasted to order. Tell customers it contains dairy if they ask.", site("Chilli cheese ₹169. Cheddar, green chilli, sourdough."), "grill"),
      item("Two-toastie box · ₹368", "One paneer tikka and one chilli cheese at their regular prices. Cut both in half. Charge only the menu total.", owner("Two sandwiches in one box costs the same as ordering them separately."), "box"),
      item("Counter, hours and ordering", "18 Kanchan Lane, Deccan, Pune. Tuesday through Sunday, 11 am–8 pm. Closed Monday. Reserve for pickup by replying on WhatsApp. Delivery through Swiggy is separate, with its own price.", evidence("Google profile", "Tue–Sun 11:00–20:00 · 18 Kanchan Lane, Deccan · Pickup and Swiggy.")),
      item("Claims we can make", "Say toasted to order and made on sourdough. Say a Saturday offer is counter pickup only. Avoid claiming the bread is baked in-house or promising a ten-minute pickup.", owner("The loaf comes from our baker. Ten minutes is what we aim for when the counter is quiet.")),
    ],
  },
  {
    id: "customers", title: "Customers", intro: "Write for the moment somebody decides where to eat.",
    items: [
      item("Between office meetings", "Nearby office staff arrive 11:45–1:30. Tell them they can reserve before leaving work. They ask how long there’s a queue and whether the toastie holds up on the walk back.", review("I messaged on the way down and it was waiting when I got there.", "28 Nov 2026")),
      item("After the last class", "Students share chilli cheese around 4. Put the menu price and portion in plain view. Spice level and price matter more than a long description.", review("We split the chilli cheese after class. Proper kick but manageable.", "4 Dec 2026")),
      item("Saturday regulars", "Regulars come for paneer from late morning. They want to know whether the special will last and what to order if it sells out.", review("I always get the paneer. Went late last week and missed it.", "5 Dec 2026")),
    ],
  },
  {
    id: "position", title: "Why us", intro: "Give somebody a reason to walk here on the day they see the post.",
    items: [
      item("The nearby choices", "Bread Stop sells a ₹199 lunch combo from noon. The college canteen is the quick sit-down option. Little Stack answers with a toastie held for pickup and a clear time.", evidence("Competitor menu post", "Bread Stop: Lunch combo ₹199, 12–3 pm.", "11 Dec 2026", false)),
      item("What makes a Little Stack toastie", "Both sides touch the press. Show the browned edge and cut face. Explain the kitchen detail in one sentence.", owner("We press both sides so it stays crisp on the walk back.")),
      item("Proof a writer can use", "Google profile snapshot shows 4.6 from 38 reviews, with the counter listed since 2022. Recheck rating and count before a post uses the numbers.", evidence("Google profile snapshot", "4.6 · 38 reviews · Opened September 2022", "10 Dec 2026", true)),
    ],
  },
  {
    id: "voice", title: "Voice", intro: "Short and matter-of-fact, like a note from the person at the press.",
    items: [
      item("Lead with the thing in the pan", "Do: “Paneer’s on the press from 11.” Don’t: “Get ready for an irresistible experience.” Lead with product, time or place. Ask for just one thing.", owner("Write the way I talk when someone asks what’s on today.")),
      item("Words, language and marks", "Use press, toastie, cut, counter, reply and regulars. Avoid gourmet, guilt-free, authentic, artisanal and must-try. English first. A line of natural Hinglish is fine if the owner uses it. Cap at one emoji and two useful tags on Instagram. Plain text on WhatsApp.", owner("Keep it simple. English first. No little string of fire emojis.")),
      item("Five lines that sound like us", "“Paneer’s on the press from 11.” / “Want it cut in two? Tell us when you reply.” / “Short break? Send the order before you walk over.” / “One paneer, one chilli cheese. Swap halves.” / “We’re back at the press Tuesday.”", owner("Those are the lines I’d say to someone at the counter.")),
      item("Five lines to leave out", "“Elevate your lunch.” / “A guilt-free indulgence.” / “Pune’s best sandwich.” / “Experience flavour like never before.” / “Hurry before this epic deal disappears.”", owner("No claims about being the best and no hurry-hurry copy.")),
    ],
  },
  {
    id: "look", title: "Look", intro: "A warm counter, a clear cut face, and enough room to read the price.",
    items: [
      item("Marks and type", "Use the Little Stack stacked wordmark or LS stamp. Funnel Display 700 for offer type. Funnel Sans 400 and 700 for time, pickup and captions. Keep the wordmark visible near the top.", evidence("Owner-approved look board", "Stacked words on two lines. Use the small LS mark when space is tight.")),
      item("Colours and what they do", "Counter cream #F4DCC7 for the paper. Toast #5E2D22 for offer type. Grill #312119 for body type. Blue #2A3BFF belongs to the Blanc interface.", evidence("Owner-approved look board", "Cream for the menu, toast-brown for the price. Keep enough contrast.")),
      item("Photo treatment and source images", "Use the approved paneer cut face, the grill and the takeaway box. Hard sunlight or a warm counter window works. Keep the bread’s actual shape and portion visible.", evidence("Uploaded reference photos", "Owner selects cut-face paneer, press and split box; label and package belong to Little Stack."), "paneer"),
      item("Pinterest picks and visual limits", "Owner picked close crops, wrinkled check paper, and warm window light. Avoid gloved lifestyle hands, plastic sheen, stock café tables and text across the food.", evidence("Owner Pinterest selections", "The three close crops on paper feel like our shop. Use the feel without copying the images.")),
    ],
  },
  {
    id: "examples", title: "Gold examples", intro: "Keep the writing and the evidence together so the next post can learn from both.",
    items: [
      item("5 Dec · Our first cut reel", "“Listen to that first cut. Paneer’s on from 11.” One six-second clip, audible crunch and a close cut face. The fixture Insights show 1,032 plays and 24 saves. Repeat the physical detail.", instagram("1,032 plays · 24 saves · Caption: Listen to that first cut. Paneer’s on from 11.", "5 Dec 2026")),
      item("29 Nov · Our counter pickup story", "“Have ten minutes? Send your order before you leave the office.” Story with one tap to reply. The fixture export shows nine pickup replies. Keep the same low-friction ask.", instagram("Nine pickup replies attributed to the story sticker.", "29 Nov 2026")),
      item("11 Dec · Bread Stop combo", "“Lunch combo ₹199. 12–3. Show this at the counter.” Price and hours fit on one tile. Four visible comments ask about pickup. The public counts tell us nothing about sales.", evidence("Competitor post and comments", "Four pickup questions beneath the ₹199 combo tile.", "11 Dec 2026", false, "Medium")),
    ],
  },
  {
    id: "archetypes", title: "Post archetypes", intro: "Pick the simplest format that does the job.",
    items: [
      item("Today’s special", "Feed or status: small mark at top, one product line, clear price, cut face, closing time. Caption: “Paneer tikka off the grill till 8 tonight. Reply and we’ll put one aside.”", owner("Use the real item. Keep the price and time readable from arm’s length.")),
      item("Behind the counter", "Reel: 1 second off the press, 3 seconds on the cut, 2 seconds on the crunch. No music over the sound. Example: “Both sides hit the hot press.”", instagram("5 Dec cut reel, 24 saves. The cut is the first visual.", "5 Dec 2026")),
      item("A regular’s order", "Carousel: first slide names the order, second shows both halves, third shows where to reply. Example: “One paneer, one chilli cheese. Swap halves.” Photograph food only until consent is saved.", owner("A lot of Saturdays are two people splitting two different toasties.")),
      item("Festival preorders", "Feed post with one box, date and order deadline, then WhatsApp remind-and-reply. Example: “Bringing lunch to the office on the 24th? Reply with how many people by four.”", owner("For Christmas Eve we use the existing boxes. Set the pre-order cutoff on the 23rd.")),
    ],
  },
  {
    id: "cadence", title: "Calendar", intro: "Give each week one reason to come in, one real kitchen moment and one reminder.",
    items: [
      item("Publishing rhythm", "Three placements a week when footage is ready. Plan two Instagram placements and one WhatsApp status. Aim for 60% static, 20% carousel and 20% reel over the month. Front-load 11:30 am for office lunches.", owner("Two on Instagram and one WhatsApp. One quick grill clip most weeks.")),
      item("Dates for December and January", "12 Dec paneer special. 19 Dec box preview. 23 Dec preorder deadline at 4 pm. 24 Dec Christmas Eve pickups. 25 Dec closed for Christmas. Ask the owner for January’s local event dates.", owner("Close Christmas Day. If an office orders, do their box on the 24th.")),
      item("Shop anniversary", "Set aside a September slot once the owner confirms which day to mark. Share an original counter photo if the owner has one.", evidence("Google profile snapshot", "Opened September 2022", "10 Dec 2026", false, "Medium")),
    ],
  },
  {
    id: "guardrails", title: "Guardrails", intro: "Check claims, people and discounts before every approval.",
    items: [
      item("Never say or imply", "No guilt-free, healthiest, best in Pune, guaranteed wait, organic or gluten-free. Give ingredient facts only from the menu and ask the counter about allergies. Use neither reviews nor ratings as claims without checking the source date.", owner("Sourdough has wheat. We don’t promise an allergy-free kitchen.")),
      item("Competitors and offers", "Use competitor research to choose timing. Leave names out of customer-facing copy. Publish offer terms, dates, place and supply rules as agreed.", owner("Talk about our counter. We don’t call out other places in the caption.")),
      item("People and permission", "Shoot products or consenting staff hands. Ask before using a guest’s face, name or private message. Keep a record with the photo.", owner("Ask me before any customer photo goes up.")),
    ],
  },
  { id: "learned", title: "Learned from your edits", intro: "Day one. Edits and declined drafts will appear here with the words before and after, the reason, and any rule you confirm.", items: [], question: "Did you change anything in the draft that you want us to remember next time?" },
];
