# Twiggy Genie --- Delivery Timeline

**Planning window:** 22--27 December 2026\
**Target:** working end-to-end project on 25 December; 26 December for
evaluations, voice and hardening.\
**Deadline:** the public rules page (acciojob.com/aiopen/rules, read on 23
December) says **26 December 2026, 11:59 PM**, and late work is not scored. Our
notes and the contest's landing page say 27 December. Work to the 26th.

This is an aggressive sprint. If work slips, cut optional scope before
cutting security, order correctness or evaluation work.

## Status on 23 December 2026, evening

Milestone 1 is merged into `main` on GitHub (pull request 1). The review fixes
are committed in pull request 2. **Tasks 4--7 and 9 are built and tested locally**, task 9 with a mock model only,
including on a real PostgreSQL 18.7 with the restricted login. Nothing is
deployed, Neon has no tables, and no model has answered a request yet.

## Plan to submission

Work top to bottom. "Needs" names what must be finished first.

### P0 --- must ship

| # | Task | Needs | By |
|---|---|---|---|
| 1 | Commit the review fixes; update local `main`; first CI run | Approval | 23 Dec |
| 2 | One successful Bedrock call (PoC A1), then A2--A4 | AWS account | 24 Dec, morning |
| 3 | Migrate Neon, apply the restricted login, import and validate | Approval for each | 24 Dec, morning |
| 4 | Tokens, `POST /api/eval/token`, error handler, per-IP limit | 3 | 24 Dec |
| 5 | Search and menu with diet, allergen and budget rules; cart | 4 | 24 Dec |
| 6 | `preview_order` with **all** safety checks, approval, `place_order`, tracking, cancelling | 5 | 24 Dec |
| 7 | Eight MCP tools on stateless `/mcp`; two-user isolation tests | 6 | 25 Dec, midday |
| 8 | Deploy an empty API early to test the host, then the real one | A decision on TD-37 | 24 Dec, then 25 Dec |
| 9 | Web chat with visible tools, live cart, approval button; spending cap | 2, 7 | 25 Dec |
| 10 | 25+ evaluations: success, violations, tool calls, latency, cost | 7, 9 | 26 Dec |
| 11 | Push-to-talk voice (required, TD-41) | 9 deployed | 26 Dec |
| 12 | README, `ARCHITECTURE.md`, AI usage log, test logins, secrets check, public repository | 10 | 27 Dec, midday |

**If Bedrock still fails at midday on 24 December,** decide on another
primary model that day. Groq's free plan cannot run the evaluations.

**Cut line:** if task 9 is not deployed by midday on 26 December, reduce voice
to one push-to-talk round trip. Never cut tasks 3--7.

### P1 --- should ship

Groq fallback for one step; ordering by buttons without AI; login for normal
web users beyond a demo account; load stages 2--3; one rehearsed dump and
restore; Playwright smoke test.

### P2 --- only if everything above is done

Simulated Smart Savings; in-process catalogue cache; streaming voice; fewer
round trips in `placeOrder`; row-level security.

## Submission day --- 27 December

-   Verify official deadline and portal.
-   Test live link in incognito.
-   Test MCP endpoint externally.
-   Verify test-token instructions and public repository visibility.
-   Check three-line description and 600-character limit.
-   Confirm deployment availability through the required period.
-   Submit early enough to recover from portal issues.

## Daily working rule

Each day must end with a demonstrable end-to-end behavior, not merely
generated code. Test from a clean state, record failures, commit working
changes and update the status. A feature is complete only when a test
proves it.
