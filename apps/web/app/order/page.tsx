"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { call, chat, followOrder, placeOrder, RequestError, type Cart, type ChatEvent, type Menu, type Order, type Preview, type Group, type SearchResult, type Suggestions } from "../api";
import { DIETS, session, type Login } from "../rules";
import { bridge, type Reply } from "../voice/bridge";
import type { Language } from "../voice/phrases";
import { Logo, plain, rupees } from "../ui";
import { ConfirmDialog, type Question } from "./ConfirmDialog";
import { Chat, Composer, doingNow, Reply as Answer, type Entry } from "./Chat";
import { FoodPanel, NO_FILTERS, Search, type Filters, type View } from "./Food";
import { Setup } from "./Setup";
import { CartCard, Receipt, Track } from "./OrderPanel";
import "./order.css";

export default function OrderPage() {
  const [login, setLogin] = useState<Login | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [ready, setReady] = useState(false);
  useEffect(() => { setLogin(session.get<Login>("login")); setReady(true); }, []);
  const onReady = (next: Login) => {
    session.set("login", next);
    session.set("ended", null);
    // The same person keeps the chat, after a changed profile and after a new login.
    if (next.token !== login?.token && (!next.person || next.person.email !== login?.person?.email)) session.set("chat", null);
    setLogin(next);
    setEditing(null);
    setEnded(false);
  };
  const onEnd = useCallback(() => { session.set("login", null); session.set("ended", true); setEnded(true); }, []);
  if (!ready) return <div className="setup" />;
  const asking = !login || ended || editing !== null;
  return <>
    {asking && <Setup current={login && !ended ? login : null} last={login?.rules ?? null} wish={session.get<string>("wish")} warning={editing || undefined} message={ended ? "Your session has ended." : undefined}
      onReady={onReady} onBack={login && !ended ? () => setEditing(null) : undefined}
      onLeave={() => { session.set("login", null); session.set("chat", null); setLogin(null); setEditing(null); }} />}
    {login && !ended && <div hidden={asking}><Shop key={JSON.stringify(login)} {...login} onEnd={onEnd} onEdit={setEditing} /></div>}
  </>;
}

/** What Genie writes in the chat, by itself, when the order moves on. */
const NEWS: Record<string, (from: string) => string> = {
  ACCEPTED: (from) => `${from} accepted your order.`, PREPARING: (from) => `${from} is cooking your food now.`,
  OUT_FOR_DELIVERY: (from) => `Your food from ${from} is on its way.`, DELIVERED: (from) => `Your order from ${from} was delivered. Enjoy your meal!`,
};
const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED", "CANCELLED"];
const RETRY_MS = 5_000;
const SPICE = { "": {}, mild: { max_spice: "2" }, hot: { min_spice: "3" } };

function Shop({ token, rules, person, onEnd, onEdit }: Login & { onEnd: () => void; onEdit: (warning: string) => void }) {
  /** What slides in from the right. Nothing, most of the time: the food has the page to itself. */
  const [drawer, setDrawer] = useState<"chat" | "order" | null>(null);
  /** The answer to a typed message. A spoken one is read aloud instead. */
  const [answer, setAnswer] = useState<string | null>(null);
  const [typed, setTyped] = useState(false);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [view, setView] = useState<View | null>(null);
  const [filters, setFilters] = useState(NO_FILTERS);
  const [cuisines, setCuisines] = useState<{ cuisine: string; restaurants: number }[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [order, keepOrder] = useState<Order | null>(null);
  /** Answers can arrive out of order. The same order never goes back a step. */
  const setOrder = useCallback((next: Order) => keepOrder((now) => (now?.order_id === next.order_id && STAGES.indexOf(next.status) < STAGES.indexOf(now.status) ? now : next)), []);
  const [question, setQuestion] = useState<Question | null>(null);
  const [busy, setBusy] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [stale, setStale] = useState(false);
  const [now, setNow] = useState<Suggestions | null>(null);
  const [together, setTogether] = useState<string | null>(null);
  const router = useRouter();
  const [notice, setNotice] = useState<{ text: string; bad: boolean } | null>(null);
  const conversation = useRef<string | undefined>(undefined);
  const lastResults = useRef<View | null>(null);
  const request = useRef(0);
  const add = (entry: Entry) => setEntries((all) => [...all, entry]);

  const fail = useCallback((error: unknown) => {
    if (error instanceof RequestError && error.status === 401) return onEnd();
    setNotice({ text: (error as Error).message, bad: true });
  }, [onEnd]);
  /** One change at a time, so that two clicks can't race. */
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice(null);
    try { await action(); } catch (error) { fail(error); } finally { setBusy(false); }
  }
  const show = (next: View) => { request.current++; setLoading(false); if (next.kind === "results") lastResults.current = next; setView(next); };
  /** Loads into the food panel. Only the newest request may fill it. */
  const load = useCallback(async <T,>(path: string, done: (value: T) => View, refused?: View) => {
    const mine = ++request.current;
    setLoading(true);
    try {
      const next = done(await call<T>(path, token));
      if (mine !== request.current) return;
      if (next.kind === "results") lastResults.current = next;
      setView(next);
    } catch (error) {
      if (mine !== request.current) return;
      // Otherwise the dishes of the last search would stand under the new words.
      if (refused && error instanceof RequestError && error.code === "allergen_not_saved") setView(refused);
      fail(error);
    } finally { if (mine === request.current) setLoading(false); }
  }, [token, fail]);
  const search = useCallback((next: Filters) => {
    setFilters(next);
    const query = new URLSearchParams({ query: next.cuisine || next.query, sort: next.sort, limit: "10", ...SPICE[next.spice] });
    return load<SearchResult>(`/restaurants?${query}`, (results) => ({ kind: "results", by: "you", results }), { kind: "refused" });
  }, [load]);
  const openMenu = (id: string) => { setDrawer(null); void load<Menu>(`/restaurants/${encodeURIComponent(id)}/menu`, (menu) => ({ kind: "menu", menu })); };

  const refreshCart = useCallback(async () => setCart(await call<Cart>("/cart", token)), [token]);
  const refreshOrder = useCallback(async () => {
    try { setOrder(await call<Order>("/orders/latest", token)); setStale(false); } catch (error) {
      if (error instanceof RequestError && error.status === 404) return;
      if (error instanceof RequestError && error.status === 401) return onEnd();
      setStale(true);
    }
  }, [token, onEnd, setOrder]);

  /** Sends a message. Returns what the voice agent should read aloud. */
  const say = async (message: string, spoken?: Language): Promise<Reply> => { let reply: Reply = null; await run(async () => {
    setThinking(true);
    setAnswer(null);
    setTyped(!spoken);
    add({ from: "you", text: message });
    try { await chat(token, { message, conversation_id: conversation.current, spoken }, (event) => { if (event.type === "text") reply = { answer: event.text }; if (event.type === "error") reply = { answer: event.error.message }; onEvent(event); }); } catch (error) {
      if (error instanceof RequestError && error.status === 401) {
        // Kept for after the login.
        session.set("wish", message);
        session.set("aloud", spoken ?? null);
        reply = "login";
        throw error;
      }
      reply = { answer: (error as Error).message };
      add({ from: "problem", text: (error as Error).message });
    } finally {
      setThinking(false);
      // An answer cut short leaves its last step open.
      setEntries((all) => all.map((e) => (e.from === "tool" && e.status === "running" ? { ...e, status: "failed", reason: "No answer came back." } : e)));
      await refreshCart();
    }
  }); if (!spoken && reply !== null && typeof reply === "object") setAnswer((reply as { answer: string }).answer); return reply; };
  const sayNow = useRef(say);
  sayNow.current = say;
  useEffect(() => bridge.serve({ ask: (text, language) => sayNow.current(text, language), expired: onEnd }), [onEnd]);

  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const saved = session.get<{ id?: string; entries: Entry[] }>("chat");
    if (saved) { conversation.current = saved.id; setEntries(saved.entries); }
    refreshCart().catch(fail);
    void refreshOrder();
    call<{ cuisines: { cuisine: string; restaurants: number }[] }>("/cuisines", token).then((r) => setCuisines(r.cuisines)).catch(() => {});
    call<Suggestions>("/suggestions", token).then(setNow).catch(() => {});
    setTogether(session.get<string>("group"));
    const wish = session.get<string>("wish");
    const browse = session.get<string>("browse");
    session.set("wish", null);
    session.set("browse", null);
    void search({ ...NO_FILTERS, cuisine: browse ?? "" });
    const aloud = session.get<Language>("aloud") ?? undefined;
    session.set("aloud", null);
    if (wish) { void say(wish, aloud).then((reply) => { if (aloud) bridge.lateReply(reply); }); }
    else if (aloud) bridge.lateReply("hello");
  });
  useEffect(() => { if (started.current && !thinking) session.set("chat", { id: conversation.current, entries: entries.slice(-30).map((e) => (e.from === "tool" ? { ...e, results: undefined, menu: undefined } : e)) }); }, [entries, thinking]);
  useEffect(() => { if (preview) setDrawer("order"); }, [preview]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector("dialog[open]")) setDrawer(null); };
    addEventListener("keydown", close);
    return () => removeEventListener("keydown", close);
  }, []);
  useEffect(() => {
    if (!notice || notice.bad) return;
    const timer = setTimeout(() => setNotice(null), 3_500);
    return () => clearTimeout(timer);
  }, [notice]);
  // Buttons are switched off or replaced while a change is saved, which drops the keyboard's place. Put it back.
  const place = useRef<{ panel: Element; dish: string } | null>(null);
  useEffect(() => {
    const at = place.current;
    if (busy || !at) return;
    place.current = null;
    if (document.activeElement !== document.body) return;
    const row = at.panel.querySelector(`[data-dish="${CSS.escape(at.dish)}"]`);
    (row?.querySelector<HTMLElement>("button:last-of-type") ?? at.panel.querySelector<HTMLElement>("h1, h2"))?.focus();
  }, [busy]);
  const moving = order !== null && order.status !== "DELIVERED" && order.status !== "CANCELLED";
  useEffect(() => {
    if (!moving) return;
    const left = new AbortController();
    void (async () => {
      while (!left.signal.aborted) {
        const started = Date.now();
        // The server ends each connection after a while, and then we connect again.
        try { await followOrder(token, left.signal, (next) => { setOrder(next); setStale(false); }); } catch { if (!left.signal.aborted) await refreshOrder(); }
        if (Date.now() - started < RETRY_MS) await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
      }
    })();
    return () => left.abort();
  }, [moving, token, refreshOrder, setOrder]);
  const told = useRef<{ id: string; status: string } | null>(null);
  useEffect(() => {
    if (!order) return;
    const before = told.current;
    told.current = { id: order.order_id, status: order.status };
    // Not on opening the page: only what changes while someone is here is news.
    const news = before?.id === order.order_id && before.status !== order.status ? NEWS[order.status]?.(order.restaurant) : undefined;
    if (news) { setEntries((all) => [...all, { from: "genie", text: news }]); setNotice({ text: news, bad: false }); }
  }, [order]);

  /** Genie kept a dish of another restaurant for a second order. */
  const more = useRef(false);
  function onEvent(event: ChatEvent) {
    if (event.type === "conversation") conversation.current = event.conversation_id;
    if (event.type === "text") add({ from: "genie", text: event.text });
    if (event.type === "error") add({ from: "problem", text: event.error.message });
    if (event.type !== "tool") return;
    if (event.status === "running") return add({ from: "tool", id: event.id, name: event.name, status: "running" });
    const { result, status } = event;
    const found = status === "succeeded" && event.name === "search_restaurants" ? result as SearchResult : undefined;
    const menu = status === "succeeded" && event.name === "get_menu" ? result as Menu : undefined;
    const refusal = result?.error as { code?: string; message?: string } | undefined;
    // The server's message is written for the model. This one is for the person.
    const reason = refusal?.code?.endsWith("not_approved") ? "only you can approve it. Say yes, or use the yes button on your order." : refusal?.code === "different_restaurant" ? "it is from another restaurant, so it needs its own order." : refusal?.message;
    if (refusal?.code === "different_restaurant") more.current = true;
    if (event.name === "place_order" && status === "succeeded") more.current = false;
    setEntries((all) => {
      const at = all.findLastIndex((e) => e.from === "tool" && e.id === event.id && e.status === "running");
      return all.map((e, i) => (i === at && e.from === "tool" ? { ...e, status, results: found, menu, reason } : e));
    });
    if (status !== "succeeded") return;
    if (found) { setFilters(NO_FILTERS); show({ kind: "results", by: "genie", results: found }); setDrawer(null); }
    if (menu) { show({ kind: "menu", menu }); setDrawer(null); }
    if (event.name === "add_to_cart") { setCart(result as Cart); setPreview(null); }
    if (event.name === "view_cart") { setCart(result as Cart); setPreview(null); setDrawer("order"); }
    if (event.name === "preview_order") setPreview(result as Preview);
    if (event.name === "place_order") { setPreview(null); void refreshOrder(); setDrawer("order"); }
    if (event.name === "track_order" || event.name === "cancel_order") setOrder(result as Order);
  }

  const setQuantity = (dish_id: string, name: string, quantity: number, replace_cart = false) => run(async () => {
    const panel = document.activeElement?.closest("main, aside");
    if (panel) place.current = { panel, dish: dish_id };
    const had = preview !== null;
    setPreview(null);
    try {
      setCart(await call<Cart>("/cart/items", token, { dish_id, quantity, mode: "set", replace_cart }));
      setNotice({ text: `${quantity === 0 ? `${name} removed` : `${quantity} × ${name} in your cart`}${had ? ". Review the order again." : ""}`, bad: false });
    } catch (error) {
      if (!(error instanceof RequestError && error.code === "different_restaurant")) throw error;
      setQuestion({
        title: "Start a new cart?", text: `An order comes from one restaurant. Your cart has food from ${cart?.restaurant?.name ?? "another one"}, and adding ${name} would empty it.`,
        yes: "Empty it and add this", no: "Keep my cart", act: () => { void setQuantity(dish_id, name, quantity, true); },
      });
    }
  });
  const startGroup = (restaurant_id: string) => run(async () => {
    const { code } = await call<Group>("/groups", token, { restaurant_id, name: (person?.name.split(" ")[0] || "Your friend").slice(0, 40) });
    session.set("group", code);
    router.push(`/group/${code}`);
  });
  const review = () => run(async () => setPreview(await call<Preview>("/orders/preview", token, {})));
  const approve = async (highValue: boolean) => {
    let placed = false;
    await run(async () => {
    try {
      setOrder(await placeOrder(token, preview!, highValue));
      setPreview(null);
      setNotice({ text: "Order placed", bad: false });
      placed = true;
    } catch (error) {
      // Keep the receipt after a lost answer, so that trying again uses the same confirmation.
      if (error instanceof RequestError && error.status < 500) setPreview(null);
      throw error;
    } finally { await refreshCart(); }
    });
    if (placed && more.current) { more.current = false; void say("Next order, please"); }
  };
  const cancel = () => setQuestion({
    title: "Cancel this order?", text: `${order!.restaurant} will stop, and this can’t be undone.`, yes: "Yes, cancel it", no: "Keep my order",
    act: () => { void run(async () => { try { setOrder(await call<Order>(`/orders/${order!.order_id}/cancel`, token, {})); } catch (error) { await refreshOrder(); throw error; } }); },
  });

  const count = cart?.items.reduce((sum, i) => sum + i.quantity, 0) ?? 0;
  const losses = [count > 0 && "empties your cart", moving && "stops showing your current order here"].filter(Boolean).join(" and ");
  const summary = [rules.diet === "nonveg" ? "Veg and non-veg" : DIETS.find(([d]) => d === rules.diet)![1], ...rules.allergens.map((a) => `no ${plain(a)}`), rules.budget ? `up to ${rupees(rules.budget)}` : "no budget limit"].join(", ");
  return (
    <div className={`shop ${drawer ? "open" : ""}`}>
      <header>
        <Link href="/" aria-label="Twiggy Genie, home"><Logo /></Link>
        <nav className="links" aria-label="Main">
          <Link href="/">Home</Link>
          <button onClick={() => { setDrawer(null); void search(NO_FILTERS); }}>Restaurants</button>
          {together && <Link href={`/group/${together}`}>Group order</Link>}
          <button className="to-chat" aria-expanded={drawer === "chat"} onClick={() => { setAnswer(null); setDrawer(drawer === "chat" ? null : "chat"); }}>Chat</button>
        </nav>
        <Search value={filters.query} onSearch={(query) => { setDrawer(null); void search({ ...filters, query, cuisine: "" }); }} />
        <button className="rules" onClick={() => onEdit(losses && !person ? `Saving new rules ${losses}.` : "")}><strong>{person ? `${person.name}, ${rules.city}` : rules.city}</strong><span>{summary}</span><em>{person ? "Account" : "Change"}</em></button>
      </header>
      <main><FoodPanel view={view} filters={filters} cuisines={cuisines} loading={loading} cart={cart} busy={busy} city={rules.city}
        now={now} onGroup={startGroup} onFilter={search} onMenu={openMenu} onBack={() => (lastResults.current ? show(lastResults.current) : void search(filters))} onChoose={(d, n) => setQuantity(d.dish_id, d.name, n)} onRetry={() => search(filters)} /></main>
      <aside className="drawer" aria-label="Your order" hidden={drawer !== "order"}>
        <header><h2>My order</h2><button onClick={() => setDrawer(null)}>Close</button></header>
        <div className="inside">
          {together && !preview && <Link className="button quiet" href={`/group/${together}`}>Back to your group order</Link>}
          {preview && <Receipt key={preview.confirmation_id} preview={preview} busy={busy} onApprove={approve} onReview={review} onClose={() => setPreview(null)} />}
          {!preview && order && moving && <Track order={order} busy={busy} stale={stale} onCancel={cancel} onRefresh={refreshOrder} />}
          {!preview && <CartCard cart={cart} busy={busy} onQuantity={setQuantity} onReview={review} onMenu={openMenu} />}
          {!preview && order && !moving && <Track order={order} busy={busy} stale={false} onCancel={cancel} onRefresh={refreshOrder} />}
        </div>
      </aside>
      <section className="drawer" aria-label="Chat with Genie" hidden={drawer !== "chat"}>
        <header><h2>Chat with Genie</h2><button onClick={() => setDrawer(null)}>Close</button></header>
        <Chat entries={entries} thinking={thinking} blocked={busy} onSay={(text) => void say(text)} onShow={(results) => { show({ kind: "results", by: "genie", results }); setDrawer(null); }} onMenu={(menu) => { show({ kind: "menu", menu }); setDrawer(null); }} />
      </section>
      <div className="dock">
        {drawer !== "chat" && <Answer doing={thinking && typed ? doingNow(entries) : null} answer={answer} onOpen={() => { setAnswer(null); setDrawer("chat"); }} onClose={() => setAnswer(null)} />}
        <Composer blocked={busy} onSay={(text) => void say(text)} />
        <button className={`basket ${count > 0 || moving ? "full" : ""}`} aria-expanded={drawer === "order"} onClick={() => setDrawer(drawer === "order" ? null : "order")}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 8.5h14l-1.2 11.2H6.2zM8.5 8.5V7a3.5 3.5 0 0 1 7 0v1.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" /></svg>
          <span>{count === 0 && moving ? "Track order" : "My order"}</span>{count > 0 && <b key={count} aria-label={`${count} in the cart`}>{count}</b>}
        </button>
      </div>
      <div className="toast" role={notice?.bad ? "alert" : "status"}>{notice && <p className={notice.bad ? "bad" : ""}>{notice.text}{notice.bad && <button onClick={() => setNotice(null)}>Dismiss</button>}</p>}</div>
      {question && <ConfirmDialog key={question.title} question={question} onClose={() => setQuestion(null)} />}
    </div>
  );
}
