import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { clamp, hex, mix, mixRGB, noise3, rng, smoothstep, type RGB } from '../noise';
import { MeshBuilder } from './build';

const UP = new Vector3(0, 1, 0);
const VARIETIES: { body: RGB; streak: RGB; base: RGB }[] = [
  { body: hex('#f3b9a4'), streak: hex('#d9556a'), base: hex('#f0dc8a') },
  { body: hex('#f6e4cf'), streak: hex('#e79a92'), base: hex('#dfe09a') },
  { body: hex('#c9405a'), streak: hex('#8d1f45'), base: hex('#efc65a') },
];
const DEAD = hex('#7a4c2c'), DRY = hex('#b98e5c'), BRUISE = hex('#6b3540');

/** One petal in head space (flower axis = +y), attached at angle phi. */
function petal(m: MeshBuilder, place: (p: Vector3) => void, o: { phi: number; w: number; open: number; seed: number; inner: boolean; size: number; variety: number; tint?: number }) {
  const NV = 44, NU = 22, { w, open, seed } = o;
  const V = VARIETIES[o.variety], tint = o.tint ?? w;
  const r1 = noise3(seed * 3.7, 1.5, 0), r2 = noise3(seed * 5.1, 8.5, 0);
  const L = o.size * (o.inner ? 0.94 : 1) * (1 - 0.1 * w);
  const line: { r: number; y: number; a: number }[] = [];
  let r = o.inner ? 0.018 : 0.034, y = 0;
  for (let k = 0; k <= NV; k++) {
    const v = k / NV;
    const base = open * (0.85 + r1 * 0.4) - (1 - open) * 0.34 * smoothstep(0.5, 1, v);
    let a = mix(1.35, base, smoothstep(0, 0.3, v));
    a += Math.pow(w, 1.5) * (1.5 + r2 * 2.2) * smoothstep(0.35, 1, v);
    line.push({ r, y, a });
    r += (Math.sin(a) * L) / NV; y += (Math.cos(a) * L) / NV;
  }
  const rad = new Vector3(Math.cos(o.phi), 0, Math.sin(o.phi)), tan = new Vector3(-Math.sin(o.phi), 0, Math.cos(o.phi));
  m.grid(NU, NV, false, (uu, v, out) => {
    const u = uu * 2 - 1, q = line[Math.round(v * NV)];
    const W = o.size * (0.4 * (1 - 0.38 * w) * Math.pow(Math.max(Math.sin(Math.PI * Math.pow(v, 1.12)), 0), 0.72) + 0.05 * (1 - v)) + 0.002;
    const Rc = Math.max(q.r * 1.06, 0.17 * o.size) * (1 + open * 0.5) * (1 - 0.45 * w * smoothstep(0.2, 1, v));
    const s = u * W * (1 + 0.05 * noise3(v * 7, seed, u > 0 ? 1 : 5)), t = clamp(s / Rc, -2.2, 2.2);
    const edge = Math.pow(Math.abs(u), 2);
    let n = (0.007 + 0.085 * w) * noise3(u * (1.6 + w * 2), v * (2.5 + w * 4), seed) * (0.35 + edge) * smoothstep(0, 0.25, v);
    n += w * 0.03 * noise3(u * 7, v * 9, seed + 3) * (0.3 + edge);
    n -= 0.011 * Math.exp(-(u * u) / 0.02) * (1 - v);
    n += 0.0016 * Math.sin(u * 34 + noise3(v * 3, seed, 2) * 3) * (1 + 2 * w);
    n -= Rc * (1 - Math.cos(t));
    out.set(0, 0, 0).addScaledVector(rad, q.r + Math.cos(q.a) * n).addScaledVector(tan, Rc * Math.sin(t));
    out.y = q.y - Math.sin(q.a) * n;
    place(out);

    const fine = noise3(u * 13, v * 1.8, seed + 9), wide = noise3(u * 3, v * 2, seed + 5);
    let c = mixRGB(V.body, V.streak, clamp(smoothstep(-0.1, 0.55, fine * 0.7 + wide * 0.5 + (0.45 - Math.abs(u)) * 0.5) * (1 - v * 0.35)));
    c = mixRGB(c, V.base, smoothstep(0.24, 0.02, v + fine * 0.05));
    const age = clamp(tint * 1.7 * (0.22 + 0.55 * edge + 0.4 * v * v + 0.5 * noise3(u * 4, v * 6, seed + 20)));
    c = mixRGB(c, BRUISE, clamp(tint * 0.55 * (0.5 + fine)));
    c = mixRGB(c, DRY, smoothstep(0.15, 0.6, age) * 0.85);
    return mixRGB(c, DEAD, smoothstep(0.5, 1.05, age));
  });
}

/** Grows a stem step by step; the older the flower, the more gravity wins over the upper half. */
function grow(start: Vector3, dir: Vector3, length: number, sag: number, seed: number, from = 0.3) {
  const N = 48, ds = length / N, p = start.clone(), d = dir.clone().normalize();
  const pts = [p.clone()], dirs = [d.clone()];
  for (let i = 1; i <= N; i++) {
    const s = i / N;
    d.y -= sag * ds * 2.6 * smoothstep(from, 0.95, s) * Math.max(0.12, Math.hypot(d.x, d.z));
    d.x += noise3(s * 2.2, seed, 0) * 0.04; d.z += noise3(s * 2.2, seed, 7) * 0.04;
    d.normalize();
    p.addScaledVector(d, ds);
    pts.push(p.clone()); dirs.push(d.clone());
  }
  return { pts, dirs };
}

function tube(m: MeshBuilder, pts: Vector3[], dirs: Vector3[], radius: (t: number) => number, color: (t: number, a: number) => RGB, sides = 14) {
  const n = pts.length - 1, x = new Vector3(1, 0, 0), frames: [Vector3, Vector3][] = [];
  for (const d of dirs) {
    x.addScaledVector(d, -x.dot(d)).normalize();
    frames.push([x.clone(), new Vector3().crossVectors(d, x)]);
  }
  m.grid(sides, n, true, (u, v, out) => {
    const i = Math.round(v * n), a = u * Math.PI * 2, r = radius(v);
    out.copy(pts[i]).addScaledVector(frames[i][0], Math.cos(a) * r).addScaledVector(frames[i][1], Math.sin(a) * r);
    return color(v, a);
  });
}

function leaf(m: MeshBuilder, start: Vector3, dir: Vector3, length: number, width: number, w: number, seed: number) {
  const { pts, dirs } = grow(start, dir, length, 0.25 + w * 1.5, seed, 0.15);
  const n = pts.length - 1;
  const G1 = hex('#5f7d45'), G2 = hex('#3f6038'), Y = hex('#b9a352'), B = hex('#80603a');
  const flat = new Vector3(dir.x, 0, dir.z).normalize(), side = new Vector3().crossVectors(UP, flat).normalize();
  const nrm = new Vector3(), sd = new Vector3();
  m.grid(18, n, false, (uu, v, out) => {
    const u = uu * 2 - 1, i = Math.round(v * n);
    const tw = (noise3(seed, v * 1.4, 3) * 1.1) * (0.4 + w);
    nrm.crossVectors(dirs[i], side).normalize();
    sd.copy(side).multiplyScalar(Math.cos(tw)).addScaledVector(nrm, Math.sin(tw));
    nrm.crossVectors(dirs[i], sd).normalize();
    const W = width * Math.pow(Math.sin(Math.PI * clamp(Math.pow(v, 0.7) * 0.97 + 0.03)), 0.8) * (1 - 0.4 * w) + 0.002;
    const cup = -0.45 * (1 + w * 1.2) * W * u * u + (0.01 + 0.05 * w) * noise3(u * 2, v * 9, seed) * Math.abs(u);
    out.copy(pts[i]).addScaledVector(sd, u * W).addScaledVector(nrm, -cup + 0.0018 * Math.sin(u * 40));
    const f = noise3(u * 16, v * 2, seed) * 0.5 + 0.5;
    const age = clamp(w * 1.5 * (0.35 + 0.6 * v + 0.35 * Math.abs(u) + 0.6 * noise3(u * 2, v * 4, seed + 6)));
    let c = mixRGB(G1, G2, f);
    c = mixRGB(c, Y, smoothstep(0.2, 0.65, age));
    return mixRGB(c, B, smoothstep(0.6, 1.1, age));
  });
}

export type Mouth = { x: number; y: number; z: number; r: number };

/**
 * The whole bouquet. `decay` moves every flower along its own life: at 0 most are fresh with one already
 * tiring, in the middle all three stages are present at once, at 1 the vase is spent.
 */
export function bouquet(mouth: Mouth, decay: number) {
  const petals = new MeshBuilder(), greens = new MeshBuilder(), dark = new MeshBuilder();
  const r = rng(2024);
  const heads = [
    { a: 0.15, lean: 0.3, len: 1.35, v: 0, age: 0.05 }, { a: 1.3, lean: 0.42, len: 1.05, v: 1, age: 0.4 },
    { a: 2.45, lean: 0.46, len: 1.3, v: 2, age: 0.12 }, { a: 3.35, lean: 0.75, len: 1.5, v: 0, age: 0.62 },
    { a: 4.5, lean: 0.3, len: 1.4, v: 1, age: 0.0 }, { a: 5.4, lean: 0.6, len: 1.4, v: 2, age: 0.5 },
    { a: 0.6, lean: 0.8, len: 1.5, v: 0, age: 0.85 }, { a: 3.6, lean: 0.14, len: 1.42, v: 0, age: 0.22 },
    { a: 2.0, lean: 0.62, len: 0.95, v: 2, age: 0.3 },
  ];
  const q = new Quaternion(), dropped: { variety: number; w: number; seed: number }[] = [];
  heads.forEach((h, i) => {
    const w = clamp(smoothstep(0, 1, clamp(decay * 1.35 + h.age * 0.95 - 0.45)));
    const seed = i * 11.3 + 2;
    const out = new Vector3(Math.cos(h.a), 0, Math.sin(h.a));
    const start = new Vector3(mouth.x, mouth.y - 0.35, mouth.z).addScaledVector(out, mouth.r * 0.45);
    const dir = out.clone().multiplyScalar(h.lean).add(UP);
    const { pts, dirs } = grow(start, dir, h.len + 0.35, 0.12 + 1.9 * Math.pow(w, 1.3), seed, 0.32);
    const g1 = hex('#86a05c'), g2 = hex('#a08a4c');
    tube(greens, pts, dirs, (t) => 0.043 * (1 - 0.18 * t) * (1 - 0.3 * w * t), (t, a) => mixRGB(g1, g2, clamp(w * (0.4 + t) + noise3(a, t * 9, seed) * 0.2)));

    const end = pts[pts.length - 1];
    q.setFromUnitVectors(UP, dirs[dirs.length - 1]);
    const place = (p: Vector3) => { p.applyQuaternion(q).add(end); };
    const open = clamp(0.06 + 0.24 * h.age + w * 0.75), size = 0.74 + r() * 0.1;
    const twist = r() * 6;
    for (let k = 0; k < 6; k++) {
      const s = seed + k * 1.7;
      if (w > 0.62 && noise3(s * 9.1, 0.5, 0.5) > 0.5 - w * 0.62) { dropped.push({ variety: h.v, w, seed: s }); continue; }
      petal(petals, place, { phi: twist + (k * Math.PI) / 3 + (r() - 0.5) * 0.16, w, open: clamp(open + (r() - 0.5) * 0.12), seed: s, inner: k % 2 === 1, size, variety: h.v });
    }
    // pistil and six stamens
    const col = (c: string) => () => hex(c);
    const rod = (dx: number, dz: number, len: number, rad: (t: number) => number, c: string) => {
      const P: Vector3[] = [], D: Vector3[] = [], d = new Vector3(dx, 1, dz).normalize().applyQuaternion(q);
      for (let k = 0; k <= 10; k++) { const p = new Vector3(dx * 0.3, 0, dz * 0.3); place(p); P.push(p.addScaledVector(d, (k / 10) * len)); D.push(d); }
      tube(dark, P, D, rad, col(c), 8);
    };
    rod(0, 0, 0.26, (t) => (t > 0.85 ? 0.045 * (1.02 - t) * 6 : 0.032), '#b9b45c');
    for (let k = 0; k < 6; k++) {
      const a = twist + 0.5 + (k * Math.PI) / 3;
      rod(Math.cos(a) * 0.32, Math.sin(a) * 0.32, 0.27, (t) => (t < 0.5 ? 0.008 : 0.018 * Math.sqrt(Math.max(0.01, 1 - Math.pow((t - 0.75) * 4, 2)))), '#2a1b2b');
    }
  });

  const L = [{ a: 0.6, l: 1.35 }, { a: 1.7, l: 1.15 }, { a: 2.9, l: 1.45 }, { a: 3.8, l: 1.2 }, { a: 5.0, l: 1.3 }, { a: 5.9, l: 1.5 }];
  L.forEach((o, i) => {
    const out = new Vector3(Math.cos(o.a), 0, Math.sin(o.a));
    const start = new Vector3(mouth.x, mouth.y - 0.25, mouth.z).addScaledVector(out, mouth.r * 0.62);
    leaf(greens, start, out.multiplyScalar(0.42 + r() * 0.4).add(UP), o.l, 0.2 + r() * 0.05, clamp(decay * 0.95 + (r() - 0.6) * 0.35), i * 7.7 + 40);
  });

  // petals already on the table, one more for every one that has let go
  const spots: [number, number][] = [[-1.25, 0.12], [-2.75, 0.5], [-1.75, 1.25], [-3.3, -0.1], [-0.6, 1.6], [-2.35, 1.75], [-3.75, 0.9], [-1.0, 1.9], [-3.0, 1.5], [0.05, 0.75], [-4.0, -0.4], [-1.9, 0.35]];
  const count = Math.min(spots.length, 3 + dropped.length);
  for (let i = 0; i < count; i++) {
    const d = dropped[i - 3] ?? { variety: [0, 1, 2][i % 3], w: 0.25 + 0.5 * decay, seed: 70 + i * 3 };
    const tmp = new MeshBuilder(), rot = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2 * (i % 2 ? 0.92 : -0.95));
    const yaw = new Quaternion().setFromAxisAngle(UP, i * 2.4 + 0.6);
    petal(tmp, (p) => { p.applyQuaternion(rot).applyQuaternion(yaw); }, { phi: i % 2 ? Math.PI / 2 : -Math.PI / 2, w: clamp(d.w * 0.3), tint: clamp(d.w * 0.8), open: 0.3, seed: d.seed, inner: false, size: 0.76, variety: d.variety });
    let low = Infinity, cx = 0, cz = 0;
    const cnt = tmp.pos.length / 3, tp = tmp.pos.data;
    for (let k = 0; k < tmp.pos.length; k += 3) { low = Math.min(low, tp[k + 1]); cx += tp[k] / cnt; cz += tp[k + 2] / cnt; }
    const base = petals.pos.length / 3;
    for (let k = 0; k < tmp.pos.length; k += 3) petals.pos.push(tp[k] - cx + spots[i][0], tp[k + 1] - low + 0.002, tp[k + 2] - cz + spots[i][1]);
    petals.col.push(...tmp.col.trimmed());
    for (const id of tmp.idx.trimmed()) petals.idx.push(id + base);
  }
  return { petals: petals.build(), greens: greens.build(), stamens: dark.build() };
}

/**
 * Olive-like shrubs against the wall; they only ever appear out of focus. One merged mesh instead of
 * instances: every ray through a shrub would otherwise have to open dozens of overlapping leaf boxes.
 */
export function shrubGeometry() {
  const r = rng(12), leaf = citrusLeafGeometry(3, 4, 10), out = new MeshBuilder();
  const pos = leaf.getAttribute('position'), col = leaf.getAttribute('color'), idx = leaf.getIndex()!.array;
  const m = new Matrix4(), q = new Quaternion(), e = new Euler(), p = new Vector3(), s = new Vector3();
  for (let i = 0; i < 1700; i++) {
    const left = i % 5 < 3, a = r() * 6.28, y = -4 + Math.pow(r(), 0.7) * (left ? 8.6 : 6.1);
    const rad = (left ? 2.5 : 1.9) * Math.sqrt(r()) * (1 - Math.max(0, (y - 1) / 9));
    p.set((left ? -7.6 : 7.4) + Math.cos(a) * rad + Math.sin(y * 1.7) * 0.4, y, -11.4 + Math.sin(a) * rad * 0.6);
    e.set(r() * 1.4 - 0.7, r() * 6.28, r() * 1.6 - 0.9);
    const k = 0.6 + r() * 0.5;
    m.compose(p, q.setFromEuler(e), s.set(k, k, k * 0.8));
    const base = out.pos.length / 3;
    for (let j = 0; j < pos.count; j++) out.vertex(p.fromBufferAttribute(pos, j).applyMatrix4(m), [col.getX(j), col.getY(j), col.getZ(j)]);
    for (let j = 0; j < idx.length; j += 3) out.face(base + idx[j], base + idx[j + 1], base + idx[j + 2]);
  }
  return out.build();
}

/** Glossy citrus leaf, stalk at the origin, pointing along +x. */
export function citrusLeafGeometry(seed: number, across = 24, along = 50) {
  const m = new MeshBuilder();
  const A = hex('#2f5a1e'), B = hex('#4b7a2a'), V = hex('#93a858');
  m.grid(across, along, false, (uu, v, out) => {
    const u = uu * 2 - 1;
    const W = v < 0.1 ? 0.012 : 0.2 * Math.pow(Math.sin(Math.PI * Math.pow((v - 0.1) / 0.9, 0.85)), 0.85) + 0.004;
    const vein = Math.exp(-(u * u) / 0.003), rib = Math.pow(Math.abs(Math.sin((v * 11 - Math.abs(u) * 1.6) * Math.PI)), 14) * (1 - Math.abs(u));
    out.set(v * 0.95, 0.24 * Math.sin(v * 2.5) - 0.2 * v * v + 0.4 * W * u * u + 0.02 * noise3(u * 2, v * 5, seed) - vein * 0.01 - rib * 0.004, u * W);
    return mixRGB(mixRGB(A, B, 0.5 + 0.5 * noise3(u * 3, v * 5, seed)), V, across < 10 ? 0.06 : clamp(vein * 0.8 * (v < 0.95 ? 1 : 0) + rib * 0.25));
  }, true);
  return m.build();
}
