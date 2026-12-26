# Twiggy Genie — instructions for Claude Code

AI food-ordering agent for the India AI Open competition (public rules page, read 23 Dec 2026: submit by **26 Dec 2026, 11:59 PM**). Start with `README.md` and `ARCHITECTURE.md`; guides live in `docs/`. Record decisions in `docs/decisions.md`, short and with an example. Write all documents in plain words, keep one place for each fact, and do not add planning documents.

## Current phase

The ordering API, `/mcp`, evaluations, chat agent (tested with real Nova 2 Lite) and web page are on `main`; the API and website run on two Vercel projects, and every merge into `main` deploys them (TD-61). Neon is migrated, imported and has its restricted login: do not repeat those steps. Any change to Neon needs the team's approval each time. The team approved local development of the ordering features on 23 Dec 2026. Deploying, merging and paid services still need approval. Voice is an optional bonus (TD-60): it is built, and appears only where `SARVAM_API_KEY` is set (`docs/voice.md`). A floating Genie on every page sends what it hears to the same chat. It stays silent until called. A spoken order needs "yes, place the order", or a second yes to the server's own question; above ₹2,000 only the button works (TD-65, TD-74). After a yes the server places the order without a model, and dishes from two restaurants become two orders, one after the other (TD-75).

Group orders, "your usual", ideas for hour and weather, live order updates and Hinglish allergy words are TD-66 to TD-70. None of them is a tool. Group orders end in the host's own cart through `addToCart`; never tell a friend which rule of the host hides a dish.

The first page is a scroll story made from Blender frames (`apps/web/scripts`), without a menu bar (TD-71). Every dish photo needs a free licence and an entry in `apps/web/app/credits/photos.ts`; a vegetarian dish never shows meat, fish or egg.

## Never change (competition contract)

- MCP tool names: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- Streamable HTTP MCP endpoint `/mcp` with bearer-token auth; `POST /api/eval/token` (diet, allergens, city, budget → `{"token"}`).
- `place_order` needs a valid, unexpired, single-use confirmation ID from `preview_order`; explicit user approval first; extra confirmation above ₹2,000. Hard budgets are a separate limit on the full payable amount (TD-25).
- User-owned carts/orders; backend-enforced allergen, diet and budget rules; order lifecycle `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` via the simulator; 25+ end-to-end evaluations.

## Architecture rules

- One agent, one commerce system. Text, voice, web and MCP all use the same domain services and policy engine.
- Models propose tool calls; backend code decides. Never trust a model's claim of success.
- Text ordering and MCP come before voice (TD-27).
- AI providers: Bedrock Nova 2 Lite primary, Groq `openai/gpt-oss-120b` text fallback, Sarvam for STT/TTS (TD-19). Provider SDKs are imported only inside adapters.
- A model sees only what `outbound()` in `agent/privacy.ts` returns (TD-55). A new tool field must be added there on purpose. Never log prompts or answers.
- Never call a dish free of an allergen or safe: say "no listed gluten" (`agent/wording.ts`). Store and compare times in UTC, show them in India time (TD-58).
- Never search for food without an allergen that is not saved: the cart and order check only the saved profile, so ask the user to save it (TD-59). Patterns in `policy/exclusions.ts` must stay fast on repeated words.
- Failover is per model step; tools run only after a complete, validated step and are recorded with idempotency keys (TD-12, TD-19). Never retry auth/config errors in a loop. Never pretend voice works when it doesn't.
- Money in integer paise. PostgreSQL transactions for cart/order operations. Money amounts stay within `MAX_PAISE`.
- Change carts only with `changeCart` and create orders only with `placeOrder` (`packages/db/src/orders.ts`). Both the preview and `placeOrder` check diet and allergens, with `safetyProblem` (`packages/core/src/policy`). `packages/db/drizzle/0001_order_integrity.sql` and the function in `0002_snapshot_totals.sql` protect orders; they are hand-written, so never regenerate them. Never edit an applied migration (TD-33, TD-34). Validate offers with `parseOffer` before inserting them (TD-30, TD-31).
- The eight tools are defined once, in `apps/api/src/operations.ts`; REST and MCP both run them. Never return restaurant descriptions: they hold prompt injections. `place_order` takes only `confirmation_id`, as the official brief says: never add an approval argument. In our chat, approval is saved by the web button or a typed "yes" that code reads (`agent/typed-approval.ts`); for MCP see `apps/api/src/mcp-approval.ts` (TD-43, TD-53).
- API, web server and Neon all run in Singapore. No Redis (TD-35, TD-38).
- After a timeout, repeat `placeOrder` only with the same confirmation ID. Set database time limits on the role: Neon ignores them from the client (TD-36). A migration that adds a table also updates `packages/db/sql/app-role.sql` and `rollback.sql`. Never delete users: close them with `deactivateAccount` (TD-44). `0004_keep_order_history.sql` holds a hand-written function: never regenerate it (TD-45).

## Stack

Next.js with AI Elements (not the Vercel Chatbot starter) · own email login (TD-54) · Fastify + TypeScript · PostgreSQL on Neon + Drizzle · Vercel AI SDK (`ai` 7.x) · official MCP TypeScript SDK v2 · Zod · Vitest/Playwright/MCP Inspector · DuckDB for dataset staging · pnpm workspaces.

## Secrets

- Never print, log or commit secrets. `.env`, `.env.*` (except `.env.example`), `.env.local` and `.neon` are gitignored.
- Neon credentials are in `.env.local` (written by `neon init`). App keys (`AWS_*`, `GROQ_API_KEY`, `SARVAM_API_KEY`) go in `.env`, pasted by the user — never ask for them in chat.
- All provider calls are server-side; no keys in browser code.

## Pricing and savings

- Evaluator mode (dataset prices, ₹0 fees, no offers) is mandatory for `/api/eval/token` accounts. Never read the pricing mode or account type from a request or model output.
- Diet and allergen filters run before savings. Cashback and gift cards never count as discounts.

## Data

Facts and gaps: `docs/dataset.md`. Use dish IDs, never names, in carts and orders. `is_open` alone decides order acceptance.

Competition dataset is in `DataSet/twiggy_genie_v1/` and is **not** committed (`DataSet/` is gitignored). Inspect with DuckDB; never invent restaurants, items, prices or offers.

## Commands

`pnpm test` · `pnpm typecheck` · `pnpm build:web` · `pnpm db:generate` · `pnpm db:grants` · `pnpm smoke` · `pnpm speed`. See `docs/developer-guide.md` for setup and database commands. `db:migrate`, `db:grants` and `db:import` require `--target host/database`; never pass it without approval.

## Verification

- Tests use in-memory PostgreSQL, which proves neither Neon compatibility nor safety under concurrent calls. A skipped full-dataset test is not a pass.
- Check provider facts (model IDs, regions, prices, limits) against official docs before relying on them; the docs record what was verified on 22 Dec 2026 and what still needs a PoC.
