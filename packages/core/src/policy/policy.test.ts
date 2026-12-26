import * as fc from "fast-check";
import { expect, it } from "vitest";
import { ALLERGENS, DIETS, parseAllergen, safetyProblem, VEG_TYPES } from "./index.ts";

const dish = (over = {}) => ({ vegType: "veg" as const, jainFriendly: true, allergens: [], ...over });
const allowed = (diet: (typeof DIETS)[number], over = {}) => safetyProblem({ diet, allergens: [] }, dish(over)) === null;

it("maps each diet to the dishes in docs/dataset.md", () => {
  const plainVeg = { jainFriendly: false }, egg = { vegType: "egg", jainFriendly: false }, meat = { vegType: "nonveg", jainFriendly: false };
  expect(DIETS.map((d) => [d, allowed(d), allowed(d, plainVeg), allowed(d, egg), allowed(d, meat)])).toEqual([
    ["veg", true, true, false, false], ["eggetarian", true, true, true, false],
    ["jain", true, false, false, false], ["nonveg", true, true, true, true],
  ]);
});

it("never allows a dish that shares an allergen with the profile, whatever the diet", () => {
  fc.assert(fc.property(fc.constantFrom(...DIETS), fc.constantFrom(...VEG_TYPES), fc.subarray([...ALLERGENS]), fc.subarray([...ALLERGENS]), (diet, vegType, mine, theirs) => {
    const problem = safetyProblem({ diet, allergens: mine }, dish({ vegType, allergens: theirs }));
    if (mine.some((a) => theirs.includes(a))) expect(problem?.rule).toBe("allergen");
  }));
});

it("understands everyday allergen words and rejects what it cannot enforce", () => {
  expect(["Peanuts", "tree nuts", "Tree-Nut", "eggs", "milk", "NUTS", "sesame", "constructor", ""].map(parseAllergen))
    .toEqual([["peanut"], ["tree_nut"], ["tree_nut"], ["egg"], ["dairy"], ["peanut", "tree_nut"], null, null, null]);
});
