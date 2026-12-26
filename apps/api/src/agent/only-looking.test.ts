import { expect, it } from "vitest";
import { onlyLooking } from "./only-looking.ts";

it.each(["Find Gulab Jamun (Regular) from Chaat Point 23", "show me desserts under 150", "Hi Genie, can you please suggest a light lunch?", "Any spicy paneer dishes?", "do you have dosa"])("only looks: %s", (text) => expect(onlyLooking(text)).toBe(true));

it.each([
  "find a paneer biryani and order it", "show me the order preview", "show my cart", "get me a light jain lunch", "I want prawn curry", "order 10 paneer biryanis for the office",
  "make it two", "chicken biryani for two", "Add the first one", "yes", "find a dosa and add it", "show the total", "which one did I order", "a dessert under 150",
])("may do more: %s", (text) => expect(onlyLooking(text)).toBe(false));

it("reads Hinglish, where the verb comes last", () => {
  for (const text of ["paneer biryani dikhao", "kuch teekha dikha do 300 ke andar dikhao", "mango lassi dikhao", "find dal makhani", "find mango lassi"]) expect(onlyLooking(text), text).toBe(true);
  for (const text of ["cart dikhao", "ek paneer biryani dalo", "biryani mangwa do", "dosa hata do", "mujhe biryani chahiye", "biryani order karo", "total kitna hai batao"]) expect(onlyLooking(text), text).toBe(false);
});
