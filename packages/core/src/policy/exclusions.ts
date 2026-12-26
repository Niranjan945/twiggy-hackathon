import { ALLERGENS, parseAllergen, type Allergen } from "./index.ts";

/** Words for the allergens of the dataset, as a pattern. The same words that parseAllergen knows. */
export const ALLERGEN_WORD = "(?:tree[\\s_-]?nuts?|peanuts?|groundnuts?|cashews?|almonds?|nuts?|dairy|milk|lactose|gluten|wheat|soya?|eggs?|shellfish|prawns?|shrimps?|crabs?"
  + "|doodh|dudh|dahi|m(?:oo|ou|o|u)ng(?:f|ph|p)ali|kaju|badaa?m|akhrot|pista|and(?:a|e|aa|ey)|gehu|gehun|gehoon|jh(?:i|ee)nga|kekda"
  + "|दूध|दही|मू[ंँ]गफली|काजू|बादाम|अखरोट|पिस्ता|अ(?:ं|ण्)ड(?:ा|े)|गेहू[ंँ]|झींगा|केकड़ा)";
const AND = "\\s*(?:,\\s*(?:and|or)\\b|,|/|&|\\b(?:and|or|aur|ya)\\b|(?<![\\p{L}])(?:और|या)(?![\\p{L}\\p{M}]))\\s*";
// Spaces may be matched in one way only: two ways for each word would take exponential time on a long list.
const LIST = `(?<![\\p{L}])(?:${ALLERGEN_WORD}(?:[\\s-]*free|-)?${AND})*${ALLERGEN_WORD}(?![\\p{L}])`;
const REACTION = "(?:allerg(?:y|ies|ic)|intoleran(?:t|ce|ces))";
const NOT = "(?:not|never|no longer|cannot|\\p{L}+n't)";
/** Hindi, in English letters or its own script: the "no" comes after the food, as in "doodh nahi chahiye". */
const NAHI = "(?:nahi|nahin|nahee|nai|nhi|mat|नहीं|नही|मत|(?:na|ना|न)\\s+(?:ho|hon|daa?le?n?a?|डालना|हो))(?![\\p{L}\\p{M}])";
const BINA = "(?:bina|binaa|bagair|baghair|बिना|बगैर)";
const PROBLEM = "(?:allerg(?:y|ic)|al+erg[iy]|elergy|parhe[zj]|dikkat|problem|एलर्जी|अलर्जी|ऐलर्जी|परहेज|परहेज़|दिक्कत)";
const pattern = (source: string) => new RegExp(source, "giu");

/** Says that there is no such rule, or only asks about a dish. */
const NOT_A_RULE = [
  pattern(`(?<![\\p{L}])${NOT}\\s+(?:\\p{L}+\\s+)?(?:allergic|intolerant)(?:\\s+to\\s+(?:any\\s+)?${LIST})?`),
  pattern(`(?<![\\p{L}])(?:no|without|${NOT}\\s+have)\\s+(?:an?\\s+|any\\s+|known\\s+)*${LIST}[\\s-]*${REACTION}`),
  pattern(`(?<![\\p{L}])${NOT}\\s+(?:(?:need|want|have|to|be|necessarily|only|a|any)\\s+)*${LIST}[\\s-]*free(?![\\p{L}])`),
  pattern(`${LIST}\\s+(?:se|ki|ka|से|की|का)\\s+(?:(?:mujhe|koi|bhi|मुझे|कोई|भी)\\s+)*${PROBLEM}\\s+(?:bhi\\s+|भी\\s+)?${NAHI}`),
  pattern("(?<=^|[.!?,;\\n]\\s*|\\band\\s+)(?:is|are|does|do|was)\\s+(?:it|this|that|they|these|those|any of|the)\\b[^?.!\\n]*\\?"),
];
const EXCLUDES = [
  pattern(`${LIST}[\\s-]*free(?![\\p{L}])(?!\\s+(?:delivery|of charge))`),
  pattern("(?<![\\p{L}])eggless(?![\\p{L}])"),
  pattern(`(?<![\\p{L}])free (?:of|from) (?:any |all )?${LIST}`),
  pattern(`(?<![\\p{L}])(?:without|no|non|zero|avoid|avoiding|exclude|excluding|except|minus|omit|leave out)[\\s-]+(?:(?:any|the|all|added|traces of|containing)\\s+)*${LIST}`),
  pattern(`(?<![\\p{L}])(?:not|nothing|none)\\s+(?:with|containing|having|that (?:has|have|contains?))\\s+(?:any\\s+)?${LIST}`),
  pattern(`(?<![\\p{L}])(?:(?:i'm|i am|im|i have|i've|with|have|has)\\s+)?(?:an?\\s+)?(?:allergic|allergy|allergies|intolerant|intolerance|sensitive)\\s*(?::|to|for|is|are)?\\s*${LIST}`),
  pattern(`(?:(?<![\\p{L}])(?:i'm|i am|im|i have|i've|with|have|has)\\s+)?(?:(?<![\\p{L}])an?\\s+)?${LIST}[\\s-]*${REACTION}`),
  pattern(`(?<![\\p{L}])(?:i\\s+)?${NOT}\\s+(?:\\p{L}+\\s+)?(?:eat|have|take|tolerate|want|like|include|contain|add|use|consume|put)\\s+(?:any\\s+)?${LIST}`),
  pattern(`(?<![\\p{L}\\p{M}])${BINA}\\s+(?:(?:kisi|kisee|किसी)\\s+)?${LIST}`),
  pattern(`${LIST}\\s+(?:ke|k|के)\\s+${BINA}(?![\\p{L}\\p{M}])`),
  pattern(`${LIST}\\s+(?:(?:wala|wali|wale|ka|ki|ke|bhi|bilkul|kuch|वाला|वाली|वाले|का|की|के|भी|बिल्कुल|कुछ)\\s+)*${NAHI}`),
  pattern(`${LIST}\\s+(?:se|ki|ka|से|की|का)\\s+(?:(?:mujhe|bahut|मुझे|बहुत)\\s+)*${PROBLEM}(?![\\p{L}\\p{M}])`),
  pattern(`(?<![\\p{L}\\p{M}])${PROBLEM}\\s+(?:hai|है)\\s+(?:(?:mujhe|मुझे)\\s+)?${LIST}`),
];
const ALLOWS = new RegExp(`^\\s*(?:please\\s+)?allow\\s+(${LIST})[\\s.!]*$`, "iu");

const tidy = (text: string) => text.normalize("NFKC").replace(/[\u2018\u2019]/g, "'").replace(/[\u2010-\u2015]/g, "-").replace(/[*_`]/g, " ");
const named = (text: string): Allergen[] => {
  const found = [...text.matchAll(pattern(`(?<![\\p{L}])${ALLERGEN_WORD}(?![\\p{L}])`))].flatMap(([word]) => parseAllergen(word) ?? []);
  return ALLERGENS.filter((a) => found.includes(a));
};

/**
 * The allergens that a text asks to leave out ("gluten-free", "no peanuts", "I'm allergic to soy"), and the text without
 * those words. Reads English and Hindi, also in English letters ("doodh nahi", TD-69). When in doubt it finds too many: asking once more is better than missing an allergy.
 */
export function readExclusions(text: string): { allergens: Allergen[]; rest: string } {
  const found = new Set<Allergen>();
  let rest = tidy(text);
  for (const each of NOT_A_RULE) rest = rest.replace(each, " ; ");
  for (const each of EXCLUDES) rest = rest.replace(each, (words) => {
    for (const a of /^eggless$/i.test(words) ? ["egg" as const] : named(words)) found.add(a);
    return " ; ";
  });
  return { allergens: ALLERGENS.filter((a) => found.has(a)), rest: rest.replace(/\s*;\s*/g, " ").trim() };
}

/** The allergens in a message that is nothing but "allow dairy". */
export const readAllowance = (text: string): Allergen[] => named(ALLOWS.exec(tidy(text))?.[1] ?? "");

/** The exclusions a person asked for, message by message, that their saved profile does not enforce. */
export function unsavedExclusions(messages: readonly string[], saved: readonly Allergen[]): Allergen[] {
  const asked = new Set<Allergen>();
  for (const message of messages) {
    for (const a of readExclusions(message).allergens) asked.add(a);
    for (const a of readAllowance(message)) asked.delete(a);
  }
  return ALLERGENS.filter((a) => asked.has(a) && !saved.includes(a));
}
