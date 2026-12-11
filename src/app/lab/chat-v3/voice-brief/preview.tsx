"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ArrowRight, AudioLines, ChevronRight, CircleDot, Link2, Pause, Play, Send, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { agents, answers, channels, decision, defaultAction, designs, kit, learnText, levels, logo, monthPosts, numbers, posts, question, quiet, reading, report, scenes, script, submittedEdit, voice, why, type Post, type PreviewProps, type Scene } from "../data";
import s from "./voice.module.css";

const beats = [7, 12, 20, 12, 28, 35, 24, 11, 25, 32, 18, 10, 31, 40, 25, 16, 28, 8, 20, 30, 15, 23, 9, 13];

function ListeningNote() {
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  return <div className={s.audio} aria-label="Listen to Blanc">
    <audio ref={player} src={voice} preload="none" onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
      onTimeUpdate={(event) => setTime(event.currentTarget.currentTime)} onError={() => setError(true)} />
    <div className={s.transport}><button aria-label={playing ? "Pause weekly note" : "Play weekly note"} data-action="play" onClick={() => {
      const audio = player.current; if (!audio) return;
      if (audio.paused) void audio.play().catch(() => setError(true));
      else audio.pause();
    }}>{playing ? <Pause size={25} /> : <Play size={25} />}</button>
    <div className={s.wave} aria-hidden>{beats.map((height, index) => <span key={index} data-played={duration > 0 && index / beats.length < time / duration} style={{ height }} />)}</div>
    <span>{duration ? `0:${String(Math.floor(time)).padStart(2, "0")} / 0:${String(Math.round(duration)).padStart(2, "0")}` : "Listen · about 16 sec"}</span></div>
    <details open={error || undefined}><summary>{error ? "Audio unavailable · Read transcript" : "Read transcript"}</summary><p>{script}</p></details>
  </div>;
}

export default function Preview({ initial, view, capture }: PreviewProps) {
  const [scene, setScene] = useState(initial);
  const [paused, setPaused] = useState<string[]>([]);
  const [detail, setDetail] = useState(view === "detail");
  const [quietWeek, setQuietWeek] = useState(view === "quiet");
  const [active, setActive] = useState<Post>(posts[0]);
  const [captions, setCaptions] = useState<Record<string, string>>({});
  const [learned, setLearned] = useState(initial === "learn" && view === "detail");
  const [approved, setApproved] = useState(false);
  const [level, setLevel] = useState("0");
  const [keep, setKeep] = useState(false);
  const [reply, setReply] = useState("");
  const [draft, setDraft] = useState("");
  const [note, setNote] = useState("");
  const [connection, setConnection] = useState("");
  const content = useRef<HTMLDivElement>(null);
  const before = useRef("");
  const key = scene === "learn" ? "counter" : active.id;
  function goto(next: Scene) {
    setScene(next); setQuietWeek(false); setDetail(false); setLearned(false); setNote(""); content.current?.scrollTo(0, 0);
  }
  function openPost(post: Post) {
    setActive(post); setDetail(true); setLearned(false); content.current?.scrollTo(0, 0);
  }
  function save(text: string) { before.current = captions[key] || ""; setCaptions({ ...captions, [key]: text }); setLearned(true); }
  function undo() { setCaptions({ ...captions, [key]: before.current }); setLearned(false); }

  return <div className={`blancV3 ${s.shell}`}>
    <div className={s.dev} data-dev hidden={capture}>{Object.entries(designs).map(([slug, name]) => <Link prefetch={false} key={slug} href={`/lab/chat-v3/${slug}`}>{name}</Link>)}<select data-scene aria-label="Preview moment" value={scene} onChange={(event) => goto(event.target.value as Scene)}>{Object.entries(scenes).map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></div>
    <header className={s.mast}><Image src={logo} alt="Blanc" width={104} height={24} unoptimized /><div><AudioLines size={20} /><strong>Little Stack</strong><span>Sample account</span></div><button aria-label="Connectors and results" onClick={() => goto("results")}><Link2 size={20} /></button></header>
    <div className={s.pages} ref={content}>
      <main className={s.edition} aria-label="Little Stack voice brief" key={scene}>
        {scene === "week" && (quietWeek ? <article className={s.quiet}><small>Weekly note · Analyst</small><h1>A quiet week.</h1><p>{quiet[0]}</p><p>{quiet[1]}</p><button data-action="quiet" onClick={() => setQuietWeek(false)}>Back to this week <ArrowRight size={16} /></button></article> :
          <div className={s.issue}><section className={s.record}><div className={s.recordTop}><small>Weekly note</small><small>12 Dec</small></div><h1>The counter<br />this week.</h1><ListeningNote /></section>
            <section className={s.weekRight}><div className={s.photo}><Image src={posts[0].photo} alt={posts[0].alt} fill sizes="(max-width:750px) 390px, 670px" unoptimized /><span>Press Reel · Designer</span></div>
              <div className={s.tally}><p><b>620</b><span>Reel views · 480 last week</span></p><p><b>4</b><span>pickup replies · 3 last week</span></p></div>
              <div className={s.weekText}><small>Analyst · You shared the press Reel and pickup Status</small><small className={s.decisionCredit}>Designer · Strategist</small><h2>{decision}</h2><p>{keep ? "I’ll keep the original cut in Friday’s slot." : defaultAction}</p><button className={s.refLink} onClick={() => { goto("month"); openPost(posts[3]); }}>Open the 18 Dec Reel <ChevronRight size={15} /></button><div><button onClick={() => setKeep(!keep)}>{keep ? "Undo, use closer cut" : "Keep the original cut"}</button><button data-action="quiet" onClick={() => setQuietWeek(true)}>Open previous week</button></div></div></section></div>)}
        {scene === "start" && <div className={s.opening}><section><small>Blanc · Strategist · Site and account read</small><h1>Start where people can find you.</h1><p>{reading}</p><div className={s.signals}>{numbers.filter((row) => ['Instagram followers', 'Median Reel views', 'Google rating'].includes(row.name)).map((row) => <p key={row.name}><b>{row.value}</b><span>{row.name}</span><small>{row.source}</small></p>)}</div></section>
          <section className={s.reply}><small>One thing I need from you</small><h2>{question}</h2><p>{why}</p>{answers.map((answer) => <button key={answer} aria-pressed={reply === answer} onClick={() => { setReply(answer); setNote(answer === answers[2] ? "I’ll leave Status out of this month." : "I’ll use Status for pickup reminders and count replies."); }}>{answer}<ChevronRight size={18} /></button>)}</section>
        </div>}
        {scene === "kit" && (detail ? <article className={s.manual} aria-label="Full Little Stack brand kit"><small>Strategist · 10 chapters</small><h1>Little Stack kit.</h1>
          {kit.map((section, index) => <details key={section.id}><summary><span>{String(index + 1).padStart(2,"0")}</span>{section.title}<ChevronRight size={18} /></summary><div><p>{section.intro}</p>
            {section.id === "facts" && <section className={s.standing}><h2>Where we stand</h2>{numbers.map((row) => <p key={row.name}><b>{row.value} {row.name.toLowerCase()}</b><small>{row.source}</small></p>)}</section>}
            {section.items.map((entry) => <section key={entry.title}><h3>{entry.title}</h3><p>{entry.text}</p><small>{entry.evidence.type} · {entry.evidence.date} · {entry.evidence.confidence} confidence · {entry.evidence.confirmed ? "Owner confirmed" : "Awaiting confirmation"}</small><blockquote>{entry.evidence.excerpt}</blockquote></section>)}
            {section.question && <p>{section.question}</p>}
          </div></details>)}</article> :
          <button className={s.book} data-action="open-kit" onClick={() => setDetail(true)}><div><small>Strategist · How Little Stack shows up</small><h1>The<br />brand kit.</h1><span>Open full kit <ArrowRight size={20} /></span></div><Image src={posts[1].photo} alt={posts[1].alt} width={730} height={570} unoptimized /></button>)}
        {scene === "month" && (detail ? <article className={s.feature}><button onClick={() => setDetail(false)}><ArrowLeft size={18} /> Back to December</button><div><figure className={s.print} data-layout={active.id}><Image src={active.photo} alt={active.alt} width={740} height={500} unoptimized /><figcaption>{active.name}</figcaption></figure><section><small>{active.date} · {active.channel} · Designer</small><h1>{active.name}</h1><p>{active.treatment}</p><blockquote>{captions[active.id] || active.caption}</blockquote>{learned && <button onClick={undo}><Undo2 size={17} /> Undo caption edit</button>}</section></div></article> :
          <article className={s.program}><header><div><small>Strategist · Designer</small><h1>December on air.</h1></div><p>Reels and stories for discovery.<br />Status for pickup.</p></header>
            <div className={s.spread} aria-label="Six December concepts">{monthPosts.map((post, index) => <button key={post.id} data-action={post.id === "press" ? "open-post" : undefined} data-frame={index} onClick={() => openPost(post)}>
              <Image src={post.photo} alt={post.alt} fill sizes="(max-width:750px) 190px, 385px" unoptimized /><div><small>{post.date} · {post.channel}</small><strong>{post.name}</strong><span>{post.concept}</span></div></button>)}</div>
            <div className={s.batch}><label>How you review<select value={level} onChange={(event) => setLevel(event.target.value)}>{levels.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label><button className={s.primary} data-action="approve" onClick={() => setApproved(!approved)}>{approved ? "Undo month approval" : "Approve all six concepts"}</button></div>
            <p className={s.meta} role="status">{approved ? "December approved in this preview." : "Review the finished posts together each week under the default setting."}</p>
          </article>)}
        {scene === "learn" && <article className={s.edit}><section><small>What you said</small><h1>{submittedEdit}</h1><Image src={posts[2].photo} alt={posts[2].alt} width={680} height={500} unoptimized /></section><section><small>Writer · Pickup caption</small><h2>{learned ? "Caption updated" : "Ready for the new wording"}</h2><p>{captions.counter || (learned ? "Reply before you leave the office and pick up at the blue window." : posts[2].caption)}</p><p>{learned ? learnText : "The pickup photo and date stay as planned."}</p>{learned ? <button data-action="undo" onClick={undo}><Undo2 size={17} /> Undo edit</button> : <button className={s.primary} data-action="save-edit" onClick={() => save("Reply before you leave the office and pick up at the blue window.")}>Apply caption change</button>}</section></article>}
        {scene === "results" && <div className={s.results}><section className={s.resultPage}><small>Analyst · 12 Dec</small><h1>What landed.</h1>{report.map((item) => <div key={item.channel}><div><small>{item.channel}</small><strong>{item.current}</strong></div><p>{item.previous} last week. Goal: {item.goal}.</p><p>{item.action}</p></div>)}</section>
          <section className={s.connectorPage}><small>What can run</small><h2>Connectors</h2>{channels.map((row) => <div key={row.label}><button data-action={row.label === "Instagram" ? "open-connector" : undefined} aria-expanded={connection === row.label} onClick={() => setConnection(connection === row.label ? "" : row.label)}><span><b>{row.label}</b><small>{row.detail}</small></span><span><CircleDot size={13} /> {row.status}</span></button>{connection === row.label && <p>Needed: {row.need}. {row.next}</p>}</div>)}</section></div>}
        {scene === "results" && <details className={s.agents} data-action="agents"><summary>Agents</summary>{agents.map((agent) => <div key={agent.job}><span><b>{agent.role}</b><p>{agent.task}</p><small>{agent.when} · {agent.last}</small></span><button role="switch" aria-label={agent.role} aria-checked={!paused.includes(agent.role)} onClick={() => setPaused((current) => current.includes(agent.role) ? current.filter((role) => role !== agent.role) : [...current, agent.role])}>{paused.includes(agent.role) ? "Off" : "On"}</button></div>)}</details>}
        {note && <p className={s.note} role="status">{note}</p>}
      </main>
    </div>
    <footer className={s.dock}><nav aria-label="Brief chapters"><button aria-current={scene === "week" ? "page" : undefined} onClick={() => goto("week")}>Week</button><button aria-current={scene === "month" ? "page" : undefined} onClick={() => goto("month")}>Month</button><button aria-current={scene === "kit" ? "page" : undefined} onClick={() => goto("kit")}>Kit</button><button aria-current={scene === "results" ? "page" : undefined} onClick={() => goto("results")}>Results</button></nav>
      <form onSubmit={(event) => {
        event.preventDefault(); const text = draft.trim(); if (!text) return;
        if (scene === "learn" || (scene === "month" && detail)) save(text);
        else if (scene === "month") {
          const post = posts.find((item) => text.toLowerCase().includes(item.name.toLowerCase()));
          if (post) { openPost(post); setNote("What should the caption say?"); }
          else setNote("Name a post from December to change it.");
        } else setNote("I’ll keep that with your notes.");
        setDraft("");
      }}><label htmlFor="voice-message">Blanc</label><input id="voice-message" value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="Tell Blanc" /><button aria-label="Send message"><Send size={19} /></button></form>
    </footer>
  </div>;
}
