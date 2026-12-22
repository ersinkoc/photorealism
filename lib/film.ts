import { CustomToneMapping, type WebGPURenderer } from 'three/webgpu';
import { agxToneMapping, dot, Fn, max, mix, pow, smoothstep, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';

/**
 * AgX keeps coloured highlights from clipping but leaves the picture flat, the way a raw file is.
 * This is the "print": an S-curve around middle grey and some of the lost saturation back.
 */
const print = Fn(([color, exposure]: [Node<'vec3'>, Node<'float'>]) => {
  const flat = agxToneMapping(color, exposure) as Node<'vec3'>;
  const display = pow(max(flat, 0), vec3(1 / 2.2));
  const curve = mix(display, smoothstep(0, 1, display), 0.42);
  const luma = dot(curve, vec3(0.2126, 0.7152, 0.0722));
  const rich = mix(vec3(luma), curve, 1.12);
  return pow(max(rich, 0), vec3(2.2)).clamp(0, 1);
});

type Library = { addToneMapping(fn: unknown, id: number): void };

export function applyFilmLook(renderer: WebGPURenderer) {
  (renderer as unknown as { library: Library }).library.addToneMapping(print, CustomToneMapping);
  renderer.toneMapping = CustomToneMapping;
}
