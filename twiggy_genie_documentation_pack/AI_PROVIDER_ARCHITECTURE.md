# Twiggy Genie — AI Provider Architecture

**Status:** proposed and research-backed; **not yet proven by proof of concept (PoC)**.
**Research date:** 22 December 2026. Every model ID, region and price below was read from official sources on that date (see "Source register"). Anything marked **PoC** or **Unverified** must be confirmed before it is relied on.

Related: `AI_FAILOVER_STRATEGY.md`, `VOICE_PROVIDER_COMPARISON.md`, `PROVIDER_COST_MODEL.md`, `TECHNICAL_DECISIONS.md`.

## 1. Principles

1. **One agent, one commerce system.** Text, voice and every model provider use the same agent orchestration, the same eight MCP tools and the same backend domain services and policy engine.
2. **The model proposes; the backend decides.** Models choose tools and arguments. Deterministic backend code enforces identity, ownership, diet, allergens, budget, price, availability, confirmation and idempotency. Business logic never trusts a model's claim of success.
3. **Small, replaceable adapters.** Provider-specific code lives only in adapters. No commerce or policy code imports a provider SDK.
4. **Reuse the AI SDK's normalization instead of building our own.** The Vercel AI SDK (`ai` 7.x) already translates Bedrock Converse and Groq chat responses into one provider-neutral message/tool-call format. Our router adds only what the SDK does not: provider selection, error classification, circuit breaking, usage/cost capture and persistence of tool executions.
5. **Prefer reliability over flexibility.** At most two model providers and one voice provider in Phase 1.

## 2. Provider responsibility matrix

| Responsibility | Primary | Fallback | Notes |
|---|---|---|---|
| Reasoning, intent, tool selection, multi-turn dialogue | Amazon Bedrock — Nova 2 Lite (candidate) | Bedrock — Nova Lite v1; then Groq — `openai/gpt-oss-120b` | Final primary model chosen by PoC (section 4) |
| Speech-to-text (STT) | Sarvam AI — `saaras:v4` | None automatic in Phase 1 → explicit switch to text | Optional later alternative adapter (Groq Whisper, unverified for Hindi/Telugu) |
| Text-to-speech (TTS) | Sarvam AI — `bulbul:v4-flash` | `bulbul:v3` (same provider); else text-only with notice | |
| Speech-to-speech (unified) | Not in Phase 1 | — | Nova 2 Sonic evaluated; rejected for Phase 1 (section 6) |
| Commerce, policy, ordering | Twiggy backend (Fastify + PostgreSQL) | — | Never delegated to a model |

Groq is a **text** fallback only. It does not replace Sarvam STT/TTS.

## 3. Architecture

```text
 Browser (Genie Web)
   │  text input ───────────────────────────┐
   │  push-to-talk audio ──► /api/voice/stt ─┤ (server-side; Sarvam key never in browser)
   │                                          ▼
   │                       ┌────────────────────────────────────┐
   │                       │  Conversation orchestrator          │
   │                       │  (one agent, explicit step loop)    │
   │                       │  - bounded history + cart summary   │
   │                       │  - max steps per turn               │
   │                       │  - persists messages & tool records │
   │                       └──────────────┬─────────────────────┘
   │                                      │ one model step at a time
   │                       ┌──────────────▼─────────────────────┐
   │                       │  AI Router                          │
   │                       │  health · circuit breakers · retry  │
   │                       │  error classifier · usage/cost      │
   │                       ├─────────────┬───────────┬──────────┤
   │                       │ Bedrock     │ Bedrock   │ Groq     │
   │                       │ primary     │ secondary │ fallback │
   │                       └─────────────┴───────────┴──────────┘
   │                                      │ validated tool calls only
   │                       ┌──────────────▼─────────────────────┐
   │                       │ Tool executor (idempotency records) │
   │                       │ → MCP client → /mcp (bearer token)  │
   │                       └──────────────┬─────────────────────┘
   │                                      ▼
   │                       Shared domain services + policy engine
   │                       Auth · Restaurant · Menu · Cart · Quote
   │                       Policy · Orders · Simulator → PostgreSQL
   │                                      │
   │  ◄── text reply + tool activity ◄────┘
   │  ◄── /api/voice/tts (Sarvam) ◄── short spoken summary of reply
 External AI client ──► /mcp (same tools, same rules, its own model — no router involved)
```

**Where the agent runs:** server-side in the Next.js app (as in `02_TECH_STACK.md`), calling the backend through the MCP client. The router, voice proxy routes and provider keys live there, never in browser code.

## 4. Model candidates (Bedrock, verified 22 Dec 2026)

All prices are USD per 1 million tokens, standard on-demand tier, from the AWS Price List API for **Asia Pacific (Mumbai)** (publication `20261222070400`).

| Model | Invocation ID to use from `ap-south-1` | Routing | Converse | Streaming | Client tool calling | Input / Output price |
|---|---|---|---|---|---|---|
| Nova 2 Lite | `global.amazon.nova-2-lite-v1:0` | Global cross-region (no in-region, no APAC geo profile) | Yes | Yes | Yes | $0.35 / $2.95 |
| Nova Lite (v1) | `apac.amazon.nova-lite-v1:0` | APAC geo profile → ap-northeast-1/2/3, ap-south-1, ap-southeast-1/2 | Yes | Yes | Yes | $0.071 / $0.284 |
| Nova Micro | Unverified for Mumbai (card shows Geo=Yes but lists only `us.`/`eu.` profiles) | — | Yes | Yes | Yes | $0.041 / $0.164 |
| Nova Pro (v1) | `apac.amazon.nova-pro-v1:0` | APAC geo profile | Yes | Yes | Not listed on model card — Unverified | $0.94 / $3.76 |
| gpt-oss-120b | `openai.gpt-oss-120b-1:0` | In-region ap-south-1 | Yes | Yes | Listed only for the `bedrock-mantle` endpoint, not `bedrock-runtime` — Unverified via Converse | $0.18 / $0.71 |
| Claude Haiku 5.5 | `in.anthropic.claude-haiku-5-5` | India geo profile → ap-south-1, ap-south-2 | Yes | Yes | Yes | Billed via AWS Marketplace (not in Bedrock price list); credits likely do not apply |

**Proposed selection (to be confirmed by the Bedrock PoC in `AI_FAILOVER_STRATEGY.md` §9):**

- **Primary:** Nova 2 Lite (`global.amazon.nova-2-lite-v1:0`), reasoning **off** by default. Newer, stronger model; cost per completed conversation still a few US cents (`PROVIDER_COST_MODEL.md`).
- **Secondary (same provider, different model and routing):** Nova Lite v1 (`apac.amazon.nova-lite-v1:0`). Very cheap; different inference profile, so a Global-profile problem does not take out both.
- **External fallback:** Groq `openai/gpt-oss-120b`.
- **Escalation if both Nova models fail PoC criteria:** Claude Haiku 5.5 via `in.anthropic.claude-haiku-5-5` — likely **unavailable**: it is billed through AWS Marketplace, which the AWS Free plan excludes. Usable only if the account is on the Paid plan, which the team cannot fund. Practical escalation instead: Nova Pro (`apac.amazon.nova-pro-v1:0`, tool calling unverified) or enabling Nova 2 Lite reasoning.
- **Free-plan check:** both Nova candidates use cross-region inference profiles; PoC A1 must confirm a Free-plan account can call them. If it cannot, fall back to models that run in-region in Mumbai (e.g. `openai.gpt-oss-120b-1:0`, Converse tool calling unverified) or request guidance from AWS.

Do not assume that every Nova model has the same capabilities: Nova Pro's model card does not list client tool calling, Nova Micro's Mumbai profile ID is unconfirmed, and the Sonic models do not support Converse at all.

**Data routing note:** neither Nova candidate runs in-region in Mumbai. The APAC profile routes to six APAC regions; the Global profile may route anywhere AWS lists for it. Acceptable for a competition demo with test data; state it in `README.md`.

## 5. Groq fallback (verified 22 Dec 2026)

- Model: `openai/gpt-oss-120b` (production; supports tool use; **no parallel tool calls**; 131,072-token context).
- Avoid `llama-3.3-70b-versatile` and `llama-3.1-8b-instant`: Groq's deprecations page lists their shutdown on 16 Aug 2026, although the models page still shows them. Avoid preview models in production.
- Free-plan limits read from the rate-limits page (tab attribution not fully certain): **10 requests/min, 100 requests/day, 8,000 tokens/min, 200,000 tokens/day** for `gpt-oss-120b`. One agent step with tool schemas and history can approach 5,000 tokens, so **the free plan supports only a slow, short, degraded conversation** — roughly one or two complete orders per day. Treat Groq free as an emergency fallback, not capacity.
- Paid price: $0.33 input / $0.71 output per 1M tokens (Groq models page).
- Errors: 429 includes a `retry-after` header; 498 flex capacity, 500/502/503 transient; 413 request too large.
- Data: inputs/outputs not retained by default; Zero Data Retention available in Data Controls; data stored in the US.

## 6. Unified speech model considered: Nova Sonic

| Fact (verified) | Consequence |
|---|---|
| Nova 2 Sonic (`amazon.nova-2-sonic-v1:0`) languages include English (Indian) `en-IN` and Hindi `hi-IN`; **Telugu is not listed** | Cannot serve the Telugu requirement |
| Regions: us-east-1, us-west-2, eu-north-1, ap-northeast-1 only — **not Mumbai**, no cross-region profile | Higher latency from India; separate region setup |
| API: `InvokeModelWithBidirectionalStream` only — **no Converse** | Not usable through the same AI SDK step loop; would need a second orchestration path (Unverified whether the AI SDK supports it) |
| Default 20 concurrent sessions per account per region; not adjustable for Nova 2 Sonic | Fine for a demo; a hard ceiling |
| Nova 2.5 Sonic (`amazon.nova-2-5-sonic`) lists tool use, but its language list is not published | Unverified |

**Decision:** not in Phase 1. Revisit in Phase 2 for English/Hindi full-duplex voice only, and only as another adapter in front of the same tools.

## 7. Internal interfaces (design sketch — not implementation)

These are the contracts the router and adapters must satisfy. Use AI SDK types (`ModelMessage`, tool-call/tool-result parts) as the stored, provider-neutral conversation format; do not invent a parallel message format.

```text
ModelCandidate     { id, provider: "bedrock" | "groq", modelId, region?, supportsParallelTools,
                     maxOutputTokens, priceInPerMTok, priceOutPerMTok }

StepRequest        { conversationId, turnId, stepIndex, messages: ModelMessage[],
                     tools: ToolSchemas, deadlineMs, abortSignal }

StepResult         { candidateId, text?, toolCalls: { toolCallId, toolName, args }[],
                     finishReason, usage: { inputTokens, outputTokens, cachedInputTokens? },
                     latencyMs, timeToFirstTokenMs?, estimatedCostUsd, attempts: AttemptRecord[] }

ProviderError      { candidateId, class: ErrorClass, httpStatus?, providerCode?,
                     retryAfterMs?, retryable: boolean, message (redacted) }

ErrorClass         = RATE_LIMITED | TRANSIENT_UNAVAILABLE | TIMEOUT | CAPACITY
                   | AUTH_OR_PERMISSION | INVALID_CONFIG | CONTEXT_TOO_LARGE
                   | MALFORMED_TOOL_CALL | CONTENT_REFUSED | QUOTA_EXHAUSTED | UNKNOWN

VoiceSTT           transcribe(audio, { languageHint?, mode }) → { text, languageCode,
                     languageProbability?, durationSec, provider, latencyMs }
VoiceTTS           synthesize(text, { languageCode, voice }) → { audio, codec, characters,
                     provider, latencyMs }
VoiceError         { class: AUTH | CREDITS_EXHAUSTED | RATE_LIMITED | TRANSIENT | INVALID_AUDIO
                     | TOO_LONG | UNKNOWN, httpStatus? }
```

Each adapter maps its native errors into `ErrorClass`/`VoiceError` (mapping tables in `AI_FAILOVER_STRATEGY.md`). Usage metadata is recorded per attempt, including failed attempts.

## 8. Authentication design

| Secret / identity | Where it lives | Design |
|---|---|---|
| AWS (Bedrock) — deployed | Next.js server env on Vercel | **Preferred:** Vercel OIDC federation to an IAM role (no long-lived keys) — **PoC: confirm it works from the deployed route**. **Fallback:** a dedicated IAM user restricted to `bedrock:InvokeModel` and `bedrock:InvokeModelWithResponseStream` on the chosen model and inference-profile ARNs, keys in host secrets, rotated after the competition. A short-lived Bedrock API key (`AWS_BEARER_TOKEN_BEDROCK`) is acceptable for the PoC only. |
| AWS — local development | Developer machine | AWS SSO or a named profile via the default credential chain; never committed |
| Inference profile permissions | IAM / SCP | Must allow `bedrock:InvokeModel*` in **every destination region** of the profile, or requests fail |
| Groq | `GROQ_API_KEY` server env | Server-side only |
| Sarvam | `SARVAM_API_KEY` server env | Server-side only. Sarvam's TTS WebSocket accepts a key in the browser subprotocol, but that exposes the key — **not allowed**; audio is proxied through our server |
| End-user identity | Bearer token / session | Resolved by the backend from the token on every MCP call; never from model output, never changed by failover |

IAM roles attached to compute (EC2/ECS) apply only if the agent later runs on AWS; the chosen hosts are not AWS.

### Current IAM state (reported by the project owner, not yet inspected)

| Model | Role | IAM policy | Status |
|---|---|---|---|
| Nova 2 Lite, `global.amazon.nova-2-lite-v1:0` | Primary | `TwiggyGenieNova2LiteInvoke` allows invoke and streaming | Profile listed as ACTIVE; the first request was blocked by AWS account verification, so invocation is **unproven** |
| Nova Lite v1, `apac.amazon.nova-lite-v1:0` | Optional alternative | **None.** The policy above does not cover it | Expect `AccessDeniedException` until a separate policy covers its profile and model ARNs |

`TwiggyGenieBedrockProfileReadOnly` only allows listing profiles. Do not widen access with `AmazonBedrockFullAccess` or administrator rights. Under TD-19 the Phase 1 fallback is Groq, so Nova Lite v1 needs a policy only if it is adopted.

Local development uses the `twiggy-genie-dev` profile, which holds temporary login credentials. The deployed app needs its own identity (table above).

## 9. Known limitations

- No candidate Nova reasoning model runs in-region in Mumbai.
- Groq free plan is too small for sustained use; paid usage is not covered by AWS credits.
- Sarvam STT REST accepts at most 30 seconds of audio per request; push-to-talk is capped below that.
- Nova pricing applies to the source region per AWS cross-region billing — **assumption; confirm in AWS Cost Explorer after the PoC**.

## 10. Source register

| Item | Source URL | Read |
|---|---|---|
| Nova Lite card (IDs, APAC profile, features) | https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-lite.md | 22 Dec 2026 |
| Nova 2 Lite card | https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.md | 22 Dec 2026 |
| Nova Micro / Pro cards | https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-micro.md , …-nova-pro.md | 22 Dec 2026 |
| Nova 2 Sonic card / languages | https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-sonic.md , https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-language-support.html | 22 Dec 2026 |
| Nova 2.5 Sonic card | https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-5-sonic.md | 22 Dec 2026 |
| Claude Haiku 5.5 card | https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-anthropic-claude-haiku-5-5.md | 22 Dec 2026 |
| gpt-oss-120b card | https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-openai-gpt-oss-120b.md | 22 Dec 2026 |
| Inference profiles (IAM in all destination regions) | https://docs.aws.amazon.com/bedrock/latest/userguide/inference-profiles-support.html | 22 Dec 2026 |
| Model access (auto-enabled on first use, Marketplace permissions) | https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html | 22 Dec 2026 |
| Converse errors and IAM action | https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_Converse.html | 22 Dec 2026 |
| Bedrock prices (Mumbai) | AWS Price List API, `AmazonBedrock/20261222070400/ap-south-1/index.json`; human page https://aws.amazon.com/bedrock/pricing/ | 22 Dec 2026 |
| Groq models, tool use, limits, errors, deprecations, data | https://console.groq.com/docs/models , /tool-use/overview , /rate-limits , /errors , /deprecations , /your-data | 22 Dec 2026 |
| AI SDK Bedrock & Groq providers, loop control, retries | https://ai-sdk.dev/providers/ai-sdk-providers/amazon-bedrock , …/groq , https://ai-sdk.dev/docs/agents/loop-control , https://ai-sdk.dev/docs/ai-sdk-core/settings | 22 Dec 2026 |
| Package versions | npm registry: `ai` 7.1.17, `@ai-sdk/amazon-bedrock` 5.0.170, `@ai-sdk/groq` 4.0.101, `sarvamai` 1.1.25 (no declared license; REST used instead), `@modelcontextprotocol/server` 2.6.0 | 22 Dec 2026 |

Sarvam sources are listed in `VOICE_PROVIDER_COMPARISON.md`.
