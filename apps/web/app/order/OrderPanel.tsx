import { useEffect, useRef, useState } from "react";
import type { Cart, Order, Preview } from "../api";
import { indiaClock, indiaDayAndClock } from "../time";
import { Food, plain, rupees } from "../ui";
import { Quantity } from "./Food";

const STEPS = [["PLACED", "Order placed"], ["ACCEPTED", "Restaurant accepted"], ["PREPARING", "Cooking"], ["OUT_FOR_DELIVERY", "On the way"], ["DELIVERED", "Delivered"]];

function Totals({ cart }: { cart: Cart }) {
  return <dl className="totals">
    {(cart.fees > 0 || cart.discount > 0) && <div><dt>Dishes</dt><dd>{rupees(cart.subtotal)}</dd></div>}
    {cart.fees > 0 && <div><dt>Fees (simulated)</dt><dd>{rupees(cart.fees)}</dd></div>}
    {cart.discount > 0 && <div><dt>Discount</dt><dd>−{rupees(cart.discount)}</dd></div>}
    <div className="sum"><dt>Total</dt><dd>{rupees(cart.total)}</dd></div>
  </dl>;
}

export function CartCard({ cart, busy, onQuantity, onReview, onMenu }: { cart: Cart | null; busy: boolean; onQuantity: (id: string, name: string, quantity: number) => void; onReview: () => void; onMenu: (id: string) => void }) {
  if (!cart) return <section className="card"><h2>Your cart</h2><p>Loading…</p></section>;
  if (cart.items.length === 0) return <section className="card"><h2 tabIndex={-1}>Your cart is empty</h2><p>Add a dish and its exact price shows here{cart.budget && `, next to your ${rupees(cart.budget.limit)} limit`}.</p></section>;
  const over = cart.budget?.over_by ?? 0;
  const { restaurant } = cart;
  return (
    <section className="card" aria-label="Your cart">
      <h2 tabIndex={-1}>Your cart</h2>
      {restaurant && <p>From <button className="link" onClick={() => onMenu(restaurant.restaurant_id)}>{restaurant.name}</button></p>}
      <ul className="lines">{cart.items.map((item) => (
        <li key={item.dish_id} data-dish={item.dish_id}><Food name={item.name} small /><div><strong>{item.name}</strong><span>{rupees(item.line_price)}</span></div>
          <Quantity name={item.name} value={item.quantity} busy={busy} onChange={(n) => onQuantity(item.dish_id, item.name, n)} /></li>
      ))}</ul>
      <Totals cart={cart} />
      {cart.budget && <div className={`gauge ${over > 0 ? "over" : ""}`}><i><b style={{ width: `${Math.min(100, (cart.total / cart.budget.limit) * 100)}%` }} /></i>
        <p>{over > 0 ? `${rupees(over)} over your ${rupees(cart.budget.limit)} ${cart.budget.is_hard_limit ? "limit. Remove something to continue." : "budget. You can still order."}` : `${rupees(cart.budget.limit - cart.total)} left of your ${rupees(cart.budget.limit)} ${cart.budget.is_hard_limit ? "limit" : "budget"}`}</p></div>}
      {restaurant && !restaurant.is_open && <p className="problem">This restaurant has closed, so it can’t take the order.</p>}
      <div className="act"><button className="button go" disabled={busy || restaurant?.is_open === false || (over > 0 && cart.budget!.is_hard_limit)} onClick={onReview}>Review order</button></div>
      <p className="small">Nothing is ordered yet.</p>
    </section>
  );
}

export function Receipt({ preview, busy, onApprove, onReview, onClose }: { preview: Preview; busy: boolean; onApprove: (highValue: boolean) => void; onReview: () => void; onClose: () => void }) {
  const [again, setAgain] = useState(false);
  const [left, setLeft] = useState(() => Date.parse(preview.expires_at) - Date.now());
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    const timer = setInterval(() => setLeft(Date.parse(preview.expires_at) - Date.now()), 1_000);
    return () => clearInterval(timer);
  }, [preview.expires_at]);
  const seconds = Math.max(0, Math.floor(left / 1_000));
  return (
    <section className="card receipt" aria-label="Approve this order">
      <h2 ref={title} tabIndex={-1}>Check, then say yes</h2>
      <p>{preview.restaurant?.name}</p>
      <ul>{preview.items.map((item) => <li key={item.dish_id}><span>{item.quantity} × {item.name}</span><span>{rupees(item.line_price)}</span></li>)}</ul>
      <Totals cart={preview} />
      <dl className="where"><div><dt>Deliver to</dt><dd>{preview.delivery_address}</dd></div><div><dt>Takes about</dt><dd>{preview.delivery_minutes} minutes</dd></div></dl>
      <div className="act">{seconds === 0 ? <><p className="problem">This preview has expired. Check the order again to continue.</p><button className="button go" disabled={busy} onClick={onReview}>Check again</button></>
        : again ? <><p className="warning" role="alert">This order is above ₹2,000. Do you really want to spend {rupees(preview.total)}?</p><button className="button go" disabled={busy} onClick={() => onApprove(true)}>Yes, spend {rupees(preview.total)}</button></>
        : <button className="button go" disabled={busy} onClick={() => (preview.needs_extra_confirmation ? setAgain(true) : onApprove(false))}>{busy ? "Placing your order…" : `Yes, order for ${rupees(preview.total)}`}</button>}
      <button className="button quiet" disabled={busy} onClick={onClose}>Go back</button></div>
      {seconds > 0 && <p className="small">Held until {indiaClock(preview.expires_at)}, for {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")} more. This is a demonstration, so you pay nothing.</p>}
    </section>
  );
}

export function Track({ order, busy, stale, onCancel, onRefresh }: { order: Order; busy: boolean; stale: boolean; onCancel: () => void; onRefresh: () => void }) {
  const reached = STEPS.findIndex(([status]) => status === order.status);
  const done = order.status === "DELIVERED";
  return (
    <section className={`card track ${reached < 0 || done ? "ended" : ""}`} aria-label="Your latest order">
      <h2 aria-live="polite">{order.status === "CANCELLED" ? "Order cancelled" : (STEPS[reached]?.[1] ?? plain(order.status))}</h2>
      <p>{order.restaurant} · {rupees(order.total)} · {indiaDayAndClock(order.placed_at)}<br />{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
      {reached >= 0 && !done && <>
        {order.minutes_until_delivery !== null && <p className="eta">About {order.minutes_until_delivery} min</p>}
        <ol>{STEPS.map(([status, label], i) => <li key={status} className={i < reached ? "past" : i === reached ? "now" : ""} aria-current={i === reached ? "step" : undefined}>{label}</li>)}</ol>
        {stale && <p className="problem">Can’t refresh right now, so this may be out of date. <button className="link" onClick={onRefresh}>Try again</button></p>}
        {order.can_cancel ? <button className="button quiet" disabled={busy} onClick={onCancel}>Cancel order</button> : <p className="small">Cooking has started, so it can’t be cancelled.</p>}
      </>}
    </section>
  );
}
