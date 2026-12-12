import { ArrowRight, MessageCircle } from "lucide-react";
import s from "./map.module.css";

export type HomeMessage = { text: string; topic: string };

type Props = {
  monthApproved: boolean;
  messages: HomeMessage[];
  topic: string;
  onOpen: (area: "month" | "kit") => void;
  onReply: (topic: string) => void;
};

const prompts = [
  {
    topic: "WhatsApp pickup reminders",
    role: "Writer",
    question: "Would one pickup reminder a week fit how you use Status?",
    reason: "I’ll use your answer to set the WhatsApp schedule.",
  },
  {
    topic: "holiday opening hours",
    role: "Strategist",
    question: "Are your hours changing over Christmas and New Year?",
    reason: "I’ll keep hours out of the holiday posts until you confirm.",
  },
];

export default function Home({ monthApproved, messages, topic, onOpen, onReply }: Props) {
  return <div className={s.home}>
    <div className={s.homeIntro}>
      <span className={s.node} aria-hidden="true" />
      <div><strong>Blanc</strong><p>Good morning. I’ve pulled together what needs your attention.</p></div>
    </div>
    <section aria-labelledby="home-tasks">
      <h2 id="home-tasks">Open tasks</h2>
      <ul className={s.homeList}>
        {!monthApproved && <li><button onClick={() => onOpen("month")}><span><strong>Review December’s six concepts</strong><small>Strategist · One approval for the month</small></span><ArrowRight size={18} aria-hidden="true" /></button></li>}
        <li><button onClick={() => onOpen("kit")}><span><strong>Check the facts in your brand kit</strong><small>Strategist · Review the menu, hours and pickup details</small></span><ArrowRight size={18} aria-hidden="true" /></button></li>
      </ul>
    </section>
    <section aria-labelledby="home-conversation">
      <h2 id="home-conversation">Open conversations</h2>
      <ul className={s.homeList}>
        {prompts.filter((prompt) => !messages.some((message) => message.topic === prompt.topic)).map((prompt) => (
          <li key={prompt.topic}><button aria-pressed={topic === prompt.topic} onClick={() => onReply(prompt.topic)}><span><strong>{prompt.question}</strong><small>{prompt.role} · {prompt.reason}</small></span><MessageCircle size={18} aria-hidden="true" /></button></li>
        ))}
        {prompts.every((prompt) => messages.some((message) => message.topic === prompt.topic)) && <li className={s.homeEmpty}>You’re caught up. You can still send Blanc a message below.</li>}
      </ul>
    </section>
    <div className={s.homeMessages} role="log" aria-label="Conversation with Blanc">
      {messages.map((message, index) => <div key={index}><small>You{message.topic && ` · ${message.topic}`}</small><p>{message.text}</p></div>)}
    </div>
  </div>;
}
