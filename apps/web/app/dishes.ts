/** The dishes behind every menu, without their "(Large)" or "(Combo)" endings. Used only to choose a picture and to explain the rules on the landing page; what can be ordered always comes from the API. */
export type Base = { name: string; type: "veg" | "egg" | "nonveg"; jain?: boolean; has?: string[]; cuisine: string };

const dish = (cuisine: string, name: string, type: Base["type"], has: string[] = [], jain = false): Base => ({ cuisine, name, type, has, jain });

export const DISHES: Base[] = [
  dish("South Indian", "Masala Dosa", "veg"), dish("South Indian", "Mysore Masala Dosa", "veg"), dish("South Indian", "Idli Sambar", "veg", [], true), dish("South Indian", "Medu Vada", "veg", [], true),
  dish("South Indian", "Rava Upma", "veg", ["gluten", "tree_nut"], true), dish("South Indian", "Lemon Rice", "veg", ["peanut"], true), dish("South Indian", "Chettinad Chicken", "nonveg"),
  dish("Chinese", "Veg Hakka Noodles", "veg", ["gluten", "soy"]), dish("Chinese", "Veg Manchurian", "veg", ["gluten", "soy"]), dish("Chinese", "Chilli Paneer", "veg", ["dairy", "soy"]),
  dish("Chinese", "Schezwan Fried Rice", "veg", ["soy"]), dish("Chinese", "Egg Fried Rice", "egg", ["egg", "soy"]), dish("Chinese", "Kung Pao Chicken", "nonveg", ["peanut", "soy"]),
  dish("Biryani", "Hyderabadi Chicken Biryani", "nonveg"), dish("Biryani", "Paneer Biryani", "veg", ["dairy", "tree_nut"]), dish("Biryani", "Egg Biryani", "egg", ["egg"]),
  dish("Biryani", "Veg Dum Biryani", "veg", ["tree_nut"]), dish("Biryani", "Mutton Biryani", "nonveg"),
  dish("Street Food", "Pani Puri", "veg", ["gluten"]), dish("Street Food", "Pav Bhaji", "veg", ["gluten", "dairy"]), dish("Street Food", "Vada Pav", "veg", ["gluten", "peanut"]),
  dish("Street Food", "Dabeli", "veg", ["peanut", "gluten"]), dish("Street Food", "Bhel Puri", "veg", ["peanut"]), dish("Street Food", "Chicken Kathi Roll", "nonveg", ["gluten", "egg"]),
  dish("Healthy", "Paneer Tikka Salad", "veg", ["dairy"]), dish("Healthy", "Quinoa Salad", "veg", ["tree_nut"], true), dish("Healthy", "Sprouts Chaat", "veg", [], true),
  dish("Healthy", "Millet Khichdi", "veg", [], true), dish("Healthy", "Grilled Chicken Bowl", "nonveg"),
  dish("Desserts", "Gulab Jamun", "veg", ["dairy", "gluten"]), dish("Desserts", "Rasmalai", "veg", ["dairy", "tree_nut"], true), dish("Desserts", "Fruit Custard", "veg", ["dairy"], true),
  dish("Desserts", "Peanut Chikki", "veg", ["peanut"], true), dish("Desserts", "Chocolate Brownie", "egg", ["egg", "gluten", "dairy"]),
  dish("North Indian", "Paneer Butter Masala", "veg", ["dairy"], true), dish("North Indian", "Butter Chicken", "nonveg", ["dairy"]), dish("North Indian", "Dal Makhani", "veg", ["dairy"]),
  dish("North Indian", "Chole Bhature", "veg", ["gluten"]), dish("North Indian", "Kadai Paneer", "veg", ["dairy"]), dish("North Indian", "Aloo Paratha", "veg", ["gluten", "dairy"]),
  dish("North Indian", "Jeera Rice", "veg", [], true), dish("North Indian", "Rogan Josh", "nonveg"),
  dish("Seafood", "Prawn Curry", "nonveg", ["shellfish"]), dish("Seafood", "Crab Masala", "nonveg", ["shellfish"]), dish("Seafood", "Fish Fry", "nonveg"), dish("Seafood", "Veg Thali (Coastal)", "veg", ["dairy"]),
];

export const CUISINES = ["Biryani", "South Indian", "North Indian", "Street Food", "Chinese", "Seafood", "Healthy", "Desserts"];

export const slug = (name: string) => name.toLowerCase().replace(/[^a-z]+/g, "-").replace(/-$/, "");

const byLength = [...DISHES].sort((a, b) => b.name.length - a.name.length);
/** The picture for a dish on a menu, or null if we have none that fits. */
export function picture(dishName: string): string | null {
  const known = byLength.find((d) => dishName.startsWith(d.name));
  return known ? `/food/${slug(known.name)}.webp` : null;
}
/** One dish stands for each cuisine. */
export const COVER: Record<string, string> = {
  Biryani: "Hyderabadi Chicken Biryani", "South Indian": "Masala Dosa", "North Indian": "Butter Chicken", "Street Food": "Pani Puri",
  Chinese: "Veg Hakka Noodles", Seafood: "Prawn Curry", Healthy: "Paneer Tikka Salad", Desserts: "Gulab Jamun",
};
