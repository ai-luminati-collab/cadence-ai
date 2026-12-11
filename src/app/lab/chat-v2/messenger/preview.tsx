"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, AudioLines, BookOpen, CalendarDays, Check, ChevronRight, CircleDot, Camera, Mic, Pause, Pin, Play, Send, UsersRound, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { answer, competitor, editPrompt, festival, feedbackSource, firstMessage, firstQuestion, jobSteps, kit, learning, logo, mark, menuFindings, moments, photos, posts, replies, running, teammates, type Moment, type Post } from "../fixtures";
import s from "./messenger.module.css";

function Bubble({ children, small = false }: { children: ReactNode; small?: boolean }) {
  return <div className={s.bubble} data-small={small}>{children}</div>;
}

function MediaPrint({ post, mini = false, format = "status" }: { post: Post; mini?: boolean; format?: "feed" | "status" }) {
  return <figure className={s.print} data-mini={mini} data-feed={format === "feed"}>
    <Image src={post.photo.src} alt={post.photo.alt} fill sizes={mini ? "144px" : "350px"} unoptimized />
    <figcaption>
      <span>Little Stack</span><strong>{post.line}</strong><small>{post.note}</small>
    </figcaption>
    {post.sticker && <b>{post.sticker}</b>}
  </figure>;
}

function WeekMessages({ onChoose }: { onChoose: (post: Post) => void }) {
  return <section className={s.week} aria-label="December posting plan"><div className={s.weekHead}><span><CalendarDays size={18} /> December plan</span><small>Strategist</small></div>
    {[{ label: "12–19 Dec", entries: posts.slice(0, 4) }, { label: "24–26 Dec", entries: posts.slice(4) }].map(({ label, entries }) => <div className={s.weekGroup} key={label}>
      <div className={s.weekLabel}>{label}</div>
      {entries.map((post) => <button key={post.id} data-act={post.id === "paneer" ? "open-post" : undefined} onClick={() => onChoose(post)}><time><b>{post.day}</b><span>{post.weekday}</span></time>
        <Image src={post.photo.src} alt="" width={64} height={52} unoptimized /><span><strong>{post.title}</strong><small>{post.platform} · {post.hour}</small></span><ChevronRight size={17} /></button>)}
    </div>)}
  </section>;
}

type KitNotes = Record<string, { note: string; why: string }>;
interface KitBookProps {
  learnedCaption?: string;
  undo: () => void;
  notes: KitNotes;
  setNotes: React.Dispatch<React.SetStateAction<KitNotes>>;
  confirmed: string[];
  setConfirmed: React.Dispatch<React.SetStateAction<string[]>>;
}
function KitBook({ learnedCaption, undo, notes, setNotes, confirmed, setConfirmed }: KitBookProps) {
  const [editing, setEditing] = useState("");
  return <div className={s.book} aria-label="Full Little Stack kit">
    <div className={s.bookCover}><span>Little<br />Stack</span><div><strong>Brand kit</strong><small>Strategist · 10 sections</small></div></div>
    <p>Open a section to see what Blanc uses and where it came from.</p>
    {kit.map((section, index) => <details key={section.id} className={s.chapter}>
      <summary><span>{String(index + 1).padStart(2, "0")}</span>{section.title}<small>{section.items.length ? `${section.items.length} entries` : "Day one"}</small><ChevronRight size={15} /></summary>
      <section><p>{section.intro}</p>
        {section.items.map((entry) => <div key={entry.title} className={s.source}><h3>{entry.title}</h3><p>{entry.text}</p>
          {entry.photo && <Image src={photos[entry.photo].src} alt={photos[entry.photo].alt} width={140} height={96} unoptimized />}
          <small>{entry.evidence.type} · {entry.evidence.date} · {entry.evidence.confidence} confidence · {entry.evidence.confirmed ? "Owner confirmed" : "Awaiting confirmation"}</small><blockquote>{entry.evidence.excerpt}</blockquote></div>)}
        {notes[section.id] && <p>Owner note: {notes[section.id].note}</p>}
        {section.question && !learnedCaption && Object.keys(notes).length === 0 && <p>{section.question}</p>}
        {section.id === "learned" && learnedCaption && <div className={s.source}><h3>Price on the picture</h3><p>Before: {posts[0].caption}</p><p>After: {learnedCaption}</p><p>{learning}</p><small>Owner edit · 12 Dec 2026 · High confidence · Owner confirmed</small><blockquote>{feedbackSource}</blockquote><button onClick={undo}>Undo</button></div>}
        {section.id === "learned" && Object.entries(notes).map(([id, edit]) => <div className={s.source} key={id}><h3>{kit.find((entry) => entry.id === id)?.title}</h3><p>Before: {kit.find((entry) => entry.id === id)?.intro}</p><p>After: {edit.note}</p><p>Reason: {edit.why}</p><p>Rule: Follow the owner’s words in this section.</p><small>Owner edit · 12 Dec 2026 · High confidence · Owner confirmed</small><button onClick={() => setNotes((all) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id)))}>Undo</button></div>)}
        {editing === section.id ? <form className={s.form} onSubmit={(event) => { event.preventDefault(); const fields = new FormData(event.currentTarget); const note = String(fields.get("note")).trim(); const why = String(fields.get("why")).trim(); if (note && why) setNotes({ ...notes, [section.id]: { note, why } }); setEditing(""); }}>
          <label>Owner note<textarea name="note" required defaultValue={notes[section.id]?.note} /></label><label>Reason<input name="why" required /></label><button className={s.primary}>Save note</button></form> :
          <div className={s.inline}><button onClick={() => setEditing(section.id)}>Edit section</button><button aria-pressed={confirmed.includes(section.id)} onClick={() => setConfirmed((all) => all.includes(section.id) ? all.filter((id) => id !== section.id) : [...all, section.id])}>{confirmed.includes(section.id) ? "Confirmed" : "Confirm section"}</button></div>}
      </section>
    </details>)}
  </div>;
}

type Overlay = "post" | "kit" | "agents" | "competitor" | "festival" | "edit" | null;
const overlayTitles = { post: "Post preview", kit: "Little Stack", agents: "Agents", competitor: "Competitor note", festival: "Christmas Eve plan", edit: "Edit caption" };

export default function Preview({ initialMoment, initialView, capture }: {
  initialMoment: Moment;
  initialView?: string;
  capture: boolean;
}) {
  const [moment, setMoment] = useState<Moment>(initialMoment);
  const [overlay, setOverlay] = useState<Overlay>(initialView === "agents" ? "agents" : initialView === "open" && initialMoment === "kit" ? "kit" : initialView === "open" && initialMoment === "month" ? "post" : initialView === "edit" ? "edit" : null);
  const [post, setPost] = useState<Post>(posts[0]);
  const [approved, setApproved] = useState(false);
  const [caption, setCaption] = useState<string>(initialView === "learned" ? posts[0].revised : posts[0].caption);
  const [draft, setDraft] = useState<string>(posts[0].revised);
  const [learned, setLearned] = useState(initialView === "learned");
  const [undone, setUndone] = useState(false);
  const [off, setOff] = useState<string[]>([]);
  const [typed, setTyped] = useState("");
  const [sent, setSent] = useState("");
  const [playing, setPlaying] = useState(false);
  const [kitNotes, setKitNotes] = useState<KitNotes>({});
  const [kitConfirmed, setKitConfirmed] = useState<string[]>([]);
  const [format, setFormat] = useState<"feed" | "status">(initialView === "open" && initialMoment === "month" ? "feed" : "status");
  const modal = useRef<HTMLDialogElement>(null);
  const audio = useRef<HTMLAudioElement>(null);
  const log = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const dialog = modal.current;
    if (overlay && !dialog?.open) dialog?.showModal();
    if (!overlay && dialog?.open) dialog.close();
  }, [overlay]);

  function reset(next: Moment) { setMoment(next); setOverlay(null); setSent(""); log.current?.scrollTo(0, 0); }
  function openPost(proof: Post) { setPost(proof); setFormat(proof.channel === "Feed" ? "feed" : "status"); setOverlay("post"); }
  function undo() { setCaption(posts[0].caption); setDraft(posts[0].revised); setLearned(false); setUndone(true); }
  function toggleAudio() {
    if (!audio.current) return;
    if (audio.current.paused) void audio.current.play().catch(() => setPlaying(false));
    else audio.current.pause();
  }

  return <main className={`blancLabV2 ${s.window}`} aria-label="Little Stack inbox">
    <div className={s.dev} data-dev-bar hidden={capture}><Link href="/lab/chat-v2/thread">Thread</Link><Link href="/lab/chat-v2/workbench">Workbench</Link><Link href="/lab/chat-v2/messenger">Messenger</Link><select data-demo aria-label="Preview moment" value={moment} onChange={(event) => reset(event.target.value as Moment)}>{Object.entries(moments).map(([key, name]) => <option key={key} value={key}>{name}</option>)}</select></div>
    <div className={s.frame}>
      <aside className={s.inbox} aria-label="Inbox"><Image src={logo} width={110} height={27} alt="Blanc" unoptimized /><h2>Inbox</h2>
        <button className={s.activeThread} onClick={() => setOverlay(null)}><Image src={mark} width={40} height={40} alt="" unoptimized /><span><b>Little Stack</b><small>{moment === "morning" ? "The paneer post is ready" : "Blanc, your marketing team"}</small></span>{moment === "morning" && <i aria-label="New message" />}</button>
        {moment !== "setup" && <div className={s.inboxTabs}><button onClick={() => setOverlay("kit")}><BookOpen size={18} /> Brand kit</button><button data-act="agents" onClick={() => setOverlay("agents")}><UsersRound size={18} /> Agents</button></div>}
      </aside>
      <section className={s.messageRoom} aria-label="Conversation with Blanc">
        <header className={s.roomHeader}><Image src={mark} width={40} height={40} alt="" unoptimized /><div><strong>Blanc</strong><span>Little Stack’s marketing team</span></div>
          {moment !== "setup" && <button className={s.teamButton} data-act="agents" aria-label="Agents" onClick={() => setOverlay("agents")}><UsersRound size={21} /><span>Agents</span></button>}
        </header>
        <button className={s.pin} onClick={() => reset("month")} data-act="open-month"><Pin size={17} /><span><strong>This week</strong><small>12–19 Dec · 4 planned posts</small></span><span className={s.pinImages}>{[posts[0], posts[1], posts[3]].map((entry) => <Image key={entry.id} src={entry.photo.src} alt="" width={37} height={31} unoptimized />)}</span><ChevronRight size={17} /></button>
        <div className={s.log} ref={log}>
          <div key={moment} className={s.messages}>
            <div className={s.date}>{moment === "morning" ? "Sat 12 Dec, 9:00 am" : moment === "review" ? "Sat 12 Dec, 9:18 am" : "Fri 11 Dec"}</div>
            {moment === "setup" && <>
              <Bubble><p>I read your menu. The paneer and chilli cheese look made for a short lunch break.</p><dl className={s.findings}>{menuFindings.map((row) => <div key={row.product}><dt>{row.product}</dt><dd>{row.detail}</dd></div>)}</dl><small>Menu website · Strategist</small></Bubble>
              <Bubble small><p><strong>{firstQuestion}</strong></p></Bubble>
              <div className={s.quick}>{replies.map((reply) => <button key={reply} onClick={() => setSent(reply)}>{reply}</button>)}</div>
              {sent && <Bubble small><p>{answer}</p></Bubble>}
            </>}
            {moment === "kit" && <><Bubble><p>I put the menu, voice and photo rules in your kit. Have a look before we use it on the month.</p></Bubble>
              <button className={s.attachment} data-act="open-kit" onClick={() => setOverlay("kit")}><BookOpen size={27} /><span><strong>Little Stack brand kit</strong><small>Strategist · 10 sections</small><span>Open full kit</span></span><ChevronRight size={20} /></button></>}
            {moment === "month" && <><Bubble><p>Six posts for December. I’ve left room for something fresh if the counter gets busy.</p></Bubble><WeekMessages onChoose={openPost} /></>}
            {moment === "review" && <>
              <div className={s.voiceNote}><button aria-label={playing ? "Pause owner voice note" : "Play owner voice note"} onClick={toggleAudio}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
                <AudioLines size={24} /><span>Owner voice note</span><time>0:04</time><audio ref={audio} src="/lab/chat-v2/little-stack-note.m4a" preload="none" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)} />
                <p>{editPrompt}</p></div>
              <Bubble small><p>{learned ? "Saved. The picture still has ₹149 on it." : undone ? "The original caption is back." : "Here’s the caption with the price out. You can change it before saving."}</p></Bubble>
              <button className={s.attachment} onClick={() => setOverlay("edit")} data-act="open-edit"><Camera size={23} /><span><strong>Edit caption</strong><small>Writer · Paneer off the grill</small></span><ChevronRight size={18} /></button>
              {learned && <div className={s.learned} role="status"><Check size={17} /><div><strong>Learned from your edit</strong><p>{learning}</p><button data-act="undo" onClick={undo}>Undo</button></div></div>}
              <div className={s.job}><strong>{running}</strong><ul>{jobSteps.map((step, index) => <li key={step}>{index === 2 ? <CircleDot size={13} /> : <Check size={13} />}{step}</li>)}</ul></div>
            </>}
            {moment === "morning" && <>
              <Bubble><p>{firstMessage}</p></Bubble>
              <section className={s.richMessage} aria-label="Today’s ready post">
                <button className={s.tapMedia} aria-label="Open today’s post" onClick={() => openPost(posts[0])}><MediaPrint post={posts[0]} mini format="feed" /></button>
                <div className={s.richText}><small>Writer · Designer</small><strong>Paneer off the grill</strong><span>Instagram feed · 11:30 am</span><button className={s.primary} data-act="approve" onClick={() => setApproved(true)} disabled={approved}>{approved ? "Approved" : "Approve post"}</button></div>
              </section>
              <button className={s.alert} onClick={() => setOverlay("competitor")}><span><small>Competitor watch</small><strong>{competitor.title}</strong><span>{competitor.detail}</span></span><ChevronRight size={18} /></button>
              <button className={s.alert} onClick={() => setOverlay("festival")}><span><small>Trend scout</small><strong>{festival.title}</strong><span>{festival.detail}</span></span><ChevronRight size={18} /></button>
            </>}
            {sent && <p className={s.outbound}>{sent}</p>}
          </div>
        </div>
        <form className={s.inputTray} onSubmit={(event) => { event.preventDefault(); if (typed.trim()) { setSent(typed.trim()); setTyped(""); } }}>
          <div><input aria-label="Message Blanc" value={typed} placeholder="Message Blanc" onChange={(event) => setTyped(event.target.value)} />
            {moment === "review" && <button type="button" aria-label={playing ? "Pause saved voice note" : "Play saved voice note"} onClick={toggleAudio}><Mic size={20} /></button>}</div>
          <button className={s.send} aria-label="Send message"><Send size={19} /></button>
        </form>
      </section>
    </div>

    <dialog ref={modal} className={s.overlay} aria-labelledby="messenger-overlay-title" onClose={() => setOverlay(null)} onCancel={() => setOverlay(null)}>
      {overlay && <><header className={s.overlayHead}><strong id="messenger-overlay-title">{overlayTitles[overlay]}</strong><button autoFocus aria-label="Close preview" onClick={() => setOverlay(null)}><X size={24} /></button></header>
        <div className={s.overlayScroll} key={overlay}>
          {overlay === "kit" && <KitBook learnedCaption={learned ? caption : undefined} undo={undo} notes={kitNotes} setNotes={setKitNotes} confirmed={kitConfirmed} setConfirmed={setKitConfirmed} />}
          {overlay === "post" && <div className={s.fullMedia}><div className={s.aspect}><button aria-pressed={format === "feed"} onClick={() => setFormat("feed")}>Feed</button><button aria-pressed={format === "status"} onClick={() => setFormat("status")}>Status</button></div>
            <MediaPrint post={post} format={format} /><div className={s.mediaNotes}><small>Designer · Writer</small><h2>{post.title}</h2><p>{post.id === "paneer" ? caption : post.caption}</p>
              {post.id === "paneer" && <button className={s.primary} data-act="approve" disabled={approved} onClick={() => setApproved(true)}>{approved ? "Approved" : "Approve post"}</button>}</div></div>}
          {overlay === "edit" && <form className={s.form} onSubmit={(event) => { event.preventDefault(); if (draft.trim()) { setCaption(draft.trim()); setLearned(true); setUndone(false); setOverlay(null); } }}>
            <div className={s.editPreview}><MediaPrint post={posts[0]} mini format="feed" /><div><small>Writer · Designer</small><strong>Paneer off the grill</strong><span>Instagram feed</span></div></div><label>Caption<textarea data-caption required value={draft} onChange={(event) => setDraft(event.target.value)} /></label><button className={s.primary} data-act="learn">Save caption</button></form>}
          {overlay === "agents" && <div className={s.agentRoster}>{teammates.map((agent) => <div key={agent.role}><div><h2>{agent.role}</h2><p>{agent.work}</p><small>{agent.when}</small><p>{agent.last}</p></div><button role="switch" aria-label={agent.role} aria-checked={!off.includes(agent.role)} onClick={() => setOff((all) => all.includes(agent.role) ? all.filter((role) => role !== agent.role) : [...all, agent.role])}>{off.includes(agent.role) ? "Off" : "On"}</button></div>)}</div>}
          {overlay === "competitor" && <article className={s.memo}><small>Competitor watch · Writer</small><h2>{competitor.title}</h2><p>{competitor.detail}</p><blockquote>{competitor.draft}</blockquote><small>{competitor.source}</small></article>}
          {overlay === "festival" && <article className={s.memo}><small>Trend scout</small><h2>{festival.title}</h2>{festival.plan.map((step) => <p key={step}><ArrowRight size={15} /> {step}</p>)}</article>}
        </div></>}
    </dialog>
  </main>;
}
