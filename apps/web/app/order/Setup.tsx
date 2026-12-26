import Link from "next/link";
import { useState, type FormEvent } from "react";
import { call, logIn, saveProfile, signUp } from "../api";
import { ALLERGENS, CITIES, DEMO_PASSWORD, DEMOS, DIETS, session, type Diet, type Login, type Rules } from "../rules";
import { Table } from "../Table";
import { Logo, plain, rupees } from "../ui";

const BUDGETS = [300, 500, 1000];

type Way = "signup" | "login" | "test";

/** Signs someone up or in, or opens a test account. `current` is set when someone changes their rules or profile. */
export function Setup({ current, last, warning, message, wish, onReady, onBack, onLeave }: {
  current: Login | null; last: Rules | null; warning?: string; message?: string; wish: string | null; onReady: (login: Login) => void; onBack?: () => void; onLeave: () => void;
}) {
  const person = current?.person;
  const [chosen, setWay] = useState<Way>(() => (message || session.get("aloud") ? "login" : session.get<Way>("way") ?? "signup"));
  const way: Way | "profile" = person ? "profile" : current ? "test" : chosen;
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [address, setAddress] = useState(person?.address ?? "");
  const [key, setKey] = useState("");
  const [draft] = useState(() => last ?? session.get<Partial<Rules>>("draft"));
  const [diet, setDiet] = useState<Diet | undefined>(draft?.diet);
  const [allergens, setAllergens] = useState<string[]>(draft?.allergens ?? []);
  const [city, setCity] = useState<string | undefined>(last?.city);
  const [budget, setBudget] = useState(last ? String(last.budget ?? "") : "500");
  const [problem, setProblem] = useState(message ?? "");
  const [busy, setBusy] = useState(false);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setProblem("");
    try { await action(); } catch (error) { setProblem((error as Error).message); }
    setBusy(false);
  }
  function submit(event: FormEvent) {
    event.preventDefault();
    if (way === "login") return void run(async () => onReady(await logIn({ email, password })));
    if (!diet || !city) return setProblem(diet ? "Choose your city, so Genie knows which restaurants are near you." : "Choose what you eat first.");
    const rules: Rules = { diet, allergens, city, budget: budget === "" ? null : Number(budget) };
    void run(async () => onReady(way === "profile" ? await saveProfile(current!.token, rules, address)
      : way === "signup" ? await signUp({ name, email, password, address }, rules)
      : { token: (await call<{ token: string }>("/eval/token", null, rules)).token, rules }));
  }
  const newKey = () => run(async () => setKey((await call<{ token: string }>("/auth/token", current!.token, {})).token));
  // Leaving always works, also when the server cannot be reached.
  const leave = () => run(async () => { await call("/auth/logout", current!.token, {}).catch(() => {}); onLeave(); });
  const title = { signup: "Create your account", login: "Welcome back", test: current ? "Change your rules" : "Try it without an account", profile: "Your account" }[way];
  const go = { signup: "Create account", login: "Log in", test: current ? "Save and start fresh" : "Show me the food", profile: "Save" }[way];
  return (
    <div className="setup">
      <header><Link href="/" aria-label="Twiggy Genie, home"><Logo /></Link><Link href="/">Home</Link>{onBack && <button onClick={onBack}>Back to the food</button>}</header>
      <main>
        <form onSubmit={submit}>
          {!current && <div className="ways" role="group" aria-label="How to start">
            {([["signup", "Create account"], ["login", "Log in"], ["test", "Try without an account"]] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={way === id} onClick={() => { setWay(id); setProblem(""); }}>{label}</button>)}
          </div>}
          <h1>{title}</h1>
          <p>{way === "login" ? "Your rules, cart and orders are saved with your account." : wish ? <>Set your rules, then Genie starts on “{wish}”.</> : "Genie applies your rules to every search, cart and order."}</p>
          {!current && way !== "test" && <div className="demos" role="group" aria-label="Use a demo account">
            <p>Just looking? Use a demo account. Others share it too.</p>
            {DEMOS.map(([label, demo]) => <button key={demo} type="button" disabled={busy} onClick={() => run(async () => onReady(await logIn({ email: demo, password: DEMO_PASSWORD })))}>{label}</button>)}
          </div>}
          {way !== "test" && <div className="fields">
            {way === "signup" && <label className="wide">Name<input required maxLength={80} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></label>}
            {way !== "profile" && <>
              <label>Email<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
              <label>Password<input required type="password" minLength={way === "signup" ? 8 : 1} maxLength={128} autoComplete={way === "signup" ? "new-password" : "current-password"} placeholder={way === "signup" ? "At least 8 characters" : ""} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
            </>}
            {way !== "login" && <label className="wide">Delivery address<input required minLength={5} maxLength={200} autoComplete="street-address" placeholder="House, street, area" value={address} onChange={(e) => setAddress(e.target.value)} /></label>}
          </div>}
          {way !== "login" && <>
          <fieldset className="choices">
            <legend>What do you eat?</legend>
            {DIETS.map(([value, label, note]) => <label key={value}><input type="radio" name="diet" value={value} checked={diet === value} onChange={() => setDiet(value)} /><strong>{label}</strong><span>{note}</span></label>)}
          </fieldset>
          <fieldset className="pills">
            <legend>Keep these out <span>optional</span></legend>
            {ALLERGENS.map((a) => <label key={a} className="no"><input type="checkbox" checked={allergens.includes(a)} onChange={(e) => setAllergens(e.target.checked ? [...allergens, a] : allergens.filter((x) => x !== a))} /><span>{plain(a)}</span></label>)}
            <p>Genie can only check allergens that the restaurant lists. If a trace could harm you, ask the restaurant.</p>
          </fieldset>
          <fieldset className="pills">
            <legend>Where should it go?</legend>
            {CITIES.map((c) => <label key={c}><input type="radio" name="city" checked={city === c} onChange={() => setCity(c)} /><span>{c}</span></label>)}
          </fieldset>
          <fieldset className="pills">
            <legend>{way === "test" ? "Most you’ll pay for one order" : "Your usual budget for one order"}</legend>
            {BUDGETS.map((b) => <button key={b} type="button" aria-pressed={budget === String(b)} onClick={() => setBudget(String(b))}>{rupees(b)}</button>)}
            <button type="button" aria-pressed={budget === ""} onClick={() => setBudget("")}>No limit</button>
            <label className="money">₹<input type="number" inputMode="numeric" aria-label="Another amount, in rupees" placeholder="Other" min={1} max={100000} value={budget} onChange={(e) => setBudget(e.target.value)} /></label>
          </fieldset>
          </>}
          {warning && <p className="warning">{warning}</p>}
          {problem && <p role="alert" className="problem">{problem}</p>}
          <button className="button go" disabled={busy}>{busy ? "One moment…" : go}</button>
          {person && <section className="connect">
            <h2>Connect an AI app</h2>
            <p>Signed in as {person.email}. An AI app that supports MCP can order for you with a token. Treat it like a password.</p>
            {key ? <><p>Copy it now, it is shown only once. Send it as a bearer token to <strong>/mcp</strong> on the API server.</p><code>{key}</code></> : <button type="button" className="button quiet" disabled={busy} onClick={newKey}>Create a token</button>}
            <button type="button" className="button quiet" disabled={busy} onClick={leave}>Log out</button>
          </section>}
        </form>
        <Table diet={diet} allergens={allergens} />
      </main>
    </div>
  );
}
