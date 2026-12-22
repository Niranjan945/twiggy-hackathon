# Twiggy Genie --- Delivery Timeline

**Planning window:** 22--27 December 2026\
**Target:** working end-to-end project by Day 4; Day 5 for evaluations,
hardening and submission preparation.\
**Deadline stated in the competition brief:** 27 December 2026, 11:59 PM
IST.

This is an aggressive sprint. If work slips, cut optional scope before
cutting security, order correctness or evaluation work.

## Status on 22 December 2026

Milestone 1 (foundation) is complete **locally**: workspace, schema and first
migration, dataset import and validation, pricing calculator, internal cart and
order functions, API health and readiness, web placeholder. Still open from Day 1:

-   Neon has no tables. The first migration and import wait for approval.
-   Simultaneous orders and cart changes were tested on a disposable PostgreSQL
    18.7 server on 22 December, but not on Neon.
-   No restaurant or menu query is exposed through the API yet (Day 2).
-   No model or voice provider has been called successfully yet.

## Day 1 --- 22 December: foundation and dataset proof

-   Keep the existing private repository; rename and publish it at
    submission.
-   Set up VS Code, Claude Code CLI, Git Bash, Node, pnpm and Git.
-   Download and inspect the competition ZIP with DuckDB.
-   Confirm formats, schemas, row counts, nulls, duplicates and
    relationships.
-   Establish monorepo structure, scripts, PostgreSQL connection and
    Drizzle migrations.
-   Prove Fastify starts and can query one representative
    restaurant/menu record.
-   Add initial README and architecture sketch.

**Exit:** dataset inventory/import plan exists; local app/API runs; DB
connection and migration work; one real query works; first meaningful
commit exists.

## Day 2 --- 23 December: identity and commerce

-   Implement user/profile model and bearer authentication.
-   Implement exact `POST /api/eval/token` contract.
-   Import dataset and reconcile source/target counts.
-   Implement restaurant search and menu retrieval.
-   Implement user-owned carts and transactional updates.
-   Implement totals in integer paise and availability/open-state
    checks.
-   Add indexes based on actual query patterns.

**Exit:** fresh token authenticates; two users cannot access each
other's carts; real restaurant/menu results work; cart totals are
deterministic; import is reconciled or exceptions are documented.

## Day 3 --- 24 December: MCP and safe order lifecycle

-   Implement official MCP TypeScript SDK with Streamable HTTP at
    `/mcp`.
-   Expose the exact eight required tools.
-   Enforce bearer-token auth per user.
-   Implement `preview_order` and expiring confirmation IDs.
-   Implement atomic/idempotent `place_order`.
-   Implement `track_order`, `cancel_order` and order simulator.
-   Centralize lifecycle state machine.
-   Test using MCP Inspector and an external client.

**Exit:** external client authenticates and lists tools; valid/invalid
calls behave correctly; no placement without valid preview; repeated
placement cannot duplicate; closed restaurants are rejected; simulator
transitions are valid.

## Day 4 --- 25 December: web experience and complete vertical slice

-   Integrate one Vercel AI SDK tool-loop agent.
-   Build streaming Genie chat.
-   Show visible tool calls and live cart panel.
-   Ensure web and MCP use the same domain services/tools.
-   Add multi-turn edits and concise clarification behavior.
-   Enforce diet/allergen/budget/prompt-injection rules in backend.
-   Deploy frontend, API/MCP and database.
-   Test in incognito and with an external MCP client.

**Exit:** a fresh user can authenticate, search, add/edit cart, view
total, preview, explicitly confirm, place one order and track it. This
is the working-project milestone.

## Day 5 --- 26 December: evaluation and hardening

-   Build/run at least 25 end-to-end intents.
-   Include allergen traps, diet conflicts, budget traps, closed
    restaurant, prompt injection, stale quote, expired confirmation,
    duplicate placement and cross-user access.
-   Report task success, constraint violations, average tool calls,
    latency and cost.
-   Fix highest-severity failures.
-   Run Playwright and MCP Inspector smoke tests.
-   Load test 1/5/10/25 concurrent users if feasible.
-   Add structured logs and latency measurements.
-   Complete README, ARCHITECTURE, `.env.example` and AI usage log.
-   Check Git history for secrets.

**Exit:** repeatable evaluation; critical guardrails pass; deployment
stable; docs match actual behavior; no known critical
security/order-integrity bug.

## Submission day --- 27 December

-   Verify official deadline and portal.
-   Test live link in incognito.
-   Test MCP endpoint externally.
-   Verify test-token instructions and public repository visibility.
-   Check three-line description and 600-character limit.
-   Confirm deployment availability through the required period.
-   Submit early enough to recover from portal issues.

## Priority ladder

**P0 --- must ship:** dataset import, auth/eval token, eight MCP tools,
cart/preview/confirmation/idempotent order, simulator/tracking/cancel,
guardrails, basic web chat/cart, deployment and README.

**P1 --- should ship:** 25 evaluations and metrics, multi-turn edits,
visible tool calls, useful ranking and clear failure messages.

**P2 --- defer if necessary:** simulated Smart Savings, advanced dish
intelligence, real offer integrations, deeper personalization, analytics
dashboards and extra UI polish.

## Daily working rule

Each day must end with a demonstrable end-to-end behavior, not merely
generated code. Test from a clean state, record failures, commit working
changes and update the status. A feature is complete only when a test
proves it.



## Voice in the sprint plan

Voice starts only after text ordering works through MCP and the web app
(Day 4 exit), so it is P1 (TD-27). If time remains: push-to-talk, visible and
correctable transcript, spoken reply, the same ordering tools and explicit
confirmation. Test food names, quantities, "no/cancel", microphone denial and
network loss.

## AI provider addition to the sprint plan (22 December 2026)

**Day 1 (22 Dec):** check that the AWS credits cover Bedrock, and their expiry. Create keys (AWS PoC credentials, Groq, Sarvam) and store them in `.env`, never in chat or Git. Run Bedrock PoC A1–A3 and Sarvam PoC B1–B3 with a handful of recorded clips. These must not block dataset inspection.

**Day 2 (23 Dec):** finish PoC A4–A8 and B4–B8; **accept or reject Nova 2 Lite** using the criteria in `AI_FAILOVER_STRATEGY.md` §9A. Build the router with Bedrock and the error classifier.

**Day 3 (24 Dec):** add the conversation and `tool_executions` tables in a second migration (TD-28); connect the router to the explicit step loop and the MCP tools; add the one-step Groq fallback, bounded retries and app-level cost caps.

**Day 4 (25 Dec):** deploy with production credentials (OIDC or least-privilege IAM user).

**Day 5 (26 Dec):** failover tests C1–C8 (and voice tests D1–D6 if voice is built) inside the 25+ evaluation suite; report cost per completed order and per evaluation run.

**Priority ladder additions:**

- **P0:** Bedrock primary model with tool calling; error classification; idempotent tool execution; honest failure messages; cost caps.
- **P1:** Groq fallback; Sarvam push-to-talk STT/TTS with text fallback when voice fails; cost dashboard in the README.
- **P2:** realtime streaming voice, barge-in polish, an alternative STT adapter, Nova Sonic evaluation.
