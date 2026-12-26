import { recordUsage, spending, type Account, type Db } from "@twiggy/db";
import { APICallError, generateText, tool, type ModelMessage } from "ai";
import { operations } from "../operations.ts";
import type { Candidate } from "./models.ts";
import { outbound } from "./privacy.ts";

const STEP_TIMEOUT_MS = 30_000;
const RETRY_WAIT_CAP_MS = 2_000;

/** TD-39, in millionths of a US dollar. */
export type SpendingCaps = { total: number; today: number; userToday: number };
export const DEFAULT_CAPS: SpendingCaps = { total: 80_000_000, today: 2_500_000, userToday: 1_000_000 };

export type ErrorClass = "rate_limited" | "unavailable" | "timeout" | "auth" | "invalid_config" | "too_large" | "bad_tool_call" | "unknown";

/** One request to a provider, for the logs. Holds nothing that the user or the model wrote. */
export type ModelCall = {
  provider: string; model: string; latencyMs: number; inputTokens?: number; outputTokens?: number;
  /** Absent when the call succeeded. "aborted": the person left, or the turn ran out of time. */
  errorClass?: ErrorClass | "aborted";
};

/** The agent cannot answer now. Carts and orders are untouched. */
export class AgentUnavailable extends Error {
  readonly reason: "spending_cap" | "providers_failed" | "not_configured";
  constructor(reason: AgentUnavailable["reason"]) {
    super(reason);
    this.name = "AgentUnavailable";
    this.reason = reason;
  }
}

export function classify(error: unknown): ErrorClass {
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timeout";
  if (error instanceof Error && /credential|token.*expired|session.*expired/i.test(`${error.name} ${error.message}`)) return "auth";
  if (!APICallError.isInstance(error)) return "unknown";
  const { statusCode } = error;
  if (statusCode === 429 || statusCode === 498) return "rate_limited";
  if (statusCode === 401 || statusCode === 403) return "auth";
  if (statusCode === 408) return "timeout";
  if (statusCode === 413 || /too (long|large)|maximum context/i.test(error.message)) return "too_large";
  // Groq checks tool calls itself. This is the model's mistake, not a wrong setting.
  if (statusCode === 400 && /"tool_use_failed"/.test(error.responseBody ?? "")) return "bad_tool_call";
  if (statusCode === 400 || statusCode === 404) return "invalid_config";
  return "unavailable";
}

/** Without "execute", the SDK only validates the model's proposals. Our own code decides what runs. */
const tools = Object.fromEntries(Object.entries(operations).map(([name, o]) => [name, tool({ description: o.description, inputSchema: o.input })]));

/**
 * One model answer: text, or proposals to call tools. Nothing has run yet, so
 * trying again or moving to the next provider is always safe.
 */
export async function modelStep(options: {
  db: Db; account: Account; candidates: Candidate[]; caps: SpendingCaps; instructions: string;
  /** The originals. Only outbound() decides what a provider sees of them. */
  messages: ModelMessage[];
  /** Providers with a login or settings problem, or that did not answer in time. Skipped for the rest of the turn; the next turn starts with none. */
  skip: Set<string>;
  /** Tools that this message does not allow. */
  without?: readonly string[];
  textOnly: boolean; signal: AbortSignal; onModelCall: (call: ModelCall) => void;
}) {
  const { db, account: { userId }, candidates, caps, skip, signal } = options;
  if (candidates.length === 0) throw new AgentUnavailable("not_configured");
  const request = outbound(options.account, options);
  const offered = Object.fromEntries(Object.entries(tools).filter(([name]) => !options.without?.includes(name)));
  let attempts = 0;
  for (const candidate of candidates) {
    for (let retry = 0; retry < 2 && attempts < 3 && !skip.has(candidate.provider); retry++) {
      signal.throwIfAborted();
      const spent = await spending(db, userId);
      if (spent.total >= caps.total || spent.today >= caps.today || spent.userToday >= caps.userToday) throw new AgentUnavailable("spending_cap");
      attempts++;
      const started = performance.now();
      const usage = { userId, provider: candidate.provider, model: candidate.modelId };
      try {
        const result = await generateText({
          model: candidate.model, instructions: request.instructions, messages: request.messages, tools: offered,
          toolChoice: options.textOnly ? "none" : "auto", maxOutputTokens: 800, temperature: 0, maxRetries: 0,
          abortSignal: AbortSignal.any([signal, AbortSignal.timeout(STEP_TIMEOUT_MS)]),
        });
        const { inputTokens = 0, outputTokens = 0 } = result.usage;
        const latencyMs = Math.round(performance.now() - started);
        await recordUsage(db, {
          ...usage, inputTokens, outputTokens, latencyMs,
          costMicroUsd: Math.ceil(inputTokens * candidate.inputPrice + outputTokens * candidate.outputPrice),
        });
        options.onModelCall({ provider: usage.provider, model: usage.model, latencyMs, inputTokens, outputTokens });
        return { text: result.text, toolCalls: result.toolCalls, provider: candidate.provider, cutShort: result.finishReason === "length" };
      } catch (error) {
        const latencyMs = Math.round(performance.now() - started);
        const errorClass = classify(error);
        options.onModelCall({ provider: usage.provider, model: usage.model, latencyMs, errorClass: signal.aborted ? "aborted" : errorClass });
        signal.throwIfAborted();
        await recordUsage(db, { ...usage, costMicroUsd: 0, latencyMs, errorClass });
        // Waiting again at every step of the turn would leave no time for the fallback.
        if (errorClass === "auth" || errorClass === "invalid_config" || errorClass === "timeout") skip.add(candidate.provider);
        if (errorClass !== "rate_limited" && errorClass !== "unavailable" && errorClass !== "bad_tool_call") break;
        const asked = APICallError.isInstance(error) ? Number(error.responseHeaders?.["retry-after"]) * 1_000 : NaN;
        if (asked > RETRY_WAIT_CAP_MS) break;
        await new Promise((resolve) => setTimeout(resolve, asked >= 0 ? asked : 250 * (0.5 + Math.random() / 2)));
      }
    }
  }
  throw new AgentUnavailable("providers_failed");
}
