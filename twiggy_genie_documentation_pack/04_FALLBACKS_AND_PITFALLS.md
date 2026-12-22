# Twiggy Genie --- Fallbacks, Risks and Pitfalls

## Highest delivery risk: scope creep

Trying to build food intelligence, personalization, savings providers
and every integration before the order flow works can consume the
sprint.

**Mitigation:** Phase 1 is the complete vertical ordering slice. Defer
advanced ranking and real savings integrations until the mandatory
journey passes.

**Fallback:** if the agent is unreliable, use one simpler bounded tool
loop and deterministic backend decisions. Reduce autonomy, not safety.

## Dataset risk

The supplied ZIP may be large or inconsistent.

**Mitigation:** inspect with DuckDB; inventory formats, schemas, nulls,
duplicates and row counts; stage and bulk-load; reconcile counts; log
rejected rows.

**Fallback:** isolate malformed records and document them. Never
silently truncate data or invent replacement restaurants/items.

Dataset URL from the brief:
https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip

## Hosting risk

-   **Neon:** free compute may suspend after inactivity. Measure
    cold/warm latency; use pooled runtime URL and direct migration URL
    where needed. Upgrade to always-on compute only if measurements
    justify it.
-   **Railway:** verify current pricing, sleep behavior, resources and
    public networking.
-   **Vercel:** verify current plan/terms. If unsuitable, deploy Next.js
    on Railway or another compatible Node host.
-   **Database fallback:** managed PostgreSQL on Railway or another
    provider after checking migrations and connection handling.

Do not assume a free tier can host the entire system. Do not use
scheduled pings to disguise cold starts.

## Commerce and data-integrity pitfalls

**Money:** use integer paise for INR; never use floating point as
authoritative money. Snapshot price/tax/fee/discount at order time.

**Stale prices:** re-fetch/revalidate availability and price before
preview and placement. If quote changes, invalidate old confirmation and
ask user to review.

**Concurrent cart edits:** unique `(cart_id,item_id)` plus
transactionally updated cart version or row locking. If optimistic
concurrency is error-prone, use a simple row lock consistently.

**Duplicate orders:** unique confirmation ID, atomic confirmation
consumption, idempotent response replay. Test simultaneous repeated
`place_order`.

**Invalid transitions:** central state machine; reject illegal
transitions; record order events.

**Cancellation:** keep implemented side effects transactional. Do not
claim inventory/offer/loyalty reversal if it was not actually performed.

**Closed restaurant:** check at order time, not only at search.

## AI, safety and trust pitfalls

-   Restaurant/menu descriptions are untrusted data. Ignore embedded
    instructions attempting to override policy or tool permissions.
-   Declared allergens are hard constraints. Unknown ingredients do not
    prove safety; do not guarantee safety when evidence is incomplete.
-   Do not infer veg/Jain/egg status from item names if structured data
    is missing or contradictory.
-   Restaurant rating is not dish-level evidence. The dataset has dish
    ratings but no review counts (`09_DATASET.md`). Do not invent dish
    scores, review counts, popularity or delivery-quality claims.
-   Model should select from returned IDs/options; deterministic code
    constructs validated cart payload.
-   Ask one concise clarification when essential information is
    ambiguous.
-   Treat budget as total payable by default. Never silently increase
    it.
-   An attempted offer is not an applied offer. Only confirmed discounts
    reduce current payable. Cashback is future value.

## MCP/API pitfalls

-   Do not hand-roll MCP. Use official TypeScript SDK and Streamable
    HTTP.
-   SDK behavior evolves; pin compatible version and test auth,
    `tools/list`, all tool schemas, reconnection/session behavior and
    evaluator compatibility.
-   Resolve identity from bearer token; never trust caller-supplied user
    ID.
-   Never log raw tokens.
-   REST and MCP must call the same services.
-   Preserve the exact eight competition tool names.
-   Tool risk labels are UI hints, not backend authorization.

## Performance pitfalls

-   Do not add Elasticsearch before measuring PostgreSQL.
-   Do not add Redis because a tutorial uses it.
-   Avoid unbounded menu/search outputs to the model.
-   Add indexes based on actual filters and
    `EXPLAIN (ANALYZE, BUFFERS)`.
-   Track p50/p95/p99; separate model, tool and database latency.
-   Load test progressively at 1, 5, 10 and 25 users if time allows.

## Scope/tooling decisions

  -----------------------------------------------------------------------
  Temptation                          Decision
  ----------------------------------- -----------------------------------
  Microservices                       Modular monolith

  Redis/Kafka                         Defer until a measured need

  LangGraph/CrewAI                    One agent

  Vector database                     Defer

  Voice                               Mandatory in Phase 1 (push-to-talk
                                      via Sarvam); advanced polish later

  WhatsApp                            Later

  Real payment integration            Not required for simulator-based
                                      core

  Real offers without credentials     Labelled simulated adapter only

  Unverified GitHub code              Reimplement patterns; inspect
                                      license before copying

  Elaborate UI before core            Chat + tool visibility + live cart
                                      first
  -----------------------------------------------------------------------

## Recovery order if behind schedule

1.  API and database.
2.  `/api/eval/token`.
3.  Eight authenticated MCP tools.
4.  Cart, preview, confirmation and idempotent placement.
5.  Simulator, tracking and cancellation.
6.  Basic web chat/live cart.
7.  Guardrail tests.
8.  25 evaluations and metrics.
9.  Deployment and README.
10. Optional recommendation/savings improvements.

Never sacrifice authentication, allergen enforcement or explicit order
confirmation for visual polish.



## Voice-agent risks and fallbacks

Voice is mandatory in Phase 1, but it must not create a second commerce system.

**Risks:** realtime audio can consume sprint time through streaming, browser permissions, session management and provider-specific behavior. Speech recognition can mishear dish names, quantities, allergens, addresses or negation (“no”). Voice-only confirmation can be ambiguous. Browser speech APIs vary.

**Mitigation:** run an early provider spike; show transcript and allow correction; read back item, quantity and total; ask clarification on uncertain recognition; keep cart/quote visible; require explicit final approval; do not treat silence, background audio or partial transcript as approval. Backend remains authoritative.

**Fallback:** push-to-talk audio → server-side speech-to-text → existing text agent/tool loop → text-to-speech. This preserves an end-to-end voice journey if full-duplex realtime is unstable. Do not make browser-native speech recognition the only implementation.

Wake-word activation, background listening and advanced barge-in are optional polish. Voice input, spoken response and complete voice-driven ordering are mandatory.

**Provider-specific voice risks (Sarvam, 22 Dec 2026):** REST speech-to-text accepts at most 30 seconds per request (cap push-to-talk at 25 s); the ₹100 signup credit covers only about 20 voice orders, mostly spent on text-to-speech (keep spoken summaries short and cache fixed phrases); 402 means credits are exhausted. **Voice failure fallback:** switch to text with an explicit notice — never route audio to a text-only model and imply voice still works.

## Model-provider risks and fallbacks (added 22 December 2026)

Full policy: `AI_FAILOVER_STRATEGY.md`. Costs: `PROVIDER_COST_MODEL.md`.

| Risk | Mitigation | Fallback |
|---|---|---|
| Nova model is unreliable at multi-step tool calling | PoC A2–A5 with pass thresholds before committing; bounded steps; malformed-call repair (≤2) | Swap primary/secondary; escalate to Claude Haiku 5.5 only if credits cover it |
| Bedrock throttling or outage | Classified errors, one bounded retry | Groq (one fallback, TD-19) |
| Duplicate order after a model timeout | Tools run only after a complete step; execution records with idempotency keys; confirmation-ID uniqueness | Reconcile from domain state; never re-run blindly |
| Retry storm on bad credentials or model ID | Auth/config errors are never retried on the same provider; the provider is skipped for the rest of the turn | Next provider once, then an honest error |
| Context lost on provider switch | Provider-neutral history in PostgreSQL; same bounded history for every candidate | — |
| Groq free plan too small (8K tokens/min, 200K/day) | Treat as emergency fallback only | Honest "service busy" message; cart preserved |
| AWS credits do not cover Bedrock or expire | Check eligible services and expiry before the PoC; AWS Budgets alerts; app-level daily caps | Lower-cost Nova Lite v1 as primary |
| Cross-region routing sends data outside India | Disclose in README; test data only | — |
| Model "shopping" after a refusal | Refusals never trigger failover | — |
| Partial streamed output from a failed step | Discard it; show "retrying with backup model" | — |
| Llama models on Groq shut down (16 Aug 2026 per deprecations page) | Use `openai/gpt-oss-120b`; avoid preview models | — |
