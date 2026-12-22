# Twiggy Genie — Voice Provider Comparison

**Decision:** Sarvam AI is the Phase 1 voice provider, **pending the PoC** (`AI_FAILOVER_STRATEGY.md` §9, section B). It sits behind a replaceable `VoiceSTT` / `VoiceTTS` adapter.
**Research date:** 22 December 2026 (official docs only; sources at the end).

## 1. Requirements recap

Indian English, Hindi and Telugu; code-mixed speech; Indian food names, quantities and rupee amounts; push-to-talk first; visible and correctable transcript; spoken replies; server-side keys; same agent and tools as text.

## 2. Comparison

| Criterion | Sarvam AI (STT `saaras:v4`, TTS `bulbul:v4-flash`) | Amazon Nova 2 Sonic | Groq Whisper (`whisper-large-v3`) |
|---|---|---|---|
| Indian English | Yes (`en-IN`) | Yes (`en-IN`) | "Multilingual" — not stated per language |
| Hindi | Yes (`hi-IN`) | Yes (`hi-IN`) | Not stated |
| Telugu | Yes (`te-IN`), STT and TTS | **No** | Not stated |
| Code-mixing | STT `codemix` mode; TTS accepts code-mixed text | Code-switching mentioned | Not stated |
| Speech output | Yes, 11 Indian languages | Yes (speech-to-speech) | No (Groq's TTS models are English/Arabic preview) |
| Integration | REST (multipart) + WebSocket streaming; we call REST directly (the npm `sarvamai` package declares no license) | Bidirectional stream only; no Converse; separate loop | OpenAI-compatible REST; AI SDK `transcribe` support |
| Fits our single agent loop | Yes (STT → text agent → TTS) | No (would be a second orchestration path) | Yes (STT only) |
| Region | Sarvam cloud (India-focused company; region not stated in docs read) | us-east-1, us-west-2, eu-north-1, ap-northeast-1 — not Mumbai | US |
| Pricing (verified) | STT ₹0.49/min (billed per second); TTS ₹2.00 per 1,000 chars (v4-flash), ₹3.00 (v3); excl. GST | Not extracted — Unverified | $0.111/hour (v3), $0.04/hour (v3-turbo) |
| Trial | ₹100 free credits for verified users; docs say credits never expire | AWS credits (eligibility Unverified) | Free plan limits |

**Why Sarvam:** the only option that covers all three target languages for both input and output, and it fits the existing STT → agent → TTS fallback design without a second agent.

## 3. Sarvam facts that shape the design (verified)

- **STT model:** `saaras:v4` (recommended; modes `transcribe` (default), `translate`, `verbatim`, `translit`, `codemix`). `saaras:v3` is legacy; `saaras:v2.5` is deprecated.
- **STT REST:** `POST https://api.sarvam.ai/speech-to-text`, multipart field `file`, header `api-subscription-key`. Accepts WebM, MP4/M4A, WAV, MP3, OGG/Opus and others. **Maximum 30 seconds of audio per request.** Omitting `language_code` (or `unknown`) auto-detects and returns `language_probability`.
- **STT streaming:** `wss://api.sarvam.ai/speech-to-text-realtime/ws` with partial transcripts and voice-activity detection; sample rate 8 or 16 kHz only.
- **TTS REST:** `POST https://api.sarvam.ai/text-to-speech` (JSON; base64 audio), max 2,500 characters; codecs include mp3, wav, opus; streaming via `/text-to-speech/stream` and a WebSocket.
- **TTS voices:** `bulbul:v4-flash` uses persona IDs such as `simran_en_customer`; `bulbul:v3` uses names such as `shubh`, `priya`. Not interchangeable.
- **Rate limits (pay-as-you-go):** 150 requests/min for STT and TTS. Concurrent stream limits are not published.
- **Errors:** 403 invalid key, 402 credits exhausted, 429 rate limit (no rate-limit headers), 503 under load.
- **Browser keys:** the TTS WebSocket can take a key in a browser subprotocol, which exposes it. **We proxy all Sarvam calls through our server.**

## 4. Phase 1 voice pipeline

```text
User presses and holds mic (visible "Listening")
  → browser MediaRecorder (WebM/Opus or MP4), hard cap 25 s with countdown
  → POST /api/voice/stt (our server; auth required)
      → Sarvam saaras:v4 (mode transcribe; codemix if the user chose a mixed language)
  ← transcript + detected language → shown in an editable box ("Processing")
  → user sends (or edits, then sends) → same agent turn as typed text
  → agent reply text + tool activity + cart panel update
  → POST /api/voice/tts with a SHORT spoken summary (≤ 400 chars; numbers and ₹ total read back)
      → Sarvam bulbul:v4-flash in the detected language
  ← audio plays ("Speaking"); a Stop button halts playback immediately
```

- Push-to-talk only. No wake word, no background listening, microphone released after each capture.
- The spoken summary always reads back dish, quantity and payable total when the cart changed or a preview exists.
- Barge-in: pressing the mic stops current playback (client-side; Sarvam TTS has no server-side cancel).
- **Preferred enhancement (only if the PoC proves it):** realtime STT WebSocket with partial transcripts, proxied through our server.

## 5. Optional alternative adapter (not built in Phase 1)

A second `VoiceSTT` adapter on Groq Whisper is possible because the AI SDK supports Groq transcription, but its Hindi/Telugu quality is unverified and it has no matching TTS. Build it only if Sarvam fails the PoC and time permits; test B1–B6 first.

## 6. Open items

- Whether new-account credits require a card (not stated in the docs).
- Actual latency from Indian networks (no figures published).
- Telugu food-name accuracy (PoC B3–B5).
- Whether `bulbul:v4-flash` reads "₹250.50" naturally in all three languages (PoC B7); otherwise pre-format numbers as words.

## 7. Sources (read 22 Dec 2026)

- STT REST: https://docs.sarvam.ai/api-reference-docs/speech-to-text/transcribe
- Saaras models: https://docs.sarvam.ai/api/api-guides-tutorials/models/saaras
- STT overview and limits: https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/overview
- Realtime STT: https://docs.sarvam.ai/api/api-guides-tutorials/speech-to-text/realtime-streaming
- TTS REST: https://docs.sarvam.ai/api-reference-docs/text-to-speech/convert
- Bulbul models: https://docs.sarvam.ai/api/api-guides-tutorials/models/bulbul
- TTS WebSocket: https://docs.sarvam.ai/api/api-guides-tutorials/text-to-speech/streaming-api/web-socket
- Pricing: https://docs.sarvam.ai/api/getting-started/pricing
- Rate limits: https://docs.sarvam.ai/api/getting-started/rate-limits
- SDKs: https://docs.sarvam.ai/api/getting-started/sdks
- Nova 2 Sonic languages: https://docs.aws.amazon.com/nova/latest/nova2-userguide/sonic-language-support.html
- Groq speech-to-text: https://console.groq.com/docs/speech-to-text
