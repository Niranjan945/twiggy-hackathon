import { DISHES, type Base } from "./dishes";

export type Diet = "veg" | "eggetarian" | "jain" | "nonveg";
/** What Genie must respect. No budget means no limit. */
export type Rules = { diet: Diet; allergens: string[]; city: string; budget: number | null };
/** Someone who signed up. Without one, the visitor uses a test account. */
export type Person = { name: string; email: string; address: string | null };
export type Login = { token: string; rules: Rules; person?: Person };

export const DIETS: [Diet, string, string][] = [
  ["veg", "Vegetarian", "No meat, fish or egg"], ["eggetarian", "Eggetarian", "Vegetarian, plus egg"], ["jain", "Jain", "Only dishes marked Jain-friendly"], ["nonveg", "Everything", "Veg and non-veg"],
];
export const ALLERGENS = ["dairy", "gluten", "peanut", "tree_nut", "soy", "egg", "shellfish"];
export const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];

/** Why a dish does not fit, for the photos beside the sign-up form only. The server decides about real dishes. */
export function conflict(dish: Base, diet: Diet | undefined, allergens: string[]): string | null {
  const listed = dish.has?.find((a) => allergens.includes(a));
  if (listed) return `contains ${listed.replace("_", " ")}`;
  if (diet === "jain" && !dish.jain) return "not Jain";
  if (diet === "veg" && dish.type !== "veg") return dish.type === "egg" ? "contains egg" : "not veg";
  if (diet === "eggetarian" && dish.type === "nonveg") return "not veg";
  return null;
}

export const TABLE = ["Hyderabadi Chicken Biryani", "Masala Dosa", "Prawn Curry", "Paneer Butter Masala", "Idli Sambar", "Gulab Jamun", "Lemon Rice", "Egg Fried Rice"].map((name) => DISHES.find((d) => d.name === name)!);

/** Shared accounts for visitors, also listed in the README. Their password is public on purpose. */
export const DEMOS = [["Vegetarian, no peanut", "asha.demo@example.com"], ["Eats everything", "ravi.demo@example.com"], ["Jain, no dairy", "meera.demo@example.com"]] as const;
export const DEMO_PASSWORD = "TwiggyDemo2026";

/** Kept for this browser tab only. */
export const session = {
  get<T>(key: string): T | null { try { return JSON.parse(sessionStorage.getItem(`genie.${key}`) ?? "null") as T | null; } catch { return null; } },
  set(key: string, value: unknown) { try { if (value === null) sessionStorage.removeItem(`genie.${key}`); else sessionStorage.setItem(`genie.${key}`, JSON.stringify(value)); } catch { /* Private browsing: carry on without saving. */ } },
};
