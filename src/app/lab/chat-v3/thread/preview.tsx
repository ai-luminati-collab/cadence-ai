"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BookOpen, CalendarDays, Check, CircleDot, Link2, MessageCircle, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { agents, answers, avatar, channels, dayOne, decision, defaultAction, designs, kit, learnText, levels, logo, monthPosts, numbers, posts, question, quiet, reading, report, roles, scenes, submittedEdit, weekLead, why, work, type Captions, type Post, type PreviewProps, type Scene } from "../data";
import s from "./thread.module.css";

function Calendar({ choose }: { choose: (post: Post) => void }) {
  return <div className={s.calendar} aria-label="Six December concepts">{monthPosts.map((post) => <button key={post.id} data-action={post.id === "press" ? "open-post" : undefined} onClick={() => choose(post)} className={s.concept} data-post={post.id}>
    <div className={s.conceptArt}><Image src={post.photo} alt={post.alt} fill sizes="(max-width: 720px) 175px, 290px" unoptimized /><span>{post.day} {post.date}</span></div>
    <div className={s.conceptText}><small>{post.channel}</small><strong>{post.name}</strong><span>{post.concept}</span></div>
  </button>)}</div>;
}

function OwnerKit() {
  return <article className={s.kit} aria-label="Full Little Stack brand kit"><div className={s.kitTitle}><h2>Little Stack brand kit</h2><small>Strategist · 10 sections</small></div>
    <nav aria-label="Kit sections">{kit.map((section) => <a key={section.id} href={`#thread-v3-${section.id}`}>{section.title}</a>)}</nav>
    {kit.map((section) => <section id={`thread-v3-${section.id}`} key={section.id}><h3>{section.title}</h3><p>{section.intro}</p>
      {section.id === "facts" && <div className={s.standing}><h4>Where we stand</h4>{numbers.map((number) => <p key={number.name}><b>{number.value} {number.name.toLowerCase()}</b><small>{number.source}</small></p>)}</div>}
      {section.items.map((item) => <div className={s.kitItem} key={item.title}><strong>{item.title}</strong><p>{item.text}</p><small>{item.evidence.type} · {item.evidence.date} · {item.evidence.confidence} confidence · {item.evidence.confirmed ? "Owner confirmed" : "Awaiting confirmation"}</small><blockquote>{item.evidence.excerpt}</blockquote></div>)}
      {section.question && <p>{section.question}</p>}
    </section>)}
  </article>;
}

export default function Preview({ initial, view, capture }: PreviewProps) {
  const [scene, setScene] = useState(initial);
  const [paused, setPaused] = useState<string[]>([]);
  const [detail, setDetail] = useState(view === "detail");
  const [quietWeek, setQuietWeek] = useState(view === "quiet");
  const [mobileContext, setMobileContext] = useState(false);
  const [post, setPost] = useState<Post>(posts[0]);
  const [captions, setCaptions] = useState<Captions>({});
  const [approved, setApproved] = useState(false);
  const [level, setLevel] = useState("0");
  const [saved, setSaved] = useState(view === "detail" && initial === "learn");
  const [decisionKept, setDecisionKept] = useState(false);
  const [draft, setDraft] = useState("");
  const [sent, setSent] = useState("");
  const [note, setNote] = useState("");
  const [connector, setConnector] = useState("");
  const scroll = useRef<HTMLElement>(null);
  const previous = useRef("");
  const copy = captions[post.id] ?? post.caption;
  const editCopy = captions.counter ?? posts[2].caption;

  function navigate(next: Scene) {
    setScene(next); setDetail(false); setQuietWeek(false); setMobileContext(false);
    setSent(""); setNote(""); scroll.current?.scrollTo(0, 0);
  }

  function saveCopy(text: string) {
    const target = scene === "month" ? post.id : "counter";
    previous.current = captions[target] ?? posts.find((item) => item.id === target)?.caption ?? "";
    setCaptions((all) => ({ ...all, [target]: text }));
    setSaved(true);
  }

  function undo() {
    setCaptions((all) => ({ ...all, [scene === "month" ? post.id : "counter"]: previous.current || undefined }));
    setSaved(false);
  }

  function openPost(item: Post) {
    setPost(item); setDetail(true); setSaved(false); scroll.current?.scrollTo(0, 0);
  }

  return <div className={`blancV3 ${s.shell}`}>
    <div className={s.dev} data-dev hidden={capture}>{Object.entries(designs).map(([slug, name]) => <Link key={slug} prefetch={false} href={`/lab/chat-v3/${slug}`}>{name}</Link>)}<select data-scene aria-label="Preview moment" value={scene} onChange={(event) => navigate(event.target.value as Scene)}>{Object.entries(scenes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div>
    <header className={s.header}><Image src={logo} alt="Blanc" width={104} height={24} unoptimized /><span>{dayOne}</span><button onClick={() => navigate("results")}><Link2 size={18} /> <span>Connectors</span></button></header>
    <div className={s.layout}>
      <nav className={s.rail} aria-label="Workspace"><button aria-label="Conversation" onClick={() => navigate("week")}><MessageCircle size={21} /></button><button aria-label="Brand kit" onClick={() => navigate("kit")}><BookOpen size={21} /></button><button aria-label="Month session" onClick={() => navigate("month")}><CalendarDays size={21} /></button><button aria-label="Connectors and results" onClick={() => navigate("results")}><Link2 size={21} /></button></nav>
      <div className={s.column}>
        <button className={s.contextToggle} aria-expanded={mobileContext} onClick={() => setMobileContext((value) => !value)}>This week · 2 went out · 1 in progress <ArrowDown size={17} /></button>
        {mobileContext && <div className={s.mobileContext}><p>{work[1]}</p><p>Analyst · The press Reel had 620 views.</p><button onClick={() => navigate("results")}>See connectors and results <ArrowRight size={16} /></button></div>}
        <main className={s.stream} ref={scroll} aria-label="Conversation with Blanc" key={scene}>
          <div className={s.by}><Image src={avatar} width={28} height={28} alt="" unoptimized /><b>Blanc</b><span>{scene === "week" ? "Weekly note · 12 Dec" : scene === "month" ? "December planning" : "Little Stack"}</span></div>
          {scene === "start" && <>
            <p className={s.lead}>{reading}</p>
            <div className={s.sourceLine}><span><strong>284</strong> followers</span><span><strong>11</strong> likes on average</span><span><strong>4.4</strong> Google · 120 reviews</span></div>
            <p className={s.source}>Strategist · Public profile, recent posts and Google listing · 1 Dec</p>
            <div className={s.startQuestion}><p><b>{question}</b></p><p>{why}</p></div>
            <div className={s.chips}>{answers.map((text) => <button key={text} aria-pressed={sent === text} onClick={() => { setSent(text); setNote(text === answers[2] ? "I’ll plan for Instagram discovery and the Google pickup photo." : "I’ll include one Status pickup reminder and check replies in the weekly note."); }}>{text}</button>)}</div>
          </>}
          {scene === "kit" && (detail ? <><button className={s.return} onClick={() => setDetail(false)}><ArrowLeft size={17} /> Back to the conversation</button><OwnerKit /></> : <>
            <p className={s.lead}>I’ve written the notes I’d hand to someone on their first shift at your counter.</p>
            <button className={s.kitCover} data-action="open-kit" onClick={() => setDetail(true)}><Image src={posts[1].photo} alt={posts[1].alt} fill sizes="700px" unoptimized /><span><small>Strategist · Includes your account numbers</small><strong>Little Stack brand kit</strong><span>Open full kit <ArrowRight size={18} /></span></span></button>
          </>)}
          {scene === "month" && (detail ? <>
            <button className={s.return} onClick={() => { setDetail(false); setSaved(false); }}><ArrowLeft size={17} /> Back to December</button>
            <div className={s.proof}><figure className={s.artwork} data-layout={post.id}><Image src={post.photo} alt={post.alt} width={700} height={440} unoptimized /><figcaption>{post.name}</figcaption></figure><div><small>{post.channel} · {post.date} · Designer</small><h2>{post.name}</h2><p>{post.treatment}</p><p>{copy}</p></div></div>
            <p>Change this caption below. The rest of the month stays as approved.</p>
            {saved && <button className={s.return} onClick={undo}><Undo2 size={17} /> Undo caption edit</button>}
          </> : <>
            <div className={s.monthHead}><div><h2>December</h2><p>Six ideas to help people find the counter and give regulars a reason to come back.</p></div><small>Strategist · Designer</small></div>
            <Calendar choose={openPost} />
            <div className={s.approvals}><label>How you review<select value={level} onChange={(event) => setLevel(event.target.value)}>{levels.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label><button className={s.primary} data-action="approve" onClick={() => setApproved(!approved)}>{approved ? "Undo month approval" : "Approve all six concepts"}</button></div>
            <p className={s.source} role="status">{approved ? "December plan approved in this preview." : level === "0" ? "Finished posts come back in one weekly batch. Your posting options depend on what’s connected." : "Posts go out through supported connectors. Manual shares still need your tap."}</p>
          </>)}
          {scene === "learn" && <>
            <p className={s.owner}>{submittedEdit}</p>
            <div className={s.proof}><Image src={posts[2].photo} alt={posts[2].alt} width={700} height={420} unoptimized /><div><small>Google photo · Writer</small><h2>From the pickup window</h2><p>{saved ? captions.counter ?? "Reply before you leave the office and pick up at the blue window." : editCopy}</p></div></div>
            {saved ? <div className={s.learn} role="status"><Check size={19} /><div><b>Caption updated</b><p>{learnText}</p><button data-action="undo" onClick={undo}><Undo2 size={16} /> Undo edit</button></div></div> :
              <button className={s.primary} data-action="save-edit" onClick={() => saveCopy("Reply before you leave the office and pick up at the blue window.")}>Apply caption change</button>}
          </>}
          {scene === "week" && <>
            {quietWeek ? <section className={s.quiet} aria-label="Quiet weekly note"><p>{quiet[0]}</p><p>{quiet[1]}</p></section> : <>
              <p className={s.lead}>{weekLead}</p>
              <div className={s.hero}><Image src={posts[0].photo} alt={posts[0].alt} width={1000} height={700} unoptimized /><div><strong>620</strong><span>views on the press Reel</span><small>480 last week · Analyst</small></div></div>
              <div className={s.weekStats}><p><b>What went out</b><span>You shared the press Reel and pickup Status.</span></p><p><b>What happened</b><span>4 pickup replies, up from 3.</span></p></div>
              <div className={s.decision}><small>Designer · Strategist</small><strong>{decision}</strong><p>{decisionKept ? "I’ll keep the original cut. Friday and the caption stay the same." : defaultAction}</p><button className={s.refLink} onClick={() => { navigate("month"); openPost(posts[3]); }}>Open the 18 Dec Reel <ArrowRight size={14} /></button><button onClick={() => setDecisionKept(!decisionKept)}>{decisionKept ? "Undo, use closer cut" : "Keep the original cut"}</button></div>
            </>}
            <button data-action="quiet" className={s.return} onClick={() => setQuietWeek(!quietWeek)}>{quietWeek ? "Back to this week" : "Open previous week"}</button>
          </>}
          {scene === "results" && <>
            <p className={s.lead}>The Reel is doing the discovery work. The Status is where regulars are replying.</p>
            <div className={s.results}>{report.map((row) => <div key={row.channel}><strong>{row.channel}</strong><b>{row.current}</b><small>{row.previous} last week · Goal: {row.goal}</small><p>{row.action}</p></div>)}</div>
            <p className={s.source}>Analyst · Sample connected numbers and owner’s reply count · 12 Dec</p>
            <div className={s.connectors}>{channels.map((row) => <div key={row.label}><button data-action={row.label === "Instagram" ? "open-connector" : undefined} aria-expanded={connector === row.label} onClick={() => setConnector(connector === row.label ? "" : row.label)}><span><b>{row.label}</b><small>{row.detail}</small></span><span>{row.status} <ArrowDown size={15} /></span></button>{connector === row.label && <p>Needed: {row.need}. {row.next}</p>}</div>)}</div>
          </>}
          {scene === "results" && <details className={s.agents} data-action="agents"><summary>Agents</summary>{agents.map((agent) => <div key={agent.job}><span><b>{agent.role}</b><p>{agent.task}</p><small>{agent.when} · {agent.last}</small></span><button role="switch" aria-label={agent.role} aria-checked={!paused.includes(agent.role)} onClick={() => setPaused((current) => current.includes(agent.role) ? current.filter((role) => role !== agent.role) : [...current, agent.role])}>{paused.includes(agent.role) ? "Off" : "On"}</button></div>)}</details>}
          {note && <p className={s.note} role="status">{note}</p>}
        </main>
        <form className={s.composer} onSubmit={(event) => {
          event.preventDefault(); const text = draft.trim(); if (!text) return;
          if (scene === "learn" || (scene === "month" && detail)) saveCopy(text);
          else if (scene === "month") {
            const match = posts.find((item) => text.toLowerCase().includes(item.name.toLowerCase()));
            if (match) { openPost(match); setNote("Put the new wording in the composer to replace this caption."); }
            else setNote("Which post? Use its title, or tap it in the plan.");
          } else setNote("I’ve added that to your notes for this plan.");
          setDraft("");
        }}><input value={draft} onChange={(event) => setDraft(event.target.value)} aria-label="Message Blanc" placeholder={scene === "month" ? "Name a post you’d change" : "Message Blanc"} /><button aria-label="Send message"><ArrowUp size={20} /></button></form>
      </div>
      <aside className={s.side} aria-label="Live context">
        <div className={s.sideTitle}><span>Little Stack</span><span>12 Dec</span></div>
        <h2>This week</h2><p>You shared two pieces this week. Friday’s closer cut is in review.</p>
        <div className={s.sideImage}><Image src={posts[1].photo} alt={posts[1].alt} fill sizes="315px" unoptimized /></div>
        <section><h3>Team at work</h3>{work.map((line, i) => <p key={line}>{i === 1 ? <CircleDot size={14} /> : <Check size={14} />}{line}</p>)}</section>
        <section><h3>Connectors <button aria-label="Open connector details" onClick={() => navigate("results")}><ArrowRight size={18} /></button></h3><dl>{channels.slice(0, 4).filter((item) => item.label !== "Facebook").map((row) => <div key={row.label}><dt>{row.label}<small>{row.detail}</small></dt><dd>{row.status}</dd></div>)}</dl></section>
        <section><h3>Latest result</h3><p>{roles.stats} · 620 Reel views. That’s 140 more than last week.</p></section>
      </aside>
    </div>
  </div>;
}
