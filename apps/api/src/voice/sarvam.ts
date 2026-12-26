/**
 * Speech to text and text to speech by Sarvam AI. Facts and prices: docs/voice.md, read on 26 Dec 2026.
 * Nothing here logs or keeps a recording, a transcript or an answer.
 */
export const LANGUAGES = ["en-IN", "hi-IN", "te-IN", "ta-IN", "kn-IN", "ml-IN", "mr-IN", "bn-IN", "gu-IN", "pa-IN", "od-IN"] as const;
export type Language = (typeof LANGUAGES)[number];

/** Women's voices. Sarvam's own default is a man reading an advertisement. A voice belongs to one model: any other model would refuse these names. */
const VOICE_MODEL = "bulbul:v4-flash";
const VOICES: Partial<Record<Language, string>> = { "hi-IN": "aparna_hi_customer", "te-IN": "sravani_te_companion" };
const VOICE = "aparna_en_companion";

const BASE = "https://api.sarvam.ai";
const TIMEOUT_MS = 15_000;
export const LONGEST_RECORDING_S = 30;
export const MOST_CHARACTERS = 400;

/** In millionths of a US dollar, with 18% GST, at ₹80 for a dollar: rather too much than too little. */
const microUsd = (rupees: number) => Math.ceil((rupees * 1.18 * 1_000_000) / 80);
/** The length that a browser reports cannot be trusted, so every recording counts as the longest one. ₹0.49 a minute. */
export const HEARING_COST = microUsd((0.49 * LONGEST_RECORDING_S) / 60);
/** ₹2 for 1,000 characters. */
export const speakingCost = (characters: number) => microUsd((2 * characters) / 1_000);

export type SpeechProblem = "no_credit" | "busy" | "not_understood" | "auth" | "timeout" | "unavailable";
export class SpeechError extends Error {
  readonly problem: SpeechProblem;
  constructor(problem: SpeechProblem) {
    super(problem);
    this.name = "SpeechError";
    this.problem = problem;
  }
}

function problemOf(status: number): SpeechProblem {
  if (status === 402) return "no_credit";
  if (status === 429) return "busy";
  if (status === 401 || status === 403) return "auth";
  return status >= 400 && status < 500 ? "not_understood" : "unavailable";
}

export type Speech = {
  hear: (audio: Buffer, type: string, language?: Language) => Promise<{ text: string; language: Language | null }>;
  /** MP3. */
  speak: (text: string, language: Language) => Promise<Buffer>;
};

type Settings = { key: string; hearModel: string; speakModel: string; fetch?: typeof fetch };

export function sarvam({ key, hearModel, speakModel, fetch: send = fetch }: Settings): Speech {
  /** Never repeated: a second try would cost again, and the person can simply press the button. */
  const post = async (path: string, body: FormData | string) => {
    let response: Response;
    try {
      response = await send(`${BASE}${path}`, {
        method: "POST", body, signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { "api-subscription-key": key, ...(typeof body === "string" && { "content-type": "application/json" }) },
      });
      if (response.ok) return await response.json() as Record<string, unknown>;
    } catch (error) {
      throw new SpeechError(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "unavailable");
    }
    throw new SpeechError(problemOf(response.status));
  };
  return {
    hear: async (audio, type, expected) => {
      const form = new FormData();
      form.set("file", new Blob([new Uint8Array(audio)], { type }), `recording.${type.split("/")[1]}`);
      form.set("model", hearModel);
      form.set("mode", "transcribe");
      form.set("language_code", expected ?? "unknown");
      const { transcript, language_code } = await post("/speech-to-text", form);
      if (typeof transcript !== "string") throw new SpeechError("unavailable");
      return { text: transcript.trim(), language: LANGUAGES.find((l) => l === language_code) ?? null };
    },
    speak: async (text, language) => {
      const { audios } = await post("/text-to-speech", JSON.stringify({ text, language_code: language, model: speakModel, ...(speakModel === VOICE_MODEL && { speaker: VOICES[language] ?? VOICE }), output_audio_codec: "mp3" }));
      if (!Array.isArray(audios) || typeof audios[0] !== "string") throw new SpeechError("unavailable");
      return Buffer.from(audios[0], "base64");
    },
  };
}

/** Undefined without a key: the website then hides the microphone. */
export function speechFromEnv(env: NodeJS.ProcessEnv): (Speech & { hearModel: string; speakModel: string }) | undefined {
  if (!env.SARVAM_API_KEY) return undefined;
  const models = { hearModel: env.SARVAM_STT_MODEL || "saaras:v4", speakModel: env.SARVAM_TTS_MODEL || VOICE_MODEL };
  return { ...models, ...sarvam({ key: env.SARVAM_API_KEY, ...models }) };
}
