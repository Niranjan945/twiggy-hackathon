/** "Can you", "please" and the like say nothing about what the person wants. */
const POLITE = /^(?:(?:hi|hey|hello|ok|okay|please|genie|can you|could you|would you)\b[\s,!.]*)+/;
const LOOKS = /^(?:find|search|look for|show|list|suggest|recommend|browse|is there|are there|any|do you have|what do you have|which)\b/;
/** Hinglish puts the verb last: "paneer biryani dikhao". */
const LOOKS_HINDI = /\b(?:dikhao|dikhaao|dikha do|dikhaiye|dikhana|batao|bata do)[\s.!]*$/;
/** Any of these can mean more than looking, or be about the cart, a price or an order. */
const ACTS = /\b(?:add|order\w*|buy|get|take|cart|put|book|deliver|send|bring|preview|check ?out|place|choose|pick|swap|replace|change|make|remove|cancel|want|need|approve|confirm|pay|total|bill|cost|charges?|fees?|receipt|and then|mang(?:wa|a)\w*|daa?l(?:o| do| dena| dijiye)|kar ?(?:do|o|dena|dijiye)|hata\w*|chahiye|badal\w*|jod\w*|kitna|kitne)\b/;

/**
 * Whether the message only asks to see food: "find paneer dishes", "show me desserts". Nothing goes into the cart then.
 * Unsure means false, and the model decides as before. English and Hinglish only.
 */
export function onlyLooking(text: string): boolean {
  const words = text.trim().toLowerCase().replace(POLITE, "");
  return (LOOKS.test(words) || LOOKS_HINDI.test(words)) && !ACTS.test(words);
}
