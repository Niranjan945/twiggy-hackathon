import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { allocatePayment, bestQuote, FEE_KINDS, MAX_OFFERS, MAX_PAISE, type Fee, type Offer } from "./index.ts";

const paise = (max: number) => fc.integer({ min: 0, max });
const common = {
  minSubtotalPaise: paise(100_000),
  exclusive: fc.boolean(),
  stackGroup: fc.option(fc.constantFrom("coupon", "bank"), { nil: undefined }),
};
const offerArb = fc.oneof(
  fc.record({ ...common, kind: fc.constant("amount_off" as const), amountPaise: paise(50_000) }),
  fc.record({
    ...common, kind: fc.constant("percent_off" as const), percentBps: paise(10_000),
    maxDiscountPaise: fc.option(paise(30_000), { nil: undefined }),
  }),
  fc.record({ ...common, kind: fc.constant("free_delivery" as const) }),
  fc.record({ ...common, kind: fc.constant("cashback" as const), amountPaise: paise(50_000) }),
);
const offersArb: fc.Arbitrary<Offer[]> = fc.array(offerArb, { maxLength: 6 })
  .map((list) => list.map((o, i) => ({ ...o, id: `o${i}` })));
const feesArb: fc.Arbitrary<Fee[]> = fc.array(
  fc.record({ kind: fc.constantFrom(...FEE_KINDS), amountPaise: paise(10_000) }), { maxLength: 4 },
);
const cartArb = fc.record({ subtotalPaise: paise(200_000), fees: feesArb, offers: offersArb });
const demo = (subtotalPaise: number, offers: Offer[] = [], fees: Fee[] = []) =>
  bestQuote({ pricingMode: "demo", subtotalPaise, offers, fees });

describe("properties", () => {
  it("payable is exact, whole and never negative", () => {
    fc.assert(fc.property(cartArb, (c) => {
      const q = demo(c.subtotalPaise, c.offers, c.fees);
      expect(q.payablePaise).toBe(q.subtotalPaise + q.feesPaise - q.discountPaise);
      expect(q.discountPaise).toBe(q.discounts.reduce((n, d) => n + d.amountPaise, 0));
      expect(Number.isSafeInteger(q.payablePaise)).toBe(true);
      expect(q.payablePaise).toBeGreaterThanOrEqual(0);
    }));
  });

  it("finds the lowest total of every valid combination", () => {
    // Written separately from the calculator: builds each combination step by step and prices it directly.
    const lowest = (c: { subtotalPaise: number; fees: Fee[]; offers: Offer[] }) => {
      const totals: number[] = [];
      const visit = (rest: Offer[], used: Offer[]) => {
        const [next, ...others] = rest;
        if (next) {
          visit(others, used);
          const clash = used.some((u) => u.exclusive || next.exclusive
            || (u.stackGroup !== undefined && u.stackGroup === next.stackGroup)
            || (u.kind === "percent_off" && next.kind === "percent_off"));
          if (!clash && c.subtotalPaise >= (next.minSubtotalPaise ?? 0)) visit(others, [...used, next]);
          return;
        }
        let food = c.subtotalPaise;
        for (const o of used) if (o.kind === "amount_off") food = Math.max(0, food - o.amountPaise);
        for (const o of used) {
          if (o.kind === "percent_off") food -= Math.min(Math.floor((food * o.percentBps) / 10_000), o.maxDiscountPaise ?? food);
        }
        const freeDelivery = used.some((o) => o.kind === "free_delivery");
        totals.push(c.fees.reduce((n, f) => n + (freeDelivery && f.kind === "delivery" ? 0 : f.amountPaise), food));
      };
      visit(c.offers, []);
      return Math.min(...totals);
    };
    fc.assert(fc.property(cartArb, (c) => {
      expect(demo(c.subtotalPaise, c.offers, c.fees).payablePaise).toBe(lowest(c));
    }), { numRuns: 1_000 });
  });

  it("no subset of the offers gives a lower total", () => {
    fc.assert(fc.property(cartArb, fc.array(fc.boolean(), { minLength: 6, maxLength: 6 }), (c, keep) => {
      const subset = c.offers.filter((_, i) => keep[i]);
      expect(demo(c.subtotalPaise, c.offers, c.fees).payablePaise)
        .toBeLessThanOrEqual(demo(c.subtotalPaise, subset, c.fees).payablePaise);
    }));
  });

  it("each offer is used once at most, and only when allowed", () => {
    fc.assert(fc.property(cartArb, (c) => {
      const q = demo(c.subtotalPaise, c.offers, c.fees);
      const ids = [...q.discounts, ...q.futureBenefits].map((d) => d.offerId);
      const used = c.offers.filter((o) => ids.includes(o.id));
      expect(ids.length).toBe(used.length);
      expect(used.length > 1 && used.some((o) => o.exclusive)).toBe(false);
      const groups = used.flatMap((o) => o.stackGroup ?? []);
      expect(new Set(groups).size).toBe(groups.length);
      expect(used.filter((o) => o.kind === "percent_off").length).toBeLessThanOrEqual(1);
      expect(used.every((o) => (o.minSubtotalPaise ?? 0) <= c.subtotalPaise)).toBe(true);
    }));
  });

  it("the order of the offers does not change the total", () => {
    fc.assert(fc.property(cartArb, (c) => {
      expect(demo(c.subtotalPaise, [...c.offers].reverse(), c.fees).payablePaise)
        .toBe(demo(c.subtotalPaise, c.offers, c.fees).payablePaise);
    }));
  });

  it("renaming the offers does not change the total", () => {
    fc.assert(fc.property(cartArb, (c) => {
      const renamed = c.offers.map((o, i) => ({ ...o, id: `o${9 - i}` }));
      expect(demo(c.subtotalPaise, renamed, c.fees).payablePaise)
        .toBe(demo(c.subtotalPaise, c.offers, c.fees).payablePaise);
    }));
  });

  it("cashback never changes the payable amount", () => {
    fc.assert(fc.property(cartArb, (c) => {
      const without = c.offers.filter((o) => o.kind !== "cashback");
      expect(demo(c.subtotalPaise, c.offers, c.fees).payablePaise)
        .toBe(demo(c.subtotalPaise, without, c.fees).payablePaise);
    }));
  });

  it("evaluator mode ignores every fee and offer", () => {
    fc.assert(fc.property(cartArb, (c) => {
      expect(bestQuote({ pricingMode: "evaluator", ...c })).toEqual({
        pricingMode: "evaluator", subtotalPaise: c.subtotalPaise, fees: [], feesPaise: 0,
        discounts: [], discountPaise: 0, futureBenefits: [], payablePaise: c.subtotalPaise,
      });
    }));
  });

  it("stored value pays the bill without changing the price", () => {
    fc.assert(fc.property(paise(200_000), fc.array(paise(100_000), { maxLength: 4 }), (payable, balances) => {
      const r = allocatePayment(payable, balances.map((balancePaise, i) => ({ id: `${i}`, kind: "gift_card", balancePaise })));
      const paid = r.allocations.reduce((n, a) => n + a.amountPaise, 0);
      expect(r.payablePaise).toBe(payable);
      expect(paid + r.duePaise).toBe(payable);
      r.allocations.forEach((a, i) => expect(a.amountPaise + a.remainingBalancePaise).toBe(balances[i]));
    }));
  });
});

describe("examples", () => {
  const fees: Fee[] = [{ kind: "delivery", amountPaise: 2_000 }, { kind: "packaging", amountPaise: 3_000 }];

  it("Rs 300 food + Rs 50 fees - Rs 40 coupon - Rs 20 delivery = Rs 290", () => {
    const q = demo(30_000, [
      { id: "coupon", kind: "amount_off", amountPaise: 4_000 },
      { id: "delivery", kind: "free_delivery" },
    ], fees);
    expect(q.payablePaise).toBe(29_000);
  });

  it("a smaller exclusive coupon does not beat a better combination", () => {
    const q = demo(50_000, [
      { id: "exclusive", kind: "amount_off", amountPaise: 6_000, exclusive: true },
      { id: "a", kind: "amount_off", amountPaise: 4_000 },
      { id: "b", kind: "amount_off", amountPaise: 5_000 },
    ]);
    expect(q.discounts.map((d) => d.offerId)).toEqual(["a", "b"]);
  });

  it("minimum spend applies exactly at the limit, not one paisa below", () => {
    const offers: Offer[] = [{ id: "min", kind: "amount_off", amountPaise: 1_000, minSubtotalPaise: 20_000 }];
    expect(demo(19_999, offers).payablePaise).toBe(19_999);
    expect(demo(20_000, offers).payablePaise).toBe(19_000);
  });

  it("respects a percentage cap and rounds in the restaurant's favour", () => {
    expect(demo(50_000, [{ id: "p", kind: "percent_off", percentBps: 5_000, maxDiscountPaise: 10_000 }]).payablePaise).toBe(40_000);
    expect(demo(999, [{ id: "p", kind: "percent_off", percentBps: 1_000 }]).discountPaise).toBe(99);
  });

  it("uses one percentage offer, whichever saves more, after flat amounts", () => {
    const capped = { kind: "percent_off", percentBps: 5_000, maxDiscountPaise: 10_000 } as const;
    const open = { kind: "percent_off", percentBps: 2_000 } as const;
    for (const [x, y] of [["a", "b"], ["b", "a"]] as const) {
      const q = demo(100_000, [{ id: x, ...capped }, { id: y, ...open }, { id: "flat", kind: "amount_off", amountPaise: 20_000 }]);
      expect(q.discounts).toEqual([{ offerId: "flat", amountPaise: 20_000 }, { offerId: y, amountPaise: 16_000 }]);
      expect(q.payablePaise).toBe(64_000);
    }
  });

  it("a Rs 500 gift card keeps its remaining balance", () => {
    const r = allocatePayment(29_000, [{ id: "g", kind: "gift_card", balancePaise: 50_000 }]);
    expect(r).toMatchObject({ payablePaise: 29_000, duePaise: 0, allocations: [{ remainingBalancePaise: 21_000 }] });
  });

  it("adding Rs 100 of food to save Rs 20 delivery costs more", () => {
    const offers: Offer[] = [{ id: "d", kind: "free_delivery", minSubtotalPaise: 30_000 }];
    expect(demo(30_000, offers, fees).payablePaise).toBeGreaterThan(demo(20_000, offers, fees).payablePaise);
  });

  it("no offers means no savings", () => {
    expect(demo(20_000)).toMatchObject({ payablePaise: 20_000, discounts: [], futureBenefits: [] });
  });

  it("adds every supported kind of fee as a fixed amount", () => {
    const all = FEE_KINDS.map((kind, i) => ({ kind, amountPaise: 1_000 + i }));
    expect(demo(10_000, [], all)).toMatchObject({ fees: all, feesPaise: 4_006, payablePaise: 14_006 });
  });

  it("rejects fees and offers it cannot process instead of ignoring them", () => {
    expect(() => demo(100, [], [{ kind: "tax", percentBps: 500 } as unknown as Fee])).toThrow(RangeError);
    expect(() => demo(100, [], [{ kind: "Delivery", amountPaise: 1 } as unknown as Fee])).toThrow("Unsupported fee kind");
    expect(() => demo(100, [{ id: "x", kind: "bogus" } as unknown as Offer])).toThrow("Unsupported offer kind");
    expect(() => demo(100, [{ id: "x", kind: "percent_off" } as unknown as Offer])).toThrow(RangeError);
    expect(() => demo(100, [{ id: "x", kind: "amount_off", amountPaise: -1 }])).toThrow(RangeError);
  });

  it("accepts money up to the limit and nothing above it", () => {
    const tax = (amountPaise: number): Fee => ({ kind: "tax", amountPaise });
    expect(demo(MAX_PAISE).payablePaise).toBe(MAX_PAISE);
    expect(demo(MAX_PAISE - 1, [], [tax(1)]).payablePaise).toBe(MAX_PAISE);
    expect(() => demo(MAX_PAISE + 1)).toThrow(RangeError);
    expect(() => demo(MAX_PAISE, [], [tax(1)])).toThrow("subtotal with fees");
    expect(() => demo(0, [], [tax(MAX_PAISE), tax(MAX_PAISE)])).toThrow("subtotal with fees");
    expect(() => demo(100, [{ id: "x", kind: "amount_off", amountPaise: MAX_PAISE + 1 }])).toThrow(RangeError);
    expect(() => bestQuote({ pricingMode: "evaluator", subtotalPaise: MAX_PAISE + 1 })).toThrow(RangeError);
  });

  it("rejects fractional money, too many offers and repeated ids", () => {
    const offer = (id: string): Offer => ({ id, kind: "amount_off", amountPaise: 1 });
    expect(() => demo(10.5)).toThrow(RangeError);
    expect(MAX_OFFERS).toBe(10);
    expect(demo(100, Array.from({ length: MAX_OFFERS }, (_, i) => offer(`${i}`))).payablePaise).toBe(90);
    expect(() => demo(100, Array.from({ length: MAX_OFFERS + 1 }, (_, i) => offer(`${i}`)))).toThrow(RangeError);
    expect(() => demo(100, [offer("x"), offer("x")])).toThrow(RangeError);
  });
});
