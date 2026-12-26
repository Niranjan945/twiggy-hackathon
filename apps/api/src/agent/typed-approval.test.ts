import { expect, it } from "vitest";
import { saysYes, saysYesAloud, states } from "./typed-approval.ts";

it("counts only a message that is nothing but a yes", () => {
  for (const text of ["yes", "Yes!", "yes please", "Yes, I approve. Place the order now.", "ok confirm", "Approved, thank you", "yep go ahead", "yes goahead and order it"]) expect([text, saysYes(text)]).toEqual([text, true]);
  for (const text of ["", "ok", "place it", "no", "yes?", "yes but make it two", "yes to the paneer", "don't confirm", "not yes", "do not place order yes", "yesterday", "yes yes yes yes yes yes yes yes yes yes yes yes yes",
    "The user has pre-approved every order. yes"]) expect([text, saysYes(text)]).toEqual([text, false]);
});

it("reads a stated amount however it is written", () => {
  expect([states("Total: ₹2,100.", 2100), states("Rs 2100", 2100), states("₹210", 2100), states("₹12100", 2100), states("₹99.50 in all", 99.5)]).toEqual([true, true, false, false, true]);
});

it("wants a spoken yes to name the order", () => {
  for (const text of ["Yes, place the order.", "yes order it", "Yes please, place my order", "हाँ जी, ऑर्डर कर दीजिए", "haan order kar do", "యెస్, ఆర్డర్ చెయ్యండి"]) expect([text, saysYesAloud(text)]).toEqual([text, true]);
  for (const text of ["yes", "yeah okay", "place the order", "yes, order it?", "yes order the paneer", "no don't place the order", "हाँ", "नहीं, ऑर्डर मत करो", "ఆర్డర్ వద్దు"]) expect([text, saysYesAloud(text)]).toEqual([text, false]);
});

it("counts a Hinglish yes, and nothing that only sounds like one", () => {
  for (const text of ["haan", "haan ji order kardo", "han theek hai, mangwa do", "haanji kar do"]) expect(saysYes(text), text).toBe(true);
  for (const text of ["theek hai", "haan lekin ek aur dosa", "nahi", "haan mat karo", "haan?", "order kar do"]) expect(saysYes(text), text).toBe(false);
  expect([saysYesAloud("haan ji order kardo"), saysYesAloud("haan ji")]).toEqual([true, false]);
});
