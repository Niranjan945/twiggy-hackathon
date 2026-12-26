/** What Genie says by itself. Everything else comes from the chat. */
export type Language = "en-IN" | "hi-IN" | "te-IN";
export const LANGUAGES: [Language, string][] = [["en-IN", "English"], ["hi-IN", "हिन्दी"], ["te-IN", "తెలుగు"]];

type Phrases = {
  /** The first call of a visit, the first answer after a login, a later call, and a call that already says what to do. */
  hello: (name: string) => string; hi: (name: string) => string; again: (name: string) => string; moment: (name: string) => string;
  /** Said with the browser's own voice. */
  login: string; unclear: string;
  problem: string; ideas: string[];
};
const named = (hello: string, name: string) => (name ? `${hello} ${name}` : hello);

export const PHRASES: Record<Language, Phrases> = {
  "en-IN": {
    hello: (n) => `${named("Hi", n)}! What would you like to eat?`, hi: (n) => `Hi ${n}!`, again: (n) => (n ? `Yes, ${n}?` : "Yes?"), moment: (n) => `${named("Hi", n)}, one moment.`,
    login: "Please log in first. Then I'll carry on with what you asked.", unclear: "Sorry, I didn't catch that. Please say it again.",
    problem: "Something went wrong. Please try again in a moment.", ideas: ["Repeat my last order", "Pick something for me", "Something spicy under 200 rupees"],
  },
  "hi-IN": {
    hello: (n) => `${named("नमस्ते", n)}! आज क्या खाना चाहेंगे?`, hi: (n) => `नमस्ते ${n}!`, again: (n) => (n ? `जी ${n}, बोलिए।` : "जी, बोलिए।"), moment: (n) => `${named("नमस्ते", n)}, एक पल।`,
    login: "कृपया पहले लॉग इन करें। फिर हम वहीं से आगे बढ़ेंगे।", unclear: "माफ़ कीजिए, समझ नहीं आया। फिर से बोलिए।",
    problem: "कुछ गड़बड़ हो गई। थोड़ी देर में फिर कोशिश कीजिए।", ideas: ["मेरा पिछला ऑर्डर दोहराओ", "मेरे लिए कुछ चुनो", "200 रुपये से कम में कुछ तीखा"],
  },
  "te-IN": {
    hello: (n) => `${named("నమస్తే", n)}! ఈరోజు ఏం తినాలనుకుంటున్నారు?`, hi: (n) => `నమస్తే ${n}!`, again: (n) => (n ? `చెప్పండి ${n}.` : "చెప్పండి."), moment: (n) => `${named("నమస్తే", n)}, ఒక్క క్షణం.`,
    login: "దయచేసి ముందు లాగిన్ అవ్వండి. తర్వాత అక్కడి నుంచి కొనసాగిద్దాం.", unclear: "క్షమించండి, అర్థం కాలేదు. మళ్ళీ చెప్పండి.",
    problem: "ఏదో సమస్య వచ్చింది. కాసేపటి తర్వాత మళ్ళీ ప్రయత్నించండి.", ideas: ["నా చివరి ఆర్డర్ మళ్ళీ చేయి", "నా కోసం ఏదైనా ఎంచుకో", "200 రూపాయల లోపు కారంగా ఏదైనా"],
  },
};
