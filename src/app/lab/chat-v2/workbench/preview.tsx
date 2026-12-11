"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, BookOpen, CalendarDays, Check, ChevronLeft, ChevronRight, CircleDot, ClipboardList, Camera, MessageCircle, Send, Users, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { answer, competitor, editPrompt, festival, feedbackSource, firstMessage, firstQuestion, jobSteps, kit, learning, logo, mark, menuFindings, moments, photos, posts, replies, running, teammates, type Moment, type Post } from "../fixtures";
import s from "./workbench.module.css";

type Surface = "research" | "cover" | "kit" | "calendar" | "proof" | "agents" | "competitor" | "festival";
const firstSurface: Record<Moment, Surface> = { setup: "research", kit: "cover", month: "calendar", review: "proof", morning: "proof" };
const surfaces: Record<Surface, string> = { research: "Site notes", cover: "Brand kit cover", kit: "Brand kit", calendar: "Month", proof: "Post proof", agents: "Agents", competitor: "Competitor note", festival: "Christmas Eve plan" };

function Handle({ kind, title, credit, onClick, action }: { kind: Surface; title: string; credit: string; onClick: () => void; action?: string }) {
  const Icon = kind === "calendar" ? CalendarDays : kind === "kit" ? BookOpen : kind === "proof" ? Camera : ClipboardList;
  return <button className={s.handle} data-act={action} onClick={onClick}><Icon size={18} /><span><strong>{title}</strong><small>{credit}</small></span><ArrowUpRight size={16} /></button>;
}

function Proof({ post, statusMode, caption }: { post: Post; statusMode: boolean; caption: string }) {
  return <div className={s.phone} data-story={statusMode} aria-label={statusMode ? "WhatsApp status proof" : "Instagram feed proof"}>
    <div className={s.phoneTop}><span>{statusMode ? <MessageCircle size={16} /> : <Camera size={16} />} <strong>Little Stack</strong></span><span>{statusMode ? "Status" : "Feed"}</span></div>
    <figure className={s.artboard} data-story={statusMode}>
      <Image src={post.photo.src} alt={post.photo.alt} fill sizes="375px" unoptimized />
      <figcaption><span>Little<br />Stack</span><strong>{post.line}</strong><small>{post.note}</small></figcaption>
      {post.sticker && <b>{post.sticker}</b>}
    </figure>
    {!statusMode && <div className={s.phoneCaption}><b>littlestack.pune</b> {caption}</div>}
  </div>;
}

function GridMonth({ onPost }: { onPost: (post: Post) => void }) {
  return <div className={s.calendar} aria-label="December 2026 calendar">
    {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => <span className={s.weekday} key={day}>{day}</span>)}
    <span className={s.cell} />
    {Array.from({ length: 31 }, (_, index) => index + 1).map((date) => {
      const post = posts.find((entry) => entry.day === date);
      return post ? <button className={s.cell} key={date} data-act={date === 12 ? "open-post" : undefined}
        aria-label={`${date} December, ${post.title}`} onClick={() => onPost(post)}><b>{date}</b><Image src={post.photo.src} width={88} height={40} alt="" unoptimized /><strong>{post.title}</strong></button>
        : <span className={s.cell} key={date}>{date}</span>;
    })}
    {Array.from({ length: 3 }, (_, index) => <span className={s.cell} key={`empty-${index}`} />)}
  </div>;
}

type KitChanges = Record<string, { before: string; after: string; reason: string }>;
interface KitEditorProps {
  learned?: string;
  undoCaption: () => void;
  changes: KitChanges;
  setChanges: React.Dispatch<React.SetStateAction<KitChanges>>;
  confirmed: string[];
  setConfirmed: React.Dispatch<React.SetStateAction<string[]>>;
}
function KitEditor({ learned, undoCaption, changes, setChanges, confirmed, setConfirmed }: KitEditorProps) {
  const [selected, setSelected] = useState(kit[0].id);
  const [editing, setEditing] = useState(false);
  const section = kit.find((entry) => entry.id === selected) ?? kit[0];
  return <div className={s.kitEditor}>
    <label className={s.sectionSelect}>Kit section<select value={selected} onChange={(event) => { setSelected(event.target.value); setEditing(false); }}>{kit.map((entry, index) => <option key={entry.id} value={entry.id}>{index + 1} of 10 · {entry.title}</option>)}</select></label>
    <nav aria-label="Kit section list">{kit.map((entry, index) => <button key={entry.id} type="button" aria-current={selected === entry.id ? "true" : undefined} onClick={() => { setSelected(entry.id); setEditing(false); }}><small>{String(index + 1).padStart(2, "0")}</small>{entry.title}</button>)}</nav>
    <article className={s.page} aria-label="Full Little Stack kit">
      <header><small>Little Stack · Strategist</small><h1>{section.title}</h1><p>{changes[selected]?.after ?? section.intro}</p></header>
      {section.items.map((entry) => <section key={entry.title} className={s.entry}><h2>{entry.title}</h2><p>{entry.text}</p>
        {entry.photo && <Image src={photos[entry.photo].src} width={176} height={108} alt={photos[entry.photo].alt} unoptimized />}
        <details><summary>{entry.evidence.type} · {entry.evidence.date}</summary><blockquote>{entry.evidence.excerpt}</blockquote><small>{entry.evidence.confidence} confidence · {entry.evidence.confirmed ? "Owner confirmed" : "Awaiting confirmation"}</small></details></section>)}
      {section.question && !learned && Object.keys(changes).length === 0 && <p>{section.question}</p>}
      {selected === "learned" && learned && <section className={s.entry}><h2>Price on the picture</h2><p>Before: {posts[0].caption}</p><p>After: {learned}</p><p>{learning}</p><blockquote>{feedbackSource}</blockquote><small>Owner edit · 12 Dec 2026 · High confidence · Owner confirmed</small><button onClick={undoCaption}>Undo</button></section>}
      {selected === "learned" && Object.entries(changes).map(([id, change]) => <section key={id} className={s.entry}><h2>{kit.find((entry) => entry.id === id)?.title}</h2><p>Before: {change.before}</p><p>After: {change.after}</p><p>Reason: {change.reason}</p><p>Rule: Use the owner’s wording in this section.</p><small>Owner edit · 12 Dec 2026 · High confidence · Owner confirmed</small><button onClick={() => setChanges((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)))}>Undo</button></section>)}
      {editing ? <form className={s.editor} onSubmit={(event) => { event.preventDefault(); const fields = new FormData(event.currentTarget); const after = String(fields.get("note")).trim(); const reason = String(fields.get("reason")).trim(); if (after && reason) setChanges({ ...changes, [selected]: { before: section.intro, after, reason } }); setEditing(false); }}>
        <label>Section note<textarea name="note" required defaultValue={changes[selected]?.after ?? section.intro} /></label><label>Reason<input name="reason" required /></label><button className={s.primary}>Save section</button>
      </form> : <div className={s.kitActions}><button onClick={() => setEditing(true)}>Edit section</button><button aria-pressed={confirmed.includes(selected)} onClick={() => setConfirmed((all) => all.includes(selected) ? all.filter((id) => id !== selected) : [...all, selected])}>{confirmed.includes(selected) ? "Confirmed" : "Confirm section"}</button></div>}
    </article>
  </div>;
}

export default function Preview({ initialMoment, initialView, capture }: {
  initialMoment: Moment;
  initialView?: string;
  capture: boolean;
}) {
  const [moment, setMoment] = useState<Moment>(initialMoment);
  const [surface, setSurface] = useState<Surface>(initialView === "agents" ? "agents" : initialView === "open" && initialMoment === "kit" ? "kit" : initialView === "open" && initialMoment === "month" ? "proof" : firstSurface[initialMoment]);
  const [sheet, setSheet] = useState(initialView === "open" || initialView === "agents" || initialMoment === "month" || (initialMoment === "review" && initialView !== "learned"));
  const [narrow, setNarrow] = useState(false);
  const [selected, setSelected] = useState<Post>(posts[0]);
  const [mode, setMode] = useState<"feed" | "status">("feed");
  const [approved, setApproved] = useState(false);
  const [caption, setCaption] = useState<string>(initialView === "learned" ? posts[0].revised : posts[0].caption);
  const [captionDraft, setCaptionDraft] = useState<string>(posts[0].revised);
  const [learned, setLearned] = useState(initialView === "learned");
  const [off, setOff] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState("");
  const [kitChanges, setKitChanges] = useState<KitChanges>({});
  const [kitConfirmed, setKitConfirmed] = useState<string[]>([]);
  const stageTitle = useRef<HTMLHeadingElement>(null);
  const stageScroll = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    const apply = () => setNarrow(query.matches);
    apply(); query.addEventListener("change", apply);
    return () => query.removeEventListener("change", apply);
  }, []);

  function show(next: Surface, overlay = true) {
    if (!sheet) previousFocus.current = document.activeElement as HTMLElement;
    setSurface(next); setSheet(overlay);
    stageScroll.current?.scrollTo(0, 0);
    if (overlay) requestAnimationFrame(() => stageTitle.current?.focus());
  }

  function close() { setSheet(false); requestAnimationFrame(() => previousFocus.current?.focus()); }
  function see(next: Moment) { setMoment(next); setSelected(posts[0]); setMode("feed"); setSent(""); show(firstSurface[next], next === "review" || next === "month"); }
  function pick(post: Post) { setSelected(post); setMode(post.channel === "Status" ? "status" : "feed"); show("proof"); }
  function undo() { setLearned(false); setCaption(posts[0].caption); setCaptionDraft(posts[0].revised); }
  const mobileStage = narrow && sheet;
  const currentCaption = selected.id === "paneer" ? caption : selected.caption;

  return <div className={`blancLabV2 ${s.shell}`}>
    <div className={s.dev} data-dev-bar hidden={capture}><Link href="/lab/chat-v2/thread">Thread</Link><Link href="/lab/chat-v2/workbench">Workbench</Link><Link href="/lab/chat-v2/messenger">Messenger</Link><select data-demo aria-label="Preview moment" value={moment} onChange={(event) => see(event.target.value as Moment)}>{Object.entries(moments).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></div>
    <aside className={s.chat} aria-label="Conversation with Blanc" inert={mobileStage}>
      <header className={s.chatTop}><Image src={logo} alt="Blanc" width={102} height={25} unoptimized /><span>Little Stack</span>
        {moment !== "setup" && <button aria-label="Agents" className={s.mobileAgents} data-act="agents" onClick={() => show("agents")}><Users size={20} /></button>}
      </header>
      <div className={s.transcript} key={moment}>
        <time className={s.time}>{moment === "morning" ? "Sat 12 Dec, 9:00 am" : moment === "review" ? "Sat 12 Dec, 9:18 am" : "Fri 11 Dec"}</time>
        <div className={s.blanc}><Image src={mark} alt="" width={27} height={27} unoptimized /><b>Blanc</b></div>
        {moment === "setup" && <><p>I read your menu. The paneer and chilli cheese look made for a short lunch break.</p><p className={s.mobileFact}>Paneer ₹199, chilli cheese ₹169. Counter pickup from 11 am.</p><Handle kind="research" title="What I found on your site" credit="Strategist" onClick={() => show("research")} /><p><strong>{firstQuestion}</strong></p><div className={s.replies}>{replies.map((reply) => <button key={reply} onClick={() => setSent(reply)} aria-pressed={sent === reply}>{reply}</button>)}</div>{sent && <p role="status">{answer}</p>}</>}
        {moment === "kit" && <><p>I’ve written down the things someone needs to make a post that sounds like Little Stack.</p><Handle kind="kit" title="Open full kit" credit="Strategist · 10 sections" action="open-kit" onClick={() => show("kit")} /></>}
        {moment === "month" && <><p>I’ve planned six posts around the press, quick lunches and Christmas Eve pickups.</p><Handle kind="calendar" title="December calendar" credit="Strategist · 6 posts" action="open-month" onClick={() => show("calendar")} /><p>Start with the 12th. The paneer post is ready to check.</p></>}
        {moment === "review" && <><p className={s.owner}>{editPrompt}</p><p>{learned ? "I’ve saved the shorter caption." : "I’ve put the feed proof beside the caption so you can check both."}</p>
          <Handle kind="proof" title="Edit paneer caption" credit="Writer · Designer" onClick={() => pick(posts[0])} />
          {learned && <div className={s.learn} role="status"><Check size={18} /><div><strong>Learned from your edit</strong><p>{learning}</p><button data-act="undo" onClick={undo}>Undo</button></div></div>}
          <div className={s.steps}><strong>{running}</strong><ul>{jobSteps.map((step, index) => <li key={step}>{index === 2 ? <CircleDot size={14} /> : <Check size={14} />}{step}</li>)}</ul></div></>}
        {moment === "morning" && <><p className={s.morning}>{firstMessage}</p>
          <button className={s.today} aria-label="Open today’s paneer proof" onClick={() => pick(posts[0])}>
            <Image src={photos.paneer.src} alt="" width={72} height={64} unoptimized />
            <span><small>Writer · Designer</small><strong>Today’s paneer post</strong><small>Instagram feed · 11:30 am</small></span><ArrowUpRight size={16} />
          </button>
          <button className={s.primary} data-act="approve" disabled={approved} onClick={() => setApproved(true)}>{approved ? "Approved" : "Approve post"}</button>
          <div className={s.morningUpdate}><Handle kind="competitor" title={competitor.title} credit="Competitor watch" onClick={() => show("competitor")} /><p>Answer at 11:30 with a toastie held for pickup.</p></div>
          <div className={s.morningUpdate}><Handle kind="festival" title={festival.title} credit="Trend scout" onClick={() => show("festival")} /><p>Box preview on the 19th. Orders close on the 23rd.</p></div></>}
        {sent && <p className={s.owner}>{sent}</p>}
      </div>
      <form className={s.composer} onSubmit={(event) => { event.preventDefault(); if (message.trim()) { setSent(message.trim()); setMessage(""); } }}><input aria-label="Message Blanc" value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Message Blanc" /><button aria-label="Send message"><Send size={18} /></button></form>
    </aside>

    <section className={s.stage} data-open={sheet} aria-label="Review stage" aria-modal={mobileStage || undefined} role={mobileStage ? "dialog" : undefined} onKeyDown={(event) => { if (event.key === "Escape" && mobileStage) close(); }}>
      <header className={s.stageTop}>
        <button className={s.mobileBack} aria-label="Back to chat" data-act="close-stage" onClick={close}><ChevronLeft size={22} /></button>
        <h2 ref={stageTitle} tabIndex={-1}>{surfaces[surface]}</h2>
        {moment === "month" && surface === "proof" && <button className={s.stageCrumb} onClick={() => show("calendar")}><ChevronLeft size={16} /> December</button>}
        {surface === "proof" && <nav className={s.modes} aria-label="Post aspect"><button aria-pressed={mode === "feed"} onClick={() => setMode("feed")}>Feed</button><button aria-pressed={mode === "status"} onClick={() => setMode("status")}>Status</button></nav>}
        {moment !== "setup" && <nav className={s.tabs} aria-label="Workbench tabs"><button onClick={() => show("calendar")}>Month</button><button onClick={() => show("kit")}>Kit</button><button data-act="agents" aria-label="Agents" onClick={() => show("agents")}><Users size={16} /> Agents</button></nav>}
      </header>
      <div className={s.stageBody} ref={stageScroll} key={surface}>
        {surface === "research" && <div className={s.research}><Image src={photos.paneer.src} alt={photos.paneer.alt} width={420} height={500} unoptimized /><section><small>Menu website · Strategist</small><h1>What’s on the press</h1><dl>{menuFindings.map((row) => <div key={row.product}><dt>{row.product}</dt><dd>{row.detail}</dd></div>)}</dl></section></div>}
        {surface === "cover" && <section className={s.cover}><BookOpen size={32} /><h1>Little Stack</h1><p>Brand kit prepared by Strategist</p><button className={s.primary} data-act="open-kit" onClick={() => show("kit")}>Open full kit</button></section>}
        {surface === "kit" && <KitEditor learned={learned ? caption : undefined} undoCaption={undo} changes={kitChanges} setChanges={setKitChanges} confirmed={kitConfirmed} setConfirmed={setKitConfirmed} />}
        {surface === "calendar" && <><div className={s.monthHeader}><h1>December 2026</h1><span>Strategist · 6 planned posts</span></div><GridMonth onPost={pick} />
          <div className={s.dateIndex} aria-label="Planned posts">{posts.map((post) => <button key={post.id} onClick={() => pick(post)}><span>{post.day} Dec</span><strong>{post.title}</strong><ChevronRight size={16} /></button>)}</div></>}
        {surface === "proof" && <div className={s.proofLayout} data-review={moment === "review"}>
          <Proof post={selected} statusMode={mode === "status" || selected.channel === "Story"} caption={currentCaption} />
          <div className={s.inspector}><small>{selected.role} · Writer</small><h1>{selected.title}</h1><p>{selected.day} Dec at {selected.hour}</p>
            {moment === "review" && !learned ? <form className={s.editor} onSubmit={(event) => { event.preventDefault(); if (captionDraft.trim()) { setCaption(captionDraft.trim()); setLearned(true); if (narrow) close(); } }}>
              <label>Caption<textarea data-caption value={captionDraft} required onChange={(event) => setCaptionDraft(event.target.value)} /></label><button className={s.primary} data-act="learn">Save caption</button></form> : <p className={s.caption}>{currentCaption}</p>}
            {moment === "review" && !learned && <small className={s.proofStep}><Check size={14} /> Feed proof ready</small>}
            {moment === "morning" && mobileStage && <button className={s.primary} data-act="approve" onClick={() => setApproved(true)} disabled={approved}>{approved ? "Approved" : "Approve post"}</button>}
            {moment === "review" && learned && <button className={s.textButton} onClick={undo}>Undo caption edit</button>}
          </div>
        </div>}
        {surface === "agents" && <div className={s.agentList}>{teammates.map((agent) => <section key={agent.role}><div><h3>{agent.role}</h3><p>{agent.work}</p><small>{agent.when}</small><p>{agent.last}</p></div><button aria-label={agent.role} role="switch" aria-checked={!off.includes(agent.role)} onClick={() => setOff((all) => all.includes(agent.role) ? all.filter((role) => role !== agent.role) : [...all, agent.role])}>{off.includes(agent.role) ? "Off" : "On"}</button></section>)}</div>}
        {surface === "competitor" && <article className={s.memo}><small>Competitor watch · Writer</small><h1>{competitor.title}</h1><p>{competitor.detail}</p><blockquote>{competitor.draft}</blockquote><small>{competitor.source}</small></article>}
        {surface === "festival" && <article className={s.memo}><small>Trend scout</small><h1>{festival.title}</h1>{festival.plan.map((line) => <p key={line}><ChevronRight size={16} /> {line}</p>)}</article>}
      </div>
      {surface === "agents" && <button className={s.screenClose} aria-label="Close Agents" onClick={() => narrow ? close() : show(firstSurface[moment], false)}><X size={20} /></button>}
    </section>
  </div>;
}
