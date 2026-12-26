# Twiggy Genie — Technical Decisions Log

Each entry: decision, status, reason, consequences. Status is one of **Accepted**, **Proposed (needs PoC)** or **Superseded**. Newest first.

## TD-61 — Both parts run on Vercel
**Status:** Accepted by the team. **Date:** 26 Dec 2026. Replaces TD-37.
Railway refused the account without a paid plan, and Render's free services sleep. The API is bundled with esbuild into one Vercel function (`apps/api/scripts/build-vercel.ts`, Build Output API) in Singapore, beside Neon. `src/vercel.ts` hands each request to the same Fastify app that `src/server.ts` starts, so nothing else differs. Carts, approvals, orders and conversations are in the database; only the rate limits are in memory, for each instance. Vercel's free plan is for personal, non-commercial use.

An answer that says an order is further along than it is ("on its way" when it was only placed) is replaced with the server's facts (`claimsProgress` in `agent/answer.ts`): 7 of 61 real Nova answers did so.

## TD-60 — Voice is a bonus and is not in this release
**Status:** Accepted by the team. **Date:** 26 Dec 2026. Replaces TD-41 and TD-01.
The official brief lists voice among the optional bonuses, after the mandatory parts. Nothing reads the Sarvam settings, so no voice feature is offered or claimed.

## TD-59 — An allergen must be saved before Genie looks for food without it
**Status:** Proposed (built locally, waiting for review). **Date:** 26 Dec 2026.
- "Gluten-free", "without dairy", "no peanuts", "allergic to soy" and similar words are read by code (`packages/core/src/policy/exclusions.ts`) for all seven allergens, not searched for as dish names.
- **Saved in the profile:** the search works, and the saved rule is enforced in search, menu, cart, preview and `placeOrder`, as before.
- **Not saved:** search refuses with `allergen_not_saved` (409) and asks the person to save it. It shows no filtered dishes, because the cart and the order check the saved profile only: a filtered search would promise something that nobody checks later.
- **In the chat** this holds for the whole conversation. Until the allergen is saved, code stops search, menu, adding, preview and placing, whatever the model does. Naming an allergen also makes an earlier preview useless. Looking at the cart, tracking, cancelling and removing dishes still work. Only the person's own message "allow dairy" takes the wish back.
- Not chosen: saving a wish for one order on the cart. It needs a new column, so a migration on Neon, which was not approved.
- **Limits:** the website's own buttons and `/mcp` do not know what was said in the chat or to another assistant. Someone who was asked to save an allergen and does not can still add such a dish there. The words are read in English; in other languages the instructions tell the model to pass them on in English. A test account's profile is fixed, so it needs a new token that includes the allergen.

## TD-58 — "No listed gluten", never "gluten-free", and times in India time
**Status:** Proposed (built locally, waiting for review). **Date:** 26 Dec 2026.
- The dataset says which allergens a restaurant lists. It never proves that a dish is free of one. Nova wrote "gluten-free" although the instructions forbid it, so code now rewrites such claims in every answer (`agent/wording.ts`), for all seven allergens and everyday words such as "milk" and "nut". Denials such as "I can't promise that it is gluten-free" stay.
- If an answer says that an allergen is not listed for a dish that does list it, the person sees the server's own list instead.
- The diet and allergen rules that keep a dish out of a cart did not change and do not read any wording.
- Expiry and order times are shown in India time (`Asia/Kolkata`, through `Intl`), in the chat and on the website. The database, the API, `/mcp` and every comparison keep UTC. The `/mcp` instructions ask other assistants for the same wording and time zone, but we cannot check them.
- Limits: the rewriting reads English. In other languages only the instructions forbid the claim. Unusual wording can still pass.

## TD-57 — A repeated preview is always a real one
**Status:** Proposed (built locally, waiting for review). **Date:** 25 Dec 2026.
- Asked to show the preview again, Nova once repeated the old one from memory. A yes counts only right after a real preview (TD-53), so the server refused it, and Genie then asked the same way again.
- Now code notices this (`agent/preview.ts`): the conversation has a preview that is not an order yet, this turn has made none, and the person asks for the preview, or the answer asks for an approval or repeats the total and address. The model's text is dropped, the server runs `preview_order` with the same limit as before, and the model answers from the result. The instructions ask for a new preview too.
- The approval rules did not change: this makes a preview and approves nothing. The person's next message or the button does, twice above ₹2,000.
- Limit: "preview" and requests for approval are recognised in English only. In other languages it works if the answer repeats the total and address; otherwise the yes is refused, as before.

## TD-56 — Chat is limited per person, and slow answers get through the website
**Status:** Proposed (built locally, waiting for review). **Date:** 25 Dec 2026. Changes the chat limits of TD-49.
- Everyone who uses the website reaches the API from the web server's one address, so 20 messages a minute per address were shared by all of them. Now each account has 20, each address has 20 without a valid token, and each address has 600 in all, against floods.
- `X-Forwarded-For` is still believed only from `TRUSTED_PROXIES`, and `X-Real-IP` never. `next start` passes a visitor's own value on (measured again).
- Next.js drops a forwarded request after 30 silent seconds. `experimental.proxyTimeout` is now 120 seconds; a turn ends after 90. Measured with `next start` 16.5.3 and a 40-second silence, and tested in `slow-chat.test.ts`.
- Limits: someone who sends 600 messages a minute through the website can still block it for others, and sign-up, login and test tokens are still counted per address (60 a minute).

## TD-55 — A privacy filter in front of every model
**Status:** Proposed (built locally, waiting for review). **Date:** 25 Dec 2026.
- `modelStep` sends only what `outbound()` (`apps/api/src/agent/privacy.ts`) returns: instructions, the new message, history and tool results. Tool fields are a list of what may go out. Cart IDs, cart versions and the copies of amounts in paise stay here; confirmation, order, dish and restaurant IDs go out, because tools need them.
- The saved address, also an earlier one in the history, becomes `[saved address]`. Emails, payment names and phone numbers are removed, also in Indian digits. The person's screen shows the real address, and if the model leaves it out of a preview the server adds it.
- Nothing about diet, allergens, budget, ownership or approval changed: those rules use the originals. The database stores the person's own words and the tool results unchanged; Genie's answers are stored with the placeholder.
- Limits: this is not anonymity. Not recognised: numbers in words, names, and addresses other than the saved ones.

## TD-54 — Sign-up and login without Better Auth
**Status:** Proposed. **Date:** 25 Dec 2026. Replaces the choice of Better Auth for the submission.
- Email and password in our own code (`apps/api/src/auth.ts`, `packages/db/src/passwords.ts`): scrypt with N=2^15, r=8, p=3 and a random salt. It uses the existing `user`, `account`, `profile` and `access_token` tables, so it needs no migration and no new grants for the restricted login.
- A login returns the same `twg_` bearer token that `/mcp` accepts. Better Auth would have added cookies, a second kind of session and a dependency one day before the deadline.
- Test accounts stay separate: no password, no profile changes, no extra tokens.
- Not built: checking the email address, resetting a password, Google sign-in. The login limit per email is kept in the memory of one server, so it does not add up over several. Someone can use up another person's ten attempts and block their login for 15 minutes.
- Changing only the city clears the address. Distances use the centre of the city, because addresses are not turned into coordinates.

## TD-53 — Aligned with the official brief
**Status:** Proposed (built locally, waiting for review). **Date:** 25 Dec 2026.
The full problem statement replaces our earlier notes.
- **A typed "yes" approves in Genie's chat.** Code reads it, not the model (`apps/api/src/agent/yes.ts`): the whole message must be a yes, and it must answer a preview whose total was in the message just before. Above ₹2,000 the server asks again by itself. If the model does not state the total, the server adds the preview.
- **MCP approval:** see TD-43.
- **Output schemas** for all eight tools (`apps/api/src/outputs.ts`). Extra fields are allowed.
- **Search filters** the brief names and we lacked: `cuisine`, `veg_only`, `min_rating`.
- **Evaluations run to the end:** suggest, preview, yes, order (`apps/api/evals/live.ts`).
- Not built: sign-up and login (M1), deployment, a public repository.

## TD-52 — Null arguments, slow providers, totals and order IDs
**Status:** Proposed (built locally, waiting for review). **Date:** 25 Dec 2026.
Follows from tests with the real models.
- **Null means left out, in nine optional inputs only:** the seven of `search_restaurants`, `preview_order.max_total` and `track_order.order_id`. Groq's model writes `{"order_id": null}`, and Groq then refused its own answer with 400 `tool_use_failed`. Required fields, and fields with a default such as `user_approved`, still refuse null. The published tool schemas now allow null there; names, required fields and results are unchanged.
- **`tool_use_failed` is a malformed tool call**, not a wrong setting: one retry, then the next provider.
- **A provider that times out is skipped for the rest of the turn** and asked again in the next one. Before, each step waited 30 seconds again.
- **Totals:** an amount called a total must be the server's total of the current cart or of an order. A claim to be the full menu after a search is replaced, and an answer that names one to three dishes of a menu says that it is only a part.
- **Latest order:** if the model asks for an order ID without having looked, the server looks the order up and shows it. It never cancels by itself.
- **Budget:** if someone wants several portions and the answer does not mention the budget, the server adds it. Budget enforcement is unchanged.
- Limits: noticing a request for several portions, or a question for an order ID, works on English words only. Matching names and amounts proves nothing about ingredients, allergens or ratings that a model describes in its own words.

## TD-51 — The server writes menus and checks every answer
**Status:** Accepted. **Date:** 25 Dec 2026.
With real models, Groq showed 14 of 22 dishes as the menu and made up two sizes; Bedrock called 8 of 22 "the full menu". The model had received every dish and stopped normally, so this is model behaviour, and it changes from run to run. A prompt cannot rule it out.
- When the person asks for a menu, or an answer names more than three dishes of one or claims to be complete, the server writes the menu from the `get_menu` result (`apps/api/src/agent/answer.ts`). The web page shows the same result as cards.
- Every other answer is compared with the tool results of the conversation: dish names with their size, per restaurant, amounts in rupees, offers, and "open" for a closed restaurant. If something does not match, the person sees the last tool's own facts instead, and the log gets the kind of mistake without the words.
- Limits: it reads names in Latin letters and amounts, not meaning. "All dishes contain dairy" or a wrong rating in a suggestion can still pass. Menus are written in English. External MCP apps write their own answers. Carts, approvals and orders never depended on the model's words.

## TD-50 — Model calls are logged with a prompt version and the commit
**Status:** Accepted. **Date:** 24 Dec 2026.
Every model call writes one log line: provider, model, latency, tokens, error class, `PROMPT_VERSION` and the deployed commit. It holds no prompt, message, token or user ID. A test fails when the instructions or a tool's description or input change without a new version; a change in what a tool *does* must be noticed by its author. Only logs for now, no database column.

## TD-49 — Proxies are named by address, and chat is limited per account too
**Status:** Accepted; the proxy addresses are open until TD-37 is decided. **Date:** 24 Dec 2026.
- `TRUSTED_PROXIES` was a number of proxies and never looked at who was connecting, so a client that reached the API directly could invent its address. It is now a list of addresses or ranges, checked at startup, and empty by default.
- Next.js passes a visitor's own `X-Forwarded-For` on unchanged (measured with `next start` 16.5.3). Trusting our web server is only safe behind a host that overwrites the header. Vercel documents that it does.
- Chat allows 20 messages a minute per address and, separately, 20 per account. The account comes from the verified token. Both counts are in memory, at most 5,000 entries each, so each running copy of the API counts for itself.
- Open: the AI spending caps (TD-39) are checked before a call and recorded after it. Simultaneous calls can all pass the check, so the caps are not hard ceilings. Fixing that needs a reservation in one database step.

## TD-48 — The website is built around the person's rules, with drawn food and no 3D
**Status:** Accepted. **Date:** 24 Dec 2026. Replaces the 3D dabba, which is kept in Git history (`5892506`).
- Food is served on a banana leaf, and dishes that break the chosen rules leave it. Ordering shows Genie, the food and the order side by side; phones get three tabs.
- The dataset has no photos, so each of its 46 dishes has our own drawing, and the pages say so. They are saved as WebP: as live SVG the landing page scrolled at 11 frames a second on the development laptop, and as WebP at 60. Without three.js the page no longer needs WebGL.
- A wish typed on the landing page is passed on in session storage, never in the address, so a link from another site cannot make Genie act.
- `GET /api/cuisines` lists only cuisines with something this person can order. It is for the web page and is not a tool.
- Changing the rules opens a new account, because a budget and diet belong to an evaluator account. The page says what is lost before saving.

## TD-47 — Without a model, Genie searches by words
**Status:** Accepted. **Date:** 24 Dec 2026.
When no AI provider can answer the first step, a simple wish ("biryani under 300") runs `search_restaurants` directly. The reply says that the AI is missing and lists what was searched for. It never changes a cart or order, and it does not try when the message mentions an allergy, a diet, a refusal or an order: missing "no peanuts" would be worse than no answer.

## TD-46 — A budget is optional, and food words must match food
**Status:** Accepted. **Date:** 24 Dec 2026. The first part amends TD-25 and should be checked against the official brief.
- `/api/eval/token` accepts a profile without a budget, because 39 of the 40 sample profiles have none. There is then no saved ceiling; `max_total`, the approval and the ₹2,000 rule still apply. A budget that is given stays a hard ceiling. Risk: a misspelled `budget` field is not noticed; the cart then shows no budget.
- In a search, a word that names a dish or cuisine must match the dish or its cuisine. Restaurant names count only when the request has a word that is not food ("Biryani Express"). Before, "biryani" in Bengaluru returned a dessert shop as an exact match.

## TD-45 — The app only reads the catalogue
**Status:** Accepted. **Date:** 23 Dec 2026.
PostgreSQL allows a row lock only with UPDATE on the table, so the app's login had `UPDATE (id)` on `restaurant` and `dish`. Now `lock_catalogue_for_cart` takes the same locks as the owner. It changes nothing and locks only what is in one cart. Dropping the lock was rejected: a price could then change between the check and the order.

## TD-44 — Accounts are closed, not deleted
**Status:** Accepted. **Date:** 23 Dec 2026.
The database refuses to delete a user who has orders, even for the owner, and the app cannot delete any user. `deactivateAccount` removes the name, email, address and sign-in data and keeps the orders. Cost: the address inside past orders and chat messages stay until the owner erases them on request.

## TD-43 — How an outside MCP app's user approves an order
**Status:** Accepted, changed on 25 Dec 2026 after the official brief was supplied (TD-53). **First version:** 23 Dec 2026.
The brief says: `place_order` requires the confirmation ID from `preview_order` and must never succeed without a valid, unexpired one. It names no approval argument.
- `user_approved` and `high_value_approved` are gone from `place_order`. They were our invention, a model set one to true by itself, and a call with only the ID was refused.
- **The app can ask its user** (elicitation): the server sends the saved order to the app, which shows it to the person. Above ₹2,000 there is a second question.
- **It cannot ask:** a valid confirmation ID is enough, for every kind of account. The assistant is responsible for having asked. No server can see the person behind it.
- **Above ₹2,000 without questions:** the first call is refused and counts as the first yes. Only a preview made after it can place the order. Repeating the same ID, as a client does after a timeout, never counts as a second yes. A model could still do both steps by itself.
- What changed for normal accounts: they were refused unless approved on the web page. The brief wants ordering from any assistant, and that page could not show a preview made elsewhere.

## TD-42 — The model cannot approve an order
**Status:** Accepted, follows TD-24; the rule for a typed "yes" is replaced by TD-53. **Date:** 23 Dec 2026.
No tool can save an approval, so our chat agent cannot either.

## TD-41 — Voice is required, and built last
**Status:** Superseded by TD-60. **Date:** 23 Dec 2026.
The 23 December brief lists voice as mandatory; TD-27 made it optional. Decided: push-to-talk voice is required for submission, but the order in TD-27 stays. It starts only when text ordering works in the deployed app, and no later than midday on 26 December.

## TD-40 — `/mcp` keeps no session
**Status:** Accepted. **Date:** 23 Dec 2026.
The MCP specification of 28 July 2026 removed sessions. Every request carries the bearer token, any instance can answer it, and `Origin` is validated. Test with older clients too.

## TD-39 — Global AI spending cap
**Status:** Accepted. **Date:** 23 Dec 2026. Replaces the $5 daily cap in TD-05's cost model.
$2.50 a day and $80 in total, across all users. $5 a day until 31 January would exceed the $100 credit, and anyone can create accounts through `/api/eval/token`, so per-user limits are not enough.

## TD-38 — No Redis; an in-process cache only if measurements need it
**Status:** Accepted. **Date:** 23 Dec 2026.
A search takes 0.45 ms in PostgreSQL and the catalogue is 0.6 MB. Rules for a later cache are in `11_ARCHITECTURE_REVIEW.md` §4. Carts, confirmations, orders, tokens and preferences are never cached.

## TD-37 — Host the API on Vercel, beside the web app
**Status:** Superseded by TD-61. **Date:** 23 Dec 2026.
Railway's trial would end before 31 January, and its Free plan sleeps and may answer `502` when woken. Vercel supports Fastify and one chosen region on Hobby. Test first: the pnpm workspace builds, `/mcp` streams, the pool behaves (`attachDatabasePool`), and the plan's terms allow it. Fallback: Railway Free in Singapore, or Hobby at $5 a month if the team can pay.

## TD-36 — Restricted login and time limits on the database role
**Status:** Accepted; applying it to Neon needs approval. **Date:** 23 Dec 2026.
- The API logs in as `twiggy_app` (`packages/db/sql/app-role.sql`). It cannot change prices, approved totals or placed orders, delete a user, cart or order, or disable triggers. Migrations and imports keep the owner.
- Time limits are 3 s for locks, 5 s per statement and 10 s idle in a transaction. They are set on the role because Neon silently ignores them when the client sends them.
- The pool stays at 5 with a 5 s wait until the deployed API is measured.

## TD-35 — Everything runs in Singapore
**Status:** Accepted. **Date:** 23 Dec 2026.
Neon has no Mumbai region. Placing an order takes 12 round trips: about 600 ms from India (measured). The API and web server therefore run in Singapore (`sin1`), next to the database. Bedrock is still called through `ap-south-1`; compare `ap-southeast-1` in the PoC.

## TD-34 — Snapshots must add up, and migrations check whose database it is
**Status:** Accepted. **Date:** 23 Dec 2026.
- A confirmation must have items, each valid and listed once, whose price × quantity adds up to the subtotal. The check uses the hand-written function in `0002_snapshot_totals.sql`. With TD-33, this also covers every order.
- Travel time is 0 to 1,440 whole minutes, checked by `placeOrder` and the database.
- Every Drizzle project records its migrations in the same table, and Drizzle compares only dates. `db:migrate` therefore also compares the recorded hashes with our files and stops on any difference. Never edit a migration after it has run on a shared database: add a new one.

## TD-33 — Triggers protect placed orders
**Status:** Accepted. **Date:** 22 Dec 2026.
- At commit, the database compares each new or changed order with its confirmation: the full item list, delivery address and price breakdown. A used confirmation cannot change, and `order_item` cannot be truncated, directly or by cascade.
- Triggers are needed because foreign keys cannot prove that every approved item is present and cannot freeze a row. A separate table of approved items would need them too.
- They live in the hand-written migration `0001_order_integrity.sql`, because Drizzle cannot describe triggers. Never regenerate or squash the migrations without carrying them over.
- Limits: the table owner can disable triggers, so the app should get a restricted login before launch. A whole order can still be deleted, because deleting a user needs it.

## TD-32 — One money limit
**Status:** Accepted. **Date:** 22 Dec 2026.
Every amount, fee sum and total is limited to 1,000,000,000 paise (₹1 crore) in the calculator, the importer and the database. PostgreSQL integers end at 2,147,483,647. The largest cart the dataset allows is 75,930,000 paise.

## TD-31 — Orders are copied from the approved confirmation
**Status:** Accepted. **Date:** 22 Dec 2026.
- `placeOrder` is the only code that creates orders, and `changeCart` the only code that changes carts. Both are internal functions in `packages/db/src/orders.ts` that lock the cart row, so they cannot overlap.
- If the cart, a price or the restaurant's open status changed after approval, the order is refused and needs a new preview and approval. An approved order is never adjusted.
- Repeating a successful call returns the same order.
- The database rejects an order that differs from its confirmation or whose confirmation is not approved and used: `order.placed_at` must equal `confirmation.consumed_at`.
- The dataset has no per-dish availability, so only the restaurant's `is_open` can make a dish unavailable.

## TD-30 — Fixed fees only
**Status:** Accepted. **Date:** 22 Dec 2026.
Percentage fees are deferred: no requirement needs them, evaluator accounts pay no fees and demo fees are simulated. `fee_rule` has no percentage column, and fee and offer kinds are limited to those the calculator supports.

## TD-29 — Migrations and imports name their target
**Status:** Accepted. **Date:** 22 Dec 2026.
`db:migrate` and `db:import` print the host and database the driver resolved and stop before connecting unless `--target host/database` names the same one. A variable's name or a branch label is never treated as proof of the target.

## TD-28 — Chat and tool-execution tables come later
**Status:** Accepted. **Date:** 22 Dec 2026.
The first migration has no conversation or `tool_executions` tables. Both arrive in a second migration with the web agent, the first feature that writes them (TD-12, TD-14). MCP ordering does not need them: the database allows one order per confirmation and one per cart.

## TD-27 — Text ordering and MCP before voice
**Status:** Accepted. **Date:** 22 Dec 2026. Supersedes TD-01.
Voice comes later, after text ordering works through MCP and the web app. Its design is unchanged: the same agent, tools and rules.

## TD-26 — One percentage offer per order
**Status:** Accepted. **Date:** 22 Dec 2026.
With two capped percentages the total would depend on the order they are applied. One percentage and at most 10 offers let the calculator compare every valid combination exactly.

## TD-25 — Hard budgets and the ₹2,000 rule are separate
**Status:** Accepted. **Date:** 22 Dec 2026.
- The budget given to `/api/eval/token` is a hard ceiling. In normal conversation a budget is a target unless the user says "under", "maximum" or "do not exceed".
- Budgets are compared with the full payable amount. A hard budget is stored on the confirmation, and the database rejects a higher total.
- Orders above ₹2,000 also need the additional approval. Neither rule replaces the other.
- Sample request 5 (10 paneer biryanis, ₹400 budget) is therefore refused, and Genie's reply must explain both the budget and the ₹2,000 rule.

## TD-24 — Order approval needs a confirmation ID and a user action
**Status:** Accepted. **Date:** 22 Dec 2026.
A confirmation ID proves a preview happened, not that a person agreed. The web app requires an explicit approval action before `place_order` is called. The approval is recorded on the server against the confirmation, with its source: `web` or `mcp_client`. External MCP clients must send an explicit approval signal; that does not prove a person approved.

## TD-23 — Pricing modes
**Status:** Accepted. **Date:** 22 Dec 2026.
Evaluator mode (dataset prices, ₹0 fees, no offers) is the default and is mandatory for every `/api/eval/token` account, enforced by a database constraint. The account type is set only by trusted server code; the constraint cannot stop that code from changing it. Demo mode uses labelled simulated fees and offers. The mode is never read from a request or model output. See `10_SMART_SAVINGS.md`.

## TD-22 — `is_open` decides order acceptance
**Status:** Accepted. **Date:** 22 Dec 2026.
`open_hours` is display-only, so evaluation at night does not find every restaurant closed.

## TD-21 — Order status calculated from timestamps
**Status:** Accepted. **Date:** 22 Dec 2026.
The simulator derives status from the order time instead of a background timer, so it survives server sleep and restarts.

## TD-20 — Frontend, login and MCP versions
**Status:** Accepted. **Date:** 22 Dec 2026.
A small Next.js app with AI Elements instead of the Vercel Chatbot starter; Better Auth for login; MCP TypeScript SDK v2. SDK v1 fixes are only promised for about six months after July 2026, which ends before our 31 January availability date.

## TD-19 — Simplified failover
**Status:** Accepted. **Date:** 22 Dec 2026. Supersedes the circuit-breaker part of TD-11 and the three-candidate order in TD-07.
One primary (Nova 2 Lite) and one fallback (Groq) per model step. Error classification, deadlines, at most one retry and idempotent tool execution stay. No circuit breakers or health windows.

## TD-14 — Provider-neutral conversation storage via AI SDK message format
**Status:** Accepted. **Date:** 22 Dec 2026.
Store conversation history as AI SDK `ModelMessage` records in PostgreSQL. Any model candidate can continue a conversation. No custom message schema.

## TD-13 — Explicit step loop instead of a single-model agent loop
**Status:** Accepted. **Date:** 22 Dec 2026.
The orchestrator calls the model one step at a time and executes validated tool calls itself, so the router can switch candidates between steps. Bounds: 8 steps per turn, 800 output tokens per step. See `AI_FAILOVER_STRATEGY.md` §2.

## TD-12 — Tool execution records and idempotency keys
**Status:** Accepted. **Date:** 22 Dec 2026.
Every mutating tool call writes a `tool_executions` row with a unique idempotency key before executing. `place_order` stays keyed by confirmation ID in the backend. Crashed executions are reconciled from domain state and never re-run blindly.

## TD-11 — Failover policy
**Status:** Accepted, as simplified by TD-19. **Date:** 22 Dec 2026.
Error classification, at most one retry with jitter, and `retry-after` handling. Auth and config errors are never retried against the same provider. Refusals never trigger failover.

## TD-10 — Voice provider: Sarvam AI behind an adapter
**Status:** Proposed (needs PoC). **Date:** 22 Dec 2026.
STT `saaras:v4`, TTS `bulbul:v4-flash` (fallback voice model `bulbul:v3`). Covers en-IN, hi-IN and te-IN for input and output. All calls are proxied server-side. If voice fails, the app switches to text with an explicit notice; there is no silent downgrade. Supersedes the "provider not frozen" wording in `08_VOICE_AGENT_PLAN.md`.

## TD-09 — Nova Sonic not used in Phase 1
**Status:** Accepted. **Date:** 22 Dec 2026.
Nova 2 Sonic lacks Telugu, is not offered in Mumbai and uses a bidirectional stream API outside the Converse/AI SDK loop. Revisit in Phase 2 for English/Hindi only.

## TD-08 — External text fallback: Groq `openai/gpt-oss-120b`
**Status:** Accepted (emergency fallback). **Date:** 22 Dec 2026.
Production model with tool use. The free plan (8K tokens/min, 200K tokens/day) supports only a degraded, low-volume fallback. Avoid Llama models listed as shut down on 16 Aug 2026.

## TD-07 — Primary reasoning: Amazon Bedrock Nova
**Status:** Proposed (needs PoC). **Date:** 22 Dec 2026.
`global.amazon.nova-2-lite-v1:0`, called from ap-south-1 through the AI SDK Bedrock provider using the Converse API. It is the only Bedrock model in the design (TD-19). Escalation: Claude Haiku 5.5 via `in.anthropic.claude-haiku-5-5`, after confirming credit coverage. Supersedes the 22 Dec chat decisions to use the OpenAI API, then Google Gemini (no budget for OpenAI; AWS credits are now available).

## TD-06 — AWS authentication
**Status:** Proposed (needs PoC). **Date:** 22 Dec 2026.
Preferred: Vercel OIDC federation to an IAM role. Fallback: a least-privilege IAM user (`bedrock:InvokeModel*` on the chosen model and profile ARNs in all destination regions) with keys in host secrets. Bedrock API keys are for the PoC only. No AWS keys in the browser or the repository.

## TD-05 — Cost controls are app-enforced
**Status:** Accepted. **Date:** 22 Dec 2026.
Daily spend caps, per-user step limits, bounded history and output, and TTS character caps live in our database and code, not only in provider dashboards. See `PROVIDER_COST_MODEL.md`.

## TD-04 — Competition contract is immutable
**Status:** Accepted.
The eight MCP tool names (`search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`), Streamable HTTP `/mcp`, bearer auth, `POST /api/eval/token`, expiring single-use confirmation IDs, user-owned carts and orders, backend-enforced allergen/diet/budget rules, the order lifecycle simulator and the 25+ evaluation scenarios are fixed. No provider decision may change them.

## TD-03 — Modular monolith, one agent
**Status:** Accepted (from `02_TECH_STACK.md`).

## TD-02 — Database: Neon PostgreSQL + Drizzle
**Status:** Accepted. Neon project `shiny-mountain-15155324` linked on 22 Dec 2026 (`neon.ts`, credentials in the gitignored `.env.local`).

## TD-01 — Voice is mandatory in Phase 1
**Status:** Superseded by TD-27.

## Open questions

1. ~~Do the AWS credits cover Bedrock?~~ **Resolved 22 Dec 2026:** US$100 AWS Free Tier credit, valid until 12 Dec 2027; Bedrock is eligible. Remaining: confirm whether the account is on the Free or Paid plan, and whether the Free plan allows the cross-region inference profiles both Nova candidates need (PoC A1). Claude on Bedrock (Marketplace) is likely unavailable on the Free plan, so the Haiku escalation in TD-07 is unlikely to be usable.
2. Backend hosting: see TD-37. Correction, 23 Dec 2026: Railway does have a lasting Free plan ($5 monthly credit), but it sleeps.
3. ~~Repository~~ **Resolved 22 Dec 2026:** keep this repository; rename it and make it public at submission.
4. ~~Package manager~~ **Resolved 22 Dec 2026:** pnpm workspaces.
5. Does Vercel OIDC federation to AWS work for the deployed agent route? (PoC)
6. All other open questions: `11_ARCHITECTURE_REVIEW.md` §10.
