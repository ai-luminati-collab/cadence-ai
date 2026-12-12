import { kit as originalKit } from "../chat-v2/fixtures";

export const logo = "/brand/blanc-logo.svg";
export const avatar = "/brand/blanc-avatar.svg";
export const voice = "/lab/chat-v3/weekly-note.m4a";
export const designs = { thread: "Thread v3", workbench: "Workbench v3", "proof-map": "Proof Map", "voice-brief": "Voice Brief" } as const;
export const scenes = { start: "Onboarding", kit: "Brand kit", month: "Month session", learn: "Edit and learn", week: "Weekly note", results: "Connectors and results" } as const;
export type Scene = keyof typeof scenes;
export type View = "" | "detail" | "quiet";
export type PreviewProps = { initial: Scene; view: View; capture: boolean };

export const numbers = [
  { name: "Instagram followers", value: "284", source: "@littlestack.pune · sample public profile · 1 Dec" },
  { name: "Average likes", value: "11", source: "Last 8 Instagram posts · 1 Dec" },
  { name: "Average comments", value: "2", source: "Last 8 Instagram posts · 1 Dec" },
  { name: "Median Reel views", value: "510", source: "Last 4 Reels · median Reel vs 188 feed views · 1 Dec" },
  { name: "Average post views", value: "312", source: "Last 8 Instagram posts · 1 Dec" },
  { name: "Posting rhythm", value: "2/week", source: "8 Instagram posts over the last 4 weeks · 1 Dec" },
  { name: "Google rating", value: "4.4", source: "120 reviews · sample Google profile · 1 Dec" },
] as const;
export const reading = "Your Reels get a median of 510 views, against 188 on feed posts. I’d use Instagram to help people nearby find the counter, then use WhatsApp for pickup reminders.";
export const question = "Do you already have regulars who can see your WhatsApp Status?";
export const why = "That tells me whether to plan pickup reminders there or leave them out this month.";
export const answers = ["Yes, we use Status", "A few, but we rarely post", "No, leave it out"];
export const script = "This week you shared the press Reel and a pickup Status. The press Reel got six hundred and twenty views. The pickup Status got four replies. For Friday, I’d use the close-up from your counter photo. I’ll queue that cut on Thursday at six. The day and caption stay the same.";
export const weekLead = "The press Reel reached more people than last week’s clip. Four regulars also replied to the pickup Status.";
export const decision = "Use the closer cut for Friday’s Reel?";
export const defaultAction = "I’ll queue the closer cut Thursday at 6 pm, within your approved plan. The caption and Friday slot stay the same.";
export const quiet = ["You shared two approved posts. The Reel had 480 views and the Status had three replies.", "We’re keeping next week’s plan. There’s nothing you need to review this week."];
export const learnText = "I changed the caption on this post. I’ll ask in the weekly note if you want that wording to become a rule.";
export const submittedEdit = "Say they can reply before leaving the office. Take out the ten-minute promise.";
export const report = [
  { channel: "Instagram", previous: "480 Reel views", current: "620 Reel views", goal: "500 median Reel views", action: "Open Friday’s Reel with the cut face.", change: "+140 views", value: 620, baseline: 480, target: 500 },
  { channel: "WhatsApp", previous: "3 pickup replies", current: "4 pickup replies", goal: "4 replies/week", action: "Keep one clear pickup prompt in Status.", change: "+1 reply", value: 4, baseline: 3, target: 4 },
  { channel: "Google profile", previous: "1 reply posted", current: "2 new reviews · 0 replies posted", goal: "Reply to both new reviews", action: "Two replies are ready for the owner to post.", change: "2 replies to send", value: 0, baseline: 1, target: 2 },
] as const;
export const channels = [
  { label: "Website", status: "Read on 1 Dec", detail: "Reads the menu, prices and hours", need: "Website link", next: "Blanc refreshes it when the menu changes." },
  { label: "Instagram", status: "Ready to post", detail: "Prepares posts and reads connected numbers", need: "Meta verification for publishing", next: "Blanc checks publishing access." },
  { label: "Facebook", status: "Ready to post", detail: "Prepares posts for a Page", need: "Page connection and Meta verification", next: "You connect the Page. Blanc checks publishing access." },
  { label: "WhatsApp Status", status: "Ready to share", detail: "Prepares the file and caption for one-tap handoff", need: "The WhatsApp share flow", next: "You finish sharing in WhatsApp." },
  { label: "Google profile", status: "Ready to post", detail: "Reads public reviews and prepares updates", need: "Verified posting access", next: "You connect the location. Blanc verifies access." },
  { label: "Shopify", status: "Optional", detail: "Reads catalog changes from the existing webhook", need: "An active Shopify store", next: "You connect the store when it’s relevant." },
  { label: "Delivery apps", status: "Manual", detail: "Prepares offer copy for Swiggy or Zomato", need: "Access to your merchant listing", next: "You update the listing." },
] as const;
export const work = ["Analyst checked this week’s numbers", "Designer is preparing the closer crop", "Writer has two review replies ready"];
export const levels = ["I check the month and the finished posts", "I check the month; finished posts go out", "Full autopilot; weekly note only"];

export const posts = [
  { id: "press", date: "11 Dec", day: "Fri", name: "The first crunch", channel: "IG Reel", photo: "/lab/chat-v3/press.webp", alt: "Chilli cheese toastie on a worn press", concept: "Open on the cut face, then let the crunch carry the clip.", caption: "Both sides hit the hot press. Turn the sound up.", treatment: "Cut-face opening, then three fast cuts" },
  { id: "paneer", date: "04 Dec", day: "Fri", name: "Paneer, cut open", channel: "IG carousel", photo: "/lab/chat-v3/paneer.webp", alt: "Paneer tikka toastie on checked paper", concept: "Show the cross-section first, then name what’s inside.", caption: "Charred paneer, green chutney, pickled onion. That’s the paneer toastie.", treatment: "Photo edge-to-edge, ingredient strip below" },
  { id: "counter", date: "08 Dec", day: "Tue", name: "From the pickup window", channel: "Google photo", photo: "/lab/chat-v3/counter.webp", alt: "Hands place a takeaway bag on a blue pickup window", concept: "Show where to collect before shoppers make the trip.", caption: "Pickup is at the blue window. We’re here from 11.", treatment: "Full-bleed location photo, short footer strip" },
  { id: "half", date: "18 Dec", day: "Fri", name: "Swap halves", channel: "IG Reel", photo: "/lab/chat-v3/half.webp", alt: "Two kinds of toasties on separate enamel plates", concept: "A two-plate shot makes sharing obvious.", caption: "One paneer, one chilli cheese. Swap halves.", treatment: "Two plates across a wide frame, type in the margin" },
  { id: "boxes", date: "22 Dec", day: "Tue", name: "Boxes for the office", channel: "WhatsApp Status", photo: "/lab/chat-v3/boxes.webp", alt: "Kraft boxes on the counter with one box open", concept: "Show the real box and the order cutoff in one frame.", caption: "Lunch on the 24th? Reply with how many people by 4 pm tomorrow.", treatment: "Vertical stack with a separate date tab" },
  { id: "review", date: "26 Dec", day: "Sat", name: "What regulars come back for", channel: "IG Story", photo: "/lab/chat-v3/review.webp", alt: "Half a toastie beside a chai glass on a cream table", concept: "Pair a sourced review with a quiet photo from the counter.", caption: "“We split one after class.” From a 4 Dec Google review.", treatment: "Type-led quote over a low photo band" },
] as const;
export type Post = (typeof posts)[number];
export const monthPosts = [...posts].sort((first, second) => parseInt(first.date, 10) - parseInt(second.date, 10));
export type Captions = Partial<Record<Post["id"], string>>;

export const kit = originalKit.map((section) => {
  if (section.id === "facts") return {
    ...section,
    intro: "Use current menu facts and account evidence to decide what each channel is for.",
    items: section.items.map((item) => item.title.includes("Paneer tikka") ? { ...item, text: "Sourdough with charred paneer, green chutney and pickled onion. ₹199 on the menu.", evidence: { ...item.evidence, excerpt: "Paneer tikka ₹199, counter pickup." } } : item)
  };
  if (section.id === "position") return { ...section, items: section.items.map((item) => item.title === "Proof a writer can use" ? { ...item, text: "Google profile snapshot shows 4.4 from 120 reviews, with the counter listed since 2022. Recheck the rating and count before using them publicly.", evidence: { ...item.evidence, excerpt: "4.4 · 120 reviews · Opened September 2022", date: "1 Dec 2026" } } : item) };
  if (section.id === "cadence") return { ...section, intro: "Set a job for every channel and keep the ideas distinct.", items: section.items.map((item) => item.title === "Dates for December and January" ? { ...item, text: "22 Dec office box preview. 23 Dec preorder deadline at 4 pm. 24 Dec Christmas Eve pickups. 25 Dec closed. Ask about January’s local events before planning them.", evidence: { ...item.evidence, excerpt: "Close Christmas Day. Office box pickup is on the 24th." } } : item) };
  return section;
});

export const dayOne = "Sample account · Little Stack, Pune";
export const roles = { plan: "Strategist", copy: "Writer", art: "Designer", trend: "Trend scout", watch: "Competitor watch", stats: "Analyst" };

export const agents = [
  { role: "Strategist", job: "autonomous_plan", task: "Plans channel goals and the month.", when: "Month start and when asked", last: "Set December’s discovery and pickup goals." },
  { role: "Writer", job: "copy_narrative", task: "Writes captions and draft replies.", when: "When a draft needs words", last: "Prepared two Google review replies." },
  { role: "Designer", job: "art_director", task: "Creates picture briefs and layouts.", when: "When a concept needs artwork", last: "Prepared the two-plate crop for 18 Dec." },
  { role: "Trend scout", job: "moments", task: "Checks what’s relevant to this audience.", when: "Daily sweep", last: "Linked the office box plan to Christmas Eve pickup." },
  { role: "Competitor watch", job: "competitors", task: "Tracks nearby shops for material changes.", when: "Weekly check", last: "Saw no counter offer that needed a response." },
  { role: "Analyst", job: "refresh-metrics", task: "Refreshes numbers and checks channel goals.", when: "Daily refresh", last: "Compared 620 Reel views with 480 the prior week." },
] as const;
