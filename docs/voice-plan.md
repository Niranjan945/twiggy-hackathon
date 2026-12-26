# Voice plan

**Not built yet.** Voice is an optional bonus (TD-60). This page is the plan.

## How it should feel

1. You hold the microphone button and say "paneer biryani under 300 rupees".
2. Your words appear as text, and you can correct them.
3. Genie answers as it does today, and also reads a short summary aloud.
4. You still approve the order on the screen. Silence or background speech never counts as a yes.

## How it works

```text
microphone → our server → Sarvam (speech to text) → the same Genie chat → Sarvam (text to speech) → speaker
```

There is no second ordering system. The same rules, cart and approval apply.

## What to build

| File | Purpose |
|---|---|
| `apps/api/src/voice/sarvam.ts` | Calls Sarvam. The key stays on the server |
| `apps/api/src/voice/route.ts` | Checks the login, the size of the recording and the spending cap |
| `apps/web/app/order/Chat.tsx` | The microphone button and the editable text |

## Facts about Sarvam

From its documentation, read on 22 December 2026. We have not tested them.

- Speech to text: `saaras:v4`, at most 30 seconds per recording, ₹0.49 a minute. We stop at 25 seconds.
- Text to speech: `bulbul:v4-flash`, ₹2.00 per 1,000 characters. We read at most 400.
- Indian English, Hindi and Telugu work both ways. Amazon's voice model has no Telugu.
- Our estimate is about ₹4.40 for an order made by voice. New accounts get ₹100 of credit.
- Error 402 means that the credit is used up. Genie must say so and continue with text.

Sources: [speech to text](https://docs.sarvam.ai/api-reference-docs/speech-to-text/transcribe), [text to speech](https://docs.sarvam.ai/api-reference-docs/text-to-speech/convert), [prices](https://docs.sarvam.ai/api/getting-started/pricing).

## Done when

- You can start, stop and correct a recording.
- Search, cart and preview work by voice, and the total is always on the screen.
- No order is placed without a clear approval.
- Denying the microphone, a lost connection and used-up credit each give a clear message, and typing still works.
- At least 8 of 10 test recordings in Hindi and in Telugu are understood, and 7 of 10 with mixed languages.
