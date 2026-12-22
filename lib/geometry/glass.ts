import { fillet, revolve, subdivide } from './build';

const SEG = 160;
/** How far the liquid reaches into the glass wall. With an overlap instead of a gap, a ray crossing
 *  both surfaces refracts exactly as it would at a true glass/liquid boundary, without an air film. */
const OVERLAP = 0.004;

export type GlassSpec = {
  outer: [number, number, number?][];
  /** inside surface, from the axis up to the rim */
  inner: [number, number, number?][];
  fill: number;
};

/** Radius of a profile at height y, taking the last crossing. */
function radiusAt(p: [number, number][], y: number) {
  for (let i = p.length - 1; i > 0; i--) {
    const [r0, y0] = p[i - 1], [r1, y1] = p[i];
    if ((y0 <= y && y <= y1) || (y1 <= y && y <= y0)) return r0 + (r1 - r0) * ((y - y0) / (y1 - y0 || 1));
  }
  return p[p.length - 1][0];
}

/** `cloudy` liquids stop just short of the wall: their random walk ends at the first surface it meets. */
export function buildGlass(spec: GlassSpec, cloudy = false) {
  const overlap = cloudy ? -0.0015 : OVERLAP;
  const outer = fillet(spec.outer), inner = fillet(spec.inner);
  // round lip between the outer and inner walls
  const a = outer[outer.length - 1], b = inner[inner.length - 1];
  const cx = (a[0] + b[0]) / 2, rr = (a[0] - b[0]) / 2, lip: [number, number][] = [];
  for (let k = 1; k < 10; k++) {
    const t = (k / 10) * Math.PI;
    lip.push([cx + Math.cos(t) * rr, a[1] + Math.sin(t) * rr]);
  }
  const profile = subdivide([...outer, ...lip, ...inner.slice().reverse()], 0.035);
  const glass = revolve(profile, SEG);

  // liquid: the inner wall pushed into the glass, closed by a surface with a meniscus
  const y = spec.fill, wall: [number, number][] = [];
  for (const [r, h] of inner) if (h < y) wall.push([r === 0 ? 0 : r + overlap, h - overlap]);
  const R = radiusAt(inner, y);
  const M = 0.035;
  wall.push([R + overlap, y + M]);
  const top: [number, number][] = [];
  for (let k = 0; k <= 14; k++) {
    const d = Math.pow(k / 14, 1.5) * 0.12;
    top.push([R - d + Math.min(overlap, 0), y + M * Math.exp(-d / 0.022)]);
  }
  top.push([R * 0.5, y], [0, y]);
  const liquid = revolve(subdivide([...wall, ...top], 0.035), SEG);
  return { glass, liquid };
}

export const GLASSES: Record<'highball' | 'tumbler' | 'goblet' | 'slim', GlassSpec> = {
  highball: {
    outer: [[0, 0.03], [0.24, 0.0, 0.03], [0.315, 0, 0.05], [0.36, 1.42]],
    inner: [[0, 0.13], [0.24, 0.13, 0.09], [0.295, 0.3, 0.1], [0.342, 1.42]],
    fill: 1.14,
  },
  tumbler: {
    outer: [[0, 0.03], [0.3, 0.0, 0.03], [0.39, 0, 0.07], [0.45, 0.92]],
    inner: [[0, 0.17], [0.29, 0.17, 0.12], [0.37, 0.32, 0.1], [0.43, 0.92]],
    fill: 0.64,
  },
  goblet: {
    outer: [[0, 0.03], [0.36, 0.0, 0.02], [0.39, 0.015, 0.012], [0.36, 0.035, 0.03], [0.07, 0.09, 0.08], [0.042, 0.3, 0.12], [0.045, 0.78, 0.1], [0.16, 0.9, 0.12], [0.41, 1.12, 0.2], [0.445, 1.5, 0.3], [0.375, 2.0]],
    inner: [[0, 0.9], [0.15, 0.93, 0.12], [0.395, 1.14, 0.2], [0.43, 1.5, 0.3], [0.363, 2.0]],
    fill: 1.4,
  },
  slim: {
    outer: [[0, 0.03], [0.17, 0, 0.03], [0.24, 0, 0.05], [0.285, 1.18]],
    inner: [[0, 0.16], [0.17, 0.16, 0.08], [0.224, 0.3, 0.1], [0.269, 1.18]],
    fill: 0.93,
  },
};
