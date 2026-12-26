/**
 * What the service does and does not do. Nova promised a confirmation e-mail, offered to pass on "make it spicy" and
 * warned of a cancellation fee (26 Dec 2026). None of these exist, so code replaces such a sentence with the truth.
 * It reads English. The instructions state the same facts for every language.
 */
const FACTS: { wrong: RegExp; unless?: RegExp; truth: string }[] = [
  {
    wrong: /\b(receive|get|send|sent|expect|check|arrive|notif\w+)\b.*\b(e-?mails?|sms|text messages?|confirmation (message|text|call)s?|push notifications?|whatsapp)\b|\b(e-?mail|sms|text|whatsapp)\b.*\b(you|sent|shortly|soon)\b.*\b(confirm|order|update)/i,
    truth: "I don't send e-mails or text messages: your order and its status are shown here.",
  },
  // Also in "If you don't see it, check your spam folder".
  { wrong: /\bspam\b|\b(your|the) (inbox|junk)\b/i, unless: /$^/, truth: "I don't send e-mails or text messages: your order and its status are shown here." },
  {
    wrong: /\b(special|spice|spiciness|cooking|kitchen|delivery|custom\w*) (requests?|instructions?|notes?|preferences?)\b|\b(ask|tell|inform|let|request) the (restaurant|kitchen|chef)\b|\bmake (it|this|that|them) (extra |more |less |a (bit|little) )*(spic|mild|hot)/i,
    truth: "I can't pass special requests to the restaurant, but I can find you a spicier or milder dish.",
  },
  {
    wrong: /\bcancel\w*\b.*\b(fees?|charge[sd]?|penalt\w+)\b|\b(fees?|charge[sd]?|penalt\w+)\b.*\bcancel|\brestaurant (may|might|could|can|will)\b.*\bcharge\b/i,
    unless: /\b(no|not|never|free|without|zero|cannot)\b|n['’]t\b/i,
    truth: "Cancelling is free, and possible until cooking starts.",
  },
];
const DENIED = /\b(no|not|never|cannot|unable|without)\b|n['’]t\b/i;

export function correctService(text: string): { text: string; corrected: boolean } {
  const said = new Set<string>();
  let corrected = false;
  // Sentences keep the space or line break after them.
  const fixed = (text.match(/[^.!?\n]+(?:[.!?](?!\s|$)[^.!?\n]*)*[.!?]*\s*|\s+/g) ?? [text]).flatMap((sentence) => {
    const fact = FACTS.find(({ wrong, unless = DENIED }) => wrong.test(sentence) && !unless.test(sentence));
    if (!fact) return [sentence];
    corrected = true;
    if (said.has(fact.truth)) return [];
    said.add(fact.truth);
    return [fact.truth + (/\s+$/.exec(sentence)?.[0] ?? "")];
  });
  return { text: fixed.join("").trim(), corrected };
}
