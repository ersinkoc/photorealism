import { Vector3 } from 'three/webgpu';
import { clamp, fbm, hex, mix, mixRGB, noise3, smoothstep, worley, type RGB } from '../noise';
import { MeshBuilder } from './build';

const DEEP = hex('#e2690a'), LIGHT = hex('#f59a1f'), GREEN = hex('#a89a2a'), SCAR = hex('#9c6a36');
const PITH = hex('#fdf1d3'), FLESH = hex('#ff9b1e'), FLESH_D = hex('#f0740a'), MEMBRANE = hex('#ffdf9e');

/** Moves a unit direction onto the peel and returns its colour. */
function peel(d: Vector3, seed: number, R: number, out: Vector3): RGB {
  const { x, y, z } = d;
  const polar = Math.sqrt(x * x + z * z), ang = Math.atan2(z, x);
  const shape = 1 + 0.03 * noise3(x * 1.3 + seed, y * 1.3, z * 1.3) + 0.008 * noise3(x * 5, y * 5 + seed, z * 5);
  let r = R * shape * (1 - 0.045 * Math.pow(Math.abs(y), 3));
  // stem hollow with faint ribs, navel scar on the other end
  const top = y > 0 ? Math.exp(-(polar * polar) / 0.03) : 0;
  const bottom = y < 0 ? Math.exp(-(polar * polar) / 0.006) : 0;
  const ribs = y > 0 ? Math.cos(ang * 9 + noise3(x * 3, z * 3, seed) * 2) * Math.exp(-Math.pow((polar - 0.2) / 0.14, 2)) : 0;
  r += R * (-0.06 * top - 0.025 * bottom + 0.006 * ribs);
  // oil glands: two scales of irregular pits
  const f = R / 0.0165;
  const w = worley(x * f + seed * 7, y * f, z * f);
  const pit = 1 - smoothstep(0.08, 0.52, w.f1);
  const strength = 0.55 + 0.45 * noise3(x * 4, y * 4, z * 4 + seed) + (w.id - 0.5) * 0.7;
  r -= 0.0036 * pit * strength;
  r += 0.0016 * noise3(x * 24, y * 24 + seed, z * 24);
  out.copy(d).multiplyScalar(r);

  const n = fbm(x * 1.6 + seed * 3, y * 1.6, z * 1.6, 3);
  let c = mixRGB(DEEP, LIGHT, clamp(0.42 + n * 0.9));
  c = mixRGB(c, GREEN, clamp(top * 0.75 + smoothstep(0.32, 0.75, n + y * 0.35) * 0.18));
  c = mixRGB(c, DEEP, pit * 0.3 * strength);
  const scar = smoothstep(0.36, 0.44, noise3(x * 3.1 + seed * 5, y * 6, z * 3.1)) * smoothstep(0.0, 0.3, noise3(x * 30, y * 30, z * 30 + seed) + 0.1);
  c = mixRGB(c, SCAR, scar * 0.4);
  return c;
}

/** Whole orange as a displaced cube sphere: even vertex spacing, so the pores are real geometry. */
export function orangeGeometry(seed: number, R = 0.4, N = 230) {
  const m = new MeshBuilder(), d = new Vector3();
  const faces: [Vector3, Vector3, Vector3][] = [
    [new Vector3(1, 0, 0), new Vector3(0, 0, -1), new Vector3(0, 1, 0)], [new Vector3(-1, 0, 0), new Vector3(0, 0, 1), new Vector3(0, 1, 0)],
    [new Vector3(0, 1, 0), new Vector3(1, 0, 0), new Vector3(0, 0, -1)], [new Vector3(0, -1, 0), new Vector3(1, 0, 0), new Vector3(0, 0, 1)],
    [new Vector3(0, 0, 1), new Vector3(1, 0, 0), new Vector3(0, 1, 0)], [new Vector3(0, 0, -1), new Vector3(-1, 0, 0), new Vector3(0, 1, 0)],
  ];
  for (const [n, a, b] of faces) {
    m.grid(N, N, false, (u, v, out) => {
      const s = Math.tan((u - 0.5) * Math.PI / 2), t = Math.tan((v - 0.5) * Math.PI / 2);
      d.copy(n).addScaledVector(a, s).addScaledVector(b, t).normalize();
      return peel(d, seed, R, out);
    });
  }
  const g = m.build();
  weldNormals(g.getAttribute('position').array as Float32Array, g.getAttribute('normal').array as Float32Array);
  return g;
}

/** Averages normals of coincident vertices, which removes the cube face seams. */
function weldNormals(pos: Float32Array, nor: Float32Array) {
  const map = new Map<string, number[]>();
  for (let i = 0; i < pos.length; i += 3) {
    const k = `${Math.round(pos[i] * 2e4)},${Math.round(pos[i + 1] * 2e4)},${Math.round(pos[i + 2] * 2e4)}`;
    const e = map.get(k);
    if (e) e.push(i); else map.set(k, [i]);
  }
  for (const list of map.values()) {
    if (list.length < 2) continue;
    let x = 0, y = 0, z = 0;
    for (const i of list) { x += nor[i]; y += nor[i + 1]; z += nor[i + 2]; }
    const l = Math.hypot(x, y, z) || 1;
    for (const i of list) { nor[i] = x / l; nor[i + 1] = y / l; nor[i + 2] = z / l; }
  }
}

/** Height and colour of the cut face at polar position (rho in 0..1, angle). */
function flesh(rho: number, ang: number, seed: number): { h: number; c: RGB } {
  const SEGS = 10;
  const wob = noise3(Math.cos(ang) * 1.5, Math.sin(ang) * 1.5, seed) * 0.35;
  const s = ((ang + Math.PI) / (Math.PI * 2)) * SEGS + wob + noise3(rho * 3, seed, ang) * 0.06;
  const k = Math.floor(s), f = Math.abs(s - k - 0.5) * 2;
  const side = (1 - f) * rho * (Math.PI / SEGS);
  const rim = 0.86 + 0.012 * noise3(ang * 2, seed, 1);
  const inside = Math.min(side - 0.011, rim - rho - 0.012 + Math.pow(1 - f, 0.4) * 0.012, rho - 0.085 - 0.03 * noise3(ang * 3, seed, 4));
  const pulp = smoothstep(0, 0.02, inside);

  // juice sacs: long cells pointing at the core
  const x = Math.cos(ang) * rho, z = Math.sin(ang) * rho;
  const mid = ((k + 0.5 - wob) / SEGS) * Math.PI * 2 - Math.PI;
  const along = x * Math.cos(mid) + z * Math.sin(mid), across = -x * Math.sin(mid) + z * Math.cos(mid);
  const w = worley(along * 6.5 + k * 13, across * 24, seed);
  const sac = 1 - smoothstep(0, 0.16, w.f2 - w.f1);
  const v = noise3(x * 9, z * 9, seed + k);

  let c = mixRGB(FLESH, FLESH_D, clamp(0.35 + v * 0.5 + (w.id - 0.5) * 0.6));
  c = mixRGB(c, MEMBRANE, sac * 0.3);
  let h = 0.012 * pulp + 0.004 * pulp * w.id - 0.0045 * sac * pulp;
  c = mixRGB(MEMBRANE, c, pulp);
  const pith = smoothstep(rim - 0.004, rim + 0.02, rho);
  const core = 1 - smoothstep(0.05, 0.09, rho);
  c = mixRGB(c, PITH, Math.max(pith, core * 0.8));
  h -= 0.006 * pith + 0.012 * core;
  c = mixRGB(c, LIGHT, smoothstep(0.955, 0.975, rho));
  return { h, c };
}

/** Half an orange, cut face up at y = 0, lying in the lower hemisphere. */
export function halfOrangeGeometry(seed: number, R = 0.4) {
  const m = new MeshBuilder(), d = new Vector3(), e = new Vector3();
  const U = 620;
  const rimRadius = (a: number) => { d.set(Math.cos(a), 0, Math.sin(a)); peel(d, seed, R, e); return Math.hypot(e.x, e.z); };
  m.grid(U, 190, true, (u, v, out) => {
    const a = u * Math.PI * 2, p = Math.PI / 2 + v * (Math.PI / 2 - 0.004);
    d.set(Math.cos(a) * Math.sin(p), Math.cos(p), Math.sin(a) * Math.sin(p));
    return peel(d, seed, R, out);
  });
  m.grid(U, 230, true, (u, v, out) => {
    const a = u * Math.PI * 2, rho = Math.max(0.002, 1 - v);
    const { h, c } = flesh(rho, a > Math.PI ? a - Math.PI * 2 : a, seed);
    const r = rimRadius(a) * rho;
    out.set(Math.cos(a) * r, h * smoothstep(1, 0.985, rho), Math.sin(a) * r);
    return c;
  }, true);
  return m.build();
}

/** Round slice, axis along y, thick enough to show peel around the edge. */
export function sliceGeometry(seed: number, R = 0.37, T = 0.05) {
  const m = new MeshBuilder(), U = 480;
  for (const s of [1, -1]) m.grid(U, 150, true, (u, v, out) => {
    const a = u * Math.PI * 2, rho = Math.max(0.002, 1 - v);
    const { h, c } = flesh(rho, a > Math.PI ? a - Math.PI * 2 : a, seed);
    out.set(Math.cos(a) * R * rho, s * (T / 2 + h * 0.8), Math.sin(a) * R * rho);
    return c;
  }, s > 0);
  m.grid(U, 10, true, (u, v, out) => {
    const a = u * Math.PI * 2, t = v * 2 - 1;
    const r = R + 0.007 * Math.sqrt(1 - t * t);
    out.set(Math.cos(a) * r, (t * T) / 2, Math.sin(a) * r);
    return mixRGB(DEEP, LIGHT, clamp(0.4 + noise3(Math.cos(a) * 3, Math.sin(a) * 3, seed) * 0.6));
  }, true);
  return m.build();
}

/** Woody button left where the fruit was picked. */
export function stemGeometry() {
  const m = new MeshBuilder();
  m.grid(40, 14, true, (u, v, out) => {
    const a = u * Math.PI * 2;
    const star = 1 + 0.2 * Math.cos(a * 5) * smoothstep(1, 0.4, v);
    const r = v < 0.6 ? mix(0.062, 0.03, v / 0.6) * star : mix(0.03, 0.0008, (v - 0.6) / 0.4);
    const y = v < 0.6 ? 0.004 + 0.014 * v : mix(0.012, 0.034, smoothstep(0.6, 0.75, v));
    out.set(Math.cos(a) * r, y + noise3(out.x * 90, v * 4, a) * 0.003, Math.sin(a) * r);
    return mixRGB(hex('#6d7034'), hex('#8c7148'), clamp(v + noise3(a * 3, v * 6, 2) * 0.5));
  }, true);
  return m.build();
}
