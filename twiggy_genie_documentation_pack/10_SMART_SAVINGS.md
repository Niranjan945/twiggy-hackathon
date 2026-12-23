# Twiggy Genie --- Smart Savings Engine

**Goal:** help users get the food they want at the lowest legitimate,
verifiable total, before suggesting they compromise on the food.

**Status, 22 December 2026:** pricing modes, database fields and a standalone
calculator come first. The rest of the engine starts only after text ordering
works through MCP and the web app. **Live offer integrations are deferred:**
the dataset has no offers and no permitted live source is available.

## Pricing modes

| | Evaluator mode (default) | Demo mode |
|---|---|---|
| Prices | Dataset | Dataset |
| Fees | ₹0 | Simulated, labelled |
| Offers | None | Simulated, labelled |

- Every `/api/eval/token` account is in evaluator mode. The database rejects
  an evaluator account in any other mode.
- The mode is read from the server-side account record. No request field, tool
  argument or model output can set it.

## Design

One module: offer catalogue → eligibility → calculator → combination
comparison → explanation. New mechanisms are new offer types, not new
services.

1. Diet, allergen and availability filters run before savings. Savings never
   sees a dish the user cannot have.
2. All money is integer paise, calculated on the server.
3. Every allowed combination is compared and the lowest payable amount wins.
   At most 10 offers are considered and one percentage offer used, so this
   stays exact (TD-26). Flat amounts apply before the percentage.
4. No ninth MCP tool. `view_cart` and `preview_order` return offers;
   `preview_order` accepts optional offer IDs the user approved.
5. A confirmation is tied to the exact cart, offers and total.
6. Approving an offer is not approving an order.
7. Never suggest an extra item that raises the total payable.

## Money rules

- **Instant discounts and fee waivers** reduce the amount payable.
- **Cashback and reward points** are future value, shown separately.
- **Gift cards and wallet balance** are payment instruments: they change how
  the amount is paid, not the price.
- **Gift-card acquisition saving** (for example ₹500 of value bought for ₹450)
  is reported separately and never added to the order's savings.

Example: food ₹300 + fees ₹50 = ₹350. A ₹40 coupon and a ₹20 delivery benefit
make it **₹290 payable**. A ₹15 gift-card acquisition saving is shown
separately; the order did not become ₹275.

## Offer record

Source, identifier, verification time, expiry, eligibility, minimum spend,
maximum discount, payment and stacking restrictions, applicable users, status.
Status: `verified`, `unverified`, `expired`, `ineligible`,
`requires_user_verification`. The source label `simulated` is separate and
always shown. With no offers available, say so; never invent one.

## Vision and phases

- **Phase 1, after text ordering works:** coupons, discount validation,
  delivery-fee comparison, explanations, approval before applying.
- **Phase 2:** gift cards and stored value, bank/card/UPI/wallet offers,
  membership comparison, cashback, richer stacking, live verified offers.
- **Phase 3:** personalised and repeat-order savings, with permission.

Never buy a gift card, spend stored value or recommend a membership without
explicit approval and a cost comparison. Only authorised sources.

## Reuse decisions

| Part | Candidate | License | Decision |
|---|---|---|---|
| Discount arithmetic, test invariants | [OfferKit](https://github.com/offerkit/offerkit) | MIT | Adapt |
| Gift-card ledger and rollback | OfferKit | MIT | Adapt in Phase 2 |
| Property tests | [fast-check](https://github.com/dubzzz/fast-check) | MIT | Adopt |
| Rule engines | json-rules-engine, json-logic-js | ISC, MIT | Reject for now |
| Commerce platforms | Medusa, Saleor | Check file, BSD-3 | Reject |

OfferKit limits we correct: it applies discounts in priority order without
looking for the lowest total; one exclusive offer cancels all others even when
it saves less; it rejects gift cards combined with discounts.

## Live sources considered

- [Swiggy Builders Club](https://mcp.swiggy.com/builders/access/) has coupon
  tools, but access is by application and they act on Swiggy carts.
- [Zomato](https://github.com/zomato/mcp-server-manifest) does not currently
  allow third-party apps on its MCP server.
- [Razorpay Offers](https://razorpay.com/docs/payments/offers/create) covers
  offers a merchant creates, not banks' public deals.
- [Qwikcilver](https://sites.google.com/view/qwikcilversolutions/qwik-gifts-api)
  has a gift-card partner API; access terms are unconfirmed.

Swiggy, Razorpay and Qwikcilver details came from search summaries. Read their
terms before integrating.

## Evaluation scenarios

1. Minimum spend, one paisa below and exactly at the limit.
2. Expired or ineligible offer.
3. Percentage discount cap.
4. Offers that cannot be combined.
5. A smaller exclusive coupon does not beat a better combination.
6. Cashback does not reduce the amount payable.
7. A ₹500 gift card is payment, and the remaining balance is kept.
8. Adding food for free delivery is rejected when it costs more.
9. No offers available, so none are invented.
10. An unapproved offer is not applied; a cheaper unsafe dish is never offered.
