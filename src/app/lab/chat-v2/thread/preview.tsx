"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowUp, BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, CircleDot, MessageCircle, Paperclip, Users, X } from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { answer, competitor, editPrompt, festival, feedbackSource, firstMessage, firstQuestion, jobSteps, kit, learning, logo, mark, menuFindings, moments, photos, posts, replies, running, teammates, type KitSection, type Moment, type Post } from "../fixtures";
import s from "./thread.module.css";

function Signature({ children = "Blanc" }: { children?: ReactNode }) {
  return <div className={s.signature}><Image src={mark} alt="" width={28} height={28} unoptimized /><span>{children}</span></div>;
}

function Artwork({ post, status = false }: { post: Post; status?: boolean }) {
  return <figure className={s.art} data-status={status} aria-label={post.title}>
    <div className={s.artWords}>
      <span>Little<br />Stack</span>
      <strong>{post.line}</strong>
      <small>{post.note}</small>
    </div>
    <Image src={post.photo.src} alt={post.photo.alt} fill sizes="360px" unoptimized />
    {post.sticker && <b className={s.price}>{post.sticker}</b>}
  </figure>;
}

function MonthRibbon({ onPick }: { onPick: (post: Post) => void }) {
  const belt = useRef<HTMLDivElement>(null);
  function move(delta: number) { belt.current?.scrollBy({ left: delta * 184, behavior: "smooth" }); }
  return <section className={s.ribbon} aria-label="December calendar">
    <header><div><span>December 2026</span><small>Strategist · 6 posts</small></div><div className={s.beltNav}><button aria-label="Earlier in December" onClick={() => move(-1)}><ChevronLeft size={20} /></button><button aria-label="Later in December" onClick={() => move(1)}><ChevronRight size={20} /></button></div></header>
    <div className={s.days} ref={belt}>
      {posts.map((post) => <button key={post.id} data-act={post.id === "paneer" ? "open-post" : undefined} onClick={() => onPick(post)}>
        <div className={s.day}><span>{post.weekday}</span><b>{post.day}</b></div>
        <div className={s.dayArt}><Image src={post.photo.src} alt="" width={156} height={104} unoptimized /><span>{post.sticker || post.note}</span></div>
        <strong>{post.title}</strong><small>{post.channel}</small>
      </button>)}
    </div>
  </section>;
}

type KitEdits = Record<string, { before: string; after: string; reason: string }>;
interface KitDocumentProps {
  close: () => void;
  revised?: string;
  undoCaption: () => void;
  edits: KitEdits;
  setEdits: React.Dispatch<React.SetStateAction<KitEdits>>;
  confirmed: string[];
  setConfirmed: React.Dispatch<React.SetStateAction<string[]>>;
}
function KitDocument({ close, revised, undoCaption, edits, setEdits, confirmed, setConfirmed }: KitDocumentProps) {
  const [editing, setEditing] = useState("");
  const [draft, setDraft] = useState("");
  const [reason, setReason] = useState("");
  return <article className={s.document} aria-label="Full Little Stack kit">
    <header className={s.docHead}><div><small>Strategist · 10 sections</small><h1>Little Stack<br />brand kit</h1></div><button aria-label="Close full kit" data-act="close-kit" onClick={close}><X size={20} /></button></header>
    <p className={s.docMemo}>Working notes for the next person writing, shooting or planning for the counter.</p>
    <nav aria-label="Kit sections" className={s.index}>{kit.map((section, index) => <a key={section.id} href={`#thread-${section.id}`}><span>{String(index + 1).padStart(2, "0")}</span>{section.title}</a>)}</nav>
    {kit.map((section: KitSection) => <section className={s.kitPage} key={section.id} id={`thread-${section.id}`}>
      <h2>{section.title}</h2>
      <p>{section.intro}</p>
      {section.items.map((entry) => <div className={s.evidence} key={entry.title}><h3>{entry.title}</h3><p>{entry.text}</p>
        {entry.photo && <Image src={photos[entry.photo].src} alt={photos[entry.photo].alt} width={160} height={112} unoptimized />}
        <small>{entry.evidence.type} · {entry.evidence.date} · {entry.evidence.confidence} confidence · {entry.evidence.confirmed ? "Owner confirmed" : "Awaiting confirmation"}</small><blockquote>{entry.evidence.excerpt}</blockquote>
      </div>)}
      {section.question && !revised && !Object.keys(edits).length && <p>{section.question}</p>}
      {section.id === "learned" && revised && <div className={s.evidence}><h3>Price on the picture</h3><p>Before: {posts[0].caption}</p><p>After: {revised}</p><p>{learning}</p><small>Owner edit · 12 Dec 2026 · High confidence · Owner confirmed</small><blockquote>{feedbackSource}</blockquote><button onClick={undoCaption}>Undo</button></div>}
      {section.id === "learned" && Object.entries(edits).map(([id, edit]) => <div key={id} className={s.evidence}><h3>{kit.find((entry) => entry.id === id)?.title}</h3><p>Before: {edit.before}</p><p>After: {edit.after}</p><p>Reason: {edit.reason}</p><p>Rule: Use the owner’s wording for this section.</p><small>Owner edit · 12 Dec 2026 · High confidence · Owner confirmed</small><button onClick={() => setEdits((current) => Object.fromEntries(Object.entries(current).filter(([key]) => key !== id)))}>Undo</button></div>)}
      {edits[section.id] && <div className={s.evidence}><small>Owner note · 12 Dec 2026 · High confidence · Owner confirmed</small><p>{edits[section.id].after}</p></div>}
      {editing === section.id ? <form className={s.kitForm} onSubmit={(event) => {
        event.preventDefault();
        if (!draft.trim() || !reason.trim()) return;
        setEdits({ ...edits, [section.id]: { before: edits[section.id]?.after ?? section.intro, after: draft.trim(), reason: reason.trim() } });
        setEditing("");
      }}><label>Owner note<textarea required value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
        <label>Reason<input value={reason} required onChange={(event) => setReason(event.target.value)} /></label><button className={s.primary}>Save owner note</button></form>
        : <div className={s.docActions}><button onClick={() => { setEditing(section.id); setDraft(edits[section.id]?.after ?? ""); setReason(""); }}>Edit section</button><button aria-pressed={confirmed.includes(section.id)} onClick={() => setConfirmed((all) => all.includes(section.id) ? all.filter((id) => id !== section.id) : [...all, section.id])}>{confirmed.includes(section.id) ? "Section confirmed" : "Confirm section"}</button></div>}
    </section>)}
  </article>;
}

export default function Preview({ initialMoment, initialView, capture }: {
  initialMoment: Moment;
  initialView?: string;
  capture: boolean;
}) {
  const [moment, setMoment] = useState<Moment>(initialMoment);
  const [panel, setPanel] = useState<"kit" | "post" | "team" | "competitor" | "festival" | null>(initialView === "agents" ? "team" : initialView === "open" && initialMoment === "kit" ? "kit" : initialView === "open" && initialMoment === "month" ? "post" : null);
  const [selected, setSelected] = useState<Post>(posts[0]);
  const [picks, setPicks] = useState("");
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState("");
  const [phase, setPhase] = useState<"edit" | "learned" | "undo">(initialView === "learned" ? "learned" : "edit");
  const [caption, setCaption] = useState<string>(initialView === "learned" ? posts[0].revised : posts[0].caption);
  const [writing, setWriting] = useState<string>(posts[0].revised);
  const [approved, setApproved] = useState(false);
  const [off, setOff] = useState<string[]>([]);
  const [status, setStatus] = useState(false);
  const [kitEdits, setKitEdits] = useState<KitEdits>({});
  const [kitConfirmed, setKitConfirmed] = useState<string[]>([]);
  const scroll = useRef<HTMLDivElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const panelTitle = useRef<HTMLDivElement>(null);

  function open(value: typeof panel) {
    if (value && !panel) returnFocus.current = document.activeElement as HTMLElement;
    setPanel(value);
    scroll.current?.scrollTo(0, 0);
    requestAnimationFrame(() => value ? panelTitle.current?.focus() : returnFocus.current?.focus());
  }

  function see(next: Moment) {
    setMoment(next); setPanel(null); setSent(""); setPicks(""); setStatus(false);
    scroll.current?.scrollTo(0, 0);
  }

  function undoCaption() { setCaption(posts[0].caption); setPhase("undo"); }

  function pickPost(post: Post) { setSelected(post); setStatus(post.channel === "Status"); open("post"); }
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!message.trim()) return;
    setSent(message.trim());
    if (moment === "setup") setPicks(message.trim());
    setMessage("");
  }

  return <div className={`blancLabV2 ${s.shell}`}>
    <div data-dev-bar className={s.dev} hidden={capture}><Link href="/lab/chat-v2/thread">Thread</Link><Link href="/lab/chat-v2/workbench">Workbench</Link><Link href="/lab/chat-v2/messenger">Messenger</Link><select data-demo aria-label="Preview moment" value={moment} onChange={(event) => see(event.target.value as Moment)}>{Object.entries(moments).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></div>
    <header className={s.top}><span>Little Stack</span><Image src={logo} width={104} height={25} alt="Blanc" unoptimized /><span>Pune</span></header>
    {moment !== "setup" && <nav className={s.rail} aria-label="Blanc shortcuts">
      <button aria-label="Back to the conversation" onClick={() => open(null)}><MessageCircle size={21} /></button>
      <button aria-label="Open brand kit" onClick={() => open("kit")}><BookOpen size={21} /></button>
      <button aria-label="Open December calendar" onClick={() => see("month")}><CalendarDays size={21} /></button>
      <button title="Agents" aria-label="Agents" data-act="agents" onClick={() => open("team")}><Users size={21} /></button>
    </nav>}
    <div className={s.scroll} ref={scroll}>
      <main className={s.stream} aria-label="Conversation with Blanc">
        {panel ? <div ref={panelTitle} tabIndex={-1} className={s.panel} onKeyDown={(event) => { if (event.key === "Escape") open(null); }}>
          {panel === "kit" && <KitDocument close={() => open(null)} revised={phase === "learned" ? caption : undefined} undoCaption={undoCaption} edits={kitEdits} setEdits={setKitEdits} confirmed={kitConfirmed} setConfirmed={setKitConfirmed} />}
          {panel === "post" && <><button className={s.back} onClick={() => open(null)}>Back to conversation</button>
            <div className={s.postFocus}><Artwork post={selected} status={status} /><div className={s.postCopy}>
              <small>{status ? "WhatsApp status" : selected.platform} · {selected.day} Dec, {selected.hour}</small><h2>{selected.title}</h2><p>{selected.id === "paneer" ? caption : selected.caption}</p><small>Designer · Writer</small>
              <div className={s.actions}>{selected.id === "paneer" && <button className={s.primary} data-act="approve" onClick={() => setApproved(true)} disabled={approved}>{approved ? "Approved" : "Approve post"}</button>}
                <button className={s.link} onClick={() => setStatus(!status)}>{status ? "Show feed" : "Show status"}</button></div>
            </div></div></>}
          {panel === "team" && <section className={s.agents} aria-label="Agents"><button className={s.back} onClick={() => open(null)}>Back to conversation</button>
            <h1>Agents</h1><p>Blanc brings the work back to this conversation.</p>
            {teammates.map((agent) => <div className={s.agent} key={agent.role}><div><h2>{agent.role}</h2><p>{agent.work}</p><small>{agent.when}</small><p>{agent.last}</p></div>
              <button role="switch" aria-label={agent.role} aria-checked={!off.includes(agent.role)} onClick={() => setOff((items) => items.includes(agent.role) ? items.filter((role) => role !== agent.role) : [...items, agent.role])}>{off.includes(agent.role) ? "Off" : "On"}</button></div>)}
          </section>}
          {panel === "competitor" && <section className={s.detail}><button className={s.back} onClick={() => open(null)}>Back to conversation</button><small>Competitor watch · Writer</small><h2>{competitor.title}</h2><p>{competitor.detail}</p><blockquote>{competitor.draft}</blockquote><small>{competitor.source}</small></section>}
          {panel === "festival" && <section className={s.detail}><button className={s.back} onClick={() => open(null)}>Back to conversation</button><small>Trend scout</small><h2>{festival.title}</h2><ul>{festival.plan.map((line) => <li key={line}>{line}</li>)}</ul></section>}
        </div> : <div key={moment} className={s.turn} data-moment={moment}>
          <div className={s.timestamp}><span />{moment === "morning" ? "Sat 12 Dec · 9:00 am" : moment === "review" ? "Sat 12 Dec · 9:18 am" : "Fri 11 Dec"}<span /></div>
          <Signature />
          {moment === "setup" && <>
            <p className={s.lead}>I read your menu. The paneer and chilli cheese look made for a short lunch break.</p>
            <div className={s.readout}><Image src={photos.paneer.src} width={200} height={146} alt={photos.paneer.alt} unoptimized /><div><small>From your menu · Strategist</small>{menuFindings.map((line) => <p key={line.product}><b>{line.product}</b><span>{line.detail}</span></p>)}</div></div>
            <p className={s.question}>{firstQuestion}</p><div className={s.chips}>{replies.map((reply) => <button aria-pressed={picks === reply} key={reply} onClick={() => { setSent(reply); setPicks(reply); }}>{reply}</button>)}</div>
            {picks && <p className={s.response} role="status">{answer}</p>}
          </>}
          {moment === "kit" && <><p className={s.lead}>I’ve put what we know about Little Stack in one place. Check the menu facts and tell me if anything sounds off.</p>
            <button className={s.cover} data-act="open-kit" onClick={() => open("kit")}><span className={s.coverMark} aria-hidden>LS</span><span><small>Strategist · 10 sections</small><b>Little Stack brand kit</b><span>Open full kit</span></span><ArrowRight size={25} /></button></>}
          {moment === "month" && <><p className={s.lead}>December is ready to look through. We open with the paneer special, then show the press, then give offices a reason to order for the 24th.</p><MonthRibbon onPick={pickPost} /></>}
          {moment === "review" && <>
            <p className={s.owner}>{editPrompt}</p>
            <p className={s.lead}>{phase === "learned" ? "I’ve saved the caption. The artwork still carries the price." : phase === "undo" ? "The original caption is back. I’ve removed the rule." : "Here’s the draft. The ₹149 stays on the artwork."}</p>
            <div className={s.postFocus}><Artwork post={posts[0]} /><div className={s.postCopy}><small>Instagram feed · Designer</small>
              {phase === "edit" ? <form onSubmit={(event) => { event.preventDefault(); if (writing.trim()) { setCaption(writing.trim()); setPhase("learned"); } }}><label>Caption<textarea data-caption required value={writing} onChange={(event) => setWriting(event.target.value)} /></label><button className={s.primary} data-act="learn">Save caption</button></form> : <><p>{caption}</p><button className={s.link} onClick={() => setPhase("edit")}>Edit caption</button></>}
              {phase === "learned" && <div className={s.learn} role="status"><Check size={17} /><div><strong>Learned from your edit</strong><p>{learning}</p><button className={s.link} data-act="undo" onClick={undoCaption}>Undo</button></div></div>}
            </div></div>
            <div className={s.progress}><span>{running}</span><ol>{jobSteps.map((step, index) => <li key={step}>{index === 2 ? <CircleDot size={13} /> : <Check size={13} />}{step}</li>)}</ol></div>
          </>}
          {moment === "morning" && <>
            <p className={s.lead}>{firstMessage}</p>
            <section className={s.dispatch} aria-label="Today’s ready post">
              <button className={s.posterLink} onClick={() => pickPost(posts[0])} aria-label="Open today’s post"><Artwork post={posts[0]} /></button>
              <div><small>Writer · Designer</small><h2>Paneer off the grill</h2><p>Instagram feed at 11:30 am.</p><button className={s.primary} data-act="approve" disabled={approved} onClick={() => setApproved(true)}>{approved ? "Approved" : "Approve post"}</button></div>
            </section>
            <div className={s.signalList}>
              <button onClick={() => open("competitor")}><span><small>Competitor watch</small><strong>{competitor.title}</strong><span>{competitor.detail}</span></span><ChevronRight size={20} /></button>
              <button onClick={() => open("festival")}><span><small>Trend scout</small><strong>{festival.title}</strong><span>{festival.detail}</span></span><ChevronRight size={20} /></button>
            </div>
          </>}
          {sent && <p className={s.owner} aria-label="Your message">{sent}</p>}
        </div>}
      </main>
    </div>
    {!panel && <footer className={s.footer}><form onSubmit={send}><button type="button" aria-label="Attach a photo" onClick={() => document.getElementById("thread-upload")?.click()}><Paperclip size={19} /></button><input id="thread-upload" hidden type="file" accept="image/*" onChange={(event) => { if (event.target.files?.[0]) setMessage(event.target.files[0].name); }} /><input aria-label="Message Blanc" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Message Blanc" /><button className={s.send} aria-label="Send message"><ArrowUp size={20} /></button></form></footer>}
  </div>;
}
