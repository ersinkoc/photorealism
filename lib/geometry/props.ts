import { BoxGeometry, BufferAttribute, Vector3, type BufferGeometry } from 'three/webgpu';
import { clamp, fbm, hex, mix, mixRGB, noise3, smoothstep, worley } from '../noise';
import { fillet, MeshBuilder, revolve, subdivide } from './build';

/** Stoneware jug: bare clay foot, uneven dip line and an iron-speckled glaze. */
export function vaseGeometry() {
  const outer = fillet([[0, 0.03], [0.46, 0.0, 0.03], [0.5, 0.02, 0.03], [0.72, 0.55, 0.4], [0.66, 1.3, 0.4], [0.33, 1.72, 0.3], [0.31, 1.95, 0.14], [0.4, 2.16]], 14);
  const inner = fillet([[0, 0.12], [0.44, 0.12, 0.1], [0.64, 0.56, 0.4], [0.58, 1.28, 0.4], [0.265, 1.7, 0.3], [0.25, 1.95, 0.14], [0.345, 2.16]], 14);
  const lip: [number, number][] = [];
  for (let k = 1; k < 8; k++) { const t = (k / 8) * Math.PI; lip.push([0.3725 + Math.cos(t) * 0.0275, 2.16 + Math.sin(t) * 0.03]); }
  const clay = hex('#9a6a48'), clayD = hex('#7a5038'), glaze = hex('#dcd3c0'), glazeW = hex('#c3b79f'), iron = hex('#4a3222');
  return revolve(subdivide([...outer, ...lip, ...inner.reverse()], 0.0075), 620, (p) => {
    const a = Math.atan2(p.z, p.x), x = Math.cos(a), z = Math.sin(a);
    const line = 0.42 + 0.05 * noise3(x * 1.4, z * 1.4, 2) + 0.015 * noise3(x * 7, z * 7, 5);
    const g = smoothstep(line - 0.005, line + 0.01, p.y);
    const pool = Math.exp(-Math.pow((p.y - line) / 0.05, 2));
    let c = mixRGB(glaze, glazeW, clamp(0.4 + fbm(p.x * 1.8, p.y * 1.8, p.z * 1.8, 4) * 1.4 + pool * 0.5));
    const w = worley(p.x * 9, p.y * 9, p.z * 9);
    c = mixRGB(c, iron, (1 - smoothstep(0.05, 0.05 + w.id * 0.13, w.f1)) * (w.id > 0.35 ? 0.85 : 0.2));
    const w2 = worley(p.x * 24, p.y * 24, p.z * 24);
    c = mixRGB(c, iron, (1 - smoothstep(0.08, 0.2, w2.f1)) * (w2.id > 0.6 ? 0.45 : 0));
    c = mixRGB(c, clay, smoothstep(2.165, 2.19, p.y) * 0.65);
    const raw = mixRGB(clay, clayD, clamp(0.5 + noise3(p.x * 12, p.y * 30, p.z * 12) * 0.9));
    return mixRGB(raw, c, g);
  }, (p) => {
    // throwing rings and a hand's worth of asymmetry
    const a = Math.atan2(p.z, p.x), r = Math.hypot(p.x, p.z);
    if (r < 0.02) return;
    const k = 1 + 0.007 * noise3(Math.cos(a), Math.sin(a), p.y * 1.1) + 0.0035 * Math.sin(p.y * 34 + a) * smoothstep(0.1, 0.4, p.y) + 0.0012 * noise3(p.x * 20, p.y * 20, p.z * 20);
    p.x *= k; p.z *= k;
  });
}

const TABLE = { width: 19, depth: 9.5, planks: 5 };
/** Area covered by the oak scan, in decimetres: across and along the grain. */
const OAK = { across: 11.44, along: 18.3 };

/** Separate boards with eased edges and real gaps. */
export function tableGeometry() {
  const m = new MeshBuilder(), pw = TABLE.depth / TABLE.planks, uv: number[] = [];
  const X = TABLE.width / 2, T = 0.4, R = 0.035, gap = 0.02;
  for (let i = 0; i < TABLE.planks; i++) {
    const z0 = -TABLE.depth / 2 + i * pw + gap, z1 = z0 + pw - gap * 2;
    const drop = noise3(i * 3.3, 0.5, 0.5) * 0.012;
    const sec: [number, number][] = [[z0, -T]];
    for (let k = 0; k <= 6; k++) { const t = (k / 6) * Math.PI / 2; sec.push([z0 + R - Math.cos(t) * R, -R + Math.sin(t) * R]); }
    for (let k = 1; k < 30; k++) sec.push([mix(z0 + R, z1 - R, k / 30), 0]);
    for (let k = 0; k <= 6; k++) { const t = (k / 6) * Math.PI / 2; sec.push([z1 - R + Math.sin(t) * R, -R + Math.cos(t) * R]); }
    sec.push([z1, -T]);
    const n = sec.length - 1;
    // every board is cut from its own strip of the scan, shifted along the grain and turned end for end
    const strip = [3, 0, 4, 1, 2][i] * 0.2 + 0.01, shift = i * 0.37, turn = i % 2 ? -1 : 1;
    const tone = 1 + 0.16 * noise3(i * 5.7, 2.5, 0.5), warm = 1 + 0.08 * noise3(i * 3.1, 7.5, 0.5);
    m.grid(120, n, false, (u, v, out) => {
      const [z, y] = sec[Math.round(v * n)], x = mix(-X, X, u);
      // slight cupping; the still life stands on y = 0, so the surface never rises above it
      const cup = y > -T ? -0.006 * Math.pow((z - (z0 + z1) / 2) / (pw / 2), 2) - 0.003 * (1 + noise3(x * 0.5, z, i)) : 0;
      out.set(x, y + cup + Math.min(0, drop), z);
      uv.push(strip + (z - z0) / OAK.across, (turn * x) / OAK.along + shift);
      const edge = Math.min(z - z0, z1 - z);
      const c = tone * (0.6 + 0.4 * smoothstep(0, 0.07, edge));
      return [c * warm, c, c / warm];
    }, true);
  }
  const g = m.build();
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  g.computeTangents();
  return g;
}

export type Rest = { x: number; z: number; r: number };

/** Rumpled linen. `rests` are places where something heavy presses the cloth flat. */
export function clothGeometry(w: number, d: number, rests: Rest[]) {
  const m = new MeshBuilder(), uv: number[] = [];
  const folds = [
    { x: -1.9, z: -0.9, a: 0.5, w: 0.2, h: 0.2, l: 1.5 }, { x: 1.9, z: -0.7, a: -0.75, w: 0.17, h: 0.24, l: 1.2 },
    { x: 0.2, z: 1.15, a: 0.12, w: 0.15, h: 0.13, l: 1.6 }, { x: -1.7, z: 0.8, a: -0.9, w: 0.17, h: 0.1, l: 1.1 },
    { x: 2.0, z: 0.75, a: 1.0, w: 0.2, h: 0.2, l: 1.0 }, { x: 0.4, z: -1.3, a: -0.15, w: 0.18, h: 0.2, l: 1.4 },
    { x: -0.75, z: 0.1, a: 1.3, w: 0.13, h: 0.09, l: 1.0 },
  ];
  const cream = hex('#e9e2d2'), blue = hex('#4f6d8f');
  const NU = 620, NV = 420;
  m.grid(NU, NV, false, (u, v, out) => {
    const x = (u - 0.5) * w, z = (v - 0.5) * d;
    const wx = x + noise3(x * 0.7, z * 0.7, 3) * 0.3, wz = z + noise3(x * 0.7, z * 0.7, 9) * 0.3;
    let h = 0;
    for (const f of folds) {
      const dx = wx - f.x, dz = wz - f.z, c = Math.cos(f.a), s = Math.sin(f.a);
      const along = (dx * c + dz * s) / f.l, across = (-dx * s + dz * c) / f.w;
      const lean = across > 0 ? across * 1.5 : across * 0.8;
      h += f.h * Math.exp(-lean * lean) * Math.exp(-along * along * along * along);
    }
    h += 0.035 * (fbm(x * 1.5, z * 1.5, 2, 3) + 0.35);
    h += 0.008 * Math.abs(noise3(x * 5 + z * 2, z * 4, 6));
    let flat = 1;
    for (const r of rests) flat = Math.min(flat, smoothstep(r.r * 0.95, r.r * 1.7 + 0.12, Math.hypot(x - r.x, z - r.z)));
    const border = Math.min(w / 2 - Math.abs(x), d / 2 - Math.abs(z));
    h *= flat * (0.35 + 0.65 * smoothstep(0, 0.35, border));
    const hem = smoothstep(0, 0.012, border) * 0.012 + 0.01 * (1 - smoothstep(0.075, 0.085, border)) * smoothstep(0, 0.02, border);
    out.set(x + noise3(z * 0.8, 1, 1) * 0.12, Math.max(h, 0) + hem + 0.003, z + noise3(x * 0.8, 5, 1) * 0.12);
    uv.push(u * w * 0.8, v * d * 0.8);
    const b = d / 2 - Math.abs(z);
    const stripe = Math.max(band(b, 0.3, 0.05), band(b, 0.42, 0.016), band(b, 0.2, 0.016));
    return mixRGB(cream, blue, stripe * 0.85);
  }, true);
  const g = m.build();
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return g;
}
const band = (x: number, c: number, w: number) => smoothstep(w, w * 0.8, Math.abs(x - c));

/** Paring knife lying on its side, blade along +x. */
export function knifeGeometry(): { blade: BufferGeometry; handle: BufferGeometry; rivets: BufferGeometry } {
  const blade = new MeshBuilder(), v3 = new Vector3();
  const sec: [number, number][] = [[1, 0.5], [0.45, 0.5], [0.1, 0.16], [0.0, 0.02], [0.0, -0.02], [0.1, -0.16], [0.45, -0.5], [1, -0.5]];
  blade.grid(sec.length, 90, true, (u, t, out) => {
    const [a, b] = sec[Math.round(u * sec.length) % sec.length];
    const x = t * 1.12;
    const spine = 0.085 - 0.085 * Math.pow(t, 5), edge = -0.085 + 0.13 * Math.pow(t, 3.2);
    out.set(x, b * 0.024 * (1 - 0.6 * t) + 0.02, -mix(edge, Math.max(spine, edge + 0.0005), a));
  });
  const handle = new MeshBuilder(), A = hex('#4d2c1a'), B = hex('#2b170e');
  handle.grid(40, 60, true, (u, t, out) => {
    const a = u * Math.PI * 2, x = 0.02 - t * 1.05;
    const cap = Math.sqrt(clamp(1 - Math.pow(Math.max(0, Math.abs(t - 0.5) * 2 - 0.92) / 0.08, 2), 0.0004, 1));
    const sw = 0.085 + 0.012 * Math.sin(t * 5.2 + 0.6);
    const p = (c: number) => Math.sign(c) * Math.pow(Math.abs(c), 0.72);
    out.set(x, 0.05 + p(Math.sin(a)) * 0.05 * cap, p(Math.cos(a)) * sw * cap);
    return mixRGB(A, B, clamp(0.5 + noise3(x * 2, out.y * 60, out.z * 45) * 1.1));
  }, true);
  const rivets = new MeshBuilder();
  for (const x of [-0.22, -0.52, -0.82]) rivets.grid(28, 8, true, (u, t, out) => {
    const a = u * Math.PI * 2, r = 0.024 * (1 - t) + 0.0002;
    out.copy(v3.set(x + Math.cos(a) * r, 0.1 + 0.0035 * t, Math.sin(a) * r));
  }, true);
  const b = blade.build().toNonIndexed(); // flat facets: a ground blade has hard bevel lines
  b.computeVertexNormals();
  return { blade: b, handle: handle.build(), rivets: rivets.build() };
}

/** Box with UVs in world units; the plaster scan covers four metres. */
export function wallGeometry(w: number, h: number, d: number) {
  const g = new BoxGeometry(w, h, d), uv = g.getAttribute('uv'), p = g.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getX(i) + w / 2) / 40, (p.getY(i) + h / 2) / 40);
  g.computeTangents();
  return g;
}

/** Small beads of water, denser and flatter than half spheres. */
export function dropGeometry() {
  const pts: [number, number][] = [[0, 0]];
  for (let k = 0; k <= 16; k++) { const t = (k / 16) * Math.PI / 2 * 1.0; pts.push([Math.cos(t), 0.12 * (1 - k / 16) * 0 + Math.sin(t) * 0.55]); }
  pts[pts.length - 1] = [0, 0.55];
  return revolve(pts, 32);
}
