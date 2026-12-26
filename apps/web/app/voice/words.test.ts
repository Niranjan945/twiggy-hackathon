import { expect, it } from "vitest";
import { calledIn, calledWith, isGoodbye, languageOf, wantsLanguage } from "./words.ts";

it("wakes when someone calls Genie, and keeps the words that follow", () => {
  for (const [heard, command] of [
    ["Genie", ""], ["hey genie", ""], ["Hey Genie, repeat my last order", "repeat my last order"], ["Hey Jenny find me a dosa", "find me a dosa"], ["so I said hey genie pick for me", "pick for me"],
    ["ok jeannie, something spicy under 200", "something spicy under 200"], ["हे जिनी मुझे डोसा चाहिए", "मुझे डोसा चाहिए"], ["genie no wait genie show my cart", "show my cart"],
  ] as const) expect([heard, calledWith(heard)]).toEqual([heard, command]);
});

it("knows how Chrome really writes the name", () => {
  for (const [heard, command] of [
    ["hygiene", ""], ["hygienic find me a dosa", "find me a dosa"], ["Hai Jeene find me a dosa", "find me a dosa"], ["hey Jeni", ""], ["hello Genie", ""], ["Haji ne", ""], ["okay ji ne", ""],
    ["है जीने", ""], ["है चीनी", ""], ["हेलो चीनी मुझे डोसा चाहिए", "मुझे डोसा चाहिए"], ["హే జీని", ""], ["హాజీని", ""], ["హలో జీని", ""],
  ] as const) expect([heard, calledWith(heard)]).toEqual([heard, command]);
  // Nobody called: these words only look alike.
  for (const heard of ["good hygiene matters", "add chini to the tea", "चीनी कम डालना", "a halogen lamp"]) expect([heard, calledWith(heard)]).toEqual([heard, null]);
});

it("finds the name in a lower guess, and puts a split sentence together", () => {
  expect(calledIn([["okay ji Nahin", "okay Genie"]])).toBe("");
  expect(calledIn([["Haji Nahin", "hygienie"], ["find me a dosa"]])).toBe("find me a dosa");
  expect(calledIn([["hey Jini find me"], [" a dosa"]])).toBe("find me a dosa");
  expect(calledIn([["let's eat", "let us eat"], ["a dosa"]])).toBeNull();
});

it("sleeps through everything else", () => {
  for (const heard of ["", "yes, place the order", "Jenny is coming for dinner", "what a genius idea", "a gym in Pune", "let's order biryani"]) expect([heard, calledWith(heard)]).toEqual([heard, null]);
});

it("knows a goodbye from an order", () => {
  for (const heard of ["stop", "Never mind.", "thank you", "Okay, thanks Genie!", "no, that's all", "nothing else", "bye bye"]) expect([heard, isGoodbye(heard)]).toEqual([heard, true]);
  for (const heard of ["stop my order", "cancel my order", "no", "thanks, now add a dosa", "that's all, place the order", "nothing spicy"]) expect([heard, isGoodbye(heard)]).toEqual([heard, false]);
});

it("picks the voice by the letters of the answer", () => {
  expect([languageOf("Pav Bhaji for ₹114"), languageOf("मैंने डोसा जोड़ा"), languageOf("దోసె")]).toEqual(["en-IN", "hi-IN", "te-IN"]);
});

it("changes the language when asked, and not when someone orders", () => {
  for (const [heard, language] of [["Speak in Telugu please", "te-IN"], ["change the language to Hindi", "hi-IN"], ["अंग्रेज़ी में बात करो", "en-IN"], ["తెలుగులో మాట్లాడు", "te-IN"], ["find Telugu style biryani", null], ["add english breakfast", null]] as const) expect([heard, wantsLanguage(heard)]).toEqual([heard, language]);
});
