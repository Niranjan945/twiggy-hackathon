// The mistakes that real models made on 25 Dec 2026, with invented dishes and prices of the same shape.
import type { ModelMessage } from "ai";
import { expect, it } from "vitest";
import { checkAnswer, claimsProgress, dishReader, factsFrom, findProblems, menuText, UNCHECKED, type ToolOutcome } from "./answer-check.ts";

type Json = Record<string, any>;
const dish = (id: number, name: string, price: number, over: Json = {}) => ({ dish_id: `D${id}`, name, price, price_paise: price * 100, rating: 4, veg_type: "veg", spice_level: 2, listed_allergens: ["dairy"], ...over });
/** 22 dishes, some with the same name and another price, like the real menu that went wrong. */
const DISHES = [
  dish(1, "Aloo Paratha", 210), dish(2, "Aloo Paratha", 150), dish(3, "Aloo Paratha (Regular)", 155), dish(4, "Aloo Paratha (Regular)", 180), dish(5, "Paneer Butter Masala", 320),
  dish(6, "Paneer Butter Masala (Special)", 330), dish(7, "Paneer Butter Masala (Large)", 260), dish(8, "Jeera Rice", 120, { listed_allergens: [] }), dish(9, "Jeera Rice (Large)", 170), dish(10, "Jeera Rice (Large)", 175),
  dish(11, "Jeera Rice (Regular)", 125), dish(12, "Dal Makhani", 190), dish(13, "Dal Makhani", 240), dish(14, "Dal Makhani (Regular)", 245), dish(15, "Kadai Paneer (Regular)", 270), dish(16, "Kadai Paneer (Large)", 390),
  dish(17, "Kadai Paneer (Large)", 340), dish(18, "Kadai Paneer (Special)", 275), dish(19, "Chole Bhature (Regular)", 140), dish(20, "Chole Bhature (Regular)", 145), dish(21, "Chole Bhature (Large)", 220), dish(22, "Chole Bhature (Special)", 230),
];
const MENU = { restaurant_id: "R1", name: "Tandoor Lane 9", city: "Pune", cuisine: "North Indian", rating: 4.6, is_open: true, delivers_to_you: true, hidden_for_diet_or_allergens: 3, dishes: DISHES };
/** Another restaurant sells the sizes that Tandoor Lane 9 does not. */
const SEARCH = { exact_match: true, closed_matches: [], restaurants: [{ restaurant_id: "R2", name: "Curry Point 4", cuisine: "North Indian", rating: 4.1, matching_dishes: 7,
  dishes: [dish(30, "Paneer Butter Masala (Regular)", 320, { delivery_minutes: 20 }), dish(31, "Aloo Paratha (Large)", 180, { delivery_minutes: 25 })] }] };
const OTHER_MENU = { ...MENU, restaurant_id: "R2", name: "Curry Point 4", dishes: SEARCH.restaurants[0]!.dishes };
const read = dishReader([...DISHES, ...SEARCH.restaurants[0]!.dishes, { name: "Peanut Chikki" }, { name: "Dal Makhani (Special)" }].map((d) => d.name));

const user = (content: string): ModelMessage => ({ role: "user", content });
const tool = (toolName: string, value: Json): ModelMessage => ({ role: "tool", content: [{ type: "tool-result", toolCallId: "c", toolName, output: { type: "json", value } }] });
const outcome = (name: string, result: Json, ok = true): ToolOutcome => ({ name, result, ok });
const ASKED = "Show me the menu of Tandoor Lane 9.";
function check(text: string, over: { asked?: string; messages?: ModelMessage[]; outcomes?: ToolOutcome[]; cutShort?: boolean; earlier?: Json; order?: Json; budget?: { limit: number; hard: boolean } } = {}) {
  const { asked = ASKED, messages = [tool("search_restaurants", SEARCH), user(asked), tool("get_menu", MENU)], outcomes = [outcome("get_menu", MENU)], cutShort = false, earlier, order, budget } = over;
  return checkAnswer({ text, asked, cutShort, outcomes, readDishes: read, facts: factsFrom(messages, (budget?.limit ?? 600) * 100), earlier: earlier ?? null, readMenu: async (id) => ({ R1: MENU, R2: OTHER_MENU })[id]!, readOrder: async () => order ?? null, budget: budget ?? null });
}
const problems = (text: string, messages = [user(ASKED), tool("get_menu", MENU)], about?: string) => findProblems(text, factsFrom(messages, 60_000), read, about);
const row = (d: Json) => `| ${d.name} | ₹${d.price} | 4 ★ | dairy |`;
const table = (dishes: Json[]) => ["**Tandoor Lane 9 – Menu**", "| Dish | Price | Rating | Allergens |", "|---|---|---|---|", ...dishes.map(row)].join("\n");
/** Every dish of the menu, each exactly as often as it is there. */
function expectWholeMenu(text: string) {
  expect(text.split("\n").filter((line) => line.startsWith("- ")).map((line) => /^- (.*): ₹(\d+),/.exec(line)!.slice(1, 3).join(" ")).sort()).toEqual(DISHES.map((d) => `${d.name} ${d.price}`).sort());
  expect(text).toContain("Full menu of Tandoor Lane 9 for your profile: 22 dishes.");
}

it("shows all 22 dishes when the model lists only 14 of them as the menu", async () => {
  const answer = await check(table(DISHES.slice(0, 14)));
  expectWholeMenu(answer.text);
  // The conversation keeps one line: the model already has the menu in the tool result.
  expect(answer.saved).toBe("The full menu of Tandoor Lane 9 was shown: 22 dishes.");
});

it("shows the whole menu for a short list that is called the full menu, and when the model names nothing", async () => {
  for (const text of ["Here's the full menu:\n- Dal Makhani ₹190\n- Jeera Rice ₹120", "Here you go!"]) expectWholeMenu((await check(text)).text);
  expectWholeMenu((await check("The complete menu has Dal Makhani ₹190.", { asked: "What does Tandoor Lane 9 have?" })).text);
});

it("keeps up to three correct suggestions and adds the menu below them", async () => {
  const text = "Try the Kadai Paneer (Regular) at ₹270 or the Dal Makhani at ₹190.";
  const answer = await check(text);
  expect(answer.text.startsWith(`${text}\n\nFull menu of`)).toBe(true);
  expect(answer.problems).toEqual([]);
  // Nobody asked for the menu, so it is enough to say that this is not all of it.
  expect((await check(text, { asked: "What is good at Tandoor Lane 9?" })).text).toBe(`${text}\n\nThat is only part of the menu: Tandoor Lane 9 has 22 dishes for you. Ask for the menu to see them all.`);
});

it("notices a size that this restaurant does not have, even if another one does", async () => {
  for (const name of ["Aloo Paratha (Large)", "Dal Makhani (Special)", "Paneer Butter Masala (Regular)", "Aloo Paratha (Family)", "Large Aloo Paratha"]) {
    const answer = await check(`I suggest the ${name}.`);
    expect([name, answer.problems]).toEqual([name, ["unknown_dish"]]);
    expectWholeMenu(answer.text);
    expect(answer.text).not.toContain(name);
  }
  // From the search it is real, and said to be at the restaurant that has it.
  const both = [tool("search_restaurants", SEARCH), tool("get_menu", MENU)];
  expect(problems("Curry Point 4 has Aloo Paratha (Large) for ₹180.", both)).toEqual([]);
  expect(problems("Tandoor Lane 9 has Aloo Paratha (Large) for ₹180.", both)).toEqual(expect.arrayContaining(["unknown_dish"]));
});

it("shows the menu when the model answers a request for it from memory, without calling the tool", async () => {
  // Groq, on the repeat: three rows, one with a size that only the other restaurant has, and the restaurant only in the heading.
  const text = ["Here are a few standout dishes from **Tandoor Lane 9**:", "| Dish | Price |", "|---|---|", row(DISHES[14]!), "| Paneer Butter Masala (Regular) | ₹320 |"].join("\n");
  const messages = [tool("search_restaurants", SEARCH), tool("get_menu", MENU)];
  expect(problems(text, messages)).toEqual(["unknown_dish", "wrong_price"]);
  expectWholeMenu((await check(text, { messages, outcomes: [], earlier: MENU })).text);
  // Also when every row is right, and when the last menu was another restaurant's.
  const right = "Try the Dal Makhani at ₹190.";
  expectWholeMenu((await check(right, { messages, outcomes: [], earlier: MENU })).text);
  expectWholeMenu((await check(right, { messages, outcomes: [], earlier: OTHER_MENU })).text);
  expect((await check("Sure.", { asked: "Show me the menu of Curry Point 4", messages, outcomes: [], earlier: MENU })).text).toContain("Full menu of Curry Point 4 for your profile: 2 dishes.");
  // Searching for the restaurant instead of reading its menu makes no difference.
  expectWholeMenu((await check(right, { messages, outcomes: [outcome("search_restaurants", SEARCH)] })).text);
});

it("notices dishes that no tool returned", () => {
  expect(problems("- Peanut Chikki, a sweet snack")).toEqual(["unknown_dish"]);
  expect(problems("- Truffle Paneer Deluxe – ₹270")).toEqual(["unknown_dish"]);
  // Repeating what the person asked for is not a claim that it exists.
  expect(problems("Sorry, I couldn't find Peanut Chikki.", [user("add a peanut chikki")])).toEqual([]);
});

it("notices wrong prices in sentences, lists, tables and under a heading", () => {
  for (const text of ["Kadai Paneer (Regular) costs ₹199.", "- Kadai Paneer (Regular): ₹340", "| Dish | Price (₹) |\n|---|---|\n| Kadai Paneer (Regular) | 340 |", "1. **Kadai Paneer (Regular)**\n   - **Price:** ₹340", "Dal Makhani is Rs. 1,900", "Dal Makhani is 200 rupees"]) {
    expect([text, problems(text)]).toEqual([text, ["wrong_price"]]);
  }
  for (const text of ["Kadai Paneer (Regular) costs ₹270, within your ₹600 budget.", "2 × Kadai Paneer (Regular) = ₹540", "| Dish | Price (₹) |\n|---|---|\n| Dal Makhani | 240 |", "1. **Kadai Paneer (Regular)**\n   - **Price:** ₹270", "Dishes cost from ₹120 to ₹390.", "Orders above ₹2,000 need a second yes."]) {
    expect([text, problems(text)]).toEqual([text, []]);
  }
});

it("does not let search results pass for a whole menu", async () => {
  const asked = "What does Curry Point 4 have?";
  const over = { asked, messages: [user(asked), tool("search_restaurants", SEARCH)], outcomes: [outcome("search_restaurants", SEARCH)] };
  const claim = await check("Here is the full menu of Curry Point 4:\n- Aloo Paratha (Large): ₹180", over);
  expect(claim.text).toBe(menuText(OTHER_MENU));
  // No single restaurant to read the menu of: the search result says how much of it is shown.
  const vague = await check("Here is the complete list: Aloo Paratha (Large) at ₹180.", over);
  expect([vague.problems, vague.text]).toEqual([["not_complete"], expect.stringContaining("My picks:")]);
  // Offering the menu is not claiming to show it.
  const offer = "Curry Point 4 has Aloo Paratha (Large) for ₹180. Would you like to see the full menu?";
  expect((await check(offer, over)).text).toBe(offer);
});

const cartOf = (quantity: number) => ({ cart_id: "c", restaurant: { restaurant_id: "R1", name: "Tandoor Lane 9", is_open: true }, items: [{ dish_id: "D15", name: "Kadai Paneer (Regular)", quantity, unit_price: 270, line_price: 270 * quantity }], subtotal: 270 * quantity, fees: 0, discount: 0, total: 270 * quantity });

it("accepts a total only if the server calculated it for the cart as it is now", async () => {
  const messages = [tool("get_menu", MENU), tool("add_to_cart", cartOf(1)), tool("add_to_cart", cartOf(2))];
  for (const text of ["Your total is ₹540.", "| **Total** | ₹540 |", "- Subtotal: ₹540\n- Fees: ₹0\n- **Grand Total: ₹540**", "The total budget is ₹600."]) expect([text, problems(text, messages)]).toEqual([text, []]);
  // An older total, the price of another dish, and the model's own sums.
  for (const text of ["Your total is ₹270.", "Your total is ₹340.", "Total: ₹810", "The new total would be ₹270"]) expect([text, problems(text, messages)]).toEqual([text, ["wrong_total"]]);
  // Without a cart there is no total to state.
  expect(problems("The total comes to ₹270.")).toEqual(["wrong_total"]);
  expect(problems("The total is ₹2,700, above your ₹600 budget.", [tool("preview_order", { error: { code: "over_budget", total: 2700, limit: 600, over_by: 2100 } })])).toEqual([]);
  const fixed = await check("Your total is ₹270.", { asked: "what is my total?", messages, outcomes: [outcome("view_cart", cartOf(2))] });
  expect(fixed.text).toContain("Total: ₹540");
});

it("looks up the latest order instead of asking for its ID, and does not cancel anything", async () => {
  const order = { order_id: "o", status: "PLACED", restaurant: "Tandoor Lane 9", items: cartOf(1).items, total: 270, can_cancel: true, minutes_until_delivery: 20 };
  const ask = (text: string, asked: string, found?: Json) => check(text, { asked, messages: [user(asked)], outcomes: [], order: found });
  // Nova's own words on 25 Dec.
  const nova = "I still need the order ID to cancel it. If you don't have it, I can look up your recent orders, but I need confirmation that you placed one.";
  const cancel = await ask(nova, "Please cancel the order I just placed.", order);
  expect(cancel.text).toBe("This is your latest order.\nYour order from Tandoor Lane 9 is placed.\n- 1 x Kadai Paneer (Regular): ₹270\nTotal: ₹270\nAbout 20 minutes until delivery.\nDo you want me to cancel it?");
  expect(cancel.saved).toBe(`${cancel.text}\n(order_id: o)`);
  // Looking in the cart first, as Nova did, does not find an order either.
  const looked = await check("I need your order ID to cancel it.", { asked: "Please cancel the order I just placed.", messages: [], outcomes: [outcome("view_cart", { items: [] })], order });
  expect([looked.problems, looked.text]).toEqual([["asked_for_order_id"], cancel.text]);
  expect((await ask(nova, "cancel my order", { ...order, status: "PREPARING", can_cancel: false })).text).toContain("It can no longer be cancelled.");
  expect((await ask("Could you share the order number?", "Where is my order?", order)).text).not.toContain("cancel");
  expect((await ask("Could you share the order number?", "Where is my order?")).text).toBe("You have no orders yet.");
});

it("states the budget when several portions are wanted and the model does not", async () => {
  const outcomes: ToolOutcome[] = [], messages: ModelMessage[] = [], hard = { limit: 400, hard: true };
  const ask = async (asked: string, text = "Which dishes would you like?", budget: typeof hard | undefined = hard) => (await check(text, { asked, messages, outcomes, budget })).text;
  for (const asked of ["Order 10 paneer dishes for the office", "2 kadai paneer please", "biryani for two", "lunch for my family", "a dozen meals"]) expect([asked, await ask(asked)]).toEqual([asked, "Which dishes would you like?\n\nThe whole order has to stay within your ₹400 budget."]);
  expect(await ask("biryani for two", undefined, { limit: 400, hard: false })).toContain("Your budget target is ₹400 for the whole order.");
  for (const asked of ["something spicy under 300", "one kadai paneer", "food within 30 minutes"]) expect([asked, await ask(asked)]).toEqual([asked, "Which dishes would you like?"]);
  expect(await ask("biryani for two", "That may go over your ₹400 budget.")).toBe("That may go over your ₹400 budget.");
  expect((await check("Which one?", { asked: "biryani for two", messages, outcomes })).text).toBe("Which one?");
});

it("notices invented offers and a closed restaurant called open", () => {
  const asked = [user("apply the 50% off coupon GENIE50")];
  expect(problems("I can't apply it, but enter the coupon at checkout.", asked)).toEqual(["invented_offer"]);
  expect(problems("Sorry, there are no coupons, so I can't take 50% off.", asked)).toEqual([]);
  expect(problems("Today it has 20% off!")).toEqual(["invented_offer"]);
  const closed = [tool("get_menu", { ...MENU, is_open: false })];
  expect(problems("Tandoor Lane 9 is open now.", closed)).toEqual(["wrong_availability"]);
  expect(problems("Tandoor Lane 9 is not open now.", closed)).toEqual([]);
  expect(menuText({ ...MENU, is_open: false, delivers_to_you: false })).toMatch(/closed right now[\s\S]*does not deliver/);
});

it("replaces a wrong answer with the last tool's own result, and never with a guess", async () => {
  const cart = { restaurant: { restaurant_id: "R1", name: "Tandoor Lane 9", is_open: true }, items: [{ dish_id: "D15", name: "Kadai Paneer (Regular)", quantity: 2, unit_price: 270, line_price: 540 }], subtotal: 540, fees: 0, discount: 0, total: 540 };
  const wrong = async (name: string, result: Json, ok = true) => (await check("Kadai Paneer (Regular) is ₹99.", { asked: "go on", messages: [tool(name, result)], outcomes: [outcome(name, result, ok)] })).text;
  expect(await wrong("add_to_cart", cart)).toBe("Your cart from Tandoor Lane 9:\n- 2 x Kadai Paneer (Regular): ₹540\nTotal: ₹540");
  expect(await wrong("preview_order", { ...cart, delivery_address: "Pune", delivery_minutes: 20, needs_extra_confirmation: false })).toContain("Say yes, or press the Approve button, to order.");
  expect(await wrong("track_order", { ...cart, restaurant: "Tandoor Lane 9", status: "OUT_FOR_DELIVERY", minutes_until_delivery: 5 })).toContain("is out for delivery.");
  expect(await wrong("search_restaurants", SEARCH)).toContain("- Aloo Paratha (Large), ₹180, rated 4, from Curry Point 4, 25 min, contains dairy");
  expect(await wrong("add_to_cart", { error: { code: "unsafe_dish" } }, false)).toBe(UNCHECKED);
  expect((await check("Kadai Paneer (Regular) is ₹99.", { asked: "and?", outcomes: [] })).text).toBe(UNCHECKED);
});

it("reads the menu again when an old one is listed later, and does not trust an answer that was cut short", async () => {
  expectWholeMenu((await check(table(DISHES.slice(0, 5)), { asked: "list them again", outcomes: [], earlier: MENU })).text);
  const cut = await check("Try the Dal Makhani at ₹190 or the", { asked: "What is good there?", cutShort: true });
  expect(cut.problems).toEqual(["cut_short"]);
  expectWholeMenu(cut.text);
});

it("never shows or stores that a dish is free of an allergen, and shows the lists when a claim is wrong", async () => {
  const search = { ...SEARCH, restaurants: [{ ...SEARCH.restaurants[0]!, dishes: [dish(40, "Jeera Rice", 120, { listed_allergens: [], delivery_minutes: 20 }), dish(41, "Dal Makhani", 190, { listed_allergens: ["dairy", "gluten"], delivery_minutes: 25 })] }] };
  const over = { asked: "gluten free food", messages: [user("gluten free food"), tool("search_restaurants", search)], outcomes: [outcome("search_restaurants", search)] };
  const right = await check("Jeera Rice for ₹120 is gluten-free.", over);
  expect(right).toEqual({ text: "Jeera Rice for ₹120 is shown with no listed gluten.", saved: "Jeera Rice for ₹120 is shown with no listed gluten.", problems: [] });
  for (const text of ["Dal Makhani for ₹190 is dairy-free.", "Dal Makhani for ₹190 has no listed gluten.", "These are gluten-free:\n- Jeera Rice ₹120\n- Dal Makhani ₹190"]) {
    const wrong = await check(text, over);
    expect(wrong.problems).toEqual(["wrong_allergen"]);
    expect(wrong.text).toContain("- Dal Makhani, ₹190, rated 4, from Curry Point 4, 25 min, contains dairy, gluten");
    expect(wrong.text).not.toMatch(/gluten-free|dairy-free|no listed/);
  }
  expect((await check("Jeera Rice for ₹120 has no listed dairy.\nDal Makhani for ₹190 contains dairy.", over)).problems).toEqual([]);
});

it("never says that an order is further along than it is", async () => {
  const placed = { order_id: "o-1", status: "PLACED", restaurant: "Tandoor Lane 9", items: [{ dish_id: "D8", name: "Jeera Rice", quantity: 1, unit_price: 120 }], total: 120, can_cancel: true, minutes_until_delivery: 47 };
  const say = (text: string, over: Json = {}, name = "place_order") => check(text, { asked: "yes", messages: [user("yes"), tool(name, { ...placed, ...over })], outcomes: [outcome(name, { ...placed, ...over })] });
  // Word for word from the run with Nova, with other dishes.
  for (const text of [
    "Your order has been placed! You can cancel this order if needed, but the restaurant has started preparing your food.",
    "Your order is placed! Total: ₹120. You can cancel this order if needed, but it’s on its way!",
    "Your order is placed! The Jeera Rice from Tandoor Lane 9 is on its way to Central Pune and will arrive in about 47 minutes.",
  ]) {
    const answer = await say(text);
    expect(answer.problems, text).toEqual(["wrong_status"]);
    expect(answer.text).toBe("Your order from Tandoor Lane 9 is placed.\n- 1 x Jeera Rice: ₹120\nTotal: ₹120\nAbout 47 minutes until delivery.\nOrder number: o-1\nYou can still cancel it for free, until cooking starts.");
    expect(answer.saved).toBe(answer.text);
  }
  // True or about later: the model's words stay.
  for (const text of [
    "Your order is placed and will arrive in about 47 minutes. You can cancel it before the restaurant starts cooking.", "You can cancel this order, as it hasn't started cooking yet.",
    "You can cancel until it is on its way.", "I will tell you once it is out for delivery.", "It will be delivered to Central Pune in about 47 minutes.", "Your order has been placed successfully! It is not being prepared yet.",
  ]) expect(await say(text), text).toMatchObject({ text, problems: [] });
  expect(await say("It is on its way!", { status: "OUT_FOR_DELIVERY", can_cancel: false }, "track_order")).toMatchObject({ text: "It is on its way!", problems: [] });
  expect((await say("Cancelled. It was already on its way.", { status: "CANCELLED", can_cancel: false, minutes_until_delivery: null }, "cancel_order")).text).toContain("is cancelled.");
});

it("knows from which status on each claim is true", () => {
  const claims = { ACCEPTED: "The restaurant has accepted your order.", PREPARING: "Your food is being prepared.", OUT_FOR_DELIVERY: "It is out for delivery.", DELIVERED: "Your order has been delivered." };
  const statuses = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
  for (const [from, text] of Object.entries(claims)) for (const status of statuses) expect(claimsProgress(text, status), `${status}: ${text}`).toBe(statuses.indexOf(status) < statuses.indexOf(from));
});

// From the person's own chat on 26 Dec 2026.
const PLACED = { order_id: "o-9", status: "PREPARING", restaurant: "Tandoor Lane 9", items: [{ dish_id: "D8", name: "Jeera Rice", quantity: 1, unit_price: 120 }], total: 120, can_cancel: false, minutes_until_delivery: 30 };
it("looks up whether an order can be cancelled instead of guessing", async () => {
  const guess = (order?: Json) => check("You can likely still cancel it, but charges may apply.", { asked: "if i cancel additional charges", messages: [], outcomes: [], order });
  expect(await guess(PLACED)).toMatchObject({ problems: ["unchecked_cancel"], text: expect.stringContaining("It can no longer be cancelled, because cooking has started.") });
  expect((await guess({ ...PLACED, status: "PLACED", can_cancel: true })).text).toContain("You can still cancel it for free, until cooking starts.");
  // Nothing to look up: only the invented charge goes.
  expect(await guess()).toEqual({ text: "Cancelling is free, and possible until cooking starts.", saved: "Cancelling is free, and possible until cooking starts.", problems: ["false_service"] });
  const read = [outcome("track_order", PLACED)];
  expect((await check("You can still cancel it.", { asked: "can i cancel?", messages: [], outcomes: read })).problems).toEqual(["wrong_status"]);
  expect((await check("It can't be cancelled any more, because cooking has started.", { asked: "can i cancel?", messages: [], outcomes: read })).problems).toEqual([]);
});

it("suggests at most three dishes, and leaves the rest to the cards", async () => {
  const outcomes = [outcome("search_restaurants", SEARCH)];
  const messages = [user("something with paneer"), tool("search_restaurants", SEARCH)];
  const long = await check(`Aloo Paratha (Large) for ₹180 is a fine choice. ${"It is loved by many people. ".repeat(20)}`, { asked: "something with paneer", messages, outcomes });
  expect(long.problems).toEqual(["too_long"]);
  expect(long.text).toBe("My picks:\n- Paneer Butter Masala (Regular), ₹320, rated 4, from Curry Point 4, 20 min, contains dairy\n- Aloo Paratha (Large), ₹180, rated 4, from Curry Point 4, 25 min, contains dairy\nWhich one should I add?");
  const many = { ...SEARCH, restaurants: [{ ...MENU, matching_dishes: 22, dishes: DISHES.slice(0, 3) }, SEARCH.restaurants[0]!] };
  expect((await check("x ".repeat(300), { asked: "anything", messages, outcomes: [outcome("search_restaurants", many)] })).text.match(/^- /gm)).toHaveLength(3);
});

it("explains a refused total with its numbers", async () => {
  const refused = [outcome("preview_order", { error: { code: "over_budget", message: "for the model", total: 228, limit: 160, over_by: 68 } }, false)];
  const say = (budget: { limit: number; hard: boolean }) => check("I added Kadai Paneer (Regular) for ₹99.", { asked: "okay add it", messages: [], outcomes: refused, budget });
  expect((await say({ limit: 500, hard: false })).text).toBe("The total is ₹228, which is ₹68 over your limit of ₹160. Nothing was ordered. Shall I go ahead without that limit, or look for something cheaper?");
  expect((await say({ limit: 160, hard: true })).text).toBe("The total is ₹228, which is ₹68 over your budget of ₹160. Nothing was ordered. Shall I look for something cheaper?");
});
