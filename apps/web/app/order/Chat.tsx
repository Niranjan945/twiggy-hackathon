import { useEffect, useRef, useState } from "react";
import type { Menu, SearchResult } from "../api";
import { Bold } from "../ui";

export type Entry = { from: "you" | "genie" | "problem"; text: string } | { from: "tool"; id: string; name: string; status: "running" | "succeeded" | "failed"; reason?: string; results?: SearchResult; menu?: Menu };

const TOOL_TEXT: Record<string, [doing: string, done: string]> = {
  search_restaurants: ["Looking for dishes", "Looked for dishes"], get_menu: ["Reading the menu", "Read the menu"], add_to_cart: ["Changing your cart", "Changed your cart"], view_cart: ["Checking your cart", "Checked your cart"],
  preview_order: ["Preparing the order", "Prepared the order"], place_order: ["Placing the order", "Placed the order"], track_order: ["Checking your order", "Checked your order"], cancel_order: ["Cancelling the order", "Cancelled the order"],
};
const IDEAS = ["What should I eat right now?", "Kuch teekha dikhao 300 ke andar", "A dessert, please", "What’s in my cart?"];

/** The whole conversation. It stays closed until someone wants to read it. */
export function Chat({ entries, thinking, blocked, onSay, onShow, onMenu }: { entries: Entry[]; thinking: boolean; blocked: boolean; onSay: (text: string) => void; onShow: (results: SearchResult) => void; onMenu: (menu: Menu) => void }) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [entries, thinking]);
  return (
    <div className="messages" ref={list} role="log" aria-label="Conversation" tabIndex={0}>
      {entries.length === 0 && <div className="start">
        <p>Describe a craving, a price or a spice level. What Genie finds shows up on the menu.</p>
        <ul>{IDEAS.map((idea) => <li key={idea}><button disabled={blocked} onClick={() => onSay(idea)}>{idea}</button></li>)}</ul>
      </div>}
      {entries.map((entry, i) => entry.from === "tool" ? <Step key={i} entry={entry} onShow={onShow} onMenu={onMenu} />
        : <p key={i} className={`bubble ${entry.from === "genie" ? "" : entry.from}`}><span className="hidden">{entry.from === "you" ? "You: " : "Genie: "}</span>{entry.from === "genie" ? <Bold text={entry.text} /> : entry.text}</p>)}
      {thinking && <p className="thinking"><i /><i /><i /><span className="hidden">Genie is working</span></p>}
    </div>
  );
}

/** Stands in the bar at the foot of the page, next to the microphone. */
export function Composer({ blocked, onSay }: { blocked: boolean; onSay: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); if (!text.trim() || blocked) return; onSay(text.trim()); setText(""); }}>
      <input aria-label="Message to Genie" placeholder="Ask Genie for anything" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
      {text.trim() && <button disabled={blocked} aria-label="Send" title="Send"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h13M12.5 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg></button>}
    </form>
  );
}

/** What Genie is doing for a typed message, and then the answer. Closed with one tap. */
export function Reply({ doing, answer, onOpen, onClose }: { doing: string | null; answer: string | null; onOpen: () => void; onClose: () => void }) {
  if (!doing && !answer) return null;
  return (
    <section className="reply" aria-label="Genie’s answer">
      {doing ? <p className="thinking" role="status"><i /><i /><i /><span>{doing}</span></p> : <><p role="status"><Bold text={answer!} /></p>
        <div><button onClick={onOpen}>See the chat</button><button onClick={onClose}>Close</button></div></>}
    </section>
  );
}
/** The step that runs now, in words. */
export const doingNow = (entries: Entry[]) => { const last = entries.at(-1); return last?.from === "tool" && last.status === "running" ? `${TOOL_TEXT[last.name]?.[0] ?? "Working"}…` : "Thinking…"; };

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
