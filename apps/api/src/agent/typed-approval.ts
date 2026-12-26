import { approveConfirmation, reviewConfirmation, type Db } from "@twiggy/db";
import type { ModelMessage } from "ai";

/**
 * The person's own "yes" in the chat (TD-53). Code reads it, never the model: only a message that is nothing but a
 * yes counts, and only as the answer to a preview whose total the person has just been shown.
 */
const YES = new Set(["yes", "yep", "yeah", "yup", "approve", "approved", "confirm", "confirmed"]);
const POLITE = new Set("i please place order it this that the my now go ahead goahead do and ok okay sure thanks thank you genie looks good correct".split(" "));

export function saysYes(text: string): boolean {
  if (text.includes("?")) return false;
  const words = text.toLowerCase().replace(/[.,!'’]/g, " ").split(/\s+/).filter(Boolean);
  return words.length <= 12 && words.some((w) => YES.has(w)) && words.every((w) => YES.has(w) || POLITE.has(w));
}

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
  const results = turn.flatMap((m) => (m.role === "tool" ? m.content : [])).filter((p) => p.type === "tool-result");
  const shown = results.findLast((p) => p.toolName === "preview_order" && p.output.type === "json");
  if (shown?.output.type !== "json") return null;
  const preview = shown.output.value as { confirmation_id: string; total: number };
  return states(said.content, preview.total) ? { id: preview.confirmation_id, second: false } : null;
}

type Approval = { approved: string } | { question: string; saved: string } | null;

/** Saves the approval, or returns the second question for an order above Rs 2,000. */
export async function readApproval(db: Db, userId: string, text: string, history: ModelMessage[]): Promise<Approval> {
  const about = saysYes(text) ? asked(history) : null;
  const review = about && await reviewConfirmation(db, userId, about.id);
  if (!about || !review || (!review.needsApproval && !review.needsHighValueApproval)) return null;
  if (!await approveConfirmation(db, { userId, confirmationId: about.id, via: "web", highValue: about.second })) return null;
  if (!review.needsHighValueApproval || about.second) return { approved: about.id };
  const question = secondQuestion(review.payablePaise);
  return { question, saved: `${question}\n(confirmation_id: ${about.id})` };
}
