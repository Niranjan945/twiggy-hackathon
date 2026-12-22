# Twiggy Genie --- Goals, Non-Goals and Assumptions

## Product goal

Twiggy Genie is an AI food-ordering agent that understands a user's food
request, finds suitable options, respects restrictions and budget,
builds a cart, explains the actual payable amount and places an order
only with permission. It works in its own web app and through external
AI clients over MCP.

**Product promise:** "Tell Twiggy Genie what you feel like eating. It
finds suitable options, respects your restrictions and budget, helps you
get good value, and never places an order without your approval."

## Goals

### Competition

-   Meet every mandatory challenge requirement.
-   Preserve exact endpoint and MCP tool contracts.
-   Pass hidden allergen, budget and prompt-injection cases.
-   Provide both web and MCP experiences.
-   Run 25+ end-to-end evaluation intents and report success,
    violations, average tool calls, latency and cost.
-   Deploy and document the system.

### User experience

-   Understand natural-language requests and multi-turn edits.
-   Discover restaurants/menus without inventing facts.
-   Respect diet and declared allergens.
-   Compare quality, price and ETA transparently.
-   Make budget trade-offs clear.
-   Show cart, charges, discounts and final total.
-   Require explicit confirmation before order placement.
-   Track/cancel where supported.

### Engineering

-   Deterministic backend enforcement.
-   Shared REST/MCP services.
-   Multi-user isolation.
-   Transactional cart/order operations.
-   Idempotent order placement.
-   Observable failures and measurable latency.

## Non-goals for Phase 1

Not a complete food-delivery marketplace; no guaranteed live fleet GPS,
real payment collection, guaranteed live reviews, live dish ratings
(the dataset's static dish ratings are used),
bank/coupon/gift-card integration without provider access, wake-word or
always-listening voice, WhatsApp or native mobile app. (Basic
push-to-talk voice ordering is a Phase 1 goal --- see the voice section
below.) No microservices, Kubernetes, Kafka,
complex multi-agent system or vector database.

## Product rules

**Hard constraints:** allergens, diet, explicit maximum budget,
item/restaurant availability, authentication/ownership and confirmation
requirements.

**Preferences:** quality/trust, value, delivery speed, spice, cuisine
and familiar restaurants. Current explicit instruction overrides
inferred preferences. Preferences never override hard constraints.

**Budget:** unless specified otherwise, "budget" means total payable
including subtotal, taxes, delivery and other charges. Keep food-only
budget, total-payable budget, preferred spend and absolute maximum
distinct. Never silently increase the limit.

**Evidence:** restaurant reputation, dish evidence and delivery
experience are separate. Dish ratings exist in the dataset, but review
counts do not. If dish-level evidence is absent, say so. Do
not fabricate ratings, review counts, ingredients or popularity.

**Allergen uncertainty:** missing allergen information is not proof of
safety. Ask or exclude according to policy; never guarantee safety
without evidence.

## Supported diets

`veg`, `eggetarian`, `jain` and `nonveg`. The mapping to dataset fields is in
`09_DATASET.md`.

## Smart Savings vision

Full design, pricing modes and phasing: `10_SMART_SAVINGS.md`.

Do not immediately reject a preferred item just because it is slightly
over budget. Investigate supported offer sources; validate minimum
spend, expiry, eligibility, payment requirements, applicability, caps
and stacking; calculate the actual total; ask permission; apply; verify;
recalculate; show original/new totals; then ask separately for order
confirmation.

Future cashback is not an immediate discount. If no real provider is
connected, offers in a demo must be labelled simulated. Never claim live
offers without a source.

## User-control assumptions

-   Search/recommendation does not authorize purchase.
-   Adding to cart is not placing an order.
-   Approval to apply an offer is not order approval.
-   Final confirmation must be explicit.
-   If quote changes, ask again.
-   A failed tool call must not be described as success.
-   No duplicate order on retry.

## Data/integration assumptions

-   Competition dataset is the initial restaurant/menu source.
-   Dataset may not include live offers, full reviews, nutrition or
    complete ingredient/allergen data.
-   Competition simulator drives order status.
-   No real delivery-provider or payment integration is assumed.
-   Eval token creates a fresh user/profile.
-   External MCP clients authenticate with bearer token.
-   Actual dataset schema and counts must be verified before final table
    mapping.

## Competition contract/assumptions

-   `POST /api/eval/token` accepts diet (`veg`, `jain`, `eggetarian`,
    `nonveg`), allergens, city and budget; creates a user and returns a
    token.
-   MCP endpoint `/mcp`.
-   Exact tools: `search_restaurants`, `get_menu`, `add_to_cart`,
    `view_cart`, `preview_order`, `place_order`, `track_order`,
    `cancel_order`.
-   Lifecycle:
    `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`.
-   Closed restaurants cannot accept orders.
-   At least 25 end-to-end intents and required metrics.
-   Competition brief stated deadline 27 Dec 2026, 11:59 PM IST and
    availability through 31 Jan 2027; verify official portal before
    submission.

## Success measures

-   Web and external MCP can complete the same order journey.
-   No known diet/allergen violations in tests.
-   No cross-user data access.
-   No duplicate orders under retry/concurrency.
-   Expired/stale confirmations are rejected.
-   Closed/unavailable items are rejected.
-   Simulator transitions are valid.
-   Evaluation is repeatable and reports required metrics.
-   Recommendations respect hard constraints and are honest about
    evidence.
-   Budget includes all charges and does not silently change.



## Voice-agent goals and assumptions

Voice is mandatory in the Phase 1 web app because it is an intentional differentiator. Minimum scope is push-to-talk speech input, visible transcript, spoken response and complete tool-driven ordering. Voice is an interaction channel over the same Genie agent, MCP tools, cart and backend policy—not a separate agent or order implementation.

Proposed provider (22 Dec 2026): Sarvam AI for Indian English, Hindi and Telugu, confirmed or rejected by the PoC (browser compatibility, latency, accent and food-name recognition, pricing, integration complexity). Prefer realtime streaming with interruption only if proven feasible. Fallback is audio capture → speech-to-text → existing text agent → text-to-speech.

## AI provider goals and assumptions (added 22 December 2026)

**Goals:** the agent is not tied to one model provider; a provider outage degrades service honestly instead of breaking ordering safety; cost per completed order is measured and reported.

**Assumptions (each must be checked):**

- About US$100 of AWS credits exist **and** list Amazon Bedrock as an eligible service. Unverified until checked in AWS Billing; Marketplace-billed models (e.g. Claude on Bedrock) are likely not covered.
- Nova 2 Lite or Nova Lite v1 is reliable enough for multi-step tool calling. Unverified until the PoC (`AI_FAILOVER_STRATEGY.md` §9A).
- The Sarvam ₹100 signup credit is enough for the PoC, voice evaluation cases and the demo, not for wider use.
- The Groq free plan is an emergency fallback, not capacity.
- AWS credits do not pay for Sarvam or Groq.
- Prices and limits were verified on 22 Dec 2026 and can change.

**Non-assumptions:** the project is not free; trial credits are not permanent; Groq does not provide our speech features; a model's statement that an action succeeded is never treated as success.

Voice must not bypass visible cart, price breakdown or explicit final order confirmation. Wake-word/always-listening and advanced full-duplex behavior are not guaranteed in Phase 1.
