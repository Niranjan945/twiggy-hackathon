/** Food safety rules. Hard limits: ranking, savings and model output never override them. */

export const DIETS = ["veg", "eggetarian", "jain", "nonveg"] as const;
export type Diet = (typeof DIETS)[number];
export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export type VegType = (typeof VEG_TYPES)[number];
export const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"] as const;
export type Allergen = (typeof ALLERGENS)[number];

export type DishFacts = { vegType: VegType; jainFriendly: boolean; allergens: readonly Allergen[] };
export type SafetyProfile = { diet: Diet; allergens: readonly Allergen[] };

const DIET_ALLOWS: Record<Diet, (dish: DishFacts) => boolean> = {
  veg: (d) => d.vegType === "veg",
  eggetarian: (d) => d.vegType !== "nonveg",
  jain: (d) => d.jainFriendly,
  nonveg: () => true,
};

export type SafetyProblem = { rule: "diet"; diet: Diet } | { rule: "allergen"; allergens: Allergen[] };

/** Returns null when the dish is allowed. "Allowed" means no listed conflict, never "allergen-free". */
export function safetyProblem(profile: SafetyProfile, dish: DishFacts): SafetyProblem | null {
  const allergens = dish.allergens.filter((a) => profile.allergens.includes(a));
  if (allergens.length > 0) return { rule: "allergen", allergens };
  return DIET_ALLOWS[profile.diet](dish) ? null : { rule: "diet", diet: profile.diet };
}

/** Everyday words people use for the seven allergens the dataset records. */
const ALLERGEN_WORDS: Record<string, readonly Allergen[]> = {
  milk: ["dairy"], lactose: ["dairy"], wheat: ["gluten"], soya: ["soy"], groundnut: ["peanut"],
  nut: ["peanut", "tree_nut"], cashew: ["tree_nut"], almond: ["tree_nut"], prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"],
  doodh: ["dairy"], dudh: ["dairy"], dahi: ["dairy"], kaju: ["tree_nut"], badam: ["tree_nut"], badaam: ["tree_nut"], akhrot: ["tree_nut"], pista: ["tree_nut"],
  anda: ["egg"], ande: ["egg"], andaa: ["egg"], andey: ["egg"], gehu: ["gluten"], gehun: ["gluten"], gehoon: ["gluten"], jhinga: ["shellfish"], jheenga: ["shellfish"], kekda: ["shellfish"],
  ...Object.fromEntries(["moong", "moung", "mong", "mung"].flatMap((m) => ["fali", "phali", "pali"].map((f) => [m + f, ["peanut"] as const]))),
  "दूध": ["dairy"], "दही": ["dairy"], "मूंगफली": ["peanut"], "मूँगफली": ["peanut"], "काजू": ["tree_nut"], "बादाम": ["tree_nut"], "अखरोट": ["tree_nut"], "पिस्ता": ["tree_nut"],
  "अंडा": ["egg"], "अंडे": ["egg"], "अण्डा": ["egg"], "अण्डे": ["egg"], "गेहूं": ["gluten"], "गेहूँ": ["gluten"], "झींगा": ["shellfish"], "केकड़ा": ["shellfish"],
};

/** Returns null for a word we cannot enforce, so callers can refuse it instead of ignoring it. */
export function parseAllergen(word: string): readonly Allergen[] | null {
  const key = word.trim().toLowerCase().replace(/[\s-]+/g, "_");
  for (const candidate of [key, key.replace(/s$/, "")]) {
    if ((ALLERGENS as readonly string[]).includes(candidate)) return [candidate as Allergen];
    if (Object.hasOwn(ALLERGEN_WORDS, candidate)) return ALLERGEN_WORDS[candidate]!;
  }
  return null;
}

export { ALLERGEN_WORD, readAllowance, readExclusions, unsavedExclusions } from "./exclusions.ts";
