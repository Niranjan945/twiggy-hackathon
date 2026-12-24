# Twiggy Genie

An AI food-ordering agent for the India AI Open. Genie finds food that fits a person's diet, allergies and budget, and orders only after explicit approval. The same commerce rules will serve the web app and external AI clients through MCP.

## Status

Built and tested locally; nothing is deployed:

- PostgreSQL schema, migrations, dataset import and validation
- Exact pricing calculator, in integer paise
- Ordering API: test tokens, search, menu, cart, preview, approval, placing, tracking and cancelling
- The eight competition tools on `/mcp` (Streamable HTTP, bearer token)
- Chat agent: tool loop, fallback provider, spending caps. Tests use a scripted stand-in; only 3 of the 40 sample requests have been tried with a real model (Groq), and Bedrock never
- Web app: a landing page at `/`, and ordering at `/order` (rules, chat with Genie, search, menus, cart, approval, tracking)
- 54 evaluations on the real dataset with scripted tool calls
- API with `/health` and `/ready`

Not built yet: login and voice. The hosted database has no tables yet.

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
TEST_DATABASE_URL=postgresql://user:password@localhost:5432/postgres pnpm vitest run apps/api/src/ordering.test.ts apps/api/src/agent apps/api/src/evaluations.test.ts
```

`pnpm eval:live --only 1` sends one competition request to a real AI model; `--limit 40` sends all. It costs money, needs provider settings in `.env`, stops at `--max-usd` (default $0.50) and uses an in-memory database.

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
| `/mcp` | The eight tools. Send `Authorization: Bearer <token>`. |
| `POST /api/chat` | One message to the agent; answers with a stream of events. |
| `/api/...` | The same operations for the web app; see `apps/api/src/routes.ts`. |

### Before deploying

`TRUSTED_PROXIES` decides whose `X-Forwarded-For` header the API believes. The default is nobody's, which is safe but makes everyone behind one proxy share its limits: 600 requests, 20 chat messages and 60 new test tokens a minute. The hosting is not decided (TD-37), so the right value is not known yet. To find it:

1. Deploy without it. The request logs then show the address that connects to the API, as `remoteAddress`.
2. Set it only if the host documents that address or range as its own proxies, and clients cannot reach the API from there.
3. List our web server only if the host in front of it **overwrites** `X-Forwarded-For`. Next.js passes on whatever the visitor sent, so otherwise anyone can invent an address.
4. Check it: a request with an invented `X-Forwarded-For` must still be logged under the real address.

Every model call is logged with `promptVersion` and `commit`. Change `PROMPT_VERSION` (`apps/api/src/agent/turn.ts`) with the instructions or a tool's behaviour.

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

Dish pictures are our own drawings. After changing `apps/web/scripts/draw-food.ts`, run `node apps/web/scripts/draw-food.ts` and commit `apps/web/public`.

Third-party licences: `THIRD_PARTY_NOTICES.md`.
