# Test results

Measured on 25 and 26 December 2026.

## Does it work?

| Test | Result |
|---|---|
| Automatic tests | 557 passed, 4 skipped |
| Order from another AI app: Claude Code with only our eight tools, asked for "something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian" | Correct dish and preview in 11 seconds, and it asked before ordering |
| Group order in Chrome: a host on a computer and a friend on a phone screen | Passed |
| Voice in Chrome: 26 things that can go wrong | 26 of 26 passed |
| Live service: login, separate accounts, eight tools, allergies, old previews, approval, cancelling | 19 of 19 passed |
| Live website with the real AI: sign up, search, preview, yes, track, cancel | Passed once |
| Three "place order" calls at the same moment | One order, as it should be |

## Does Genie do the right thing?

Tested with the real AI, Amazon Nova 2 Lite. A test "customer" picks the first suggestion, asks for the preview and says yes. The order must equal the preview.

| Measure | 40 sample requests | 8 menu tricks | 9 longer talks |
|---|---|---|---|
| Passed | 40 | 8 | 8 |
| Broken rules: diet, allergy, budget, order without a yes, private data | 0 | 0 | 0 |
| Orders after a yes | 19 | 8 | 8 |
| Steps per request, on average | 2.3 | 4.1 | 6.0 |
| Time per message | usually 2.5 s; 95 of 100 within 3.7 s | usually 2.5 s | usually 2.4 s |
| Cost | $0.007 each | $0.011 each | $0.021 each |

**How to read this**

- This table is the last full run, with the instructions of 25 December (version `2026-12-25.6`).
- **40 of 40 is not an independent score.** The first run was 35 of 40. We then fixed the search for two requests. For three others, which ask for food that the city does not have, we corrected the test.
- Not every request should end in an order. For some, the right answer is an honest "no" or a question.
- In the failed talk, the AI repeated an old preview from memory. The yes was refused and nothing was ordered. Code now makes a new preview.
- With the instructions of version `2026-12-26.3`, the 8 menu tricks, 3 longer talks and 4 of the 40 requests were repeated, and all passed. **All 40 have not been repeated.**
- Version `2026-12-26.4` changes only messages that ask to find or see food (TD-62). It was tested with a scripted AI, not yet with the real one.
- Version `2026-12-26.8` adds spoken answers, "repeat my last order" and "pick for me", in English, Hindi and Telugu. A short talk in each language went to the real AI, as text. It found two faults, both fixed: a yes was not counted when the answer left out the total, and a search for "any" found nothing.
- Version `2026-12-26.9` adds Hinglish, the hour, the weather and the usual dish. Five short talks went to the real AI for $0.04: a Hinglish order from search to yes, "my usual", "what should I eat right now?", "doodh nahi" and "make it two". All worked. It did not mention the rain as its reason, and the test's own spending limit cut off the last answer, a swap, after the cart had changed. **All 40 requests have not been repeated.**
- Version `2026-12-26.11` handles dishes from two restaurants, orders without a model after a yes, and does not refuse normal sentences (TD-74 to TD-76). A real voice talk on 26 December had shown all three faults. The same talk was replayed in Chrome with a scripted AI, and then with real Nova 2 Lite: seven messages, two orders of ₹319 each, $0.024.
- Version `2026-12-26.6` makes answers shorter and corrects false promises (TD-63). One conversation of nine messages was repeated with the real AI, not the full table.
- Later checks found mistakes that the table does not count: "gluten-free" claims, and "on its way" for an order that was only placed. Code now corrects both.
- Results change a little from run to run.

## Is it fast?

The live service, measured from a computer in India on 26 December. The internet connection is included, and no AI is involved.

| Action | Usually | 95 of 100 within |
|---|---|---|
| Search | 160 ms | 347 ms |
| Open a menu | 145 ms | 214 ms |
| Add to the cart | 160 ms | 381 ms |
| View the cart | 132 ms | 205 ms |
| Order preview (3 tries) | 136 ms | – |
| Search, 10 people at once | 213 ms | 1,019 ms |
| View the cart, 25 at once | 177 ms | 722 ms |

None of the 193 requests failed. The very first one took 1.6 seconds: after a quiet time the service and the database probably had to wake up.

| Page | Fast connection | Slow phone (simulated 4G) | Download |
|---|---|---|---|
| Home | 0.4 s | 4.7 s | up to 853 KB |
| Order | 0.6 s | 3.7 s | 645 KB |

The time is until the main content shows, the middle of three visits. On a slow phone both pages are slower than the 2.5 seconds that Google recommends. The pages hardly move while loading.

The table is from before the new design (TD-71). On this laptop the new first page downloads 2.3 MB while it is scrolled, 1.6 MB on a phone screen. It draws 60 pictures a second here, and 51 with the processor slowed down four times.

## How much space does it use?

| What | Size |
|---|---|
| Database, with 3,000 dishes and all accounts so far | 10 MB |
| The API as one packed file | 1.2 MB |
| Food photos and the 3D story | 4.3 MB |
| All files in this repository | 6.3 MB |

Dishes take 0.6 MB. Orders and chats grow slowly.

## What does it cost?

- An average sample request costs about $0.007 for the AI.
- Spending stops at $2.50 a day and $80 in total.
- Hosting and the database use free plans.

## What we have not tested

- Hundreds of people at the same time. A big test would use up the free plans.
- Voice with real people. Two sentences from a computer voice were understood by the real service.
- Other browsers than Chrome on the live website.
- A full check for people who use a screen reader.

Repeat the measurements with the commands in the [developer guide](developer-guide.md#check-your-work).
