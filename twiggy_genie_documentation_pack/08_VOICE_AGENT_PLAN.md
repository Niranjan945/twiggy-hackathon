# Twiggy Genie --- Voice Agent Implementation Plan

## Decision

Voice is a mandatory Phase 1 capability in the Genie web app and a
deliberate differentiator. It is an interaction channel over the same
agent and commerce system---not a separate ordering backend.

## User experience

1.  User deliberately starts microphone input.
2.  Speech is transcribed and shown live.
3.  User can correct the transcript.
4.  Existing Genie agent interprets it and calls the same tools.
5.  Genie responds with both text and audio.
6.  Tool activity and live cart remain visible.
7.  Critical details are read back.
8.  Final order preview is visible and requires explicit approval.
9.  Same confirmation ID and `place_order` service are used.

## Minimum Phase 1 scope

-   Microphone permission and push-to-talk.
-   Speech-to-text and visible transcript.
-   Transcript correction before consequential actions.
-   Spoken response (text-to-speech).
-   Same tool loop for search, menu, cart and checkout.
-   Cart and total visible during voice session.
-   Explicit confirmation; no action on silence or ambiguous speech.
-   Clear listening, processing, speaking, error and stopped states.
-   User can stop/cancel microphone capture.

## Preferred experience

Low-latency streaming/realtime voice with interruption/barge-in, if an
early technical spike proves it reliable in target browsers and
deployable within the sprint.

## Provider selection

Do not freeze a voice vendor before a short proof of concept. Compare: -
Browser support and microphone permissions. - Indian English/accent
transcription. - Food names, restaurant names, quantities and currency
recognition. - Latency and interruption behavior. - Voice naturalness. -
Pricing and usage limits. - Server-side integration and deployment
complexity. - Protection of provider secrets.

Keep provider-specific code behind a small adapter. Commerce/agent logic
must not depend on a specific voice vendor.

## Safe fallback

`push-to-talk audio → server-side speech-to-text → existing text agent and tools → text-to-speech audio`

This is the committed fallback. It still supports an end-to-end spoken
ordering journey. Do not rely solely on browser-native speech
recognition because support and behavior vary.

## Safety and confirmation

-   Voice inherits the same authenticated user and backend policy.
-   Transcript is not a substitute for backend validation.
-   Show transcript and allow correction before cart/checkout actions.
-   Read back dish, quantity and total.
-   If recognition is uncertain, clarify.
-   Treat "no", "stop" and "cancel" conservatively.
-   Silence, background speech, partial transcript or ambiguous assent
    is not confirmation.
-   Applying an offer and placing an order are separate approvals.
-   Final order confirmation must be explicit and tied to a valid
    preview confirmation ID.
-   No hidden/background microphone capture.

## Sprint integration

**Day 1:** provider/browser spike: microphone, one transcription and one
spoken response.

**Day 2:** voice UI shell and provider adapter alongside commerce/auth
work.

**Day 3:** connect transcript to same agent/tool loop.

**Day 4:** complete voice ordering: search, cart edits, read total,
preview and explicit confirmation; deploy and browser-test.

**Day 5:** test food-name/quantity transcription, transcript correction,
"no/cancel", network loss, microphone denial and confirmation safety.
Include voice cases in the 25+ evaluation suite.

## Acceptance criteria

-   User can start and stop microphone input.
-   Speech is transcribed and visible.
-   User can correct a misheard transcript.
-   Spoken response matches displayed response.
-   Voice can search, add/edit cart and reach preview through same tools
    as text.
-   Cart and total remain visible.
-   No order without explicit final confirmation.
-   Voice and text enforce identical diet, allergen, budget and
    ownership rules.
-   Provider failure does not corrupt cart/order state.
-   Fallback path is documented and testable.
