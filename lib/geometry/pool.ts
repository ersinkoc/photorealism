import { BufferAttribute, BufferGeometry } from 'three';
import { MeshBVH, type SerializedBVH } from 'three-mesh-bvh';
import type { Builders } from './builders';

export type PackedMesh = { attributes: Record<string, { array: Float32Array; itemSize: number }>; bvh: SerializedBVH };

function unpack(m: PackedMesh) {
  const g = new BufferGeometry();
  for (const [n, a] of Object.entries(m.attributes)) g.setAttribute(n, new BufferAttribute(a.array, a.itemSize));
  g.boundsTree = MeshBVH.deserialize(m.bvh, g);
  return g;
}

type Task = { message: { name: string; args: unknown[] }; done: (m: Record<string, PackedMesh>) => void; fail: (e: Error) => void };

/** Builds meshes together with their ray acceleration trees, several at a time and off the main thread. */
export class MeshPool {
  private idle: Worker[] = [];
  private all = new Set<Worker>();
  private queue: Task[] = [];
  private limit = Math.min(8, Math.max(2, (navigator.hardwareConcurrency || 4) - 2));

  async make<K extends keyof Builders>(name: K, ...args: Parameters<Builders[K]>): Promise<ReturnType<Builders[K]>> {
    const packed = await new Promise<Record<string, PackedMesh>>((done, fail) => {
      this.queue.push({ message: { name, args }, done, fail });
      this.next();
    });
    return Object.fromEntries(Object.entries(packed).map(([k, m]) => [k, unpack(m)])) as ReturnType<Builders[K]>;
  }

  private next() {
    if (!this.queue.length) return;
    let w = this.idle.pop();
    if (!w) {
      if (this.all.size >= this.limit) return;
      w = new Worker(new URL('./mesh.worker.ts', import.meta.url), { type: 'module' });
      this.all.add(w);
    }
    const worker = w, task = this.queue.shift()!;
    const release = () => { this.idle.push(worker); this.next(); };
    worker.onmessage = (e: MessageEvent<Record<string, PackedMesh>>) => { task.done(e.data); release(); };
    worker.onerror = (e) => { task.fail(new Error(`${task.message.name}: ${e.message}`)); release(); };
    worker.postMessage(task.message);
  }

  /** Keeps one worker for the flowers, which can change at any time. */
  shrink() {
    this.limit = 1;
    for (const w of this.idle.splice(1)) { w.terminate(); this.all.delete(w); }
  }

  dispose() {
    this.queue.length = 0;
    this.all.forEach((w) => w.terminate());
    this.all.clear();
    this.idle.length = 0;
  }
}
