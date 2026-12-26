import { picture } from "./dishes";

export const rupees = (amount: number) => `₹${amount.toLocaleString("en-IN")}`;
export const plain = (text: string) => text.replace(/_/g, " ").toLowerCase();

/** Genie marks important words with **stars**. Everything else stays plain text. */
export const Bold = ({ text }: { text: string }) => text.split(/\*\*(\S(?:[^*\n]*\S)?)\*\*/).map((part, i) => (i % 2 === 1 ? <strong key={i}>{part}</strong> : part));

export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="#cf1259" /><path d="M5 20c0-7 5-11 11-11s11 4 11 11z" fill="#ffb60a" /><path d="M16 9c-1-4 2-6 6-6 0 4-2 6-6 6z" fill="#8fcf45" /><path d="M4 21h24c-1 4-6 7-12 7S5 25 4 21z" fill="#fff4dc" /></svg>
      Twiggy Genie
    </span>
  );
}

/** A photo of the kind of dish. The name is always next to it, so it is decoration for screen readers. */
export function Food({ name, small = false }: { name: string; small?: boolean }) {
  const src = picture(name, small);
  return src ? <img className="food" src={src} alt="" width={small ? 176 : 640} height={small ? 176 : 512} loading="lazy" decoding="async" draggable={false} /> : <span className="food" />;
}

const MARKS: Record<string, string> = { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" };
/** The square mark printed on food packets in India. */
export const VegMark = ({ type }: { type: string }) => <i className={`mark ${type}`} role="img" aria-label={MARKS[type] ?? type} title={MARKS[type] ?? type} />;

export function Spice({ level }: { level: number }) {
  return <span className="spice" role="img" aria-label={`Spice ${level} of 5`} title={`Spice ${level} of 5`}>{[1, 2, 3, 4, 5].map((n) => <i key={n} className={n <= level ? "on" : ""} />)}</span>;
}
