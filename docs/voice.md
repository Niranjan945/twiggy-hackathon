# Voice

A floating Genie is on every page. It is silent until you call it, like Alexa. Voice is an optional bonus (TD-60).

## How it feels

1. Tap the microphone. Genie listens at once. After the first talk it asks whether it may wait for "Hey Genie", so that you can call it without touching anything.
2. It greets you by name: "Hi Asha! What would you like to eat?"
3. Speak. It hears when you stop, does what you asked, shows it on the page, tells you in one or two short sentences, and listens again. You see waves, not the conversation: that is under **Chat**. People who cannot hear Genie can switch its words on in the settings.
4. Say "thank you" or "stop", or say nothing for 7 seconds, and it goes quiet. If it heard nothing at all, it tells you to check the microphone.

| You say | What happens |
|---|---|
| "Something spicy under 200" | The dishes appear, and Genie names one or two |
| "Pick for me" | It adds the best rated dish that fits your rules, and shows the bill |
| "Repeat my last order" | The dishes of your latest order go into the cart, and the bill appears |
| "Fish fry and prawn curry", from two restaurants | Two orders, one after the other. Each has its own bill and its own yes |
| "Yes, place the order" or "Place the order, the prawn curry" | The order is placed |
| "Go back, cancel the order", before a yes | Nothing is ordered, and the cart stays |
| "Speak in Telugu" | It changes the language. English, Hindi and Telugu are also in the settings, next to the microphone |

Not logged in, or the session has ended? Genie says so, opens the login page, and carries on with your request afterwards.

## What keeps an order safe

- A spoken "yes" is not enough, because a microphone also hears the television. The words must name the order: "yes, place the order" (TD-65). After a "yes" alone, Genie names the dish and the price and asks once more (TD-74).
- Above ₹2,000 you must press the button on the screen.
- Everything else is the normal chat: the same rules, cart, budget and single-use confirmation.

## How it works

```text
"Hey Genie" (the browser listens) → recording → our server → Sarvam (speech to text) → the same Genie chat → Sarvam (text to speech) → speaker
```

| File | Purpose |
|---|---|
| `apps/web/app/voice/VoiceAgent.tsx` | The floating Genie and the conversation |
| `apps/web/app/voice/ears.ts` | Waits for the name, and records until you stop talking |
| `apps/web/app/voice/words.ts`, `phrases.ts` | Understands "Genie", goodbyes and language changes; the greetings |
| `apps/web/app/voice/bridge.ts` | Joins Genie to the order page |
| `apps/api/src/voice/` | Calls Sarvam. Checks the login, the size, 30 uses a minute and the spending cap |
| `apps/api/src/agent/typed-approval.ts` | Decides which spoken words approve an order |

## Privacy

- While it waits for its name, the browser listens, and may send the sound to its maker, such as Google. So this is off until you switch it on. It pauses when the page is hidden.
- After that, Sarvam receives the recording, and the text to read aloud without the saved address, email or phone numbers.
- We do not store or log a recording. The words you say to Genie are kept in the chat, like typed ones.

## Limits

- Say "Hey Genie", not only "Genie": Chrome hears that as "chini" (sugar). A sentence that begins with "hygiene" also wakes it.
- "Hey Genie" needs a browser with speech recognition, such as Chrome. Elsewhere, tap the microphone.
- It works only while the website is open.
- Before a login, your sentence is written down by the browser, and Genie answers with the browser's own voice. If it has none for your language, you only see the words.

## Switching it on

Set `SARVAM_API_KEY` on the API and deploy it. Without the key, the website shows no floating Genie, and typing works as before.

## Facts about Sarvam

From its documentation, read on 26 December 2026. Prices are without tax.

- Speech to text: `saaras:v4`, at most 30 seconds per recording, ₹0.49 a minute.
- Text to speech: `bulbul:v4-flash`, ₹2.00 per 1,000 characters. We read at most 400.
- Voices: women's voices, `aparna_en_companion`, `aparna_hi_customer` and `sravani_te_companion`. Without a name, Sarvam uses a man reading an advertisement. A name belongs to one model: change both together (TD-72).
- Error 402 means that the credit is used up. Genie says so, and typing still works.

Sources: [speech to text](https://docs.sarvam.ai/api-reference-docs/speech-to-text/transcribe), [text to speech](https://docs.sarvam.ai/api-reference-docs/text-to-speech/convert), [prices](https://docs.sarvam.ai/api/getting-started/pricing).

## Tested

A whole conversation in Chrome, with a pretend microphone, AI and speech service: login, "pick for me", ordering, "repeat my last order", Hindi, goodbye, and carrying on after an ended session. The real speech service understood one English and one Hindi sentence from a computer voice.

26 failing cases in Chrome, all with stand-ins:

- **Microphone:** refused, missing, silence, steady noise, or a browser without speech recognition.
- **Services:** speech credit used up, no internet, an answer cut off, or voice switched off.
- **Login:** the session ends before or during a talk. Genie asks for a login, then carries on.
- **Control:** other people talking, five quick taps, and stop while it speaks or thinks.

On the server, a spoken yes orders nothing when the bill is older than ten minutes, the cart has changed, nothing was shown, or the words say anything else, such as "yes, but make it two". Heard twice, it orders once.

The real speech recognition of Chrome, with two computer voices instead of a microphone: "Hey Genie" woke the real page every time, with and without a request behind it. "OK Genie" missed once in two.

Still to test: more real people, phones, and browsers other than Chrome.
