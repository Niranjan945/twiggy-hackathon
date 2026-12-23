/**
 * Total payable calculation. Pure functions, integer paise only.
 *
 * The integer arithmetic, basis points and test invariants are adapted from
 * OfferKit (MIT, Copyright (c) 2026 Akshit Kr Nagpal, see THIRD_PARTY_NOTICES.md).
 * Unlike OfferKit, every allowed combination is compared and the lowest payable
 * amount wins, whatever the offers' priority.
 *
 * Callers must filter dishes for diet, allergens and availability first, and
 * pass only offers the user is eligible for.
 */

export type PricingMode = "evaluator" | "demo";

/** Fixed amounts only. Percentage fees are not supported (TD-30). */
export const FEE_KINDS = ["delivery", "packaging", "platform", "tax"] as const;
export type Fee = { kind: (typeof FEE_KINDS)[number]; amountPaise: number };

export const OFFER_KINDS = ["amount_off", "percent_off", "free_delivery", "cashback"] as const;

export type Offer = {
  id: string;
  minSubtotalPaise?: number;
  /** Cannot be combined with any other offer. */
  exclusive?: boolean;
  /** At most one offer from a group can be used. */
  stackGroup?: string;
} & (
  | { kind: "amount_off"; amountPaise: number }
  | { kind: "percent_off"; percentBps: number; maxDiscountPaise?: number }
  | { kind: "free_delivery" }
  | { kind: "cashback"; amountPaise: number }
);

export type Quote = {
  pricingMode: PricingMode;
  subtotalPaise: number;
  fees: Fee[];
  feesPaise: number;
  discounts: { offerId: string; amountPaise: number }[];
  discountPaise: number;
  payablePaise: number;
  /** Cashback received later. Never subtracted from payablePaise. */
  futureBenefits: { offerId: string; amountPaise: number }[];
};

/** 2^10 combinations at most, so the search stays exact and fast. */
export const MAX_OFFERS = 10;
/** Rs 1 crore. Limits every amount and total, so two of them still fit a PostgreSQL integer. */
export const MAX_PAISE = 1_000_000_000;

function assertPaise(value: number, name: string) {
  if (!Number.isSafeInteger(value) || value < 0 || value > MAX_PAISE) {
    throw new RangeError(`${name} must be whole paise between 0 and ${MAX_PAISE}`);
  }
}

const sum = (rows: { amountPaise: number }[]) => rows.reduce((total, r) => total + r.amountPaise, 0);

/**
 * Flat amounts first, then the percentage on what is left, so savings are never
 * overstated. Ids only decide between offers that make no difference to the total.
 */
const ORDER = { amount_off: 0, percent_off: 1, free_delivery: 2, cashback: 3 } as const;
const byApplication = (a: Offer, b: Offer) =>
  ORDER[a.kind] - ORDER[b.kind] || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function applyOffers(pricingMode: PricingMode, subtotalPaise: number, fees: Fee[], offers: Offer[]): Quote {
  const discounts: Quote["discounts"] = [];
  const futureBenefits: Quote["futureBenefits"] = [];
  let food = subtotalPaise;
  let delivery = sum(fees.filter((f) => f.kind === "delivery"));

  for (const offer of offers) {
    if (offer.kind === "cashback") {
      futureBenefits.push({ offerId: offer.id, amountPaise: offer.amountPaise });
      continue;
    }
    let amountPaise: number;
    if (offer.kind === "free_delivery") {
      amountPaise = delivery;
      delivery = 0;
    } else {
      const wanted = offer.kind === "amount_off"
        ? offer.amountPaise
        : Math.min(Math.floor((food * offer.percentBps) / 10_000), offer.maxDiscountPaise ?? Infinity);
      amountPaise = Math.min(wanted, food);
      food -= amountPaise;
    }
    discounts.push({ offerId: offer.id, amountPaise });
  }

  const feesPaise = sum(fees);
  const discountPaise = sum(discounts);
  return {
    pricingMode, subtotalPaise, fees, feesPaise, discounts, discountPaise, futureBenefits,
    payablePaise: subtotalPaise + feesPaise - discountPaise,
  };
}

/** At most one percentage offer: with two capped ones, the total would depend on their order. */
function canCombine(offers: Offer[]): boolean {
  if (offers.filter((o) => o.kind === "percent_off").length > 1) return false;
  if (offers.length > 1 && offers.some((o) => o.exclusive)) return false;
  const groups = offers.flatMap((o) => o.stackGroup ?? []);
  return new Set(groups).size === groups.length;
}

/** Lowest payable first, then most future benefit, then fewest offers. */
function isBetter(a: Quote, b: Quote): boolean {
  const used = (q: Quote) => q.discounts.length + q.futureBenefits.length;
  return (a.payablePaise - b.payablePaise || sum(b.futureBenefits) - sum(a.futureBenefits) || used(a) - used(b)) < 0;
}

/**
 * Finds the lowest valid payable amount. This is a recommendation: optional
 * offers still need the user's approval before they are applied to an order.
 *
 * pricingMode must come from the stored account, never from a request or model.
 */
export function bestQuote(input: { pricingMode: PricingMode; subtotalPaise: number; fees?: Fee[]; offers?: Offer[] }): Quote {
  const { pricingMode, subtotalPaise } = input;
  assertPaise(subtotalPaise, "subtotalPaise");
  // Anything other than an explicit "demo" gets plain dataset prices.
  if (pricingMode !== "demo") return applyOffers("evaluator", subtotalPaise, [], []);

  const fees = input.fees ?? [];
  const offers = input.offers ?? [];
  if (offers.length > MAX_OFFERS) throw new RangeError(`At most ${MAX_OFFERS} offers can be compared`);
  if (new Set(offers.map((o) => o.id)).size !== offers.length) throw new RangeError("Offer ids must be unique");
  for (const fee of fees) {
    if (!FEE_KINDS.includes(fee.kind)) throw new RangeError(`Unsupported fee kind: ${fee.kind}`);
    assertPaise(fee.amountPaise, "fee");
  }
  assertPaise(subtotalPaise + sum(fees), "subtotal with fees");
  for (const offer of offers) {
    if (!OFFER_KINDS.includes(offer.kind)) throw new RangeError(`Unsupported offer kind: ${offer.kind}`);
    assertPaise(offer.minSubtotalPaise ?? 0, "minSubtotalPaise");
    if (offer.kind === "amount_off" || offer.kind === "cashback") assertPaise(offer.amountPaise, "amountPaise");
    if (offer.kind === "percent_off") {
      assertPaise(offer.maxDiscountPaise ?? 0, "maxDiscountPaise");
      if (!Number.isInteger(offer.percentBps) || offer.percentBps < 0 || offer.percentBps > 10_000) {
        throw new RangeError("percentBps must be between 0 and 10000");
      }
    }
  }

  const usable = offers.filter((o) => subtotalPaise >= (o.minSubtotalPaise ?? 0)).sort(byApplication);
  let best = applyOffers(pricingMode, subtotalPaise, fees, []);
  for (let mask = 1; mask < 2 ** usable.length; mask++) {
    const chosen = usable.filter((_, i) => mask & (1 << i));
    if (!canCombine(chosen)) continue;
    const quote = applyOffers(pricingMode, subtotalPaise, fees, chosen);
    if (isBetter(quote, best)) best = quote;
  }
  return best;
}

export type StoredValue = { id: string; kind: "gift_card" | "wallet"; balancePaise: number };

/** Splits a payable amount across stored value. The price itself does not change. */
export function allocatePayment(payablePaise: number, storedValue: StoredValue[]) {
  assertPaise(payablePaise, "payablePaise");
  let duePaise = payablePaise;
  const allocations = storedValue.map((source) => {
    assertPaise(source.balancePaise, "balancePaise");
    const amountPaise = Math.min(source.balancePaise, duePaise);
    duePaise -= amountPaise;
    return { id: source.id, kind: source.kind, amountPaise, remainingBalancePaise: source.balancePaise - amountPaise };
  });
  return { payablePaise, allocations, duePaise };
}
