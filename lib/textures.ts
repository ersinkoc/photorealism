import { clamp, noise3, rng, smoothstep } from './noise';

export type TextureName = 'linen';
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

export const generate: Record<TextureName, (band: Band) => TextureSet> = { linen };
