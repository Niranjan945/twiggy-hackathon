# Code guide

What every file does, in plain words. It has three main parts: [backend](#part-1-backend), [frontend](#part-2-frontend) and [database](#part-3-database). Then come the [tests and settings](#part-4-tests-tools-and-settings), and [what broke and where AI helped](#part-5-what-broke-and-where-ai-helped).

Each file is explained in the same order:

- **Role**: why the file exists
- **Main functions**: the ones worth knowing
- **Organised**: how the code is arranged, from top to bottom
- **What it does**: what happens when it runs

## The map

| Part | Folder | In one sentence |
|---|---|---|
| Backend | `apps/api` | Receives requests, talks to the AI, and decides |
| Backend rules | `packages/core` | Pure rules for diet, allergies, prices and order status. No database, no internet |
| Frontend | `apps/web` | What people see and hear |
| Database | `packages/db` | Everything that reads or writes PostgreSQL |

They depend on each other in one direction only: `core` ← `db` ← `api`. The website talks to the API over the internet and shares no code with it.

### Follow one message through the files

Asha types *"paneer biryani under 300"*, and later *"yes"*.

| Step | File | What happens |
|---|---|---|
| 1 | `apps/web/app/order/page.tsx` | Sends her words |
| 2 | `apps/api/src/agent/route.ts` | Checks her login and her message limit |
| 3 | `apps/api/src/agent/turn.ts` | Runs the conversation |
| 4 | `apps/api/src/agent/privacy.ts` | Removes contact details |
| 5 | `apps/api/src/agent/model-step.ts` | Asks the AI, which suggests `search_restaurants` |
| 6 | `apps/api/src/operations.ts` | Runs that tool |
| 7 | `packages/db/src/catalogue.ts` | Finds dishes, using the rules of `packages/core` |
| 8 | `apps/api/src/agent/answer-check.ts` | Compares the AI's answer with the real data |
| 9 | `apps/api/src/agent/typed-approval.ts` | Later reads her "yes", without the AI |
| 10 | `packages/db/src/orders.ts` | Checks everything again and saves the order |

---

# Part 1: Backend

## 1.1 Starting the server

### `apps/api/src/server.ts`

- **Role**: starts the API on a normal computer.
- **Main functions**: `shutDown()` closes the server calmly.
- **Organised**: make the app, listen on a port, then react to a stop signal.
- **What it does**: `pnpm dev:api` runs this file. When asked to stop, it finishes open requests, but does not wait forever for a stuck one.

### `apps/api/src/vercel.ts`

- **Role**: starts the same API on Vercel.
- **Main functions**: `handler(request, response)`, which Vercel calls for every request.
- **Organised**: one app per running copy, made once at the top, then the handler.
- **What it does**: waits until the app is ready and hands the request over. It opens no port, because Vercel does that.

### `apps/api/src/create-api.ts`

- **Role**: joins all the parts into one API. Both files above use it.
- **Main functions**: `createApi(env)`.
- **Organised**: read the settings, open the database, build the app, and close the database when the app closes.
- **What it does**: prefers the restricted database login (`APP_DATABASE_URL`) and passes in the AI models, the speech service and the weather.

### `apps/api/src/config.ts`

- **Role**: reads and checks the server's settings.
- **Main functions**: `readConfig(env)`, and `isProxyAddress()` for the list of trusted proxies.
- **Organised**: small helpers, one schema with every setting, then the function.
- **What it does**: stops the server from starting when a setting is wrong. *Example: the proxy setting "1" is refused, because it would quietly mean the address 0.0.0.1.*

### `apps/api/src/app.ts`

- **Role**: builds the web server and connects every group of routes.
- **Main functions**: `buildApp(options)`, and inside it `contextFor()`, the only way to find out who is calling.
- **Organised**: the options with a comment for each, error handling, the health checks, then the routes.
- **What it does**: `/health` says that the program runs, `/ready` that the database answers. Everything else needs a token, apart from the few public routes such as login. One address may send 600 requests a minute.

## 1.2 Accounts and routes

### `apps/api/src/auth.ts`

- **Role**: sign-up, login, logout and the profile.
- **Main functions**: `registerAuth()`; `knownAllergens()` and `knownCity()` refuse words we cannot check.
- **Organised**: the allowed shape of each input, the two checks, then one block for each route.
- **What it does**: returns a token after a login. Ten wrong passwords for one email mean a wait of up to 15 minutes. Right passwords are not counted, so many people can share a demo account. Test accounts cannot change their profile.

### `apps/api/src/routes.ts`

- **Role**: the normal web addresses behind the buttons.
- **Main functions**: `registerRoutes()`, with a small helper `serve()` that ties an address to a tool.
- **Organised**: the public test token first, then one line for each tool, then the extras.
- **What it does**: `GET /api/cart`, for example, runs the tool `view_cart`. The extras are the list of cuisines, the suggestions, and the button that saves a person's approval. That last one is not a tool on purpose, so the AI cannot approve its own order.

### `apps/api/src/operations.ts`

- **Role**: defines the eight tools, once, for everybody.
- **Main functions**: the `operations` list: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.
- **Organised**: each tool has a title, a description for AIs, the allowed input, the shape of the output, whether it only reads, and the function that runs.
- **What it does**: checks the input and calls the database package. The website, Genie and other AI apps all use this list, so a rule cannot differ between them.

### `apps/api/src/tool-result-schemas.ts`

- **Role**: describes what each tool returns, for other AI apps.
- **Main functions**: `searchOutput`, `menuOutput`, `cartOutput`, `previewOutput`, `orderOutput`. These are descriptions, not actions.
- **Organised**: small building blocks such as `dish` and `money`, then one description per result.
- **What it does**: tells an app, for example, that an empty allergen list means "none listed", not "allergen-free".

### `apps/api/src/format-result.ts`

- **Role**: gives every answer the same style.
- **Main functions**: `toOutput(value)`.
- **Organised**: one small function that walks through a value.
- **What it does**: turns `totalPaise: 15100` into `total_paise: 15100` and also adds `total: 151` in rupees.

### `apps/api/src/errors.ts`

- **Role**: decides what people may read when something goes wrong.
- **Main functions**: `ApiError`, `toApiError(error)`, `errorBody(error)`, `notSaved(allergens)`.
- **Organised**: a table with a sentence for every refusal, then the function that turns any error into a safe one.
- **What it does**: *"The restaurant is closed and cannot take orders"* instead of a technical message. Unknown errors show no details; those stay in the log.

### `apps/api/src/groups.ts`

- **Role**: the web addresses for group orders.
- **Main functions**: `registerGroups()`.
- **Organised**: the shape of the inputs, then one route each for the invitation, starting, viewing, the menu, joining, choosing and taking over.
- **What it does**: only checks input and login. The real work is in `packages/db/src/groups.ts`.

### `apps/api/src/live-order.ts`

- **Role**: pushes news about an order to the page.
- **Main functions**: `registerLiveOrder()`.
- **Organised**: the timing at the top, then one route.
- **What it does**: keeps a connection open for up to 100 seconds, reads the order every 5 seconds, and sends it when its status changes. Then the page connects again.

### `apps/api/src/moment.ts`

- **Role**: finds out what fits right now.
- **Main functions**: `openMeteo()` reads the weather, `ideasFor()` picks cuisines, `momentFor()` puts it all together.
- **Organised**: city positions, weather, the parts of the day, ideas, and the final function.
- **What it does**: *Dinner time and raining in Mumbai → two cuisines that this person can order.* It keeps the weather for 20 minutes and works without it. The weather service gets only the position of the city.

## 1.3 Other AI apps (MCP)

### `apps/api/src/mcp.ts`

- **Role**: lets assistants such as Claude Code order here.
- **Main functions**: `registerMcp()` opens `/mcp`, `serverFor()` offers the eight tools, `logFailure()` logs errors without private data.
- **Organised**: instructions for the assistant, the tools, then the route.
- **What it does**: makes a fresh small server for each request, with the caller's own account. It keeps no session, so any copy of the API can answer.

### `apps/api/src/mcp-approval.ts`

- **Role**: gets the person's yes when another AI app orders.
- **Main functions**: `approvalQuestion()`, and `canAsk()`, which finds out if the app can show a question.
- **Organised**: the check for the app's abilities, then one function with both cases.
- **What it does**: if the app can show questions, it shows the saved bill and asks. If not, we trust the app to have asked, as the contest expects. Above ₹2,000 such an app needs a second preview.

## 1.4 Genie, the assistant

### `apps/api/src/agent/route.ts`

- **Role**: the door to the chat.
- **Main functions**: `registerChat()`, which opens `POST /api/chat`.
- **Organised**: the shape of a message, the limits, then the route.
- **What it does**: checks the login, allows 20 messages a minute for each person, starts the conversation, and streams each event to the page as it happens. The log gets times and costs, never the words.

### `apps/api/src/agent/turn.ts`

- **Role**: the heart of Genie. It handles one message from start to end.
- **Main functions**: `instructionsFor()` writes the AI's instructions, `runTurn()` runs the conversation, `runTool()` runs one tool safely.
- **Organised**: the limits and events, the instructions, then `runTurn` with small helpers inside: `say` (answer), `act` (a step the server takes itself), `askFor` (show a bill), `nextOrder` (the second restaurant) and `answerWith` (check the AI's words).
- **What it does**, in this order:
  1. Load the chat and save the new message.
  2. An allergy was mentioned that is not saved? Stop and ask the person to save it.
  3. Was it a yes to a bill? Then the server places the order itself, without the AI.
  4. "Cancel the order" before a yes? Drop the bill and keep the cart.
  5. Otherwise ask the AI, run the tool it suggests, and repeat, for at most 8 steps and 90 seconds.
  6. Check the answer and show it.

### `apps/api/src/agent/model-step.ts`

- **Role**: asks an AI model once.
- **Main functions**: `modelStep()`; `classify()` names what went wrong; `DEFAULT_CAPS` holds the spending limits.
- **Organised**: limits, kinds of errors, the list of tools without any action behind them, then the call.
- **What it does**: checks the money already spent, sends the cleaned message, and records the cost. If a model fails, it tries again briefly or moves on to the next one. Nothing has been ordered at this point, so trying again is safe.

### `apps/api/src/agent/models.ts`

- **Role**: the list of AI models. The only file that knows how to reach Amazon and Groq.
- **Main functions**: `candidatesFromEnv(env)`.
- **Organised**: one block for each provider.
- **What it does**: returns Amazon Nova 2 Lite first and Groq as a spare, but only those with a key in the settings. Each comes with its price.

### `apps/api/src/agent/privacy.ts`

- **Role**: decides what an AI company may see.
- **Main functions**: `outbound()` prepares a whole request, `maskFor()` removes contact details from text, `forPerson()` puts the address back for the person's own screen.
- **Organised**: a list of the allowed fields for each tool, patterns for emails, phones and addresses, then the functions.
- **What it does**: the address becomes `[saved address]`. A new field stays inside until somebody adds it to the list on purpose.

### `apps/api/src/agent/answer-check.ts`

- **Role**: catches the AI's mistakes before anyone reads them.
- **Main functions**: `factsFrom()` collects what the tools really returned, `findProblems()` compares, `checkAnswer()` decides what the person sees, `menuText()` and `resultText()` write the correct version.
- **Organised**: facts, finding dish names in text, comparing, texts written by the server, and the final decision.
- **What it does**: *The AI writes "Paneer Tikka (Large), ₹199", but no such size exists → the person sees the real dishes instead.* It also checks totals, offers, allergens and the order status.

### `apps/api/src/agent/wording.ts`

- **Role**: corrects claims about allergens.
- **Main functions**: `sayListed(text)` rewrites, `saidUnlisted(text)` reads which allergens a text calls "not listed".
- **Organised**: the building blocks of the patterns, one pattern per way of saying it, then the two functions.
- **What it does**: "gluten-free pasta" becomes "pasta with no listed gluten", because a menu cannot prove more than that.

### `apps/api/src/agent/service-facts.ts`

- **Role**: stops promises about things we do not have.
- **Main functions**: `correctService(text)`.
- **Organised**: a table of wrong claims, each with the truth, then the function.
- **What it does**: replaces "You will get a confirmation email" with what really happens.

### `apps/api/src/agent/typed-approval.ts`

- **Role**: reads a typed or spoken yes. Code does this, never the AI.
- **Main functions**: `saysYes()`, `saysYesAloud()` for the microphone, `readApproval()`, which saves the approval.
- **Organised**: the words that mean yes in each language, the questions Genie asks, then the decision.
- **What it does**: "Yes, place the order" counts. "Yes, but add a dosa" does not. A bare spoken "yes" is asked once more, because the television may have said it. It only counts right after a real bill.

### `apps/api/src/agent/server-words.ts`

- **Role**: sentences that the server says by itself.
- **Main functions**: `placedText()`, `billText()`, `waitingDishes()` (dishes kept for a second order), `callsOff()` ("cancel the order"), `balks()` (the AI refuses a normal sentence).
- **Organised**: first the sentences in English, Hindi, Telugu and Hinglish, then the small readers.
- **What it does**: *Fish fry from one restaurant and prawn curry from another → this file words the first bill and remembers the curry for the next order.*

### `apps/api/src/agent/repeated-preview.ts`

- **Role**: notices an old bill that the AI repeats from memory.
- **Main functions**: `previewToRepeat()`.
- **Organised**: a few patterns and one function.
- **What it does**: returns what is needed for a real, new bill. Otherwise the person's yes would be refused.

### `apps/api/src/agent/only-looking.ts`

- **Role**: tells "show me" from "order me".
- **Main functions**: `onlyLooking(text)`.
- **Organised**: words that mean looking, words that mean doing, one function.
- **What it does**: for "find paneer dishes" the AI gets no tool that changes the cart. When unsure it says no, and the AI decides as usual.

### `apps/api/src/agent/search-without-ai.ts`

- **Role**: a small helper for when no AI can answer.
- **Main functions**: `readPlainWish()` and `describeWish()`.
- **Organised**: a list of words that need real understanding, then the two functions.
- **What it does**: "biryani under 300" still finds food. Anything about allergies, diets or orders is left alone, because missing "no peanuts" would be worse than no answer.

### `apps/api/src/agent/time.ts`

- **Role**: writes a time for people in India.
- **Main functions**: `inIndia(time)`.
- **Organised**: one format and one function.
- **What it does**: "26 Dec 2026, 12:27 am IST". Everything stored stays in world time (UTC).

## 1.5 Voice

### `apps/api/src/voice/route.ts`

- **Role**: turns speech into text, and answers into sound.
- **Main functions**: `registerVoice()`, and `forSpeaker()`, which shortens an answer for the ear.
- **Organised**: limits and error messages, the shortening, then two routes: `/api/voice/hear` and `/api/voice/speak`.
- **What it does**: checks the login, the size, 30 uses a minute and the spending limit before paying for a call. It reads the start, any total and the final question, and never the address. It cannot order anything: the words go to the normal chat.

### `apps/api/src/voice/sarvam.ts`

- **Role**: talks to Sarvam, the speech company.
- **Main functions**: `sarvam()` with `hear` and `speak`, `speakingCost()`, `speechFromEnv()`.
- **Organised**: languages, voices and prices, kinds of problems, then the two calls.
- **What it does**: calls the service once and never repeats, because a second try costs again. Without a key it returns nothing, and the website hides the microphone.

## 1.6 The rules (`packages/core`)

These files only calculate. They touch no database and no internet, so they are easy to test.

### `packages/core/src/policy/index.ts`

- **Role**: decides whether a person may have a dish.
- **Main functions**: `safetyProblem(profile, dish)` and `parseAllergen(word)`.
- **Organised**: the lists of diets and allergens, one rule per diet, then everyday words such as "milk" for dairy.
- **What it does**: returns nothing if the dish fits, or the reason if it does not. Search, cart and order all use this one function.

### `packages/core/src/policy/exclusions.ts`

- **Role**: finds allergies in a sentence.
- **Main functions**: `readExclusions()`, `readAllowance()`, `unsavedExclusions()`.
- **Organised**: word lists in English and Hindi, patterns, then the functions.
- **What it does**: understands "no peanuts", "I'm allergic to soy" and "doodh nahi". When in doubt it finds too many: asking once more is better than missing an allergy.

### `packages/core/src/pricing/index.ts`

- **Role**: calculates what someone pays.
- **Main functions**: `bestQuote()` finds the lowest correct total, `allocatePayment()` splits it across gift cards and wallets. The second is not used by the website yet.
- **Organised**: the types and limits, applying offers in a fixed order, comparing, then the public functions.
- **What it does**: works only in whole paise, so no money is lost by rounding. Test accounts always pay plain prices, without fees or offers.

### `packages/core/src/orders/index.ts`

- **Role**: calculates the status of an order and the delivery time.
- **Main functions**: `statusAfter(minutes)`, `canCancel(status)`, `travelMinutes(from, to)`, `centreOf(places)`.
- **Organised**: the statuses, the clock, then distances.
- **What it does**: the status comes only from the time since the order, so a restart loses nothing. Travel is the straight line at 20 km/h.

---

# Part 2: Frontend

The website is made with Next.js. A file named `page.tsx` is one page, and its folder is its address.

## 2.1 Shared by all pages

### `apps/web/app/layout.tsx`

- **Role**: the frame around every page.
- **Main functions**: `RootLayout`.
- **Organised**: the two typefaces, the title and description, then the frame.
- **What it does**: also holds the floating Genie, so that a talk goes on while the page changes.

### `apps/web/app/api.ts`

- **Role**: the only file through which the website talks to the backend.
- **Main functions**: `call()`, `chat()`, `placeOrder()`, `followOrder()`, `logIn()`, `signUp()`, `saveProfile()`, `hear()`, `speak()`.
- **Organised**: the shape of the data, sending a request, accounts, then events that arrive bit by bit.
- **What it does**: adds the login to each request and turns errors into readable ones. If the answer to an order gets lost, `placeOrder` asks again with the same confirmation, which can never create a second order.

### `apps/web/app/rules.ts`

- **Role**: what the browser knows about diets, cities and the login.
- **Main functions**: `session.get` and `session.set`; `conflict()` for the pictures at sign-up.
- **Organised**: types, lists, the demo accounts, then the storage.
- **What it does**: keeps the login only in this browser tab. Closing the tab ends it.

### `apps/web/app/dishes.ts`

- **Role**: finds the right photo for a dish.
- **Main functions**: `picture(name)` and `slug(name)`.
- **Organised**: a list of dish kinds, the search for a photo, and one dish for each cuisine.
- **What it does**: "Masala Dosa (Large)" gets the photo of a masala dosa. What can be ordered always comes from the backend, not from this list.

### `apps/web/app/ui.tsx`

- **Role**: small building blocks for all pages.
- **Main functions**: `Logo`, `Food` (a photo), `VegMark`, `Spice`, `Bold`, `rupees()`.
- **Organised**: one small piece after the other.
- **What it does**: draws, for example, the green or red square known from food packets in India.

### `apps/web/app/time.ts`

- **Role**: shows times in India time.
- **Main functions**: `indiaClock()` and `indiaDayAndClock()`.
- **Organised**: two formats and two functions.
- **What it does**: shows India time even if the phone is set to another country.

### `apps/web/app/globals.css`

- **Role**: colours, typefaces and basic shapes for the whole site.
- **Organised**: the colours first, then text, buttons and forms.
- **What it does**: pink always means "go on". The page is black, so that only the food has colour.

## 2.2 The first page

### `apps/web/app/page.tsx`

- **Role**: the home page.
- **Main functions**: `Landing`.
- **Organised**: the story, then the footer.
- **What it does**: puts the scroll story on the page and says that this is a demonstration.

### `apps/web/app/Story.tsx`

- **Role**: the words of the scroll story, and the "Wanna order something?" form.
- **Main functions**: `Story`, with `go()` and `submit()` inside.
- **Organised**: the texts, starting the drawing, then the five scenes.
- **What it does**: keeps your wish for this tab and opens the order page. The wish is never put in the web address, so a link from elsewhere cannot send Genie a message.

### `apps/web/app/scene.ts`

- **Role**: draws the moving 3D food.
- **Main functions**: `play()` starts everything; inside it, `paint()` draws one picture and `tick()` runs for every frame.
- **Organised**: the scenes and colours, loading the pictures, moving, painting, then starting and stopping.
- **What it does**: the food was rendered once in Blender from many angles. Scrolling chooses the angle, so even a small phone keeps up. It rests when the page is hidden.

### `apps/web/app/landing.css`

- **Role**: the look of the first page.
- **Organised**: the still version first, then the moving one.
- **What it does**: people who switched off motion on their device see five still pages instead.

## 2.3 The order page (`apps/web/app/order`)

### `page.tsx`

- **Role**: runs the whole shop: search, menu, cart, chat and order.
- **Main functions**: `OrderPage` shows the login or the shop. `Shop` holds everything else, with `say()` (talk to Genie), `onEvent()` (show what Genie does), `search()`, `setQuantity()`, `review()`, `approve()` and `cancel()`.
- **Organised**: the login, the texts for news, the state of the shop, loading, talking, reacting to events, the actions of the buttons, then the page itself.
- **What it does**: does one change at a time, so two quick clicks cannot fight. When the login ends, it asks for a new one and then carries on with your last wish.

### `Setup.tsx`

- **Role**: sign-up, login, trying without an account, and changing your rules.
- **Main functions**: `Setup`, with `submit()`, `newKey()` and `leave()` inside.
- **Organised**: the fields, the actions, then one form that changes with the chosen way.
- **What it does**: also creates a key for another AI app. The demo buttons are here.

### `Table.tsx` (in `apps/web/app`)

- **Role**: the food beside the sign-up form.
- **Main functions**: `Table`.
- **Organised**: one short component.
- **What it does**: choose "vegetarian", and the chicken biryani loses its colour and says why.

### `Food.tsx`

- **Role**: everything that shows food.
- **Main functions**: `FoodPanel`, `DishCard`, `Quantity`, `Search`, and `covers()`, which picks a photo for each restaurant.
- **Organised**: filters, the panel with its three views (results, menu, refused), then the small parts.
- **What it does**: shows photo, veg mark, rating, spice, listed allergens, price and the plus and minus buttons.

### `Moment.tsx`

- **Role**: the strip with ideas at the top.
- **Main functions**: `Moment`.
- **Organised**: one short component.
- **What it does**: "Your usual", "It’s raining in Mumbai", "Dinner time". Each idea opens food that fits.

### `Chat.tsx`

- **Role**: the conversation with Genie.
- **Main functions**: `Chat` (the whole talk), `Composer` (the typing box), `Reply` (the latest answer), `doingNow()`.
- **Organised**: friendly words for every tool, the talk, the box, the answer, then one step.
- **What it does**: turns `search_restaurants` into "Looking for dishes…". The full talk stays closed until you open it.

### `OrderPanel.tsx`

- **Role**: the cart, the bill and the tracking.
- **Main functions**: `CartCard`, `Receipt`, `Track`.
- **Organised**: one component for each stage of an order.
- **What it does**: `Receipt` counts down the 10 minutes and shows the button "Yes, order for ₹319". Above ₹2,000 the button is pressed twice.

### `ConfirmDialog.tsx`

- **Role**: one question on top of the page.
- **Main functions**: `ConfirmDialog`.
- **Organised**: one short component.
- **What it does**: asks, for example, before a cart is replaced. The Escape key means no.

### `order.css`

- **Role**: the look of the order page.
- **Organised**: sign-up, the shop, the bar at the foot, Genie, food, then the order.
- **What it does**: gives the food the whole page. The order slides in from the right.

## 2.4 Group orders and credits

### `apps/web/app/group/[code]/page.tsx`

- **Role**: the page behind a group link.
- **Main functions**: `GroupPage` and `Join`, with `choose()`, `checkout()` and `share()` inside.
- **Organised**: loading, joining, choosing, then the page.
- **What it does**: a friend says what they eat and picks dishes. It refreshes every 4 seconds. Only the person who started it can put everything into the cart. Its look is in `group.css`.

### `apps/web/app/credits/page.tsx` and `photos.ts`

- **Role**: thank the photographers.
- **Main functions**: `Credits`. The list `PHOTOS` is in `photos.ts`.
- **Organised**: one page and one list: file, title, photographer, licence, links.
- **What it does**: every photo on the site must be in this list. The look is in `credits.css`.

## 2.5 The voice (`apps/web/app/voice`)

### `VoiceAgent.tsx`

- **Role**: the microphone on every page.
- **Main functions**: `VoiceAgent`, with `begin()`, `listen()`, `converse()`, `aloud()` and `sleep()` inside.
- **Organised**: the settings kept on the device, sounds, speaking, listening, the conversation, then what you see.
- **What it does**: it is always in one state: off, asleep, listening, thinking or speaking. It never makes a sound before someone calls or taps it. Stop silences it at once.

### `ears.ts`

- **Role**: everything that hears, and the browser's own voice.
- **Main functions**: `record()`, `waitForName()`, `dictate()`, `browserVoice()`.
- **Organised**: recording first, then the name, then the helpers for people who are not logged in.
- **What it does**: `record()` learns how loud the room is, stops 1.1 seconds after you do, and gives up after 7 seconds of silence. Then nothing is sent.

### `words.ts`

- **Role**: understands the few words that Genie must know without the AI.
- **Main functions**: `calledWith()`, `calledIn()`, `isGoodbye()`, `wantsLanguage()`, `languageOf()`.
- **Organised**: ways of hearing "Genie", goodbyes, languages.
- **What it does**: Chrome often writes "Hey Genie" as "hygiene", and this file still wakes up.

### `phrases.ts`

- **Role**: what Genie says by itself.
- **Main functions**: the list `PHRASES`, in English, Hindi and Telugu.
- **Organised**: one block for each language.
- **What it does**: "Hi Asha! What would you like to eat?"

### `bridge.ts`

- **Role**: joins the microphone to the order page.
- **Main functions**: `bridge` with `serve()` and `onLateReply()`.
- **Organised**: one small object.
- **What it does**: the microphone lives on every page, but the chat and the cart live on one. The bridge carries the words over and the answer back. The look of the microphone is in `voice.css`.

## 2.6 Making the 3D pictures

### `apps/web/scripts/biryani.py`

- **Role**: builds the biryani in Blender.
- **Main functions**: one for each ingredient, such as `chilli()` and `mint()`; `heap()` piles up the rice, `shoot()` takes a picture.
- **Organised**: materials, ingredients, light and camera, then what to render.
- **What it does**: models every grain and renders it from many angles. It is only needed to change the pictures.

### `apps/web/scripts/pack_story.py`

- **Role**: makes those pictures small enough for the web.
- **Main functions**: `warm()` adjusts the colours.
- **Organised**: one step after the other.
- **What it does**: puts all angles of one ingredient on one sheet, so that it is one download.

---

# Part 3: Database

The database is PostgreSQL on Neon. [Architecture](../ARCHITECTURE.md#what-is-stored) lists the tables.

## 3.1 The foundation (`packages/db/src`)

### `schema.ts`

- **Role**: describes every table in one place.
- **Main functions**: none. It defines tables such as `profile`, `dish`, `cart`, `confirmation` and `order`.
- **Organised**: fixed lists first, then login, accounts, food, fees and offers, carts and orders, group orders, and Genie's records.
- **What it does**: also holds rules that the database itself enforces. *Example: one person can have only one active cart.* The ₹2,000 border is here too.

### `client.ts`

- **Role**: opens the connection.
- **Main functions**: `createDb()`, `checkDatabase()`, `requireDatabaseUrl()`.
- **Organised**: the address, the connection, the health check.
- **What it does**: survives a dropped connection, and gives up on a database that says nothing for 12 seconds. It never shows the password in an error.

### `index.ts`

- **Role**: the front door of this package.
- **Main functions**: none. It passes on what the other files offer.
- **Organised**: one line for each file.
- **What it does**: the API imports everything from here.

## 3.2 People

### `accounts.ts`

- **Role**: accounts, logins and tokens.
- **Main functions**: `signUp()`, `logIn()`, `authenticate()`, `createEvaluator()` (test accounts), `updateProfile()`, `deactivateAccount()`, `hardBudget()`.
- **Organised**: cities, tokens, creating accounts, the profile, then recognising and closing an account.
- **What it does**: a token works for 30 days, and only its fingerprint is stored. Closing an account removes the name, email and address, but keeps the orders.

### `passwords.ts`

- **Role**: protects passwords.
- **Main functions**: `hashPassword()` and `verifyPassword()`.
- **Organised**: the strength at the top, then the two functions.
- **What it does**: scrambles passwords with scrypt. It works equally long for unknown emails, so nobody can find out who has an account.

## 3.3 Food

### `catalogue.ts`

- **Role**: finds restaurants, dishes and menus.
- **Main functions**: `searchRestaurants()`, `getMenu()`, `openCuisines()`, `deliveryPlace()`, `searchWords()`.
- **Organised**: the delivery address, search words, the search, then menus.
- **What it does**: loads the dishes of one city, removes those that break the person's rules, and sorts the rest. If nothing fits exactly, it returns the closest dishes and says so. Restaurant descriptions are never returned, because eight of them hide tricks for AIs.

### `suggestions.ts`

- **Role**: finds someone's usual dish.
- **Main functions**: `usualDish()`.
- **Organised**: one function.
- **What it does**: counts past orders. The dish must have been ordered twice, and must still fit the person's rules.

## 3.4 From cart to order

### `carts.ts`

- **Role**: shows and fills the cart.
- **Main functions**: `viewCart()`, `addToCart()`, `describeCart()`, `voidPreviews()`.
- **Organised**: finding the cart, pricing it, showing it, changing it.
- **What it does**: checks a dish against the person's rules before it goes in. Removing a dish always works. `voidPreviews()` makes every earlier bill useless.

### `checkout.ts`

- **Role**: everything between the cart and the delivered order.
- **Main functions**: `previewOrder()`, `reviewConfirmation()`, `approveConfirmation()`, `submitOrder()`, `trackOrder()`, `cancelOrder()`.
- **Organised**: in the order in which it happens.
- **What it does**: `previewOrder()` freezes dishes, prices, address and budget for 10 minutes and returns a confirmation ID. The address comes only from the saved profile, so no message can send the food elsewhere.

### `orders.ts`

- **Role**: the two most important changes: the cart and the order.
- **Main functions**: `changeCart()` and `placeOrder()`. `OrderingError` is a refusal with a reason.
- **Organised**: the reasons for refusing, changing a cart, then placing an order.
- **What it does**: `placeOrder()` locks everything it needs and checks: is the ID real, still valid and approved? Did the cart, a price, the profile or the restaurant change? Does every dish still fit? Only then does it save the order, all at once or not at all. Calling it twice returns the same order.

### `groups.ts`

- **Role**: group orders.
- **Main functions**: `startGroup()`, `readInvite()`, `joinGroup()`, `groupMenu()`, `pickDish()`, `takeOverGroup()`.
- **Organised**: in the order in which a group order happens.
- **What it does**: each dish must fit the friend and the host. Friends are never told whose rule hides a dish. At the end everything goes into the host's cart, through the same `addToCart()`.

### `offers.ts`

- **Role**: checks an offer before it is stored.
- **Main functions**: `parseOffer()`.
- **Organised**: one description for each kind of offer.
- **What it does**: refuses, for example, an offer that ends before it starts.

## 3.5 Genie's records

### `conversations.ts`

- **Role**: remembers chats, actions and costs.
- **Main functions**: `openConversation()`, `loadMessages()`, `saveMessages()`, `startExecution()`, `finishExecution()`, `recordUsage()`, `spending()`.
- **Organised**: messages, actions, then money.
- **What it does**: writes down an action before it runs, so that it never runs twice. `spending()` adds up the costs that the daily limits look at.

## 3.6 Loading the food data

### `dataset.ts`

- **Role**: reads the contest's food data and stores it.
- **Main functions**: `parseDataset()` and `importDataset()`.
- **Organised**: the exact shape of a restaurant and a dish, then reading, then storing.
- **What it does**: refuses the whole data if one row is wrong, instead of quietly skipping it. It never deletes.

### `validate-dataset.ts`

- **Role**: proves that the stored food is right.
- **Main functions**: `validateDataset()`.
- **Organised**: the expected numbers, then the comparison.
- **What it does**: compares the database with the original files. It only reads.

### `migrations.ts`

- **Role**: finds out which database changes are still missing.
- **Main functions**: `pendingMigrations()`.
- **Organised**: one function.
- **What it does**: stops if the database belongs to another project, or if an applied file was edited.

## 3.7 SQL files (`packages/db`)

A migration is a file that changes the database once. **Applied files must never be edited.**

| File | Role | What it does |
|---|---|---|
| `drizzle/0000_foundation.sql` | The first tables | Accounts, food, carts, confirmations and orders |
| `drizzle/0001_order_integrity.sql` | A guard inside the database, written by hand | Compares each order with what was approved, and refuses to rewrite it |
| `drizzle/0002_snapshot_totals.sql` | A calculator, written by hand | Price times quantity must equal the subtotal of a frozen bill |
| `drizzle/0003_agent_records.sql` | Genie's tables | Conversations, messages, actions and costs |
| `drizzle/0004_keep_order_history.sql` | Keeps orders, partly written by hand | A person with orders can be closed, not deleted. Locks dishes while an order is placed |
| `drizzle/0005_group_orders.sql` | Tables for group orders | The group, its members and their choices |
| `drizzle/meta/` | Notes of the tool Drizzle | Made automatically, never edited by hand |
| `sql/app-role.sql` | The restricted login of the running API | It can add orders but not change prices, and it cannot delete people |
| `sql/rollback.sql` | The way back | Removes exactly what the files above created |

## 3.8 Commands (`packages/db/scripts`)

The commands that change a database do so only when you type the name of that database. This prevents accidents.

| File | Role | What it does |
|---|---|---|
| `target.ts` | The safety check | `confirmTarget()` stops unless the typed name matches |
| `inspect-target.ts` | Look first | Lists what is in a database. Only reads |
| `migrate.ts` | Apply changes | Runs the missing migrations |
| `load-dataset.ts` | Open the food data | Reads the files from the private folder |
| `import-dataset.ts` | Load the food | Uses `importDataset()` |
| `validate.ts` | Check the food | Prints PASS or FAIL for each fact |
| `create-app-role.ts` | Make the restricted login | Creates the password and saves it without showing it |
| `grant-app-role.ts` | Update its rights | Needed after a new table |
| `rollback.ts` | Undo everything | Refuses if there are accounts or orders |
| `empty-database.ts` | Help the tests | Saves an empty database, so tests start faster |

---

# Part 4: Tests, tools and settings

## Tests

A test stands next to the file it checks: `orders.test.ts` checks `orders.ts`. `pnpm test` runs all of them with a database in memory, without internet and without cost.

| File | What it proves |
|---|---|
| `apps/api/src/agent/agent.test.ts` | Whole conversations with a scripted AI, also the talk with two restaurants |
| `apps/api/src/agent/answer-check.test.ts` | Invented dishes, prices and offers are caught |
| `apps/api/src/agent/exclusions.test.ts` | Allergies hold in the search, the chat and the order |
| `apps/api/src/agent/privacy.test.ts` | No contact details reach the AI |
| `apps/api/src/agent/typed-approval.test.ts` | Which words count as a yes |
| `apps/api/src/agent/wording.test.ts`, `service-facts.test.ts`, `only-looking.test.ts`, `time.test.ts` | The small helpers of Genie |
| `apps/api/src/evaluations.test.ts` | The contest's sample requests on the real food data |
| `apps/api/src/ordering.test.ts` | Tokens, the eight tools, approval and cancelling, over both the web and MCP |
| `apps/api/src/auth.test.ts`, `app.test.ts`, `config.test.ts` | Logins, health, lost connections and settings |
| `apps/api/src/groups.test.ts`, `moment.test.ts` | Group orders, live updates, weather and the usual dish |
| `apps/api/src/slow-chat.test.ts` | A slow answer still arrives |
| `apps/api/src/voice/voice.test.ts` | Speech, its limits and its errors |
| `apps/web/app/voice/words.test.ts` | "Hey Genie", goodbyes and languages |
| `packages/core/src/**/*.test.ts` | Diets, allergy words, prices and the order status |
| `packages/db/src/orders.test.ts` | Carts and orders, also three clicks at the same moment |
| `packages/db/src/db.test.ts`, `migrations.test.ts`, `app-role.test.ts`, `full-dataset.test.ts` | Import, migrations, the restricted login and the complete data |
| `packages/db/scripts/target.test.ts` | The safety check for commands |

`packages/db/src/testing.ts` gives the tests their databases: a small invented menu, or the real data.

## Checks with a real AI or a running server (`apps/api/evals`)

| File | Role | What it does |
|---|---|---|
| `live.ts` | Tests the real AI. **Costs money** | Plays a customer until the order, and stops at a spending limit |
| `journeys.ts` | Longer talks for `live.ts` | Contact details, "make it two", cancelling |
| `grade.ts` | The judge | Compares answers with the food data. `grade.test.ts` tests the judge |
| `smoke.ts` | Checks a server after going online | Orders and cancels, without an AI |
| `speed.ts` | Measures speed | Shows the usual and the slow cases |

## Settings

| File | Role |
|---|---|
| `package.json` (four folders and the main one) | The commands and the libraries of each part |
| `pnpm-workspace.yaml`, `pnpm-lock.yaml` | Join the parts, and fix the exact library versions |
| `tsconfig*.json` | The strictness of TypeScript |
| `vitest.config.ts`, `vitest.setup.ts` | How the tests run, and the empty database they start from |
| `.env.example` | Which secret settings are needed. The real ones are never in Git |
| `.github/workflows/ci.yml` | Runs type checks, tests and a build for every change on GitHub |
| `apps/web/next.config.ts` | Passes `/api` from the website to the backend, and waits long enough for Genie |
| `apps/api/scripts/build-vercel.ts`, `apps/api/vercel.json` | Pack the API into one file for Vercel, in Singapore |
| `packages/db/drizzle.config.ts` | Where Drizzle finds the tables and writes the SQL |
| `data/evaluation/prompt-injections.json` | The eight restaurants whose texts try to trick an AI |
| `CLAUDE.md`, `apps/web/AGENTS.md` | Rules for AI tools that work on this code |

---

# Part 5: What broke, and where AI helped

## What broke, and how we fixed it

| What broke | Why | How we fixed it | Where |
|---|---|---|---|
| Two dishes from two restaurants could not be ordered (26 December, on the live site) | A cart holds one restaurant, and the second bill silently ended the first | Two orders, one after the other. Each has its own bill and its own yes | `turn.ts`, `server-words.ts` |
| A spoken "yes" was refused twice | Only "yes, place the order" counted, because a television may say yes | Genie names the dish and the price, and a second yes orders | `typed-approval.ts` |
| The AI approved its own order in an early test | It could fill in the approval by itself | The AI has no tool for it. Only the button or the person's own words count, and code reads them | `routes.ts`, `typed-approval.ts` |
| The AI invented dish sizes and called part of a menu "the full menu" | Models rewrite what they read | Every answer is compared with the real data, and the server writes menus itself | `answer-check.ts` |
| A yes to an old bill was refused | The AI repeated the bill from memory | Code notices it and makes a new, real bill | `repeated-preview.ts` |
| "Gluten-free" claims | A menu lists allergens, but cannot prove that one is absent | Rewritten to "no listed gluten" | `wording.ts` |
| "Hey Genie" did not wake it | Chrome writes "hygiene" or "chini" | A list of what Chrome really hears | `words.ts` |
| Normal questions were called "malicious" | The AI was too careful | Code asks once more, and never shows such a reply | `turn.ts`, `server-words.ts` |

**The lesson:** an AI can ignore an instruction. It cannot get around a check in code.

## Where AI helped

| Where | What AI did | What stayed with people or code |
|---|---|---|
| Planning | ChatGPT helped to order the ideas | Choosing what to build |
| Building | Claude Code wrote most of the code, tests and documents | Direction, trying the product, and every approval to publish or spend |
| In the product | Amazon Nova 2 Lite understands wishes and writes replies. Sarvam hears and speaks | Prices, allergies, approvals and orders are decided by code |
| Where it did not help | It made the mistakes in the table above | Each one became a check, and most of them a test |
