# Twiggy Genie --- Repository Research and Reusable Patterns

## Evidence boundary

This is a **documented implementation-pattern audit**, not a full
source-code/security audit. The review used publicly visible README
material, repository trees, package manifests and documented design
notes. Repositories were not cloned, built or executed; their tests were
not independently run. Treat test claims as repository-reported. Recheck
current code, versions and licenses before reuse.

**Reuse rule:** learn from patterns. Do not copy code unless the current
repository license clearly permits the intended use and notices are
preserved.

## Reuse matrix (revalidated 22 December 2026)

Key code and licenses were read in seven repositories; the rest was checked
through documentation and package data. Where this section and the older
reviews below disagree, this section wins.

| Subsystem | Candidate | License | Decision | Reason | Effort |
|---|---|---|---|---|---|
| MCP server | [MCP TypeScript SDK v2](https://github.com/modelcontextprotocol/typescript-sdk) | Apache-2.0/MIT | Adopt | Official stable line; Fastify adapter; serves older clients by default | S |
| MCP testing | [Inspector](https://github.com/modelcontextprotocol/inspector) | Check file | Adopt | Development tool only | S |
| Agent, streaming, MCP client | [Vercel AI SDK](https://github.com/vercel/ai) | Apache-2.0 | Adopt | Bedrock, Groq and MCP packages | S |
| Chat UI, approval, mic | [AI Elements](https://github.com/vercel/ai-elements) | Apache-2.0 | Adapt | Mic must always record for Sarvam; it prefers browser speech recognition | S--M |
| Full chat app | [Vercel Chatbot](https://github.com/vercel/chatbot) | Apache-2.0 | Learn | Brings its own auth, user table, Redis and editors | -- |
| Login | [Better Auth](https://github.com/better-auth/better-auth) | MIT | Adopt | Fastify guide and bearer support | M |
| Database, validation | Drizzle, Zod | Apache-2.0, MIT | Adopt | Already chosen | S |
| Delivery distance | geolib | MIT | Adopt | Standard distance calculation | S |
| Idempotency | [idempotency-api](https://github.com/heinsteinh/idempotency-api) | No license file | Learn | Good replay and lock states; keys are not separated by user | S |
| Discounts | [OfferKit](https://github.com/offerkit/offerkit) | MIT | Adapt | See `10_SMART_SAVINGS.md` | S |
| Order lifecycle | [Cuisine Fullstack](https://github.com/Neaz-mq/cuisine-fullstack) | All rights reserved | Learn | Copying is prohibited | -- |
| Food agent | [Food Agent Swiggy](https://github.com/Nightfury2062/food-agent-swiggy) | None | Learn | Rechecks the live total before ordering; global session | -- |
| Voice | Sarvam REST API | -- | Adopt API | npm package declares no license; two calls needed | S |
| Evaluation | [tau2-bench](https://github.com/sierra-research/tau2-bench) | MIT | Learn | Score the final cart and order, not the wording | M |
| Evaluation tools | promptfoo, Evalite | MIT | Reject for now | More than we need; Evalite is archived | -- |
| Injection testing | [AgentDojo](https://github.com/ethz-spylab/agentdojo) | MIT | Learn | The dataset already has eight attacks | S |
| Ranking | PostgreSQL filters plus weighted score | -- | Pattern | 3,000 dishes need no search engine | S |

Written by us: dataset import, diet/allergen/budget rules, carts, previews,
confirmations, order states, access tokens, tool definitions, model fallback,
ranking weights and the evaluation runner.

## Deep reviews

### 1. Food Agent Swiggy

https://github.com/Nightfury2062/food-agent-swiggy

Documented structure includes agent/subagent definitions, cart parsing,
schemas, MCP servers, memory, telemetry and tools. README describes
Python 3.11+, OpenAI Agents SDK, Swiggy Food MCP, SQLite persistence,
embedding/RAG support, OpenTelemetry and dry-run default.

Patterns to adopt: - Separate restaurant/menu discovery from cart
construction. - Preserve exact menu IDs and variant/add-on payloads. -
Build the cart deterministically in code, not by asking the LLM to
invent the final payload. - Parse actual payable amount including
delivery, taxes/charges and adjustments. - Reconcile candidate subtotal
against the real cart. - Re-read/rebuild cart immediately before
ordering. - Stop for user review when the actual price changes. - Use
dry-run testing and explicit final confirmation. - Distinguish cart
update/fetch/empty/parse failures; parser failure is not proof the
restaurant is unavailable.

Documented limitations: COD-only, possibly incomplete variants/add-ons,
heuristic discovery, process-wide session object (not safe multi-user
design), format-sensitive parser, and nutrition dependent on a separate
data source.

**Twiggy decision:** adopt the separation, payable audit, pre-order
revalidation, dry-run and structured error categories. Do not adopt its
Python architecture or global session model. No clear LICENSE was
visible in the reviewed root listing; treat code reuse as unavailable
until verified.

### 2. Cuisine Fullstack

https://github.com/Neaz-mq/cuisine-fullstack

Documented restaurant platform with online/dine-in ordering, fleet
tracking, inventory, coupons, loyalty and role-based dashboard. Visible
stack includes Next.js, Prisma/Postgres, Stripe, Zod, Supabase Realtime,
Sentry and Vitest.

Patterns to adopt: - Exact money (Decimal/integer units), not Float. -
Store order-time currency/tax/price snapshots so historical receipts
remain stable. - Use atomic conditional updates and affected-row counts
for contested operations. - Centralize legal order transitions in one
state-machine module. - Make cancellation and related side effects
transactional. - Use append-only ledgers/events for auditable changes. -
Acquire multiple row locks in stable order if multi-row locking is
needed. - Do not rely on stale role claims when current DB authorization
matters.

Caveats documented include process-local rate limiting, a need for RLS
on chat data, uneven test coverage and some API-only inventory behavior.

**Twiggy decision:** adopt exact money, order snapshots, atomic updates,
state machine and audit events. For INR-only MVP, integer paise is
simpler than Float. Keep Drizzle; do not switch to Prisma or copy the
whole platform. Exact license terms were not verified.

### 3. OfferKit

https://github.com/offerkit/offerkit

README describes a self-hosted promotion engine with dashboard, REST
API, TypeScript SDK, CLI and MCP server. Documented features include
fixed/percentage discounts, caps, stackability, gift-card ledger/partial
spend/rollback, loyalty, referrals, segments, validation rules and audit
logs. Larger stack includes Next.js, PostgreSQL, Drizzle, Redis/BullMQ,
Better Auth, oRPC/Zod and OpenTelemetry.

Patterns to adopt: - Declarative promotion eligibility/rules. - Validate
minimum spend, expiry, user eligibility, caps and stacking. - Apply
combinations all-or-nothing where partial application is misleading. -
Keep audit events for offer application/redemption. - Share typed
contracts across API and MCP. - Label tools by risk
(read-only/mutating/destructive) as a UI hint.

Cautions: risk labels are not authorization; backend still enforces
permission. The documented Node/pnpm requirements are newer than the
initially considered baseline; do not install the entire platform.
Redis/BullMQ and its full dashboard/worker are too much for this sprint.

**Twiggy decision:** borrow promotion rules and audit concepts after
core is stable. Do not deploy OfferKit as the competition platform or
claim live discounts without real data/provider confirmation.

### 4. idempotency-api

https://github.com/heinsteinh/idempotency-api

A small Fastify/Postgres educational sample. README describes stable
request hashing, unique idempotency identity,
processing/completed/failed states, conflict handling, stale-lock
recovery and response replay. It is not independently
production-validated.

**Twiggy decision:** implement the principles in
Fastify/Drizzle/Postgres. Use user + confirmation ID as internal order
idempotency identity. Repeated placement returns the existing order, not
a duplicate.

### 5. Official MCP TypeScript SDK

https://github.com/modelcontextprotocol/typescript-sdk

Use as source of truth for protocol and supported SDK APIs. The reviewed
docs described split server/client packages and optional Node/Fastify
integrations.

**Twiggy decision:** official SDK + Streamable HTTP. No hand-rolled MCP
protocol. Pin compatible version and test actual evaluator/client
transport behavior.

### 6. MCP Inspector

https://github.com/modelcontextprotocol/inspector

Useful for connecting to remote MCP, listing tools, inspecting schemas
and invoking calls with bearer auth. Current CLI options should be
checked rather than copied from older examples.

**Twiggy decision:** mandatory MCP smoke test before and after
deployment.

## Additional references (not all deeply audited)

  -----------------------------------------------------------------------------------------------------
  Repository                                                        Potential use
  ----------------------------------------------------------------- -----------------------------------
  https://github.com/Swiggy/swiggy-mcp-server-manifest              Swiggy MCP reference

  https://github.com/zomato/mcp-server-manifest                     Zomato MCP reference

  https://github.com/elitale/restro                                 Restaurant platform; check AGPL
                                                                    obligations

  https://github.com/traceloop/openllmetry-js                       LLM observability

  https://github.com/grafana/k6                                     Load testing

  https://github.com/duckdb/duckdb                                  Dataset staging

  https://github.com/open-telemetry/opentelemetry-js                Tracing/metrics

  https://github.com/dimitri/pgloader                               Data migration reference

  https://github.com/pgvector/pgvector                              Possible future vector search

  https://github.com/flaviodelgrosso/fastify-mcp-server             Secondary Fastify/MCP reference;
                                                                    prefer official SDK

  https://github.com/invariantlabs-ai/mcp-streamable-http           Streamable HTTP reference

  https://github.com/urazaev/idempotent-payment-workflows           Idempotent workflow reference

  https://github.com/Raj3019/Swiggy-agent                           Food-agent reference

  https://github.com/r6654kumar/BargainBites_Global_MCP_Hackathon   Bargain/food-agent concept

  https://github.com/purunep/semantic-kernel-food-ordering-agent    Food-ordering agent

  https://github.com/ayushhagarwal/fitorder-swiggy-mcp              Food preference/ordering

  https://github.com/HKTITAN/swiggy-cli                             Swiggy CLI reference
  -----------------------------------------------------------------------------------------------------

Public visibility is not proof of maintenance, security, compatibility
or permission to reuse.

## Patterns selected for Twiggy

  --------------------------------------------------------------------------
  Pattern                 Inspiration             Twiggy implementation
  ----------------------- ----------------------- --------------------------
  Discovery separated     Food Agent Swiggy       Agent finds candidates;
  from cart construction                          backend uses exact IDs

  Actual cart re-read     Food Agent Swiggy       Revalidate quote and
  before order                                    availability

  Structured failure      Food Agent Swiggy       Distinguish unavailable,
  reasons                                         cart, parse and transport
                                                  errors

  Exact money/order       Cuisine Fullstack       Integer paise and
  snapshots                                       immutable order-time
                                                  snapshot

  Atomic contested        Cuisine Fullstack       DB
  updates                                         transactions/conditional
                                                  updates

  Central order state     Cuisine Fullstack       One transition service
  machine                                         plus event history

  Declarative promotion   OfferKit                Small typed evaluator in
  rules                                           later phase

  Audit trail             OfferKit/Cuisine        Record offer application
                                                  and order transitions

  Idempotent order        idempotency-api         One-time confirmation
  creation                                        consumption and retry
                                                  replay

  Standard MCP transport  Official SDK            Official SDK + Streamable
                                                  HTTP

  Protocol smoke tests    Inspector               Test tools/list and all
                                                  tool calls with a real
                                                  token
  --------------------------------------------------------------------------

Before copying any code, inspect current LICENSE and file headers.
Preserve notices and document third-party dependencies. Avoid unlicensed
or incompatible copyleft code unless approved.



## Voice integration research decision

Voice is a product requirement added after the repository audit. None of the reviewed food-ordering repositories is being treated as proof that a particular voice provider is best. Select a provider only after a small browser-based spike. Keep provider-specific audio code behind an adapter and connect the transcript to the same agent/tool loop. Do not add a second voice agent or separate commerce services.
