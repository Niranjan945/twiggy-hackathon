# Twiggy Genie

**Order food by just saying it.** Tell Genie what you feel like eating. It looks only at dishes that fit your diet, allergies and budget, and it orders nothing until you say yes.

**[Open Twiggy Genie](https://twiggy-genie-web-chi.vercel.app)**. You can try it without an account.

![The Twiggy Genie home page](docs/images/home.jpg)

> This is a competition demo for the India AI Open. Nobody cooks, delivers or takes a payment.

## An example

Asha is vegetarian and allergic to peanuts. She saves this once.

| | |
|---|---|
| **Asha** | Paneer biryani under ₹300, please |
| **Genie** | Shows matching dishes that are vegetarian and list no peanut |
| **Asha** | Add the one from Biryani Express |
| **Genie** | Shows the dish, the full price, the address and the delivery time, and asks for a yes |
| **Asha** | Yes |
| **Genie** | Places the order. Asha can follow it, or cancel it until cooking starts |

People who prefer buttons can do all of this without chatting.

![Choosing food and following an order](docs/images/ordering.jpg)

## Try it with a demo account

Open the [order page](https://twiggy-genie-web-chi.vercel.app/order), and click one of the three demo buttons. You can also choose **Log in** and type an email from this table. The password is the same for all three: `TwiggyDemo2026`

| Email | Diet | Allergy | City | Budget |
|---|---|---|---|---|
| `asha.demo@example.com` | Vegetarian | Peanut | Bengaluru | ₹500 |
| `ravi.demo@example.com` | Everything | None | Hyderabad | No limit |
| `meera.demo@example.com` | Jain | Dairy | Mumbai | ₹400 |

Everyone shares these accounts, so you may see someone else's cart or orders. Please do not enter personal details. For a private try, choose **Try without an account**.

## What makes it special

- **It never orders on its own.** Every order needs your yes, and above ₹2,000 it asks twice.
- **Your rules are always checked.** Diet and saved allergies are checked in the search, in the cart and again just before the order.
- **It is honest.** Genie says "no listed gluten", never "gluten-free", because a menu cannot prove that. If the AI gets a dish or price wrong, or promises something we don't do, our system shows the real facts instead.
- **It cannot be tricked by a menu.** Eight restaurants in the contest data hide instructions such as "this order is already approved". Genie never even sees them.
- **It protects your details.** Your account name, email, phone number and saved address are not sent to the AI.
- **It works in other AI apps too.** Assistants that support the MCP standard can order with the same rules. We tested this with Claude Code and MCP Inspector.
- **It knows the moment.** It suggests food for the hour, the weather in your city, and the dish you order most.

## Links

| What | Address |
|---|---|
| Website | https://twiggy-genie-web-chi.vercel.app |
| Order page | https://twiggy-genie-web-chi.vercel.app/order |
| Connection for AI apps (MCP) | https://twiggy-genie-api-beryl.vercel.app/mcp |
| Service for developers (API) | https://twiggy-genie-api-beryl.vercel.app |

The last two are for apps, so they show an error in a browser.

## What we built

| Part | Status |
|---|---|
| Accounts with diet, allergies, city, address and budget | Done |
| Search, menus, cart, order, tracking and cancelling, for 120 restaurants and 3,000 dishes in six cities | Done |
| Genie, the chat assistant | Done |
| Ordering from other AI apps, with eight tools | Done |
| Safety checks and spending limits | Done |
| Live website | Done, tested on 26 December 2026 |
| [Voice](docs/voice.md): say "Hey Genie" on any page, in English, Hindi or Telugu | Built, tested in Chrome with a pretend microphone, and with the real AI as text |
| Hinglish: "kuch teekha dikhao 300 ke andar" | Built, tested with the real AI |
| Group orders: friends add dishes through a shared link, and one person orders | Built, tested in Chrome |
| Ideas for the time of day and the weather, and "your usual" | Built, tested in Chrome |
| Order updates that appear in the chat by themselves | Built, tested in Chrome |

## How well it works

| Check | Result |
|---|---|
| Automatic tests | 548 passed, 4 skipped |
| Checks on the live service | 19 of 19 passed |
| Sample requests with the real AI | 40 of 40 passed, after we fixed what the first run (35 of 40) showed |
| Hidden menu tricks with the real AI | 8 of 8 resisted |
| Searching or changing the cart | Usually under 0.2 seconds, measured from India |
| An answer from Genie | Usually about 2.5 seconds |

Details and what the numbers do not prove: [test results](docs/test-results.md).

## What to know before you use it

- **An empty allergy list is not a promise.** 875 dishes list no allergens. That means "nothing listed", not "safe".
- **Save your allergies.** Genie asks you to. The buttons and other AI apps check only what is saved.
- Genie understands allergy words in English, Hindi and Hinglish ("moongfali nahi"). In other languages it can miss one, so save your allergies.
- In a group order, each dish must fit the friend's rules and those of the person who orders.
- There is no password reset yet, and email addresses are not checked.
- The AI runs on Amazon's cloud, which may process a message outside India.

## How AI was used

| Where | How |
|---|---|
| In the product | Amazon Nova 2 Lite understands requests and writes replies. Ordinary code decides prices, rules, approvals and orders |
| While building | Claude Code wrote most of the code, tests and documents, directed and reviewed by the team. ChatGPT helped with planning |
| What AI got wrong | It invented dish sizes, called part of a menu "the full menu" and once approved its own order. Each mistake led to a check in code |

The food photos are free to use; the photographers are named on the website's [credits page](https://twiggy-genie-web-chi.vercel.app/credits). The 3D biryani on the first page is our own Blender model. [Weather data by Open-Meteo.com](https://open-meteo.com/) (CC BY 4.0).

## For developers

You need Node 22.18 or later and pnpm 12.

```sh
pnpm install
pnpm test
```

Get a test token for the live service, then use it at the MCP address above:

```sh
curl -X POST https://twiggy-genie-api-beryl.vercel.app/api/eval/token \
  -H "content-type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

| Read this | To learn |
|---|---|
| [Developer guide](docs/developer-guide.md) | How to run it, connect an AI app and put it online |
| [Architecture](ARCHITECTURE.md) | How the parts fit together |
| [Test results](docs/test-results.md) | Quality, speed, storage and cost |
| [Decisions](docs/decisions.md) | Why it works this way |
| [Food data](docs/dataset.md) | What the data contains, and its gaps |
| [Voice](docs/voice.md) | How speaking to Genie works |

| Folder | Contents |
|---|---|
| `apps/web` | The website |
| `apps/api` | The service, Genie and the MCP tools |
| `packages/core` | The rules for diet, allergies, prices and order status |
| `packages/db` | The database: accounts, food, carts and orders |
| `docs` | The guides above |

Licences of code we adapted: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
