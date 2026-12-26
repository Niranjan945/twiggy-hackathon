import type { Diet, Login, Rules } from "./rules";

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
export type Order = { order_id: string; status: string; restaurant: string; total: number; placed_at: string; can_cancel: boolean; minutes_until_delivery: number | null; items: { name: string; quantity: number }[] };
export type Suggestions = { weather: { temperature: number; rain: boolean } | null; usual: { dish_id: string; name: string; price: number; restaurant: string } | null; ideas: { reason: string; cuisine: string }[] };
export type Invite = { restaurant: string; city: string; host: string; open: boolean };
export type Group = {
  code: string; open: boolean; you_are_host: boolean; subtotal: number;
  people: { name: string; is_you: boolean; is_host: boolean; subtotal: number; items: { dish_id: string; name: string; quantity: number }[] }[];
};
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

async function send(path: string, token: string | null, body?: object | Blob, method = body ? "POST" : "GET", signal?: AbortSignal): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method, signal,
      headers: { ...(token && { authorization: `Bearer ${token}` }), ...(body && { "content-type": body instanceof Blob ? body.type : "application/json" }) },
      ...(body && { body: body instanceof Blob ? body : JSON.stringify(body) }),
    });
  } catch {
    throw new RequestError(503, "offline", "No connection. Please try again.");
  }
  if (response.ok) return response;
  const error = (await response.json().catch(() => null) as { error?: { code: string; message: string } } | null)?.error;
  throw new RequestError(response.status, error?.code ?? "unavailable", error?.message ?? "The service is not available. Please try again.");
}

export const call = async <T>(path: string, token: string | null, body?: object, method?: "PUT"): Promise<T> => (await send(path, token, body, method)).json() as Promise<T>;

/** Speech to text. The recording is not kept. */
export const hear = async (token: string, recording: Blob, language: string) => (await send(`/voice/hear?language=${language}`, token, recording)).json() as Promise<{ text: string; language: string | null }>;
export const speak = async (token: string, text: string, language: string | null) => (await send("/voice/speak", token, { text, language })).blob();

type Profile = { name: string; email: string; diet: Diet; allergens: string[]; city: string; address: string | null; default_budget: number | null };
const loginOf = (token: string, { name, email, address, default_budget, diet, allergens, city }: Profile): Login =>
  ({ token, rules: { diet, allergens, city, budget: default_budget }, person: { name, email, address } });

/** The saved profile decides, not what this browser remembers. */
export async function logIn(input: { email: string; password: string }): Promise<Login> {
  const enter = (password: string) => call<{ token: string }>("/auth/login", null, { email: input.email.trim(), password });
  const { token } = await enter(input.password).catch((error: unknown) => {
    // A copied password often brings a space along.
    const trimmed = input.password.trim();
    if (error instanceof RequestError && error.status === 401 && trimmed && trimmed !== input.password) return enter(trimmed);
    throw error;
  });
  return loginOf(token, await call<Profile>("/profile", token));
}
const profileOf = ({ budget, ...rules }: Rules, address: string | null) => ({ ...rules, address, default_budget: budget });
export async function signUp(input: { name: string; email: string; password: string; address: string }, rules: Rules): Promise<Login> {
  const { token } = await call<{ token: string }>("/auth/signup", null, { ...profileOf(rules, input.address), name: input.name, email: input.email, password: input.password });
  return loginOf(token, await call<Profile>("/profile", token));
}
export const saveProfile = async (token: string, rules: Rules, address: string): Promise<Login> => loginOf(token, await call<Profile>("/profile", token, profileOf(rules, address), "PUT"));

/** Every event of a stream from the server, as it arrives. Lines without data only keep the connection open. */
async function readEvents<T>(response: Response, onEvent: (event: T) => void): Promise<void> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let waiting = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const parts = (waiting + value).split("\n\n");
    waiting = parts.pop()!;
    for (const part of parts) if (part.startsWith("data: ")) onEvent(JSON.parse(part.slice("data: ".length)) as T);
  }
}

/** The latest order, now and whenever its status changes. Ends when the server closes the stream. */
export const followOrder = async (token: string, signal: AbortSignal, onOrder: (order: Order) => void) =>
  readEvents<{ type: string; order?: Order }>(await send("/orders/latest/live", token, undefined, "GET", signal), (event) => { if (event.order && !signal.aborted) onOrder(event.order); });

/** Sends one message and reports every event as it arrives. */
export async function chat(token: string, body: { message: string; conversation_id?: string; spoken?: string }, onEvent: (event: ChatEvent) => void): Promise<void> {
  let finished = false;
  await readEvents<ChatEvent>(await send("/chat", token, body), (event) => {
    finished ||= event.type === "done" || event.type === "error";
    onEvent(event);
  });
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
