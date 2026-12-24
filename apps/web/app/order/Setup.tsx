import Link from "next/link";
import { useState, type FormEvent } from "react";
import { call } from "../api";
import { Leaf } from "../Leaf";
import { ALLERGENS, CITIES, DIETS, session, type Diet, type Rules } from "../rules";
import { Logo, plain, rupees } from "../ui";

const BUDGETS = [300, 500, 1000];

/** Asks for the rules and opens a session with them. `current` is set when someone changes their rules. */
export function Setup({ current, warning, message, wish, onReady, onBack }: {
  current: Rules | null; warning?: string; message?: string; wish: string | null; onReady: (token: string, rules: Rules) => void; onBack?: () => void;
}) {
  const [draft] = useState(() => current ?? session.get<Partial<Rules>>("draft"));
  const [diet, setDiet] = useState<Diet | undefined>(draft?.diet);
  const [allergens, setAllergens] = useState<string[]>(draft?.allergens ?? []);
  const [city, setCity] = useState<string | undefined>(current?.city);
  const [budget, setBudget] = useState(current ? String(current.budget ?? "") : "500");
  const [problem, setProblem] = useState(message ?? "");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!diet || !city) return setProblem(diet ? "Choose your city, so Genie knows which restaurants are near you." : "Choose what you eat first.");
    const rules: Rules = { diet, allergens, city, budget: budget === "" ? null : Number(budget) };
    setBusy(true);
    setProblem("");
    try {
      onReady((await call<{ token: string }>("/eval/token", null, rules)).token, rules);
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  }
  return (
    <div className="setup">
      <header><Link href="/" aria-label="Twiggy Genie, home"><Logo /></Link>{onBack && <button onClick={onBack}>Keep my current rules</button>}</header>
      <main>
        <form onSubmit={submit}>
          <h1>{current ? "Change your rules" : "Set your rules once"}</h1>
          <p>{wish ? <>Then Genie starts on “{wish}”.</> : "Genie applies them to every search, cart and order."}</p>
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
            <legend>Most you’ll pay for one order</legend>
            {BUDGETS.map((b) => <button key={b} type="button" aria-pressed={budget === String(b)} onClick={() => setBudget(String(b))}>{rupees(b)}</button>)}
            <button type="button" aria-pressed={budget === ""} onClick={() => setBudget("")}>No limit</button>
            <label className="money">₹<input type="number" inputMode="numeric" aria-label="Another amount, in rupees" placeholder="Other" min={1} max={100000} value={budget} onChange={(e) => setBudget(e.target.value)} /></label>
          </fieldset>
          {warning && <p className="warning">{warning}</p>}
          {problem && <p role="alert" className="problem">{problem}</p>}
          <button className="button go" disabled={busy}>{busy ? "Finding your restaurants…" : current ? "Save and start fresh" : "Show me the food"}</button>
        </form>
        <div className="side"><Leaf diet={diet} allergens={allergens} /></div>
      </main>
    </div>
  );
}
