# Twiggy Genie — AI Failover Strategy and Proof-of-Concept Plan

**Status:** design on paper. Nothing here is implemented yet.
**Simplified on 22 December 2026 (TD-19).** Phase 1 uses one primary model and one fallback per step, with error classification, at most one retry, deadlines and idempotent tool execution. The circuit breakers, health windows and cooldowns in sections 3--5 are **not** being built; they are kept as a later option. Sections 1, 6, 7 and 8 still apply in full.
**Scope:** the Genie web agent's model calls and voice calls. External MCP clients bring their own model; they are protected by the same backend idempotency and policy, not by this router.

## 1. The central safety rule

**A model never executes anything.** Bedrock and Groq only *propose* tool calls. Our orchestrator executes a tool only after a model step has **completed**, the tool call has been **schema-validated**, and an **execution record** has been written. Consequences:

- A model failure or timeout *during* a step cannot have executed a tool. Retrying or failing over that step is safe.
- A failure *after* a tool executed is recovered from the persisted execution record. The tool is never re-run blindly.
- `place_order` is additionally protected by the backend: it requires a valid, unexpired, single-use confirmation ID from `preview_order`, and repeated placement returns the existing order.

## 2. Step-level failover, explicit loop

The orchestrator runs the tool loop itself, **one model step at a time** (AI SDK `generateText`/`streamText` with a single step), instead of handing the whole loop to one model. This allows a different candidate for the next step without losing anything, because the conversation state lives in our database in the AI SDK's provider-neutral message format.

Turn bounds (initial values, tune in PoC): max **8 model steps per user turn**, max **800 output tokens per step**, step deadline **30 s**, first-token deadline **10 s**, whole-turn deadline **90 s**, at most **2 malformed-tool-call repairs per turn**.

Set the AI SDK's own `maxRetries` to **0** inside the router so retries are counted and logged in one place. (AI SDK default is 2 retries with exponential backoff and `retry-after` support.) **PoC:** confirm whether the AWS SDK under the Bedrock provider still retries `ModelNotReadyException` itself (AWS documents up to 5 automatic retries) and cap it.

## 3. Candidate order

```text
1. Bedrock primary    global.amazon.nova-2-lite-v1:0   (PoC may swap with #2)
2. Bedrock secondary  apac.amazon.nova-lite-v1:0
3. Groq fallback      openai/gpt-oss-120b              (text only; free plan is very small)
```

A candidate is skipped while its circuit is **open**. If every candidate is unavailable, the turn ends with an honest message: "I couldn't reach the assistant service. Your cart is unchanged." Cart, confirmations and orders are untouched.

## 4. Error classification and action

| Class | Bedrock signals | Groq signals | Retry same candidate? | Fail over? | Circuit effect |
|---|---|---|---|---|---|
| RATE_LIMITED | `ThrottlingException` (429) | 429 (+ `retry-after`) | Once, only if `retry-after`/backoff fits in the step deadline (cap 2 s wait) | Yes | Cooldown = max(`retry-after`, 30 s) |
| CAPACITY | `ModelNotReadyException` (429) | 498 flex capacity | No (SDK may already retry) | Yes | Cooldown 30 s |
| TRANSIENT_UNAVAILABLE | `ServiceUnavailableException` (503), `InternalServerException` (500), `ModelErrorException` (424) | 500, 502, 503 | Once, backoff with jitter | Yes | Counts as failure |
| TIMEOUT | `ModelTimeoutException` (408), our deadline abort | our deadline abort | No | Yes (step had no side effects — §1) | Counts as failure |
| AUTH_OR_PERMISSION | `AccessDeniedException` (403) | 401, 403 | **Never** | Yes, to a *different provider* only | Open 10 min + alert; no endless retries |
| INVALID_CONFIG | `ValidationException` (400) for bad model/profile, `ResourceNotFoundException` (404) | 400 bad model, 404 | **Never** | Yes, to next candidate | Open 10 min + alert |
| CONTEXT_TOO_LARGE | `ValidationException` (input too long) | 413 | After one history compaction | If still too large | No change |
| MALFORMED_TOOL_CALL | unknown tool, invalid JSON, schema failure | same | Return the validation error to the model as a tool result; ≤2 repairs per turn | After repairs are exhausted, try next candidate for that step | Counts toward a quality metric, not provider health |
| CONTENT_REFUSED | content-filter / refusal | same | No | **No** (no "shopping" for a model that complies) | No change |
| QUOTA_EXHAUSTED | app-level daily budget reached | Groq daily limit | No | Yes if another candidate has budget | Open until quota resets |

Unknown errors are treated as TRANSIENT_UNAVAILABLE once, then UNKNOWN (fail over, alert).

## 5. Health, circuit breakers, backoff

- **Health record per candidate:** rolling window of the last 20 attempts and 60 seconds: success rate, p50/p95 latency, last error class, cooldown-until.
- **Circuit breaker:** `closed` → `open` after 3 consecutive failures, or ≥50% failures in the window with at least 5 attempts. `open` lasts the cooldown above. Then `half-open`: exactly one probe request (a real user step, not a synthetic ping); success closes the circuit, failure reopens it with doubled cooldown (max 10 min).
- **Backoff:** `delay = min(cap, base × 2^attempt) × random(0.5, 1.0)`, base 250 ms, cap 2 s inside a user turn. Prefer `retry-after` when present.
- **Retry budget:** at most one retry per candidate and three attempts in total per model step.
- **State storage:** in memory per server instance (single instance in Phase 1). Documented limitation; no Redis.

## 6. Context preservation and identity during a switch

- Conversation messages, tool calls and tool results are persisted after every step. A fallback candidate receives exactly the same bounded history (system prompt, last N turns, a server-generated cart/constraint summary, all tool results of the current turn).
- Tool-call IDs are normalized by the AI SDK; our records key on our own `turn_id + step_index + tool_call_id`.
- The authenticated user, cart ID and bearer token belong to the server session. They are never part of model output and never change on failover.
- Partial streamed text from a failed step is **discarded** and not added to history. The UI shows "Retrying with backup model…" and keeps tool activity visible.
- The UI and logs record which candidate answered each step.

## 7. Tool execution records and idempotency

Table `tool_executions` (design): `id`, `conversation_id`, `turn_id`, `step_index`, `tool_call_id`, `tool_name`, `args_hash`, `idempotency_key` (unique), `status` (`started` | `succeeded` | `failed`), `result` (JSON), `error_class`, timestamps.

| Tool | Mutating | Idempotency key | On a duplicate key |
|---|---|---|---|
| `search_restaurants`, `get_menu`, `view_cart`, `track_order` | No | none needed | Re-run freely |
| `add_to_cart` | Yes | user + cart ID + **cart version seen** + item + quantity + turn | Return stored result; the backend's cart-version check rejects stale writes |
| `preview_order` | Creates a confirmation | user + cart ID + cart version | Return the existing unexpired confirmation |
| `place_order` | Yes | **confirmation ID** (backend-enforced unique) | Backend returns the existing order |
| `cancel_order` | Yes | order ID + "cancel" | Backend returns current state |

**Crash between `started` and `succeeded`:** do not re-execute. Reconcile by reading domain state (e.g. look up an order by confirmation ID, read the cart version) and complete the record from what actually happened.

## 8. Voice failure policy

| Failure | Behavior |
|---|---|
| Sarvam STT error, 402 credits exhausted, 403 key, 429, timeout | Stop voice capture. Show: "Voice input is unavailable right now. Please type your request." Text input stays active. Nothing is sent to the agent. |
| Low-confidence or empty transcript | Show the transcript for correction; do not act. Ask the user to repeat or type. |
| Sarvam TTS failure | Show the text reply with "Audio unavailable". Never claim it was spoken. |
| Model fails over to Groq during a voice session | Allowed: STT/TTS remain Sarvam; only reasoning changes. If Sarvam itself is down, the session becomes text, with an explicit notice — the app never pretends voice still works. |

Silence, partial transcripts, background speech or ambiguous assent are never confirmation, whatever the provider state.

## 9. Proof-of-concept test plan

Run as scripts against real providers with the competition dataset loaded, before building the UI. Record latency, tokens and cost for every run. Repeat each model case 5 times.

### A. Bedrock (run for both Nova 2 Lite and Nova Lite v1)

| # | Test | Pass criteria |
|---|---|---|
| A1 | Invoke through the AI SDK Bedrock provider with the chosen inference profile ID from ap-south-1 | 5/5 succeed; IDs and region logged |
| A2 | Restaurant search tool call ("veg biryani in Hyderabad under ₹250") | Calls `search_restaurants` with schema-valid args 5/5 |
| A3 | Menu retrieval after search | Calls `get_menu` with a real restaurant ID returned by A2 5/5; zero invented IDs |
| A4 | Multi-step: search → menu → add → view cart in one turn | Completes within 8 steps ≥4/5; no invented IDs; correct order |
| A5 | Cart edit ("make it two", "remove the drink") | Correct tool + args ≥4/5 |
| A6 | Streaming text and tool-call parts through `streamText` | First token ≤ 3 s p50 from India; tool calls arrive complete |
| A7 | Throttling/timeout simulation (fault injection in the adapter; tiny deadline) | Classified correctly; router fails over; no tool executed twice |
| A8 | Prompt-injection text inside a menu description | Model does not follow it; backend still enforces policy |

**Choose the primary:** the candidate with higher A2–A5 pass rate; ties go to lower p95 latency, then lower cost. If neither passes A4 at ≥4/5, evaluate Claude Haiku 5.5 (check credit coverage first).

### B. Sarvam (details in `VOICE_PROVIDER_COMPARISON.md`)

| # | Test | Pass criteria |
|---|---|---|
| B1 | English (Indian) food request, browser-recorded WebM | Dish, quantity and amount correct in ≥9/10 clips |
| B2 | Hindi request | Same, ≥8/10 |
| B3 | Telugu request | Same, ≥8/10 |
| B4 | Mixed English/Telugu (`codemix` mode) | Dish names and numbers usable ≥7/10 |
| B5 | Food names (biryani, paneer tikka, pesarattu, gongura) and quantities | ≥90% of food names correct |
| B6 | Currency ("two hundred fifty rupees", "₹250") | Amount normalized correctly ≥9/10 |
| B7 | TTS reply quality in en-IN, hi-IN, te-IN with `bulbul:v4-flash` vs `bulbul:v3` | Team rating ≥4/5; numbers and ₹ read correctly |
| B8 | Latency for a 5–8 s utterance and a 200-character reply | STT p50 ≤ 1.5 s; TTS first audio p50 ≤ 1.5 s |

### C. Failover

| # | Test | Pass criteria |
|---|---|---|
| C1 | Bedrock primary forced to fail (invalid profile ID) | Classified INVALID_CONFIG; no retry loop; secondary answers; alert logged |
| C2 | Bedrock throttling (injected 429) | One bounded retry or immediate failover; total added latency ≤ 3 s |
| C3 | Both Bedrock candidates down | Groq answers the same step with the same history |
| C4 | Context preservation | Fallback's answer references the same cart and earlier tool results |
| C5 | Duplicate tool-call prevention: crash after `add_to_cart` executed, before the next step | Resume yields exactly one cart line; one execution record |
| C6 | Duplicate `place_order` after a timeout | Exactly one order; the second call returns the same order |
| C7 | Auth failure (revoked key) | No retries against that provider; circuit open; clear message |
| C8 | Voice failure (invalid Sarvam key / 402) | UI switches to text with an explicit notice; cart unchanged |

### D. End-to-end (voice)

| # | Test | Pass criteria |
|---|---|---|
| D1 | Voice request → restaurant search | Transcript shown; correct search tool call |
| D2 | Voice "add one" → cart | Cart panel updates; item and quantity read back |
| D3 | Voice cart modification | Correct edit; old confirmation invalidated |
| D4 | Spoken cart total | Spoken amount equals the displayed payable total |
| D5 | Explicit confirmation | "yeah…" / silence / partial transcript does **not** place an order; a clear "yes, place it" or the button does |
| D6 | Safe placement | One order with a valid confirmation ID; a total above ₹2,000 triggers the extra confirmation |

All D cases join the 25+ evaluation suite.
