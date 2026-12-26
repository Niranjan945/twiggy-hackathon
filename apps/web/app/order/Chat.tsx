import { useEffect, useRef, useState } from "react";
import type { Menu, SearchResult } from "../api";
import { Bold } from "../ui";
import { useVoice } from "./voice";

export type Entry = { from: "you" | "genie" | "problem"; text: string } | { from: "tool"; id: string; name: string; status: "running" | "succeeded" | "failed"; reason?: string; results?: SearchResult; menu?: Menu };

const TOOL_TEXT: Record<string, [doing: string, done: string]> = {
  search_restaurants: ["Looking for dishes", "Looked for dishes"], get_menu: ["Reading the menu", "Read the menu"], add_to_cart: ["Changing your cart", "Changed your cart"], view_cart: ["Checking your cart", "Checked your cart"],
  preview_order: ["Preparing the order", "Prepared the order"], place_order: ["Placing the order", "Placed the order"], track_order: ["Checking your order", "Checked your order"], cancel_order: ["Cancelling the order", "Cancelled the order"],
};
const IDEAS = ["Something spicy under ₹300", "A light lunch", "A dessert, please", "What’s in my cart?"];

export function Chat({ token, entries, thinking, blocked, onSay, onShow, onMenu }: { token: string; entries: Entry[]; thinking: boolean; blocked: boolean; onSay: (text: string) => Promise<string | null>; onShow: (results: SearchResult) => void; onMenu: (menu: Menu) => void }) {
  const [text, setText] = useState("");
  const list = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const voice = useVoice(token, (heard) => { setText(heard); box.current?.focus(); });
  const listening = voice.state === "listening";
  const send = async () => {
    const message = text.trim();
    if (!message || blocked) return;
    const aloud = voice.spoken.current;
    voice.spoken.current = false;
    voice.hush();
    voice.clear();
    setText("");
    const answer = await onSay(message);
    if (aloud && answer) await voice.say(answer);
  };
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [entries, thinking]);
  return (
    <section className="genie" aria-label="Genie">
      <div className="messages" ref={list} role="log" aria-label="Conversation" tabIndex={0}>
        {entries.length === 0 && <div className="start">
          <h2>Ask Genie</h2>
          <p>Describe a craving, a price or a spice level. What Genie finds shows up on the menu.</p>
          <ul>{IDEAS.map((idea) => <li key={idea}><button disabled={blocked} onClick={() => void onSay(idea)}>{idea}</button></li>)}</ul>
        </div>}
        {entries.map((entry, i) => entry.from === "tool" ? <Step key={i} entry={entry} onShow={onShow} onMenu={onMenu} />
          : <p key={i} className={`bubble ${entry.from === "genie" ? "" : entry.from}`}><span className="hidden">{entry.from === "you" ? "You: " : "Genie: "}</span>{entry.from === "genie" ? <Bold text={entry.text} /> : entry.text}</p>)}
        {thinking && <p className="thinking"><i /><i /><i /><span className="hidden">Genie is working</span></p>}
      </div>
      {voice.state !== "off" && <p className={`hearing ${voice.problem ? "problem" : ""}`} role="status">
        {voice.problem ?? (listening ? "Listening… press the button when you are done." : voice.state === "writing" ? "Writing down what you said…" : voice.spoken.current && text ? "Is this right? Change it if not, then press Send." : "")}
        {voice.speaking && <button type="button" onClick={voice.hush}>Stop reading aloud</button>}
      </p>}
      <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        {voice.state !== "off" && <button type="button" className={`mic ${listening ? "on" : ""}`} aria-pressed={listening} aria-label={listening ? "Stop recording" : "Speak to Genie"} title="Your recording goes to Sarvam AI to be written down. We do not keep it."
          disabled={blocked || voice.state === "asking" || voice.state === "writing"} onClick={() => (listening ? voice.stop() : void voice.listen())}>
          <svg viewBox="0 0 24 24" aria-hidden="true">{listening ? <rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" /> : <path d="M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM6 11a6 6 0 0 0 12 0M12 17v4" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />}</svg>
        </button>}
        <input ref={box} aria-label="Message to Genie" placeholder="Tell Genie what you want" value={text} maxLength={1000} onChange={(e) => { setText(e.target.value); if (!e.target.value) voice.spoken.current = false; }} />
        <button disabled={blocked || !text.trim()}>Send</button>
      </form>
    </section>
  );
}

function Step({ entry: { name, status, reason, results, menu }, onShow, onMenu }: { entry: Extract<Entry, { from: "tool" }>; onShow: (results: SearchResult) => void; onMenu: (menu: Menu) => void }) {
  const [doing, done] = TOOL_TEXT[name] ?? ["Working", "Done"];
  const dishes = results?.restaurants.reduce((n, r) => n + r.dishes.length, 0) ?? 0;
  return (
    <p className={`step ${status}`}>
      {status === "running" ? `${doing}…` : status === "succeeded" ? done : `${doing} didn’t work${reason ? `: ${reason}` : "."}`}
      {results && dishes > 0 && <button onClick={() => onShow(results)}>Show {dishes} {dishes === 1 ? "dish" : "dishes"}</button>}
      {menu && menu.dishes.length > 0 && <button onClick={() => onMenu(menu)}>Show the full menu ({menu.dishes.length})</button>}
    </p>
  );
}
