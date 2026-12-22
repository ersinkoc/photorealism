import {
  BoxGeometry, Color, DataTexture, DoubleSide, Euler, Group, InstancedMesh, LinearFilter, LinearSRGBColorSpace, Matrix4, Mesh, MeshPhysicalMaterial,
  Quaternion, RepeatWrapping, SRGBColorSpace, TextureLoader, Vector2, Vector3, type BufferGeometry, type Material, type Scene,
} from 'three/webgpu';
import { rng } from './noise';
import type { Band, TextureName, TextureSet } from './textures';
import { MeshBVH } from 'three-mesh-bvh';
import { BVH_OPTIONS } from './geometry/builders';
import type { GLASSES } from './geometry/glass';
import { stemGeometry } from './geometry/orange';
import { MeshPool } from './geometry/pool';
import { dropGeometry, knifeGeometry, tableGeometry, wallGeometry } from './geometry/props';
import { citrusLeafGeometry } from './geometry/tulips';

function loadBand(name: TextureName, band: Band): Promise<TextureSet> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./texture.worker.ts', import.meta.url), { type: 'module' });
    w.onmessage = (e: MessageEvent<TextureSet>) => { resolve(e.data); w.terminate(); };
    w.onerror = (e) => { reject(new Error(`texture ${name}: ${e.message}`)); w.terminate(); };
    w.postMessage({ name, band });
  });
}

async function loadTexture(name: TextureName, count: number): Promise<TextureSet> {
  const parts = await Promise.all(Array.from({ length: count }, (_, index) => loadBand(name, { index, count })));
  const height = parts.reduce((h, p) => h + p.height, 0), width = parts[0].width;
  const join = (k: 'color' | 'rough' | 'bump') => {
    const out = new Uint8Array(width * height * 4);
    let at = 0;
    for (const p of parts) { out.set(p[k], at); at += p[k].length; }
    return out;
  };
  return { width, height, color: join('color'), rough: join('rough'), bump: join('bump') };
}

/** Photographed surfaces, see public/textures/README.md. */
async function loadScan(file: string, color: boolean) {
  const t = await new TextureLoader().loadAsync(`/textures/${file}.webp`);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = t.magFilter = LinearFilter;
  t.generateMipmaps = false;
  if (color) t.colorSpace = SRGBColorSpace;
  return t;
}

export async function loadTextures() {
  const [linen, oak, oakNormal, oakRough, wall, wallNormal] = await Promise.all([
    loadTexture('linen', 4), loadScan('oak_color', true), loadScan('oak_normal', false), loadScan('oak_rough', false), loadScan('wall_color', true), loadScan('wall_normal', false),
  ]);
  return { linen, oak, oakNormal, oakRough, wall, wallNormal };
}
export type Textures = Awaited<ReturnType<typeof loadTextures>>;

const map = (s: TextureSet, k: 'color' | 'rough' | 'bump') => {
  const t = new DataTexture(s[k] as Uint8Array<ArrayBuffer>, s.width, s.height);
  t.wrapS = t.wrapT = RepeatWrapping;
  t.minFilter = t.magFilter = LinearFilter;
  if (k === 'color') t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
};

/** The path tracer reads scattering from extra fields on the material (KHR_materials_scatter). */
type Scatter = { scatterStrength?: number; multiscatterColor?: Color; scatterAnisotropy?: number };

const VASE = { x: -2.05, z: -1.15 };

export class StillLife {
  readonly group = new Group();
  private flowers: Mesh[] = [];
  private pool = new MeshPool();
  private petalMat = new MeshPhysicalMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.62, transmission: 0.38, thickness: 0, ior: 1.35, sheen: 0.25, sheenRoughness: 0.5 });
  private greenMat = new MeshPhysicalMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.5, transmission: 0.12, thickness: 0, ior: 1.4 });
  private darkMat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.8 });

  constructor(scene: Scene) { scene.add(this.group); }

  private add(g: BufferGeometry, m: Material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, s = 1) {
    const mesh = new Mesh(g, m);
    mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); mesh.scale.setScalar(s);
    this.group.add(mesh);
    return mesh;
  }

  async build(tex: Textures, decay: number, onProgress: (done: number) => void) {
    const CL = { x: 0.95, z: 1.3, ry: 0.13 }, R = 0.4;
    const toCloth = (x: number, z: number, r: number) => {
      const p = new Vector3(x - CL.x, 0, z - CL.z).applyEuler(new Euler(0, -CL.ry, 0));
      return { x: p.x, z: p.z, r };
    };
    // the biggest meshes go first, so none of them is left running alone at the end
    const jobs = [
      this.pool.make('vase'), this.pool.make('orange', 1.3), this.pool.make('orange', 4.1), this.pool.make('orange', 7.7),
      this.pool.make('cloth', 5.0, 3.0, [toCloth(1.0, 1.28, 0.5), toCloth(1.95, 1.12, 0.45), toCloth(1.95, 1.95, 0.75), toCloth(0.2, 0.45, 0.8), toCloth(0.28, 1.72, 0.3), toCloth(2.75, 1.75, 0.7), toCloth(0.45, -0.3, 0.55), toCloth(1.62, -0.35, 0.45)]),
      this.pool.make('half', 4.1, R), this.pool.make('half', 9.2, R), this.pool.make('slice', 3.3), this.pool.make('slice', 5.5, 0.33, 0.045),
    ] as const;
    const glasses = this.glasses(), flowers = this.setDecay(decay);
    const pending: Promise<unknown>[] = [...jobs, glasses, flowers];
    let done = 0;
    for (const p of pending) void p.then(() => onProgress(++done / pending.length), () => {});

    const wood = new MeshPhysicalMaterial({ map: tex.oak, vertexColors: true, roughnessMap: tex.oakRough, roughness: 1, normalMap: tex.oakNormal, normalScale: new Vector2(1.4, 1.4) });
    this.add(tableGeometry(), wood);
    const plaster = new MeshPhysicalMaterial({ map: tex.wall, roughness: 0.93, normalMap: tex.wallNormal, normalScale: new Vector2(2, 2) });
    // the scan is a dark render; this lifts it to the albedo of old limewash
    plaster.color.setRGB(1.95, 1.8, 1.55, LinearSRGBColorSpace);
    this.add(wallGeometry(60, 14.2, 1.2), plaster, 0, -0.5, -14.6);
    this.add(new BoxGeometry(60, 0.45, 1.7), new MeshPhysicalMaterial({ color: '#a3694a', roughness: 0.85 }), 0, 6.8, -14.6);
    this.add(new BoxGeometry(80, 0.4, 60), new MeshPhysicalMaterial({ color: '#9c8a72', roughness: 0.95 }), 0, -7.8, 0);
    this.shrub();

    const skin = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.46, ior: 1.47, clearcoat: 0.22, clearcoatRoughness: 0.32 });
    const [vase, o1, o2, o3, cloth, half1, half2, slice, rimSlice] = await Promise.all(jobs);
    const fruit = [o1.main, o2.main, o3.main];
    const stem = stemGeometry(), stemMat = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.9 });
    const place: [number, number, number, number, number, number, number, number][] = [
      // x, y, z, rx, ry, rz, scale, shape
      [-0.98, R * 0.965, 0.35, 0.55, 0.4, 0.25, 1.04, 0], [-0.96, R * 0.96, -0.62, -0.3, 1.8, -0.5, 0.98, 1],
      [3.0, R * 0.975, -0.15, 0.9, 2.7, -0.35, 1.06, 2], [3.62, R * 0.96, -0.95, 0.2, 5.0, 0.7, 0.99, 0], [-3.55, R * 0.96, -0.75, 0.35, 3.3, 0.5, 1.0, 1],
    ];
    const nub = new Vector3();
    place.forEach(([x, y, z, rx, ry, rz, s, k]) => {
      const o = this.add(fruit[k], skin, x, y * s, z, rx, ry, rz, s);
      nub.set(0, R * 0.895, 0).applyEuler(o.rotation).multiplyScalar(s).add(o.position);
      this.add(stem, stemMat, nub.x, nub.y, nub.z, rx, ry, rz, s);
    });
    const leafMat = new MeshPhysicalMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.36, transmission: 0.1, thickness: 0, ior: 1.45 });
    this.add(citrusLeafGeometry(2), leafMat, 3.05, 0.77, 0.12, 0.35, -0.5, -0.25, 0.95);
    this.add(citrusLeafGeometry(6), leafMat, 3.3, 0.02, 0.62, 0.05, -0.75, 0, 0.9);

    const linen = new MeshPhysicalMaterial({ map: map(tex.linen, 'color'), vertexColors: true, side: DoubleSide, roughness: 0.92, bumpMap: map(tex.linen, 'bump'), bumpScale: 0.011, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new Color('#efe9dc') });
    this.add(cloth.main, linen, CL.x, 0, CL.z, 0, CL.ry, 0);
    const pulp = new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.28, ior: 1.38, clearcoat: 0.55, clearcoatRoughness: 0.12 });
    this.add(half1.main, pulp, 1.0, 0.36, 1.28, 0.62, 0.42, 0.05);
    this.add(half2.main, pulp, 1.95, 0.4, 1.12, 0.16, 1.4, 0.08);
    this.add(slice.main, pulp, 0.28, 0.05, 1.72, 0.02, 0.5, 0.02);

    const knife = knifeGeometry();
    const steel = new MeshPhysicalMaterial({ color: '#c9ccd0', metalness: 1, roughness: 0.16, side: DoubleSide });
    const kg: [number, number, number, number, number, number] = [2.35, 0.025, 1.85, 0, Math.PI + 0.42, 0];
    this.add(knife.blade, steel, ...kg);
    this.add(knife.handle, new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.42, side: DoubleSide }), ...kg);
    this.add(knife.rivets, new MeshPhysicalMaterial({ color: '#c79a5b', metalness: 1, roughness: 0.3 }), ...kg);

    // slice of orange hung on the rim of the juice glass
    this.add(rimSlice.main, pulp, 1.62 + 0.3, 1.5, -0.42 + 0.2, Math.PI / 2, 0, 0.5);
    this.add(vase.main, new MeshPhysicalMaterial({ vertexColors: true, roughness: 0.38, clearcoat: 0.35, clearcoatRoughness: 0.18 }), VASE.x, 0, VASE.z);
    this.drops();
    await Promise.all([glasses, flowers]);
    this.pool.shrink();

    // what is left is small enough to do here
    this.group.traverse((o) => {
      if (o instanceof Mesh && !o.geometry.boundsTree) o.geometry.boundsTree = new MeshBVH(o.geometry, BVH_OPTIONS);
    });
  }

  private async glasses() {
    const clear = () => new MeshPhysicalMaterial({ color: '#ffffff', transmission: 1, thickness: 1, roughness: 0, ior: 1.5, attenuationColor: new Color('#dff0e8'), attenuationDistance: 6 });
    const juice = (color: string, distance: number, extra: Scatter = {}) =>
      Object.assign(new MeshPhysicalMaterial({ color: '#ffffff', transmission: 1, thickness: 1, roughness: 0, ior: 1.34, attenuationColor: new Color(color), attenuationDistance: distance }), extra);
    const set: [keyof typeof GLASSES, number, number, MeshPhysicalMaterial][] = [
      ['tumbler', 0.45, -0.3, juice('#d3122f', 0.42)],
      ['highball', 1.62, -0.42, juice('#8a8a8a', 0.05, { scatterStrength: 1, multiscatterColor: new Color('#ffab22'), scatterAnisotropy: 0.55 })],
      ['slim', 2.35, -1.05, juice('#15a06e', 0.5)],
      ['goblet', 0.72, -1.55, juice('#1d59c9', 0.6)],
    ];
    await Promise.all(set.map(async ([k, x, z, m]) => {
      const y = k === 'tumbler' || k === 'highball' ? 0.022 : 0.002;
      const { glass, liquid } = await this.pool.make('glass', k, k === 'highball');
      this.add(glass, clear(), x, y, z);
      this.add(liquid, m, x, y, z);
    }));
  }

  private drops() {
    const r = rng(91), m = new Matrix4(), q = new Quaternion(), s = new Vector3(), p = new Vector3();
    const water = new MeshPhysicalMaterial({ transmission: 1, thickness: 1, roughness: 0, ior: 1.33 });
    const N = 34, mesh = new InstancedMesh(dropGeometry(), water, N);
    for (let i = 0; i < N; i++) {
      const c = i % 3, a = r() * 6.28, d = 0.12 + r() * 0.55;
      const [x, z] = [[-0.45, 0.62], [3.05, 0.95], [-1.5, 0.75]][c];
      const k = 0.012 + Math.pow(r(), 3) * 0.05;
      m.compose(p.set(x + Math.cos(a) * d, -0.004, z + Math.sin(a) * d * 0.6), q.identity(), s.set(k * (0.85 + r() * 0.4), k * 0.75, k));
      mesh.setMatrixAt(i, m);
    }
    this.group.add(mesh);
  }

  /** Olive-like shrub against the wall; it only ever appears out of focus. */
  private shrub() {
    const r = rng(12), leaf = citrusLeafGeometry(3);
    const mat = new MeshPhysicalMaterial({ vertexColors: true, side: DoubleSide, roughness: 0.45, transmission: 0.15, thickness: 0 });
    const N = 1700, mesh = new InstancedMesh(leaf, mat, N), m = new Matrix4(), q = new Quaternion(), e = new Euler(), p = new Vector3(), s = new Vector3();
    for (let i = 0; i < N; i++) {
      const left = i % 5 < 3, a = r() * 6.28, y = -4 + Math.pow(r(), 0.7) * (left ? 8.6 : 6.1);
      const rad = (left ? 2.5 : 1.9) * Math.sqrt(r()) * (1 - Math.max(0, (y - 1) / 9));
      p.set((left ? -7.6 : 7.4) + Math.cos(a) * rad + Math.sin(y * 1.7) * 0.4, y, -11.4 + Math.sin(a) * rad * 0.6);
      e.set(r() * 1.4 - 0.7, r() * 6.28, r() * 1.6 - 0.9);
      const k = 0.6 + r() * 0.5;
      mesh.setMatrixAt(i, m.compose(p, q.setFromEuler(e), s.set(k, k, k * 0.8)));
    }
    this.group.add(mesh);
  }

  /** 0 = just bought, 1 = spent. Rebuilds only the bouquet. */
  async setDecay(decay: number) {
    const b = await this.pool.make('bouquet', { x: VASE.x, y: 2.12, z: VASE.z, r: 0.27 }, decay);
    for (const f of this.flowers) { this.group.remove(f); f.geometry.dispose(); }
    this.flowers = [this.add(b.petals, this.petalMat), this.add(b.greens, this.greenMat), this.add(b.stamens, this.darkMat)];
  }

  dispose() { this.pool.dispose(); }
}
