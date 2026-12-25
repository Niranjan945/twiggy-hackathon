import * as fc from "fast-check";
import { expect, it } from "vitest";
import { canCancel, centreOf, ORDER_STATUSES, statusAfter, travelMinutes } from "./index.ts";

it("moves through every status in order", () => {
  const times = { prepMinutes: 20, travelMinutes: 15 };
  expect([0, 0.99, 1, 2, 19.9, 20, 34.9, 35, 9_999].map((m) => statusAfter(m, times))).toEqual([
    "PLACED", "PLACED", "ACCEPTED", "PREPARING", "PREPARING", "OUT_FOR_DELIVERY", "OUT_FOR_DELIVERY", "DELIVERED", "DELIVERED",
  ]);
  expect(ORDER_STATUSES.map(canCancel)).toEqual([true, true, false, false, false]);
  expect(canCancel("CANCELLED")).toBe(false);
});

it("never moves backwards", () => {
  const minutes = fc.double({ min: 0, max: 2_000, noNaN: true });
  fc.assert(fc.property(minutes, minutes, fc.nat(200), fc.nat(1_440), (a, b, prepMinutes, travel) => {
    const [early, late] = [Math.min(a, b), Math.max(a, b)].map((m) => ORDER_STATUSES.indexOf(statusAfter(m, { prepMinutes, travelMinutes: travel })));
    expect(late).toBeGreaterThanOrEqual(early!);
  }));
});

it("estimates travel at 3 minutes per km", () => {
  expect(travelMinutes({ lat: 12.97, lng: 77.59 }, { lat: 12.97, lng: 77.59 })).toBe(0);
  // 0.09 degrees of latitude is about 10 km.
  expect(travelMinutes({ lat: 12.97, lng: 77.59 }, { lat: 13.06, lng: 77.59 })).toBeGreaterThanOrEqual(30);
  expect(centreOf([{ lat: 10, lng: 70 }, { lat: 12, lng: 74 }])).toEqual({ lat: 11, lng: 72 });
});
