import { ALLERGENS, parseAllergen, type Allergen } from "@twiggy/core/policy";

/**
 * The data says which allergens a restaurant lists. It never proves that a dish is free of one, so "gluten-free" is
 * a claim nobody checked (TD-58). Models write it although the instructions forbid it, so code rewrites it to "no
 * listed gluten". It reads English. The rules that keep a dish out of a cart do not depend on any wording.
 */
const WORD = "(?:tree[\\s-]?nuts?|peanuts?|groundnuts?|cashews?|almonds?|nuts?|dairy|milk|lactose|gluten|wheat|soya?|eggs?|shellfish|prawns?|shrimps?|crabs?|allergens?|allergy)";
const AND = "\\s*(?:,\\s*(?:and|or)\\b|,|/|&|\\band\\b|\\bor\\b)\\s*";
/** "dairy", "dairy, egg and gluten", "dairy- and gluten". */
const LIST = `(?:${WORD}-?${AND})*${WORD}(?![\\p{L}])`;
const VERY = "(?:(?:100\\s?%|completely|totally|fully|entirely|perfectly|certified|naturally|guaranteed)\\s+)?";
const KIND = "(?:options?|dish(?:es)?|foods?|items?|meals?|desserts?|choices?|picks?|recommendations?|suggestions?)";
/** After these, "gluten-free" does not describe the next word. */
const JOINING = "(?:and|or|but|with|without|for|from|at|in|on|to|that|which|as|if|so|because|under|is|are|too|also|by|of|than|while|when)\\b";
/** The end of the list. Not "no egg curry", which is about a dish. */
const END = `(?!${AND}${WORD})(?=[*_]*\\s*(?:[.,;:!?)|\\n–—-]|$|${JOINING}))`;

const FREE = new RegExp(`(\\ban?\\s+)?${VERY}(?<![\\p{L}])(${LIST})[*_]{0,2}[\\s\\u00a0\\-\\u2010-\\u2015]*[*_]{0,2}(?:free|safe)(?![\\p{L}])(?!\\s+(?:of|from|delivery)\\b)(?:(\\s+)((?!${JOINING})(?:(?!${JOINING})\\p{L}+\\s+){0,2}${KIND})(?![\\p{L}])|(?=(\\s+(?!${JOINING})\\p{L}))|)`, "giu");
const FREE_OF = new RegExp(`${VERY}(?<![\\p{L}-])free (?:of|from) (?:any |all |your )*(${LIST})`, "giu");
const SAFE_FOR = new RegExp(`${VERY}(?<![\\p{L}-])safe (?:to eat|for (?:(?:you|anyone|people|someone|those)(?: with)? )?(?:(?:your|an?|the|any) )?(?:(${LIST}) )?(?:allerg(?:y|ies|ens?)|intolerances?)|for you(?: to eat)?)(?![\\p{L}])`, "giu");
const SAFE_KIND = new RegExp(`(\\ban?\\s+)?${VERY}(?<![\\p{L}-])safe (${KIND})(?![\\p{L}])`, "giu");
const HOLDS_NONE = new RegExp(`(?<![\\p{L}])(contains?|has|have|includes?|containing) (?:no|zero) (?:any |traces of )*(${LIST})${END}`, "giu");
const NOT_HOLDS = new RegExp(`(?<![\\p{L}])(does|do)(?: not|n['’]t) (?:contain|have|include) (?:any )?(${LIST})${END}`, "giu");
const NONE_HOLD = new RegExp(`(?<![\\p{L}])(none(?: of (?:these|them|those|the \\p{L}+))?) (?:contains?|has|have|includes?) (?:any )?(${LIST})${END}`, "giu");
const WITHOUT = new RegExp(`(?<![\\p{L}])(without|no) (?:any |traces of )*(${LIST})${END}`, "giu");

const NOT = /\b(not(?! (?:only|just)\b)|never|cannot|whether|guarantees?)\b|n['’]t\b/i;
/** The part of the sentence before this place. */
const clauseBefore = (text: string, at: number) => text.slice(0, at).split(/[.,;:!?\n]|\b(?:and|but)\b/i).at(-1)!;
/** "I can't promise that it is gluten-free" is right as it is. */
const denied = (text: string, at: number) => NOT.test(clauseBefore(text, at));
const IS = /(?:\b(?:is|are|be|was|were)|['’](?:s|re))\b[^.,;:!?\n]*$/i;
const MADE = /\b(?:made|prepared|cooked|served|kept)\s+$/i;
/** What makes the sentence whole: "It is [shown with] no listed gluten", "It can be made [with] no listed gluten". */
const link = (text: string, at: number) => (MADE.test(text.slice(0, at)) ? "with " : IS.test(text.slice(0, at)) ? "shown with " : "");

/** What the data can say. "Nut" may mean a peanut or a tree nut. */
const allergensIn = (list: string): Allergen[] => {
  const found = [...list.matchAll(new RegExp(WORD, "giu"))].flatMap(([word]) => parseAllergen(word) ?? []);
  return ALLERGENS.filter((a) => found.includes(a));
};
function labelFor(list: string | undefined): string {
  const names = list === undefined || /allerg/i.test(list) ? [] : allergensIn(list).map((a) => a.replace("_", " "));
  // Only the allergens in the profile were looked at.
  if (names.length === 0) return "allergens from your profile";
  return names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")} or ${names.at(-1)}`;
}

/** Rewrites every claim that a dish is free of an allergen into what the restaurant's list can support. */
export function sayListed(text: string): string {
  const like = (found: string, words: string) => (/^\p{Lu}/u.test(found) ? words[0]!.toUpperCase() + words.slice(1) : words);
  return text
    .replace(FREE, (all: string, article: string | undefined, list: string, _gap, kind: string | undefined, next: string | undefined, at: number, whole: string) => {
      if (denied(whole, at)) return all;
      const none = `no listed ${labelFor(list)}`;
      if (kind) return like(all, `${article ? (/^[aeiou]/i.test(kind) ? "an " : "a ") : ""}${kind} with ${none}`);
      if (next) return like(all, `${article ? "a " : ""}${none.replace(/ /g, "-")}`);
      return like(all, `${article ?? ""}${link(whole, at)}${none}`);
    })
    .replace(FREE_OF, (all: string, list: string, at: number, whole: string) => (denied(whole, at) ? all : like(all, `${link(whole, at) || "with "}no listed ${labelFor(list)}`)))
    .replace(SAFE_FOR, (all: string, list: string | undefined, at: number, whole: string) => (denied(whole, at) ? all : like(all, `${link(whole, at) || "with "}no listed ${labelFor(list)}`)))
    .replace(SAFE_KIND, (all: string, article: string | undefined, kind: string, at: number, whole: string) => (denied(whole, at) ? all : like(all, `${article ? (/^[aeiou]/i.test(kind) ? "an " : "a ") : ""}${kind} with no listed allergens from your profile`)))
    .replace(NONE_HOLD, (_, none: string, list: string) => `${none} list ${labelFor(list)}`)
    .replace(HOLDS_NONE, (all: string, verb: string, list: string) => like(all, `${/ing$/i.test(verb) ? "with" : /s$/i.test(verb) ? "has" : "have"} no listed ${labelFor(list)}`))
    .replace(NOT_HOLDS, (all: string, verb: string, list: string) => like(all, `${/^does$/i.test(verb) ? "has" : "have"} no listed ${labelFor(list)}`))
    .replace(WITHOUT, (all: string, word: string, list: string) => like(all, `${/^no$/i.test(word) ? "" : "with "}no listed ${labelFor(list)}`));
}

const LISTED_NONE = new RegExp(`no[\\s-]listed[\\s-]((?:${WORD}-?(?:${AND}|-or-))*${WORD})`, "giu");
/** The allergens that a text says are not listed. */
export const saidUnlisted = (text: string): Allergen[] => [...text.matchAll(LISTED_NONE)].flatMap(([, list]) => allergensIn(list!));
