# Developer guide

## Run it on your computer

You need Node 22.18 or later and pnpm 12.

```sh
pnpm install
pnpm test        # needs no passwords and no internet
pnpm typecheck
pnpm dev:api     # http://127.0.0.1:4000
pnpm dev:web     # http://localhost:3000
```

`dev:api` needs a database address: `DATABASE_URL` or, better, the restricted `APP_DATABASE_URL`, in `.env.local`. Copy `.env.example` to `.env` for the AI settings. Never commit either file.

The contest's food data is private. Put it in `DataSet/twiggy_genie_v1/`. Without it, the full import test is skipped.

## Connect an AI app

1. Get a token. Each call makes a new test account, and the token works for 30 days:

   ```sh
   curl -X POST https://twiggy-genie-api-beryl.vercel.app/api/eval/token \
     -H "content-type: application/json" \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   # {"token":"twg_..."}
   ```

   - `diet`: `veg`, `jain`, `eggetarian` or `nonveg`
   - `city`: Bengaluru, Mumbai, Delhi, Hyderabad, Chennai or Pune
   - `budget`: in rupees, a hard limit; may be left out

2. Try it with MCP Inspector:

   ```sh
   npx @modelcontextprotocol/inspector --cli https://twiggy-genie-api-beryl.vercel.app/mcp \
     --transport http --header "Authorization: Bearer <token>" --method tools/list
   ```

3. Or add it to an assistant. In Claude Code (tested on 26 December 2026):

   ```sh
   claude mcp add --transport http twiggy https://twiggy-genie-api-beryl.vercel.app/mcp --header "Authorization: Bearer <token>"
   ```

   In Cursor, in `.cursor/mcp.json` (not tested by us):

   ```json
   { "mcpServers": { "twiggy": { "url": "https://twiggy-genie-api-beryl.vercel.app/mcp", "headers": { "Authorization": "Bearer <token>" } } } }
   ```

A person with a real account gets a token on the account page, with "Create a token".

### Placing an order

1. `search_restaurants`, then `add_to_cart` with a dish ID.
2. `preview_order` returns a `confirmation_id`. It works once, for 10 minutes, for exactly this cart.
3. Show the preview and wait for the person's yes.
4. `place_order` with that ID.

Above ₹2,000 the first `place_order` is refused. Ask again, make a new preview and use the new ID.

The other tools are `get_menu`, `view_cart`, `track_order` and `cancel_order`.

## Addresses of the API

| Address | Purpose |
|---|---|
| `GET /health` | Is the service running? |
| `GET /ready` | Does the database answer? Do not call it on a schedule: it keeps the free database awake |
| `POST /api/eval/token` | A test account |
| `POST /api/auth/signup`, `/login`, `/logout`, `/token` | Real accounts |
| `GET`, `PUT /api/profile` | Diet, allergies, city, address and budget |
| `GET /api/restaurants?query=paneer` | Search. "No dairy" works only if dairy is saved; otherwise the answer is 409 `allergen_not_saved` |
| `POST /api/chat` | One message to Genie, answered as a stream |
| `GET /api/orders/latest/live` | The latest order as a stream: a message for each new status |
| `GET /api/suggestions` | Someone's usual dish, and ideas for the hour and the weather |
| `POST /api/groups`, then `/api/groups/:code/join`, `/picks`, `/checkout` | Group orders |
| `/mcp` | The eight tools |

The rest is in `apps/api/src/routes.ts`.

## Check your work

| Command | What it does | Cost |
|---|---|---|
| `pnpm test` | All automatic tests | Free |
| `pnpm smoke <api address>` | 19 checks of a running service. Leaves three test accounts and one cancelled order | Free |
| `pnpm speed <api address>` | Measures how fast it answers. Leaves one test account | Free |
| `pnpm eval:live --only 1` | Sends one sample request to the real AI. `--limit 40` sends all, `--injections` tests the menu tricks, `--journeys` plays longer talks | Paid; stops at `--max-usd`, $0.50 by default |

The normal tests use a small built-in database with one connection. To test orders placed at the same moment, use an empty PostgreSQL 18:

```sh
TEST_DATABASE_URL=postgresql://user:password@localhost:5432/empty_db pnpm vitest run packages/db/src/orders.test.ts
```

## Database commands

They use the owner's address, `DATABASE_URL_UNPOOLED`, from `.env.local`.

```sh
pnpm db:inspect                               # look only
pnpm db:validate                              # look only: compare with the food data
pnpm db:generate                              # write a new migration after changing the schema
pnpm db:migrate  --target <host>/<database>   # create or update the tables
pnpm db:app-role --target <host>/<database>   # create the restricted login
pnpm db:grants   --target <host>/<database>   # after a new table: give that login its rights
pnpm db:import   --target <host>/<database>   # load the food data
pnpm db:rollback --target <host>/<database>   # undo everything; refuses once there are accounts or orders
```

Without the right `--target` they stop before changing anything. For a new database, run `migrate`, `app-role` and `import` in that order. For a new version with new tables, run `migrate` and `grants` **before** the new code goes online.

## Putting it online

Both parts run on Vercel with Node 22. Every merge into `main` puts the new version online.

| Project | Folder | Settings |
|---|---|---|
| API | `apps/api` | `APP_DATABASE_URL`, `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `BEDROCK_PRIMARY_MODEL` |
| Website | `apps/web` | `API_URL`, the address of the API without a slash at the end. A change needs a new build |

- Never use the owner's `DATABASE_URL` for the running service.
- Do not set `GROQ_API_KEY`: the spare AI is switched off in this release.
- On a server of its own, the API also needs `HOST=::` and a fixed `PORT`.
- Request limits are counted in the memory of each running copy. Visitors who come through one proxy share the limit of its address, unless `TRUSTED_PROXIES` names that proxy. Only name a proxy that overwrites `X-Forwarded-For`.
- Afterwards, run `pnpm smoke`.

## Changing things

- After changing Genie's instructions or a tool's behaviour, change `PROMPT_VERSION` in `apps/api/src/agent/turn.ts`.
- The 3D food on the landing page comes from `apps/web/scripts/biryani.py` (Blender) and `pack_story.py`. Both say at the top how to run them. The page itself is drawn by `apps/web/app/scene.ts`.
- A new food photo needs a free licence, a large and a small copy in `apps/web/public/food`, and a line in `apps/web/app/credits/photos.ts`. Never show meat, fish or egg for a vegetarian dish.
