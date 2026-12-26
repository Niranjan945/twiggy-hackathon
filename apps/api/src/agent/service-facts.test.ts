// What Genie really told someone on 26 Dec 2026, and what it should have said.
import { expect, it } from "vitest";
import { correctService } from "./service-facts.ts";

it.each([
  ["You should receive a confirmation message shortly. If you don't see it, check your spam folder.", "I don't send e-mails or text messages: your order and its status are shown here."],
  ["Your order is placed. We will send you an SMS when it arrives.", "Your order is placed. I don't send e-mails or text messages: your order and its status are shown here."],
  ["Would you like me to add a spice request to a new order?", "I can't pass special requests to the restaurant, but I can find you a spicier or milder dish."],
  ["Sure, I'll ask the kitchen to use less oil.", "I can't pass special requests to the restaurant, but I can find you a spicier or milder dish."],
  ["If you cancel, the restaurant may charge a fee.", "Cancelling is free, and possible until cooking starts."],
  ["Your total is ₹228.\nCancellation charges may apply.\nShall I go on?", "Your total is ₹228.\nCancelling is free, and possible until cooking starts.\nShall I go on?"],
])("replaces a promise that the service cannot keep: %s", (said, shown) => {
  expect(correctService(said)).toEqual({ text: shown, corrected: true });
});

it.each([
  "I don't send e-mails or text messages: your order and its status are shown here.",
  "There is no cancellation fee.", "Cancelling is free of charge.", "Restaurants can't take special requests here.",
  "Your order from Royal Co 19 is placed.\nTotal: ₹228", "Pav Bhaji (Large) is ₹114, rated 4.9. Shall I add it?", "The total is ₹228, with no extra charges.",
  "Your saved e-mail address is not shown to me.", "It has a spice level of 4 of 5, so it is quite hot.",
])("leaves a true sentence as it is: %s", (text) => {
  expect(correctService(text)).toEqual({ text, corrected: false });
});
