import { clamp, fbm, mix, noise3, rng, smoothstep, worley } from './noise';

export type TextureName = 'wood' | 'plaster' | 'linen';
export type TextureSet = {
  width: number;
  height: number;
  /** sRGB albedo */
  color: Uint8Array;
  /** glTF style: roughness in G */
  rough: Uint8Array;
  /** height in R */
  bump: Uint8Array;
};

/** Horizontal band `index` of `count`, so that several workers can share one texture. */
export type Band = { index: number; count: number };
const rows = (H: number, b: Band) => [Math.round((H * b.index) / b.count), Math.round((H * (b.index + 1)) / b.count)] as const;

const alloc = (width: number, height: number): TextureSet => ({
  width, height,
  color: new Uint8Array(width * height * 4),
  rough: new Uint8Array(width * height * 4),
  bump: new Uint8Array(width * height * 4),
});

function put(t: TextureSet, i: number, r: number, g: number, b: number, rough: number, h: number) {
  i *= 4;
  t.color[i] = clamp(r, 0, 255); t.color[i + 1] = clamp(g, 0, 255); t.color[i + 2] = clamp(b, 0, 255); t.color[i + 3] = 255;
  t.rough[i] = 0; t.rough[i + 1] = clamp(rough) * 255; t.rough[i + 2] = 0; t.rough[i + 3] = 255;
  const H = clamp(h) * 255;
  t.bump[i] = H; t.bump[i + 1] = H; t.bump[i + 2] = H; t.bump[i + 3] = 255;
}

export const TABLE = { width: 19, depth: 9.5, planks: 5 };

/**
 * Oak boards. Every board is a slab cut from its own virtual log: the growth rings are concentric
 * around a pith below the board, which is what gives the cathedral pattern along the grain.
 */
function wood(band: Band): TextureSet {
  const W = 4096, H = 2048, [from, to] = rows(H, band), t = alloc(W, to - from);
  const r = rng(77);
  const boards = Array.from({ length: TABLE.planks }, () => ({
    pith: (r() - 0.5) * 2.2, depth: 0.5 + r() * 1.5, seed: r() * 90, hue: r() - 0.5, light: r() - 0.5,
    knots: Array.from({ length: r() < 0.7 ? 2 : 1 }, () => ({ x: r() * TABLE.width, z: (r() - 0.5) * 1.1, s: 0.07 + r() * 0.1 })),
  }));
  const pw = TABLE.depth / TABLE.planks;
  for (let j = from; j < to; j++) {
    const zAll = (j / H) * TABLE.depth;
    const bi = Math.min(TABLE.planks - 1, Math.floor(zAll / pw));
    const b = boards[bi];
    const z = zAll - (bi + 0.5) * pw;
    for (let i = 0; i < W; i++) {
      const x = (i / W) * TABLE.width;
      // slow wander of the log axis plus a little local wobble
      const wander = noise3(x * 0.13, b.seed, 0) * 0.7 + noise3(x * 0.5, z * 0.8, b.seed) * 0.12;
      let zz = z - b.pith - wander;
      let knot = 0;
      for (const k of b.knots) {
        const dx = (x - k.x) / 2.6, dz = z - k.z;
        const d2 = (dx * dx + dz * dz) / (k.s * k.s);
        const g = Math.exp(-d2 * 0.55);
        zz += (dz >= 0 ? 1 : -1) * g * 0.16;
        const dr = Math.hypot(x - k.x, dz * 1.25) / k.s;
        knot = Math.max(knot, 1 - smoothstep(0.5, 1.15, dr + noise3(x * 9, z * 9, b.seed) * 0.25));
      }
      const dep = b.depth + noise3(x * 0.21, z * 0.3, b.seed + 9) * 0.35;
      const rad = Math.sqrt(zz * zz + dep * dep);
      const phase = rad * 9.5 + noise3(x * 0.35, z * 2.2, b.seed + 4) * 0.5;
      const f = phase - Math.floor(phase);
      const late = smoothstep(0.35, 0.93, f) * (1 - smoothstep(0.93, 1, f));
      const ringAmp = 0.65 + 0.35 * noise3(Math.floor(phase) * 3.7, b.seed, 1.5);

      const fibre = noise3(x * 1.6, z * 70, b.seed) * 0.6 + noise3(x * 4.5, z * 150, b.seed + 2) * 0.4;
      const poreN = noise3(x * 3.4, z * 95, b.seed + 31);
      const pore = smoothstep(0.34, 0.6, poreN) * (0.35 + 0.65 * (1 - late));
      const blotch = fbm(x * 0.45, z * 0.9, b.seed + 50, 3);
      const wear = smoothstep(0.05, 0.5, fbm(x * 0.9, zAll * 1.1, 8.8, 3) + 0.12);

      let v = 1 - late * 0.27 * ringAmp + fibre * 0.11 + blotch * 0.2 + b.light * 0.16;
      v *= 1 - pore * 0.32;
      v *= 1 - knot * 0.62;
      const edge = pw / 2 - Math.abs(z);
      v *= 0.72 + 0.28 * smoothstep(0, 0.09, edge + noise3(x * 3, z * 3, 2) * 0.025);
      const warm = 1 + b.hue * 0.07 + late * 0.05;
      const R = 172 * v * warm, G = 124 * v, B = 80 * v * (2 - warm);
      const grey = (R + G + B) / 3 * 1.08;
      const w = wear * 0.2;
      const rough = 0.47 + pore * 0.26 + late * -0.05 + wear * 0.13 + blotch * 0.18 + knot * -0.05;
      const h = 0.68 + fibre * 0.13 - pore * 0.42 + late * 0.1 + blotch * 0.05 - knot * 0.08;
      put(t, (j - from) * W + i, mix(R, grey, w), mix(G, grey, w), mix(B, grey, w), rough, h);
    }
  }
  return t;
}

/** Lime plaster with trowel marks, stains and hairline cracks. */
function plaster(band: Band): TextureSet {
  const W = 2048, H = 512, [from, to] = rows(H, band), t = alloc(W, to - from);
  for (let j = from; j < to; j++) for (let i = 0; i < W; i++) {
    const x = (i / W) * 48, y = (j / H) * 12;
    const big = fbm(x * 0.32, y * 0.4, 3, 4);
    const trowel = fbm(x * 0.9 + big * 2, y * 2.4 + big, 7, 4);
    const grain = noise3(x * 14, y * 14, 1) * 0.5 + noise3(x * 30, y * 30, 2) * 0.5;
    const c = worley(x * 0.24 + trowel * 0.4, y * 0.3 + big * 0.5, 4);
    const crack = (1 - smoothstep(0.0, 0.007, c.f2 - c.f1)) * smoothstep(0.0, 0.25, big + 0.1);
    const damp = smoothstep(0.35, 0, y / 12 + big * 0.25);
    const v = 1 + big * 0.24 + trowel * 0.16 + grain * 0.04 - crack * 0.16 - damp * 0.2;
    put(t, (j - from) * W + i, 214 * v, 197 * v * (1 - damp * 0.02), 172 * v * (1 - damp * 0.08), 0.9, 0.55 + trowel * 0.35 + grain * 0.08 - crack * 0.22);
  }
  return t;
}

/** Tileable plain weave with uneven, slubby yarns. */
function linen(band: Band): TextureSet {
  const N = 1024, T = 72, [from, to] = rows(N, band), t = alloc(N, to - from);
  const r = rng(5);
  const yarn = () => Array.from({ length: T }, () => ({ w: 0.72 + r() * 0.34, l: 0.9 + r() * 0.16, o: (r() - 0.5) * 0.18, s: r() * 60 }));
  const warp = yarn(), weft = yarn();
  const loop = (a: number, s: number, f: number) => noise3(Math.cos(a) * f + s, Math.sin(a) * f, s * 1.7);
  for (let j = from; j < to; j++) for (let i = 0; i < N; i++) {
    const u = (i / N) * T, v = (j / N) * T;
    const iu = Math.floor(u), iv = Math.floor(v);
    const a = warp[iu], b = weft[iv];
    const av = (j / N) * Math.PI * 2, au = (i / N) * Math.PI * 2;
    const wa = a.w * (1 + 0.3 * loop(av, a.s, 3)), wb = b.w * (1 + 0.3 * loop(au, b.s, 3));
    const du = (u - iu - 0.5 - a.o) / (wa * 0.5), dv = (v - iv - 0.5 - b.o) / (wb * 0.5);
    const over = (iu + iv) & 1 ? 1 : -1;
    const ha = Math.abs(du) < 1 ? Math.sqrt(1 - du * du) * 0.62 + over * Math.cos((v - iv - 0.5) * Math.PI) * 0.3 : -1;
    const hb = Math.abs(dv) < 1 ? Math.sqrt(1 - dv * dv) * 0.62 - over * Math.cos((u - iu - 0.5) * Math.PI) * 0.3 : -1;
    const h = Math.max(ha, hb, -0.3);
    const top = ha > hb ? a : b;
    const twist = ha > hb ? Math.sin((v * 5 + du * 1.6) * Math.PI) : Math.sin((u * 5 + dv * 1.6) * Math.PI);
    const c = 245 * top.l * (0.7 + 0.3 * smoothstep(-0.3, 0.7, h)) * (1 + twist * 0.025);
    put(t, (j - from) * N + i, c, c * 0.985, c * 0.955, 0.92, 0.35 + h * 0.55 + twist * 0.035);
  }
  return t;
}

export const generate: Record<TextureName, (band: Band) => TextureSet> = { wood, plaster, linen };
