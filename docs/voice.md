# Voice

**Built.** One English and one Hindi sentence, spoken by a computer voice, came back from the real service with every word right (26 December 2026). Voice is an optional bonus (TD-60).

## How it feels

1. You press the microphone, say "paneer biryani under 300 rupees" and press again. It stops by itself after 25 seconds.
2. Your words appear in the message box. You can correct them, and nothing is sent until you press **Send**.
3. Genie answers as usual, and reads the answer aloud. You can stop that.
4. A recording never approves an order. A spoken "yes" is only text in the box until you send it (TD-64).

## How it works

```text
microphone → our server → Sarvam (speech to text) → message box → Send → the same Genie chat → Sarvam (text to speech) → speaker
```

There is no second ordering system. The same rules, cart and approval apply.

| File | Purpose |
|---|---|
| `apps/api/src/voice/sarvam.ts` | Calls Sarvam. The key stays on the server |
| `apps/api/src/voice/route.ts` | Checks the login, the recording's size, 12 uses a minute and the spending cap |
| `apps/web/app/order/voice.ts` | Records and plays |

## Privacy

- Sarvam receives the recording, and the text to read aloud without the saved address, email or phone numbers.
- We do not store or log a recording or its text. Sent messages are kept, like typed ones.

## Switching it on

Set `SARVAM_API_KEY` on the API and deploy it. Without the key, the website shows no microphone and typing works as before.

## Facts about Sarvam

From its documentation, read on 26 December 2026. Prices are without tax.

- Speech to text: `saaras:v4`, at most 30 seconds per recording, ₹0.49 a minute. It finds the language itself.
- Text to speech: `bulbul:v4-flash`, ₹2.00 per 1,000 characters. We read at most 400.
- It speaks eleven languages, with Indian English, Hindi and Telugu among them.
- Error 402 means that the credit is used up. Genie says so, and typing still works.

Sources: [speech to text](https://docs.sarvam.ai/api-reference-docs/speech-to-text/transcribe), [text to speech](https://docs.sarvam.ai/api-reference-docs/text-to-speech/convert), [prices](https://docs.sarvam.ai/api/getting-started/pricing).

## Still to test

- Real recordings: at least 8 of 10 understood in Hindi and in Telugu, and 7 of 10 with mixed languages.
- Phones, and browsers other than Chrome.
