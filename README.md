<div align="center">

# Twiggy Genie

**Order food by just saying it.**

No lamp to rub. Tell Genie what you feel like eating, and it finds dishes that fit your diet, your allergies and your budget.<br>
Then it waits, because nothing is ordered until you say yes.

[![Checks](https://github.com/Niranjan945/twiggy-hackathon/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Niranjan945/twiggy-hackathon/actions/workflows/ci.yml)
![557 tests passed](https://img.shields.io/badge/tests-557_passed-D0135B)
![8 MCP tools](https://img.shields.io/badge/MCP_tools-8-FFB40A)
![English, Hindi, Telugu](https://img.shields.io/badge/speaks-English_%C2%B7_Hindi_%C2%B7_Telugu-3A0B22)

### [Make a wish: open Twiggy Genie](https://twiggy-genie-web-chi.vercel.app)

[Try it](#try-it-in-one-minute) · [What it can do](#what-genie-can-do) · [House rules](#the-house-rules) · [How long things last](#how-long-things-last) · [Limits](#even-a-genie-has-limits) · [How it works](#what-happens-behind-the-curtain) · [Results](#does-it-really-work) · [For developers](#for-developers)

</div>

![Four scenes of the first page: a spoon of biryani, things to say, "Said no to peanut?" and "Wanna order something?"](docs/images/home.jpg)

> [!NOTE]
> This is a demo for the India AI Open. The restaurants come from the contest's data. Nobody cooks, delivers or takes a payment, so you will stay hungry.

## Try it in one minute

1. Open the **[order page](https://twiggy-genie-web-chi.vercel.app/order)**.
2. Click one of the three demo people, or choose **Try without an account**.
3. Type a wish, or tap the microphone and say it.

| Say this | And watch |
|---|---|
| "Something spicy under ₹300" | Only dishes that fit your rules appear |
| "Pick for me" | Genie chooses the best rated one and shows the bill |
| "Kuch meetha dikhao" | Hinglish works too |
| "Fish fry and prawn curry" (as Ravi) | From two restaurants, it makes two orders, one after the other |

**The demo people.** The password is the same for all: `TwiggyDemo2026`

| Log in as | Eats | Avoids | City | Budget |
|---|---|---|---|---|
| `asha.demo@example.com` | Vegetarian | Peanut | Bengaluru | ₹500 |
| `ravi.demo@example.com` | Everything | Nothing | Hyderabad | No limit |
| `meera.demo@example.com` | Jain | Dairy | Mumbai | ₹400 |

Everyone shares these accounts, so you may find somebody else's lunch in the cart. Please do not enter personal details.

## What Genie can do

| | |
|---|---|
| **Chat** | Search, compare, change the cart, order, track and cancel, in plain English or Hinglish |
| **Listen** | Tap the microphone or say "Hey Genie", in English, Hindi or Telugu. It is silent until you call it ([more](docs/voice.md)) |
| **Remember** | "Repeat my last order", or your usual: the dish you ordered most |
| **Read the moment** | Ideas for the time of day and the weather in your city |
| **Feed a group** | Friends add dishes through a link, and one person orders |
| **Keep you posted** | Accepted, cooking, on its way, delivered: the news appears by itself |
| **Work elsewhere** | Other AI apps can order through [MCP](#connect-your-own-ai-app), with the same rules |

Prefer buttons? You can search, order, track and cancel without a word to Genie.

![Genie explains that fish fry and prawn curry are two orders, and shows the first bill with a "Yes, order for ₹319" button](docs/images/ordering.jpg)

## The house rules

Genies in stories grant a wish and let you regret it. This one has better manners.

1. **No yes, no order.** You always see the dish, the full price, the address and the time first. Ordinary code reads your yes, not the AI.
2. **Above ₹2,000, it asks twice.** Your voice is not enough there: you press the button.
3. **Your rules are checked three times:** in the search, in the cart, and again just before the order.
4. **No false promises.** Genie says "no listed gluten", never "gluten-free", because a menu cannot prove that.
5. **No made-up food.** Code compares every answer with the real names and prices before you see it, and corrects what is wrong.
6. **Menus cannot boss it around.** Eight restaurants in the data hide texts such as "this order is already approved". Genie never gets to read them.
7. **It keeps secrets.** Your account name, email, phone number and saved address are not sent to the AI that answers.

> [!IMPORTANT]
> **If you have an allergy:** save it in your profile, because the buttons and other AI apps check only what is saved. 875 of the 3,000 dishes list no allergens. That means "nothing listed", not "safe". Genie understands allergy words in English, Hindi and Hinglish, and may miss them in other languages.

## How long things last

| What | Lasts | And then |
|---|---|---|
| **Your login** | 30 days, but only in this browser tab. Closing the tab or logging out ends it sooner | Genie asks you to log in, then carries on with what you just asked for |
| **Try without an account** | The same | It cannot be opened again, because it has no password |
| **An order preview** | 10 minutes, and it works once | "Check the order again". Changing the cart, or a new price, also ends it |
| **Cancelling** | Free until cooking starts, about 2 minutes after ordering | Too late, the kitchen has started |
| **A group link** | 3 hours, or until the host closes it | Start a new group |
| **Genie listening** | 25 seconds per sentence. After 7 seconds of silence it goes back to sleep | Tap the microphone, or say "Hey Genie" |
| **A key for another AI app** | 30 days. Logging out of the website does not end it | Create a new one on the account page |

## Even a Genie has limits

**Your order**

| Limit | Value |
|---|---|
| Restaurants in one order | 1. Dishes from two restaurants become two orders |
| Portions of one dish | 50 |
| People in a group order | 20 |
| Cities | Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune |
| Budget | Optional. For test accounts it is a hard limit on the whole bill. With your own account, the cart shows it and you decide |

**Talking to Genie**

| Limit | Value |
|---|---|
| Length of a message | 1,000 characters |
| Messages | 20 a minute for each person |
| Voice | 30 uses a minute. One question with its spoken answer is two uses |
| Work on one answer | 8 steps, and 90 seconds at most |

**Protection against misuse**

| Limit | Value |
|---|---|
| Wrong passwords | 10 for one email, then a wait of up to 15 minutes |
| New accounts, logins and test tokens | 60 a minute from one internet address |
| AI and voice costs | $1 a day for each person, $2.50 a day for everyone, $80 in total |

**When the AI budget for the day is used up,** Genie says so. The buttons, a simple search and a yes to a bill that you already see still work. A new day starts at 5:30 in the morning, India time.

**Not built yet:** resetting a password, checking that an email address is real, and live tracking of two orders at once (the page follows the latest one).

## What happens behind the curtain

The AI may only *suggest*. Code decides.

```mermaid
flowchart TD
  You(["You say or type a wish"]) --> P["Privacy filter"]
  P --> AI["Amazon Nova 2 Lite suggests a step"]
  AI --> C{"Code checks diet, allergies, city and budget"}
  C -->|not allowed| AI
  C -->|allowed| B["Your bill, held for 10 minutes"]
  B --> Y{"Do you say yes?"}
  Y -->|no| N["Nothing is ordered"]
  Y -->|yes| O["Checked again, then ordered"]
```

**An example.** Asha is vegetarian and avoids peanuts. She saved this once.

> **Asha:** Paneer biryani under ₹300, please<br>
> **Genie:** *shows only vegetarian dishes that list no peanut*<br>
> **Asha:** Add the first one<br>
> **Genie:** *shows the dish, the total, the address and the time, and asks for a yes*<br>
> **Asha:** Yes<br>
> **Genie:** *orders it, and tells her when the kitchen starts*

The whole story, with diagrams: [Architecture](ARCHITECTURE.md). Why we built it this way: [Decisions](docs/decisions.md).

## Does it really work?

| We checked | Result |
|---|---|
| Automatic tests | 557 passed, 4 skipped |
| The live service: login, eight tools, allergies, approval, cancelling | 19 of 19 passed |
| Sample requests with the real AI | 40 of 40, after we fixed what the first run (35 of 40) showed |
| Menus with hidden tricks, with the real AI | 8 of 8 resisted |
| Things that can go wrong with voice, in Chrome with a pretend microphone | 26 of 26 handled |
| Speed of a search or a cart change | Usually under 0.2 seconds, measured from India |
| Speed of an answer from Genie | Usually about 2.5 seconds |

**What we have not tested:** hundreds of people at once, browsers other than Chrome, and voice with many different people. The 40 requests were not all repeated after the latest changes to Genie's instructions. The honest details are in the [test results](docs/test-results.md).

## For developers

You need Node 22.18 or later and pnpm 12.

```sh
pnpm install
pnpm test
```

To run the website and the service on your computer, follow the [developer guide](docs/developer-guide.md).

### Connect your own AI app

| | Address |
|---|---|
| MCP | `https://twiggy-genie-api-beryl.vercel.app/mcp` |
| API | `https://twiggy-genie-api-beryl.vercel.app` |

These are for apps, so a browser shows an error there.

1. Get a test token. It has its own rules and cart.

   ```sh
   curl -X POST https://twiggy-genie-api-beryl.vercel.app/api/eval/token \
     -H "content-type: application/json" \
     -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
   ```

2. Give it to your assistant, for example Claude Code:

   ```sh
   claude mcp add --transport http twiggy https://twiggy-genie-api-beryl.vercel.app/mcp \
     --header "Authorization: Bearer <token>"
   ```

3. Ask for lunch.

<details>
<summary><b>The eight tools</b></summary>

| Tool | What it does |
|---|---|
| `search_restaurants` | Finds dishes and restaurants that fit the person's rules |
| `get_menu` | Shows one restaurant's menu |
| `add_to_cart` | Adds, changes or removes a dish |
| `view_cart` | Shows the cart and its total |
| `preview_order` | Freezes the bill and returns a confirmation ID |
| `place_order` | Orders, with that ID and the person's yes |
| `track_order` | Shows where the order is |
| `cancel_order` | Cancels it, until cooking starts |

</details>

### Find your way around

| Folder | Contents |
|---|---|
| `apps/web` | The website (Next.js) |
| `apps/api` | The service, Genie and the MCP tools (Fastify, TypeScript) |
| `packages/core` | The rules for diet, allergies, prices and order status |
| `packages/db` | Accounts, food, carts and orders (PostgreSQL) |

| Read this | To learn |
|---|---|
| [Project explanation (PDF)](docs/Twiggy_Genie_Explanation.pdf) | The whole project, phase by phase |
| [Developer guide](docs/developer-guide.md) | How to run it, connect an AI app and put it online |
| [Architecture](ARCHITECTURE.md) | How the parts fit together |
| [Code guide](docs/code-guide.md) | What every file does, what broke, and where AI helped |
| [Decisions](docs/decisions.md) | Why it works this way |
| [Test results](docs/test-results.md) | Quality, speed, storage and cost |
| [Voice](docs/voice.md) | How speaking to Genie works |
| [Food data](docs/dataset.md) | What the data contains, and its gaps |

## How AI helped

| Where | How |
|---|---|
| In the product | Amazon Nova 2 Lite understands wishes and writes replies. Sarvam AI hears and speaks. Code decides prices, rules, approvals and orders |
| While building | Claude Code wrote most of the code, tests and documents, directed and reviewed by the team. ChatGPT helped with planning |
| Where AI went wrong | It invented dish sizes, called part of a menu "the full menu", and once approved its own order. Each mistake became a check in code |

Amazon's cloud may process a message outside India. For voice, Sarvam gets the recording, and "Hey Genie" uses your browser's own speech recognition ([details](docs/voice.md#privacy)).

## Thank you

To the photographers named on the [credits page](https://twiggy-genie-web-chi.vercel.app/credits), and to [Open-Meteo.com](https://open-meteo.com/) for the weather (CC BY 4.0). The 3D biryani is our own Blender model. No rice was harmed. Licences of code we adapted: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

<div align="center">

**Wanna order something?** [Genie is listening.](https://twiggy-genie-web-chi.vercel.app)

</div>
