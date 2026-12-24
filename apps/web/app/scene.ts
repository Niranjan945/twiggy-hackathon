// The genie's home: a steel dabba (tiffin box), drawn entirely in code. No models or images to download.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

export type Pose = { /** Tier that slides out to show its food, or -1. */ tier: number; /** Lid on, genie inside. */ sealed: boolean };
export type Scene = { pose: (pose: Pose) => void; hop: () => void; dispose: () => void };

const TIER = 0.69;
const INK = 0x2b0a1f;
const { sin, cos, PI, random } = Math;

/** A tube whose thickness changes along its length: chillies, arms, moustache, the genie's body. `level` keeps every ring flat, so a thick tube can't fold into itself where it bends. */
function taper(points: number[][], radius: (t: number) => number, segments = 48, sides = 18, level = false) {
  const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const { normals, binormals } = curve.computeFrenetFrames(segments, false);
  if (level) for (let i = 0; i <= segments; i++) { normals[i].set(1, 0, 0); binormals[i].set(0, 0, -1); }
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const centre = curve.getPointAt(t);
    const r = Math.max(0.001, radius(t));
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * PI * 2;
      const p = centre.clone().addScaledVector(normals[i], cos(a) * r).addScaledVector(binormals[i], sin(a) * r);
      position.push(p.x, p.y, p.z);
      if (i < segments && j < sides) {
        const k = i * (sides + 1) + j;
        index.push(k, k + 1, k + sides + 1, k + 1, k + sides + 2, k + sides + 1);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // Each ring starts and ends at the same point; share the normal there, or the join shows as a line.
  const normal = geometry.attributes.normal;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (let i = 0; i <= segments; i++) {
    const start = i * (sides + 1);
    a.fromBufferAttribute(normal, start).add(b.fromBufferAttribute(normal, start + sides)).normalize();
    normal.setXYZ(start, a.x, a.y, a.z);
    normal.setXYZ(start + sides, a.x, a.y, a.z);
  }
  return geometry;
}

const matte = (color: number, roughness = 0.55) => new THREE.MeshStandardMaterial({ color, roughness, side: THREE.DoubleSide });
const steel = new THREE.MeshStandardMaterial({ color: 0xf4f2ef, metalness: 1, roughness: 0.24, side: THREE.DoubleSide });

function mesh(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  parent.add(m);
  return m;
}

const lathe = (profile: number[][]) => new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), 96);

function leafGeometry(size: number) {
  const s = new THREE.Shape();
  s.moveTo(0, -size);
  s.bezierCurveTo(size * 0.9, -size * 0.5, size * 0.7, size * 0.6, 0, size);
  s.bezierCurveTo(-size * 0.7, size * 0.6, -size * 0.9, -size * 0.5, 0, -size);
  const g = new THREE.ShapeGeometry(s, 12);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.abs(p.getX(i)) * 0.55 - (p.getY(i) / size) ** 2 * size * 0.25);
  g.computeVertexNormals();
  return g;
}

const chilliGeometry = () => taper([[0, 0, 0], [0.12, -0.32, 0], [0.1, -0.68, 0.04], [-0.1, -1, 0.1]], (t) => 0.135 * Math.sqrt(1 - t) * Math.min(1, 0.55 + t * 5), 30, 14);
function chilli(color = 0xd7261b) {
  const g = new THREE.Group();
  mesh(g, chilliGeometry(), new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, clearcoat: 0.8, side: THREE.DoubleSide }));
  mesh(g, new THREE.ConeGeometry(0.1, 0.1, 10), matte(0x3f8a34), 0, 0.02);
  mesh(g, taper([[0, 0.04, 0], [0.02, 0.18, 0], [0.1, 0.28, 0]], () => 0.026, 10, 8), matte(0x3f8a34));
  for (const part of g.children) part.position.y += 0.4; // Turn around the middle, not the stalk.
  return g;
}

function lemon() {
  const g = new THREE.Group();
  mesh(g, new THREE.CylinderGeometry(0.34, 0.34, 0.1, 40), matte(0xf3c51b)).rotation.x = PI / 2;
  for (const z of [0.052, -0.052]) {
    mesh(g, new THREE.CircleGeometry(0.3, 40), matte(0xfff3b8), 0, 0, z);
    for (let i = 0; i < 8; i++) mesh(g, new THREE.CircleGeometry(0.255, 8, (i / 8) * PI * 2 + 0.06, PI / 4 - 0.12), matte(0xffdc45, 0.3), 0, 0, z * 1.08);
  }
  return g;
}

function tierBox() {
  const g = new THREE.Group();
  mesh(g, lathe([[0, 0], [1.08, 0], [1.18, 0.05], [1.2, 0.12], [1.2, 0.2], [1.225, 0.23], [1.2, 0.26], [1.2, 0.6], [1.26, 0.64], [1.26, 0.7], [1.21, 0.72], [1.15, 0.7], [1.13, 0.6], [1.12, 0.1], [0, 0.07]]), steel);
  return g;
}

/** Scatters small copies of one shape. */
function scatter(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, count: number, place: (o: THREE.Object3D, i: number) => number | void) {
  const many = new THREE.InstancedMesh(geometry, material, count);
  const o = new THREE.Object3D();
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    o.scale.setScalar(1);
    const color = place(o, i);
    o.updateMatrix();
    many.setMatrixAt(i, o.matrix);
    if (typeof color === "number") many.setColorAt(i, c.set(color));
  }
  parent.add(many);
}

function leaves(parent: THREE.Object3D, spots: number[][], size = 0.17) {
  const green = matte(0x3c9a3a, 0.5);
  for (const [x, y, z, turn] of spots) mesh(parent, leafGeometry(size), green, x, y, z).rotation.set(-PI / 2 + 0.25, 0, turn);
}

function gulabJamun() {
  const g = tierBox();
  mesh(g, new THREE.CircleGeometry(1.13, 64), new THREE.MeshPhysicalMaterial({ color: 0xd98518, roughness: 0.08, clearcoat: 1 }), 0, 0.46).rotation.x = -PI / 2;
  const brown = new THREE.MeshPhysicalMaterial({ color: 0x7a2c0c, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.15 });
  const spots = [[0, 0], ...Array.from({ length: 6 }, (_, i) => [cos((i / 6) * PI * 2) * 0.72, sin((i / 6) * PI * 2) * 0.72])];
  for (const [x, z] of spots) mesh(g, new THREE.SphereGeometry(0.33, 32, 24), brown, x, 0.52, z);
  scatter(g, new THREE.BoxGeometry(0.07, 0.025, 0.035), matte(0x8fbf3f), 46, (o) => {
    const [x, z] = spots[Math.floor(random() * spots.length)];
    const a = random() * PI * 2;
    const r = random() * 0.17;
    o.position.set(x + cos(a) * r, 0.52 + Math.sqrt(0.33 ** 2 - r * r) + 0.01, z + sin(a) * r);
    o.rotation.set(0, random() * PI, 0);
  });
  return g;
}

function paneerCurry() {
  const g = tierBox();
  mesh(g, new THREE.CircleGeometry(1.13, 64), new THREE.MeshPhysicalMaterial({ color: 0xe04a10, roughness: 0.22, clearcoat: 0.9 }), 0, 0.5).rotation.x = -PI / 2;
  const paneer = matte(0xfff0cf, 0.6);
  for (const [x, z, turn] of [[-0.55, 0.35, 0.3], [0.1, 0.62, 0.9], [0.66, 0.2, 0.2], [0.45, -0.5, 0.7], [-0.2, -0.7, 0.1], [-0.75, -0.25, 1], [0.05, -0.05, 0.5]]) {
    mesh(g, new RoundedBoxGeometry(0.36, 0.26, 0.36, 3, 0.05), paneer, x, 0.54, z).rotation.set(0.12, turn, 0.1);
  }
  const swirl = Array.from({ length: 40 }, (_, i) => [cos(i * 0.36) * (0.2 + i * 0.02), 0.51, sin(i * 0.36) * (0.2 + i * 0.02)]);
  mesh(g, taper(swirl, (t) => 0.035 * sin(PI * Math.min(1, t + 0.08)), 160, 8), matte(0xfff6e4, 0.35));
  leaves(g, [[0.05, 0.72, 0.05, 0.4], [0.22, 0.72, -0.08, 2], [-0.5, 0.72, 0.4, 3.4], [0.62, 0.72, 0.24, 5]]);
  return g;
}

function biryani() {
  const g = tierBox();
  const height = (r: number) => 0.52 + 0.3 * (1 - (r / 1.13) ** 2);
  const under = mesh(g, new THREE.SphereGeometry(1.12, 40, 16, 0, PI * 2, 0, PI / 2), matte(0xf0b23a, 0.9), 0, 0.5);
  under.scale.y = 0.27;
  const colours = [0xfff4d6, 0xfff4d6, 0xffe39a, 0xffc53d, 0xf28a1c];
  scatter(g, new THREE.CapsuleGeometry(0.021, 0.12, 3, 6), new THREE.MeshStandardMaterial({ roughness: 0.6 }), 1700, (o) => {
    const r = Math.sqrt(random()) * 1.09;
    const a = random() * PI * 2;
    o.position.set(cos(a) * r, height(r) + random() * 0.035, sin(a) * r);
    o.rotation.set(PI / 2 + (random() - 0.5) * 0.9, random() * 0.5, random() * PI);
    return colours[Math.floor(random() * colours.length)];
  });
  scatter(g, new THREE.TorusGeometry(0.09, 0.018, 6, 16, 4.4), new THREE.MeshStandardMaterial({ color: 0x8a3b12, roughness: 0.5 }), 26, (o) => {
    const r = 0.25 + random() * 0.7;
    const a = random() * PI * 2;
    o.position.set(cos(a) * r, height(r) + 0.05, sin(a) * r);
    o.rotation.set(random() * 1.4, random() * 3, random() * 3);
  });
  leaves(g, [[-0.5, 0.86, 0.35, 0.6], [-0.36, 0.88, 0.48, 2.2], [0.6, 0.82, -0.1, 4], [0.35, 0.85, 0.6, 1.2]], 0.16);
  return g;
}

/** Made of steam, with a turban and a moustache. */
function genie() {
  const g = new THREE.Group();
  const steam = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.6, emissive: 0xf3f0ff, emissiveIntensity: 0.22, side: THREE.DoubleSide });
  const ink = matte(INK, 0.25);
  const red = matte(0xd7261b, 0.6);
  mesh(g, taper([[0, -0.5, 0], [0.3, -0.1, 0.08], [-0.1, 0.36, 0.03], [0.03, 0.85, 0], [0, 1.45, 0]], (t) => (t < 0.76 ? 0.07 + 0.49 * sin((t / 0.76) * PI / 2) ** 2.2 : 0.2 + 0.36 * cos(((t - 0.76) / 0.24) * PI / 2) ** 0.8), 110, 40, true), steam);

  const head = new THREE.Group();
  head.position.y = 1.72;
  g.add(head);
  mesh(head, new THREE.SphereGeometry(0.56, 48, 36), steam).scale.set(1.05, 0.95, 0.98);
  const eyes: THREE.Object3D[] = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * 0.2, 0.05, 0.505);
    mesh(eye, new THREE.SphereGeometry(0.075, 20, 16), ink).scale.set(0.85, 1.25, 0.5);
    mesh(eye, new THREE.SphereGeometry(0.024, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), 0.02, 0.04, 0.035);
    head.add(eye);
    eyes.push(eye);
    mesh(head, new THREE.SphereGeometry(0.095, 18, 12), matte(0xffa28a, 0.9), side * 0.36, -0.1, 0.4).scale.set(1, 0.65, 0.3);
    // One side of the moustache, curling up at the end.
    mesh(head, taper([[0, -0.12, 0.555], [side * 0.14, -0.17, 0.56], [side * 0.29, -0.12, 0.5], [side * 0.34, 0, 0.47], [side * 0.28, 0.02, 0.5]], (t) => 0.052 * (1 - t) ** 0.6 + 0.006, 28, 10), ink);
    mesh(g, new THREE.SphereGeometry(0.1, 16, 12), steam, side * 0.55, 1.62, 0);
  }
  const smile = mesh(head, new THREE.TorusGeometry(0.1, 0.02, 8, 20, PI), ink, 0, -0.21, 0.525);
  smile.rotation.set(0.35, 0, PI);

  const turban = new THREE.Group();
  turban.position.set(0, 0.32, -0.03);
  turban.rotation.x = -0.12;
  head.add(turban);
  mesh(turban, new THREE.SphereGeometry(0.5, 36, 24), red, 0, 0.12).scale.set(1.02, 0.72, 1.02);
  for (let i = 0; i < 4; i++) {
    const wrap = mesh(turban, new THREE.TorusGeometry(0.47 - i * 0.055, 0.115, 14, 48), i % 2 ? matte(0xf2a900, 0.6) : red, 0, 0.02 + i * 0.11);
    wrap.rotation.set(PI / 2 + (i % 2 ? 0.14 : -0.14), (i % 2 ? 0.16 : -0.16), 0);
  }
  mesh(turban, new THREE.SphereGeometry(0.095, 20, 16), new THREE.MeshPhysicalMaterial({ color: 0x0f8f5a, roughness: 0.1, clearcoat: 1 }), 0, 0.2, 0.56);
  mesh(turban, leafGeometry(0.24), matte(0x3c9a3a, 0.5), 0, 0.52, 0.47).rotation.x = -0.15;

  const arm = (side: number) => {
    const a = new THREE.Group();
    a.position.set(side * 0.4, 1.2, 0.05);
    mesh(a, taper([[0, 0, 0], [side * 0.3, -0.06, 0.12], [side * 0.52, 0.16, 0.2], [side * 0.56, 0.4, 0.2]], (t) => 0.15 - t * 0.055, 24, 14), steam);
    mesh(a, new THREE.SphereGeometry(0.14, 20, 16), steam, side * 0.57, 0.48, 0.2);
    g.add(a);
    return a;
  };
  return { group: g, head, eyes, left: arm(-1), right: arm(1) };
}

function softDot(inner: string, outer: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d")!;
  const fill = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  fill.addColorStop(0, inner);
  fill.addColorStop(1, outer);
  c.fillStyle = fill;
  c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/** What the steel reflects: a warm room with a few long, soft windows. */
function kitchen() {
  const room = new THREE.Scene();
  const wall = new THREE.SphereGeometry(10, 48, 32);
  const p = wall.attributes.position;
  const colours: number[] = [];
  const c = new THREE.Color();
  const [floor, middle, ceiling] = [new THREE.Color(0x6e625c), new THREE.Color(0xb9b0a8), new THREE.Color(0xfffaf2)];
  for (let i = 0; i < p.count; i++) {
    const h = p.getY(i) / 10;
    c.copy(middle).lerp(h < 0 ? floor : ceiling, Math.min(1, Math.abs(h) * 1.5));
    colours.push(c.r, c.g, c.b);
  }
  wall.setAttribute("color", new THREE.Float32BufferAttribute(colours, 3));
  mesh(room, wall, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide }));
  for (const [turn, width, light] of [[-0.75, 2.6, 5], [0.6, 1.1, 4], [2.4, 3, 2.5]]) {
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.98, 0.94).multiplyScalar(light), side: THREE.DoubleSide });
    mesh(room, new THREE.PlaneGeometry(width, 11), glow, sin(turn) * 8, 2, cos(turn) * 8).rotation.y = turn;
  }
  return room;
}

function free(root: THREE.Object3D) {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh || o instanceof THREE.Sprite)) return;
    o.geometry.dispose();
    const material = o.material as THREE.MeshStandardMaterial;
    material.map?.dispose();
    material.dispose();
  });
}

/** Draws into `host` until disposed. Throws if the browser has no WebGL, and calls `onLost` if the graphics chip gives up later. */
export function createScene(host: HTMLElement, still: boolean, onLost: () => void): Scene {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 0.95;
  host.append(renderer.domElement);
  renderer.domElement.addEventListener("webglcontextlost", onLost);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = kitchen();
  const environment = pmrem.fromScene(room, 0.02).texture;
  scene.environment = environment;
  free(room);
  scene.environmentIntensity = 0.7;
  const sun = new THREE.DirectionalLight(0xfff0d8, 1.7);
  sun.position.set(-4, 7, 6);
  const rim = new THREE.DirectionalLight(0xffb45a, 1.2);
  rim.position.set(5, 2, -4);
  scene.add(sun, rim);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 60);

  const world = new THREE.Group();
  world.position.y = -2.75;
  scene.add(world);
  const shadow = mesh(world, new THREE.PlaneGeometry(4.8, 4.8), new THREE.MeshBasicMaterial({ map: softDot("rgba(60,10,20,.5)", "rgba(60,10,20,0)"), transparent: true, depthWrite: false }), 0, -0.03);
  shadow.rotation.x = -PI / 2;

  const box = new THREE.Group();
  world.add(box);
  const tiers = [gulabJamun(), paneerCurry(), biryani()];
  box.add(...tiers);
  const lid = new THREE.Group();
  mesh(lid, lathe([[1.27, -0.06], [1.28, 0.04], [1.2, 0.1], [0.9, 0.16], [0.86, 0.2], [0.5, 0.24], [0, 0.25]]), steel);
  mesh(lid, lathe([[0, 0.5], [0.12, 0.48], [0.16, 0.4], [0.07, 0.32], [0.09, 0.24]]), steel);
  box.add(lid);
  // The clamp and handle that hold a closed dabba together.
  const frame = new THREE.Group();
  const bar = (points: number[][], r: number) => mesh(frame, taper(points, () => r, 40, 12), steel);
  for (const s of [-1, 1]) bar([[s * 1.33, 0.05, 0], [s * 1.34, 1.2, 0], [s * 1.33, 2.4, 0]], 0.045);
  bar([[-1.33, 2.38, 0], [-1.1, 2.85, 0], [0, 3.05, 0], [1.1, 2.85, 0], [1.33, 2.38, 0]], 0.055);
  mesh(frame, new THREE.CapsuleGeometry(0.1, 0.8, 8, 20), matte(0xd7261b, 0.4), 0, 3.05).rotation.z = PI / 2;
  box.add(frame);
  // The tray the tiers stand on. The handle turns on its two pins.
  const tray = new THREE.Group();
  mesh(tray, lathe([[0, -0.02], [1.34, -0.02], [1.38, 0.03], [1.36, 0.12], [1.3, 0.12], [1.28, 0.03]]), steel);
  for (const s of [-1, 1]) mesh(tray, new THREE.CylinderGeometry(0.1, 0.1, 0.14, 24), steel, s * 1.38, 0.1).rotation.z = PI / 2;
  box.add(tray);

  const spirit = genie();
  box.add(spirit.group);

  const puff = softDot("rgba(255,255,255,.55)", "rgba(255,255,255,0)");
  const steamPuffs = Array.from({ length: 12 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, transparent: true, depthWrite: false }));
    s.userData.at = i / 12;
    box.add(s);
    return s;
  });

  const garnish = new THREE.Group();
  world.add(garnish);
  const floating: [THREE.Object3D, number, number, number, number][] = [
    [chilli(), -2.35, 4.2, -1.9, 1.15], [chilli(0x2f9a3e), 2.1, 3.3, -0.8, 1], [lemon(), 2.05, 4.75, -1, 1], [lemon(), -2.2, 1.25, -0.4, 0.8],
    [chilli(), 2.25, 1.9, -0.5, 0.8], [mesh(garnish, leafGeometry(0.3), matte(0x3c9a3a, 0.5)), -1.75, 3, 0.3, 1], [mesh(garnish, leafGeometry(0.26), matte(0x3c9a3a, 0.5)), 1.45, 5.2, 0, 1],
    [mesh(garnish, leafGeometry(0.22), matte(0x57ad3c, 0.5)), -1.3, 5.35, -0.5, 1],
  ];
  for (const [o, x, y, z, s] of floating) { garnish.add(o); o.position.set(x, y, z); o.scale.setScalar(s); o.rotation.set(random() * 2, random() * 2, random() * 3); }

  // ---- Movement: everything eases towards its place for the current pose.
  let pose: Pose = { tier: -1, sealed: false };
  let first = true;
  let jump = 0;
  const pointer = new THREE.Vector2();
  let spin = 0;
  let speed = 0;
  let dragging = false;
  const ease = (from: number, to: number, dt: number, rate = 4.5) => (still || first ? to : THREE.MathUtils.damp(from, to, rate, dt));
  function move(o: THREE.Object3D, dt: number, x: number, y: number, z: number, rx = 0, rz = 0, scale = 1, rate = 4.5) {
    o.position.set(ease(o.position.x, x, dt, rate), ease(o.position.y, y, dt, rate), ease(o.position.z, z, dt, rate));
    o.rotation.x = ease(o.rotation.x, rx, dt, rate);
    o.rotation.z = ease(o.rotation.z, rz, dt, rate);
    o.scale.setScalar(ease(o.scale.x, scale, dt, rate));
  }

  function draw(time: number, dt: number) {
    const { tier, sealed } = pose;
    const showing = tier >= 0;
    tiers.forEach((t, i) => {
      if (i === tier) move(t, dt, 0, 1.75, 2.1, 0.82, 0, 1.12);
      else move(t, dt, 0, i * TIER + (showing && i > tier ? 0.12 : 0), showing ? -0.9 : 0, 0, 0, showing ? 0.92 : 1);
      t.rotation.y += still ? 0 : dt * (i === tier ? 0.25 : 0);
    });
    if (sealed) move(lid, dt, 0, 3 * TIER + 0.02, 0, 0, 0, 1, 7);
    else move(lid, dt, 1.72, 1.12, -0.35 - (showing ? 0.9 : 0), 0.1, -1.28);
    frame.rotation.x = ease(frame.rotation.x, sealed ? 0 : -1.5, dt, 5);
    frame.position.z = tray.position.z = ease(frame.position.z, showing ? -0.9 : 0, dt);

    const bob = still ? 0 : sin(time * 1.7) * 0.07;
    if (sealed) move(spirit.group, dt, 0, 1.2, 0, 0, 0, 0.001, 9);
    else if (showing) move(spirit.group, dt, -0.95, 3.15 + bob, -0.9, 0, 0.1, 0.78);
    else move(spirit.group, dt, 0, 2.5 + bob, 0, 0, still ? 0 : sin(time * 0.9) * 0.04, 1.06, 3.2);
    spirit.group.visible = spirit.group.scale.x > 0.02;
    spirit.group.rotation.y = -spin * 0.8;
    spirit.head.rotation.y = ease(spirit.head.rotation.y, pointer.x * 0.55, dt);
    spirit.head.rotation.x = ease(spirit.head.rotation.x, showing ? 0.35 : -pointer.y * 0.3, dt);
    const blink = !still && time % 3.8 < 0.13 ? 0.12 : 1;
    for (const eye of spirit.eyes) eye.scale.y = blink;
    spirit.right.rotation.z = still ? 0 : 0.12 + sin(time * 4.2) * 0.16;
    spirit.left.rotation.z = still ? 0 : -0.1 + sin(time * 1.6) * 0.08;

    jump = Math.max(0, jump - dt * 1.7);
    box.position.y = still ? 0 : sin(jump * PI) * 0.42;
    box.rotation.z = still ? 0 : sin(jump * PI * 4) * 0.05;
    if (!dragging) { speed = THREE.MathUtils.damp(speed, 0, 2, dt); spin = THREE.MathUtils.damp(spin + speed * dt, 0, 0.9, dt); }
    box.rotation.y = spin + pointer.x * 0.22;
    shadow.scale.setScalar(1 - box.position.y * 0.3);

    for (const s of steamPuffs) {
      const t = (s.userData.at + time * 0.11) % 1;
      s.position.set(sin(t * 7 + s.userData.at * 20) * 0.45, 2.2 + t * 2.6, -0.35);
      s.scale.setScalar(0.5 + t * 1.5);
      s.material.opacity = sealed ? 0 : sin(t * PI) * 0.6;
    }
    floating.forEach(([o, x, y], i) => {
      if (still) return;
      o.position.y = y + sin(time * 0.8 + i * 1.7) * 0.16;
      o.position.x = x + pointer.x * (0.1 + (i % 3) * 0.08);
      o.rotation.y += dt * (0.25 + (i % 3) * 0.12);
      o.rotation.x += dt * 0.1;
    });
    first = false;
    renderer.render(scene, camera);
  }

  // ---- Only runs while visible, so it costs nothing further down the page.
  const clock = new THREE.Timer();
  let frameId = 0;
  let frames = 0;
  let since = 0;
  function tick() {
    frameId = requestAnimationFrame(tick);
    clock.update();
    // Below 30 frames a second, draw fewer pixels. Checked once, after the start-up work is over.
    frames++;
    if (frames === 20) since = performance.now();
    if (frames === 80 && performance.now() - since > 2_000 && renderer.getPixelRatio() > 1) renderer.setPixelRatio(1);
    draw(still ? 0 : clock.getElapsed(), Math.min(clock.getDelta(), 0.05));
  }
  const watch = new IntersectionObserver(([entry]) => {
    cancelAnimationFrame(frameId);
    if (entry.isIntersecting) tick();
  });
  watch.observe(host);
  const size = new ResizeObserver(() => {
    const { clientWidth: w, clientHeight: h } = host;
    if (!w || !h) return;
    renderer.setSize(w, h);
    camera.aspect = w / h;
    // Step back on narrow screens so that nothing is cut off at the sides.
    camera.position.set(0, 1.5, 12.2 * Math.max(1, 0.9 / camera.aspect));
    camera.lookAt(0, -0.05, 0);
    camera.updateProjectionMatrix();
  });
  size.observe(host);

  const onMove = (e: PointerEvent) => {
    pointer.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    if (dragging) { spin += e.movementX * 0.011; speed = e.movementX * 0.35; }
  };
  const onDown = () => { dragging = true; };
  const onUp = () => { dragging = false; };
  addEventListener("pointermove", onMove);
  addEventListener("pointerup", onUp);
  addEventListener("pointercancel", onUp);
  host.addEventListener("pointerdown", onDown);

  return {
    pose: (next) => { pose = next; },
    hop: () => { jump = 1; },
    dispose() {
      cancelAnimationFrame(frameId);
      watch.disconnect();
      size.disconnect();
      removeEventListener("pointermove", onMove);
      removeEventListener("pointerup", onUp);
      removeEventListener("pointercancel", onUp);
      host.removeEventListener("pointerdown", onDown);
      free(scene);
      environment.dispose();
      pmrem.dispose();
      renderer.domElement.removeEventListener("webglcontextlost", onLost);
      renderer.dispose();
      // Browsers allow only a few 3D views at a time, so give this one back now.
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
