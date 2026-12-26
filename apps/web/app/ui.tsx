import { picture } from "./dishes";

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
export const plain = (text: string) => text.replace(/_/g, " ").toLowerCase();

/** Genie marks important words with **stars**. Everything else stays plain text. */
export const Bold = ({ text }: { text: string }) => text.split(/\*\*(\S(?:[^*\n]*\S)?)\*\*/).map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));

export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 28 30" aria-hidden="true"><path d="M27 1C12 0 2 6 3 17c0 4 2 6 5 6C19 24 26 15 27 1z" fill="#8fcf45" /><path d="M21 7C12 11 7 16 5 23c-1 4 3 6 6 4s1-6-3-5" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" /></svg>
      Twiggy Genie
    </span>
  );
}

/** A drawing of the kind of dish. The name is always next to it, so it is decoration for screen readers. */
export function Food({ name, eager = false }: { name: string; eager?: boolean }) {
  const src = picture(name);
  return src ? <img className="food" src={src} alt="" width={200} height={206} loading={eager ? undefined : "lazy"} decoding="async" draggable={false} /> : <span className="food unknown" />;
}

const MARKS: Record<string, string> = { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" };
/** The square mark printed on food packets in India. */
export const VegMark = ({ type }: { type: string }) => <i className={`mark ${type}`} role="img" aria-label={MARKS[type] ?? type} title={MARKS[type] ?? type} />;

export function Spice({ level }: { level: number }) {
  return <span className="spice" role="img" aria-label={`Spice ${level} of 5`} title={`Spice ${level} of 5`}>{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= level ? "on" : ""} />)}</span>;
}
