"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowDownRight, ArrowRight, Check, ChevronLeft, Compass, Link2, MapPin, Send, Undo2 } from "lucide-react";
import { useRef, useState } from "react";
import { agents, answers, channels, decision, defaultAction, designs, kit, learnText, levels, logo, monthPosts, numbers, posts, question, quiet, reading, report, scenes, submittedEdit, why, type Post, type PreviewProps, type Scene } from "../data";
import Home, { type HomeMessage } from "./home";
import s from "./map.module.css";

type MapScene = Scene | "home";
const sections = { home: "Home", week: "Week", month: "Month", kit: "Kit" } as const;

const routes = [
  { name: "Discovery", place: "Instagram", target: "Aim for 500 median Reel views.", credit: "Strategist · Designer", posts: monthPosts.filter((post) => post.channel.startsWith("IG")) },
  { name: "Find the counter", place: "Google", target: "Make pickup easier to find.", credit: "Strategist", posts: monthPosts.filter((post) => post.channel === "Google photo") },
  { name: "Bring people back", place: "WhatsApp", target: "Aim for four pickup replies.", credit: "Writer", posts: monthPosts.filter((post) => post.channel === "WhatsApp Status") },
];

function EvidenceMap({ selected, onSelect }: { selected: string; onSelect: (id: string) => void }) {
  const section = kit.find((section) => section.id === selected) ?? kit[0];
  return <div className={s.atlas} aria-label="Full Little Stack brand kit">
    <nav aria-label="Kit sections">{kit.map((item) => <button key={item.id} aria-pressed={section.id === item.id} onClick={() => onSelect(item.id)}>{item.title}</button>)}</nav>
    <article><small>Strategist · Little Stack</small><h2>{section.title}</h2><p>{section.intro}</p>
      {section.id === "facts" && <section className={s.factPanel}><h3>Where we stand</h3>{numbers.map((row) => <div key={row.name}><b>{row.value}</b><span>{row.name}<small>{row.source}</small></span></div>)}</section>}
      {section.items.map((item) => <div key={item.title} className={s.evidence}><strong>{item.title}</strong><p>{item.text}</p><small>{item.evidence.type} · {item.evidence.date} · {item.evidence.confidence} confidence · {item.evidence.confirmed ? "Owner confirmed" : "Awaiting confirmation"}</small><blockquote>{item.evidence.excerpt}</blockquote></div>)}
      {section.question && <p>{section.question}</p>}
    </article>
  </div>;
}

export default function Preview({ initial, view, capture }: Omit<PreviewProps, "initial"> & { initial: MapScene }) {
  const [scene, setScene] = useState(initial);
  const [paused, setPaused] = useState<string[]>([]);
  const [detail, setDetail] = useState(view === "detail");
  const [quietWeek, setQuietWeek] = useState(view === "quiet");
  const [topic, setTopic] = useState("facts");
  const [post, setPost] = useState<Post>(posts[0]);
  const [caption, setCaption] = useState("");
  const [byPost, setByPost] = useState<Record<string, string>>({});
  const [learning, setLearning] = useState(initial === "learn" && view === "detail");
  const [plan, setPlan] = useState(false);
  const [level, setLevel] = useState("0");
  const [kept, setKept] = useState(false);
  const [channel, setChannel] = useState("");
  const [reply, setReply] = useState("");
  const [notice, setNotice] = useState("");
  const [homeDraft, setHomeDraft] = useState("");
  const [homeTopic, setHomeTopic] = useState("");
  const [homeMessages, setHomeMessages] = useState<HomeMessage[]>([]);
  const before = useRef("");
  const map = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  function move(next: MapScene) {
    setScene(next); setDetail(false); setQuietWeek(false); setLearning(false); setNotice(""); map.current?.scrollTo(0, 0);
  }
  function openConcept(item: Post) { setPost(item); setDetail(true); setLearning(false); map.current?.scrollTo(0, 0); }
  function edit(text: string) { const key = scene === "learn" ? "counter" : post.id; before.current = byPost[key] ?? ""; setByPost({ ...byPost, [key]: text }); setLearning(true); }
  function undo() { const key = scene === "learn" ? "counter" : post.id; setByPost({ ...byPost, [key]: before.current }); setLearning(false); }

  return <div className={`blancV3 ${s.shell}`}>
    <div className={s.dev} data-dev hidden={capture}>{Object.entries(designs).map(([slug, title]) => <Link key={slug} prefetch={false} href={`/lab/chat-v3/${slug}`}>{title}</Link>)}<select data-scene aria-label="Preview moment" value={scene} onChange={(event) => move(event.target.value as MapScene)}><option value="home">Home</option>{Object.entries(scenes).map(([id, title]) => <option key={id} value={id}>{title}</option>)}</select></div>
    <header className={s.brand}><Image src={logo} width={108} height={24} alt="Blanc" unoptimized /><div><Compass size={20} /> Little Stack <span>Sample account</span></div><button aria-label="Connectors and results" aria-current={scene === "results" ? "page" : undefined} onClick={() => move("results")}><Link2 size={20} /></button></header>
    <div className={s.plot} ref={map}>
      <main className={s.content} aria-label="Little Stack decision map" key={scene}>
        <div className={s.mapTop}><span><MapPin size={17} /> Deccan, Pune</span><nav aria-label="Proof Map">{(Object.keys(sections) as (keyof typeof sections)[]).map((id) => <button key={id} aria-current={scene === id ? "page" : undefined} onClick={() => move(id)}>{sections[id]}</button>)}</nav></div>
        {scene === "home" && <Home monthApproved={plan} messages={homeMessages} topic={homeTopic} onOpen={move} onReply={(topic) => { setHomeTopic(topic); input.current?.focus(); }} />}
        {scene === "start" && <>
          <div className={s.nameplate}><small>From your profile · Strategist · 1 Dec</small><h1>Start with discovery.</h1><p>{reading}</p></div>
          <div className={s.reading}>{numbers.filter((row) => ['Instagram followers', 'Median Reel views', 'Google rating'].includes(row.name)).map((row) => <div key={row.name}><strong>{row.value}</strong><span>{row.name}</span><small>{row.source}</small></div>)}</div>
          <div className={s.ask}><span className={s.node} /><div><b>{question}</b><p>{why}</p><div className={s.chips}>{answers.map((item) => <button key={item} aria-pressed={reply === item} onClick={() => { setReply(item); setNotice(item === answers[2] ? "The WhatsApp route is out of this plan." : "The plan will include one weekly pickup reminder."); }}>{item}</button>)}</div></div></div>
        </>}
        {scene === "kit" && (detail ? <EvidenceMap selected={topic} onSelect={setTopic} /> : <div className={s.mapCover}><div><small>Strategist · 10 sections</small><h1>Where Little Stack stands</h1><p>Facts, voice and examples that guide every route on the map.</p><button className={s.primary} data-action="open-kit" onClick={() => setDetail(true)}>Open full kit <ArrowRight size={17} /></button></div><Image src={posts[1].photo} alt={posts[1].alt} width={720} height={540} unoptimized /></div>)}
        {scene === "month" && (detail ? <>
          <button className={s.back} onClick={() => setDetail(false)}><ChevronLeft size={19} /> Back to the month</button><div className={s.mapCover}><div><small>{post.date} · {post.channel} · Designer</small><h1>{post.name}</h1><p>{post.concept}</p><p>{post.treatment}</p><blockquote>{byPost[post.id] || post.caption}</blockquote>{learning && <button className={s.back} onClick={undo}><Undo2 size={16} /> Undo caption edit</button>}</div><figure className={s.mapPrint} data-layout={post.id}><Image src={post.photo} alt={post.alt} width={720} height={540} unoptimized /><figcaption>{post.name}</figcaption></figure></div><p>Give me the new caption below.</p>
        </> : <>
          <div className={s.nameplate}><small>Strategist · Designer</small><h1>December, by channel.</h1><p>Six concepts. Each route has one job.</p></div>
          <div className={s.routes} aria-label="Six December concepts">{routes.map((route, lane) => <section key={route.name} data-lane={lane} style={{"--count": route.posts.length} as React.CSSProperties}>
            <header><span className={s.node} /><div><b>{route.name}</b><small>{route.place} · {route.target}</small><small>{route.credit}</small></div></header>
            <div className={s.stations}>{route.posts.map((item) => <button key={item.id} onClick={() => openConcept(item)} data-action={item.id === "press" ? "open-post" : undefined}><Image src={item.photo} alt={item.alt} width={520} height={320} unoptimized /><span><small>{item.date} · {item.channel}</small><strong>{item.name}</strong><small>{item.concept}</small></span></button>)}</div>
          </section>)}</div>
          <div className={s.approve}><label>How you review<select value={level} onChange={(event) => setLevel(event.target.value)}>{levels.map((name, index) => <option key={name} value={index}>{name}</option>)}</select></label><button className={s.primary} data-action="approve" onClick={() => setPlan(!plan)}>{plan ? "Undo month approval" : "Approve all six concepts"}</button></div>
          <p className={s.meta} role="status">{plan ? "The six December concepts are approved in this preview." : level === "0" ? "Check finished posts in one weekly batch." : "Connected publishing or owner handoff applies by channel."}</p>
        </>)}
        {scene === "learn" && <>
          <div className={s.nameplate}><small>One caption · Writer</small><h1>Change the pickup post.</h1><p>{submittedEdit}</p></div>
          <div className={s.revision}><Image src={posts[2].photo} alt={posts[2].alt} width={660} height={540} unoptimized /><div><small>Current caption</small><p>{byPost.counter || (learning ? "Reply before you leave the office and pick up at the blue window." : posts[2].caption)}</p>{learning ? <div className={s.saved} role="status"><Check size={18} /><div><b>Caption updated</b><p>{learnText}</p><button className={s.back} data-action="undo" onClick={undo}><Undo2 size={16} /> Undo edit</button></div></div> : <button className={s.primary} data-action="save-edit" onClick={() => edit("Reply before you leave the office and pick up at the blue window.")}>Apply caption change</button>}</div></div>
        </>}
        {scene === "week" && <>
          <div className={s.nameplate}><small>Weekly note · 12 Dec · Analyst</small><h1>{quietWeek ? "A quiet week." : "Signals from the counter."}</h1></div>
          {quietWeek ? <div className={s.quiet}><p>{quiet[0]}</p><p>{quiet[1]}</p></div> :
            <div className={s.journey}><section><small>What you shared · Designer</small><Image src={posts[0].photo} width={520} height={330} alt={posts[0].alt} unoptimized /><h2>The press Reel and pickup Status</h2></section><ArrowRight className={s.pathArrow} size={26} />
              <section><small>What happened · Analyst</small><strong>620</strong><p>Reel views, up from 480.</p><strong>4</strong><p>Pickup replies, up from 3.</p></section><ArrowRight className={s.pathArrow} size={26} />
              <section><small>Next move · Strategist</small><h2>{decision}</h2><p>{kept ? "I’ll keep the original cut and Friday slot." : defaultAction}</p><button className={s.refLink} onClick={() => { move("month"); openConcept(posts[3]); }}>Open the 18 Dec Reel <ArrowRight size={15} /></button><button className={s.back} onClick={() => setKept(!kept)}>{kept ? "Undo, use closer cut" : "Keep the original cut"}</button></section></div>}
          <button className={s.back} data-action="quiet" onClick={() => setQuietWeek(!quietWeek)}>{quietWeek ? "Back to this week" : "Open previous week"}</button>
        </>}
        {scene === "results" && <>
          <div className={s.nameplate}><small>Analyst · 12 Dec</small><h1>See which routes work.</h1><p>Reels reached more people. Keep the pickup ask on Status.</p></div>
          <div className={s.traces}>{report.map((row) => <section key={row.channel}><h2>{row.channel}</h2><b>{row.current}</b><p>{row.previous} last week · Goal: {row.goal}</p><div className={s.bars} aria-hidden><span style={{width: (row.baseline / Math.max(row.value,row.target) * 100) + "%"}} /><span style={{width: (row.value / Math.max(row.value,row.target) * 100) + "%"}} /></div><small>{row.action}</small></section>)}</div>
          <div className={s.sockets}><h2>Connectors</h2>{channels.map((item) => <div key={item.label}><button data-action={item.label === "Instagram" ? "open-connector" : undefined} aria-expanded={channel === item.label} onClick={() => setChannel(channel === item.label ? "" : item.label)}><span><b>{item.label}</b><small>{item.detail}</small></span><span>{item.status} <ArrowDownRight size={17} /></span></button>{channel === item.label && <p>Needed: {item.need}. {item.next}</p>}</div>)}</div>
        </>}
        {scene === "results" && <details className={s.agents} data-action="agents"><summary>Agents</summary>{agents.map((agent) => <div key={agent.job}><span><b>{agent.role}</b><p>{agent.task}</p><small>{agent.when} · {agent.last}</small></span><button role="switch" aria-label={agent.role} aria-checked={!paused.includes(agent.role)} onClick={() => setPaused((current) => current.includes(agent.role) ? current.filter((role) => role !== agent.role) : [...current, agent.role])}>{paused.includes(agent.role) ? "Off" : "On"}</button></div>)}</details>}
        {notice && <p role="status" className={s.notice}>{notice}</p>}
      </main>
    </div>
    <div className={s.command}>{scene === "home" && homeTopic && <div className={s.replyContext}><span>Replying about {homeTopic}</span><button type="button" onClick={() => { setHomeTopic(""); input.current?.focus(); }}>Clear</button></div>}<form onSubmit={(event) => {
      if (scene === "home") {
        event.preventDefault();
        const text = homeDraft.trim();
        if (!text) return;
        setHomeMessages((messages) => [...messages, { text, topic: homeTopic }]);
        setHomeDraft("");
        setHomeTopic("");
        requestAnimationFrame(() => map.current?.scrollTo({ top: map.current.scrollHeight, behavior: "instant" }));
        return;
      }
      event.preventDefault(); const text = caption.trim(); if (!text) return;
      if (scene === "learn" || (scene === "month" && detail)) edit(text);
      else if (scene === "month") {
        const item = posts.find((post) => text.toLowerCase().includes(post.name.toLowerCase()));
        if (item) { openConcept(item); setNotice("Type the new caption below."); }
        else setNotice("Tell Blanc which post by title, or tap it on the map.");
      } else setNotice("I’ve added that to your notes.");
      setCaption("");
    }}><label htmlFor="map-message">{scene === "home" ? "Message Blanc" : "Blanc"}</label><input ref={input} id="map-message" value={scene === "home" ? homeDraft : caption} onChange={(event) => (scene === "home" ? setHomeDraft : setCaption)(event.target.value)} placeholder={scene === "home" ? "Ask Blanc or pick up a conversation…" : "Tell Blanc what to change"} /><button aria-label="Send message"><Send size={19} /></button></form></div>
  </div>;
}
