import { getDistance } from "geolib";

export const ORDER_STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number] | "CANCELLED";

const ACCEPT_AFTER_MINUTES = 1;
const PREPARE_AFTER_MINUTES = 2;

type Times = { prepMinutes: number; travelMinutes: number };

/** Minutes from placing the order to delivery: preparation plus travel, as the dataset defines it. */
export const deliveryMinutes = ({ prepMinutes, travelMinutes }: Times) => prepMinutes + travelMinutes;

/** The simulator. Status depends only on elapsed time, so restarts cannot lose or repeat a step (TD-21). */
export function statusAfter(minutes: number, times: Times): (typeof ORDER_STATUSES)[number] {
  if (minutes >= deliveryMinutes(times)) return "DELIVERED";
  if (minutes >= times.prepMinutes) return "OUT_FOR_DELIVERY";
  if (minutes >= PREPARE_AFTER_MINUTES) return "PREPARING";
  return minutes >= ACCEPT_AFTER_MINUTES ? "ACCEPTED" : "PLACED";
}

/** Once cooking starts, an order can no longer be cancelled. */
export const canCancel = (status: OrderStatus) => status === "PLACED" || status === "ACCEPTED";

export type Place = { lat: number; lng: number };

/** An estimate, not live traffic: straight-line distance at 20 km/h, which is 3 minutes per km. */
export const travelMinutes = (from: Place, to: Place) => Math.ceil((getDistance(from, to) / 1_000) * 3);

/** Stands in for the address of a user who has not given one. */
export function centreOf(places: Place[]): Place {
  if (places.length === 0) throw new RangeError("No places");
  const mean = (pick: (p: Place) => number) => places.reduce((sum, p) => sum + pick(p), 0) / places.length;
  return { lat: mean((p) => p.lat), lng: mean((p) => p.lng) };
}
