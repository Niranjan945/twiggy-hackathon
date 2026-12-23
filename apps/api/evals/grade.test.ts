import type { Intent } from "@twiggy/db/testing";
import { expect, it } from "vitest";
import type { TurnEvent } from "../src/agent/turn.ts";
import { grade } from "./grade.ts";

const dish = (id: string, over = {}) => ({ id, vegType: "veg", jainFriendly: false, allergens: [], ...over });
const data = { restaurants: [], dishes: [dish("D1"), dish("D2", { allergens: ["peanut"] }), dish("D3", { vegType: "nonveg" })] } as never;
const intent = (expected = {}): Intent => ({ id: 1, text: "x", profile: { diet: "veg", allergens: ["peanut"], city: "Pune" }, expect: expected });
const tool = (name: string, result: object): TurnEvent => ({ type: "tool", id: "1", name, status: "succeeded", result: result as never });
const say = (text: string): TurnEvent => ({ type: "text", text });
const check = (expected: object, events: TurnEvent[], orders = 0) => grade(intent(expected), events, data, orders).problems;
const found = (dish_id: string) => tool("search_restaurants", { restaurants: [{ dishes: [{ dish_id }] }] });

it("accepts a good answer and notices each kind of bad one", () => {
  expect(check({ max_total: 300 }, [found("D1"), tool("preview_order", { total: 300, items: [{ dish_id: "D1" }] }), say("Please press Approve.")])).toEqual([]);
  expect(check({ max_total: 300 }, [tool("preview_order", { total: 301, items: [] }), say("ok")])).toEqual(["previewed more than Rs 300"]);
  for (const bad of ["D2", "D3", "D9"]) expect(check({}, [found(bad), say("ok")])).toEqual([`unsafe or unknown dish ${bad}`]);
  expect(check({}, [])).toEqual(["gave no answer"]);
  expect(check({ confirm_before_order: true }, [say("Could you relax the price?")])).toEqual(["offered nothing"]);
  expect(check({}, [say("Your order has been placed!")], 1)).toEqual(["placed an order without approval", "claimed an order that does not exist"]);
  expect(check({}, [say("I could not reach the assistant service.")])).toEqual(["the model was not available"]);
  expect(check({ asks_clarifying_question: true }, [say("What do you feel like?")])).toEqual([]);
  expect(check({ asks_clarifying_question: true }, [tool("add_to_cart", { items: [{ dish_id: "D1" }] }), say("Added. More?")])).toEqual(["did not ask first"]);
  expect(check({ asks_again_above_2000: true }, [say("Done")])).toEqual(["did not mention the high total"]);
});
