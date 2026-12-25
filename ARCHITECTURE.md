# Architecture

Twiggy Genie has three parts that share one set of rules: a commerce backend, an MCP server and Genie, a web chat agent.

```mermaid
flowchart LR
  P[Person] --> W[Web app<br/>Next.js, apps/web]
  X[Claude Desktop, Cursor,<br/>MCP Inspector] -->|Streamable HTTP + bearer token| M["/mcp"]
  T[Automated tests] -->|POST /api/eval/token| R[REST API]
  subgraph API[apps/api, Fastify]
    M --> O[The eight tools<br/>operations.ts]
    R --> O
    G[Genie agent<br/>agent/turn.ts] --> O
    G --> V[Answer check<br/>agent/answer.ts]
    G --> F[Privacy filter<br/>agent/privacy.ts]
  end
  W -->|cart, preview, approval| R
  W -->|/api/chat, server-sent events| G
  F --> L[Bedrock Nova 2 Lite,<br/>then Groq gpt-oss-120b]
  O --> S[Services<br/>packages/db]
  S --> C[Rules: diet, allergens, price,<br/>order status, packages/core]
  S --> D[(PostgreSQL)]
```

The eight tools are defined once, in `apps/api/src/operations.ts`. The REST API, `/mcp` and the agent run the same functions, so a rule cannot hold in one place and be missing in another. The agent runs inside the API and calls these functions directly instead of going through `/mcp` over the network.

## How an order is made safe

```mermaid
sequenceDiagram
  participant A as Assistant or Genie
  participant S as Server
  participant DB as PostgreSQL
  A->>S: add_to_cart(dish_id)
  S->>S: diet, allergens, city, open?
  A->>S: preview_order
  S->>DB: freeze items, prices, address, budget (10 minutes)
  S-->>A: confirmation_id and total
  Note over A: shows it and waits for the person's yes
  A->>S: place_order(confirmation_id)
  S->>DB: one transaction: owner, expiry, unused, same cart, prices, diet, allergens, open, budget
  S-->>A: order, or a refusal with a reason
```

- **Why the confirmation ID lives in code.** A prompt can be talked around; a database row cannot. The ID is random, belongs to one user and one exact version of the cart, expires after 10 minutes and works once. Repeating it returns the same order.
- **Genie (web chat).** The model cannot approve an order. The server saves the approval when the person presses the button, or when their whole message is a plain "yes" right after a preview whose total they were shown (`agent/yes.ts`). If the model forgets to show the preview, the server adds it.
- **Other assistants (MCP).** The confirmation ID is the contract. If the app can show a question from the server (elicitation), the person is asked directly. If not, the server cannot see whether the assistant asked: that is a limit of MCP, not something we can check.
- **Above ₹2,000** two yeses are needed. In MCP the first `place_order` is refused; a new preview, made after that, is needed for the second.
- **Restaurant descriptions** hold prompt injections, so no tool returns them. Even a model that obeys one cannot order, change the address or add an unsafe dish.

## Accounts

Sign-up and login (`apps/api/src/auth.ts`) return a random bearer token, valid for 30 days, which is the same kind that `/mcp` accepts. Passwords are hashed with scrypt and a salt per person. A wrong email and a wrong password give the same answer after the same work, and ten attempts per email are allowed in 15 minutes. There are no cookies, so another website cannot act for a signed-in user. The web app keeps the token in the browser tab's `sessionStorage`; a script injected into our own page could read it.

`/api/eval/token` is a separate mechanism for tests: those accounts have no password and cannot change their profile or make more tokens.

## What an AI provider sees

Every request to a model is rebuilt by `outbound()` in `agent/privacy.ts`, and `modelStep` sends nothing else. Tool results are copied field by field from a list, so a new field stays with us until someone adds it. The saved address becomes `[saved address]`; the server puts it back only on the person's own screen. Email addresses and phone numbers are removed from everything, including old messages. Names, account IDs, cart IDs and tokens are never sent.

Carts, approvals and the answer check use the originals. This is less exposure, not anonymity: city, diet, allergens, orders and free text still go out, and a number written in words or an address that is not the saved one is not recognised. An app connected over `/mcp` gets the full tool results, because it acts for the person.

## How Genie decides to ask or act

The model decides, with these limits in code: it asks one question if a request names nothing to search for ("something nice", or "make it two" with an empty cart); otherwise it searches and suggests. It never orders without the yes above. Diet, allergens and a test account's budget come from the saved profile, never from the conversation.

The server then compares the answer with the tool results: dish names, sizes, prices, totals and offers. If something does not match, the person sees the tool's own facts instead. This reads names and amounts, not meaning, so a wrong sentence about ingredients can still pass. One kind is caught: "gluten-free" and similar claims, in English, become "no listed gluten", because the data only says what a restaurant lists.

## Data model

| Tables | Contents |
|---|---|
| `user`, `account` | Name, email and the scrypt password hash |
| `session`, `verification` | Unused; kept for a later move to Better Auth |
| `profile` | Diet, allergens, city, address, default budget, account type |
| `access_token` | Bearer tokens, stored only as SHA-256 hashes |
| `restaurant`, `dish` | The dataset, with its IDs unchanged |
| `cart`, `cart_item` | One active cart per user, one restaurant per cart, a version that every change increases |
| `confirmation` | The frozen preview; its ID is the confirmation ID |
| `order`, `order_item` | Protected by triggers: an order needs a used, matching confirmation and cannot be rewritten |
| `conversation`, `chat_message`, `tool_execution` | Chat history and what each tool call did |
| `provider_usage` | Tokens and cost of each model call |
| `fee_rule`, `offer` | Simulated fees and offers, never used for test accounts |

Money is stored in whole paise. Every cart, confirmation and order has one `user_id`, and every query filters by the user behind the token. The order status is calculated from the time since the order: PLACED, ACCEPTED after 1 minute, PREPARING after 2, OUT_FOR_DELIVERY after the preparation time, DELIVERED after the travel time.

## Trade-offs

| Choice | Gain | Price |
|---|---|---|
| Whole answers are checked before they are shown | No invented dishes or prices | Tool steps stream live, but the text arrives in one piece |
| Search in code over one city's dishes (about 500) | The same rule functions as cart and order | Would need an index for a much larger catalogue |
| Status from elapsed time, no background job | Survives restarts, nothing to repeat | No push: the page asks for updates |
| Straight-line distance at 20 km/h | No map service | Only an estimate |
| MCP without sessions | Any server instance can answer | No server-started messages |
| Bedrock first, Groq as fallback | A chat survives one provider failing | Groq's free plan is too small for real traffic |

Reasons and rejected options: `twiggy_genie_documentation_pack/TECHNICAL_DECISIONS.md`.
