// The mistakes that real models made on 25 Dec 2026, with invented dishes and prices of the same shape.
import type { ModelMessage } from "ai";
import { expect, it } from "vitest";
import { checkAnswer, dishReader, factsFrom, findProblems, menuText, UNCHECKED, type ToolOutcome } from "./answer.ts";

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
function check(text: string, over: { asked?: string; messages?: ModelMessage[]; outcomes?: ToolOutcome[]; cutShort?: boolean; earlier?: Json } = {}) {
  const { asked = ASKED, messages = [tool("search_restaurants", SEARCH), user(asked), tool("get_menu", MENU)], outcomes = [outcome("get_menu", MENU)], cutShort = false, earlier } = over;
  return checkAnswer({ text, asked, cutShort, outcomes, readDishes: read, facts: factsFrom(messages, 60_000), earlier: earlier ?? null, readMenu: async (id) => ({ R1: MENU, R2: OTHER_MENU })[id]! });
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
  // Nobody asked for the menu, and nothing claims to be one.
  expect((await check(text, { asked: "What is good at Tandoor Lane 9?" })).text).toBe(text);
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
  expect(await wrong("preview_order", { ...cart, delivery_address: "Pune", delivery_minutes: 20, needs_extra_confirmation: false })).toContain("Press the Approve button to order.");
  expect(await wrong("track_order", { ...cart, restaurant: "Tandoor Lane 9", status: "OUT_FOR_DELIVERY", minutes_until_delivery: 5 })).toContain("is out for delivery.");
  expect(await wrong("search_restaurants", SEARCH)).toContain("Curry Point 4 (North Indian, rated 4.1), 2 of 7 dishes that match:");
  expect(await wrong("add_to_cart", { error: { code: "unsafe_dish" } }, false)).toBe(UNCHECKED);
  expect((await check("Kadai Paneer (Regular) is ₹99.", { asked: "and?", outcomes: [] })).text).toBe(UNCHECKED);
});

it("reads the menu again when an old one is listed later, and does not trust an answer that was cut short", async () => {
  expectWholeMenu((await check(table(DISHES.slice(0, 5)), { asked: "list them again", outcomes: [], earlier: MENU })).text);
  const cut = await check("Try the Dal Makhani at ₹190 or the", { asked: "What is good there?", cutShort: true });
  expect(cut.problems).toEqual(["cut_short"]);
  expectWholeMenu(cut.text);
});
