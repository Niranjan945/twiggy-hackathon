/**
 * Draws the scroll story on one canvas. The food is real 3D, rendered once in Blender from many camera angles
 * (`scripts/biryani.py`), so scrolling turns the camera and a small phone can still keep up.
 */
export type Stage = { stop: () => void; end: () => void };

const PLUM = "#3a0a22", RANI = "#c70f55", CREAM = "#fff4dc", TURMERIC = "#ffb60a";
/** Each scene: when it starts and ends (0 to 1 of the scroll), and its colour. Between two scenes the next colour rises like a curtain. */
const SCENES = [[0, .12, PLUM], [.2, .33, RANI], [.4, .62, CREAM], [.69, .78, PLUM], [.895, 1, TURMERIC]] as const;
const SPOON = 14, PLATE = 22, TURNS = 30, COLUMNS = 6;

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const span = (p: number, from: number, to: number) => { const t = clamp((p - from) / (to - from)); return t * t * (3 - 2 * t); };
const picture = (src: string) => { const image = new Image(); image.decoding = "async"; image.src = src; return image; };
const ready = (image: HTMLImageElement | undefined): image is HTMLImageElement => Boolean(image?.complete && image.naturalWidth);

export function play(story: HTMLElement, reads: readonly string[]): Stage {
  const stage = story.querySelector<HTMLElement>(".stage")!, canvas = story.querySelector("canvas")!, sign = story.querySelector<HTMLElement>(".sign")!;
  const scenes = [...story.querySelectorAll<HTMLElement>(".scene")], quotes = [...story.querySelectorAll<HTMLElement>(".said li")], callouts = [...story.querySelectorAll<HTMLElement>(".callout")];
  const draw = canvas.getContext("2d")!;
  const letters = getComputedStyle(sign).fontFamily;
  let seed = 11;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const phone = innerWidth < 760, step = phone ? 2 : 1;

  // The spoon comes first. The rest loads while the visitor looks at it.
  const spoon: HTMLImageElement[] = [], plate: HTMLImageElement[] = [], sheet: Record<string, HTMLImageElement> = {};
  const file = (n: number) => String(n).padStart(2, "0");
  const first = spoon[0] = picture("/story/spoon/00.webp");
  const grain = picture("/story/grains.webp");
  const later = () => {
    for (let i = step; i < SPOON; i += step) spoon[i] = picture(`/story/spoon/${file(i)}.webp`);
    for (const name of [...reads, "peanut"]) sheet[name] = picture(`/story/${name}.webp`);
    for (let i = 0; i < PLATE; i += step) plate[i] = picture(`/story/plate/${file(i)}.webp`);
    plate[PLATE - 1] ??= picture(`/story/plate/${file(PLATE - 1)}.webp`);
  };
  first.addEventListener("load", later);
  first.addEventListener("error", later);
  /** The camera angle at t: the picture before it, with the next one faded in quickly on top. Until those arrive, the nearest that has. */
  const turned = (all: HTMLImageElement[], count: number, t: number, ...place: [x: number, y: number, s: number, turn: number]) => {
    const exact = (t * (count - 1)) / step, at = Math.floor(exact) * step, next = Math.min(at + step, count - 1);
    let base = all[at];
    for (let d = 1; d < count && !ready(base); d++) base = ready(all[at - d]) ? all[at - d] : all[at + d];
    image(base, ...place);
    if (base === all[at] && next > at) image(all[next], ...place, span(exact % 1, .35, .65));
  };

  const grains = Array.from({ length: phone ? 80 : 170 }, () => {
    const depth = .4 + random() ** 2 * 1.5, left = random() < .5;
    // Near grains keep to the edges, so that they never cover words.
    return { depth, x: depth > 1.1 ? (left ? random() * .07 : .92 + random() * .08) : phone ? random() : .46 + random() * .54, y: random(), wait: random(), turn: random() * 6.28, spin: random() * 8 - 4, kind: Math.floor(random() * 4), a: random() * 6.28, r: .45 + random() * .75, px: random() * 2 - 1, py: random() * 2 - 1 };
  });

  let W = 0, H = 0, D = 1, shown = -1, last = 0, request = 0, visible = true;
  const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  const size = () => { W = stage.clientWidth; H = stage.clientHeight; D = Math.min(devicePixelRatio || 1, 1.75); canvas.width = Math.round(W * D); canvas.height = Math.round(H * D); };
  const wanted = () => { const box = story.getBoundingClientRect(); return clamp(-box.top / Math.max(1, box.height - H)); };

  const image = (from: HTMLImageElement | undefined, x: number, y: number, s: number, turn = 0, alpha = 1, cell?: [number, number, number, number]) => {
    if (!ready(from) || alpha <= .01 || s < 1) return;
    draw.save(); draw.globalAlpha = Math.min(1, alpha); draw.translate(x, y); if (turn) draw.rotate(turn);
    if (cell) { const h = (s * cell[3]) / cell[2]; draw.drawImage(from, ...cell, -s / 2, -h / 2, s, h); } else draw.drawImage(from, -s / 2, -s / 2, s, s);
    draw.restore();
  };
  const thing = (name: string, x: number, y: number, s: number, turned: number, tilt = 0, alpha = 1) => {
    const from = sheet[name];
    if (!ready(from)) return;
    const cell = from.naturalWidth / COLUMNS, n = ((Math.round(turned * TURNS) % TURNS) + TURNS) % TURNS;
    image(from, x, y, s, tilt, alpha, [(n % COLUMNS) * cell, Math.floor(n / COLUMNS) * cell, cell, cell]);
  };

  function paint(p: number, time: number) {
    draw.setTransform(D, 0, 0, D, 0, 0);
    // Colours
    let now = 0;
    SCENES.forEach(([from, , colour], i) => {
      const rise = i === 0 ? 1 : span(p, SCENES[i - 1]![1], from);
      if (rise <= 0) return;
      if (rise > .55) now = i;
      draw.fillStyle = colour;
      if (rise === 1) return draw.fillRect(0, 0, W, H);
      const top = H * (1 - rise) , bend = Math.sin(rise * Math.PI) * H * .22;
      draw.beginPath(); draw.moveTo(0, H); draw.lineTo(0, top + bend * .5); draw.quadraticCurveTo(W / 2, top - bend, W, top + bend * .5); draw.lineTo(W, H); draw.fill();
    });
    if (stage.dataset.scene !== String(now)) stage.dataset.scene = String(now);

    const mx = mouse.x, my = mouse.y, bob = Math.sin(time / 1400);
    // Where things are
    const wide = W > H * 1.05, big = wide ? Math.min(H * 1.12, W * .66) : Math.min(W * 1.12, H * .66);
    const out = span(p, .31, .42), sx = (wide ? W * .72 : W * .55) + mx * 18 + out * W * .2, sy = (wide ? H * .5 : H * .68) + my * 14 + bob * 7 - out * H * 1.25;
    const tip = { x: sx - big * .22, y: sy + big * .1 };
    const cx = wide ? W * .7 : W * .5, cy = wide ? H * .5 : H * .66, ring = wide ? Math.min(W * .17, 250) : W * .26;
    const dish = wide ? Math.min(W * .9, H * 1.5) : Math.min(W * 1.5, H * .95), px = W / 2, py = H * (wide ? .99 : .84) + (1 - span(p, .77, .89)) * H * .8;
    const off = span(p, .6, .7);

    // The question behind the spoon
    const asked = 1 - span(p, .08, .17);
    if (asked > 0) {
      draw.globalAlpha = asked; draw.fillStyle = "#59152f"; draw.textAlign = "center"; draw.textBaseline = "middle"; draw.font = `${Math.round(W * .27)}px ${letters}`;
      draw.fillText(sign.textContent!, W / 2 - mx * 14, (wide ? H * .55 : H * .66) - p * H * 1.4 - my * 10); draw.globalAlpha = 1;
    }

    /** On a phone the title stands above the column, so food fades out before it gets there. */
    const clear = (y: number) => (wide ? 1 : clamp((y - H * .33) / (H * .1)));

    // Grains: on the spoon, poured, around the column, then onto the plate
    const grainAt = (g: (typeof grains)[number]) => {
      const pour = clamp((p - .035 - g.wait * .1) / .13), swirl = span(p, .35 + g.wait * .05, .45 + g.wait * .05), land = clamp((p - .785 - g.wait * .05) / .075);
      const drift = time * .000012 * g.depth;
      let x = mix(tip.x + g.px * big * .13, g.x * W, pour), y = mix(tip.y + g.py * big * .03, ((g.y + drift + p * g.depth * 1.6) % 1.2 - .1) * H, pour * pour);
      const a = g.a + p * 26 + time * .00012, hx = cx + Math.cos(a) * ring * g.r * 1.5, hy = cy + (g.y - .5) * H * 1.7 + Math.sin(a) * 18 - off * H * 1.8;
      x = mix(x, hx, swirl); y = mix(y, hy, swirl);
      let alpha = clamp(pour * 6) * (swirl > 0 ? mix(1, clear(y), swirl) : 1);
      if (p > .77) { x = mix(g.x * W, px + g.px * dish * .2, land); y = mix(-H * .15, py - dish * .12 + g.py * dish * .08, land * land); alpha = land <= 0 ? 0 : 1 - span(land, .82, 1); }
      return { x: x + mx * 26 * g.depth, y: y + my * 20 * g.depth, a: g.turn + p * g.spin * 5 + time * .0002 * g.spin, alpha };
    };
    const rice = (near: boolean) => {
      if (!ready(grain)) return;
      const cell = grain.naturalWidth / 4;
      for (const g of grains) if (g.depth > 1.1 === near) { const at = grainAt(g); image(grain, at.x, at.y, (phone ? 24 : 34) * g.depth, at.a, at.alpha * (near ? .95 : .9), [g.kind * cell, 0, cell, grain.naturalHeight]); }
    };
    rice(false);

    // The spoon turns with the camera, tips and leaves
    if (out < 1) turned(spoon, SPOON, clamp(p / .34), sx, sy, big, -.05 + bob * .012 + mx * .02 - span(p, .04, .2) * .5 + span(p, .2, .36) * .35);

    // The column of ingredients with what Genie reads there
    const along = mix(-1.3, reads.length + .4, clamp((p - .385) / .28)), gap = H * (wide ? .34 : .27), each = wide ? Math.min(H * .44, 400) : W * .5;
    const inColumn = p > .34 && p < .75;
    const places = reads.map((name, i) => { const a = i * 2.5 + p * 9; return { name, i, x: cx + Math.cos(a) * ring * .55, y: cy + (i - along) * gap - off * H * .3, z: Math.sin(a) }; });
    for (const c of [...places].sort((a, b) => a.z - b.z)) if (inColumn && c.y > -each && c.y < H + each) thing(c.name, c.x + mx * 20, c.y + my * 14 + Math.sin(time / 900 + c.i) * 6, each * (.9 + c.z * .16), p * 5 + c.i * .13 + time * .00004, 0, clear(c.y));
    for (const c of places) {
      const el = callouts[c.i]!, right = wide ? c.i % 2 === 0 : c.x < cx, near = inColumn ? clamp(1.7 - Math.abs(c.y - cy) / (gap * .8)) * span(p, .4, .43) * (1 - span(p, .61, .64)) : 0;
      el.style.opacity = String(near);
      if (near <= 0) continue;
      const edge = c.x + (right ? 1 : -1) * each * .27, reach = wide ? Math.max(70, W * .055) : 14, tx = edge + (right ? reach : -reach);
      el.style.transform = `translate(${right ? tx + 10 : tx - 10}px, ${c.y}px) translate(${right ? "0" : "-100%"}, -50%)`;
      el.style.textAlign = right ? "left" : "right";
      draw.globalAlpha = near; draw.strokeStyle = PLUM; draw.lineWidth = 1.5; draw.beginPath(); draw.moveTo(edge, c.y); draw.lineTo(tx, c.y); draw.stroke(); draw.beginPath(); draw.arc(edge, c.y, 3.5, 0, 7); draw.fillStyle = PLUM; draw.fill(); draw.globalAlpha = 1;
    }

    // The peanut comes in, hits something it cannot pass, and goes
    const come = clamp((p - .66) / .075), gone = clamp((p - .755) / .075);
    if (come > 0 && gone < 1) {
      const x = mix(mix(W * 1.25, wide ? W * .7 : W * .5, 1 - (1 - come) ** 3), W * 1.35, gone * gone), y = mix(mix(H * .1, wide ? H * .5 : H * .68, come), wide ? -H * .5 : H * .5, gone) - Math.sin(gone * 3) * H * .08;
      // Rings, where it was stopped
      if (gone > 0) for (const late of [0, .22]) { const t = clamp(gone * 1.6 - late); if (t > 0 && t < 1) { draw.globalAlpha = 1 - t; draw.strokeStyle = TURMERIC; draw.lineWidth = 5 * (1 - t) + 1; draw.beginPath(); draw.arc(wide ? W * .7 : W * .5, wide ? H * .5 : H * .68, Math.min(W, H) * (.2 + t * .4), 0, 7); draw.stroke(); draw.globalAlpha = 1; } }
      thing("peanut", x + mx * 24, y + my * 18 + bob * 6, Math.min(W, H) * (wide ? .62 : .7), come * .7 + p * 3 + gone * 1.6, gone * 2.2);
    }

    // The plate rises while the camera climbs above it, and everything lands on it
    if (p > .77) {
      turned(plate, PLATE, span(p, .8, .985) * ((wide ? 10 : 16) / (PLATE - 1)), px + mx * 10, py + my * 8, dish, (1 - span(p, .8, 1)) * -.12);
      reads.forEach((name, i) => { const t = clamp((p - .775 - i * .006) / .085), a = i * .8; if (t > 0 && t < 1) thing(name, mix(W * ((i * .37 + .08) % 1), px + Math.cos(a) * dish * .16, t), mix(-each, py - dish * .15 + Math.sin(a) * dish * .05, t * t), mix(each * .95, dish * .1, t), t * 1.6 + i * .2, 0, 1 - span(t, .86, 1)); });
    }
    rice(true);

    // Words
    SCENES.forEach(([from, to], i) => {
      const el = scenes[i]!, enter = i === 0 ? 1 : span(p, from - .025, from + .02), leave = i === SCENES.length - 1 ? 0 : span(p, to - .015, to + .03), seen = enter * (1 - leave);
      el.style.opacity = String(seen); el.style.translate = `0 ${(1 - enter) * 60 - leave * 60}px`; el.classList.toggle("on", seen > .5);
    });
    quotes.forEach((el, i) => { const t = span(p, .205 + i * .025, .24 + i * .025); el.style.opacity = String(t); el.style.translate = `${(1 - t) * -50}px 0`; });
  }

  function tick(time: number) {
    request = visible && !document.hidden ? requestAnimationFrame(tick) : 0;
    const passed = Math.min(64, time - last || 16), aim = wanted();
    last = time;
    shown = shown < 0 ? aim : shown + (aim - shown) * (1 - Math.exp(-passed / 130));
    mouse.x += (mouse.tx - mouse.x) * .06; mouse.y += (mouse.ty - mouse.y) * .06;
    paint(shown, time);
  }
  const wake = () => { if (!request && visible && !document.hidden) { last = 0; request = requestAnimationFrame(tick); } };
  const move = (e: PointerEvent) => { if (e.pointerType === "mouse") { mouse.tx = (e.clientX / W) * 2 - 1; mouse.ty = (e.clientY / H) * 2 - 1; } };
  const watch = new IntersectionObserver(([entry]) => { visible = entry!.isIntersecting; wake(); });
  const resize = new ResizeObserver(size);
  size(); resize.observe(stage); watch.observe(stage); addEventListener("pointermove", move); document.addEventListener("visibilitychange", wake);
  story.classList.add("playing"); wake();
  return {
    stop() { cancelAnimationFrame(request); request = 0; visible = false; watch.disconnect(); resize.disconnect(); removeEventListener("pointermove", move); document.removeEventListener("visibilitychange", wake); story.classList.remove("playing"); for (const el of [...scenes, ...quotes, ...callouts]) el.removeAttribute("style"); },
    /** The form stands at the end, so someone who reaches it with the keyboard is taken there. */
    end() { if (wanted() < .97) scrollTo({ top: story.offsetTop + story.offsetHeight - innerHeight }); },
  };
}
