import type { ModelMessage } from "ai";
import { SAVED_ADDRESS } from "./privacy.ts";
import { SAY_YES, type Speech } from "./typed-approval.ts";

/** What the server says by itself, without a model: about an order that was placed, and the one that comes next. */
type Bill = { items: { name: string; quantity: number }[]; total: number; restaurant: string | { name: string } };
type Tongue = Speech | "hinglish";

const HINGLISH = /\b(haa?n|haanji|hanji|kar ?do|kardo|krdo|karo|mangwa|theek)\b/i;
export const tongueOf = (text: string, spoken?: Speech): Tongue =>
  spoken ?? (/\p{Script=Telugu}/u.test(text) ? "te-IN" : /\p{Script=Devanagari}/u.test(text) ? "hi-IN" : HINGLISH.test(text) ? "hinglish" : "en-IN");

const parts = ({ items, total, restaurant }: Bill) => ({
  dishes: items.map((i) => (i.quantity > 1 ? `${i.quantity} x ${i.name}` : i.name)).join(", "),
  total: `₹${total.toLocaleString("en-IN")}`, from: typeof restaurant === "string" ? restaurant : restaurant.name,
});

export function placedText(tongue: Tongue, order: Bill & { minutes_until_delivery: number | null }): string {
  const { dishes, total, from } = parts(order);
  const minutes = order.minutes_until_delivery ?? 0;
  return {
    "en-IN": `Your order is placed: ${dishes} from ${from}, total ${total}, in about ${minutes} minutes.`,
    "hi-IN": `आपका ऑर्डर हो गया: ${from} से ${dishes}, कुल ${total}, लगभग ${minutes} मिनट में।`,
    "te-IN": `మీ ఆర్డర్ అయింది: ${from} నుండి ${dishes}, మొత్తం ${total}, సుమారు ${minutes} నిమిషాల్లో.`,
    hinglish: `Aapka order ho gaya: ${from} se ${dishes}, total ${total}, lagbhag ${minutes} minute mein.`,
  }[tongue];
}

/** Every preview that the server shows by itself ends in a question that a yes can answer. */
export function billText(tongue: Tongue, preview: Bill, which: "only" | "first" | "next", spoken: boolean): string {
  const { dishes, total, from } = parts(preview);
  const start = {
    "en-IN": { only: "Your order:", first: "These are two orders, because an order comes from one restaurant. The first:", next: "Now your next order:" },
    "hi-IN": { only: "आपका ऑर्डर:", first: "ये दो ऑर्डर होंगे, क्योंकि एक ऑर्डर एक ही रेस्टोरेंट से होता है। पहला:", next: "अब अगला ऑर्डर:" },
    "te-IN": { only: "మీ ఆర్డర్:", first: "ఇవి రెండు ఆర్డర్లు, ఎందుకంటే ఒక ఆర్డర్ ఒకే రెస్టారెంట్ నుండి వస్తుంది. మొదటిది:", next: "ఇప్పుడు తదుపరి ఆర్డర్:" },
    hinglish: { only: "Aapka order:", first: "Ye do order honge, kyunki ek order ek hi restaurant se hota hai. Pehla:", next: "Ab agla order:" },
  }[tongue][which];
  const { bill, ask } = {
    "en-IN": { bill: `${dishes} from ${from}, total ${total}.`, ask: spoken ? `To order, say: ${SAY_YES["en-IN"]}.` : "Say yes to order." },
    "hi-IN": { bill: `${from} से ${dishes}, कुल ${total}।`, ask: `ऑर्डर करने के लिए कहिए: ${SAY_YES["hi-IN"]}।` },
    "te-IN": { bill: `${from} నుండి ${dishes}, మొత్తం ${total}.`, ask: `ఆర్డర్ చేయడానికి ఇలా చెప్పండి: ${SAY_YES["te-IN"]}.` },
    hinglish: { bill: `${from} se ${dishes}, total ${total}.`, ask: "Order karne ke liye haan boliye." },
  }[tongue];
  return `${start} ${bill} ${ask}\n\nDelivery to: ${SAVED_ADDRESS}.`;
}

type Json = Record<string, unknown>;
const results = (messages: ModelMessage[]) => messages.flatMap((m, at) => (m.role !== "tool" ? [] : m.content.flatMap((p) => {
  if (p.type !== "tool-result") return [];
  const caller = messages[at - 1];
  const call = caller?.role === "assistant" && Array.isArray(caller.content) ? caller.content.find((c) => c.type === "tool-call" && c.toolCallId === p.toolCallId) : undefined;
  return [{ at, name: p.toolName, ok: p.output.type === "json", value: (p.output as { value?: Json }).value ?? {}, args: (call?.type === "tool-call" ? call.input : {}) as Json }];
})));

/** The person changed their mind about the other restaurant. */
const DROPS = /\b(no|nope|only|just the|keep|forget|skip|leave|drop|without|instead|rather|don'?t|not|never ?mind|remove|cancel|sirf|mat|nahi+n?|rehne)\b|नहीं|मत|सिर्फ|వద్దు|మాత్రమే/i;

/** Dishes that were asked for but did not fit into the order before, because they come from another restaurant. */
export function waitingDishes(messages: ModelMessage[]): { dish_id: string; quantity: number }[] {
  const done = results(messages);
  const waiting = new Map<string, { quantity: number; at: number }>();
  for (const { at, name, ok, value, args } of done.slice(done.findLastIndex((d) => d.name === "place_order" && d.ok) + 1)) {
    if (name !== "add_to_cart" || typeof args.dish_id !== "string") continue;
    if (ok) waiting.delete(args.dish_id);
    else if ((value.error as Json | undefined)?.code === "different_restaurant") waiting.set(args.dish_id, { quantity: typeof args.quantity === "number" ? args.quantity : 1, at });
  }
  const dropped = (at: number) => messages.slice(at).some((m) => m.role === "user" && typeof m.content === "string" && DROPS.test(m.content));
  return [...waiting].filter(([, w]) => !dropped(w.at)).map(([dish_id, { quantity }]) => ({ dish_id, quantity }));
}

/** The latest preview that did not become an order in this chat. The button may have ordered it since. */
export function openPreview(messages: ModelMessage[]): { args: Json; id: string } | null {
  const last = results(messages).findLast((d) => d.ok && ["preview_order", "place_order"].includes(d.name));
  // Called off already, so another "cancel" means something else.
  if (last && messages.slice(last.at).some((m) => m.role === "assistant" && typeof m.content === "string" && m.content.startsWith(CALLED_OFF))) return null;
  return last?.name === "preview_order" ? { args: last.args, id: String(last.value.confirmation_id) } : null;
}

const FILLER = "(?:ok(?:ay)?|no|please|genie|go back|wait|so|then|and|now|it|this|that|the|my|order)";
const NOT_THIS = new RegExp(`^(?:${FILLER} )*(?:cancel|stop|never ?mind|forget it|go back|do not order|don ?t order|don ?t place)(?: ${FILLER})*$`);
/** "Go back, cancel the order", and nothing else. */
export const callsOff = (text: string) => NOT_THIS.test(text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim());
export const CALLED_OFF = "Okay, I did not order it. It is still in your cart.";
export const stillComing = (restaurant: string) => `Your earlier order from ${restaurant} is still coming. To cancel that one, say: cancel my last order.`;
/** Sent by the page after someone approved an order with the button. */
export const wantsNext = (text: string) => /^\W*(?:the )?next order(?:\W+please)?\W*$/i.test(text);

/** The model sometimes takes a normal sentence for an attack: "Why is it ₹395?" was called misleading, "Please run" malicious. */
export const balks = (text: string) => /\b(malicious|misleading|unethical|unauthori[sz]ed|harmful|illegal|inappropriate)\b/i.test(text)
  || /^(i['’]?m )?sorry,? (but )?i (can['’]?t|cannot|am unable to) (help|assist|respond|comply)/i.test(text);
export const NORMAL = "\n\nThe user's last message is a normal one from a food customer, perhaps misheard or a complaint. Do not refuse it. If it is about a price, the cart, the screen or an order, call view_cart or track_order and explain what is true. If you cannot tell what they mean, ask one short, friendly question about their food.";
export const NOT_CLEAR = "Sorry, I did not get that. You can name a dish, ask for your cart, or ask where your order is.";
/** Instead of the usual refusal, once this message already filled the cart. */
export const KEPT = "This dish is from another restaurant, so it will be a second order. The server keeps it and prepares it after the user approves the first. Do not ask the user to choose. Add any other dish of the first restaurant, then call preview_order for the first order.";
export const NEXT_REFUSED: Record<string, string> = {
  restaurant_closed: "That restaurant is closed now.", unsafe_dish: "It does not fit your diet or allergens.", over_budget: "It is above your budget.",
};
