"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent, type PointerEvent } from "react";
import { Chilli, Logo, Plate } from "./art";
import { Dabba } from "./Dabba";
import "./landing.css";

const WISHES = ["Something spicy under ₹300", "A light Jain lunch", "Chicken biryani for two", "A dessert under ₹150"];
const wishLink = (wish: string) => `/order?wish=${encodeURIComponent(wish)}`;

/** The scroll story. Each part shows one tier of the dabba. */
const STORY = [
  { tier: 1, title: "It never forgets what you can’t eat.", text: "Tell Genie once: Jain, no peanuts, no dairy. Dishes that list your allergens, or break your diet, can’t get into your cart. The server checks it, not just the AI." },
  { tier: 2, title: "₹400 means ₹400.", text: "Your budget covers the whole bill. Genie looks for the best-rated food inside it, and never quietly goes over." },
];

const CUISINES = [
  ["Biryani", "Slow, layered, worth it"], ["South Indian", "Crisp dosas, soft idlis"], ["Street Food", "Pav, puri, repeat"], ["North Indian", "Butter on butter"],
  ["Chinese", "Wok-tossed, desi style"], ["Seafood", "Prawns, crab, fish fry"], ["Healthy", "Good, and good for you"], ["Desserts", "There is always room"],
];

const HEAT = [
  { name: "Cool as raita", wish: "Something mild, not spicy at all", note: "For delicate days.", colour: "#bfe3a5" },
  { name: "A gentle hello", wish: "Something with just a little spice", note: "You’ll notice it. You’ll like it.", colour: "#ffd84d" },
  { name: "Properly warm", wish: "Something medium spicy", note: "The way it was meant to be.", colour: "#ffab2e" },
  { name: "Bring a lassi", wish: "Something spicy", note: "Forehead starts to shine.", colour: "#ff7a2f" },
  { name: "Genie, help!", wish: "The spiciest thing you have", note: "You were warned.", colour: "#ff5136" },
];

const TOOLS = [
  ["search_restaurants", "Finds open kitchens in your city with food you can eat.", "#f2a900"], ["get_menu", "Reads one restaurant’s menu, minus what isn’t safe for you.", "#d7261b"],
  ["add_to_cart", "Adds a dish, changes how many, or takes it out.", "#6f9f2e"], ["view_cart", "Shows the exact total against your budget.", "#8a3b12"],
  ["preview_order", "Freezes the order for ten minutes so you can check it.", "#e8772e"], ["place_order", "Orders it, only after you approve that exact preview.", "#7a1140"],
  ["track_order", "Follows your food from kitchen to door.", "#c9a26a"], ["cancel_order", "Changes your mind, until cooking starts.", "#2b0a1f"],
];

/** Tilts a card towards the pointer. */
const tilt = (e: PointerEvent<HTMLElement>) => {
  const box = e.currentTarget.getBoundingClientRect();
  e.currentTarget.style.setProperty("--ry", `${((e.clientX - box.left) / box.width - 0.5) * 22}deg`);
  e.currentTarget.style.setProperty("--rx", `${((e.clientY - box.top) / box.height - 0.5) * -22}deg`);
};
const level = (e: PointerEvent<HTMLElement>) => { e.currentTarget.style.removeProperty("--rx"); e.currentTarget.style.removeProperty("--ry"); };

export default function Landing() {
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [peek, setPeek] = useState(-1);
  const [said, setSaid] = useState(false);
  const [heat, setHeat] = useState(2);
  const [tool, setTool] = useState(4);
  const panels = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    const watch = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { setStep(Number((e.target as HTMLElement).dataset.step)); setPeek(-1); }
    }, { rootMargin: matchMedia("(max-width: 800px)").matches ? "-72% 0px -28% 0px" : "-50% 0px -50% 0px" }); // On a phone the dabba covers the top half.
    for (const p of panels.current) if (p) watch.observe(p);
    return () => watch.disconnect();
  }, []);

  const wish = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get("wish")).trim();
    router.push(text ? wishLink(text) : "/order");
  };
  const panel = (i: number) => ({ "data-step": i, ref: (el: HTMLElement | null) => { panels.current[i] = el; } });
  const tier = step === 0 ? peek : (STORY[step - 1]?.tier ?? -1);

  return (
    <div className="landing">
      <main>
        <div className={`stage s${step}`}>
          <header className="top">
            <Logo />
            <nav aria-label="Main"><a href="#counter">The counter</a><a href="#heat">Pick your heat</a><a href="#tools">For AI apps</a><Link className="pill" href="/order">Start ordering</Link></nav>
          </header>
          <div className="pin"><Dabba tier={tier} sealed={step === 3 && said} hop={said ? 1 : 0} onTap={() => step === 0 && setPeek((p) => (p === 0 ? -1 : p === -1 ? 2 : p - 1))} /></div>
          <div className="panels">
            <section {...panel(0)} className="hero">
              <h1>Open the dabba. Make a wish.</h1>
              <p>Say what you feel like eating, the way you’d tell a friend. Genie finds it, and orders only when you say yes.</p>
              <form className="wish" onSubmit={wish}>
                <input name="wish" aria-label="What do you feel like eating?" placeholder="I feel like something…" maxLength={200} autoComplete="off" />
                <button>Wish</button>
              </form>
              <ul className="chips">{WISHES.map((w) => <li key={w}><Link href={wishLink(w)}>{w}</Link></li>)}</ul>
            </section>
            {STORY.map((s, i) => <section key={s.title} {...panel(i + 1)}><h2>{s.title}</h2><p>{s.text}</p></section>)}
            <section {...panel(3)}>
              <h2>{said ? "Packed. That’s how it works." : "Nothing moves until you say yes."}</h2>
              <p>{said ? "One yes, one order. Pressing twice can’t order twice." : "You see the dishes, the total and the address first. No yes, no order. Above ₹2,000, Genie asks again."}</p>
              <button className="big" onClick={() => setSaid(!said)}>{said ? "Open it again" : "Go on, say yes"}</button>
            </section>
          </div>
        </div>

        <section id="counter" className="counter">
          <div className="head"><h2>What’s on the counter?</h2><p>3,000 dishes from 120 restaurants in Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune.</p></div>
          <ul>{CUISINES.map(([name, line]) => (
            <li key={name}><Link href={wishLink(`The best ${name.toLowerCase().replace("indian", "Indian").replace("chinese", "Chinese")} food near me`)} onPointerMove={tilt} onPointerLeave={level}>
              <Plate name={name} /><strong>{name}</strong><span>{line}</span>
            </Link></li>
          ))}</ul>
        </section>

        <section id="heat" className="heat" style={{ background: HEAT[heat].colour }}>
          <div>
            <h2>{HEAT[heat].name}</h2>
            <p>{HEAT[heat].note}</p>
            <Link className="big" href={wishLink(HEAT[heat].wish)}>Wish for this</Link>
          </div>
          <fieldset>
            <legend>How hot do you want it?</legend>
            {HEAT.map((h, i) => (
              <label key={h.name} className={i <= heat ? "on" : ""}>
                <input type="radio" name="heat" checked={i === heat} onChange={() => setHeat(i)} aria-label={h.name} /><Chilli />
              </label>
            ))}
          </fieldset>
        </section>

        <section id="tools" className="tools">
          <div className="masala" role="group" aria-label="The eight tools">
            {TOOLS.map(([name, , colour], i) => (
              <button key={name} aria-label={name} aria-pressed={i === tool} onClick={() => setTool(i)} onPointerEnter={(e) => e.pointerType === "mouse" && setTool(i)}
                style={{ "--a": `${i * 45}deg`, "--spice": colour } as React.CSSProperties}><i /></button>
            ))}
            <span aria-hidden="true">8 tools</span>
          </div>
          <div>
            <h2>Already have an AI you like?</h2>
            <p>Genie’s kitchen speaks MCP, so your own assistant can order here too. It gets eight tools, like the tins in a masala box, and the same rules as everyone else.</p>
            <div className="tin" aria-live="polite"><code>{TOOLS[tool][0]}</code><p>{TOOLS[tool][1]}</p></div>
          </div>
        </section>

        <section className="last">
          <h2>Hungry yet?</h2>
          <p>Tell Genie your city, your diet and your limit. Then wish away.</p>
          <Link className="big" href="/order">Start ordering</Link>
        </section>
      </main>
      <footer><Logo /><p>Built for the India AI Open. This is a demonstration: restaurants and dishes come from the contest dataset, and no real food is delivered.</p></footer>
    </div>
  );
}
