"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { call, chat, placeOrder, RequestError, type Cart, type ChatEvent, type Dish, type Order, type Preview, type SearchResult } from "./api";

const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];
const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const DIETS = { veg: "Vegetarian", eggetarian: "Eggetarian", jain: "Jain", nonveg: "Everything" };
const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const TOOL_TEXT: Record<string, string> = {
  search_restaurants: "Searching", get_menu: "Reading the menu", add_to_cart: "Updating the cart", view_cart: "Checking the cart",
  preview_order: "Preparing the order", place_order: "Placing the order", track_order: "Checking the order", cancel_order: "Cancelling the order",
};
const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
const words = (text: string) => text.replace(/_/g, " ").toLowerCase();

type Tool = Extract<ChatEvent, { type: "tool" }>;
type Entry = { from: "user" | "genie" | "problem"; text: string } | { from: "tool"; tool: Tool } | { from: "results"; results: SearchResult };

export default function Home() {
  const [token, setToken] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => { setToken(sessionStorage.getItem("token")); setReady(true); }, []);
  if (!ready) return null;
  const change = (value: string | null) => {
    if (value) sessionStorage.setItem("token", value); else sessionStorage.removeItem("token");
    setToken(value);
  };
  return token ? <Genie key={token} token={token} onSignOut={() => change(null)} /> : <Setup onReady={change} />;
}

function Setup({ onReady }: { onReady: (token: string) => void }) {
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    try {
      const { token } = await call<{ token: string }>("/eval/token", null, {
        diet: form.get("diet"), city: form.get("city"), budget: Number(form.get("budget")), allergens: form.getAll("allergens"),
      });
      onReady(token);
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  }
  return (
    <main className="setup">
      <h1>Twiggy Genie</h1>
      <p>Tell Genie what you can eat. These rules apply to every search and every order.</p>
      <form onSubmit={submit}>
        <label>City<select name="city">{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
        <label>Diet<select name="diet">{Object.entries(DIETS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
        <fieldset>
          <legend>Avoid these allergens</legend>
          {ALLERGENS.map((a) => <label key={a} className="choice"><input type="checkbox" name="allergens" value={a} />{words(a)}</label>)}
        </fieldset>
        <label>Most you want to spend on one order (₹)<input name="budget" type="number" min={1} max={100000} defaultValue={500} required /></label>
        {problem && <p role="alert" className="problem">{problem}</p>}
        <button className="primary" disabled={busy}>{busy ? "Starting…" : "Start ordering"}</button>
      </form>
    </main>
  );
}

function Genie({ token, onSignOut }: { token: string; onSignOut: () => void }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const conversation = useRef<string | undefined>(undefined);
  const end = useRef<HTMLDivElement>(null);
  const add = (entry: Entry) => setEntries((all) => [...all, entry]);

  const fail = useCallback((error: unknown) => {
    if (error instanceof RequestError && error.status === 401) return onSignOut();
    setProblem((error as Error).message);
  }, [onSignOut]);
  /** One action at a time, with one place for its error. */
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try { await action(); } catch (error) { fail(error); } finally { setBusy(false); }
  }
  const refreshCart = useCallback(async () => setCart(await call<Cart>("/cart", token)), [token]);
  const refreshOrder = useCallback(async () => {
    try { setOrder(await call<Order>("/orders/latest", token)); } catch (error) {
      if (!(error instanceof RequestError && error.status === 404)) throw error;
    }
  }, [token]);

  useEffect(() => { refreshCart().catch(fail); refreshOrder().catch(fail); }, [refreshCart, refreshOrder, fail]);
  // On a phone the approval is above the chat, so show it when there is something to approve.
  useEffect(() => {
    const approval = window.matchMedia("(max-width: 800px)").matches ? document.querySelector(".approve") : null;
    if (approval) approval.scrollIntoView({ block: "center" }); else end.current?.scrollIntoView({ block: "end" });
  }, [entries, preview]);
  const moving = order !== null && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  useEffect(() => {
    if (!moving) return;
    const timer = setInterval(() => { refreshOrder().catch(() => {}); }, 15_000);
    return () => clearInterval(timer);
  }, [moving, refreshOrder]);

  function onEvent(event: ChatEvent) {
    if (event.type === "conversation") conversation.current = event.conversation_id;
    if (event.type === "text") add({ from: "genie", text: event.text });
    if (event.type === "error") add({ from: "problem", text: event.error.message });
    if (event.type !== "tool") return;
    if (event.status === "running") return add({ from: "tool", tool: event });
    setEntries((all) => {
      const at = all.findLastIndex((e) => e.from === "tool" && e.tool.id === event.id && e.tool.status === "running");
      return all.map((e, i) => (i === at ? { from: "tool", tool: event } : e));
    });
    if (event.status !== "succeeded") return;
    if (event.name === "search_restaurants") add({ from: "results", results: event.result as SearchResult });
    if (event.name === "add_to_cart") { setCart(event.result as Cart); setPreview(null); }
    if (event.name === "preview_order") setPreview(event.result as Preview);
    if (event.name === "track_order" || event.name === "cancel_order") setOrder(event.result as Order);
  }
  const say = (message: string) => run(async () => {
    add({ from: "user", text: message });
    try { await chat(token, { message, conversation_id: conversation.current }, onEvent); } finally { await refreshCart(); }
  });
  const search = (query: string) => run(async () => {
    add({ from: "user", text: `Search: ${query || "best dishes"}` });
    add({ from: "results", results: await call<SearchResult>(`/restaurants?query=${encodeURIComponent(query)}`, token) });
  });
  const setQuantity = (dish_id: string, quantity: number, mode: "add" | "set") => run(async () => {
    const send = (replace_cart: boolean) => call<Cart>("/cart/items", token, { dish_id, quantity, mode, replace_cart });
    setPreview(null);
    try { setCart(await send(false)); } catch (error) {
      if (!(error instanceof RequestError && error.code === "different_restaurant")) throw error;
      if (window.confirm("Your cart has dishes from another restaurant. Empty it and add this dish?")) setCart(await send(true));
    }
  });
  const review = () => run(async () => setPreview(await call<Preview>("/orders/preview", token, {})));
  const approve = (highValue: boolean) => run(async () => {
    try {
      setOrder(await placeOrder(token, preview!, highValue));
      setPreview(null);
    } catch (error) {
      // Keep the card after a lost answer, so that trying again uses the same confirmation.
      if (error instanceof RequestError && error.status < 500) setPreview(null);
      throw error;
    } finally { await refreshCart(); }
  });
  const cancel = () => run(async () => setOrder(await call<Order>(`/orders/${order!.order_id}/cancel`, token, {})));

  return (
    <div className="app">
      <header><h1>Twiggy Genie</h1><button onClick={onSignOut}>Change profile</button></header>
      <main className="chat">
        <div className="messages" aria-live="polite">
          {entries.length === 0 && <p className="hint">Try “something spicy under 300” or “chicken biryani for two”.</p>}
          {entries.map((entry, i) => <Message key={i} entry={entry} busy={busy} onAdd={(d) => setQuantity(d.dish_id, 1, "add")} />)}
          <div ref={end} />
        </div>
        {problem && <p role="alert" className="problem">{problem}</p>}
        <Composer busy={busy} onSend={say} onSearch={search} />
      </main>
      <aside>
        {order && <OrderCard order={order} busy={busy} onCancel={cancel} />}
        {preview ? <PreviewCard key={preview.confirmation_id} preview={preview} busy={busy} onApprove={approve} onClose={() => setPreview(null)} />
          : <CartCard cart={cart} busy={busy} onQuantity={(id, quantity) => setQuantity(id, quantity, "set")} onReview={review} />}
      </aside>
    </div>
  );
}

function Composer({ busy, onSend, onSearch }: { busy: boolean; onSend: (text: string) => void; onSearch: (text: string) => void }) {
  const [text, setText] = useState("");
  const use = (action: (text: string) => void) => { action(text.trim()); setText(""); };
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) use(onSend); }}>
      <input aria-label="Message" placeholder="What would you like to eat?" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
      <button type="button" disabled={busy} onClick={() => use(onSearch)} title="Find dishes without the assistant">Search</button>
      <button className="primary" disabled={busy || !text.trim()}>{busy ? "Working…" : "Ask Genie"}</button>
    </form>
  );
}

function Message({ entry, busy, onAdd }: { entry: Entry; busy: boolean; onAdd: (dish: Dish) => void }) {
  if (entry.from === "tool") {
    const { name, status, result } = entry.tool;
    const reason = (result?.error as { message?: string } | undefined)?.message;
    return <p className={`tool ${status}`}>{TOOL_TEXT[name] ?? "Working"}{{ running: "…", succeeded: " ✓", failed: ` ✗ ${reason ?? ""}` }[status]}</p>;
  }
  if (entry.from !== "results") return <p className={`bubble ${entry.from}`} role={entry.from === "problem" ? "alert" : undefined}>{entry.text}</p>;
  const { restaurants, exact_match, closed_matches, available_cuisines } = entry.results;
  return (
    <div className="results">
      {!exact_match && <p className="hint">
        No exact match{closed_matches.length > 0 && `: ${closed_matches.join(", ")} is closed`}.
        {restaurants.length > 0 ? " These are similar." : ` Available near you: ${available_cuisines.join(", ") || "nothing that fits your profile"}.`}
      </p>}
      {restaurants.map((r) => (
        <section key={r.restaurant_id}>
          <h3>{r.name} <small>{r.cuisine} · ★ {r.rating}</small></h3>
          <ul>{r.dishes.map((d) => (
            <li key={d.dish_id}>
              <div><strong>{d.name}</strong><small>{words(d.veg_type)} · spice {d.spice_level}/5 · ★ {d.rating} · about {d.delivery_minutes} min · {d.listed_allergens.length > 0 ? `contains ${d.listed_allergens.map(words).join(", ")}` : "no listed allergens"}</small></div>
              <button disabled={busy} onClick={() => onAdd(d)} aria-label={`Add ${d.name} from ${r.name}`}>{rupees(d.price)} · Add</button>
            </li>
          ))}</ul>
        </section>
      ))}
    </div>
  );
}

function Totals({ cart }: { cart: Cart }) {
  return <>
    {cart.fees > 0 && <p className="row"><span>Fees (simulated)</span><span>{rupees(cart.fees)}</span></p>}
    {cart.discount > 0 && <p className="row"><span>Discount</span><span>−{rupees(cart.discount)}</span></p>}
    <p className="row total"><span>Total</span><span>{rupees(cart.total)}</span></p>
  </>;
}

function CartCard({ cart, busy, onQuantity, onReview }: { cart: Cart | null; busy: boolean; onQuantity: (id: string, quantity: number) => void; onReview: () => void }) {
  if (!cart || cart.items.length === 0) return <section className="card"><h2>Your cart</h2><p className="hint">Nothing here yet.</p></section>;
  const over = cart.budget?.over_by ?? 0;
  return (
    <section className="card">
      <h2>Your cart</h2><p className="hint">{cart.restaurant?.name}</p>
      {cart.items.map((item) => (
        <div key={item.dish_id} className="row">
          <span>{item.name}</span>
          <span className="quantity">
            <button disabled={busy} aria-label={`One less ${item.name}`} onClick={() => onQuantity(item.dish_id, item.quantity - 1)}>−</button>{item.quantity}
            <button disabled={busy} aria-label={`One more ${item.name}`} onClick={() => onQuantity(item.dish_id, item.quantity + 1)}>+</button>
            <span>{rupees(item.line_price)}</span>
          </span>
        </div>
      ))}
      <Totals cart={cart} />
      {over > 0 && <p className="problem">{rupees(over)} over your {rupees(cart.budget!.limit)} limit.</p>}
      <button className="primary" disabled={busy || (over > 0 && cart.budget!.is_hard_limit)} onClick={onReview}>Review order</button>
    </section>
  );
}

function PreviewCard({ preview, busy, onApprove, onClose }: { preview: Preview; busy: boolean; onApprove: (highValue: boolean) => void; onClose: () => void }) {
  const [askedAgain, setAskedAgain] = useState(false);
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setExpired(true), Math.max(0, Date.parse(preview.expires_at) - Date.now()));
    return () => clearTimeout(timer);
  }, [preview.expires_at]);
  return (
    <section className="card approve" aria-label="Order approval">
      <h2>Approve this order?</h2><p className="hint">{preview.restaurant?.name}</p>
      {preview.items.map((item) => <p key={item.dish_id} className="row"><span>{item.quantity} × {item.name}</span><span>{rupees(item.line_price)}</span></p>)}
      <Totals cart={preview} />
      <p>To: {preview.delivery_address}<br />In about {preview.delivery_minutes} minutes</p>
      {expired ? <p className="problem">This preview has expired. Review the order again.</p>
        : askedAgain ? <>
          <p className="problem">This is above ₹2,000. Do you really want to spend {rupees(preview.total)}?</p>
          <button className="primary" disabled={busy} onClick={() => onApprove(true)}>Yes, spend {rupees(preview.total)}</button>
        </>
        : <button className="primary" disabled={busy} onClick={() => (preview.needs_extra_confirmation ? setAskedAgain(true) : onApprove(false))}>Approve and order</button>}
      <button disabled={busy} onClick={onClose}>Back to cart</button>
    </section>
  );
}

function OrderCard({ order, busy, onCancel }: { order: Order; busy: boolean; onCancel: () => void }) {
  const reached = STEPS.indexOf(order.status);
  return (
    <section className="card" aria-label="Latest order">
      <h2>{order.status === "CANCELLED" ? "Order cancelled" : `Order ${words(order.status)}`}</h2>
      <p className="hint">{order.restaurant} · {order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")} · {rupees(order.total)}</p>
      {reached >= 0 && <ol className="steps">{STEPS.map((s, i) => <li key={s} className={i <= reached ? "reached" : ""} aria-current={i === reached ? "step" : undefined}>{words(s)}</li>)}</ol>}
      {order.minutes_until_delivery !== null && order.status !== "DELIVERED" && <p>About {order.minutes_until_delivery} minutes to go</p>}
      {order.can_cancel && <button disabled={busy} onClick={onCancel}>Cancel order</button>}
    </section>
  );
}
