export type Dish = { dish_id: string; name: string; price: number; rating: number; veg_type: string; spice_level: number; listed_allergens: string[]; delivery_minutes?: number; prep_minutes?: number };
export type Kitchen = { restaurant_id: string; name: string; cuisine: string; rating: number; matching_dishes: number; dishes: Dish[] };
export type SearchResult = { exact_match: boolean; closed_matches: string[]; available_cuisines: string[]; restaurants: Kitchen[] };
export type Menu = { restaurant_id: string; name: string; cuisine: string; rating: number; is_open: boolean; delivers_to_you: boolean; hidden_for_diet_or_allergens: number; dishes: Dish[] };
export type Cart = {
  restaurant: { restaurant_id: string; name: string; is_open: boolean } | null;
  items: { dish_id: string; name: string; quantity: number; unit_price: number; line_price: number }[];
  subtotal: number; fees: number; discount: number; total: number;
  budget: { limit: number; is_hard_limit: boolean; over_by: number } | null;
};
export type Preview = Cart & { confirmation_id: string; expires_at: string; delivery_address: string; delivery_minutes: number; needs_extra_confirmation: boolean };
export type Order = { order_id: string; status: string; restaurant: string; total: number; can_cancel: boolean; minutes_until_delivery: number | null; items: { name: string; quantity: number }[] };
export type ChatEvent =
  | { type: "conversation"; conversation_id: string }
  | { type: "tool"; id: string; name: string; status: "running" | "succeeded" | "failed"; result?: Record<string, unknown> }
  | { type: "text"; text: string }
  | { type: "error"; error: { message: string } }
  | { type: "done" };

export class RequestError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function send(path: string, token: string | null, body?: object): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: body ? "POST" : "GET",
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { "content-type": "application/json" }) },
      ...(body && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new RequestError(503, "offline", "No connection. Please try again.");
  }
  if (response.ok) return response;
  const error = (await response.json().catch(() => null) as { error?: { code: string; message: string } } | null)?.error;
  throw new RequestError(response.status, error?.code ?? "unavailable", error?.message ?? "The service is not available. Please try again.");
}

export const call = async <T>(path: string, token: string | null, body?: object): Promise<T> => (await send(path, token, body)).json() as Promise<T>;

/** Sends one message and reports every event as it arrives. */
export async function chat(token: string, body: { message: string; conversation_id?: string }, onEvent: (event: ChatEvent) => void): Promise<void> {
  const reader = (await send("/chat", token, body)).body!.pipeThrough(new TextDecoderStream()).getReader();
  let waiting = "";
  let finished = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const parts = (waiting + value).split("\n\n");
    waiting = parts.pop()!;
    for (const part of parts) {
      const event = JSON.parse(part.slice("data: ".length)) as ChatEvent;
      finished ||= event.type === "done" || event.type === "error";
      onEvent(event);
    }
  }
  if (!finished) throw new RequestError(503, "interrupted", "The answer was interrupted. Check your cart before trying again.");
}

/** A lost answer does not mean a lost order, so ask again with the same confirmation: it can never create a second one. */
export async function placeOrder(token: string, preview: Preview, highValue: boolean): Promise<Order> {
  const id = preview.confirmation_id;
  await call(`/confirmations/${id}/approve`, token, { high_value_approved: highValue });
  for (let attempt = 1; ; attempt++) {
    try {
      return await call<Order>("/orders", token, { confirmation_id: id });
    } catch (error) {
      if (!(error instanceof RequestError && error.status >= 500) || attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1_000 * attempt));
    }
  }
}
