import { generate, type Band, type TextureName } from './textures';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ name: TextureName; band: Band }>) => void) | null;
  postMessage(m: unknown, transfer: Transferable[]): void;
};
ctx.onmessage = (e) => {
  const t = generate[e.data.name](e.data.band);
  ctx.postMessage(t, [t.color.buffer, t.rough.buffer, t.bump.buffer] as Transferable[]);
};
