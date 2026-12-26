import type { ModelMessage } from "ai";
import { SAVED_ADDRESS } from "./privacy.ts";
import { states } from "./typed-approval.ts";

type Json = Record<string, unknown>;

/** The person wants to see the preview. */
const ASKED = /\bpreview\b/i;
/** The answer asks for an approval, which only counts right after a real preview. */
const INVITES = /\b(say|answer|reply|type)\b.{0,12}\byes\b|\bapprove\b/i;
const PLACES = /\(no address saved\)/;

/**
 * A model may repeat an earlier preview from memory instead of calling the tool. Nothing can be approved then, so the
 * person's yes would be refused (TD-57). Returns the input for a real preview_order call if this answer needs one.
 * This only makes a new preview. Approving it still takes the person's next message or the button.
 */
export function previewToRepeat(messages: ModelMessage[], asked: string, answer: string): Json | null {
  const turn = messages.findLastIndex((m) => m.role === "user");
  const done = messages.flatMap((m, at) => (m.role === "tool" ? m.content : []).flatMap((p) => (p.type === "tool-result" ? [{ at, id: p.toolCallId, name: p.toolName, output: p.output }] : [])));
  const last = done.findLastIndex((d) => d.name === "preview_order" && d.output.type === "json");
  if (last < 0) return null;
  const { at, id, output } = done[last]!;
  // That preview became an order, or this answer is about an order.
  if (done.slice(last + 1).some((d) => d.output.type === "json" && (d.name === "place_order" || (d.at > turn && ["track_order", "cancel_order"].includes(d.name))))) return null;
  // Tried in this turn, also without success, and the cart is still the same: the model explains the result.
  const now = done.filter((d) => d.at > turn);
  if (now.findLastIndex((d) => d.name === "preview_order") > now.findLastIndex((d) => d.name === "add_to_cart" && d.output.type === "json")) return null;

  const recites = output.type === "json" && states(answer, (output.value as { total: number }).total) && (answer.includes(SAVED_ADDRESS) || PLACES.test(answer));
  if (!ASKED.test(asked) && !INVITES.test(answer) && !recites) return null;
  // The same input, so that a limit such as "under 300" still holds.
  const caller = messages[at - 1];
  const call = caller?.role === "assistant" && Array.isArray(caller.content) ? caller.content.find((p) => p.type === "tool-call" && p.toolCallId === id) : undefined;
  return call?.type === "tool-call" ? call.input as Json : {};
}
