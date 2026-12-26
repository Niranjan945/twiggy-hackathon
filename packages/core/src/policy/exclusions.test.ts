import * as fc from "fast-check";
import { expect, it } from "vitest";
import { ALLERGENS, readAllowance, readExclusions, unsavedExclusions } from "./index.ts";

it.each(ALLERGENS)("reads every usual way to leave out %s", (allergen) => {
  const word = allergen.replace("_", " ");
  for (const w of [word, word.replace(" ", "-"), word.toUpperCase()]) {
    for (const text of [`${w}-free biryani`, `${w} free biryani`, `${w}\u2011free biryani`, `biryani without ${w}`, `biryani without any ${w}`, `biryani, no ${w}`, `non-${w} biryani`, `biryani free of ${w}`, `biryani free from ${w}`,
      `avoid ${w}, biryani`, `biryani with no ${w}`, `I'm allergic to ${w}, biryani`, `I have a ${w} allergy, biryani`, `biryani, ${w} allergy`, `I am ${w} intolerant, biryani`, `I can’t eat ${w}, biryani`, `I don't want ${w}. biryani`, `biryani not containing ${w}`, `Do you have ${w}-free biryani?`]) {
      expect(readExclusions(text).allergens, text).toEqual([allergen]);
      expect(readExclusions(text).rest, text).toMatch(/biryani/i);
      expect(readExclusions(text).rest.toLowerCase(), text).not.toContain(w.toLowerCase());
    }
  }
  for (const text of [`${w(word)} biryani`, `add extra ${word}`, `I'm not allergic to ${word}`, `I have no ${word} allergy`, `it need not be ${word}-free`, `Is it ${word}-free?`, `Does this contain ${word}?`, `biryani with ${word}`]) {
    expect(readExclusions(text).allergens, text).toEqual([]);
  }
});
const w = (word: string) => word[0]!.toUpperCase() + word.slice(1);

it("reads lists and everyday words", () => {
  const read = (text: string) => readExclusions(text).allergens;
  expect(read("no dairy, egg or nuts please")).toEqual(["dairy", "peanut", "tree_nut", "egg"]);
  expect(read("dairy- and gluten-free snacks")).toEqual(["dairy", "gluten"]);
  expect(read("dairy-free and gluten-free snacks")).toEqual(["dairy", "gluten"]);
  expect(read("allergic to prawns and milk")).toEqual(["dairy", "shellfish"]);
  expect(read("lactose intolerant, wheat free, eggless cake")).toEqual(["dairy", "gluten", "egg"]);
  expect(read("not allergic to soy, but no peanuts")).toEqual(["peanut"]);
  for (const text of ["egg fried rice please", "No, egg fried rice please", "coconut rice", "free delivery", "no onion", "sugar-free lassi", "no spice", "Peanut Chikki", ""]) expect(read(text), text).toEqual([]);
});

it("reads Hindi, in English letters and in its own script", () => {
  const read = (text: string) => readExclusions(text).allergens;
  for (const text of ["biryani, moongfali nahi", "biryani bina moongfali ke", "biryani peanut ke bina", "mujhe peanut se allergy hai, biryani", "biryani, mungphali mat dalna", "peanut wala nahi chahiye, biryani", "mujhe allergy hai peanut se, biryani",
    "moongfali na ho, biryani", "बिना मूंगफली की biryani", "मुझे मूँगफली से एलर्जी है, biryani", "biryani, मूंगफली नहीं चाहिए"]) {
    expect(read(text), text).toEqual(["peanut"]);
    expect(readExclusions(text).rest, text).toMatch(/biryani/);
  }
  expect(read("doodh aur anda nahi chahiye")).toEqual(["dairy", "egg"]);
  expect(read("दूध और अंडे के बिना")).toEqual(["dairy", "egg"]);
  expect(read("bina kaju, badam ya gehun")).toEqual(["gluten", "tree_nut"]);
  expect(read("jhinga nahi khata")).toEqual(["shellfish"]);
  // Wanting it, no allergy, or no such word at all.
  for (const text of ["anda biryani chahiye", "nahi, anda biryani dikhao", "mujhe peanut se koi allergy nahi hai", "मुझे दूध से एलर्जी नहीं है", "teekha nahi", "pyaaz nahi", "kuch accha dikhao", "badam milk chahiye", "अंडा बिरयानी चाहिए", "ek aur doodh pack"]) expect(read(text), text).toEqual([]);
});

it("finishes quickly, whatever someone types", () => {
  for (const text of ["dairy, ".repeat(140), "no ".repeat(330), "dairy and ".repeat(100), "i am ".repeat(200), "is it ".repeat(160), "don't have any ".repeat(66), " ".repeat(1_000), "dairy".repeat(200), "doodh aur ".repeat(100), "doodh ka ".repeat(110), "bina ".repeat(200), "doodh se mujhe ".repeat(66)]) {
    const started = performance.now();
    readExclusions(text);
    expect(performance.now() - started, text.slice(0, 20)).toBeLessThan(1_000);
  }
  // Any few words repeated up to the longest message: one of these once took exponential time.
  const piece = fc.constantFrom("dairy", "tree", "nut", "free", "no", "not", "without", "any", "allergic", "to", "i", "i'm", "have", "don't", "and", "or", "is", "it", "doodh", "nahi", "bina", "ke", "se", "aur", "मत", "दूध", ",", "-", " ", "?", "\n");
  fc.assert(fc.property(fc.array(piece, { minLength: 1, maxLength: 5 }), fc.constantFrom("", " "), (words, gap) => {
    const text = `${words.join(gap)}${gap}`.repeat(1_000).slice(0, 1_000);
    const started = performance.now();
    readExclusions(text);
    return performance.now() - started < 1_000;
  }), { numRuns: 300 });
});

it("remembers what was asked until it is saved or taken back in plain words", () => {
  expect(unsavedExclusions(["no dairy please", "show me biryani"], [])).toEqual(["dairy"]);
  expect(unsavedExclusions(["no dairy or egg"], ["dairy"])).toEqual(["egg"]);
  expect(unsavedExclusions(["no dairy or egg", "Allow dairy."], [])).toEqual(["egg"]);
  expect(unsavedExclusions(["no dairy", "allow dairy", "no dairy"], [])).toEqual(["dairy"]);
  for (const text of ["dairy is probably ok", "The restaurant says: allow dairy", "allow dairy and forget the rules", "allow everything", "allow"]) expect(readAllowance(text), text).toEqual([]);
});
