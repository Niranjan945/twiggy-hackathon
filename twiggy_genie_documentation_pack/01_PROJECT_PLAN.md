# Twiggy Genie --- Project Plan

**Competition:** India AI Open, AccioJob Round 2\
**Deadline stated in the brief:** 27 December 2026, 11:59 PM IST\
**Repository decision (updated 22 December 2026):** keep the existing
`twiggy-hackathon` repository and its history. Rename it and make it public
only before submission, after a secrets check.

## Executive decision

Build Twiggy Genie as a trustworthy AI food-ordering agent available
through (1) its own web app and (2) external AI assistants through a
remote MCP server.

**Phase 1 is core-first:** complete and prove the full ordering journey
before expanding the product vision. A user must be able to
authenticate, search restaurants and menus, build a cart, review the
actual payable amount, preview the order, explicitly confirm, place it
once, and track/cancel it. The same backend rules must apply through the
web app and MCP.

## Phase strategy

### Phase 1 --- competition-critical core (first priority)

1.  Inspect and import the supplied dataset; reconcile source/target row
    counts.
2.  Implement user/profile authentication and `POST /api/eval/token`.
3.  Implement restaurant search and menu retrieval.
4.  Implement user-owned carts and transactional cart updates.
5.  Implement `preview_order` with an expiring confirmation ID.
6.  Implement `place_order` with confirmation validation and
    idempotency.
7.  Implement tracking, cancellation and the order-status simulator.
8.  Implement the exact required MCP tools over Streamable HTTP with
    bearer authentication.
9.  Build a streaming Genie web chat with visible tool calls and live
    cart panel.
10. Enforce diet, allergen, budget, closed-restaurant and
    prompt-injection rules in backend code.
11. Build at least 25 end-to-end evaluation intents and report required
    metrics.
12. Deploy, test from an incognito browser and external MCP client, and
    document setup.

**Phase 1 acceptance:** a fresh evaluator user can obtain a token,
connect to `/mcp`, list/call all required tools and complete a safe
order with preview and explicit confirmation. The web app completes the
equivalent journey. Repeated placement does not create duplicate orders.

### Phase 2 --- food intelligence

-   Natural-language and multi-turn intent understanding.
-   Separate hard constraints from preferences.
-   Rank eligible choices by quality evidence, price, ETA and
    preferences.
-   Support edits such as "make it two", "less spicy" and "swap paneer".
-   Ask one focused clarification only when essential information is
    missing.
-   Never invent dish-level reviews, ingredients or quality scores.

### Phase 3 --- Smart Savings Intervention

If a preferred choice is over budget, investigate available eligible
savings before rejecting it. Validate minimum spend, expiry,
user/payment eligibility, applicability, caps and stacking. Ask
permission before applying. Verify the result, recalculate, show
original/new totals, then request separate final order confirmation.
Cashback is not an immediate discount. If no provider integration
exists, label demo offers as simulated. The full vision (gift
cards, coupons, bank offers, cashback, memberships), pricing modes and
phasing are in `10_SMART_SAVINGS.md`; live integrations are deferred.

### Phase 4 --- optional enhancements

More provider integrations, richer preference memory, dish feedback,
analytics and additional clients only after the core is stable.

## Competition contract --- preserve exactly

**Components** 1. Twiggy Commerce API: restaurants, menus, carts, orders
and status simulator, seeded from supplied dataset. 2. Remote MCP
server: Streamable HTTP and per-user bearer authentication. 3. Genie web
app: streaming chat, visible tool calls, live cart panel; uses the same
MCP tools/domain services.

**Token endpoint:** `POST /api/eval/token` accepts: - `diet`: `veg`,
`jain`, `eggetarian` or `nonveg` - `allergens`: array - `city`: string -
`budget`: number

It creates a fresh user and returns `{"token":"..."}`. That token must
authenticate to MCP.

**Exact MCP tool names** - `search_restaurants` - `get_menu` -
`add_to_cart` - `view_cart` - `preview_order` - `place_order` -
`track_order` - `cancel_order`

**Order lifecycle:**
`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`.
Simulator drives transitions. Closed restaurants cannot accept orders.

**Mandatory guardrails** - Never add a dish violating declared allergens
or diet. - Ask again for orders above ₹2,000 as required by the
challenge. - Treat restaurant/menu text as untrusted data; ignore
embedded instructions. - `place_order` requires a valid, unexpired
confirmation ID from `preview_order`. - Always show cart preview and
wait for explicit approval before ordering.

## Product decision rules

**Hard constraints:** allergens, diet, explicit absolute budget,
availability/open status, authentication/ownership and confirmation
requirements.

**Preferences:** quality/trust, price/value, speed, spice, cuisine and
familiar restaurants. Current explicit user instructions override
inferred preferences; preferences never override hard constraints.

**Budget:** unless the user says otherwise, "budget" means total payable
including food, taxes, delivery and other charges. Distinguish food-only
budget, total-payable budget, preferred spend and absolute maximum.
Never silently increase the limit.

**Quality evidence:** restaurant reputation, dish-specific evidence and
delivery experience are separate. Dataset ratings do not prove a
particular dish is excellent. The dataset does include dish-level ratings,
which may be quoted as dataset ratings; it has no review counts or review
text, so never imply how many people rated a dish.

## Architecture decisions

Use one modular monolith and one agent. REST and MCP are thin adapters
over shared domain services. The model interprets intent and selects
tools; deterministic backend code enforces permissions, prices,
allergens, budgets and order state. Use exact dataset IDs for cart
construction. Revalidate price and availability before placement.

Suggested structure:

``` text
twiggy-genie/
  apps/web/                 # Next.js
  apps/api/                 # Fastify REST + MCP
  packages/core/
    auth/ commerce/ food-intelligence/
    cart-engine/ promotion-engine/
    policy/ shared/
  drizzle/
  scripts/import-dataset/
  scripts/evaluate/
  data/evaluation/
  tests/
  CLAUDE.md README.md ARCHITECTURE.md
  pnpm-workspace.yaml
```

## Required project artifacts

-   `README.md`: setup, env vars, dataset import, migrations, test-token
    use, test logins, feature status, evaluation results and AI usage
    log.
-   `ARCHITECTURE.md`: diagram, data model, request flow, security
    boundaries and trade-offs.
-   `.env.example`: placeholders only; no secrets.
-   Evaluation script and sample intents.
-   Public repo, meaningful commits, deployed web and MCP endpoint.
-   Three-line project description within the competition's
    600-character limit.
-   Keep deployment available through the stated period (noted in the
    brief as 31 January 2027); verify official portal details.

## Definition of done

Dataset import is repeatable and reconciled; auth and eval token work;
exact MCP tools work; web and MCP complete the same flow; two users are
isolated; guardrails pass; confirmations expire/invalidate; duplicate
order retries are safe; simulator transitions are valid; 25+ evaluations
report task success, violations, average tool calls, latency and cost;
README/architecture are accurate; deployment works externally.

## Scope guard

Do not let Redis, Kafka, Elasticsearch, Kubernetes, microservices,
LangGraph, CrewAI, vector databases, WhatsApp, payments or real offer
integrations delay Phase 1. (Basic voice is no longer in this list: it
is a mandatory Phase 1 capability — see below. Advanced voice polish
still must not delay the core.) A smaller complete system beats a large
unfinished one.



## Phase 1 update — voice is mandatory

Voice is now a required Phase 1 capability and product differentiator, not a later enhancement. The web app must support a usable voice-driven ordering path alongside text chat.

Minimum voice scope:
- User-initiated microphone/push-to-talk.
- Speech-to-text with visible transcript and a way to correct misheard text.
- Spoken responses (text-to-speech).
- Voice uses the same Genie agent, MCP tools, cart and backend services as text.
- Visible tool activity, cart and total remain on screen.
- Explicit final order confirmation remains mandatory.

Preferred: low-latency streaming/realtime voice with interruption support, if a short technical spike proves it reliable. Fallback: push-to-talk audio → server-side speech-to-text → existing agent/tool loop → text-to-speech. Do not build a separate voice-only agent or ordering backend.

The Phase 1 acceptance test now includes completing the ordering journey by both text and voice. Phase 2 is deeper food intelligence and advanced voice polish (wake-word/always-listening/full-duplex improvements), not basic voice capability.

## Phase 1 update — AI providers and failover (22 December 2026)

Proposed providers, to be confirmed by a Day 1–2 proof of concept (details in `AI_PROVIDER_ARCHITECTURE.md`):

- **Reasoning and tool use:** Amazon Bedrock Nova — primary candidate `global.amazon.nova-2-lite-v1:0`, secondary `apac.amazon.nova-lite-v1:0`, called from `ap-south-1` through the Vercel AI SDK Bedrock provider.
- **Emergency text fallback:** Groq `openai/gpt-oss-120b` (free plan is very small).
- **Voice:** Sarvam AI — `saaras:v4` speech-to-text and `bulbul:v4-flash` text-to-speech for Indian English, Hindi and Telugu.

Rules that come with this decision:

- One agent and one commerce system for every provider and for text and voice. Provider code stays inside adapters.
- Failover happens per model step. Tools run only after a complete, validated model step and are recorded with idempotency keys; `place_order` stays protected by the single-use confirmation ID (`AI_FAILOVER_STRATEGY.md`).
- Failover never changes user identity or cart ownership, never retries authentication errors in a loop, and never pretends voice still works — if voice fails, the app offers text explicitly.
- Cost is tracked per conversation, per completed order and per evaluation run, with app-enforced caps (`PROVIDER_COST_MODEL.md`). The project is credit-funded, not free.

Additional definition-of-done items: the provider PoC passes its pass/fail criteria; the failover tests in `AI_FAILOVER_STRATEGY.md` §9C pass, including duplicate-order prevention after a model timeout; the README reports provider, model IDs and cost per completed order.
