import Link from "next/link";
import { Cuisines, Hero } from "./Hero";
import { Food, Logo, VegMark } from "./ui";
import "./landing.css";

const TOOLS = [
  ["search_restaurants", "Find open restaurants and dishes that fit the person’s rules"], ["get_menu", "Read one menu, without the dishes they can’t have"],
  ["add_to_cart", "Add, change or remove a dish"], ["view_cart", "See the exact total against the budget"],
  ["preview_order", "Hold the order for ten minutes, so it can be checked"], ["place_order", "Order it, once the person has approved that preview"],
  ["track_order", "Follow it from the kitchen to the door"], ["cancel_order", "Stop it, until cooking starts"],
];

export default function Landing() {
  return (
    <div className="landing">
      <header className="top">
        <Logo />
        <nav aria-label="Main"><a href="#how">How it works</a><a href="#cuisines">Cuisines</a><a href="#apps">For AI apps</a></nav>
        <Link className="button" href="/order">Start an order</Link>
      </header>
      <main>
        <Hero />

        <section id="how" className="how">
          <h2>You ask. Genie checks. You decide.</h2>
          <ol>
            <li>
              <div className="shot" aria-hidden="true"><p className="bubble you">Biryani for two, no nuts, under ₹600</p><p className="bubble">Two that fit. Shall I add one?</p></div>
              <h3>Ask in your own words</h3><p>A craving, a cuisine, a spice level or a price. Change your mind halfway and just say so.</p>
            </li>
            <li>
              <div className="shot" aria-hidden="true"><ul className="checks">
                <li><Food name="Egg Biryani" /><span><VegMark type="egg" />Egg Biryani</span><b>Fits</b></li>
                <li className="out"><Food name="Paneer Biryani" /><span><VegMark type="veg" />Paneer Biryani</span><b>Tree nut</b></li>
                <li><Food name="Mutton Biryani" /><span><VegMark type="nonveg" />Mutton Biryani</span><b>Fits</b></li>
              </ul></div>
              <h3>The server checks, not the AI</h3><p>Every dish is compared with your diet, listed allergens and budget before it can enter your cart, and again before the order.</p>
            </li>
            <li>
              <div className="shot" aria-hidden="true"><div className="slip"><p><span>2 × Egg Biryani</span><span>₹520</span></p><p><span>Total</span><strong>₹520</strong></p><b>Yes, place this order</b></div></div>
              <h3>Nothing moves without your yes</h3><p>You see the dishes, the total and the address first. Above ₹2,000, Genie asks a second time.</p>
            </li>
          </ol>
          <p className="small">The orders shown here are examples.</p>
        </section>

        <section id="cuisines" className="menu">
          <div><h2>What sounds good?</h2><p>3,000 dishes from 120 restaurants in Bengaluru, Chennai, Delhi, Hyderabad, Mumbai and Pune.</p></div>
          <Cuisines />
        </section>

        <section id="apps" className="apps">
          <div>
            <h2>Bring your own assistant.</h2>
            <p>Twiggy Genie is also an MCP server. Connect an AI app you already use and it gets these eight tools, with the same checks as this website.</p>
            <p>Every order needs an approved preview with the exact total. Approval works once, for that preview only.</p>
          </div>
          <dl>{TOOLS.map(([name, text]) => <div key={name}><dt><code>{name}</code></dt><dd>{text}</dd></div>)}</dl>
        </section>
      </main>
      <footer>
        <div><h2>Hungry?</h2><Link className="button go" href="/order">Start an order</Link></div>
        <p><Logo /></p>
        <p>Built for the India AI Open. This is a demonstration: restaurants, dishes and ratings come from the contest dataset, food pictures are drawings, and no real food is delivered. Allergen checks use what restaurants list, so an unlisted allergen can’t be caught.</p>
      </footer>
    </div>
  );
}
