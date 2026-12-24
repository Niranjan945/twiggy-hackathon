"use client";

import { useEffect, useRef, useState } from "react";
import type { Scene } from "./scene";

/** The 3D genie and its dabba. Without WebGL, a drawing takes its place. `hop` makes it jump whenever the value changes. */
export function Dabba({ tier = -1, sealed = false, hop = 0, onTap }: { tier?: number; sealed?: boolean; hop?: number; onTap?: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<Scene | null>(null);
  const latest = useRef({ tier, sealed });
  const press = useRef({ x: 0, y: 0 });
  const [state, setState] = useState<"loading" | "ready" | "flat">("loading");
  latest.current = { tier, sealed };

  useEffect(() => {
    let gone = false;
    const flat = () => { if (gone) return; scene.current?.dispose(); scene.current = null; setState("flat"); };
    // Someone saving data gets the drawing instead of a large download.
    if ((navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return flat();
    // The 3D code is a separate download, so the words on the page never wait for it.
    import("./scene").then(({ createScene }) => {
      if (gone || !host.current) return;
      scene.current = createScene(host.current, matchMedia("(prefers-reduced-motion: reduce)").matches, flat);
      scene.current.pose(latest.current);
      setState("ready");
    }).catch(flat);
    return () => { gone = true; scene.current?.dispose(); scene.current = null; };
  }, []);
  useEffect(() => { scene.current?.pose({ tier, sealed }); }, [tier, sealed]);
  useEffect(() => { if (hop) scene.current?.hop(); }, [hop]);

  return (
    <div className={`dabba ${state}`} ref={host} aria-hidden="true"
      onPointerDown={(e) => { press.current = { x: e.clientX, y: e.clientY }; }}
      onClick={(e) => { if (Math.hypot(e.clientX - press.current.x, e.clientY - press.current.y) < 6) { scene.current?.hop(); onTap?.(); } }}>
      {state === "flat" && <FlatDabba />}
    </div>
  );
}

function FlatDabba() {
  return (
    <svg viewBox="0 0 200 240">
      <ellipse cx="100" cy="226" rx="78" ry="9" fill="#2b0a1f" opacity=".25" />
      <path d="M100 106c-30-14 24-26-6-44" fill="none" stroke="#fffaf0" strokeWidth="26" strokeLinecap="round" />
      <circle cx="100" cy="48" r="27" fill="#fffaf0" />
      <path d="M72 40c4-30 52-30 56 0-18 8-38 8-56 0z" fill="#d7261b" /><circle cx="100" cy="35" r="5" fill="#0f8f5a" />
      <circle cx="91" cy="51" r="3.4" fill="#2b0a1f" /><circle cx="109" cy="51" r="3.4" fill="#2b0a1f" />
      <path d="M84 57c4 8 12 6 16 2 4 4 12 6 16-2" fill="none" stroke="#2b0a1f" strokeWidth="3.6" strokeLinecap="round" />
      {[104, 144, 184].map((y) => <g key={y}><rect x="38" y={y} width="124" height="38" rx="7" fill="#e3e0dc" /><rect x="34" y={y} width="132" height="8" rx="4" fill="#fff" /><rect x="50" y={y + 13} width="12" height="20" rx="6" fill="#fff" opacity=".8" /></g>)}
    </svg>
  );
}
