"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent } from "react";
import { Leaf } from "./Leaf";
import { conflict, DIETS, LEAF, session, type Diet } from "./rules";
import { Food } from "./ui";
import { COVER, CUISINES } from "./dishes";

/** Saved for this tab, never put in the address: a link from elsewhere must not be able to send Genie a message. */
function useWish() {
  const router = useRouter();
  return (text: string) => { if (text) session.set("wish", text); router.push("/order"); };
}

const TRY = ["No peanut", "No dairy", "No gluten", "No egg", "No shellfish"];

export function Hero() {
  const wish = useWish();
  const [diet, setDiet] = useState<Diet>("nonveg");
  const [allergens, setAllergens] = useState<string[]>([]);
  useEffect(() => { session.set("draft", { diet, allergens }); }, [diet, allergens]);
  const left = LEAF.filter((d) => !conflict(d, diet, allergens)).length;
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); wish(String(new FormData(e.currentTarget).get("wish")).trim()); };
  return (
    <section className="hero">
      <div className="pitch">
        <h1>Food that follows your rules.</h1>
        <p>Say what you feel like eating. Genie looks only at dishes that fit your diet, allergies and budget, and orders nothing until you say yes.</p>
        <form className="wish" onSubmit={submit}>
          <input name="wish" aria-label="What do you feel like eating?" placeholder="Something spicy under ₹300" maxLength={200} autoComplete="off" />
          <button>Ask Genie</button>
        </form>
        <p className="or">or <Link href="/order">browse restaurants yourself</Link></p>
      </div>
      <Leaf diet={diet} allergens={allergens} />
      <div className="try" role="group" aria-label="Try your rules on the leaf">
        <p aria-live="polite"><strong>{left} of {LEAF.length}</strong> dishes fit these rules</p>
        <div className="chips">
          {DIETS.map(([value, label]) => <button key={value} aria-pressed={diet === value} onClick={() => setDiet(value)}>{label}</button>)}
          <i aria-hidden="true" />
          {TRY.map((label) => { const a = label.slice(3); const on = allergens.includes(a); return <button key={a} className="no" aria-pressed={on} onClick={() => setAllergens(on ? allergens.filter((x) => x !== a) : [...allergens, a])}>{label}</button>; })}
        </div>
      </div>
    </section>
  );
}

export function Cuisines() {
  const wish = useWish();
  return <ul className="cuisines">{CUISINES.map((name) => <li key={name}><button onClick={() => { session.set("browse", name); wish(""); }}><Food name={COVER[name]!} /><strong>{name}</strong></button></li>)}</ul>;
}
