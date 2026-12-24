"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { call, chat, placeOrder, RequestError, type Cart, type ChatEvent, type Dish, type Order, type Preview, type SearchResult } from "../api";
import { Logo, Plate } from "../art";
import { Dabba } from "../Dabba";
import "./order.css";

const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];
const CITIES = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
const DIETS = { veg: ["Vegetarian", "Paneer Butter Masala"], eggetarian: ["Eggetarian", "Egg Fried Rice"], jain: ["Jain", "Masala Dosa"], nonveg: ["Everything", "Prawn Curry"] };
const BUDGETS = [200, 400, 800, 1500];
const IDEAS = [["Something spicy under ₹300", "Schezwan noodles"], ["Biryani for two", "Biryani"], ["A light lunch", "Quinoa Salad"], ["A dessert, please", "Gulab Jamun"]];
const STEPS = [["PLACED", "Placed"], ["ACCEPTED", "Accepted"], ["PREPARING", "Cooking"], ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"]];
const TOOL_TEXT: Record<string, string> = {
  search_restaurants: "Looking around the kitchens", get_menu: "Reading the menu", add_to_cart: "Packing your dabba", view_cart: "Checking your dabba",
  preview_order: "Writing up the order", place_order: "Placing the order", track_order: "Finding your order", cancel_order: "Cancelling the order",
};
const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
const words = (text: string) => text.replace(/_/g, " ").toLowerCase();

type Tool = Extract<ChatEvent, { type: "tool" }>;
type Entry = { from: "user" | "genie" | "problem"; text: string } | { from: "tool"; tool: Tool } | { from: "results"; results: SearchResult };

export default function OrderPage() {
  const [token, setToken] = useState<string | null>(null);
  const [wish, setWish] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    setToken(sessionStorage.getItem("token"));
    setWish((new URLSearchParams(location.search).get("wish") ?? "").slice(0, 200));
    setReady(true);
  }, []);
  const change = useCallback((value: string | null) => {
    if (value) sessionStorage.setItem("token", value); else sessionStorage.removeItem("token");
    setToken(value);
  }, []);
  const signOut = useCallback(() => change(null), [change]);
  if (!ready) return <div className="setup" />;
  return token ? <Genie key={token} token={token} wish={wish} onSignOut={signOut} /> : <Setup wish={wish} onReady={change} />;
}

function Setup({ wish, onReady }: { wish: string; onReady: (token: string) => void }) {
  const [problem, setProblem] = useState("");
  const [busy, setBusy] = useState(false);
  const [budget, setBudget] = useState("400");
  const [hop, setHop] = useState(0);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem("");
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
      <div className="scene"><Link href="/" aria-label="Twiggy Genie, home"><Logo /></Link><Dabba hop={hop} /></div>
      <form onSubmit={submit} onChange={(e) => { if ((e.target as EventTarget as HTMLInputElement).type !== "number") setHop((n) => n + 1); }}>
        <h1>First, the house rules.</h1>
        <p>{wish ? <>Your wish, <strong>“{wish}”</strong>, is waiting. </> : null}Genie follows these for every dish and every order.</p>
        <fieldset className="diets">
          <legend>What do you eat?</legend>
          {Object.entries(DIETS).map(([value, [label, dish]], i) => <label key={value}><input type="radio" name="diet" value={value} defaultChecked={i === 0} /><Plate name={dish} /><span>{label}</span></label>)}
        </fieldset>
        <fieldset className="pills">
          <legend>Anything to keep out?</legend>
          {ALLERGENS.map((a) => <label key={a} className="no"><input type="checkbox" name="allergens" value={a} /><span>{words(a)}</span></label>)}
        </fieldset>
        <fieldset className="pills">
          <legend>Where are you?</legend>
          {CITIES.map((c, i) => <label key={c}><input type="radio" name="city" value={c} defaultChecked={i === 0} /><span>{c}</span></label>)}
        </fieldset>
        <fieldset className="pills">
          <legend>Most you’ll spend on one order</legend>
          <label className="money"><b>₹</b><input name="budget" type="number" inputMode="numeric" aria-label="Budget in rupees" min={1} max={100000} value={budget} onChange={(e) => setBudget(e.target.value)} required /></label>
          {BUDGETS.map((b) => <button key={b} type="button" aria-pressed={budget === String(b)} onClick={() => { setBudget(String(b)); setHop((n) => n + 1); }}>{rupees(b)}</button>)}
        </fieldset>
        {problem && <p role="alert" className="problem">{problem}</p>}
        <button className="go" disabled={busy}>{busy ? "Waking the genie…" : "Let’s eat"}</button>
      </form>
    </main>
  );
}

function Genie({ token, wish, onSignOut }: { token: string; wish: string; onSignOut: () => void }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [swap, setSwap] = useState<{ dish_id: string; quantity: number; mode: "add" | "set" } | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const conversation = useRef<string | undefined>(undefined);
  const messages = useRef<HTMLDivElement>(null);
  const side = useRef<HTMLElement>(null);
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
  useEffect(() => { messages.current?.scrollTo({ top: messages.current.scrollHeight }); }, [entries, busy]);
  // On a phone the order is below the chat, so show it when there is something to decide.
  useEffect(() => { if ((preview || swap) && matchMedia("(max-width: 900px)").matches) side.current?.scrollIntoView({ block: "start" }); }, [preview, swap]);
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
    add({ from: "user", text: query ? `Browse: ${query}` : "Browse the best dishes" });
    add({ from: "results", results: await call<SearchResult>(`/restaurants?query=${encodeURIComponent(query)}`, token) });
  });
  const setQuantity = (dish_id: string, quantity: number, mode: "add" | "set", replace_cart = false) => run(async () => {
    setPreview(null);
    setSwap(null);
    try { setCart(await call<Cart>("/cart/items", token, { dish_id, quantity, mode, replace_cart })); } catch (error) {
      if (!(error instanceof RequestError && error.code === "different_restaurant")) throw error;
      setSwap({ dish_id, quantity, mode });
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
  const count = cart?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;

  return (
    <div className="app">
      <header><Link href="/" aria-label="Twiggy Genie, home"><Logo /></Link><button onClick={onSignOut}>Change house rules</button></header>
      <main className="chat">
        <div className="messages" ref={messages} aria-live="polite">
          {entries.length === 0 && (
            <div className="welcome">
              <div className="scene"><Dabba hop={count} /></div>
              <h1>Your wish?</h1>
              <ul>{IDEAS.map(([idea, dish]) => <li key={idea}><button disabled={busy} onClick={() => say(idea)}><Plate name={dish} />{idea}</button></li>)}</ul>
            </div>
          )}
          {entries.map((entry, i) => <Message key={i} entry={entry} busy={busy} onAdd={(d) => setQuantity(d.dish_id, 1, "add")} onBrowse={search} />)}
          {busy && entries.length > 0 && <p className="thinking" aria-label="Genie is working"><i /><i /><i /></p>}
        </div>
        {problem && <p role="alert" className="problem">{problem}</p>}
        {count > 0 && !preview && <button className="jump" onClick={() => side.current?.scrollIntoView()}>Your dabba: {count} · {rupees(cart!.total)}</button>}
        <Composer first={wish} busy={busy} onSend={say} onSearch={search} />
      </main>
      <aside ref={side}>
        {swap && (
          <section className="card swap" role="alert">
            <h2>One kitchen at a time</h2><p>Your dabba has food from another restaurant. Empty it and start with this dish?</p>
            <button className="go" disabled={busy} onClick={() => setQuantity(swap.dish_id, swap.quantity, swap.mode, true)}>Empty it and add</button>
            <button disabled={busy} onClick={() => setSwap(null)}>Keep what I have</button>
          </section>
        )}
        {preview && <PreviewCard key={preview.confirmation_id} preview={preview} busy={busy} onApprove={approve} onClose={() => setPreview(null)} />}
        {order && <OrderCard order={order} busy={busy} onCancel={cancel} />}
        {!preview && <CartCard cart={cart} busy={busy} onQuantity={(id, quantity) => setQuantity(id, quantity, "set")} onReview={review} />}
      </aside>
    </div>
  );
}

function Composer({ first, busy, onSend, onSearch }: { first: string; busy: boolean; onSend: (text: string) => void; onSearch: (text: string) => void }) {
  const [text, setText] = useState(first);
  const use = (action: (text: string) => void) => { action(text.trim()); setText(""); };
  return (
    <form className="composer" onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) use(onSend); }}>
      <input aria-label="Message" placeholder="I feel like something…" value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} />
      <button type="button" disabled={busy} onClick={() => use(onSearch)} title="Find dishes yourself, without the AI">Browse</button>
      <button className="go" disabled={busy || !text.trim()}>Wish</button>
    </form>
  );
}

function Message({ entry, busy, onAdd, onBrowse }: { entry: Entry; busy: boolean; onAdd: (dish: Dish) => void; onBrowse: (query: string) => void }) {
  if (entry.from === "tool") {
    const { name, status, result } = entry.tool;
    const reason = (result?.error as { message?: string } | undefined)?.message;
    return <p className={`tool ${status}`}><i aria-hidden="true" />{TOOL_TEXT[name] ?? "Working"}{status === "failed" && `: ${reason ?? "that didn’t work"}`}<span className="hidden">{status}</span></p>;
  }
  if (entry.from !== "results") return <p className={`bubble ${entry.from}`} role={entry.from === "problem" ? "alert" : undefined}>{entry.text}</p>;
  const { restaurants, exact_match, closed_matches, available_cuisines } = entry.results;
  return (
    <div className="results">
      {!exact_match && <p>
        No exact match{closed_matches.length > 0 && `: ${closed_matches.join(", ")} is closed`}.
        {restaurants.length > 0 ? " These come close." : available_cuisines.length > 0 ? " But these kitchens are open near you:" : " Nothing open near you fits your house rules."}
      </p>}
      {restaurants.length === 0 && <ul className="nearby">{available_cuisines.map((c) => <li key={c}><button disabled={busy} onClick={() => onBrowse(c)}><Plate name={c} />{c}</button></li>)}</ul>}
      {restaurants.map((r) => (
        <section key={r.restaurant_id}>
          <h3>{r.name} <small>{r.cuisine} · ★ {r.rating}</small></h3>
          <ul>{r.dishes.map((d) => (
            <li key={d.dish_id}>
              <Plate name={d.name} />
              <strong><VegMark type={d.veg_type} />{d.name}</strong>
              <span>★ {d.rating} · {d.delivery_minutes} min · heat{"\u00a0"}{d.spice_level}/5</span>
              <span className="has">{d.listed_allergens.length > 0 ? `Contains ${d.listed_allergens.map(words).join(", ")}` : "No listed allergens"}</span>
              <button disabled={busy} onClick={() => onAdd(d)} aria-label={`Add ${d.name} from ${r.name}, ${rupees(d.price)}`}><b>{rupees(d.price)}</b>Add</button>
            </li>
          ))}</ul>
        </section>
      ))}
    </div>
  );
}

/** The square mark printed on food packets in India. */
function VegMark({ type }: { type: string }) {
  return <i className={`mark ${type}`} role="img" aria-label={{ veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" }[type] ?? type} />;
}

function Totals({ cart }: { cart: Cart }) {
  return <>
    {cart.fees > 0 && <p className="row"><span>Fees (simulated)</span><span>{rupees(cart.fees)}</span></p>}
    {cart.discount > 0 && <p className="row"><span>Discount</span><span>−{rupees(cart.discount)}</span></p>}
    <p className="row total"><span>Total</span><span>{rupees(cart.total)}</span></p>
  </>;
}

function CartCard({ cart, busy, onQuantity, onReview }: { cart: Cart | null; busy: boolean; onQuantity: (id: string, quantity: number) => void; onReview: () => void }) {
  if (!cart || cart.items.length === 0) return <section className="card empty"><h2>Your dabba</h2><p>Empty, and a little sad about it. Add a dish and it goes in here.</p></section>;
  const over = cart.budget?.over_by ?? 0;
  return (
    <section className="card">
      <h2>Your dabba</h2><p>{cart.restaurant?.name}</p>
      <ul className="tiers">{cart.items.map((item) => (
        <li key={item.dish_id}>
          <Plate name={item.name} />
          <div><strong>{item.name}</strong><span>{rupees(item.line_price)}</span></div>
          <span className="quantity">
            <button disabled={busy} aria-label={`One less ${item.name}`} onClick={() => onQuantity(item.dish_id, item.quantity - 1)}>−</button>{item.quantity}
            <button disabled={busy} aria-label={`One more ${item.name}`} onClick={() => onQuantity(item.dish_id, item.quantity + 1)}>+</button>
          </span>
        </li>
      ))}</ul>
      {cart.budget && <div className={`gauge ${over > 0 ? "over" : ""}`}>
        <i style={{ width: `${Math.min(100, (cart.total / cart.budget.limit) * 100)}%` }} />
        <p>{over > 0 ? `${rupees(over)} over your ${rupees(cart.budget.limit)} limit` : `${rupees(cart.budget.limit - cart.total)} left of your ${rupees(cart.budget.limit)}`}</p>
      </div>}
      <Totals cart={cart} />
      <button className="go" disabled={busy || (over > 0 && cart.budget!.is_hard_limit)} onClick={onReview}>Review order</button>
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
    <section className="card receipt" aria-label="Order approval">
      <h2>Say yes?</h2><p>{preview.restaurant?.name}</p>
      {preview.items.map((item) => <p key={item.dish_id} className="row"><span>{item.quantity} × {item.name}</span><span>{rupees(item.line_price)}</span></p>)}
      <Totals cart={preview} />
      <p>To {preview.delivery_address}<br />In about {preview.delivery_minutes} minutes</p>
      {expired ? <p className="problem">This preview has expired. Go back and review the order again.</p>
        : askedAgain ? <>
          <p className="problem">This is above ₹2,000. Do you really want to spend {rupees(preview.total)}?</p>
          <button className="go" disabled={busy} onClick={() => onApprove(true)}>Yes, spend {rupees(preview.total)}</button>
        </>
        : <button className="go" disabled={busy} onClick={() => (preview.needs_extra_confirmation ? setAskedAgain(true) : onApprove(false))}>Yes, order it</button>}
      <button disabled={busy} onClick={onClose}>Not yet</button>
    </section>
  );
}

function OrderCard({ order, busy, onCancel }: { order: Order; busy: boolean; onCancel: () => void }) {
  const reached = STEPS.findIndex(([status]) => status === order.status);
  return (
    <section className="card track" aria-label="Latest order">
      <h2>{order.status === "CANCELLED" ? "Order cancelled" : (STEPS[reached]?.[1] ?? words(order.status))}</h2>
      <p>{order.restaurant}: {order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}, {rupees(order.total)}</p>
      {reached >= 0 && <div className="road" aria-hidden="true"><i style={{ left: `${(reached / (STEPS.length - 1)) * 100}%` }}><svg viewBox="0 0 40 44"><path d="M12 9a8 8 0 0 1 16 0" fill="none" stroke="#2b0a1f" strokeWidth="3" /><path d="M5 10h30v7H5zM7 19h26v9H7zM7 30h26v8a4 4 0 0 1-4 4H11a4 4 0 0 1-4-4z" fill="#2b0a1f" /></svg></i></div>}
      {reached >= 0 && <ol>{STEPS.map(([status, label], i) => <li key={status} className={i <= reached ? "reached" : ""} aria-current={i === reached ? "step" : undefined}>{label}</li>)}</ol>}
      {order.minutes_until_delivery !== null && order.status !== "DELIVERED" && <p><strong>About {order.minutes_until_delivery} minutes to go</strong></p>}
      {order.can_cancel && <button disabled={busy} onClick={onCancel}>Cancel order</button>}
    </section>
  );
}
