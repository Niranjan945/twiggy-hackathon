import type { Language } from "./phrases.ts";

/**
 * How speech recognisers write "Genie", collected from Chrome with computer voices on 26 Dec 2026. The unusual
 * spellings count only after "hey" or the like. Chrome often joins "Hey Genie" into one word, such as "hygiene".
 */
const NAME = "genie|jeanie|jeannie|genii|जिनी|जीनी|जिन्नी|जेनी|జీనీ|జినీ|జిని|జెనీ|జిన్నీ";
const NEARLY = `${NAME}|jenny|jennie|jeni|jenie|jeeni|jeene|jini|jinni|jinny|gini|ginni|ginny|geni|geenie|jeany|jeanne|junie|gene|gina|guinea|chini|cheeni|ji ne|जीने|जी ने|चीनी|जिन्नि|జీని|జీనే|చీని|చిని|చిన్ని`;
const JOINED = "hygien\\p{L}*|halogen\\p{L}*|haji ne|kgini|है (?:जीने|जीनी|जिनी|चीनी)|हाजी ने|हाइलोजनी|హాజీని|హాజీ ని|హలోజీని|ఐ జీని";
const HELLO = "hey|hay|hai|high|hy|hi|hello|helo|hallo|ok|okay|a|he|हे|हाय|हां|हेलो|हैलो|ओके|హే|హాయ్|హలో|ఓకే";
const WAKE = new RegExp(`(?:^|[^\\p{L}\\p{M}])(?:(?:${HELLO})[\\s,]+(?:${NEARLY})|(?:${NAME}))(?![\\p{L}\\p{M}])|^\\s*(?:${JOINED})(?![\\p{L}\\p{M}])`, "giu");

/** The words after the last "Genie", or null if nobody called. */
export function calledWith(heard: string): string | null {
  const last = [...heard.matchAll(WAKE)].at(-1);
  return last ? heard.slice(last.index + last[0].length).replace(/^[\s,.!?:;-]+/, "").trim() : null;
}

/**
 * The same, for what a recogniser reports: for each piece of speech its guesses, the best one first. A name that is
 * only in one piece or in a lower guess counts too, and the rest of the sentence comes from the best guesses.
 */
export function calledIn(pieces: string[][]): string | null {
  const best = pieces.map((guesses) => guesses[0] ?? "");
  const said = calledWith(best.join(" ").replace(/\s+/g, " "));
  if (said !== null) return said;
  for (let i = pieces.length - 1; i >= 0; i--) for (const guess of pieces[i]!) {
    const command = calledWith(guess);
    if (command !== null) return [command, ...best.slice(i + 1)].join(" ").replace(/\s+/g, " ").trim();
  }
  return null;
}

const BYE = /^(?:(?:ok|okay|no|genie|thanks?|thank you|that'?s|it'?s)[\s,.!]*)*(?:stop|stop listening|never ?mind|good ?bye|bye(?: bye)?|go to sleep|be quiet|that'?s all|nothing(?: else)?|thanks?(?: a lot)?|thank you(?: so much| very much)?)(?:[\s,.!]+(?:genie|thanks?|thank you|bye))*[\s.!]*$/i;
/** The person is done. Nothing is sent, and Genie goes quiet. Never matches "stop my order". */
export const isGoodbye = (heard: string) => BYE.test(heard.trim()) || BYE_WORDS.has(heard.replace(/[\s.,!।]+/g, " ").trim());
const BYE_WORDS = new Set(["बस", "रुको", "धन्यवाद", "शुक्रिया", "बस धन्यवाद", "बंद करो", "చాలు", "ఆపు", "ఆగు", "ధన్యవాదాలు", "చాలు ధన్యవాదాలు"]);

const TONGUES: [RegExp, Language][] = [[/\b(hindi)\b|हिंदी|हिन्दी|హిందీ/i, "hi-IN"], [/\b(telugu)\b|तेलुगु|తెలుగు/i, "te-IN"], [/\b(english)\b|अंग्रेज़ी|इंग्लिश|ఇంగ్లీష్|ఆంగ్ల/i, "en-IN"]];
/** "Speak in Telugu", "change the language to Hindi", "हिंदी में बोलो". Null when the sentence is about something else. */
export function wantsLanguage(heard: string): Language | null {
  if (heard.split(/\s+/).length > 9 || !/\b(speak|talk|language|switch|change|answer|reply)\b|भाषा|बोल|बात|మాట్లాడ|భాష/i.test(heard)) return null;
  return TONGUES.find(([name]) => name.test(heard))?.[1] ?? null;
}

const SCRIPTS: [RegExp, string][] = [
  [/\p{Script=Devanagari}/u, "hi-IN"], [/\p{Script=Telugu}/u, "te-IN"], [/\p{Script=Tamil}/u, "ta-IN"], [/\p{Script=Kannada}/u, "kn-IN"], [/\p{Script=Malayalam}/u, "ml-IN"],
  [/\p{Script=Bengali}/u, "bn-IN"], [/\p{Script=Gujarati}/u, "gu-IN"], [/\p{Script=Gurmukhi}/u, "pa-IN"], [/\p{Script=Oriya}/u, "od-IN"],
];
/** The voice that fits an answer, read from its letters. */
export const languageOf = (text: string) => SCRIPTS.find(([script]) => script.test(text))?.[1] ?? "en-IN";
