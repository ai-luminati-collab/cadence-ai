"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Check, ChevronLeft, ChevronRight, ClipboardList, Link2, Send, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { agents, answers, avatar, channels, decision, defaultAction, designs, kit, learnText, levels, logo, monthPosts, numbers, posts, question, quiet, reading, report, scenes, submittedEdit, weekLead, why, work, type Captions, type Post, type PreviewProps, type Scene } from "../data";
import s from "./workbench.module.css";

function StudioKit() {
  const [active, setActive] = useState(0);
  const section = kit[active];
  return <div className={s.kitGrid} aria-label="Full Little Stack brand kit">
    <nav aria-label="Kit sections">{kit.map((item, index) => <button key={item.id} aria-current={active === index ? "true" : undefined} onClick={() => setActive(index)}><span>{index + 1}</span>{item.title}</button>)}</nav>
    <label className={s.kitSelect}>Kit section<select value={active} onChange={(event) => setActive(Number(event.target.value))}>{kit.map((item, index) => <option key={item.id} value={index}>{index + 1}. {item.title}</option>)}</select></label>
    <article><p className={s.meta}>Little Stack kit · Strategist</p><h2>{section.title}</h2><p>{section.intro}</p>
      {section.id === "facts" && <section className={s.standing}><h3>Where we stand</h3>{numbers.map((row) => <p key={row.name}><b>{row.value} {row.name.toLowerCase()}</b><small>{row.source}</small></p>)}</section>}
      {section.items.map((item) => <div className={s.evidence} key={item.title}><h3>{item.title}</h3><p>{item.text}</p><details><summary>{item.evidence.type} · {item.evidence.date}</summary><blockquote>{item.evidence.excerpt}</blockquote><small>{item.evidence.confidence} confidence · {item.evidence.confirmed ? "Owner confirmed" : "Awaiting confirmation"}</small></details></div>)}
      {section.question && <p>{section.question}</p>}
    </article>
  </div>;
}

export default function Preview({ initial, view, capture }: PreviewProps) {
  const [scene, setScene] = useState(initial);
  const [paused, setPaused] = useState<string[]>([]);
  const [narrow, setNarrow] = useState(false);
  const [open, setOpen] = useState(initial !== "start");
  const [detail, setDetail] = useState(view === "detail");
  const [quietWeek, setQuietWeek] = useState(view === "quiet");
  const [selected, setSelected] = useState<Post>(posts[0]);
  const [captions, setCaptions] = useState<Captions>({});
  const [approved, setApproved] = useState(false);
  const [level, setLevel] = useState("0");
  const [saved, setSaved] = useState(initial === "learn" && view === "detail");
  const [draft, setDraft] = useState("");
  const [answer, setAnswer] = useState("");
  const [note, setNote] = useState("");
  const [original, setOriginal] = useState(false);
  const [channel, setChannel] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  const before = useRef("");
  useEffect(() => {
    const rule = window.matchMedia("(max-width: 760px)");
    const update = () => setNarrow(rule.matches);
    update();
    rule.addEventListener("change", update);
    return () => rule.removeEventListener("change", update);
  }, []);
  const sheet = narrow && open;

  function go(next: Scene) {
    setScene(next); setOpen(next !== "start"); setDetail(false); setQuietWeek(false); setSaved(false); setNote(""); stage.current?.scrollTo(0, 0);
  }
  function show() { setOpen(true); stage.current?.scrollTo(0, 0); }
  function pick(item: Post) { setSelected(item); setDetail(true); setSaved(false); show(); }
  function record(text: string, post: Post) { before.current = captions[post.id] ?? post.caption; setCaptions((all) => ({ ...all, [post.id]: text })); setSaved(true); }
  function undo(post: Post) { setCaptions((all) => ({ ...all, [post.id]: before.current || undefined })); setSaved(false); }
  const proof = scene === "learn" ? posts[2] : selected;
  const proofCaption = captions[proof.id] ?? (saved && scene === "learn" ? "Reply before you leave the office and pick up at the blue window." : proof.caption);

  return <div className={`blancV3 ${s.shell}`}>
    <div className={s.dev} data-dev hidden={capture}>{Object.entries(designs).map(([slug, name]) => <Link key={slug} prefetch={false} href={`/lab/chat-v3/${slug}`}>{name}</Link>)}<select data-scene aria-label="Preview moment" value={scene} onChange={(event) => go(event.target.value as Scene)}>{Object.entries(scenes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div>
    <aside className={s.chat} aria-label="Conversation with Blanc" inert={sheet}><header><Image src={logo} alt="Blanc" width={100} height={24} unoptimized /><span>Little Stack</span><button aria-label="Connectors and results" onClick={() => go("results")}><Link2 size={18} /></button></header>
      <div className={s.messages} key={scene}><p className={s.meta}>Little Stack, Pune · Sample account</p><div className={s.sender}><Image src={avatar} width={28} height={28} alt="" unoptimized /><strong>Blanc</strong></div>
        {scene === "start" && <><p>{reading}</p><button className={s.handle} onClick={show}><ClipboardList size={18} /><span>What I read <small>Strategist · 1 Dec</small></span><ArrowUpRight size={16} /></button><p><b>{question}</b></p><p className={s.meta}>{why}</p><div className={s.responses}>{answers.map((value) => <button key={value} aria-pressed={answer === value} onClick={() => { setAnswer(value); setNote(value === answers[2] ? "I’ve left WhatsApp out of the plan." : "I’ll include a Status pickup reminder."); }}>{value}</button>)}</div></>}
        {scene === "kit" && <><p>The kit has your account numbers, menu and the way you talk at the counter.</p><button className={s.handle} data-action="open-kit" onClick={() => { setDetail(true); show(); }}><ClipboardList size={18} /><span>Open full kit <small>Strategist · 10 sections</small></span><ArrowUpRight size={16} /></button></>}
        {scene === "month" && <><p>Six December concepts. Instagram serves discovery. Direct channels help people make their pickup plans.</p><button className={s.handle} onClick={() => { setDetail(false); show(); }}><CalendarDays size={18} /><span>Review December <small>Strategist · Designer</small></span><ArrowUpRight size={16} /></button><p>You can name one post to change it, or approve the month in one go.</p></>}
        {scene === "learn" && <><p className={s.owner}>{submittedEdit}</p><p>{saved ? learnText : "I’ve put the draft next to the pickup photo."}</p><button className={s.handle} onClick={show}><ClipboardList size={18} /><span>Pickup caption <small>Writer</small></span><ArrowUpRight size={16} /></button>{saved && <button className={s.link} onClick={() => undo(posts[2])}>Undo edit</button>}</>}
        {scene === "week" && (quietWeek ? <><p>{quiet[0]}</p><p>{quiet[1]}</p></> : <><p>{weekLead}</p><button className={s.handle} onClick={show}><ClipboardList size={18} /><span>Weekly note <small>Analyst · 12 Dec</small></span><ArrowUpRight size={16} /></button><p>{defaultAction}</p></>)}
        {scene === "results" && <><p>The Reel is ahead of the discovery target. I’ll open Friday’s edit on the cut face again.</p><button className={s.handle} onClick={show}><Link2 size={18} /><span>Connections and results <small>Analyst · 12 Dec</small></span><ArrowUpRight size={16} /></button><p>Your Instagram posts are ready to post. Publishing still needs Meta verification.</p></>}
        {note && <p role="status" className={s.feedback}>{note}</p>}
      </div>
      <div className={s.chatStatus}><span /><p>{work[1]}</p></div>
      <form className={s.composer} onSubmit={(event) => {
        event.preventDefault(); const text = draft.trim(); if (!text) return;
        if (scene === "learn" || (scene === "month" && detail)) record(text, proof);
        else if (scene === "month") {
          const found = posts.find((item) => text.toLowerCase().includes(item.name.toLowerCase()));
          if (found) { pick(found); setNote("What should the caption say?"); }
          else setNote("Tell me the title of the post you’d change.");
        } else setNote("I’ve added that to your notes.");
        setDraft("");
      }}><input aria-label="Message Blanc" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Message Blanc" /><button aria-label="Send message"><Send size={18} /></button></form>
    </aside>
    <section className={s.stage} data-open={open} aria-label="Workbench proof stage" role={sheet ? "dialog" : undefined} aria-modal={sheet || undefined} onKeyDown={(event) => { if (event.key === "Escape" && sheet) setOpen(false); }}>
      <header className={s.stageBar}><button className={s.close} aria-label="Return to chat" onClick={() => setOpen(false)}><ChevronLeft size={21} /></button><strong>{scenes[scene]}</strong><div><button onClick={() => go("month")}><CalendarDays size={16} /> <span>Month</span></button><button onClick={() => go("results")}><Link2 size={16} /> <span>Connectors</span></button></div></header>
      <div className={s.stageBody} ref={stage} key={scene + String(detail)}>
        {scene === "start" && <div className={s.research}><Image src={posts[2].photo} alt={posts[2].alt} width={700} height={600} unoptimized /><div><p className={s.meta}>Strategist · 1 Dec</p><h2>Where we stand</h2><div className={s.numberGrid}>{numbers.map((row) => <p key={row.name}><b>{row.value}</b><span>{row.name}</span><small>{row.source}</small></p>)}</div></div></div>}
        {scene === "kit" && (detail ? <StudioKit /> : <button className={s.cover} data-action="open-kit" onClick={() => setDetail(true)}><Image src={posts[1].photo} width={720} height={580} alt={posts[1].alt} unoptimized /><div><p className={s.meta}>Strategist</p><h2>Little Stack<br />brand kit</h2><span>Open full kit <ArrowUpRight size={20} /></span></div></button>)}
        {scene === "month" && !detail && <>
          <div className={s.planHeader}><div><p className={s.meta}>Strategist · Designer</p><h2>December plan</h2></div><p>Instagram for discovery.<br />WhatsApp for pickup.</p></div>
          <div className={s.board} aria-label="Six December concepts">{monthPosts.map((item, index) => <button key={item.id} data-action={item.id === "press" ? "open-post" : undefined} data-color={index} onClick={() => pick(item)}>
            <div><span>{item.date}</span><span>{item.channel}</span></div><Image src={item.photo} alt={item.alt} width={500} height={350} unoptimized /><strong>{item.name}</strong><small>{item.concept}</small></button>)}</div>
          <div className={s.actions}><label>Autopilot<select value={level} onChange={(event) => setLevel(event.target.value)}>{levels.map((text, index) => <option key={text} value={index}>{text}</option>)}</select></label><button className={s.primary} data-action="approve" onClick={() => setApproved(!approved)}>{approved ? "Undo month approval" : "Approve all six concepts"}</button></div><p className={s.meta} role="status">{approved ? "December plan approved in this preview." : "Finished posts come back in one batch under the default review level."}</p>
        </>}
        {(scene === "learn" || (scene === "month" && detail)) && <>
          {scene === "month" && <button className={s.link} onClick={() => setDetail(false)}><ChevronLeft size={16} /> Back to December</button>}
          <div className={s.proofStage}><figure data-layout={proof.id}><Image src={proof.photo} width={700} height={620} alt={proof.alt} unoptimized /><figcaption>{proof.name}</figcaption></figure><div><p className={s.meta}>Writer · Designer · {proof.channel}</p><h2>{proof.name}</h2><p>{proof.treatment}</p><div className={s.caption}><b>Caption</b><p>{proofCaption}</p></div>
            <form className={s.edit} onSubmit={(event) => { event.preventDefault(); const text = new FormData(event.currentTarget).get("caption")?.toString().trim(); if (text) record(text, proof); }}><label>Change caption<textarea defaultValue={scene === "learn" ? "Reply before you leave the office and pick up at the blue window." : proofCaption} name="caption" required /></label><button className={s.primary} data-action="save-edit">Save caption</button></form>
            {saved && <div className={s.learn} role="status"><Check size={18} /><div><b>Caption updated</b><p>{learnText}</p><button className={s.link} data-action="undo" onClick={() => undo(proof)}><Undo2 size={16} /> Undo edit</button></div></div>}
          </div></div>
        </>}
        {scene === "week" && <>
          {quietWeek ? <div className={s.quiet}><p>{quiet[0]}</p><p>{quiet[1]}</p></div> : <><div className={s.weekHero}><Image src={posts[0].photo} width={720} height={490} alt={posts[0].alt} unoptimized /><div><p className={s.meta}>Week of 6 Dec · Analyst</p><h2>The first crunch travelled.</h2><span><b>620</b> views · 480 last week</span><p>You also shared the pickup Status. Four regulars replied, up from three.</p></div></div>
            <section className={s.weekDecision}><p className={s.meta}>Designer · Strategist</p><h3>{decision}</h3><p>{original ? "I’ll keep the original cut and Friday slot." : defaultAction}</p><button className={s.refLink} onClick={() => { go("month"); pick(posts[3]); }}>Open the 18 Dec Reel <ChevronRight size={15} /></button><button className={s.link} onClick={() => setOriginal(!original)}>{original ? "Undo, use closer cut" : "Keep the original cut"} <ChevronRight size={17} /></button></section></>}
          <button className={s.link} data-action="quiet" onClick={() => setQuietWeek(!quietWeek)}>{quietWeek ? "Back to this week" : "Open previous week"}</button>
        </>}
        {scene === "results" && <div className={s.resultStage}><section><p className={s.meta}>Analyst · 12 Dec</p><h2>Is this working?</h2>{report.map((item) => <div className={s.stat} key={item.channel}><b>{item.channel}</b><strong>{item.current}</strong><small>{item.previous} last week · Goal: {item.goal}</small><p>{item.action}</p></div>)}</section><section><h2>Connectors</h2>{channels.map((item) => <div className={s.connection} key={item.label}><button data-action={item.label === "Instagram" ? "open-connector" : undefined} aria-expanded={channel === item.label} onClick={() => setChannel(channel === item.label ? "" : item.label)}><span><b>{item.label}</b><small>{item.detail}</small></span><span>{item.status} <ChevronRight size={15} /></span></button>{channel === item.label && <p>Needed: {item.need}. {item.next}</p>}</div>)}</section></div>}
        {scene === "results" && <details className={s.agents} data-action="agents"><summary>Agents</summary>{agents.map((agent) => <div key={agent.job}><span><b>{agent.role}</b><p>{agent.task}</p><small>{agent.when} · {agent.last}</small></span><button role="switch" aria-label={agent.role} aria-checked={!paused.includes(agent.role)} onClick={() => setPaused((current) => current.includes(agent.role) ? current.filter((role) => role !== agent.role) : [...current, agent.role])}>{paused.includes(agent.role) ? "Off" : "On"}</button></div>)}</details>}
      </div>
    </section>
  </div>;
}
