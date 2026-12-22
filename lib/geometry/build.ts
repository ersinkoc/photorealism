import { BufferAttribute, BufferGeometry, Vector3 } from 'three';
import type { RGB } from '../noise';

export type Vert = { p: Vector3; c?: RGB };

/** Typed array that grows as it is filled; plain arrays of this size keep the garbage collector busy. */
export class Growing<T extends Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>> {
  length = 0;
  constructor(public data: T) {}

  /** Makes room for `n` more values and returns the index of the first. */
  extend(n: number) {
    const at = this.length;
    this.length += n;
    if (this.length > this.data.length) {
      const next = new (this.data.constructor as new (n: number) => T)(Math.max(this.length, this.data.length * 2));
      next.set(this.data);
      this.data = next;
    }
    return at;
  }

  push(...v: number[]) { const at = this.extend(v.length); for (let i = 0; i < v.length; i++) this.data[at + i] = v[i]; }
  trimmed() { return this.data.slice(0, this.length) as T; }
}

/** Collects vertices and faces from several patches into one indexed, vertex coloured geometry. */
export class MeshBuilder {
  pos = new Growing(new Float32Array(3072));
  col = new Growing(new Float32Array(3072));
  idx = new Growing(new Uint32Array(3072));

  vertex(p: Vector3, c: RGB = [1, 1, 1]) {
    const at = this.pos.extend(3), pos = this.pos.data;
    pos[at] = p.x; pos[at + 1] = p.y; pos[at + 2] = p.z;
    this.col.extend(3);
    const col = this.col.data;
    col[at] = c[0]; col[at + 1] = c[1]; col[at + 2] = c[2];
    return at / 3;
  }

  face(a: number, b: number, c: number) {
    const at = this.idx.extend(3), idx = this.idx.data;
    idx[at] = a; idx[at + 1] = b; idx[at + 2] = c;
  }

  /** nu x nv patch. With wrapU the last column is welded to the first, so normals have no seam. */
  grid(nu: number, nv: number, wrapU: boolean, fn: (u: number, v: number, out: Vector3) => RGB | void, flip = false) {
    const cols = wrapU ? nu : nu + 1, base = this.pos.length / 3, p = new Vector3();
    for (let j = 0; j <= nv; j++) for (let i = 0; i < cols; i++) {
      const c = fn(i / nu, j / nv, p);
      this.vertex(p, c || undefined);
    }
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const a = base + j * cols + i, b = base + j * cols + ((i + 1) % (wrapU ? nu : nu + 2));
      const c = a + cols, d = b + cols;
      if (flip) { this.face(a, c, b); this.face(b, c, d); } else { this.face(a, b, c); this.face(b, d, c); }
    }
  }

  build() {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.pos.trimmed(), 3));
    g.setAttribute('color', new BufferAttribute(this.col.trimmed(), 3));
    g.setIndex(new BufferAttribute(this.idx.trimmed(), 1));
    g.computeVertexNormals();
    return g;
  }
}

/** Polyline of [radius, height] with rounded corners: third value is the fillet radius. */
export function fillet(points: [number, number, number?][], arc = 7): [number, number][] {
  const out: [number, number][] = [];
  points.forEach((p, i) => {
    const r = p[2] ?? 0, a = points[i - 1], b = points[i + 1];
    if (!r || !a || !b) { out.push([p[0], p[1]]); return; }
    const la = Math.hypot(a[0] - p[0], a[1] - p[1]), lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const ta = Math.min(r / la, 0.49), tb = Math.min(r / lb, 0.49);
    const A = [p[0] + (a[0] - p[0]) * ta, p[1] + (a[1] - p[1]) * ta];
    const B = [p[0] + (b[0] - p[0]) * tb, p[1] + (b[1] - p[1]) * tb];
    for (let k = 0; k <= arc; k++) {
      const t = k / arc, s = 1 - t;
      out.push([s * s * A[0] + 2 * s * t * p[0] + t * t * B[0], s * s * A[1] + 2 * s * t * p[1] + t * t * B[1]]);
    }
  });
  return out;
}

/** Inserts points so that no segment is longer than `max`; keeps averaged normals close to the true ones. */
export function subdivide(pts: [number, number][], max: number) {
  const out: [number, number][] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / max));
    for (let k = 1; k <= n; k++) out.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]);
  }
  return out;
}

/**
 * Watertight solid of revolution. The profile must start and end on the axis, running
 * bottom -> outside -> top, so the normals face out.
 */
export function revolve(profile: [number, number][], segments: number, shade?: (p: Vector3) => RGB, warp?: (p: Vector3) => void) {
  const m = new MeshBuilder(), v = new Vector3(), n = profile.length;
  const point = (x: number, y: number, z: number) => {
    v.set(x, y, z); warp?.(v);
    return m.vertex(v, shade?.(v));
  };
  const first = point(0, profile[0][1], 0);
  for (let j = 1; j < n - 1; j++) for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2;
    point(Math.cos(a) * profile[j][0], profile[j][1], Math.sin(a) * profile[j][0]);
  }
  const last = point(0, profile[n - 1][1], 0);
  const at = (j: number, i: number) => 1 + (j - 1) * segments + (i % segments);
  for (let i = 0; i < segments; i++) {
    m.face(first, at(1, i), at(1, i + 1));
    for (let j = 1; j < n - 2; j++) {
      const a = at(j, i), b = at(j, i + 1), c = at(j + 1, i), d = at(j + 1, i + 1);
      m.face(a, c, b); m.face(b, c, d);
    }
    m.face(at(n - 2, i), last, at(n - 2, i + 1));
  }
  return m.build();
}
