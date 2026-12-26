import type { Language } from "./phrases";

/** What the page did with spoken words: an answer to read aloud, or "login" when nobody is signed in any more. "hello": signed in, and nothing was asked yet. */
export type Reply = { answer: string } | "login" | "hello" | null;
type Page = { ask: (text: string, language: Language) => Promise<Reply>; expired: () => void };

let page: Page | null = null;
let listener: ((reply: Reply) => void) | null = null;

/** Joins the floating agent, which lives on every page, to the order page, which has the chat, the dishes and the cart. */
export const bridge = {
  /** The order page, while someone is signed in. */
  serve(next: Page) { page = next; return () => { if (page === next) page = null; }; },
  page: () => page,
  /** For words that waited for a page change or a login: their answer comes later. */
  onLateReply(next: (reply: Reply) => void) { listener = next; return () => { if (listener === next) listener = null; }; },
  lateReply(reply: Reply) { listener?.(reply); },
};
