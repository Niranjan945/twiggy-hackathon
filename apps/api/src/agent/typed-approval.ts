import { approveConfirmation, reviewConfirmation, type Db } from "@twiggy/db";
import type { ModelMessage } from "ai";

/**
 * The person's own "yes" in the chat (TD-53). Code reads it, never the model: only a message that is nothing but a
 * yes counts, and only as the answer to a preview whose total the person has just been shown.
 */
const words = (text: string) => new Set(text.normalize("NFC").split(" "));
const YES = words("yes yep yeah yup approve approved confirm confirmed haan haanji hanji han हाँ हां यस avunu అవును ఔను యెస్ ఎస్");
const POLITE = words("i please place order it this that the my now go ahead goahead do and ok okay sure thanks thank you genie looks good correct "
  + "ji kar karo kardo krdo dijiye theek thik hai mangwa mangao जी ऑर्डर आर्डर कर करो करें कीजिए करिए दो दीजिए दें प्लेस द कृपया प्लीज़ प्लीज ओके "
  + "cheyandi cheyyandi ఆర్డర్ చేయండి చెయ్యండి చేయి చెయ్యి పెట్టండి పెట్టు ప్లేస్ ది ప్లీజ్ దయచేసి ఓకే సరే");
/** A spoken yes needs one of these. */
const ORDER = words("order place ऑर्डर आर्डर ఆర్డర్");

const wordsOf = (text: string) => text.normalize("NFC").toLowerCase().replace(/[.,!।'’]/g, " ").split(/\s+/).filter(Boolean);
/** Nothing but agreement: "yes", and also "okay, go ahead". */
const onlyAgrees = (text: string) => {
  const words = wordsOf(text);
  return !text.includes("?") && words.length > 0 && words.length <= 12 && words.every((w) => YES.has(w) || POLITE.has(w));
};
export const saysYes = (text: string): boolean => onlyAgrees(text) && wordsOf(text).some((w) => YES.has(w));
/** A microphone also hears the television and other people. So a spoken yes has to name the order (TD-65). */
export const saysYesAloud = (text: string): boolean => saysYes(text) && wordsOf(text).some((w) => ORDER.has(w));
export type Speech = "en-IN" | "hi-IN" | "te-IN";
export const SAY_YES: Record<Speech, string> = { "en-IN": "yes, place the order", "hi-IN": "हाँ, ऑर्डर कर दो", "te-IN": "అవును, ఆర్డర్ చేయండి" };
const ASK_ALOUD: Record<Speech, string> = { "en-IN": `To order, please say: ${SAY_YES["en-IN"]}.`, "hi-IN": `ऑर्डर करने के लिए कहिए: ${SAY_YES["hi-IN"]}।`, "te-IN": `ఆర్డర్ చేయడానికి ఇలా చెప్పండి: ${SAY_YES["te-IN"]}.` };
const TOTAL: Record<Speech, (amount: string) => string> = { "en-IN": (a) => `The total is ${a}.`, "hi-IN": (a) => `कुल ${a} हुए।`, "te-IN": (a) => `మొత్తం ${a}.` };
/** Read aloud when the model left the total out. */
export const spokenTotal = (language: Speech, rupees: number) => `${TOTAL[language](`₹${rupees.toLocaleString("en-IN")}`)} ${ASK_ALOUD[language]}`;
const PRESS: Record<Speech, string> = {
  "en-IN": "This order is above ₹2,000, so please press the yes button on your screen to place it.",
  "hi-IN": "यह ऑर्डर ₹2,000 से ज़्यादा का है, इसलिए कृपया स्क्रीन पर हाँ वाला बटन दबाइए।",
  "te-IN": "ఈ ఆర్డర్ ₹2,000 కంటే ఎక్కువ, కాబట్టి దయచేసి స్క్రీన్‌పై ఉన్న అవును బటన్ నొక్కండి.",
};
const ID = /^\(confirmation_id: ([0-9a-f-]{36})\)$/;

const rupees = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN")}`;
const secondQuestion = (paise: number) => `This order is above ₹2,000, so I ask twice. Do you really want to spend ${rupees(paise)}? Say yes once more to place it.`;
const SECOND = /^This order is above ₹2,000, so I ask twice\.[^\n]*\n\(confirmation_id: ([0-9a-f-]{36})\)$/;

/** Whether a text states this amount of rupees, however it writes thousands. */
export const states = (text: string, total: number) => (text.replace(/(\d),(?=\d)/g, "$1").match(/\d+(\.\d+)?/g) ?? []).some((n) => Number(n) === total);

/** The confirmation that the last answer asked about. An older preview does not count: the person may mean something else. */
function asked(history: ModelMessage[]): { id: string; second: boolean } | null {
  const turn = history.slice(history.findLastIndex((m) => m.role === "user") + 1);
  const said = turn.at(-1);
  if (said?.role !== "assistant" || typeof said.content !== "string") return null;
  const again = SECOND.exec(said.content)?.[1];
  if (again) return { id: again, second: true };
  const [question = "", id = "", ...more] = said.content.split("\n");
  const aloud = more.length === 0 && Object.values(ASK_ALOUD).includes(question) ? ID.exec(id)?.[1] : undefined;
  if (aloud) return { id: aloud, second: false };
  const results = turn.flatMap((m) => (m.role === "tool" ? m.content : [])).filter((p) => p.type === "tool-result");
  const shown = results.findLast((p) => p.toolName === "preview_order" && p.output.type === "json");
  if (shown?.output.type !== "json") return null;
  const preview = shown.output.value as { confirmation_id: string; total: number };
  return states(said.content, preview.total) ? { id: preview.confirmation_id, second: false } : null;
}

type Approval = { approved: string } | { question: string; saved: string } | null;

/** Saves the approval, or returns the second question for an order above Rs 2,000. */
export async function readApproval(db: Db, userId: string, text: string, history: ModelMessage[], spoken?: Speech): Promise<Approval> {
  const about = (spoken ? onlyAgrees(text) : saysYes(text)) ? asked(history) : null;
  const review = about && await reviewConfirmation(db, userId, about.id);
  if (!about || !review || (!review.needsApproval && !review.needsHighValueApproval)) return null;
  if (spoken && (review.needsHighValueApproval || about.second)) return { question: PRESS[spoken], saved: PRESS[spoken] };
  if (spoken && !saysYesAloud(text)) return { question: ASK_ALOUD[spoken], saved: `${ASK_ALOUD[spoken]}\n(confirmation_id: ${about.id})` };
  if (!await approveConfirmation(db, { userId, confirmationId: about.id, via: "web", highValue: about.second })) return null;
  if (!review.needsHighValueApproval || about.second) return { approved: about.id };
  const question = secondQuestion(review.payablePaise);
  return { question, saved: `${question}\n(confirmation_id: ${about.id})` };
}
