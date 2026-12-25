# Project map

Where everything is and how it connects. Checked against the code on 24 December 2026.

## How a request travels

```mermaid
flowchart LR
  P[Person] --> W[Web: apps/web]
  AI[Outside AI app] -->|bearer token| M["/mcp: apps/api/src/mcp.ts"]
  J[Judge] -->|POST /api/eval/token| R[REST: apps/api/src/routes.ts]
  W --> R
  W -->|/api/chat| G[Chat agent: apps/api/src/agent]
  G --> O[Eight tools: apps/api/src/operations.ts]
  M --> A[Ask the person: approval.ts] --> O
  R --> O
  O --> S[Services: packages/db/src]
  S --> C[Rules: packages/core]
  S --> D[(PostgreSQL)]
  G --> B[Bedrock, then Groq]
```

## An order, step by step

| Step | Code | Protected by |
|---|---|---|
| Get a token | `packages/db/src/accounts.ts` | Only a hash is stored |
| Search, menu | `packages/db/src/catalogue.ts` | Diet, allergens and budget; descriptions are never returned |
| Change the cart | `carts.ts`, then `changeCart` in `orders.ts` | One restaurant per cart |
| Preview | `checkout.ts` | Frozen copy, 10 minutes |
| Approve | Web button or a typed yes (`agent/yes.ts`); for MCP `apps/api/src/approval.ts` | TD-43, TD-53 |
| Place | `placeOrder` in `orders.ts` | One order per confirmation, checked again by database triggers |
| Track, cancel | `checkout.ts`, `packages/core/src/orders` | Status comes from elapsed time |

## Where to look

| Question | Start here |
|---|---|
| What must we build? | [01_PROJECT_PLAN](01_PROJECT_PLAN.md) (our notes, not the official brief) |
| What is next? | [06_TIMELINE](06_TIMELINE.md) |
| Why was it built this way? | [TECHNICAL_DECISIONS](TECHNICAL_DECISIONS.md) |
| What can go wrong? | [11_ARCHITECTURE_REVIEW](11_ARCHITECTURE_REVIEW.md), [04_FALLBACKS_AND_PITFALLS](04_FALLBACKS_AND_PITFALLS.md) |
| What is in the data? | [09_DATASET](09_DATASET.md) |
| AI, cost and voice | [AI_PROVIDER_ARCHITECTURE](AI_PROVIDER_ARCHITECTURE.md), [PROVIDER_COST_MODEL](PROVIDER_COST_MODEL.md), [08_VOICE_AGENT_PLAN](08_VOICE_AGENT_PLAN.md) |
| Setup and commands | [README](../README.md) |

## Open risks found in the 23 December audit

1. Fixed on 25 December: the official brief was supplied, and the contract follows it (TD-53).
2. Fixed on 25 December: `place_order` with only a confirmation ID was refused (TD-43).
3. Fixed on 24 December: `POST /api/eval/token` refused profiles without a budget (TD-46).
4. Nothing deployed, Neon empty. Login has no email check and no password reset (TD-54).
5. Fixed on 25 December: all 40 sample requests were run with a real model. Results and caveats: README.
6. The public rules say 26 December, 11:59 PM IST, and solo only.
