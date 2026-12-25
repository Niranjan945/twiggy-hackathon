# Twiggy Genie — Architecture Review

**Date:** 23 December 2026. **Reviewed:** commit `d9f883a` plus the uncommitted fixes in section 10.
**Labels:** *Measured* = run by us today. *Source* = read in official docs today (section 11). *Target* and *Proposal* = not proven.

This file holds the assessment, failure matrix, security review, performance plan and open questions. Decisions live in `TECHNICAL_DECISIONS.md` (TD-35 to TD-41), the schedule in `06_TIMELINE.md`, and model failover in `AI_FAILOVER_STRATEGY.md`.

## 1. Verdict

The design is sound and the order-safety core is strong. The product does not exist yet: there is no login, token endpoint, commerce API, MCP server, chat or voice. **The biggest risk is time, not scale.** Do not add infrastructure.

| Area | State | Evidence |
|---|---|---|
| Schema, order integrity, pricing | Implemented, tested | 79 order tests pass on PostgreSQL 18.7 |
| Dataset import | Implemented, tested in memory | Never run on Neon |
| Neon | Connected, **0 tables** | Read-only query, 23 Dec |
| Health and readiness | Implemented, tested | `apps/api/src/app.test.ts` |
| Restricted database login | Script written and tested locally; not applied | `packages/db/sql/app-role.sql` |
| CI | Workflow written; **never run** | `.github/workflows/ci.yml` |
| Login, `/api/eval/token`, commerce API, 8 MCP tools, preview, simulator, cancel | Documented only | No code |
| Diet and allergen enforcement | **Documented only** | `placeOrder` deliberately does not check them |
| Agent, Bedrock, Groq, Sarvam | Documented only; no successful call recorded | PoC open |
| Deployment, evaluations | Not started | — |

**Overengineered:** voice and savings design relative to code written; 15 planning documents; the k6 ladder to 1,000+ users.
**Underengineered:** dropped-connection handling (a crash, now fixed), database timeouts, hosting, spend limits, CI.
**Unnecessary risk:** the app logging in as database owner; the $5 daily AI cap (section 6); no first model call with four days left.

## 2. What we measured

| Test | Result |
|---|---|
| Round trip from the development PC in India to Neon Singapore | 49 ms p50, 53 ms p95 |
| New Neon connection | 345–435 ms; 1,659 ms for the first one (probably a cold start) |
| Transaction with 12 round trips, the number `placeOrder` makes | **about 600 ms** |
| `DATABASE_URL` uses Neon's pooler | Yes |
| Timeouts sent by the client at connection start | **Accepted but ignored** by Neon, pooled and direct |
| Database connection lost during a transaction | **Crashed the whole API process.** Fixed, with a regression test |
| Reply to `COMMIT` lost | Caller got an error, but the order existed. Repeating the same confirmation returned it: 1 order |
| 50 simultaneous calls with one confirmation | 1 order |
| Cart row locked by another session | Owner login: still waiting after 6 s. Restricted login: failed cleanly after 3.1 s |

Local PostgreSQL 18.7 in Docker (2 CPUs) on a laptop, real `placeOrder`, full dataset:

| Network | Pool | Simultaneous orders | Succeeded | Rate | p95 |
|---|---|---|---|---|---|
| Local (2–5 ms) | 5 | 100 | 100 | 61/s | 1.6 s |
| Local | 10 | 100 | 100 | 92/s | 1.1 s |
| Local | 20 | 100 | 100 | 72/s | 1.4 s |
| Local | 5 | 1,000 | 502, rest refused after 5 s | 100/s | 4.8 s |
| Local | 10 | 1,000 | 624, rest refused after 5 s | 123/s | 4.8 s |
| Simulated distance (about 62 ms) | 5 | 100 | **30**, rest refused after 5 s | 6/s | 5.4 s |
| Simulated distance | 20 | 100 | 100 | 18/s | 5.6 s |

Search took 0.45 ms inside PostgreSQL; with 50 clients it ran at 458/s (p95 171 ms) and menus at 2,064/s (p95 35 ms). One run each, so treat these as orders of magnitude. They are not Neon capacity figures.

**Conclusion:** distance between API and database matters far more than pool size or caching. It cut order throughput roughly tenfold at the same pool size.

## 3. Database, concurrency and region

**Three different limits (source: Neon).** The pooler accepts 10,000 *client* connections. It shares them over a smaller set of *PostgreSQL* connections: 90% of `max_connections` per user and database. Our compute reports `max_connections` 901, so about 810. Only as many queries *execute* at once as the CPUs allow. Others queue and fail after 120 s.

**10,000 users are not 10,000 transactions.** If 10,000 people are active and each causes one database request every 20 s, that is 500 requests/s, mostly cheap reads. If all 10,000 placed an order in the same second at the local rate of about 100/s, the queue would take about 100 s, so most would be refused. We cannot serve that case and should not claim it.

**Several instances.** Total client connections = instances × pool size. 20 instances × 10 = 200, well inside both limits. Exhaustion is possible through transactions left open, or with the direct URL, so the API must use only the pooled URL.

**Pool settings (Proposal, TD-36).** Keep 5 until the API is deployed; then compare 5 and 10. Keep the 5 s wait: it is our backpressure. Return `503` with `Retry-After`. Nothing has started at that point, so a retry is safe. Set time limits on the database role, because Neon ignores them from the client.

**Region (TD-35).** Neon has **no Mumbai region**; Singapore and Sydney are its only Asian ones, and a project cannot change region. So "Singapore or Mumbai" is not a choice we have while on Neon. Keep Singapore and **run the API and the web server in Singapore too**. A user in India then pays the 50–60 ms trip once per request instead of 12 times per order. Reconsider only if a Singapore-hosted API misses its targets because of distance to users, which would mean leaving Neon.

**Free plan limits (source).** 100 compute-hours per project per month, 5 GB traffic, suspension after 5 idle minutes that cannot be turned off, 6 hours of restore history. When compute-hours run out, **the database stops until the next billing period**. A database that never sleeps uses about 180 compute-hours a month even at the smallest size (0.25 CU). So **no host or uptime monitor may poll `/ready`**, which queries the database; use `/health`.

## 4. Caching

| Option | Benefit | Cost and risk | Verdict |
|---|---|---|---|
| 1. Neon only | Always current, nothing to invalidate | Every read needs the database | **Now** |
| 2. In-process cache | Removes most catalogue reads; the whole catalogue is 0.6 MB of JSON | Each instance has its own copy | **Later, if measured p95 misses the target** |
| 3. Shared Redis | One copy for many instances | Another provider, secret, network hop and failure mode; saves nothing on a 0.45 ms query | Reject for now |
| 4. Redis with stale reads | Menus survive a Neon outage | All of 3 plus staleness rules | Reject; option 2 can do this too |

Redis money cost would be small: Upstash's free plan has 500K commands a month, then $0.20 per 100K, with Mumbai and Singapore regions (source). The real cost is complexity.

**Rules if option 2 is built:**
- Cache-aside. Keys: `menu:{restaurantId}` and `restaurants:{city}`, holding unfiltered catalogue rows. Apply diet, allergens and budget **after** reading, so no user data is in a shared key.
- 60 s lifetime with ±10% jitter. One shared in-flight load per key prevents stampedes. There are only 120 menus, so hot keys are harmless in memory.
- During a Neon outage, show entries up to 15 minutes old, labelled "may be out of date". `placeOrder` still rechecks price and opening status in PostgreSQL.
- The catalogue changes only on import, so a restart clears it.
- Do not cache preferences: stale allergens are dangerous, and it is one primary-key read.
- Never cache carts, confirmations, orders or tokens.

**Your per-user database idea:** the instinct (keep serving when Neon is slow) is right. Restaurant data is the same for everyone, so one shared copy is better than one per user.

## 5. Failure matrix

"Today" says what exists now. Nothing fails over between database or hosting providers automatically.

| Failure | Detection | Immediate behaviour | Recovery | Data safety | Today |
|---|---|---|---|---|---|
| Neon down | Connection error or 5 s wait | `503`; no cart or order changes; never claim success | Automatic on reconnect | Committed data kept | Readiness and reconnect tested; routes not built |
| Neon slow or a lock is stuck | Role time limits: 3 s lock, 5 s statement | `503`, transaction rolled back | User repeats the action | Nothing partial | Script tested locally, not on Neon |
| Neon waking up | First request slower | Wait inside the 5 s limit | None needed | Safe | Handled; 1.7 s seen |
| Neon compute-hours used up | SQLSTATE `53000` | As Neon down | Next billing period, or a paid plan | Kept | Prevent: never poll `/ready` |
| **Timeout while placing an order** | Error, unknown result | Say "checking your order", not "failed" | Call `place_order` with the **same** confirmation ID: it returns the order if saved, or places it once | At most one order | Tested |
| Model fails during a step | Deadline or error class | No tool has run; one retry, then Groq | Automatic | Safe | Design only |
| Process dies during a tool call | Unfinished `tool_executions` row | Do not rerun | Read cart version or order, then complete the record | Safe | Design only |
| Bedrock throttled or down | 429, 5xx, deadline | Groq for that step | Next turn starts on Bedrock | Cart unchanged | Design only |
| Groq quota used up | 429 | Honest message; **ordering by buttons still works** | Quota resets | Cart unchanged | Design only |
| Sarvam STT or TTS down | 402, 403, 429, 5xx | Say so, switch to text | User retries | Nothing sent | Design only |
| API host down | External check of `/health` | Web shows "ordering unavailable" | Redeploy; then the standby host | Database unaffected | No standby deployed |
| Web host down | External check | MCP clients keep working | Redeploy | Unaffected | — |
| User's network drops | Browser error | Keep the screen; reload the cart from the server | Repeat with the same confirmation ID | At most one order | Backend part tested |
| Redis down | Not used | — | — | — | — |
| Bad deployment | Health check or smoke test | Host keeps or restores the previous version | Roll back the code | Migrations must be additive | No pipeline yet |
| Failed migration | `db:migrate` exits with an error | Do not deploy the code | PostgreSQL rolls it back; fix with a new migration | Safe | Guard tested; never run on Neon |
| Bad data or accidental delete | Validation, reports | Stop writes | Neon restore (**6 h only**) or a dump | Up to the last dump | No dump procedure rehearsed |

**Retries.** One layer owns them: the model router for models, the user for writes. Reads may retry once with jitter. **No circuit breakers:** with one fallback, skipping a failed provider for the rest of the turn does the job, and AWS warns that breakers add modes that are hard to test. **Bulkheads:** cap simultaneous model turns per instance (Proposal: 20) so slow models cannot use every request slot.

**Backups (Proposal).** Before each migration and once daily from launch: `pg_dump` over the direct URL to a private place, then restore one dump into local PostgreSQL to prove it works. The catalogue can be re-imported; only accounts and orders need backups.

**A second live PostgreSQL provider: reject.** Copying orders between two databases creates the duplicate and lost-order risks we have just removed.

**The most useful fallback is not another model.** Search results, cart, preview and approval as ordinary buttons calling the same services keep ordering alive with every AI provider down.

## 6. AI providers

| Fact (source, 23 Dec) | Consequence |
|---|---|
| Nova 2 Lite default quota: 2,000 requests/min and 8M tokens/min on the global profile. New accounts may get less | Read the real quota in the AWS console during the PoC |
| Its card says "EOL no sooner than 2 Dec 2026", already past, but still "Active" with no end date; the legacy period is at least 6 months | Low risk until 31 January. Recheck before submission |
| Global profile requests may be processed in other AWS Regions | Say so in the README; send no names, addresses or emails |
| Groq `gpt-oss-120b`: 10 requests/min, 100/day, 8K tokens/min, 200K/day | At about 5K tokens a step, **one order would take over 12 minutes and two use up the day.** It rescues a step, not a service. Groq's page is unclear about which plan the figures cover, so check the account page |
| Groq has no parallel tool calls | The step loop must accept one call at a time |

**Can the fallback safely continue a conversation?** By design yes: only our code runs tools, and history is stored in one neutral format. **Not proven** until failover tests C3–C6 pass with real providers.

**Spend.** The $5 daily cap over the 35 days to 31 January allows $175, but the credit is $100. `/api/eval/token` creates accounts for anyone, so per-user limits do not protect the credit. Use a **global** cap of $2.50 a day and $80 in total (TD-39). External MCP clients bring their own model and cost us nothing.

## 7. Security

**TLS protects** data between two machines from being read or changed, and certificate checks prove we reached Neon. **TLS does not protect** against a stolen password, a bug in our permissions, SQL injection, a malicious but valid user, or instructions hidden in menu text.

| Threat | Control today | Gap | Fix |
|---|---|---|---|
| Interception | `verify-full` forced in `client.ts` | None for the database | Hosts provide HTTPS |
| Stolen database password | Gitignored files; no credential patterns found in history | App uses the **owner** login | Apply `app-role.sql` (P0) |
| Order tampering | Triggers, foreign keys, checks | The owner can disable triggers | Same script: verified the login cannot |
| SQL injection | Drizzle parameters everywhere | None found | Never build SQL from input; escape `%` and `_` in search |
| Identity and permissions | Schema stores only token hashes | **Nothing implemented** | 256-bit random tokens, expiry, revocation, `401` |
| Reading another user's data | `placeOrder` and `changeCart` check the owner | No routes yet; no row-level security | User ID only from the token; a two-user test for every tool. Row-level security deferred |
| MCP transport | — | Not built | Bearer token on every request; **validate `Origin`** (required by the spec); stateless |
| Abuse | — | `/api/eval/token` is public | Limit per IP; global AI cap |
| Prompt injection from menus | 8 known attacks recorded as test cases | Enforcement not built | Model never sees raw descriptions; backend checks everything; filters are not a boundary |
| Malicious tool results or model output | Zod planned | Not built | Validate arguments; escape output; ignore claims of success |
| Personal data sent to AI | Written rule | Not built | Send diet, allergens and city only |
| Leaks in errors and logs | `/ready` hides details; passwords never logged | Default error replies would expose SQL and values once routes exist | One error handler returning a code and request ID (P0) |
| Dependencies | Lockfile; `pnpm audit`: 1 moderate | An old `esbuild` inside `drizzle-kit`, development only | Accept; never expose the tool |
| Approval by MCP clients | Recorded as `mcp_client` | Cannot prove that a person agreed | State the limit; require a separate argument above ₹2,000 |

## 8. Performance plan

**Correction to the ladder.** 5 → 25 → 100 → 500 → 1,000+ is wrong for the deployed app on free plans: it would test our quotas and could suspend Neon for the month.

| Stage | Where | Load | Purpose |
|---|---|---|---|
| 1 | Local PostgreSQL | 100 and 1,000 simultaneous orders | Correctness and queueing. Done once, section 2 |
| 2 | Deployed API on a separate Neon branch, model stubbed | 1, 5, 25 requests/s, 2 minutes each | Real latency; choose pool 5 or 10 |
| 3 | Same | Raise the rate until p95 or errors miss the target, stop at 100/s | Find the limit |
| 4 | Real model | 5 conversations at once | Model latency and cost. Never load-test a paid model |

Use a fixed *arrival rate* in k6: with fixed users, a slow server receives less load and looks healthy. Neon branches share the project's 100 compute-hours, so keep runs short. Never use the production branch.

**Scenarios:** search; menu; two devices changing one cart; preview then approve; 100 different orders; 50 repeats of one order; pool saturation; a dropped connection during an order; if a cache is built, cold, warm and expired.

| Target (not measured) | p50 | p95 | p99 | Errors |
|---|---|---|---|---|
| Search, menu, view cart (server time, warm) | 30 ms | 150 ms | 400 ms | < 0.5% |
| Cart change, preview | 60 ms | 250 ms | 600 ms | < 0.5% |
| Place order | 100 ms | 400 ms | 1 s | < 0.5%, **0 duplicates** |
| Wait for a connection | < 5 ms | 50 ms | 500 ms | — |
| Chat: first token | 1.5 s | 3 s | 6 s | < 2% |
| Chat: whole turn | 5 s | 15 s | 30 s | < 2% |

Cost targets: $0.05 per completed text order, $1.25 per 25-case evaluation run. Log per request: request ID, route, total time, time waiting for a connection, database time and error code; per model step, also tokens and cost.

## 9. Corrected architecture

```text
 Browser ───────────────► Next.js web + agent ──► Bedrock (primary) / Groq (one step)
   │ buttons (no AI)       Singapore          └─► Sarvam (voice, after text works)
   │                           │ MCP, bearer token
   ▼                           ▼
 External AI client ─────► Fastify API: REST + /mcp (stateless)      Singapore
 (its own model)           auth → validation → domain services → policy
                           (diet · allergens · budget · approval)
                               │ pooled URL, restricted login, time limits on the role
                               ▼
                           Neon PostgreSQL — only source of truth     Singapore
                               ▲ direct URL, owner login: migrations, import, dumps only
```

What changed: everything sits in Singapore; the app login is restricted; `/mcp` keeps no session; buttons reach the same services without AI; no Redis.

### Decisions challenged

| Decision | Benefits | Drawbacks | Alternatives | Recommendation |
|---|---|---|---|---|
| Neon | PostgreSQL, branches, free | Sleeps; hard monthly limit; 6 h history | Supabase, RDS | **Keep** |
| Singapore | Only practical Neon region | 50 ms from India | Mumbai: not offered by Neon | **Keep; move the API next to it** |
| Pooled URL, pool of 5 | Safe with many instances | Low ceiling if the API is far away | 10 or 20 | **Keep; retest once deployed** |
| Redis later | Less to run | No shared cache | In-process cache | **Reject for now** |
| Bedrock, then Groq | Credits cover Bedrock; different companies | Groq free is tiny | Second Bedrock model: cheap, but shares the account | **Keep; add button ordering** |
| Sarvam | Covers all three languages both ways | Unproven; about 20 orders of credit | Nova Sonic: no Telugu | **Keep, after text** |
| Vercel AI SDK, own step loop | Neutral messages, provider switching | We maintain the loop | LangGraph, raw SDKs | **Keep** |
| Modular monolith | One transaction boundary, one deployment | Scales as a unit | Microservices | **Keep** |
| Vercel + Railway + Neon | Familiar | Railway Free sleeps and may answer `502` when woken; its trial lasts 30 days, so one started now ends before 31 January | Both apps on Vercel; Railway Hobby at $5/month | **Change: both on Vercel** (TD-37) |
| Tests without CI, manual deployment | Quick | Nothing stops a broken merge | GitHub Actions | **Change: add CI** |

## 10. What this review changed in code

1. `packages/db/src/client.ts`: a connection lost during a transaction no longer crashes the API. The new test failed before the fix.
2. `packages/db/sql/app-role.sql` and its test: the restricted login with time limits. Not applied to Neon.
3. `.github/workflows/ci.yml`: type checks, tests, order tests on real PostgreSQL, web build. Not yet run on GitHub.

### Open questions

| # | Question | Who or what decides |
|---|---|---|
| 1 | Can Neon handle 10,000 users? | Answered in section 3: connections yes, simultaneous orders no |
| 2 | How long does one operation take? | Measured from India; repeat from Singapore |
| 3 | A temporary database per user? Redis? | Answered in section 4 |
| 4 | Can someone inject between us and the cloud? | Answered in section 7 |
| 5 | Is the live app on the pooled URL? | Answered: yes |
| 6 | Migrate Neon, and import the dataset? | Team approval |
| 7 | Where does the API run? | Team approval, then a deployment test (TD-37) |
| 8 | Is voice required for submission? | Today's brief says mandatory; TD-27 made it optional. **Team decides** (TD-41) |
| 9 | Does Bedrock work on this account and plan? | PoC A1: **do this first** |
| 10 | Real Groq and Bedrock quotas | Account consoles |
| 11 | Smallest Neon compute size | Neon console. At 2 CU, 100 compute-hours last only 50 hours |
| 12 | Sample request 5 (10 biryanis) expects a second question above ₹2,000, but the hidden test's budget may be lower | The reply must mention both rules (TD-25) |
| 13 | Is the evaluator's `budget` in rupees, and per order? | Assume both; ask the organisers |
| 14 | Delivery address for evaluator accounts, needed for ETA | Proposal: a labelled city-centre default |
| 15 | How does an MCP client approve orders above ₹2,000? | Decide while building `place_order` |
| 16 | Are Nova prompts stored or used for training? | Not stated on the pages read; check the service card |
| 17 | Does the Vercel Hobby plan allow this use? | Pages read did not settle it; check the terms |
| 18 | Do the role time limits work on Neon? | Check right after applying the script |

## 11. Sources (read 23 December 2026)

| Topic | URL | Establishes |
|---|---|---|
| Neon pooling | https://neon.com/docs/connect/connection-pooling | Connection limits, 120 s queue, transaction mode |
| Neon plans | https://neon.com/docs/introduction/plans | 100 compute-hours, sleep, 6 h history, suspension |
| Neon regions | https://neon.com/docs/introduction/regions | Singapore and Sydney only in Asia; no region change |
| Neon latency, roles, backups | https://neon.com/docs/connect/connection-latency , /manage/roles , /manage/backups | Cold starts; same-region advice; SQL-created roles have few rights |
| PostgreSQL time limits | https://www.postgresql.org/docs/18/runtime-config-client.html | All are off by default |
| Pool sizing | https://wiki.postgresql.org/wiki/Number_Of_Database_Connections | Small pools beat large ones; an old rule of thumb |
| PgBouncer | https://www.pgbouncer.org/config.html | Startup settings can be ignored |
| Redis cache-aside | https://redis.io/docs/latest/develop/use-cases/cache-aside/ | Pattern and stampede locks (search summary only) |
| Upstash | https://upstash.com/pricing | Prices and free limits |
| Bedrock model, quotas | https://docs.aws.amazon.com/bedrock/latest/userguide/model-card-amazon-nova-2-lite.html , https://docs.aws.amazon.com/general/latest/gr/bedrock.html | Status, tool calling, default quotas |
| Bedrock routing, lifecycle | https://docs.aws.amazon.com/bedrock/latest/userguide/global-cross-region-inference.html , …/model-lifecycle.html | Cross-region processing, source-region price, notice periods |
| Groq | https://console.groq.com/docs/rate-limits , /deprecations , /tool-use/overview | Limits; model not deprecated; no parallel calls |
| Sarvam | https://docs.sarvam.ai/api/getting-started/pricing , /rate-limits | Prices and limits unchanged |
| MCP specification 2026-07-28 | https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http.md , https://modelcontextprotocol.io/specification/latest/basic/authorization | No sessions; `Origin` check required; `401` rules |
| OWASP | https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html , https://genai.owasp.org/llmrisk/llm062025-excessive-agency/ | Filters are not a boundary; authorise outside the model |
| Retries | https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter , …/making-retries-safe-with-idempotent-apis/ | One retry layer, jitter, idempotency (search summary only) |
| Vercel | https://vercel.com/docs/frameworks/backend/fastify , /functions/configuring-functions/region , /plans/hobby | Fastify supported; one chosen region on Hobby; pauses over its limits |
| Railway | https://docs.railway.com/reference/pricing/free-trial , /reference/app-sleeping , /reference/regions | Free plan with $5 monthly credit; sleeps; Singapore, not India |
| Render | https://render.com/docs/free | Sleeps after 15 minutes; about 1 minute to wake |
| Claude Code practices | https://github.com/shanraisshan/claude-code-best-practice | Short `CLAUDE.md`, path rules, narrow permissions |

**Not verified:** the YouTube videos in the earlier discussion were not watched. Provider quotas, prices and terms can change.

**Claude Code practices applied:** `CLAUDE.md` stays short and business rules stay in the backend and database. No hooks, custom agents or skills were added: nothing repeats often enough yet.
