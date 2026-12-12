"use client";

import Image from "next/image";
import Link from "next/link";
import {
  ArrowRight, ArrowUp, BookOpen, CalendarDays, Camera, Check, ChevronDown, ChevronLeft,
  ChevronRight, Clock3, Image as ImageIcon, Menu, MessageCircle, Mic,
  Paperclip, Pencil, Plug, Search, Sun, Undo2, X,
} from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import s from "./preview.module.css";

export const directions = { a: "The Counter", b: "The Worktable", c: "The Daybook" } as const;
export type Direction = keyof typeof directions;

const moments = {
  onboarding: { label: "Onboarding", icon: MessageCircle, date: "Fri, 11 Dec" },
  kit: { label: "Brand kit", icon: BookOpen, date: "Fri, 11 Dec" },
  calendar: { label: "Calendar", icon: CalendarDays, date: "Fri, 11 Dec" },
  picture: { label: "Picture pitch", icon: ImageIcon, date: "Sat, 12 Dec" },
  edit: { label: "Edit and learn", icon: Pencil, date: "Sat, 12 Dec" },
  job: { label: "Work in progress", icon: Clock3, date: "Sat, 12 Dec" },
  suggestion: { label: "Suggested reply", icon: MessageCircle, date: "Sat, 12 Dec" },
  connector: { label: "Connectors", icon: Plug, date: "Sat, 12 Dec" },
  morning: { label: "Morning note", icon: Sun, date: "Sat, 12 Dec" },
} as const;
type Moment = keyof typeof moments;
const momentKeys = Object.keys(moments) as Moment[];
const photo = "/lab/chat-options/paneer-tikka.webp";
const firstCaption = "Paneer tikka off the grill. ₹149 till 9 pm. Reply to save yours.";
const firstRule = "For this post, keep the time limit and leave the price out of the caption.";
const posts = [
  { day: 12, title: "Paneer tikka special", channel: "WhatsApp status", goal: "Today’s special · Bring people back" },
  { day: 15, title: "Why we toast both sides", channel: "Instagram reel", goal: "Behind the counter · Earn trust" },
  { day: 19, title: "A lunch you can pick up in ten", channel: "Instagram story", goal: "Lunch near work · Get discovered" },
];

function BlancMark({ className }: { className?: string }) {
  return <Image className={className} src="/brand/blanc-avatar.svg" width={32} height={32} alt="" unoptimized />;
}

function ProductPhoto({ className }: { className?: string }) {
  return <Image className={className} src={photo} alt="Two halves of a toasted paneer tikka sandwich" width={760} height={950} unoptimized />;
}

function Buttons({ children }: { children: ReactNode }) {
  return <div className={s.actions}>{children}</div>;
}

function Button({ children, onClick, primary = false }: { children: ReactNode; onClick: () => void; primary?: boolean }) {
  return <button type="button" className={primary ? s.primary : s.button} onClick={onClick}>{children}</button>;
}

function Assistant({ children, label = "Blanc" }: { children: ReactNode; label?: string }) {
  return <section className={s.assistant} aria-label={label}>
    <div className={s.byline}><BlancMark /> <span>{label}</span></div>
    <div className={s.assistantBody}>{children}</div>
  </section>;
}

function Card({ title, label, icon: Icon, children }: {
  title: string; label: string; icon: typeof ImageIcon; children: ReactNode;
}) {
  return <section className={s.card} aria-label={title}>
    <div className={s.cardHeading}>
      <span className={s.cardIcon}><Icon size={20} /></span>
      <div><p className={s.label}>{label}</p><h2>{title}</h2></div>
    </div>
    {children}
  </section>;
}

export function ChatPreview({ direction }: { direction: Direction }) {
  const [moment, setMoment] = useState<Moment>("onboarding");
  const [step, setStep] = useState("");
  const [navOpen, setNavOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState("");
  const [feedback, setFeedback] = useState("");
  const [caption, setCaption] = useState(firstCaption);
  const [editedCaption, setEditedCaption] = useState(firstCaption);
  const [previousCaption, setPreviousCaption] = useState(firstCaption);
  const [kitVoice, setKitVoice] = useState("Short, warm and straight from the counter.");
  const [pendingVoice, setPendingVoice] = useState(kitVoice);
  const [day, setDay] = useState(12);
  const [connectorOpened, setConnectorOpened] = useState(false);
  const [connected, setConnected] = useState(false);
  const [approved, setApproved] = useState(false);
  const [choice, setChoice] = useState<string[]>([]);
  const [picturePicked, setPicturePicked] = useState(false);
  const composer = useRef<HTMLInputElement>(null);
  const conversation = useRef<HTMLElement>(null);
  const index = momentKeys.indexOf(moment);

  function jump(next: Moment) {
    setMoment(next);
    if (next === "connector") setConnectorOpened(true);
    setStep("");
    setDraft("");
    setSent("");
    setFeedback("");
    setNavOpen(false);
    setSearchOpen(false);
    setQuery("");
    conversation.current?.scrollTo(0, 0);
  }

  function putInComposer(value: string) {
    setDraft(value);
    composer.current?.focus();
  }

  function saveCaption(value: string) {
    const trimmed = value.trim();
    if (!trimmed || trimmed === caption) {
      setFeedback("Change the caption first.");
      return;
    }
    setFeedback("");
    setPreviousCaption(caption);
    setCaption(trimmed);
    setEditedCaption(trimmed);
    setStep("changed");
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = draft.trim();
    if (!message) return;
    setDraft("");
    if (moment === "suggestion" && message === "Now make the pictures") {
      jump("picture");
      return;
    }
    if (moment === "onboarding") setStep("answered");
    if (moment === "picture") setStep("revised");
    if (moment === "edit") {
      saveCaption(message);
      return;
    }
    setSent(message);
    setFeedback(moment === "onboarding" || moment === "picture" ? "" : "Got it. I’ve added that to this conversation.");
  }

  const suggestion = moment === "suggestion" ? "Now make the pictures" : "";
  const connectionVisible = connectorOpened || moment === "connector" || moment === "morning";
  const answerOptions = ["More weekday lunches", "Build a dinner crowd", "Bring regulars back"];

  const screens: Record<Moment, { intro: ReactNode; card: ReactNode }> = {
    onboarding: {
      intro: <>
        <p>I read your menu. The paneer tikka and the chilli cheese both look like lunch-break orders.</p>
        {step === "answered"
          ? <><p><strong>Got it. Who came in for lunch yesterday?</strong></p>
            <Buttons>{["People from nearby offices", "College students", "Regulars from the neighbourhood"].map((answer) =>
              <Button key={answer} onClick={() => putInComposer(answer)}>{answer}</Button>)}</Buttons></>
          : <><p><strong>What would make this month a good one?</strong></p>
            <Buttons>{answerOptions.map((answer) => <button className={s.button} key={answer} type="button" aria-pressed={choice.includes(answer)}
              onClick={() => setChoice((selected) => selected.includes(answer) ? selected.filter((value) => value !== answer) : [...selected, answer])}>
              {choice.includes(answer) && <Check size={15} />}{answer}</button>)}
              {choice.length > 0 && <Button primary onClick={() => { setSent(choice.join(", ")); setStep("answered"); }}>Use answer <ArrowRight size={16} /></Button>}
            </Buttons></>}
      </>,
      card: <Card title="Paneer tikka" label="Photo from your menu" icon={ImageIcon}>
        <div className={s.photoRow}><ProductPhoto /><p>I can use this as the reference whenever we show your paneer tikka.</p></div>
        <Buttons><Button primary onClick={() => setPicturePicked(true)}>{picturePicked ? <><Check size={16} /> Photo saved</> : "Use this photo"}</Button>
          <Button onClick={() => { setFeedback("Add a new product photo using the attachment button."); composer.current?.focus(); }}>I have a better one</Button></Buttons>
      </Card>,
    },
    kit: {
      intro: <p>Here’s what I picked up about Little Stack. You can change anything before I plan the month.</p>,
      card: <Card title="Little Stack’s brand kit" label="Saved in this chat" icon={BookOpen}>
        <dl className={s.kit}>
          <div><dt>Who comes in</dt><dd>People working near the shop who have ten minutes for lunch.</dd></div>
          <div><dt>What to push</dt><dd>Paneer tikka, toasted to order.</dd></div>
          <div><dt>What we can show</dt><dd>The grill, daily prep and the paneer cut open.</dd></div>
          <div><dt>How we sound</dt><dd>{kitVoice}</dd></div>
          <div><dt>What we skip</dt><dd>Stock food photos and made-up customer quotes.</dd></div>
        </dl>
        {step === "kit-edit" ? <label className={s.field}>Voice rule<textarea value={pendingVoice} onChange={(event) => setPendingVoice(event.target.value)} /></label> : null}
        <Buttons>{step === "kit-edit"
          ? <Button primary onClick={() => { if (pendingVoice.trim()) setKitVoice(pendingVoice.trim()); setStep(""); }}>Save voice rule</Button>
          : <Button onClick={() => { setPendingVoice(kitVoice); setStep("kit-edit"); }}><Pencil size={15} /> Edit voice</Button>}</Buttons>
      </Card>,
    },
    calendar: {
      intro: <p>Three ideas for December. We’ll start with the paneer special, show how it’s made, then give nearby lunch regulars a reason to drop in.</p>,
      card: <Card title="December at Little Stack" label="Content calendar" icon={CalendarDays}>
        {step === "month" ? <>
          <div className={s.month} aria-label="December 2026">
            {["M", "T", "W", "T", "F", "S", "S"].map((letter, i) => <span key={i}>{letter}</span>)}
            <span />
            {Array.from({ length: 31 }, (_, i) => i + 1).map((date) => {
              const post = posts.find((item) => item.day === date);
              return post
                ? <button key={date} type="button" aria-label={`December ${date}, ${post.title}`} aria-pressed={day === date} onClick={() => setDay(date)}>{date}</button>
                : <span key={date}>{date}</span>;
            })}
          </div>
          <div className={s.rows}>{posts.filter((post) => post.day === day).map((post) => <div key={post.day}><strong>{post.title}</strong><span>{post.goal}</span></div>)}</div>
          <Buttons><Button onClick={() => setStep("")}><ChevronLeft size={16} /> Close month</Button></Buttons>
        </> : <>
          <div className={s.rows}>{posts.map((post) => <div key={post.day}><time dateTime={`2026-12-${post.day}`}>{post.day} Dec</time><div><strong>{post.title}</strong><span>{post.channel}</span></div></div>)}</div>
          <Buttons><Button primary onClick={() => setStep("month")}>Open December <ArrowRight size={16} /></Button></Buttons>
        </>}
      </Card>,
    },
    picture: {
      intro: <><p className={s.owner}>Paneer tikka special today. ₹149 instead of ₹199, till 9 pm. Can you make a WhatsApp status?</p>
        <p>{step === "finished" ? "Here’s your status. It’s ready to check." : "Here’s the idea I’d go with for tonight."}</p></>,
      card: step === "finished" ? <Card title="Paneer tikka special" label="WhatsApp status · 9:16" icon={Check}>
        <div className={s.finished}>
          <figure className={s.poster}><ProductPhoto /><figcaption><span>LITTLE STACK</span><strong>Paneer tikka</strong><b>₹149</b><span>Today till 9 pm</span></figcaption></figure>
          <div><p>{caption}</p><Buttons>
            <Button primary onClick={() => setApproved(true)}>{approved ? "Approved" : "Approve"}</Button>
            <Button onClick={() => jump("edit")}>Change</Button>
          </Buttons></div>
        </div>
      </Card> : <Card title="Hot off the grill" label="Picture idea · WhatsApp status" icon={ImageIcon}>
        <div className={s.photoRow}><ProductPhoto /><p>{step === "revised" ? "A tighter crop of your sandwich, cut side up with less of the counter in view." : "Your paneer tikka, cut open on pink deli paper in warm counter light."} I’ll put ₹149 and “till 9 pm” in the clear space above it.</p></div>
        <Buttons><Button primary onClick={() => setStep("finished")}>Make it <ArrowRight size={16} /></Button>
          <Button onClick={() => setStep(step === "revised" ? "" : "revised")}>Different idea</Button>
          <Button onClick={() => putInComposer("Move the price")}>Change something</Button></Buttons>
      </Card>,
    },
    edit: {
      intro: <p>{step === "changed" ? "I saved the new caption. The picture stayed the same." : "Let’s make the wording sound like you."}</p>,
      card: <Card title="Paneer tikka special" label="Caption · WhatsApp status" icon={Pencil}>
        {step === "changed" ? <><p className={s.caption}>{editedCaption}</p>
          <div className={s.learned}><strong>Here’s what I learned</strong><p>{previousCaption.includes("₹") && !caption.includes("₹") ? firstRule : "I’ll keep this wording for this post."}</p>
            <Button onClick={() => { setCaption(previousCaption); setEditedCaption(previousCaption); setStep("undone"); }}><Undo2 size={15} /> Undo</Button></div></>
          : <><label className={s.field}>Caption<textarea value={editedCaption} onChange={(event) => setEditedCaption(event.target.value)} /></label>
            {step === "undone" && <p role="status">Learning undone. The previous caption is back.</p>}
            <Buttons><Button onClick={() => setEditedCaption("Paneer tikka off the grill till 9 pm. Reply to save yours.")}>Try without the price</Button>
              <Button primary onClick={() => saveCaption(editedCaption)}>Save edit</Button></Buttons></>}
      </Card>,
    },
    job: {
      intro: <p>I’m making the three drafts now. Want to connect Instagram while they’re getting ready?</p>,
      card: <Card title={step === "done" ? "Three drafts are ready" : "Making your first three posts"} label={step === "done" ? "Drafts ready" : "In progress"} icon={Clock3}>
        <div className={s.rows}>
          <div><Check size={17} /><div><strong>Captions</strong><span>Ready</span></div></div>
          <div>{step === "done" ? <Check size={17} /> : <ImageIcon size={17} />}<div><strong>Pictures</strong><span>{step === "done" ? "Ready" : "Making the approved pictures"}</span></div></div>
        </div>
        <Buttons><Button primary onClick={() => jump("connector")}>Set up Instagram <Plug size={16} /></Button>
          <Button onClick={() => step === "done" ? jump("picture") : setStep("done")}>{step === "done" ? "View the draft" : "Check progress"}</Button></Buttons>
      </Card>,
    },
    suggestion: {
      intro: <p>The first three concepts are ready for a look. We can make the pictures once you say yes.</p>,
      card: <Card title="Your first three posts" label="Waiting for your say" icon={ImageIcon}>
        <div className={s.rows}>{posts.map((post) => <div key={post.day}><ImageIcon size={17} /><div><strong>{post.title}</strong><span>{post.channel}</span></div></div>)}</div>
        <Buttons><Button primary onClick={() => jump("picture")}>Review the first idea <ArrowRight size={16} /></Button></Buttons>
      </Card>,
    },
    connector: {
      intro: <p>You can start with Instagram. I’ve added Connectors to the menu so you can find it again.</p>,
      card: <Card title="Connect Instagram" label="Connectors" icon={Camera}>
        <p className={s.caption}>Use your shop’s Instagram account to put approved posts on the schedule.</p>
        <Buttons><Button primary onClick={() => setConnected((value) => !value)}>{connected ? <><Check size={16} /> Connected for this demo</> : <>Connect in demo <ArrowRight size={16} /></>}</Button></Buttons>
      </Card>,
    },
    morning: {
      intro: <p>Morning. The paneer status is ready to check, and there’s one thing I need for Tuesday.</p>,
      card: <Card title="At the counter today" label="Morning note · 8:30 am" icon={Sun}>
        <div className={s.rows}><div><Check size={17} /><div><strong>Paneer tikka status is ready</strong><span>Last call at 9 pm. Check the price before you send it.</span></div></div>
          <div><ImageIcon size={17} /><div><strong>One clip for Tuesday</strong><span>Ten seconds of the bread coming off the grill will do.</span></div></div></div>
        <Buttons><Button primary onClick={() => { jump("picture"); setStep("finished"); }}>Check the status <ArrowRight size={16} /></Button>
          <Button onClick={() => putInComposer("I can film the bread on Tuesday")}>Reply about Tuesday</Button></Buttons>
      </Card>,
    },
  };

  return <div className={`${s.shell} ${s[direction]}`} data-direction={direction}>
    <aside className={s.sidebar} data-open={navOpen} aria-label="Workspace navigation">
      <div className={s.brand}><Image src="/brand/blanc-logo.svg" width={118} height={34} alt="Blanc" unoptimized /></div>
      <div className={s.shop}><span className={s.shopMark} aria-hidden>LS</span><div><strong>Little Stack</strong><span>Pune, India</span></div></div>
      <nav className={s.workspaceNav} aria-label="Workspace">
        <button type="button" aria-current="page" onClick={() => jump("onboarding")}><MessageCircle size={18} /> Chat</button>
        <button type="button" onClick={() => setSearchOpen((value) => !value)}><Search size={18} /> Search</button>
        {moment !== "onboarding" && <button type="button" onClick={() => jump("kit")}><BookOpen size={18} /> Brand kit</button>}
        {connectionVisible && <button type="button" onClick={() => jump("connector")}><Plug size={18} /> Connectors</button>}
      </nav>
      {searchOpen && <div className={s.search}><label htmlFor="preview-search">Find in this chat</label>
        <input id="preview-search" value={query} onChange={(event) => setQuery(event.target.value)} />
        {momentKeys.filter((key) => moments[key].label.toLowerCase().includes(query.toLowerCase())).map((key) => <button key={key} type="button" onClick={() => jump(key)}>{moments[key].label}</button>)}
      </div>}
      <div className={s.railBottom}><BlancMark /><span>Little Stack’s social team</span></div>
    </aside>
    <div className={s.frame}>
      <header className={s.bar}>
        <div className={s.barTitle}>
          <button type="button" className={s.mobileMenu} aria-label={navOpen ? "Close workspace navigation" : "Open workspace navigation"} aria-expanded={navOpen} onClick={() => setNavOpen((value) => !value)}>{navOpen ? <X size={22} /> : <Menu size={22} />}</button>
          <div><strong>Little Stack</strong><span>Social team chat</span></div>
        </div>
        <div className={s.directions} aria-label="Preview direction">
          {(Object.keys(directions) as Direction[]).map((item) => <Link key={item} href={`/lab/chat-options/${item}`} title={directions[item]} aria-label={directions[item]} aria-current={item === direction ? "page" : undefined}>{item.toUpperCase()}</Link>)}
        </div>
      </header>
      <div className={s.demoBar}>
        <label><span>Preview moment</span><select aria-label="Preview moment" value={moment} onChange={(event) => jump(event.target.value as Moment)}>{momentKeys.map((key) => <option key={key} value={key}>{moments[key].label}</option>)}</select><ChevronDown size={15} /></label>
        <div><button type="button" aria-label="Previous moment" disabled={index === 0} onClick={() => jump(momentKeys[index - 1])}><ChevronLeft size={18} /></button><button type="button" aria-label="Next moment" disabled={index === momentKeys.length - 1} onClick={() => jump(momentKeys[index + 1])}><ChevronRight size={18} /></button></div>
      </div>
      <main className={s.conversation} ref={conversation} aria-label="Conversation with Blanc">
        <div className={s.content}>
          <div className={s.title}>
            <p><CalendarDays size={15} /> {moments[moment].date}</p>
            <h1>{moment === "onboarding" ? "Plan your first month" : moments[moment].label}</h1>
          </div>
          <div className={s.exchange}>
            <Assistant>{screens[moment].intro}</Assistant>
            <div className={s.attachment}>{screens[moment].card}</div>
          </div>
          {sent && <p className={s.owner} aria-label="Your message">{sent}</p>}
          {feedback && <p className={s.feedback} role="status">{feedback}</p>}
        </div>
      </main>
      <footer className={s.tray}>
        <form onSubmit={send} className={s.composer}>
          {suggestion && <button className={s.suggestion} type="button" onClick={() => putInComposer(suggestion)}><span>{suggestion}</span><kbd>Tab</kbd></button>}
          <div className={s.entry}>
            <label className={s.file} title="Attach a photo"><Paperclip size={19} /><input type="file" accept="image/*" aria-label="Attach a photo" onChange={(event) => { if (event.target.files?.[0]) setFeedback(`Photo selected: ${event.target.files[0].name}`); }} /></label>
            <input ref={composer} className={s.message} aria-label="Message Blanc" placeholder="Message Blanc" value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => { if (event.key === "Tab" && !event.shiftKey && suggestion && !draft) { event.preventDefault(); setDraft(suggestion); } }} />
            <button className={s.mic} type="button" aria-label="Voice input" onClick={() => setFeedback("Voice input will be available in the live chat.")}><Mic size={19} /></button>
            <button className={s.send} type="submit" aria-label="Send message"><ArrowUp size={20} /></button>
          </div>
        </form>
      </footer>
    </div>
  </div>;
}
