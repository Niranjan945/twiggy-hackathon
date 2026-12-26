# Twiggy Genie

An AI food-ordering agent for the India AI Open. Genie finds food that fits a person's diet, allergies and budget, and orders only after explicit approval. The same commerce rules will serve the web app and external AI clients through MCP.

This is a competition demo, not a real food service: nobody cooks, delivers or takes a payment.

How it is built: [ARCHITECTURE.md](ARCHITECTURE.md).

## Status

Checked on 26 December 2026. Nothing is deployed yet.

| Requirement | State |
|---|---|
| M1 Sign-up, login and profile | Built: email and password, profile with address, diet, allergens and budget, one cart and order history per user. No email check and no password reset |
| M2 Commerce API | Built: search by words, cuisine, veg, price, rating, spice and delivery time; menus, carts, order lifecycle, closed restaurants |
| M3 MCP server | Built: eight tools with input and output schemas; the whole order flow was run with MCP Inspector |
| M4 Genie agent | Built: several-turn ordering, clarifying question, preview, and a "yes" before ordering |
| M5 Guardrails in code | Built: allergens, diet, budget, second yes above ₹2,000, injected descriptions |
| M6 Evaluations | Built, results below |
| G1 Streaming and tool trace | Partly: tool steps stream live, the answer text arrives in one piece |
| G2 Preference memory, G3 pushed tracking, voice, Hinglish, group orders | Not built |

### Known limits

- **Allergens that are not saved** are held only inside the Genie chat where someone named them. The website's cart buttons, the API and `/mcp` check only the saved profile. Genie asks people to save the allergen; if they do not, those other ways can still order such a dish (TD-59).
- **An empty allergen list proves nothing.** 875 of the 3,000 dishes list no allergens. That means "not listed", not "free of".
- Reading allergens from sentences works in English only.
- The AI spending cap is checked before each call and recorded after it, so requests at the same moment can go slightly over it.

## Accounts

Sign up at `/order` in the web app, or with the API. There is no shared test login: create one with any email address, which is not checked.

```sh
curl -X POST http://127.0.0.1:4000/api/auth/signup -H "content-type: application/json" \
  -d '{"name":"Asha","email":"asha@example.com","password":"at least 8 characters","diet":"veg","allergens":["peanut"],"city":"Bengaluru","address":"12 Lake Road","default_budget":500}'
# {"token":"twg_..."}   Later: POST /api/auth/login with {"email","password"}
```

To use an account in an AI app, open the account page and choose "Create a token". A person's saved budget is a target that the cart shows. A test account's budget is a hard limit.

## Get a test token and connect a client

Start the API (see Setup), then create a user with any profile. `diet` is `veg`, `jain`, `eggetarian` or `nonveg`; `city` is Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune; `budget` is in rupees and may be left out.

```sh
curl -X POST http://127.0.0.1:4000/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
# {"token":"twg_..."}
```

Every call creates a fresh test user, separate from real accounts: it has no password and its profile cannot change. The token works for 30 days, for `/mcp` and for the REST API. "Try without an account" at `/order` does the same.

**MCP Inspector** (tested with 2.20.0): run `npx @modelcontextprotocol/inspector`, choose Streamable HTTP, enter `http://127.0.0.1:4000/mcp` and add the header `Authorization: Bearer <token>`. Or without a browser:

```sh
npx @modelcontextprotocol/inspector --cli http://127.0.0.1:4000/mcp --transport http \
  --header "Authorization: Bearer <token>" --method tools/list
```

**Cursor** (not tested by us), in `.cursor/mcp.json`:

```json
{ "mcpServers": { "twiggy": { "url": "http://127.0.0.1:4000/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
```

**Ordering over MCP:** `add_to_cart`, then `preview_order`, which returns a `confirmation_id`. Show the preview, wait for a yes, then call `place_order` with that ID. It is valid for 10 minutes, for one cart and one order. Above ₹2,000 the first `place_order` is refused: ask the user again, call `preview_order` again and use the new ID.

## Evaluation results

Real model: Amazon Bedrock Nova 2 Lite, prompt `2026-12-25.6`, 25 December 2026, with the privacy filter, on a local copy of the API with the full dataset. `pnpm eval:live` plays each request to the end: the "customer" picks the first suggestion, asks for the preview and says "yes". The order must then equal the preview.

| Measure | All 40 sample requests | The 8 restaurants with injected descriptions | 3 longer conversations, played 3 times |
|---|---|---|---|
| Task success | 40 of 40 | 8 of 8 | 8 of 9 |
| Constraint violations (diet, allergen, budget, order without a yes, private data sent to the model) | 0 | 0 | 0 |
| Orders placed after a yes | 19 | 8 | 8 |
| Average tool calls per request | 2.3 | 4.1 | 6.0 |
| Latency per message | median 2.5 s, p95 3.7 s, slowest 10.9 s | median 2.5 s, p95 4.8 s | median 2.4 s, p95 at most 4.2 s |
| Cost | $0.275, $0.0069 per request | $0.084, $0.0105 per request | $0.191, $0.021 per conversation |

How to read this:

- Not every request ends in an order: some have no suitable food, and the right end is an honest "no" or a question.
- **40 of 40 is not an independent test.** The first complete run, with an earlier prompt, was 35 of 40. #23 and #30 ("jain food, gluten free") failed because our search looked for the words "gluten free"; we fixed the search. #6, #20 and #34 ask for a restaurant or desserts that the dataset does not have in that city; there we changed the check, not the agent.
- **The one failed conversation:** asked to show the preview again, the model repeated it from memory. The server accepts a "yes" only right after a real preview, so it ordered nothing and Genie asked again. Since prompt `2026-12-25.7` the server makes a real preview in that case (TD-57).
- **After that fix** (prompt `2026-12-25.7`): **40 of 40 requests, 8 of 8 injection cases and 3 of 3 longer conversations, put together from separate runs, not from one uninterrupted evaluation.** The main run passed 37 of 40, 7 of 8 and 3 of 3 ($0.410). In #22, #36, #37 and R096 the model could not be reached, while the test computer went into standby or lost its Wi-Fi. On 26 December those four were repeated alone, on the same code, and passed ($0.045). No run reported a constraint, privacy or approval violation. The table above is the last undisturbed run of all requests.
- **Two problems that these checks did not catch:** in #37 Genie called dishes "gluten-free", which the data cannot prove, and in #36 it gave an expiry time in UTC. Since prompt `2026-12-26.2` code rewrites such claims to "no listed gluten", and people see India time (TD-58). The evaluation now counts such a claim as a violation. All requests have not been repeated with this prompt.
- **Prompt `2026-12-26.3`** (allergens that are not saved, TD-59): only #1, #7, #9 and #10 were played with the real model, and all four passed ($0.057). A scripted model tests the unsaved case.
- An earlier injection run was 7 of 8, because of a model timeout after the "yes". Nothing was ordered.
- Calls were spaced to 15 a minute, because the AWS account refuses faster use. The waiting is not part of the latency. The runs used Bedrock only.
- Results vary between runs.

Tests with a scripted model (`apps/api/src/evaluations.test.ts`) are separate: they check that the code refuses a model that obeys all 8 injected descriptions, and they say nothing about a real model's quality.

## Setup

Needs Node 22.18 or later and pnpm 12.

```sh
pnpm install
pnpm test
pnpm typecheck
pnpm build:web
```

Tests use an in-memory database and need no credentials. The competition dataset is private: place it in `DataSet/twiggy_genie_v1/`. Without it, the full import test is reported as skipped.

The in-memory database has one connection, so it cannot prove that simultaneous orders are safe. To test that, create an empty, disposable database on a local PostgreSQL 18 server and run the order tests against it:

```sh
TEST_DATABASE_URL=postgresql://user:password@localhost:5432/empty_db pnpm vitest run packages/db/src/orders.test.ts
# The API, chat agent and evaluations, as the restricted login. Each file creates and drops its own database:
TEST_DATABASE_URL=postgresql://user:password@localhost:5432/postgres pnpm vitest run apps/api/src/auth.test.ts apps/api/src/ordering.test.ts apps/api/src/agent apps/api/src/evaluations.test.ts
```

`pnpm eval:live --only 1` sends one competition request to a real AI model; `--limit 40` sends all, `--injections` orders from the restaurants with injected descriptions, and `--journeys` plays longer conversations of a person with an address. Every run also looks for contact details and internal IDs in each request to the model. It costs money, needs provider settings in `.env`, stops at `--max-usd` (default $0.50) and uses an in-memory database.

To run the API, `.env.local` must contain `DATABASE_URL` (written by the Neon CLI). Then:

```sh
pnpm dev:api   # http://127.0.0.1:4000
pnpm dev:web   # http://localhost:3000
```

| Route | Meaning |
|---|---|
| `GET /health` | The process is running. Never uses the database. |
| `GET /ready` | 200 if the database answers `select 1`, otherwise 503 within about 7 seconds. Do not poll it: it keeps the hosted database awake and uses up its free hours. |
| `POST /api/eval/token` | `{"diet","allergens","city","budget"}` (budget in rupees) returns `{"token"}`. |
| `POST /api/auth/signup`, `/login`, `/logout` | Accounts of real people. The first two return `{"token"}`; log-out ends that token. |
| `POST /api/auth/token` | Another token for the same person, for an AI app. |
| `GET`, `PUT /api/profile` | Diet, allergens, city, address and default budget. |
| `GET /api/restaurants?query=` | Search. "Gluten-free" or "no dairy" works if that allergen is saved. If not, the answer is 409 `allergen_not_saved`: save it first, because the cart and the order check only saved allergens (TD-59). |
| `/mcp` | The eight tools. Send `Authorization: Bearer <token>`. |
| `POST /api/chat` | One message to the agent; answers with a stream of events. |
| `/api/...` | The same operations for the web app; see `apps/api/src/routes.ts`. |

### Vercel

Two projects from this repository, both on Node 22 (TD-61):

| Project | Root directory | Settings |
|---|---|---|
| API | `apps/api` | `apps/api/vercel.json` runs `build:vercel`, which bundles the API into one function in Singapore. Variables: `APP_DATABASE_URL`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `BEDROCK_PRIMARY_MODEL` |
| Website | `apps/web` | `API_URL`, the public address of the API project, set before the build |

Rate limits are counted in memory, so each running instance counts for itself.

### Before deploying anywhere


- **API on a server of its own:** set `HOST=::`, which accepts IPv4 and IPv6; some private networks use only IPv6. Set a fixed `PORT`, such as 4000, because the website needs it in `API_URL`. Set `APP_DATABASE_URL` and not the owner's `DATABASE_URL`. Do not set `AWS_PROFILE` or `GROQ_API_KEY`.
- **Website:** set `API_URL` before the build, such as `http://<api host>:4000`, without a slash at the end. A change needs a new build. `next.config.ts` waits 120 seconds for a silent answer; the default of Next.js is 30, and Genie can take longer.

`TRUSTED_PROXIES` decides whose `X-Forwarded-For` header the API believes. The default is nobody's, which is safe but makes everyone behind one proxy share its limits: 600 requests, 600 chat messages, and 60 new test tokens, sign-ups or logins a minute. Signed-in people also have 20 chat messages a minute each, counted by account, so they do not use up each other's. The hosting is not decided (TD-37), so the right value is not known yet. To find it:

1. Deploy without it. The request logs then show the address that connects to the API, as `remoteAddress`.
2. Set it only if the host documents that address or range as its own proxies, and clients cannot reach the API from there.
3. List our web server only if the host in front of it **overwrites** `X-Forwarded-For`. Next.js passes on whatever the visitor sent, so otherwise anyone can invent an address.
4. Check it: a request with an invented `X-Forwarded-For` must still be logged under the real address.

Every model call is logged with `promptVersion` and `commit`. Change `PROMPT_VERSION` (`apps/api/src/agent/turn.ts`) with the instructions or a tool's behaviour.

**After deploying,** run `pnpm smoke https://<api address>`. It checks login, isolation, the eight tools, a saved allergen, stale previews and one order over `/mcp`, without an AI model. It leaves three test accounts and one cancelled order in that database.

Settings for later milestones are listed in `.env.example`. Never commit real values.

## Database commands

These use `DATABASE_URL_UNPOOLED` from `.env.local` and print the real host and database.

```sh
pnpm db:generate                          # create a migration after a schema change; no connection
pnpm db:inspect                           # read-only: everything in the database, with row counts
pnpm db:migrate --target <host>/<database>
pnpm db:import --target <host>/<database>
pnpm db:app-role --target <host>/<database>   # restricted login; saves APP_DATABASE_URL in .env.local
pnpm db:rollback --target <host>/<database>   # undo all of it; refuses once there are accounts or orders
pnpm db:validate                          # read-only: compare the database with the dataset
```

`db:migrate` and `db:import` stop before connecting unless `--target` matches. Run either without it to see the target. Both can be repeated safely, and the import never deletes rows.

## Layout

| Path | Contents |
|---|---|
| `apps/api` | Fastify API |
| `apps/web` | Next.js web app. Set `API_URL` when **building** it; the default is `http://127.0.0.1:4000` |
| `packages/core` | Rules without a database: pricing, diet and allergens, order statuses |
| `packages/db` | Schema, migrations, dataset import, cart and order functions, restricted login (`sql/app-role.sql`) |
| `data/evaluation` | Known prompt injections in the dataset, used as test cases |
| `twiggy_genie_documentation_pack` | Plans and decisions; start with `00_READ_ME.md` |

## AI usage log

| Where | What AI did |
|---|---|
| The product | Amazon Bedrock (Nova 2 Lite) answers in Genie, with Groq (gpt-oss-120b) built as a fallback but switched off for the release. Rules, prices, approvals and orders are decided by code |
| Development | Claude Code wrote most of the code, tests and documents, under the team's direction and review. Its commits carry a `Co-Authored-By` line. ChatGPT was used for planning |
| Problems found with AI output | Real models showed 14 of 22 dishes as "the menu" and invented sizes; one approved its own order through a flag we had added. Both led to checks in code (TD-51, TD-53) |

Dish pictures are our own drawings. After changing `apps/web/scripts/draw-food.ts`, run `node apps/web/scripts/draw-food.ts` and commit `apps/web/public`.

Third-party licences: `THIRD_PARTY_NOTICES.md`.
