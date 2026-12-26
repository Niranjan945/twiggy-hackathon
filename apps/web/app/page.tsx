import Link from "next/link";
import { Story } from "./Story";
import { Logo } from "./ui";
import "./landing.css";

export default function Landing() {
  return (
    <div className="landing">
      <Story />
      <footer>
        <Logo />
        <p>Already use an AI assistant? Twiggy Genie is also an MCP server, so any app that supports MCP can order here, with the same checks and the same “yes” from you.</p>
        <p>Built for the India AI Open. This is a demonstration: restaurants, dishes and ratings come from the contest dataset, and no real food is delivered. Allergen checks use what restaurants list, so an unlisted allergen can’t be caught.</p>
        <p><Link href="/credits">Photo credits</Link></p>
      </footer>
    </div>
  );
}
