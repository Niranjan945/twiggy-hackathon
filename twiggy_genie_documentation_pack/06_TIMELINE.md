# Twiggy Genie --- Delivery Timeline

**Planning window:** 22--27 December 2026\
**Target:** working end-to-end project by Day 4; Day 5 for evaluations,
hardening and submission preparation.\
**Deadline stated in the competition brief:** 27 December 2026, 11:59 PM
IST.

This is an aggressive sprint. If work slips, cut optional scope before
cutting security, order correctness or evaluation work.

## Day 1 --- 22 December: foundation and dataset proof

-   Create fresh public `twiggy-genie` repo from Vercel Chatbot starter
    using "Use this template", not fork.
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



## Voice addition to the sprint plan

**Day 1:** run a short browser/provider spike: microphone permission, one transcription and one spoken response. Do not let this block dataset inspection or API setup.

**Day 2:** add voice UI shell and provider adapter while commerce/auth work continues.

**Day 3:** connect transcript input to the same agent/tool loop once MCP tools are available.

**Day 4:** complete a usable voice ordering path: search, add/edit cart, read total, preview and explicit confirmation. Test deployment in target browsers.

**Day 5:** test food-name/quantity transcription, transcript correction, “no/cancel”, network loss, microphone denial and confirmation safety. Include representative voice cases in the 25+ evaluation suite.

P0 now includes a working voice path: push-to-talk + visible transcript + spoken response + same ordering tools. Defer wake-word/always-listening and advanced full-duplex polish if necessary, not basic voice ordering.
