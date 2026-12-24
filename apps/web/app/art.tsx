// Drawings of food, seen from above. They show the kind of dish, not a photo of what arrives.
import type { ReactNode } from "react";

type Kind = "dosa" | "rice" | "curry" | "bread" | "noodles" | "salad" | "sweet" | "snack" | "seafood" | "thali";

const KINDS: [RegExp, Kind][] = [
  [/thali/i, "thali"], [/fish|crab|prawn|seafood/i, "seafood"], [/noodle|chinese|manchurian|schezwan|kung pao/i, "noodles"],
  [/biryani|rice|khichdi|upma/i, "rice"], [/dosa|idli|vada\b(?! pav)|south indian/i, "dosa"],
  [/salad|sprout|grilled|healthy|quinoa/i, "salad"], [/rasmalai|jamun|brownie|custard|chikki|dessert/i, "sweet"],
  [/bhature|paratha/i, "bread"], [/pav|puri|dabeli|roll|street/i, "snack"],
];
const kindOf = (name: string): Kind => KINDS.find(([pattern]) => pattern.test(name))?.[1] ?? "curry";

const ring = (count: number, radius: number, draw: (x: number, y: number, i: number) => ReactNode, turn = 0) =>
  Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 + turn;
    return draw(+(50 + Math.cos(a) * radius).toFixed(2), +(50 + Math.sin(a) * radius).toFixed(2), i);
  });
const leaf = (x: number, y: number, turn: number, size = 1) => <path key={`l${x}${y}`} d="M0-6C5-3 5 3 0 6-5 3-5-3 0-6z" fill="#3c9a3a" stroke="#22702a" strokeWidth=".7" transform={`translate(${x} ${y}) rotate(${turn}) scale(${size})`} />;
const grains = (count: number, spread: number, colours: string[]) => Array.from({ length: count }, (_, i) => {
  const r = Math.sqrt((i + 0.5) / count) * spread;
  const a = i * 2.39996;
  return <rect key={i} x="-3.2" y="-1" width="6.4" height="2" rx="1" fill={colours[i % colours.length]} transform={`translate(${(50 + Math.cos(a) * r).toFixed(1)} ${(50 + Math.sin(a) * r).toFixed(1)}) rotate(${(i * 67) % 180})`} />;
});
const bowl = (inside: string) => <><circle cx="50" cy="50" r="33" fill="#d9d4ce" /><circle cx="50" cy="50" r="30" fill={inside} /></>;

const FOOD: Record<Kind, ReactNode> = {
  dosa: <>
    <path d="M17 62C24 34 58 20 85 33c2 5-1 10-5 12C60 46 40 56 27 71c-6 1-10-3-10-9z" fill="#e39a35" /><path d="M20 60C30 38 58 26 82 35" fill="none" stroke="#f8c878" strokeWidth="5" strokeLinecap="round" />
    <path d="M34 59l5 5M46 50l5 5M59 44l4 5" stroke="#b9661a" strokeWidth="2" strokeLinecap="round" />
    <circle cx="66" cy="66" r="11" fill="#f4f1ea" /><circle cx="66" cy="66" r="8.5" fill="#fffdf4" />{leaf(66, 65, 40, 0.55)}
    <circle cx="44" cy="77" r="9" fill="#f4f1ea" /><circle cx="44" cy="77" r="7" fill="#d9481c" />
  </>,
  rice: <>{bowl("#eaa52e")}{grains(110, 28, ["#fff6dc", "#ffe7a6", "#fff6dc", "#ffc23c", "#f08a1f"])}
    {ring(5, 15, (x, y, i) => <path key={i} d={`M${x - 5} ${y}a5 5 0 1 1 5 5`} fill="none" stroke="#8a3b12" strokeWidth="2" strokeLinecap="round" />)}{leaf(47, 47, 30, 1.1)}{leaf(56, 52, 100, 0.9)}</>,
  curry: <>{bowl("#df4d14")}<circle cx="44" cy="42" r="16" fill="#f0762c" opacity=".6" />
    <path d="M50 50c4-5 11 0 8 7s-17 7-19-3 9-20 21-15 14 22 6 29" fill="none" stroke="#fff3dc" strokeWidth="2.4" strokeLinecap="round" />
    {ring(6, 18, (x, y, i) => <rect key={i} x={x - 5} y={y - 5} width="10" height="10" rx="2.4" fill="#fff0cf" stroke="#ecc98d" transform={`rotate(${i * 25} ${x} ${y})`} />, 0.4)}{leaf(50, 51, 60)}</>,
  bread: <><circle cx="42" cy="44" r="25" fill="#e8ab4f" /><circle cx="42" cy="44" r="21" fill="#f5c878" />{[[34, 38, 4], [48, 34, 3], [50, 50, 4.5], [36, 54, 3]].map(([x, y, r]) => <circle key={x} cx={x} cy={y} r={r} fill="#c9792a" opacity=".75" />)}
    <circle cx="68" cy="66" r="16" fill="#d9d4ce" /><circle cx="68" cy="66" r="13.5" fill="#a5521d" />{[[64, 62], [72, 63], [67, 71]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="3.4" fill="#e6b265" />)}{leaf(70, 67, 30, 0.6)}</>,
  noodles: <>{bowl("#8e2f14")}{ring(9, 11, (x, y, i) => <path key={i} d={`M${x - 14} ${y}c5-9 10 9 15 0s10 8 14-1`} fill="none" stroke={i % 2 ? "#f7cf75" : "#efb74c"} strokeWidth="3" strokeLinecap="round" transform={`rotate(${i * 40} ${x} ${y})`} />)}
    {ring(4, 17, (x, y, i) => <rect key={`v${i}`} x={x - 5} y={y - 1.6} width="10" height="3.2" rx="1.6" fill={i % 2 ? "#d7261b" : "#3c9a3a"} transform={`rotate(${i * 55} ${x} ${y})`} />, 0.7)}</>,
  salad: <>{bowl("#7fb93f")}{ring(9, 21, (x, y, i) => leaf(x, y, i * 40 + 90, 1.7))}{ring(5, 14, (x, y, i) => <g key={i}><circle cx={x} cy={y} r="5" fill="#e0321f" /><circle cx={x} cy={y} r="3" fill="#ff7a5c" /></g>)}
    {ring(3, 5, (x, y, i) => <rect key={i} x={x - 4} y={y - 4} width="8" height="8" rx="2" fill="#fff0cf" transform={`rotate(${i * 30} ${x} ${y})`} />, 0.3)}</>,
  sweet: <>{bowl("#e39a2a")}<circle cx="42" cy="40" r="17" fill="#f3bd55" opacity=".6" />
    {[[50, 37], [38, 58], [62, 58]].map(([x, y]) => <g key={x}><circle cx={x} cy={y} r="11.5" fill="#7a2c0c" /><circle cx={x - 3} cy={y - 4} r="4" fill="#c4683a" opacity=".8" /><path d={`M${x - 2} ${y}l4 2M${x + 1} ${y - 4}l3-1`} stroke="#a8cf55" strokeWidth="2" strokeLinecap="round" /></g>)}</>,
  snack: <>{[[36, 40], [64, 42], [50, 66]].map(([x, y], i) => <g key={x} transform={`rotate(${i * 20 - 15} ${x} ${y})`}><rect x={x - 14} y={y - 12} width="28" height="24" rx="10" fill="#d78a2e" /><rect x={x - 11} y={y - 10} width="22" height="12" rx="6" fill="#f0b55c" />
    <rect x={x - 12} y={y + 1} width="24" height="5" rx="2.5" fill="#3c9a3a" /><rect x={x - 10} y={y + 4} width="20" height="4" rx="2" fill="#d7261b" /></g>)}</>,
  seafood: <>{bowl("#f08b1d")}{[[38, 42, 0], [62, 44, 100], [49, 64, 215]].map(([x, y, a]) => <g key={x} transform={`translate(${x} ${y}) rotate(${a})`}><path d="M-9 6A10 10 0 1 1 8 5" fill="none" stroke="#ff6d4a" strokeWidth="7" strokeLinecap="round" /><path d="M-7-3l3 2M0-8v4M7-4l-3 2" stroke="#ffd0b8" strokeWidth="1.6" /><path d="M8 5l6 5-8 1z" fill="#d7381b" /></g>)}{leaf(50, 50, 20)}{leaf(68, 63, 80, 0.8)}</>,
  thali: <><circle cx="50" cy="50" r="35" fill="#e6e2dd" />{ring(5, 23, (x, y, i) => <g key={i}><circle cx={x} cy={y} r="9.5" fill="#bcb6af" /><circle cx={x} cy={y} r="7.8" fill={["#df4d14", "#f2b01e", "#5c9f35", "#fffdf4", "#8a3b12"][i]} /></g>, -1.57)}{grains(24, 9, ["#fff6dc", "#ffe7a6"])}</>,
};

export function Plate({ name }: { name: string }) {
  return (
    <svg className="plate" viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="53" r="45" fill="#2b0a1f" opacity=".16" /><circle cx="50" cy="50" r="45" fill="#fff" /><circle cx="50" cy="50" r="38" fill="#f3eee6" />
      {FOOD[kindOf(name)]}
    </svg>
  );
}

export function Chilli() {
  return (
    <svg viewBox="0 0 60 120" aria-hidden="true">
      <path className="flesh" d="M17 32c-3 32 3 62 32 84 4 2 6-1 4-4-9-22-7-46-6-76 0-14-28-17-30-4z" />
      <path d="M24 38c-2 24 2 42 12 58" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" opacity=".45" />
      <path d="M15 33c2-13 30-14 34 2-6 5-10-2-16 2-6-4-12 3-18-4zM31 22C30 14 33 8 41 4" fill="#2f8a3a" stroke="#2f8a3a" strokeWidth="5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function Logo() {
  return (
    <span className="logo">
      <svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 15c-7-3 6-6-1-11" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" /><path d="M6 17h28v5H6zM8 24h24v5H8zM8 31h24v3a4 4 0 0 1-4 4H12a4 4 0 0 1-4-4z" fill="currentColor" /></svg>
      Twiggy Genie
    </span>
  );
}
