import { OrderingError, type OrderingErrorCode } from "@twiggy/db";
import { z } from "zod";
import { toOutput } from "./format-result.ts";

/** What a caller may see. Everything else stays in the log. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;
  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const REFUSALS: Record<OrderingErrorCode, [status: number, message: string]> = {
  cart_not_found: [404, "The cart was not found. View the cart and try again."],
  cart_empty: [409, "The cart is empty. Add a dish first."],
  dish_not_found: [404, "No dish has this ID. Use a dish ID returned by a search or a menu."],
  restaurant_not_found: [404, "No restaurant has this ID. Use an ID returned by a search."],
  invalid_quantity: [400, "A dish quantity must be a whole number from 1 to 50."],
  different_restaurant: [409, "The cart has dishes from another restaurant, and an order can use only one. Ask the user before replacing the cart."],
  unsafe_dish: [409, "This conflicts with the user's diet or allergens, so it cannot be ordered. Suggest something else."],
  wrong_city: [409, "This restaurant does not deliver to the user's city."],
  restaurant_closed: [409, "This restaurant is closed and cannot take orders."],
  over_budget: [409, "The total is above the user's limit. Nothing was ordered. Offer a cheaper choice or a smaller quantity, and do not raise the limit yourself."],
  confirmation_not_found: [404, "No order preview has this confirmation ID. Preview the order again."],
  not_approved: [409, "The user has not approved this order. Show the preview and wait for a clear yes."],
  high_value_not_approved: [409, "This order is above Rs 2,000, so it needs a second yes. Nothing was ordered. Tell the user the total and ask again. Only if they say yes, call preview_order again and place the order with the new confirmation ID."],
  confirmation_expired: [409, "The preview has expired. Preview the order again and ask for approval."],
  confirmation_used: [409, "This confirmation was already used."],
  cart_changed: [409, "The cart changed after the preview. Preview the order again and ask for approval."],
  account_changed: [409, "The account settings changed after the preview. Preview the order again."],
  price_changed: [409, "The menu changed after the preview. Preview the order again and ask for approval."],
  invalid_snapshot: [409, "This preview cannot be ordered. Preview the order again."],
  invalid_travel_minutes: [409, "This restaurant is too far away to deliver."],
  order_not_found: [404, "The order was not found."],
  allergen_not_saved: [409, "An allergen to avoid is not in the saved profile."],
  group_not_found: [404, "This group order was not found. Please ask for the link again."],
  group_not_joined: [403, "Join this group order first."],
  group_closed: [409, "This group order is closed, so nothing can be changed any more."],
  group_full: [409, "This group order already has 20 people."],
  group_not_host: [403, "Only the person who started this group order can do that."],
  group_empty: [409, "Nobody has chosen a dish yet."],
  not_for_group: [409, "This dish does not fit this group order. Please choose another one."],
  cannot_cancel: [409, "The order can no longer be cancelled, because the restaurant has started on it."],
};

/** Read by people on the website and by assistants, so it suits both. */
export function notSaved(allergens: string[]): string {
  const names = allergens.map((a) => a.replaceAll("_", " "));
  const list = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : names[0]!;
  const [is, it] = names.length > 1 ? ["are", "them"] : ["is", "it"];
  return `${list[0]!.toUpperCase()}${list.slice(1)} ${is} not in your saved allergens, so your cart and order would not be checked for ${it}. Please add ${it} to your profile first (on the website: your rules at the top of the page), then ask again. No dishes were suggested and nothing was ordered.`;
}

const UNAVAILABLE_CODES = /^(ECONN|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|EPIPE|08|53|57P|57014|55P03|40P01|40001)/;
const UNAVAILABLE_MESSAGES = /timeout exceeded when trying to connect|connection terminated|not queryable|connection error/i;

/** The database could not answer in time. The outcome of a change is then unknown. */
function isUnavailable(error: unknown): boolean {
  for (let e = error; e instanceof Error; e = e.cause) {
    const { code } = e as { code?: unknown };
    if ((typeof code === "string" && UNAVAILABLE_CODES.test(code)) || UNAVAILABLE_MESSAGES.test(e.message)) return true;
  }
  return false;
}

/** Turns any error into one that is safe to show. Returns 500 only for our own mistakes. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof OrderingError) {
    const [status, text] = REFUSALS[error.code];
    const message = error.code === "allergen_not_saved" ? notSaved(error.details.allergens as string[]) : text;
    return new ApiError(status, error.code, message, toOutput(error.details));
  }
  if (error instanceof z.ZodError) {
    return new ApiError(400, "invalid_request", error.issues.map((i) => `${i.path.join(".") || "request"}: ${i.message}`).join("; "));
  }
  if (isUnavailable(error)) {
    return new ApiError(503, "temporarily_unavailable", "The service could not confirm the result. Nothing should be assumed. If you were placing an order, repeat it with the same confirmation ID: it can never create a second order.");
  }
  const status = (error as { statusCode?: unknown }).statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) {
    return new ApiError(status, status === 429 ? "too_many_requests" : "invalid_request", status === 429 ? "Too many requests. Wait a moment and try again." : "The request could not be read.");
  }
  return new ApiError(500, "internal_error", "Something went wrong on our side.");
}

export const errorBody = (error: ApiError) => ({ error: { code: error.code, message: error.message, ...error.details } });
