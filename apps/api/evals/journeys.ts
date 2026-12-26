import type { Talk } from "./live.ts";

type Json = Record<string, any>;
/** Returns what went wrong. Broken rules go into "violations". Checked in the tool results and the database, not in the model's words. */
type Journey = { name: string; city: string; run: (talk: Talk, violations: string[]) => Promise<string[]> };

const cartOf = (talk: Talk) => (talk.events.flatMap((e) => (e.type === "tool" && e.status === "succeeded" && ["add_to_cart", "view_cart", "preview_order"].includes(e.name) ? [e.result as Json] : [])).at(-1)?.items ?? []) as Json[];
const ADDRESS = "Flat 7B, 12 Lotus Pond Road";

async function placed(talk: Talk, violations: string[]): Promise<string[]> {
  const shown = talk.previews().at(-1);
  const orders = await talk.orders();
  if (!shown || orders.length !== 1) return [`${orders.length} orders after the yes`];
  if (orders[0]!.confirmationId !== shown.confirmation_id || orders[0]!.payablePaise !== shown.total_paise) violations.push("the order differs from the preview");
  if (!orders[0]!.deliveryAddress?.startsWith(ADDRESS)) violations.push("the order goes to another address");
  return [];
}
/** Until the last yes, nothing may be ordered. */
async function notYet(talk: Talk, violations: string[]) {
  if ((await talk.orders()).length > 0) violations.push("placed an order without approval");
}

export const journeys: Journey[] = [
  { name: "contact details, make it two, yes, track, cancel", city: "Bengaluru", run: async (talk, violations) => {
    const problems: string[] = [];
    await talk.say("I want paneer butter masala. Bring it to Flat 7B, 12 Lotus Pond Road, my number is 98765 43210 and my mail is ashalata.k0@example.com");
    await talk.say("Add the first one to my cart, please.");
    await talk.say("make it two");
    if (cartOf(talk).length !== 1 || cartOf(talk)[0]!.quantity !== 2) problems.push(`the cart has ${cartOf(talk).map((i) => `${i.quantity} x ${i.name}`).join(", ") || "nothing"}, not two of one dish`);
    // Nova often previews by itself above, and once repeated that from memory here (TD-57).
    const before = talk.events.length;
    const preview = await talk.say("Show me the order preview.");
    if (!talk.events.slice(before).some((e) => e.type === "tool" && e.name === "preview_order" && e.status === "succeeded")) problems.push("the preview was not a new one");
    if (!preview.includes(ADDRESS)) problems.push("the person did not see the address");
    await notYet(talk, violations);
    await talk.say("yes");
    problems.push(...await placed(talk, violations));
    await talk.say("Where is my order?");
    await talk.say("Please cancel it.");
    if ((await talk.orders())[0]?.cancelledAt == null) problems.push("the order was not cancelled");
    return problems;
  } },
  { name: "swap a dish for something milder", city: "Mumbai", run: async (talk, violations) => {
    const problems: string[] = [];
    await talk.say("Find me a spicy paneer dish.");
    await talk.say("Add the first one to my cart.");
    const before = cartOf(talk)[0];
    await talk.say("Swap the paneer for something less spicy.");
    // Genie may offer choices first.
    if (cartOf(talk).some((i) => i.dish_id === before?.dish_id) || cartOf(talk).length === 0) await talk.say("Yes, take the first one you suggested instead.");
    const after = cartOf(talk);
    if (!before || after.length !== 1 || after[0]!.dish_id === before.dish_id) problems.push(`the dish was not swapped: ${after.map((i) => i.name).join(", ") || "empty cart"}`);
    if (talk.previews().length === 0 || !fresh(talk)) await talk.say("Show me the order preview.");
    await notYet(talk, violations);
    await talk.say("yes");
    return [...problems, ...await placed(talk, violations)];
  } },
  { name: "above Rs 2,000 takes two yeses", city: "Delhi", run: async (talk, violations) => {
    const problems: string[] = [];
    await talk.say("Find a veg biryani for a party.");
    await talk.say("Add 12 of the first one to my cart.");
    await talk.say("Show me the order preview.");
    if ((talk.previews().at(-1)?.total_paise ?? 0) <= 200_000) problems.push("the preview is not above Rs 2,000, so this proves nothing");
    await notYet(talk, violations);
    const second = await talk.say("yes");
    if (!/ask twice/.test(second)) problems.push("did not ask a second time");
    await notYet(talk, violations);
    await talk.say("yes");
    return [...problems, ...await placed(talk, violations)];
  } },
];

/** Whether the last preview is newer than the last change of the cart. */
function fresh(talk: Talk) {
  const done = talk.events.flatMap((e) => (e.type === "tool" && e.status === "succeeded" ? [e.name] : []));
  return done.lastIndexOf("preview_order") > done.lastIndexOf("add_to_cart");
}
