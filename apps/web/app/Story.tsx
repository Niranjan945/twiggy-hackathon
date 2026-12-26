"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { session } from "./rules";
import { play, type Stage } from "./scene";
import { Logo } from "./ui";

const SAID = ["“Something spicy under ₹300”", "“Kuch meetha dikhao”", "“My usual, please”"];
/** What floats past while Genie reads a dish, and what Genie reads there. The order is the order of the falling column. */
const READS = [["paneer", "Dairy", "if the dish lists it"], ["chilli", "Spice", "from 1 to 5"], ["cashew", "Tree nuts", "if the dish lists them"], ["mint", "Veg, egg or non-veg", "by the mark on the dish"], ["anise", "Price", "to the last rupee"], ["onion", "Jain-friendly", "or not"], ["lime", "Minutes", "to your door"], ["cardamom", "Open", "right now"]] as const;

/** One biryani, from the spoon to the plate. Scrolling moves it, and the camera around it. */
export function Story() {
  const router = useRouter();
  const story = useRef<HTMLElement>(null);
  const stage = useRef<Stage | null>(null);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)");
    const begin = () => { stage.current?.stop(); stage.current = still.matches ? null : play(story.current!, READS.map(([name]) => name)); };
    begin();
    still.addEventListener("change", begin);
    return () => { still.removeEventListener("change", begin); stage.current?.stop(); };
  }, []);
  /** Saved for this tab, never put in the address: a link from elsewhere must not be able to send Genie a message. */
  const go = (way: "signup" | "login" | "test", wish = "") => {
    session.set("way", way);
    if (wish) session.set("wish", wish);
    setLeaving(true);
    setTimeout(() => router.push("/order"), stage.current ? 420 : 0);
  };
  const submit = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); go("signup", String(new FormData(e.currentTarget).get("wish")).trim()); };
  return (
    <main className={`story ${leaving ? "leaving" : ""}`} ref={story}>
      <div className="stage" data-scene="0">
        <canvas aria-hidden="true" />
        <p className="sign" lang="hi" aria-hidden="true">भूख लगी?</p>
        <header><Logo /><button onClick={() => go("signup")}>Order now</button></header>

        <section className="scene hero"><h1>Order food by just saying it.</h1><p>Genie knows 3,000 dishes, your diet and your budget. It finds the food. You say yes.</p><img src="/story/spoon/00.webp" alt="" className="still" /><i className="more" aria-hidden="true">Scroll</i></section>
        <section className="scene said"><h2>Say it your way.</h2><ul>{SAID.map((line) => <li key={line}>{line}</li>)}</ul><p>Type it or say it out loud. English, Hindi, or a bit of both.</p></section>
        <section className="scene reads"><h2>Genie reads every dish.</h2><p>So you don’t have to open 120 menus.</p><ul>{READS.map(([name, title, text]) => <li key={name} className="callout"><strong>{title}</strong>{text}</li>)}</ul></section>
        <section className="scene no"><h2>Said no to peanut?</h2><p>Dishes that list it don’t get in. Not in your results, not in your cart, not in your order.</p><p className="fine">Genie checks what restaurants list. If a trace could harm you, ask the restaurant.</p></section>
        <section className="scene ask" onFocus={() => stage.current?.end()}>
          <h2>Wanna order something?</h2>
          <form onSubmit={submit}><input name="wish" aria-label="What do you feel like eating?" placeholder="Paneer biryani, not too spicy" maxLength={200} autoComplete="off" /><button>Ask Genie</button></form>
          <p><button onClick={() => go("signup")}>Create account</button><button onClick={() => go("login")}>Log in</button><button onClick={() => go("test")}>Just look around</button></p>
          <img src="/story/plate/21.webp" alt="" className="still" loading="lazy" />
        </section>
      </div>
      <i className="curtain" aria-hidden="true" />
    </main>
  );
}
