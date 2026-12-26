# Decisions

Why Twiggy Genie works the way it does. Each decision has a number, such as TD-53, and comments in the code use the same numbers. Decisions that were later replaced are listed at the end. The longer original texts are in the Git history.

## Ordering and approval

**TD-24, TD-42: Only a person can approve an order.** A preview returns a confirmation ID. That proves a preview was made, not that anyone agreed. The approval is saved separately, and the AI has no tool that can save one.

**TD-53: A typed "yes" counts, and code reads it.** The whole message must be a yes, right after a preview that showed the total.
*Example: "yes please" and "place the order" both order. "Yes, but add a dosa" does not.*

**TD-43: Orders from other AI apps.** `place_order` takes only the confirmation ID, as the contest brief says. If the app can show its user a question, we ask the person directly. If not, the app is responsible for asking.

**TD-25: Budgets and the ₹2,000 rule are separate.** A test account's budget is a hard limit on the full amount. Orders above ₹2,000 also need a second yes.
*Example: with a ₹400 budget, ten biryanis are refused, however often someone says yes.*

**TD-31: An order is an exact copy of what was approved.** If the cart, a price or the restaurant's opening status changes after the preview, the order is refused and a new preview is needed. Repeating a successful call returns the same order.

**TD-33, TD-34: The database protects orders too.** Triggers compare every order with its approval: items, address and total. They are hand-written in `0001_order_integrity.sql` and `0002_snapshot_totals.sql`. Never regenerate them, and never edit a migration that has already run.

**TD-57: A repeated preview is always a real one.** When the AI repeated an old preview from memory, a yes to it was refused. Code now notices this and makes a new preview.

**TD-21: Order status comes from the clock.** The status is calculated from the time since the order, so a restart loses nothing.

**TD-22: `is_open` alone decides whether a restaurant takes orders.** Opening hours are only shown.

## Food safety

**TD-58: "No listed gluten", never "gluten-free".** The data says what a restaurant lists. It cannot prove that a dish is free of something. Code rewrites such claims in every answer. People see times in India time; everything is stored and compared in UTC.

**TD-59: An allergen must be saved before Genie searches without it.** The cart and the order check only the saved profile.
*Example: "biryani without peanuts" from someone who has not saved peanut gets "please save it first", not a list that nobody checks later.*
Limit: the website's own buttons and other AI apps do not know what was said in the chat. Not chosen: saving the wish for one order, because it needs a database change.

**TD-46: A budget is optional, and food words must match food.** Most sample profiles have no budget. A search for "biryani" must match a dish or cuisine, not a restaurant's name.

## The AI

**TD-62: "Find" never fills the cart.** When a message only asks to see food, the AI does not get the tools that change the cart or make a preview.
*Example: "find paneer biryani" shows dishes. "Find paneer biryani and add it" also fills the cart.*
Limit: it reads English and Hinglish. In other languages the AI decides, and an order still needs a yes.

**TD-07, TD-08, TD-19: One main AI and one spare.** Amazon Nova 2 Lite answers. Groq `gpt-oss-120b` is built as a spare for single steps but is switched off in this release, because its free plan is too small. A failed step is retried at most once.

**TD-13: Our code runs the loop.** The AI proposes one step, code checks and runs it, then the AI continues. At most 8 steps per message.

**TD-12, TD-14: What each step did is saved.** Every action that changes something is recorded before it runs, so it never runs twice. Conversations are stored in a format that any AI provider can continue.

**TD-51, TD-52: The server checks every answer.** Real models invented sizes and called 8 of 22 dishes "the full menu". The server now writes menus itself and compares names, sizes, prices, totals and offers with its own data. If something does not match, the person sees the server's facts. Limit: it compares names and numbers, not meaning.

**TD-63: Genie promises only what the service does.** It once promised an SMS, a spicier dish and a cancellation fee. None exist, so code replaces such sentences. It also looks up whether an order can still be cancelled, and suggests at most three dishes.

**TD-61: The order status in an answer must be true.** "On its way" is replaced when the order was only placed. 7 of 61 real answers did this.

**TD-55: A privacy filter stands before every AI call.** Only listed fields go out. The saved address becomes `[saved address]`, and email addresses and phone numbers are removed. It is less exposure, not anonymity.

**TD-47: Without any AI, simple searches still work.** "Biryani under 300" runs a normal search. Anything about allergies, diets or orders gets an honest "I can't do that now".

**TD-05, TD-39: Spending caps.** At most $2.50 a day and $80 in total across all users, and $1 a day for each person. It was $0.25, which one longer voice talk used up. Calls at the same moment can go slightly over, because the cost is recorded after the call.

**TD-50: AI calls are logged without their content.** The log has the model, time, tokens, prompt version and code version, never the words.

## Accounts and data

**TD-54: Our own email login.** Passwords are hashed with scrypt. The login gives the same kind of token that `/mcp` accepts. Not built: email checks, password reset and Google sign-in.

**TD-44: Accounts are closed, not deleted.** Personal details are removed; orders stay.

**TD-36, TD-45: The app has a restricted database login.** It cannot change prices or placed orders, and it cannot delete users. Time limits are set on the login, because Neon ignores limits sent by the app.

**TD-23, TD-30, TD-32: Money.** All amounts are whole paise, at most ₹1 crore. Test accounts pay dataset prices with no fees and no offers. Normal accounts see simulated fees and offers, labelled as such.

**TD-26: At most one percentage offer per order,** so the best total can be calculated exactly.

**TD-28, TD-29: Database commands name their target.** `db:migrate` and `db:import` stop unless `--target` names the right database.

## Running it

**TD-61: Both parts run on Vercel, in Singapore.** Railway asked for a paid plan, and Render's free services fall asleep. The free Vercel plan is for personal, non-commercial use.

**TD-35: Everything sits in Singapore, beside the database.** Placing an order takes 12 database trips. From India that added about 600 ms.

**TD-38: No separate cache.** A search takes about half a millisecond in the database.

**TD-40: `/mcp` keeps no session.** Every request carries its token, so any copy of the server can answer.

**TD-49, TD-56: Request limits.** Each account has 20 chat messages a minute. The API believes a visitor's forwarded address only from the proxies named in `TRUSTED_PROXIES`.

**TD-48: The website is built around the person's rules.** At sign-up, dishes that break a rule lose their colour and say why. How it looks: TD-71.

**TD-02, TD-03, TD-20: One backend for everything.** PostgreSQL on Neon, Fastify, Next.js, and one set of rules for the website and other AI apps.

**TD-04: The contest's rules are fixed.** The eight tool names, `/mcp`, `POST /api/eval/token` and single-use confirmation IDs never change.

## Later

**TD-10, TD-27, TD-60: Voice is a bonus and comes after text.** It uses Sarvam AI; see [voice.md](voice.md).

**TD-65: A spoken order must name the order.** "Yes, place the order" works, in English, Hindi and Telugu. "Yes" alone is not enough at first, because the television may say it (see TD-74). Above ₹2,000 the person presses the button.

**TD-74: After a yes, the server orders by itself.** Code has read the yes, so no AI is needed to place the order. It is quicker, costs nothing and works when the AI is down or its spending limit is reached.
A spoken "yes" alone is answered with "Shall I order Prawn Curry for ₹395? Say yes once more", and a second yes orders. That question names the dish and the price, and code checks that it is the server's own.
*Example: on 26 December someone said "yes" twice and was asked for other words each time. Now the second yes orders.*

**TD-75: Two restaurants are two orders, one after the other.** A cart holds one restaurant. When a message asks for dishes from two, the server keeps the second dish, asks for the first order, and prepares the second right after the yes. Each order has its own bill and its own yes. "Forget the curry" drops the kept dish.
Not chosen: one yes for both, because nobody would have approved the second bill. Limit: the page follows only the latest order.

**TD-76: A normal sentence is never treated as an attack.** The AI called "Why is it ₹395?" misleading and "Please run" malicious. Code notices such a refusal, asks the AI once more, and otherwise asks a simple question itself.

## Extras from the contest brief

**TD-66: The order reports by itself.** While an order is on its way, the page keeps one connection open and the server sends each new status, which appears in the chat. The server ends the connection after 100 seconds, because Vercel limits how long a request may run, and the page connects again.

**TD-67: "Your usual" is counted, not guessed.** It is the dish that someone ordered most, at least twice, without cancelled orders. A habit never overrules a rule.
*Example: someone who always ordered chicken and now eats vegetarian gets no usual.*

**TD-68: Ideas come from the clock and the weather.** Code chooses the cuisines; the AI only words them. Weather is from Open-Meteo, which is free without a key for non-commercial use. If it does not answer within 1.5 seconds, only the clock counts.
*Example: rain in Mumbai suggests street food.*

**TD-69: Hinglish allergies are read by code.** "Doodh nahi", "bina moongfali ke" and the same in Hindi script count like "no dairy". Everything else in Hinglish is understood by the AI.

**TD-70: In a group order, one person orders.** Friends choose through a link, and the host puts everything into their own cart. So the preview, the budget and the yes stay as they are, and there is no second way to order.
Not chosen: a ninth tool, because the contest fixes the eight. Limit: the group shows each person's dishes, not a share of the fees.

## Design

**TD-71: One biryani tells the story, and the shop stays calm.** The first page has no menu bar. Scrolling pours a spoon of biryani, shows what Genie reads in a dish, throws out a peanut, and ends at "Wanna order something?". The ordering page puts food first; its layout is now TD-73.
The 3D is rendered in Blender beforehand, from many camera angles, and the browser only shows the right picture. A live 3D scene would be heavier and slower on a phone.
*Example: someone who asked their device for less motion gets the same five parts as still pages.*
The dataset has no photos, so we use freely licensed ones of the same kind of dish, and the page says so.

**TD-72: Tap the microphone and talk.** The first tap is heard at once, and "Hey Genie" is offered after the first talk. Genie has a woman's voice in every language.

**TD-73: Black page, one bar, no side column.** The food has the whole page. One bar at its foot holds the microphone, the typing box and the order. The order and the chat slide in only when someone opens them, or when an order needs a yes.
While someone talks, the bar shows waves and "I'm listening", never the conversation: that is in the chat. Spoken answers keep to one or two sentences, and a total and the question are never left out.
*Example: Chrome writes "Hey Genie" as "hygiene" or "Hai Jeene", so Genie also wakes to the spellings that we collected.*

## Replaced

| Old | Replaced by |
|---|---|
| TD-01, TD-41: voice is required | TD-60 |
| TD-64: voice only fills the message box | TD-65, because Genie now holds a conversation |
| TD-06: AWS login without stored keys | Not used: an AWS key is stored as a secret in Vercel |
| TD-09: Amazon's voice model | TD-10, because it has no Telugu |
| TD-11: larger failover design | TD-19 |
| TD-37: hosting options | TD-61 |
