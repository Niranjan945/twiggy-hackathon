# Twiggy Genie — Provider Cost Model

**The project is not free.** It runs on existing AWS credits, Sarvam trial credits and the Groq free plan, each with limits. Prices verified 22 December 2026; recheck before submission.

## 1. Budget sources

| Source | Amount | Covers | Caveats |
|---|---|---|---|
| AWS Free Tier credit | US$100 issued 12 Dec 2026, expires 12 Dec 2027, unused (checked in AWS Billing on 22 Dec 2026) | Amazon Bedrock — AWS lists Bedrock as "Available on both plans" and states Bedrock usage is "deducted from your AWS Free Tier credits" | On the Free plan: no charges are incurred, the plan ends after 6 months or when credits run out (then the account closes unless upgraded), and "certain AWS Marketplace offers" are excluded — so Marketplace-billed Claude on Bedrock is likely unavailable; Amazon-billed Nova is fine. Whether the Free plan allows cross-region inference profiles is **unverified** (PoC A1). Up to US$100 more is available from Free Tier activities (US$20 each), including "Use a foundation model in the Amazon Bedrock playground" and "Create a cost budget in AWS Budgets". Sources: https://aws.amazon.com/free/ , https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html , https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans-activities.html |
| Sarvam | ₹100 signup credit | STT and TTS | Docs say credits never expire. Not production capacity. 402 when exhausted. |
| Groq | Free plan | `gpt-oss-120b` fallback | 10 req/min, 100 req/day, 8K tokens/min, 200K tokens/day. AWS credits do not cover Groq. |

AWS credits never pay for Sarvam or Groq.

## 2. Unit prices (verified)

| Item | Price | Source |
|---|---|---|
| Nova 2 Lite, Global profile, Mumbai | $0.35 in / $2.95 out per 1M tokens | AWS Price List `ap-south-1`, 22 Dec 2026 |
| Nova Lite v1, Mumbai SKU | $0.071 in / $0.284 out per 1M tokens | same |
| Nova Micro, Mumbai SKU | $0.041 in / $0.164 out per 1M tokens | same |
| Nova Pro v1, Mumbai SKU | $0.94 in / $3.76 out per 1M tokens | same |
| gpt-oss-120b on Bedrock, Mumbai | $0.18 in / $0.71 out per 1M tokens | same |
| Groq `openai/gpt-oss-120b` (paid) | $0.33 in / $0.71 out per 1M tokens | console.groq.com/docs/models |
| Sarvam STT `saaras:v4` | ₹0.49 per minute, billed per second (pay-as-you-go, excl. GST) | docs.sarvam.ai pricing |
| Sarvam TTS `bulbul:v4-flash` | ₹2.00 per 1,000 characters | same |
| Sarvam TTS `bulbul:v3` | ₹3.00 per 1,000 characters | same |

AWS confirms that Global cross-region calls are priced by the source region (Mumbai). Check the amounts in Cost Explorer after the first PoC day.

## 3. Estimates (assumptions, not measurements)

**Text order conversation:** 8 user turns, about 20 model steps, ≈ 5,000 input tokens per step (system prompt + tool schemas + bounded history), ≈ 250 output tokens per step → **≈ 100K input + 5K output tokens**.

| Reasoning model | Cost per completed text order | Orders per US$100 |
|---|---|---|
| Nova 2 Lite (reasoning off) | ≈ $0.050 | ≈ 2,000 |
| Nova Lite v1 | ≈ $0.0085 | ≈ 11,000 |
| Groq gpt-oss-120b (paid rates) | ≈ $0.037 | n/a — free plan allows ≈ 2 such orders per day |

**Voice additions per order:** 8 utterances × 6 s = 48 s STT ≈ ₹0.39; 8 spoken summaries × 250 chars = 2,000 chars TTS ≈ ₹4.00 → **≈ ₹4.4 per voice order**. The ₹100 credit covers **about 20 voice orders**. TTS dominates the cost.

**25-scenario evaluation run (text):** ≈ $1.25 on Nova 2 Lite. **Voice evaluation:** replay recorded audio fixtures (STT only, ≈ ₹0.05 each); reuse cached TTS audio for fixed phrases.

## 4. Controls

**Per request:** `maxOutputTokens` 800; max 8 steps per turn; history limited to the last 6 turns plus a server-generated cart/constraint summary; tool results trimmed to 10–20 candidates; reasoning off unless the PoC shows it is needed.

**Per user and per day (app-enforced, stored in PostgreSQL):** max 40 model steps per user per hour; global Bedrock spend cap across all users of $2.50 a day and $80 in total (TD-39; alert at 50%, hard stop at 100%); daily Sarvam cap of ₹15 outside evaluation runs; Groq usage stops at its daily quota (QUOTA_EXHAUSTED → no fallback).

**Voice-specific:** spoken summaries ≤ 400 characters; cache TTS for fixed phrases (greetings, "Should I place this order?"); push-to-talk cap 25 s; no TTS for long lists (the screen shows them).

**Evaluation batching:** run the 25+ suite in batches of 5 with a cost report per batch; stop a batch if its cost is above 2× the estimate.

**Provider-side alerts:** set an AWS Budgets alert on the account (e.g. at $25, $50, $75) and check the Sarvam dashboard balance daily. AWS Budgets pricing and the alert thresholds are the team's choice; verify current Budgets terms.

**Quota exhaustion behavior:** never fail silently. "The assistant has reached today's usage limit. Your cart is saved." Voice: "Voice is unavailable; please type." Commerce APIs and MCP keep working for external clients.

## 5. Metrics to record

Per model attempt: provider, model, input/output/cached tokens, latency, time to first token, error class, estimated cost. Per voice call: audio seconds, characters synthesized, latency, error. Aggregates: cost per conversation, **cost per completed order**, cost per evaluation run, failover rate, p50/p95/p99 by provider.
