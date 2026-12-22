import type { BufferGeometry } from 'three';
import { SAH } from 'three-mesh-bvh';
import { buildGlass, GLASSES } from './glass';
import { halfOrangeGeometry, orangeGeometry, sliceGeometry } from './orange';
import { clothGeometry, vaseGeometry, type Rest } from './props';
import { bouquet, shrubGeometry, type Mouth } from './tulips';

/** Everything heavy enough to be worth a worker. Each entry returns one or more named meshes. */
export const builders = {
  vase: () => ({ main: vaseGeometry() }),
  orange: (seed: number) => ({ main: orangeGeometry(seed) }),
  half: (seed: number, radius: number) => ({ main: halfOrangeGeometry(seed, radius) }),
  slice: (seed: number, radius?: number, thickness?: number) => ({ main: sliceGeometry(seed, radius, thickness) }),
  cloth: (width: number, depth: number, rests: Rest[]) => ({ main: clothGeometry(width, depth, rests) }),
  glass: (kind: keyof typeof GLASSES, cloudy: boolean) => buildGlass(GLASSES[kind], cloudy),
  shrub: () => ({ main: shrubGeometry() }),
  bouquet: (mouth: Mouth, decay: number) => bouquet(mouth, decay),
} satisfies Record<string, (...args: never[]) => Record<string, BufferGeometry>>;

export type Builders = typeof builders;

/** Must match the options three-gpu-pathtracer builds with, since it picks these trees up as its own. */
export const BVH_OPTIONS = { strategy: SAH, targetLeafSize: 5 } as const;
