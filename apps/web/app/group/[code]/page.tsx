"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { call, RequestError, type Cart, type Group, type Invite, type Menu } from "../../api";
import { DishCard } from "../../order/Food";
import { ALLERGENS, DIETS, session, type Diet, type Login } from "../../rules";
import { Logo, plain, rupees } from "../../ui";
import "../../order/order.css";
import "../group.css";

const REFRESH_MS = 4_000;

/** Friends choose dishes here, each checked against their own rules. Only the person who started it can order. */
export default function GroupPage() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const path = `/groups/${encodeURIComponent(code)}`;
  const [login, setLogin] = useState<Login | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [group, setGroup] = useState<Group | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [problem, setProblem] = useState("");
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  // An answer that was already on its way must not undo a newer change.
  const newest = useRef(0);

  const enter = useCallback(async (next: Login) => {
    setLogin(next);
    const [seen, dishes] = await Promise.all([call<Group>(path, next.token), call<Menu>(`${path}/menu`, next.token)]);
    setGroup(seen);
    setMenu(dishes);
  }, [path]);
  useEffect(() => {
    const saved = session.get<Login>("login");
    call<Invite>(`${path}/invite`, null).then(async (found) => {
      setInvite(found);
      if (saved) {
        setLogin(saved);
        await enter(saved).catch((error: unknown) => {
          if (!(error instanceof RequestError)) throw error;
          if (error.status === 401) { session.set("login", null); setLogin(null); } else if (error.code !== "group_not_joined") throw error;
        });
      }
      setAsking(true);
    }).catch((error: Error) => setProblem(error.message));
  }, [path, enter]);

  const token = login?.token;
  const joined = group !== null;
  const open = group?.open ?? false;
  useEffect(() => {
    if (!joined || !open || !token) return;
    const timer = setInterval(() => {
      const mine = newest.current;
      call<Group>(path, token).then((next) => { setLost(false); if (mine === newest.current) setGroup(next); }).catch(() => setLost(true));
    }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [joined, open, token, path]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    newest.current++;
    try { await action(); } catch (error) { setProblem((error as Error).message); } finally { newest.current++; setBusy(false); }
  }
  const join = (name: string, guest: { diet: Diet; allergens: string[] } | null) => run(async () => {
    let me = login;
    if (!me) {
      const rules = { ...guest!, city: invite!.city, budget: null };
      me = { token: (await call<{ token: string }>("/eval/token", null, rules)).token, rules };
      session.set("login", me);
      session.set("chat", null);
    }
    await call(`${path}/join`, me.token, { name });
    await enter(me);
  });
  const choose = (dish_id: string, quantity: number) => run(async () => setGroup(await call<Group>(`${path}/picks`, token!, { dish_id, quantity })));
  const checkout = () => run(async () => { await call<Cart>(`${path}/checkout`, token!, {}); session.set("group", null); router.push("/order"); });
  const share = async () => {
    const url = location.href;
    try {
      if (navigator.share) await navigator.share({ title: `Order with me from ${invite!.restaurant}`, url });
      else { await navigator.clipboard.writeText(url); setNote("Link copied. Send it to your friends."); }
    } catch (error) { if ((error as Error).name !== "AbortError") setNote("Copy the address of this page and send it to your friends."); }
  };

  const mine = group?.people.find((p) => p.is_you);
  return (
    <div className="party">
      <header><Link href="/" aria-label="Twiggy Genie, home"><Logo /></Link>{login && <Link href="/order">Back to my own order</Link>}</header>
      <main>
        {!invite && !problem && <p>Opening the group order…</p>}
        {!invite && problem && <section className="hello"><h1>This link doesn’t work</h1><p role="alert">{problem}</p><Link className="button go" href="/order">Order for yourself</Link></section>}
        {invite && !group && !asking && !problem && <p>Opening the group order…</p>}
        {invite && !group && (asking || problem) && (invite.open
          ? <Join invite={invite} login={login} busy={busy} problem={problem} onJoin={join} />
          : <section className="hello"><h1>This group order is closed</h1><p>{invite.host} is no longer collecting dishes from {invite.restaurant}.</p><Link className="button go" href="/order">Order for yourself</Link></section>)}
        {invite && group && <div className="table">
          <section className="picking" aria-label="Menu">
            <h1>{group.you_are_host ? `Order together from ${invite.restaurant}` : `${invite.host} orders from ${invite.restaurant}`}</h1>
            {open ? <p>Choose what you want. {group.you_are_host ? "When everyone is done, put it all in your cart." : `${invite.host} orders and pays for everyone.`}</p>
              : <p className="note stop">This group order is closed. {group.you_are_host ? "" : `${invite.host} takes it from here.`}</p>}
            {menu && menu.hidden_for_diet_or_allergens > 0 && <p className="note">{menu.hidden_for_diet_or_allergens} {menu.hidden_for_diet_or_allergens === 1 ? "dish is" : "dishes are"} left out because of the rules in this group.</p>}
            {open && <ul className="dishes">{[...(menu?.dishes ?? [])].sort((a, b) => b.rating - a.rating).map((d) => <DishCard key={d.dish_id} dish={d} busy={busy} quantity={mine?.items.find((i) => i.dish_id === d.dish_id)?.quantity ?? 0} onChoose={(dish, n) => void choose(dish.dish_id, n)} />)}</ul>}
          </section>
          <aside className="card" aria-label="Everyone’s dishes">
            <h2>Everyone’s dishes</h2>
            {open && <button className="button quiet" onClick={() => void share()}>Invite a friend</button>}
            {note && <p className="small" role="status">{note}</p>}
            <ul className="people">{group.people.map((p, i) => <li key={i}>
              <h3>{p.name}{p.is_you && " (you)"}<span>{rupees(p.subtotal)}</span></h3>
              <p>{p.items.length > 0 ? p.items.map((d) => `${d.quantity} × ${d.name}`).join(", ") : "Still choosing"}</p>
            </li>)}</ul>
            <dl className="totals"><div className="sum"><dt>Dishes together</dt><dd>{rupees(group.subtotal)}</dd></div></dl>
            {problem && <p className="problem" role="alert">{problem}</p>}
            {lost && open && <p className="problem">No connection, so this may be out of date.</p>}
            {group.you_are_host && open && <><button className="button go" disabled={busy || group.subtotal === 0} onClick={() => void checkout()}>Put it all in my cart</button>
              <p className="small">This replaces what is in your cart and closes the group. Nothing is ordered until you say yes.</p></>}
            {group.you_are_host && !open && <Link className="button go" href="/order">Go to my cart</Link>}
          </aside>
        </div>}
      </main>
    </div>
  );
}

function Join({ invite, login, busy, problem, onJoin }: { invite: Invite; login: Login | null; busy: boolean; problem: string; onJoin: (name: string, guest: { diet: Diet; allergens: string[] } | null) => void }) {
  const [name, setName] = useState(login?.person?.name.slice(0, 40) ?? "");
  const [diet, setDiet] = useState<Diet>();
  const [allergens, setAllergens] = useState<string[]>([]);
  const [missing, setMissing] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!login && !diet) return setMissing("Choose what you eat first.");
    setMissing("");
    onJoin(name, login ? null : { diet: diet!, allergens });
  };
  return (
    <section className="hello setup">
      <form onSubmit={submit}>
        <h1>{invite.host} invites you to eat together</h1>
        <p>Pick your dishes from {invite.restaurant} in {invite.city}. {invite.host} orders for everyone.</p>
        <div className="fields"><label className="wide">Your name<input value={name} required maxLength={40} autoComplete="given-name" onChange={(e) => setName(e.target.value)} /></label></div>
        {!login && <>
          <fieldset><legend>What do you eat?</legend><div className="choices">{DIETS.map(([id, label, text]) => <label key={id}><input type="radio" name="diet" checked={diet === id} onChange={() => setDiet(id)} /><strong>{label}</strong><span>{text}</span></label>)}</div></fieldset>
          <fieldset className="pills"><legend>Anything to avoid? <span>Optional</span></legend>{ALLERGENS.map((a) => <label key={a} className="no"><input type="checkbox" checked={allergens.includes(a)} onChange={() => setAllergens(allergens.includes(a) ? allergens.filter((x) => x !== a) : [...allergens, a])} /><span>{plain(a)}</span></label>)}</fieldset>
        </>}
        {(missing || problem) && <p className="problem" role="alert">{missing || problem}</p>}
        <button className="button go" disabled={busy}>{busy ? "Joining…" : "Join the order"}</button>
      </form>
    </section>
  );
}
