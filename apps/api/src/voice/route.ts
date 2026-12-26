import { recordUsage, spending } from "@twiggy/db";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { SAVED_ADDRESS, maskFor } from "../agent/privacy.ts";
import type { SpendingCaps } from "../agent/model-step.ts";
import { ApiError } from "../errors.ts";
import type { Context } from "../operations.ts";
import { HEARING_COST, LANGUAGES, MOST_CHARACTERS, SpeechError, speakingCost, type Speech, type SpeechProblem } from "./sarvam.ts";

/** Thirty seconds of plain 16 kHz sound. Browsers compress, so theirs are far smaller. */
const LARGEST_RECORDING = 1024 * 1024;
const RECORDINGS = ["audio/webm", "audio/mp4", "audio/ogg", "audio/wav", "audio/mpeg"];
/** Each exchange takes two: one to hear and one to speak. */
const PER_MINUTE = 30;

const TYPE_INSTEAD = "You can still type your message.";
const PROBLEMS: Record<SpeechProblem, [status: number, message: string]> = {
  no_credit: [503, `Voice is used up for now. ${TYPE_INSTEAD}`],
  auth: [503, `Voice is not available right now. ${TYPE_INSTEAD}`],
  busy: [503, `Voice is busy. Try again in a moment, or type your message.`],
  timeout: [503, `Voice took too long to answer. Try again, or type your message.`],
  unavailable: [503, `Voice is not available right now. ${TYPE_INSTEAD}`],
  not_understood: [422, "I could not understand that recording. Please try again, up to 25 seconds, or type your message."],
};

/** About twelve seconds of speech. */
const BRIEF = 200;
const TOTAL = /\btotal\b|कुल|మొత్తం/i;
/** The beginning, any total and the last sentence, which holds the question. Other sentences only while they fit. */
function brief(text: string): string {
  if (text.length <= BRIEF) return text;
  const sentences = text.split(/(?<=[.!?।])\s+/);
  const kept = new Set(sentences.flatMap((s, i) => (i === 0 || i === sentences.length - 1 || TOTAL.test(s) ? [i] : [])));
  let length = [...kept].reduce((sum, i) => sum + sentences[i]!.length + 1, 0);
  sentences.forEach((s, i) => { if (!kept.has(i) && length + s.length < BRIEF) { kept.add(i); length += s.length + 1; } });
  return sentences.filter((_, i) => kept.has(i)).join(" ");
}

/** What is worth hearing: the words, without marks, and without the address, which the screen shows. */
export function forSpeaker(text: string): string {
  const plain = brief(text.replace(/\s*Delivery to: .*$/s, "").replaceAll(SAVED_ADDRESS, "your saved address").replace(/₹\s?([\d,.]*\d)/g, (_, amount: string) => `${amount.replaceAll(",", "")} rupees`).replace(/[*_`#]/g, "").replace(/^\s*-\s*/gm, "").replace(/\s*\n+\s*/g, ". ").replace(/([.!?:])\. /g, "$1 ").trim());
  if (plain.length <= MOST_CHARACTERS) return plain;
  const short = plain.slice(0, MOST_CHARACTERS);
  const end = Math.max(...[". ", "? ", "! ", "। "].map((mark) => short.lastIndexOf(mark)));
  return end > 80 ? short.slice(0, end + 1) : short.slice(0, short.lastIndexOf(" "));
}

/**
 * Only turns speech into text, and an answer into sound. What the words may do is decided by the chat, where a spoken
 * order needs "yes, place the order" (TD-65).
 */
export function registerVoice(app: FastifyInstance, options: {
  contextFor: (authorization: string | undefined) => Promise<Context>; caps: SpendingCaps;
  speech?: Speech & { hearModel: string; speakModel: string };
}) {
  const { speech, caps, contextFor } = options;
  app.get("/api/voice", async () => ({ available: speech !== undefined }));
  if (!speech) return;

  /** Checks the caps, runs one paid call and records it, whether or not it worked. */
  const paid = async <T>({ db, account: { userId } }: Context, usage: { model: string; costMicroUsd: number; characters?: number; audioMs?: number }, run: () => Promise<T>): Promise<T> => {
    const spent = await spending(db, userId);
    if (spent.total >= caps.total || spent.today >= caps.today || spent.userToday >= caps.userToday) throw new ApiError(503, "usage_limit", `Voice has reached its usage limit for now. ${TYPE_INSTEAD}`);
    const started = performance.now();
    const record = (over: object) => recordUsage(db, { userId, provider: "sarvam", ...usage, latencyMs: Math.round(performance.now() - started), ...over });
    try {
      const result = await run();
      await record({});
      return result;
    } catch (error) {
      if (!(error instanceof SpeechError)) throw error;
      const { problem } = error;
      // After a timeout or a broken answer, the call may have been paid for.
      await record({ errorClass: problem, ...(problem !== "timeout" && problem !== "unavailable" && { costMicroUsd: 0 }) });
      app.log.warn({ provider: "sarvam", model: usage.model, errorClass: problem }, "voice call failed");
      const [status, message] = PROBLEMS[problem];
      throw new ApiError(status, `voice_${problem}`, message);
    }
  };

  app.register(async (voice) => {
    // Only here: every other route still takes JSON alone.
    voice.addContentTypeParser(RECORDINGS, { parseAs: "buffer", bodyLimit: LARGEST_RECORDING }, (_request, body, done) => done(null, body));
    const accounts = new WeakMap<object, string>();
    const allow = voice.createRateLimit({ max: PER_MINUTE, timeWindow: "1 minute", keyGenerator: (request) => `voice:${accounts.get(request) ?? request.ip}` });
    const enter = async (request: Parameters<typeof allow>[0]) => {
      const context = await contextFor(request.headers.authorization);
      accounts.set(request, context.account.userId);
      const used = await allow(request);
      if (!used.isAllowed && used.isExceeded) throw Object.assign(new Error("too many recordings"), { statusCode: 429 });
      return context;
    };

    voice.post("/api/voice/hear", { bodyLimit: LARGEST_RECORDING }, async (request) => {
      const context = await enter(request);
      const type = request.headers["content-type"]?.split(";")[0]?.trim().toLowerCase() ?? "";
      if (!Buffer.isBuffer(request.body) || request.body.length === 0) throw new ApiError(400, "invalid_request", "Send a recording.");
      const audio = request.body;
      const expected = z.object({ language: z.enum(LANGUAGES).optional() }).parse(request.query).language;
      const { text, language } = await paid(context, { model: speech.hearModel, costMicroUsd: HEARING_COST }, () => speech.hear(audio, type, expected));
      if (!text) throw new ApiError(422, "nothing_heard", "I did not hear any words. Please try again, or type your message.");
      return { text: text.slice(0, 1_000), language };
    });

    const spoken = z.object({ text: z.string().trim().min(1).max(4_000), language: z.enum(LANGUAGES).nullish() });
    voice.post("/api/voice/speak", async (request, reply) => {
      const context = await enter(request);
      const input = spoken.parse(request.body);
      const text = forSpeaker(maskFor(context.account)(input.text));
      const audio = await paid(context, { model: speech.speakModel, characters: text.length, costMicroUsd: speakingCost(text.length) }, () => speech.speak(text, input.language ?? "en-IN"));
      return reply.header("cache-control", "no-store").type("audio/mpeg").send(audio);
    });
  });
}
