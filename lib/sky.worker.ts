import { renderSky, SKY_H, SKY_W, type SunState } from './sky';

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent<{ sun: SunState; buffer: ArrayBuffer | null }>) => void) | null;
  postMessage(m: unknown, transfer: Transferable[]): void;
};
ctx.onmessage = (e) => {
  const data = e.data.buffer ? new Float32Array(e.data.buffer) : new Float32Array(SKY_W * SKY_H * 4);
  renderSky(e.data.sun, data);
  ctx.postMessage(data, [data.buffer as ArrayBuffer]);
};
