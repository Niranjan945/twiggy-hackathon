// Allergen claims that the data cannot support (TD-58).
import { ALLERGENS } from "@twiggy/core/policy";
import { expect, it } from "vitest";
import { saidUnlisted, sayListed } from "./wording.ts";

const CLAIM = /(?<!no listed .*)\b(gluten|dairy|soy|peanut|tree[ -]nut|nut|egg|shellfish|allergen)s?[\s-]*(free|safe)\b|\bfree (of|from) /i;

it("corrects what Nova wrote on 26 Dec 2026", () => {
  expect(sayListed("I found several Jain-friendly restaurants in Bengaluru. Here are some top options that are also gluten-free:"))
    .toBe("I found several Jain-friendly restaurants in Bengaluru. Here are some top options that are also shown with no listed gluten:");
});

it.each(ALLERGENS)("never lets %s be called absent, however it is written", (allergen) => {
  const word = allergen.replace("_", " ");
  const Word = word[0]!.toUpperCase() + word.slice(1);
  for (const w of [word, word.replace(" ", "-"), Word, word.toUpperCase()]) {
    for (const text of [`This is ${w}-free.`, `This is ${w} free!`, `This is ${w}\u2011free`, `This is **${w}-free**.`, `Idli, ₹90, ${w}-free`, `Here are ${w}-free options.`, `a 100% ${w}-free dish`, `It is free of ${w}.`, `It is completely free from ${w}.`, `It is ${w}-safe.`, `It is safe for your ${w} allergy.`, `It contains no ${w}.`, `It does not contain any ${w}.`, `They don't contain ${w}.`, `None of these contain ${w}.`, `Made without ${w}.`, `It has no ${w}`]) {
      const said = sayListed(text);
      expect(said, text).not.toMatch(CLAIM);
      expect(said, text).toMatch(new RegExp(`list(ed)? ${word}`));
      expect(sayListed(said), text).toBe(said);
    }
  }
  // Wording that the data supports stays as it is.
  for (const text of [`No listed ${word}.`, `It has no listed ${word}.`, `${Word} is not listed as an allergen.`, `It contains ${word}.`, `I can't promise that it is ${word}-free.`, `"No listed ${word}" does not mean ${word}-free.`, `It is not ${word}-free.`]) {
    expect(sayListed(text)).toBe(text);
  }
});

it.each([
  ["Gluten-free options:", "Options with no listed gluten:"],
  ["A gluten-free option is Idli.", "An option with no listed gluten is Idli."],
  ["an egg-free dish", "a dish with no listed egg"],
  ["I suggest the gluten-free Medu Vada.", "I suggest the no-listed-gluten Medu Vada."],
  ["dairy- and gluten-free snacks", "no-listed-dairy-or-gluten snacks"],
  ["It is dairy-free and nut-free.", "It is shown with no listed dairy and shown with no listed peanut or tree nut."],
  ["It is milk-free, wheat-free.", "It is shown with no listed dairy, no listed gluten."],
  ["All are vegetarian and contain no peanuts or dairy.", "All are vegetarian and have no listed dairy or peanut."],
  ["These dishes are allergen-free.", "These dishes are shown with no listed allergens from your profile."],
  ["It is safe for your allergies.", "It is shown with no listed allergens from your profile."],
  ["It is safe to eat.", "It is shown with no listed allergens from your profile."],
  ["Many dishes can be made gluten-free by avoiding wheat.", "Many dishes can be made with no listed gluten by avoiding wheat."],
  ["Then I can add a safe option to your cart.", "Then I can add an option with no listed allergens from your profile to your cart."],
  ["Not only gluten-free, but tasty", "Not only no listed gluten, but tasty"],
])("rewrites %j", (text, expected) => expect(sayListed(text)).toBe(expected));

it.each([
  "There is no egg curry in Pune.", "No allergens listed.", "Feel free to ask.", "There is no free delivery.", "I found no Peanut Chikki.",
  "The profile avoids peanut and dairy.", "Your order is safe with us.", "Add 2 eggs?", "- Idli: ₹90, contains dairy, 20 min", "यह डिश ₹90 की है।",
])("leaves %j alone", (text) => expect(sayListed(text)).toBe(text));

it("reads which allergens a text says are not listed", () => {
  expect(saidUnlisted("Idli has no listed gluten, and Dosa no listed dairy, egg or tree nut. The no-listed-soy-or-peanut Vada.")).toEqual(["gluten", "dairy", "tree_nut", "egg", "soy", "peanut"]);
  expect(saidUnlisted("It contains gluten.")).toEqual([]);
});
