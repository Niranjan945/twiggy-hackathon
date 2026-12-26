# Architecture

Twiggy Genie has one set of ordering rules. The website, Genie and other AI apps all use it, so a rule can never hold in one place and be missing in another.

```mermaid
flowchart LR
  P[Person] --> W[Website<br/>apps/web]
  X[Other AI apps] -->|token| M["/mcp"]
  subgraph API[The service, apps/api]
    M --> O[Eight tools<br/>operations.ts]
    R[Buttons: REST API] --> O
    G[Genie<br/>agent/turn.ts] --> O
    G --> F[Privacy filter<br/>agent/privacy.ts]
    G --> V[Answer check<br/>agent/answer-check.ts]
  end
  W --> R
  W -->|chat| G
  F --> L[Amazon Nova 2 Lite]
  O --> S[Accounts, carts, orders<br/>packages/db]
  S --> C[Rules: diet, allergies, price<br/>packages/core]
  S --> D[(PostgreSQL)]
```

## Follow one order

Someone writes: *"Add one masala dosa and show me the preview."*

1. **The privacy filter** removes the saved address, emails and phone numbers. Then the AI sees the message.
2. **The AI suggests an action**, such as `add_to_cart` with a dish ID. It cannot do anything itself.
3. **Code checks the action**: diet, saved allergies, city, and whether the restaurant is open. Then it changes the cart.
4. **`preview_order` freezes** the items, prices, address and budget for 10 minutes and returns a confirmation ID.
5. **The answer check** compares the AI's reply with the real names, prices and totals before anyone sees it.
6. **The person says yes**, with the button or by typing it. Code reads the yes, not the AI.
7. **`place_order` checks everything again** in one database transaction and saves the order. Doing it twice returns the same order.

```mermaid
sequenceDiagram
  participant A as Genie or another AI app
  participant S as Service
  participant DB as Database
  A->>S: add_to_cart(dish)
  S->>S: diet, allergies, city, open?
  A->>S: preview_order
  S->>DB: freeze items, prices, address, budget
  S-->>A: confirmation ID and total
  Note over A: the person sees it and says yes
  A->>S: place_order(confirmation ID)
  S->>DB: check everything again, save once
  S-->>A: the order, or a clear refusal
```

## What keeps an order safe

- **A confirmation ID is a database record, not a sentence.** An AI can be talked into things; a record cannot. It belongs to one person and one exact cart, works once and expires after 10 minutes.
- **Above ₹2,000 two yeses are needed.** In another AI app, the first `place_order` is refused, and a new preview is needed.
- **Restaurant descriptions are never passed on,** because some contain tricks written for AIs.
- **Limit:** if another AI app cannot show our question to its user, we cannot see whether it asked. That is a limit of the MCP standard.

## Ordering together

1. Asha opens a menu, presses **Order with friends** and shares the link.
2. Ravi opens it, says what he eats, and picks dishes. Each dish must fit Ravi's rules **and** Asha's, because it ends up in her cart. Ravi is never told what Asha avoids.
3. Asha presses **Put it all in my cart**. The group closes, and a normal order begins: preview, budget, and Asha's yes.

The link holds a random code of 96 bits and works for three hours. Names in a group are never sent to the AI.

## Accounts and privacy

- Logging in returns a random token that works for 30 days. The database keeps only its fingerprint (SHA-256). Passwords are hashed with scrypt.
- The website keeps the token in the browser tab. There are no cookies, so another website cannot act for you.
- Test accounts from `/api/eval/token` have no password, and their profile cannot change.
- The AI never gets account names, account IDs or tokens. City, diet, allergies, orders and the person's own words still go out, so this is less exposure, not anonymity.
- The weather service gets only the position of a city centre, from our server. It learns nothing about a person.
- An AI app that is connected through `/mcp` gets the full results, because it acts for the person.

## What is stored

| Tables | Contents |
|---|---|
| `user`, `account`, `profile`, `access_token` | People, their rules and their logins |
| `restaurant`, `dish` | The food data, with its original IDs |
| `cart`, `cart_item` | One active cart per person, from one restaurant |
| `confirmation` | The frozen preview |
| `order`, `order_item` | Orders. The database refuses to rewrite them |
| `group_order`, `group_member`, `group_pick` | Group orders: the link, who joined, and who chose what |
| `conversation`, `chat_message`, `tool_execution` | Chats and what each action did |
| `provider_usage` | Tokens and cost of each AI call |
| `fee_rule`, `offer` | Simulated fees and offers, never for test accounts |
| `session`, `verification` | Not used |

Money is stored in whole paise, so ₹151 is `15100`. Every query looks only at the person behind the token.

The order status follows the clock: placed, accepted after 1 minute, cooking after 2, on the way after the cooking time, and delivered after the travel time.

## Choices and their price

| Choice | Why | The price |
|---|---|---|
| Check the whole answer before showing it | No invented dishes or prices | The text arrives in one piece, not word by word |
| Status from the clock | A restart loses nothing | The service has to look every 5 seconds while someone follows an order |
| Straight-line distance at 20 km/h | No map service needed | Delivery time is an estimate |
| No sessions in `/mcp` | Any copy of the service can answer | The service cannot start a conversation |
| Search in code, over one city's 500 or so dishes | The same rules as cart and order | A much larger menu would need an index |

More reasons: [docs/decisions.md](docs/decisions.md).
