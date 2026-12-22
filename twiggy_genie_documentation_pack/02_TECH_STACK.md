# Twiggy Genie --- Technology Stack and Architecture Decisions

## Frozen stack

  -----------------------------------------------------------------------
  Layer                               Decision
  ----------------------------------- -----------------------------------
  IDE                                 VS Code

  Coding agent                        Claude Code CLI

  OS/shell                            Windows + Git for Windows/Git Bash

  Frontend                            Next.js using Vercel Chatbot
                                      starter

  Backend                             Fastify + TypeScript

  Database                            PostgreSQL + Drizzle ORM

  Database hosting                    Neon (start with free tier if
                                      limits fit; measure cold starts)

  Backend hosting                     Railway

  Frontend hosting                    Vercel, subject to current
                                      plan/terms

  Agent                               Vercel AI SDK, one bounded
                                      tool-loop agent

  MCP                                 Official TypeScript MCP SDK,
                                      Streamable HTTP

  Validation                          Zod

  Tests                               Vitest + Playwright + MCP Inspector

  Dataset staging                     DuckDB

  Observability                       OpenTelemetry; Sentry optional

  Load testing                        k6

  Monorepo package manager            pnpm workspaces
  -----------------------------------------------------------------------

Use compatible stable package versions at implementation time and commit
the lockfile. These are architecture choices, not a claim that all exact
versions have already been integration-tested.

## Architecture

``` text
Genie Web (Next.js) ── MCP client ──┐
                                    ▼
External AI client ─────────────> MCP /mcp
                                    │
                              Authentication
                                    │
                         Shared domain services
                Auth / Restaurant / Menu / Cart / Quote
                 Policy / Food ranking / Orders / Simulator
                                    │
                                PostgreSQL
```

REST and MCP adapters must call the same domain services. Keep MCP
handlers thin: validate typed input, resolve authenticated user, call a
service, return structured output. Do not duplicate business logic.

## Data and money decisions

-   For INR, store monetary values as integer paise (₹123.45 = 12,345
    paise); never use floating point as authoritative money.
-   Store order-time snapshots of item prices, taxes, fees, discounts,
    currency and payable amount. Historical receipts must not change
    when menu prices change.
-   Use PostgreSQL transactions for cart/order operations.
-   Cart: unique `(cart_id, item_id)`; transactionally update item and
    cart version. Invalidate confirmations tied to the old version.
-   Confirmation: bind user, cart ID/version, quote hash, total, expiry
    and one-time status.
-   Order: unique confirmation ID; consume confirmation and create order
    atomically. Repeated placement returns the existing order rather
    than creating another.

## Dataset import and search

Inspect the competition ZIP with DuckDB: formats, schemas, nulls,
duplicates, row counts and relationships. Stage/transform, bulk load
with PostgreSQL `COPY`, reconcile counts, then create appropriate
indexes and run `ANALYZE`. Do not silently truncate records or load the
entire dataset into app memory.

Start search in PostgreSQL: - B-tree/composite indexes for city,
cuisine, open status and common filters. - Partial indexes for open
restaurants/available items where useful. - `pg_trgm`/GIN only if fuzzy
search is needed. - Apply hard filters first, then rank eligible
candidates. - Return a bounded list (roughly 10--20 candidates). - Use
`EXPLAIN (ANALYZE, BUFFERS)` before considering Elasticsearch.

## MCP and authentication

Use the official TypeScript SDK; do not hand-roll MCP/JSON-RPC. Use
Streamable HTTP at `/mcp`, bearer authentication on every request and
test with MCP Inspector plus a real client. The Fastify adapter is
transport integration, not the authorization/business layer. SDK
transport/session behavior has evolved, so pin a compatible version and
test evaluator expectations.

Resolve user identity from the authenticated token. Never trust a
caller-supplied user ID. Never log raw bearer tokens. Keep secrets in
host environment variables.

## AI agent

One agent only. The model interprets user intent and chooses tools;
backend services enforce policy. Use real IDs returned from search/menu
tools. The model must not invent menu items, prices, offers or
availability. Bound tool results and tool loops. Show tool activity in
the UI. The web app should use the same operations exposed through MCP.

## Hosting decisions and fallbacks

-   **Neon:** free tier for development if suitable. Free compute may
    suspend after inactivity; measure cold and warm latency. Use pooled
    runtime URL and direct migration URL if required. Upgrade to
    always-on/paid compute only if measured latency threatens the demo.
-   **Railway:** backend/MCP first choice. Verify current plan pricing,
    resource limits, sleep behavior and networking.
-   **Vercel:** frontend first choice if current account/plan terms fit.
    Otherwise use Railway or another compatible Node host.
-   **Database fallback:** managed PostgreSQL on Railway or another
    provider after validating migrations and connection handling.

## Observability

Capture correlation ID, safe user identifier, model
latency/time-to-first-token, tool duration, DB duration, total turn,
retries, error categories, token usage and estimated model cost. Measure
p50/p95/p99. Proposed targets to validate---not guarantees---are warm
simple API/MCP p95 under \~500 ms and DB p95 around 100--150 ms. Load
test progressively at 1/5/10/25 users if feasible.

## Explicitly deferred/rejected in Phase 1

  -----------------------------------------------------------------------
  Technology                          Decision
  ----------------------------------- -----------------------------------
  Redis, Kafka                        Defer; no demonstrated need

  Elasticsearch                       Defer until PostgreSQL is measured

  Kubernetes, microservices           Reject for sprint; modular monolith

  LangGraph, CrewAI                   Defer; one bounded agent

  Vector DB/pgvector                  Defer until a real retrieval need
                                      exists

  n8n                                 Defer; explicit TypeScript services

  Voice, WhatsApp, native mobile      Later

  Real payment processing             Not needed for core ordering
                                      simulator

  Real coupons/bank/gift-card         Only with access and working test
  providers                           credentials
  -----------------------------------------------------------------------



## Voice agent — Phase 1 requirement

Voice is a required app capability and a product differentiator, not a separate ordering system.

- Voice and text feed the same conversation/agent orchestration and same domain/MCP tools.
- Put speech recognition, speech generation and any realtime speech-to-speech provider behind a small adapter.
- Show live transcript, listening/speaking state, tool activity, cart changes and final payable total.
- Allow transcript correction before consequential actions.
- Voice obeys the same authentication, allergen, diet, budget, quote-expiry and confirmation rules as text.

**Provider selection is not frozen yet.** Run a short proof of concept and compare browser support, latency, interruption/barge-in behavior, transcription quality (especially Indian English/accent and food names), voice quality, pricing and deployment complexity.

**Minimum shippable voice:** user starts microphone/push-to-talk; speech is transcribed and displayed; same agent calls same tools; Genie responds in text and audio; user can stop/cancel; cart and quote remain visible; final approval is explicit.

**Fallback:** push-to-talk audio capture → server-side speech-to-text → existing text-agent/tool loop → text-to-speech. Do not rely on browser-native speech recognition as the only path because support and behavior vary. Do not build a second voice-only agent, cart or policy implementation.
