# Twiggy Genie --- Complete User Walkthrough

## 1. First visit and profile

1.  User opens the Genie web app.
2.  Signs up or logs in.
3.  Sets city/address context, diet, declared allergens and default
    budget.
4.  Can update profile later.
5.  App shows active profile defaults clearly.

Example: Hyderabad; vegetarian; peanut allergy; preferred total budget
₹250. The profile provides defaults, not permission to ignore a clear
current request. Hard safety restrictions remain enforced.

## 2. Ask for food

Example: "I want good paneer biryani under ₹250."

Genie: 1. Parses dish, quality preference and budget. 2. Applies city,
diet and allergen constraints. 3. Searches restaurants. 4. Retrieves
relevant menus. 5. Checks open status and item availability. 6. Compares
suitable choices by evidence, price and ETA. 7. Shows a concise
shortlist.

It must not automatically choose the cheapest restaurant. If user says
"cheapest", price becomes the primary preference. If user says "best,
price no problem", quality evidence becomes more important, but hard
restrictions still apply.

Restaurant ratings are not proof that a specific dish is excellent. The
dataset also has dish ratings, but no review counts. If
dish-level evidence is absent, say so. Do not invent ingredients, review
counts, availability or ETA.

## 3. Clarify only when necessary

Ask one concise question if an essential detail is ambiguous, e.g. "Mild
or medium spicy?" If enough information exists, search instead of
presenting a long questionnaire.

A useful recommendation shows restaurant/dish, price, ETA if supported,
rating if available, reason for recommendation and material uncertainty.

## 4. Add to cart

User: "Add one."

Genie uses the exact restaurant/menu item IDs returned by search.
Backend validates existence, availability, open status, diet, allergens,
quantity and cart ownership. Cart panel updates. Adding an item is not
placing an order.

## 5. Multi-turn cart edits

Examples: - "Make it two." - "Remove the drink." - "Swap paneer for
something less spicy." - "Add one more naan."

Genie uses current cart/menu data rather than guessing IDs. If
replacement is ambiguous, ask one focused question. Every successful
mutation updates cart version and invalidates an old quote/confirmation.
Show the revised cart.

## 6. Show the actual payable total

Display: - Item subtotal. - Taxes. - Delivery fee. - Other charges. -
Applied discount, if confirmed. - Final payable total.

By default, "under ₹250" means total payable. If user explicitly says
food-only budget with delivery extra, use that interpretation and state
it. Never hide fees.

## 7. Smart Savings Intervention (enhanced phase)

Example: preferred item costs ₹100 but user's budget is ₹90.

Genie should investigate supported offers before rejecting the choice.
Validate minimum spend, expiry, eligibility, restaurant/item
applicability, payment method, stackability and caps.

Then ask: "I found an eligible offer that can bring the payable total to
₹90. Would you like me to apply it?"

If user agrees: 1. Apply the approved offer. 2. Verify provider/backend
confirmation. 3. Recalculate cart. 4. Update visible cart. 5. Show
original total, discount and new payable total.

If it fails, say it was not applied and show actual total. Cashback is
shown separately as future value. If no saving is available, offer the
closest suitable alternative. Never increase budget silently. If offers
are simulated, label them as simulated.

## 8. Preview and final confirmation

When ready, Genie calls `preview_order`. Backend revalidates cart, item
availability, restaurant status and current price, then creates an
expiring confirmation ID bound to the user, cart version and quote.

Show restaurant, items, quantities, charges, discounts, final payable
total and important delivery details. Ask clearly: "Your total is
₹238.50. Should I place this order?"

The user must explicitly say yes or use a confirmation control. Approval
to apply a discount is not order approval. For totals above ₹2,000, ask
the additional confirmation required by competition rules.

If quote changes, invalidate the old confirmation, show the new cart and
ask again.

## 9. Place order

After explicit approval, call `place_order` with the valid confirmation
ID.

Backend verifies ownership, expiry, one-time use, cart version, quote
hash, restaurant/item availability and open status. Consume confirmation
and create order atomically. A retry returns the existing order; it does
not create another.

Say "Order placed" only after successful persisted response. If the call
fails or cannot be verified, do not claim success.

## 10. Track order

User: "Where is my order?"

Call `track_order` for the authenticated user's order and display
backend/simulator status. Expected lifecycle: 1. PLACED 2. ACCEPTED 3.
PREPARING 4. OUT_FOR_DELIVERY 5. DELIVERED

Never invent a status.

## 11. Cancel order

User: "Cancel my order."

Check cancellation eligibility, call `cancel_order`, and report the
actual backend response. If cancellation is not allowed, explain why. Do
not claim cancellation until confirmed.

## 12. Error and recovery behavior

  -----------------------------------------------------------------------
  Situation                           Genie response
  ----------------------------------- -----------------------------------
  Restaurant closed                   Explain and offer another open
                                      restaurant

  Item unavailable                    Explain and offer a suitable
                                      substitute

  Ingredient/allergen uncertain       Do not claim safety; ask or exclude

  Cart update failed                  Say it was not updated; preserve
                                      prior state

  Quote changed                       Re-preview and request approval
                                      again

  Confirmation expired                Generate a new preview and ask
                                      again

  MCP/network error                   Say action could not be verified;
                                      do not claim success

  Duplicate placement retry           Return existing order

  Offer not applied                   Show actual total without discount

  No suitable option within budget    Explain and offer closest suitable
                                      alternative
  -----------------------------------------------------------------------

## 13. External AI client walkthrough over MCP

1.  Obtain a bearer token. For evaluator testing, call
    `POST /api/eval/token` with required profile.
2.  Configure remote MCP server URL ending in `/mcp`.
3.  Supply bearer token using the client's supported
    authorization/header mechanism.
4.  Connect and list tools.
5.  Confirm all eight tools appear.
6.  Ask client to search food.
7.  Add an item and view cart.
8.  Call `preview_order`.
9.  Obtain explicit user confirmation.
10. Call `place_order` with returned confirmation ID.
11. Track or cancel.

Web and external MCP must enforce identical auth, diet, allergens,
pricing and confirmation rules.

## 14. Trust promises

-   No invented restaurants, menu items, prices, availability or offers.
-   Declared dietary/allergen restrictions are enforced.
-   Unknown ingredient data is not treated as proof of safety.
-   Actual payable amount is visible.
-   Budget is not silently increased.
-   Offers are not applied without permission.
-   Orders are not placed without final explicit confirmation.
-   Failed tool calls are not described as success.
-   Retries do not create duplicate orders.



## Voice ordering — required web-app experience

The user can choose text or voice from the same Genie screen. Voice is not a separate product mode with separate cart logic.

1. User taps microphone/push-to-talk and grants permission.
2. User says: “Find me good paneer biryani under 250 rupees.”
3. Genie displays the transcript so recognition mistakes can be caught.
4. The same agent interprets the request, applies profile restrictions and calls the same restaurant/menu tools.
5. Genie speaks its response and displays text/tool activity.
6. User can say or tap edits such as “Make it less spicy” or “Add one more naan.”
7. The same cart panel updates; user can correct a misheard item or quantity.
8. Genie reads out key cart details and total while item list and charges remain visible.
9. Genie shows the final preview and asks for explicit confirmation. Silence, an unclear “yeah”, background audio or partial transcript is not approval.
10. After unambiguous approval, the same `place_order` tool and confirmation-ID validation are used.
11. Genie speaks and displays the confirmed order result; tracking uses the same `track_order`.

Read back critical details such as dish, quantity and payable total. If recognition confidence is low, clarify. “No”, “stop” and “cancel” must be handled conservatively. Microphone access is user-initiated; no hidden/background recording.

Minimum Phase 1 voice: push-to-talk, speech-to-text, visible/correctable transcript, spoken response, tool-driven ordering and explicit checkout confirmation. Preferred enhancement is low-latency streaming voice with interruption support if proven feasible.

Fallback: audio capture → server-side transcription → existing text agent/tool loop → text-to-speech.

### Languages and what the user sees (added 22 December 2026)

- The user can speak Indian English, Hindi or Telugu, or mix English with Hindi or Telugu. The transcript appears in an editable box before anything is sent.
- Genie replies on screen in full and speaks a short summary in the same language: dish, quantity and payable total whenever the cart changed or a preview exists. Long lists are shown, not read out.
- Push-to-talk records for at most 25 seconds, with a visible countdown. Pressing the mic again stops Genie speaking.
- States are always visible: Listening, Processing, Speaking, Stopped, Error.

### When a provider has a problem

| Situation | What Genie shows or says |
|---|---|
| Speech recognition unavailable (provider error or credits exhausted) | "Voice input is unavailable right now. Please type your request." The text box stays active; the cart is unchanged. |
| Speech output unavailable | The text reply appears with "Audio unavailable". Genie never claims it spoke. |
| Main AI model slow or unavailable | "Retrying with backup model…" appears briefly; the conversation and cart continue as before. |
| Every AI model unavailable | "I couldn't reach the assistant service. Your cart is unchanged." No order action is taken. |
| Daily usage limit reached | "The assistant has reached today's usage limit. Your cart is saved." |

A switch between AI models never changes the signed-in user, the cart, the confirmation rules or the need for explicit approval.
