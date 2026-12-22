import { MeshBVH } from 'three-mesh-bvh';
import { builders, BVH_OPTIONS } from './builders';
import type { PackedMesh } from './pool';

type Job = { name: keyof typeof builders; args: unknown[] };
const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<Job>) => void) | null;
  postMessage(m: unknown, transfer: Transferable[]): void;
};
ctx.onmessage = ({ data: { name, args } }) => {
  const made = (builders[name] as (...a: unknown[]) => Record<string, import('three').BufferGeometry>)(...args);
  const out: Record<string, PackedMesh> = {}, buffers = new Set<ArrayBuffer>();
  for (const [key, geometry] of Object.entries(made)) {
    const bvh = MeshBVH.serialize(new MeshBVH(geometry, BVH_OPTIONS), { cloneBuffers: false });
    const attributes: PackedMesh['attributes'] = {};
    for (const [n, a] of Object.entries(geometry.attributes)) {
      attributes[n] = { array: a.array as Float32Array, itemSize: a.itemSize };
      buffers.add(a.array.buffer as ArrayBuffer);
    }
    bvh.roots.forEach((r) => buffers.add(r as ArrayBuffer));
    if (bvh.index) buffers.add(bvh.index.buffer as ArrayBuffer);
    out[key] = { attributes, bvh };
  }
  ctx.postMessage(out, [...buffers]);
};
