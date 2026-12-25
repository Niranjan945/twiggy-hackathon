// Draws one picture for every dish in the catalogue, seen from above, into public/food.
// They are illustrations of the kind of dish, never a photo of what arrives.
//   node apps/web/scripts/draw-food.ts
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { DISHES, slug } from "../app/dishes.ts";

const { sin, cos, PI, sqrt } = Math;
const f = (n: number) => +n.toFixed(1);

/** The same dish always gets the same drawing. */
let state = 1;
const seed = (text: string) => { state = 7; for (const c of text) state = (state * 31 + c.charCodeAt(0)) % 2147483647; };
const rnd = (from = 0, to = 1) => { state = (state * 48271) % 2147483647; return from + (state / 2147483647) * (to - from); };
const pick = <T>(all: T[]) => all[Math.floor(rnd(0, all.length))]!;

const shade = (hex: string, by: number) => `#${[1, 3, 5].map((i) => {
  const c = parseInt(hex.slice(i, i + 2), 16);
  return Math.round(Math.max(0, Math.min(255, by > 0 ? c + (255 - c) * by : c * (1 + by)))).toString(16).padStart(2, "0");
}).join("")}`;

let defs = new Map<string, string>();
/** Light comes from the top left. */
const lit = (colour: string, light = 0.28, dark = -0.24) => {
  const id = `g${colour.slice(1)}${Math.round(light * 100)}`;
  defs.set(id, `<radialGradient id="${id}" cx=".34" cy=".28" r=".85"><stop stop-color="${shade(colour, light)}"/><stop offset=".5" stop-color="${colour}"/><stop offset="1" stop-color="${shade(colour, dark)}"/></radialGradient>`);
  return `url(#${id})`;
};
const circle = (x: number, y: number, r: number, fill: string, more = "") => `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="${fill}"${more}/>`;

/** A soft uneven shape. */
function blob(x: number, y: number, r: number, points = 7, wobble = 0.14, stretch = 1, turn = rnd(0, PI)) {
  const at = Array.from({ length: points }, (_, i) => {
    const a = (i / points) * PI * 2;
    const d = r * rnd(1 - wobble, 1 + wobble);
    const [u, v] = [cos(a) * d * stretch, sin(a) * d];
    return [x + u * cos(turn) - v * sin(turn), y + u * sin(turn) + v * cos(turn)] as const;
  });
  const mid = (i: number) => { const [a, b] = [at[i % points]!, at[(i + 1) % points]!]; return `${f((a[0] + b[0]) / 2)} ${f((a[1] + b[1]) / 2)}`; };
  return `M${mid(points - 1)}${at.map((p, i) => `Q${f(p[0])} ${f(p[1])} ${mid(i)}`).join("")}z`;
}
/** One solid piece of food: shadow, body, highlight. */
function piece(x: number, y: number, r: number, colour: string, { stretch = 1, points = 7, wobble = 0.14, gloss = 0.3, turn = rnd(0, PI) } = {}) {
  const body = blob(x, y, r, points, wobble, stretch, turn);
  return `<path d="${body}" transform="translate(${f(r * 0.14)} ${f(r * 0.24)})" fill="#2a1005" opacity=".34"/><path d="${body}" fill="${lit(colour)}"/>`
    + (gloss ? `<path d="${blob(x - r * 0.28, y - r * 0.32, r * 0.3, 6, 0.2, 1.5, -0.6)}" fill="#fff" opacity="${gloss}"/>` : "");
}
/** A cube of paneer, with toasted edges. */
function cube(x: number, y: number, s: number, colour = "#fff1cf", char = "#c98234") {
  const turn = f(rnd(0, 90));
  return `<g transform="rotate(${turn} ${f(x)} ${f(y)})"><rect x="${f(x - s + 2)}" y="${f(y - s + 3.5)}" width="${2 * s}" height="${2 * s}" rx="${f(s * 0.3)}" fill="#2a1005" opacity=".34"/><rect x="${f(x - s)}" y="${f(y - s)}" width="${2 * s}" height="${2 * s}" rx="${f(s * 0.3)}" fill="${char}"/><rect x="${f(x - s + 1.2)}" y="${f(y - s + 1)}" width="${f(2 * s - 2.6)}" height="${f(2 * s - 2.8)}" rx="${f(s * 0.26)}" fill="${lit(colour, 0.5, -0.1)}"/><path d="M${f(x - s * 0.5)} ${f(y + s * 0.2)}l${f(s * 0.9)} ${f(-s * 0.5)}" stroke="${char}" stroke-width="1.6" stroke-linecap="round" opacity=".55"/></g>`;
}
/** Spreads `count` points evenly over a disc. */
const spread = (count: number, radius: number, draw: (x: number, y: number, i: number) => string, cx = 100, cy = 100, turn = rnd(0, 6)) =>
  Array.from({ length: count }, (_, i) => { const r = sqrt((i + 0.5) / count) * radius, a = i * 2.39996 + turn; return draw(cx + cos(a) * r, cy + sin(a) * r, i); }).join("");
const around = (count: number, radius: number, draw: (x: number, y: number, a: number, i: number) => string, cx = 100, cy = 100, turn = 0) =>
  Array.from({ length: count }, (_, i) => { const a = (i / count) * PI * 2 + turn; return draw(cx + cos(a) * radius, cy + sin(a) * radius, a, i); }).join("");

const herb = (x: number, y: number, size = 6) => {
  const c = pick(["#3f8f2f", "#4fa63a", "#2f7a2b"]);
  const turn = rnd(0, 6);
  return `<g><path d="${blob(x + 1, y + 2, size * 0.8, 6, 0.3)}" fill="#1d2c05" opacity=".3"/>${[0, 2.1, 4.2].map((a) => `<path d="${blob(x + cos(a + turn) * size * 0.55, y + sin(a + turn) * size * 0.55, size * 0.55, 5, 0.25)}" fill="${c}"/>`).join("")}<path d="M${f(x)} ${f(y)}l${f(cos(turn) * size)} ${f(sin(turn) * size)}" stroke="${shade(c, 0.4)}" stroke-width=".8"/></g>`;
};
const herbs = (count: number, radius: number, size = 5, cx = 100, cy = 100) => spread(count, radius, (x, y) => herb(x + rnd(-5, 5), y + rnd(-5, 5), size), cx, cy);
const flecks = (count: number, radius: number, colours: string[], cx = 100, cy = 100, size = 1.5) =>
  spread(count, radius, (x, y) => circle(x + rnd(-3, 3), y + rnd(-3, 3), rnd(size * 0.5, size), pick(colours)), cx, cy);

const shadow = (r = 88, x = 100, y = 100) => {
  defs.set("sh", `<radialGradient id="sh"><stop offset=".72" stop-color="#07210f" stop-opacity=".5"/><stop offset="1" stop-color="#07210f" stop-opacity="0"/></radialGradient>`);
  return circle(x + 5, y + 9, r * 1.1, "url(#sh)");
};
const metal = () => {
  defs.set("st", `<linearGradient id="st" x1=".1" y1="0" x2=".9" y2="1"><stop stop-color="#fff"/><stop offset=".3" stop-color="#c9cfce"/><stop offset=".5" stop-color="#f7f9f8"/><stop offset=".75" stop-color="#a3abaa"/><stop offset="1" stop-color="#dfe4e3"/></linearGradient>`);
  return "url(#st)";
};
/** A steel katori, a clay pot or a glazed bowl, filled with something. */
function bowl(fill: string, kind: "steel" | "clay" | "glaze" = "steel", r = 84, x = 100, y = 100) {
  const rim = { steel: metal(), clay: lit("#a4512a", 0.3, -0.35), glaze: lit("#f6f3ea", 0.6, -0.16) }[kind];
  const wall = { steel: "#7d8685", clay: "#5b2610", glaze: "#c9c3b2" }[kind];
  return shadow(r, x, y) + circle(x, y, r, rim) + circle(x, y, r * 0.9, wall) + circle(x, y + r * 0.015, r * 0.865, lit(fill, 0.16, -0.36))
    + `<path d="M${f(x - r * 0.8)} ${f(y - r * 0.24)}A${f(r * 0.84)} ${f(r * 0.84)} 0 0 1 ${f(x + r * 0.5)} ${f(y - r * 0.67)}" fill="none" stroke="#1b0800" stroke-width="${f(r * 0.07)}" opacity=".28" stroke-linecap="round"/>`
    + `<path d="M${f(x - r * 0.93)} ${f(y - r * 0.18)}A${f(r * 0.95)} ${f(r * 0.95)} 0 0 1 ${f(x - r * 0.3)} ${f(y - r * 0.9)}" fill="none" stroke="#fff" stroke-width="${f(r * 0.04)}" opacity=".8" stroke-linecap="round"/>`;
}
const plate = (r = 90, x = 100, y = 100) => shadow(r, x, y) + circle(x, y, r, lit("#f4f2ea", 0.7, -0.12)) + circle(x, y, r * 0.8, "#ddd8c9") + circle(x + 1, y + 1.4, r * 0.79, lit("#faf8f1", 0.7, -0.05));
/** Drops of oil on a gravy. */
const oil = (colour: string, count = 16, radius = 62) => spread(count, radius, (x, y) => `<ellipse cx="${f(x + rnd(-6, 6))}" cy="${f(y + rnd(-6, 6))}" rx="${f(rnd(2, 7))}" ry="${f(rnd(1.5, 4))}" fill="${colour}" opacity=".5"/>`);
const swirl = (colour = "#fff6e2", width = 5) => `<path d="M100 100c7-11 24-1 18 13s-35 14-39-7 17-40 42-32 33 47 9 66" fill="none" stroke="#3a0f00" stroke-width="${width}" opacity=".18" transform="translate(1.5 2.5)" stroke-linecap="round"/><path d="M100 100c7-11 24-1 18 13s-35 14-39-7 17-40 42-32 33 47 9 66" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round"/>`;
const grains = (colours: string[], count = 430, radius = 70, long = 7) => spread(count, radius, (x, y) =>
  `<rect x="${f(x - long / 2)}" y="${f(y - 1.2)}" width="${long}" height="2.5" rx="1.25" fill="${pick(colours)}" transform="rotate(${Math.round(rnd(0, 180))} ${f(x)} ${f(y)})"/>`);
/** A mound: grains over a darker base, so that gaps look deep. */
const rice = (base: string, colours: string[], kind: "steel" | "clay" | "glaze" = "clay") => bowl(base, kind) + grains(colours) + `<path d="${blob(78, 72, 34, 8, 0.12, 1.3, -0.5)}" fill="#fff" opacity=".1"/>`;
const onion = (count: number, radius: number, colour = "#7c3410") => spread(count, radius, (x, y) => { const s = rnd(5, 9); const a = rnd(0, 360); return `<path d="M${f(x - s)} ${f(y)}q${f(s)} ${f(-s * 1.1)} ${f(2 * s)} 0" fill="none" stroke="${colour}" stroke-width="2.4" stroke-linecap="round" transform="rotate(${Math.round(a)} ${f(x)} ${f(y)})"/>`; });
const egg = (x: number, y: number, r = 16) => piece(x, y, r, "#fffdf6", { stretch: 1.22, wobble: 0.03, gloss: 0 }) + circle(x, y, r * 0.56, lit("#f7a61b", 0.4, -0.12)) + circle(x - r * 0.2, y - r * 0.2, r * 0.14, "#fff", ' opacity=".7"');
const chillies = (count: number, radius: number, colours = ["#d42a18", "#3f8f2f"]) => spread(count, radius, (x, y) => { const a = Math.round(rnd(0, 360)); const c = pick(colours); return `<g transform="rotate(${a} ${f(x)} ${f(y)})"><rect x="${f(x - 7)}" y="${f(y - 1.4)}" width="15" height="5" rx="2.5" fill="#2a1005" opacity=".3"/><rect x="${f(x - 8)}" y="${f(y - 3)}" width="15" height="5" rx="2.5" fill="${c}"/><rect x="${f(x - 6)}" y="${f(y - 2.2)}" width="9" height="1.3" rx=".6" fill="#fff" opacity=".4"/></g>`; });
const lemon = (x: number, y: number, r = 13) => `<g>${circle(x + 1.5, y + 3, r, "#1d2c05", ' opacity=".28"')}${circle(x, y, r, "#f2c21a")}${circle(x, y, r * 0.86, "#fff6c4")}${around(8, r * 0.44, (u, v, a) => `<path d="M${f(x + cos(a) * 1.5)} ${f(y + sin(a) * 1.5)}L${f(x + cos(a - 0.32) * r * 0.76)} ${f(y + sin(a - 0.32) * r * 0.76)}L${f(x + cos(a + 0.32) * r * 0.76)} ${f(y + sin(a + 0.32) * r * 0.76)}z" fill="#fbdc4e"/>`, x, y)}</g>`;
const noodles = (colours: string[]) => spread(74, 56, (x, y) => { const s = rnd(16, 26), c = pick(colours), a = Math.round(rnd(0, 360)); const d = `M${f(x - s)} ${f(y)}q${f(s / 2)} ${f(-s * 0.7)} ${f(s)} 0t${f(s)} 0`; return `<g transform="rotate(${a} ${f(x)} ${f(y)})" fill="none" stroke-linecap="round"><path d="${d}" stroke="${shade(c, -0.45)}" stroke-width="5.4" opacity=".55"/><path d="${d}" stroke="${c}" stroke-width="3.8"/></g>`; });
/** A round flatbread, blistered by the griddle. */
const bread = (x: number, y: number, r: number, colour: string, spots = 16) => `<path d="${blob(x + 2, y + 5, r, 12, 0.03)}" fill="#2a1005" opacity=".3"/><path d="${blob(x, y, r, 12, 0.03)}" fill="${lit(colour, 0.36, -0.2)}"/>${spread(spots, r * 0.82, (u, v) => `<path d="${blob(u + rnd(-4, 4), v + rnd(-4, 4), rnd(2, r * 0.13), 6, 0.3)}" fill="#8f4a14" opacity="${f(rnd(0.3, 0.75))}"/>`, x, y)}`;
const bun = (x: number, y: number, s: number, middle: string, turn = 0) => `<g transform="rotate(${turn} ${x} ${y})"><rect x="${x - s + 3}" y="${y - s * 0.72 + 8}" width="${2 * s}" height="${s * 1.6}" rx="${s * 0.5}" fill="#2a1005" opacity=".32"/><rect x="${x - s}" y="${y - s * 0.05}" width="${2 * s}" height="${f(s * 0.8)}" rx="${s * 0.34}" fill="${lit("#e2a04a", 0.3, -0.25)}"/>${middle}<rect x="${x - s}" y="${f(y - s * 0.86)}" width="${2 * s}" height="${f(s * 0.98)}" rx="${s * 0.46}" fill="${lit("#dc8f35", 0.4, -0.26)}"/><path d="M${f(x - s * 0.66)} ${f(y - s * 0.52)}q${f(s * 0.5)} ${f(-s * 0.26)} ${f(s * 1.05)} -2" stroke="#fff" stroke-width="${f(s * 0.1)}" opacity=".45" fill="none" stroke-linecap="round"/></g>`;
const dip = (x: number, y: number, r: number, colour: string, kind: "steel" | "glaze" = "steel") => bowl(colour, kind, r, x, y) + flecks(8, r * 0.6, [shade(colour, 0.35), "#3f8f2f", "#4a1c06"], x, y, 1.6);
const gravy = (colour: string, bright: string, kind: "steel" | "clay" | "glaze" = "clay") => bowl(colour, kind) + oil(bright) + flecks(26, 64, [shade(colour, -0.4), bright]);
const meat = (count: number, radius: number, colour: string, size = 15) => spread(count, radius, (x, y) => piece(x, y, rnd(size * 0.85, size * 1.15), pick([colour, shade(colour, -0.12), shade(colour, 0.1)]), { stretch: 1.25, wobble: 0.2, gloss: 0.32 }));

const dosa = (inside: string) => plate() + `<g transform="rotate(-24 100 92)"><path d="M12 100C12 74 26 66 46 64l116-6c20 0 27 12 27 30s-8 32-28 33l-114 4C26 126 12 122 12 100z" fill="#2a1005" opacity=".3" transform="translate(3 7)"/><path d="M12 96C12 70 26 62 46 60l116-6c20 0 27 12 27 30s-8 32-28 33l-114 4C26 122 12 118 12 96z" fill="${lit("#dd8f35", 0.4, -0.3)}"/><path d="M24 78c40-12 100-14 152-12M20 94c50-10 110-12 164-10M26 108c44-6 100-8 148-6" fill="none" stroke="#8f4a14" stroke-width="2.6" opacity=".38" stroke-linecap="round"/><path d="M30 71c42-9 86-11 130-9" fill="none" stroke="#ffe3a6" stroke-width="5" opacity=".7" stroke-linecap="round"/><path d="M184 66c7 8 7 28-2 40-6-9-7-30 2-40z" fill="${inside}"/></g>`
  + dip(146, 146, 27, "#f7f4e6") + dip(94, 163, 22, "#c8391a");
const chaat = (base: string, bits: string[]) => bowl(base, "glaze") + spread(80, 62, (x, y) => piece(x, y, rnd(4, 7.5), pick(bits), { gloss: 0.25 }));
const sauceLines = (colour: string, width = 4) => `<path d="M48 84c22-16 26 18 48 2s28 14 56-4M52 122c20-14 28 14 48 0s26 12 48-2" fill="none" stroke="${colour}" stroke-width="${width}" stroke-linecap="round" opacity=".92"/>`;
const biryani = (top: string) => rice("#c97a16", ["#fff8e2", "#fff3cd", "#fde9b0", "#ffc83a", "#f39a1e", "#fff8e2"]) + onion(12, 56) + top + herbs(7, 56, 5.5);
const friedRice = (top: string) => rice("#a8641c", ["#f3d596", "#eac27a", "#f8e2b0", "#dfae5c"], "glaze") + flecks(46, 64, ["#3f8f2f", "#f0791c", "#d42a18"], 100, 100, 3.4) + top;

const DRAW: Record<string, () => string> = {
  "Mysore Masala Dosa": () => dosa("#c23a16"),
  "Masala Dosa": () => dosa("#eec25a"),
  "Idli Sambar": () => plate() + [[70, 66], [122, 58], [64, 120]].map(([x, y]) => `<g>${circle(x! + 3, y! + 6, 28, "#2a1005", ' opacity=".22"')}${circle(x!, y!, 28, lit("#fbf9f0", 0.8, -0.13))}${flecks(14, 21, ["#e4dfcd"], x, y, 1.8)}</g>`).join("") + dip(130, 128, 39, "#c96a17") + herbs(3, 18, 4.5, 130, 128),
  "Medu Vada": () => plate() + [[72, 70], [128, 80], [84, 130]].map(([x, y]) => `${piece(x!, y!, 31, "#c47a2a", { points: 11, wobble: 0.05, gloss: 0 })}${flecks(26, 27, ["#8d4c12", "#e2a350"], x, y, 2.4)}${circle(x!, y!, 9, "#4b2408")}${circle(x! + 1, y! + 2, 7, "#dcd6c6")}`).join("") + dip(143, 142, 25, "#f7f4e6"),
  "Rava Upma": () => bowl("#e2bd62", "steel") + grains(["#f8e6ae", "#efd287", "#fdf1cb", "#e6c06a"], 420, 68, 4) + spread(9, 54, (x, y) => piece(x, y, 6, "#dfa04e", { stretch: 1.7 })) + chillies(5, 50, ["#3f8f2f"]) + herbs(9, 58, 6),
  "Chettinad Chicken": () => gravy("#6d2408", "#b8501a") + meat(9, 48, "#9c4413", 17) + herbs(8, 60, 7) + flecks(30, 60, ["#1c0a02"], 100, 100, 1.8),
  "Lemon Rice": () => rice("#d29b0f", ["#ffe567", "#ffd93d", "#fff09a", "#f8c81e"], "steel") + spread(14, 58, (x, y) => piece(x, y, 5, "#c98a48", { stretch: 1.35 })) + chillies(4, 48, ["#c8281a"]) + herbs(7, 58, 5) + lemon(132, 72),
  "Veg Manchurian": () => gravy("#5c2007", "#a4491a", "glaze") + spread(9, 50, (x, y) => piece(x, y, 17, "#8a3a10", { points: 9, wobble: 0.1, gloss: 0.42 })) + spread(20, 60, (x, y) => `<rect x="${f(x)}" y="${f(y)}" width="8" height="3.4" rx="1" fill="${pick(["#63b344", "#a9d977"])}" transform="rotate(${Math.round(rnd(0, 180))} ${f(x)} ${f(y)})"/>`),
  "Kung Pao Chicken": () => gravy("#7c2309", "#cc5a1c", "glaze") + meat(11, 52, "#bd5c1d", 13) + spread(16, 58, (x, y) => piece(x, y, 5, "#e9bf7b", { stretch: 1.3 })) + chillies(8, 54, ["#c8180e", "#d9301c"]) + herbs(4, 50, 4.5),
  "Chilli Paneer": () => gravy("#8c2a0b", "#d2611f", "glaze") + spread(9, 50, (x, y) => cube(x, y, 12, "#fce2ab", "#b4601c")) + spread(9, 56, (x, y, i) => piece(x + 8, y - 8, 9, i % 2 ? "#3f9a35" : "#d42a18", { stretch: 1.4, points: 5 })),
  "Schezwan Fried Rice": () => rice("#8f2f0c", ["#f29a5c", "#e87a3c", "#f7b57e", "#dc5f2a"], "glaze") + flecks(46, 64, ["#3f8f2f", "#f7d14a", "#c8180e"], 100, 100, 3.4) + chillies(6, 52) + herbs(5, 54, 4.5),
  "Egg Fried Rice": () => friedRice(spread(15, 56, (x, y) => piece(x, y, 9, "#fbd455", { stretch: 1.4, wobble: 0.3 })) + herbs(6, 56, 4.5)),
  "Veg Hakka Noodles": () => bowl("#7d4314", "glaze") + noodles(["#f0c566", "#e7b44e", "#f7d78a"]) + spread(20, 56, (x, y) => { const c = pick(["#e8611c", "#58a83c", "#d42a18", "#a9d977"]); return `<rect x="${f(x - 10)}" y="${f(y)}" width="20" height="4" rx="2" fill="${c}" transform="rotate(${Math.round(rnd(0, 180))} ${f(x)} ${f(y)})"/>`; }) + herbs(4, 50, 4.5),
  "Paneer Biryani": () => biryani(spread(6, 46, (x, y) => cube(x, y, 11))),
  "Egg Biryani": () => biryani(egg(76, 84, 19) + egg(124, 92, 19) + egg(94, 130, 19)),
  "Veg Dum Biryani": () => biryani(spread(13, 54, (x, y) => piece(x, y, 8, pick(["#ee7a20", "#5aa83c", "#f4efda", "#5aa83c"]), { stretch: 1.3 }))),
  "Mutton Biryani": () => biryani(meat(6, 44, "#6a2c10", 17)),
  "Hyderabadi Chicken Biryani": () => biryani(meat(5, 42, "#bd5f1c", 20) + lemon(142, 70, 12)),
  "Pav Bhaji": () => plate() + bun(58, 62, 30, "", -18) + bun(74, 124, 30, "", 8) + bowl("#cf4413", "steel", 48, 132, 98) + flecks(50, 36, ["#ef7a2c", "#8c2606", "#3f8f2f"], 132, 98, 3.2) + `<rect x="122" y="86" width="20" height="18" rx="4" fill="${lit("#ffe37a", 0.5, -0.1)}" transform="rotate(14 132 95)"/>` + herbs(4, 30, 4.5, 132, 100),
  "Vada Pav": () => plate() + bun(94, 92, 48, `<ellipse cx="94" cy="96" rx="44" ry="21" fill="${lit("#e0962a", 0.3, -0.35)}"/>${flecks(28, 24, ["#a9600f", "#f4bd5a"], 94, 100, 2.4)}<path d="M52 104q10 9 20 0t20 0 20 0 22-1" fill="none" stroke="#3f8f2f" stroke-width="6" stroke-linecap="round"/>`, -10) + chillies(2, 10, ["#4f9a34"]).replaceAll("rotate(", "translate(48 54) rotate(") + dip(48, 146, 19, "#a62c10"),
  "Dabeli": () => plate() + bun(98, 98, 48, `<ellipse cx="98" cy="102" rx="45" ry="20" fill="${lit("#94330f", 0.2, -0.3)}"/>${spread(26, 40, (x, y) => circle(x, 100 + (y - 100) * 0.36 + 6, rnd(2, 4), pick(["#b3121f", "#e3b06a", "#e3b06a", "#4fa63a"])))}<path d="M56 113q8 5 16 0t16 0 16 0 16 0 18 0" fill="none" stroke="#f4cf55" stroke-width="4" stroke-dasharray="3 3.4"/>`, 8) + spread(7, 14, (x, y) => circle(x, y, 3.8, lit("#c01526")), 154, 50),
  "Pani Puri": () => plate() + around(6, 52, (x, y) => piece(x, y, 21, "#e0a03e", { points: 10, wobble: 0.04, gloss: 0.4 }) + circle(x + 1, y + 1, 11, "#4a2206") + circle(x + 1, y + 2.5, 9.6, lit("#6f8f22", 0.2, -0.2)) + flecks(6, 6, ["#e8c25a", "#f3ead0"], x + 1, y + 2, 2.4), 100, 100, 0.3) + dip(100, 100, 24, "#5f8a1c"),
  "Bhel Puri": () => chaat("#c78536", ["#fbf0d4", "#f5e2b4", "#fff8e6", "#e9b04e", "#d9361c"]) + sauceLines("#6a1f0a") + spread(34, 60, (x, y) => `<path d="M${f(x)} ${f(y)}l${f(rnd(-7, 7))} ${f(rnd(-7, 7))}" stroke="#f0b81f" stroke-width="2" stroke-linecap="round"/>`) + herbs(9, 58, 4.6),
  "Sprouts Chaat": () => chaat("#8aa634", ["#b5cd5c", "#d8e39a", "#8fb03c", "#e5492c", "#c9da7e"]) + spread(16, 58, (x, y) => `<path d="M${f(x)} ${f(y)}q6-8 13-2" fill="none" stroke="#f8fae6" stroke-width="2.6" stroke-linecap="round" transform="rotate(${Math.round(rnd(0, 360))} ${f(x)} ${f(y)})"/>`) + herbs(6, 54, 4.6) + lemon(136, 74, 13),
  "Chicken Kathi Roll": () => plate() + [[-34, 74], [-34, 122]].map(([a, y]) => `<g transform="rotate(${a} 100 ${y})"><rect x="26" y="${y! - 14}" width="148" height="38" rx="19" fill="#2a1005" opacity=".3"/><rect x="24" y="${y! - 20}" width="148" height="38" rx="19" fill="${lit("#e5b05c", 0.36, -0.24)}"/>${spread(10, 19, (x, v) => `<ellipse cx="${f(98 + (x - 98) * 2.7)}" cy="${f(v)}" rx="4.6" ry="2.6" fill="#8f4a14" opacity=".55"/>`, 98, y!)}<ellipse cx="164" cy="${y! - 1}" rx="12" ry="18" fill="#8d3c0f"/>${flecks(12, 10, ["#c23a16", "#5aa83c", "#f4efda", "#b0457a"], 164, y!, 3.6)}<rect x="22" y="${y! - 21}" width="62" height="40" rx="17" fill="#fbfaf5"/><path d="M34 ${y! - 18}v34M50 ${y! - 20}v38M66 ${y! - 20}v38" stroke="#cfd8cc" stroke-width="2"/></g>`).join(""),
  "Paneer Tikka Salad": () => salad() + spread(8, 48, (x, y) => cube(x, y, 12, "#f9b04b", "#8d3c0f")),
  "Quinoa Salad": () => salad() + grains(["#f2e3b8", "#e6cf92", "#fbf1d4"], 150, 44, 3) + spread(10, 54, (x, y) => piece(x, y, 6.5, "#c99354", { stretch: 1.6 })) + herbs(4, 40, 5),
  "Grilled Chicken Bowl": () => salad() + [[-28, 76], [-28, 100], [-28, 124]].map(([a, y]) => `<g transform="rotate(${a} 100 ${y})"><rect x="54" y="${y! - 7}" width="92" height="20" rx="10" fill="#2a1005" opacity=".32"/><rect x="52" y="${y! - 11}" width="92" height="20" rx="10" fill="${lit("#d68f45", 0.34, -0.2)}"/><path d="M66 ${y! - 9}l7 16M84 ${y! - 9}l7 16M102 ${y! - 9}l7 16M120 ${y! - 9}l7 16" stroke="#5b2407" stroke-width="3.6" stroke-linecap="round" opacity=".75"/></g>`).join("") + lemon(140, 134, 13),
  "Millet Khichdi": () => bowl("#dba432", "clay") + grains(["#f7dc85", "#efc455", "#fbe9b0", "#e3ac34"], 420, 68, 3.4) + flecks(26, 60, ["#ee7a20", "#5aa83c"], 100, 100, 3.8) + `<path d="${blob(92, 92, 20, 9, 0.1, 1.2)}" fill="#ffe98a" opacity=".85"/>` + herbs(5, 50, 5.4),
  "Rasmalai": () => bowl("#f6dc93", "steel") + spread(12, 60, (x, y) => `<ellipse cx="${f(x)}" cy="${f(y)}" rx="9" ry="4" fill="#fff" opacity=".3"/>`) + [[78, 80], [126, 90], [92, 130]].map(([x, y]) => piece(x!, y!, 25, "#fdeeb8", { points: 10, wobble: 0.04, gloss: 0.5 }) + pistachio(6, 13, x!, y!)).join("") + saffron(10, 60),
  "Fruit Custard": () => bowl("#f8d565", "glaze") + spread(20, 56, (x, y) => piece(x, y, 9, pick(["#d9251e", "#f7f0c8", "#7a1b52", "#7fbf3f", "#f39a1e"]), { gloss: 0.45 })) + `<path d="${blob(72, 70, 18, 8, 0.1, 1.6)}" fill="#fff" opacity=".22"/>`,
  "Peanut Chikki": () => plate() + [[66, 68, -8], [128, 74, 10], [74, 126, 6], [134, 134, -12]].map(([x, y, a]) => `<g transform="rotate(${a} ${x} ${y})"><rect x="${x! - 25}" y="${y! - 19}" width="54" height="50" rx="5" fill="#2a1005" opacity=".32"/><rect x="${x! - 28}" y="${y! - 25}" width="54" height="50" rx="5" fill="${lit("#a85a12", 0.3, -0.3)}"/>${Array.from({ length: 16 }, (_, i) => piece(x! - 20 + (i % 4) * 12.5, y! - 17 + Math.floor(i / 4) * 11, 5.4, "#ecc47e", { stretch: 1.25 })).join("")}</g>`).join(""),
  "Gulab Jamun": () => bowl("#d58a1f", "steel") + oil("#f7c560", 12) + [[74, 78], [124, 76], [100, 122], [146, 118], [54, 122]].slice(0, 4).map(([x, y]) => piece(x!, y!, 24, "#6d2507", { points: 11, wobble: 0.03, gloss: 0.5 }) + pistachio(4, 9, x!, y!)).join("") + saffron(5, 60),
  "Chocolate Brownie": () => plate() + [[78, 80, -10], [122, 120, 12]].map(([x, y, a]) => `<g transform="rotate(${a} ${x} ${y})"><rect x="${x! - 31}" y="${y! - 26}" width="70" height="68" rx="6" fill="#1a0802" opacity=".35"/><rect x="${x! - 35}" y="${y! - 32}" width="70" height="66" rx="6" fill="#2c0f05"/><rect x="${x! - 35}" y="${y! - 34}" width="70" height="60" rx="6" fill="${lit("#5a2512", 0.22, -0.3)}"/><path d="M${x! - 26} ${y! - 14}l14 6 8-10 16 8 14-6M${x! - 24} ${y! + 10}l16-5 12 8 20-8" fill="none" stroke="#2c0f05" stroke-width="1.8" opacity=".7"/>${spread(6, 24, (u, v) => piece(u, v, 4.6, "#d9a566", { stretch: 1.5 }), x, y! - 4)}</g>`).join("") + `<path d="M40 60c30 26 44-8 70 26s34 22 56 58" fill="none" stroke="#3a1206" stroke-width="5" stroke-linecap="round" opacity=".9"/>`,
  "Jeera Rice": () => rice("#c9b98d", ["#fffdf4", "#fbf6e4", "#f3ead0", "#fffdf4"], "steel") + spread(60, 64, (x, y) => `<path d="M${f(x)} ${f(y)}q3-2 6 0" stroke="#6a3c12" stroke-width="1.7" fill="none" stroke-linecap="round" transform="rotate(${Math.round(rnd(0, 360))} ${f(x)} ${f(y)})"/>`) + herbs(6, 54, 5),
  "Chole Bhature": () => plate() + bread(70, 74, 45, "#eab45c", 9) + `<path d="${blob(56, 58, 14, 7, 0.1, 1.7, -0.6)}" fill="#fff" opacity=".35"/>` + bowl("#6b2a0c", "steel", 47, 130, 124) + spread(20, 33, (x, y) => piece(x, y, 7, "#c98a45", { points: 6, gloss: 0.36 }), 130, 124) + herbs(3, 22, 4.6, 130, 124) + onion(3, 9, "#c2447c").replaceAll("rotate(", "translate(-38 48) rotate("),
  "Dal Makhani": () => gravy("#4b1a0a", "#8d3a16") + spread(60, 62, (x, y) => piece(x, y, 4.2, pick(["#2f0f05", "#6a2a10"]), { stretch: 1.4, gloss: 0.2 })) + swirl() + `<rect x="70" y="60" width="22" height="20" rx="5" fill="${lit("#ffe37a", 0.5, -0.1)}" transform="rotate(-16 80 70)"/>` + herbs(4, 50, 5),
  "Aloo Paratha": () => plate() + bread(98, 94, 66, "#e3ae5a", 34) + `<path d="${blob(98, 94, 46, 12, 0.05)}" fill="none" stroke="#b46a20" stroke-width="2" opacity=".35"/>` + `<rect x="86" y="80" width="23" height="21" rx="5" fill="${lit("#ffe88a", 0.5, -0.1)}" transform="rotate(12 97 90)"/>` + dip(152, 146, 25, "#f7f4e6") + herbs(3, 40, 4.4),
  "Rogan Josh": () => gravy("#8e1a08", "#d8431a", "steel") + meat(6, 44, "#6d240e", 20) + herbs(6, 58, 5),
  "Butter Chicken": () => gravy("#e0651a", "#f79a45", "steel") + meat(7, 46, "#d9702a", 17) + swirl("#fff3dc", 4.4) + herbs(4, 50, 5),
  "Paneer Butter Masala": () => gravy("#dc4f14", "#f58238", "clay") + spread(8, 48, (x, y) => cube(x, y, 13)) + swirl("#fff3dc", 3.6) + herbs(4, 52, 5),
  "Kadai Paneer": () => gravy("#a8370d", "#e0702a", "steel") + spread(8, 50, (x, y) => cube(x, y, 12, "#ffe9bd", "#b4601c")) + spread(8, 54, (x, y, i) => piece(x - 9, y + 8, 9, i % 2 ? "#3f9a35" : "#cf3a1c", { stretch: 1.5, points: 5 })) + herbs(3, 44, 4.6),
  "Veg Thali (Coastal)": () => shadow(94) + circle(100, 100, 94, metal()) + circle(100, 100, 86, "#aab2b0") + circle(101, 101.5, 85, lit("#dfe5e3", 0.6, -0.1)) + around(5, 57, (x, y, _a, i) => dip(x, y, 23, ["#d9531a", "#e9b526", "#5c9f35", "#f7f4e6", "#8a3b12"][i]!), 100, 100, -1.4) + grains(["#fffdf4", "#fbf6e4", "#f3ead0"], 120, 27, 6) + herb(100, 100, 5),
  "Fish Fry": () => plate() + [[-22, 72, 1], [-22, 122, 1]].map(([a, y]) => `<g transform="rotate(${a} 100 ${y})"><path id="" d="M22 ${y}c22-32 78-34 118-6l30-20c-6 14-6 34 2 48l-32-16c-40 26-96 24-118-6z" fill="#2a1005" opacity=".3" transform="translate(3 7)"/><path d="M22 ${y}c22-32 78-34 118-6l30-20c-6 14-6 34 2 48l-32-16c-40 26-96 24-118-6z" fill="${lit("#c05a18", 0.36, -0.32)}"/><path d="M62 ${y! - 14}q8 14 0 28M82 ${y! - 18}q8 18 0 36M102 ${y! - 17}q8 17 0 33" fill="none" stroke="#5b2006" stroke-width="3.4" stroke-linecap="round" opacity=".7"/>${circle(40, y! - 4, 3.6, "#fff3dc")}${circle(40, y! - 4, 1.8, "#1c0a02")}</g>`.replace(' id=""', "")).join("") + flecks(26, 56, ["#f7c560", "#5b2006"], 100, 96, 1.8) + lemon(152, 152, 15) + herbs(3, 9, 5, 46, 156),
  "Crab Masala": () => gravy("#a5330b", "#e2682a", "clay") + `<g stroke="#e2481c" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M74 104L50 92l-12 12M74 114l-26 6-6 14M126 104l24-12 12 12M126 114l26 6 6 14M80 124l-18 18M120 124l18 18"/></g>` + piece(60, 66, 16, "#e2481c", { stretch: 1.35, turn: -0.9 }) + piece(140, 66, 16, "#e2481c", { stretch: 1.35, turn: 0.9 }) + `<path d="M52 54l10 11M148 54l-10 11" stroke="#7d1f05" stroke-width="4" stroke-linecap="round"/>` + piece(100, 104, 32, "#ee5a24", { points: 10, wobble: 0.05, stretch: 1.2, turn: 0, gloss: 0.3 }) + flecks(18, 24, ["#fbb08a", "#b33009"], 100, 104, 2.2) + herbs(5, 62, 5),
  "Prawn Curry": () => gravy("#e0781a", "#f9ab4a", "clay") + [[72, 76, 0], [126, 74, 70], [132, 126, 160], [78, 130, 250]].map(([x, y, a]) => `<g transform="translate(${x} ${y}) rotate(${a})"><path d="M-15 13A19 19 0 1 1 14 12" fill="none" stroke="#3a1002" stroke-width="15" stroke-linecap="round" opacity=".28" transform="translate(2 4)"/><path d="M-15 13A19 19 0 1 1 14 12" fill="none" stroke="#e8522a" stroke-width="15" stroke-linecap="round"/><path d="M-15 13A19 19 0 1 1 14 12" fill="none" stroke="#ff9a72" stroke-width="6" stroke-linecap="round"/><path d="M-19-2l8 1M-13-14l6 6M0-20v8M13-14l-5 6M19-2l-8 1" stroke="#ffd9c4" stroke-width="2.4" stroke-linecap="round"/><path d="M14 13l13 5-4 6-10 1-6 7-3-9z" fill="#d63a14"/></g>`).join("") + herbs(6, 56, 6),
};
function salad() {
  return bowl("#5d8f2a", "glaze") + spread(26, 62, (x, y) => { const c = pick(["#7db83c", "#93c94c", "#5fa02f", "#a9d977"]); return `<path d="${blob(x + 2, y + 3, 14, 9, 0.24)}" fill="#1d2c05" opacity=".25"/><path d="${blob(x, y, 14, 9, 0.28)}" fill="${lit(c, 0.3, -0.2)}"/><path d="M${f(x - 8)} ${f(y + 4)}l16-8" stroke="${shade(c, 0.45)}" stroke-width="1.4"/>`; })
    + spread(9, 56, (x, y) => circle(x + 1, y + 2, 8.5, "#2a1005", ' opacity=".25"') + circle(x, y, 8.5, lit("#e0321f", 0.3, -0.2)) + circle(x, y, 5.4, "#f7735a")) + spread(5, 40, (x, y) => circle(x + 6, y, 8, "#cfe8a4") + circle(x + 6, y, 6.4, "#eef7d6"));
}
function pistachio(count: number, radius: number, x: number, y: number) { return spread(count, radius, (u, v) => `<rect x="${f(u - 3)}" y="${f(v - 1)}" width="6.4" height="2.6" rx="1.2" fill="${pick(["#8fb63c", "#b4d160", "#6f9a2a"])}" transform="rotate(${Math.round(rnd(0, 180))} ${f(u)} ${f(v)})"/>`, x, y); }
function saffron(count: number, radius: number) { return spread(count, radius, (x, y) => `<path d="M${f(x)} ${f(y)}q4-4 9 0" fill="none" stroke="#c8380e" stroke-width="1.6" stroke-linecap="round" transform="rotate(${Math.round(rnd(0, 360))} ${f(x)} ${f(y)})"/>`); }

/** A banana leaf, lying flat: midrib, close parallel veins, and a few wind tears. */
function leaf(): string {
  const [w, h] = [1200, 620];
  const edge = (t: number) => Math.max(0, sin(t * PI)) ** 0.5;
  const mid = (t: number) => h / 2 + sin(t * PI) * -26;
  // Closer together near the ends, where the edge turns fastest.
  const line = (side: 1 | -1) => Array.from({ length: 81 }, (_, i) => { const t = (1 - cos((i / 80) * PI)) / 2; return `${f(t * w)} ${f(mid(t) + side * edge(t) * 286 * (side === 1 ? 0.96 : 1))}`; });
  const rib = Array.from({ length: 41 }, (_, i) => `${f((1 - i / 40) * w)} ${f(mid(1 - i / 40))}`).join("L");
  const half = (side: 1 | -1) => `M${line(side).join("L")}L${rib}z`;
  const veins = Array.from({ length: 150 }, (_, i) => { const t = i / 150; return [-1, 1].map((s) => `M${f(t * w)} ${f(mid(t))}q${26} ${s * 150} ${60} ${s * 300}`).join(""); });
  const tears = [[0.2, 1], [0.43, -1], [0.71, 1], [0.86, -1]].map(([t, s]) => { const x = t! * w, y = mid(t!) + s! * edge(t!) * 292; return `M${f(x - 7)} ${f(y + s! * 14)}L${f(x - 24)} ${f(y - s! * 92)}L${f(x + 9)} ${f(y + s! * 14)}z`; }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h + 40}" viewBox="0 -14 ${w} ${h + 40}"><defs><linearGradient id="a" x1="0" y1="0" x2=".1" y2="1"><stop stop-color="#93d148"/><stop offset="1" stop-color="#4c9e32"/></linearGradient><linearGradient id="b" x1="0" y1="0" x2=".1" y2="1"><stop stop-color="#74c03e"/><stop offset="1" stop-color="#2f7f2e"/></linearGradient><mask id="m"><path d="${half(-1)}${half(1)}" fill="#fff" stroke="#fff"/><path d="${tears}" fill="#000"/></mask></defs>`
    + `<g mask="url(#m)"><path d="${half(-1)}" fill="url(#a)"/><path d="${half(1)}" fill="url(#b)"/><g fill="none"><path d="${veins.filter((_, i) => i % 2 === 0).join("")}" stroke="#d6f08f" stroke-width="1.6" opacity=".28"/><path d="${veins.filter((_, i) => i % 2).join("")}" stroke="#13501c" stroke-width="2" opacity=".2"/></g></g>`
    + `<path d="M0 ${h / 2}Q${w / 2} ${h / 2 - 52} ${w - 12} ${h / 2}" fill="none" stroke="#1c5f22" stroke-width="15" opacity=".35" transform="translate(0 5)"/><path d="M0 ${h / 2}Q${w / 2} ${h / 2 - 52} ${w - 12} ${h / 2}" fill="none" stroke="#cfe98a" stroke-width="10"/><path d="M0 ${h / 2 - 2}Q${w / 2} ${h / 2 - 54} ${w - 12} ${h / 2 - 2}" fill="none" stroke="#f1fbc9" stroke-width="3"/></svg>`;
}
/** A square of the same leaf, behind each dish card. */
function tile(): string {
  const veins = (from: number) => Array.from({ length: 26 }, (_, i) => `M${i * 24 + from - 120} 0q60 110 130 240`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="240" viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="a" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#86c843"/><stop offset="1" stop-color="#3a8a30"/></linearGradient></defs><path d="M0 0h400v240H0z" fill="url(#a)"/><g fill="none"><path d="${veins(0)}" stroke="#d6f08f" stroke-width="1.6" opacity=".34"/><path d="${veins(11)}" stroke="#13501c" stroke-width="2.4" opacity=".16"/></g></svg>`;
}

// A drawing has hundreds of shapes, which is slow to paint on a phone, so the site gets finished pictures. Next.js brings sharp.
const sharp = createRequire(createRequire(import.meta.url).resolve("next/package.json"))("sharp");
const folder = new URL("../public/", import.meta.url);
mkdirSync(new URL("food/", folder), { recursive: true });
let bytes = 0;
const save = async (svg: string, file: string, width: number) => {
  bytes += (await sharp(Buffer.from(svg), { density: 200 }).resize({ width }).webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(fileURLToPath(new URL(file, folder)))).size;
};
for (const { name } of DISHES) {
  const draw = DRAW[name];
  if (!draw) throw new Error(`No drawing for ${name}`);
  defs = new Map();
  seed(name);
  const body = draw();
  await save(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="206" viewBox="0 0 200 206"><defs>${[...defs.values()].join("")}</defs>${body}</svg>`, `food/${slug(name)}.webp`, 400);
}
seed("leaf");
await save(leaf(), "leaf.webp", 1600);
await save(tile(), "leaf-tile.webp", 800);
console.log(`${DISHES.length} dishes and the leaf, ${Math.round(bytes / 1024)} KB in all`);
