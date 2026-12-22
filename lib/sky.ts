import { clamp, fbm, mix, noise3, smoothstep } from './noise';

export type SunState = {
  /** degrees; 0 = behind the camera, 90 = from the right, 180 = behind the table */
  azimuth: number;
  /** degrees above the horizon */
  elevation: number;
  /** multiplier on the light reaching the atmosphere, 1 = a real clear day */
  intensity: number;
  /** 0 = clear, 1 = fully overcast */
  cloud: number;
};

const RE = 6371e3, RA = 6471e3, HR = 8e3, HM = 1200;
const BR = [5.5e-6, 13.0e-6, 22.4e-6];
const BM = 11e-6, G = 0.76;
const OZONE = [0.65e-6 * 0.6, 1.88e-6 * 0.6, 0.085e-6 * 0.6];
const SUN_TOA = 20;

export function sunDirection(s: Pick<SunState, 'azimuth' | 'elevation'>): [number, number, number] {
  const a = (s.azimuth * Math.PI) / 180, e = (s.elevation * Math.PI) / 180;
  return [Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)];
}

function depthToSpace(h0: number, mu: number, steps: number): [number, number] {
  const r = RE + h0;
  const L = -r * mu + Math.sqrt(r * r * (mu * mu - 1) + RA * RA);
  const ds = L / steps;
  let dr = 0, dm = 0;
  for (let i = 0; i < steps; i++) {
    const t = (i + 0.5) * ds;
    const h = Math.sqrt(r * r + t * t + 2 * r * t * mu) - RE;
    dr += Math.exp(-h / HR) * ds; dm += Math.exp(-h / HM) * ds;
  }
  return [dr, dm];
}

const extinction = (dr: number, dm: number, c: number) => Math.exp(-(BR[c] * dr + BM * 1.1 * dm + OZONE[c] * dr));

/** Direct sunlight at the table: irradiance on a surface facing the sun, and the disc's angular radius. */
export function sunLight(s: SunState) {
  const [dr, dm] = depthToSpace(0, Math.sin((Math.max(s.elevation, 0.5) * Math.PI) / 180), 40);
  const through = Math.pow(1 - s.cloud, 2.2);
  const e = [0, 1, 2].map((c) => SUN_TOA * s.intensity * extinction(dr, dm, c) * through);
  // haze and thin cloud spread the disc, which is what softens shadow edges
  const angle = mix(0.75, 5, Math.pow(s.cloud, 1.4));
  return { irradiance: e as [number, number, number], angle: (angle * Math.PI) / 180 };
}

const LW = 160, LH = 80;
export const SKY_W = 1024, SKY_H = 512;
const low = new Float32Array(LW * (LH + 1) * 3);
let clouds: Float32Array | null = null;
let trees: Float32Array | null = null;

function precompute() {
  clouds = new Float32Array(SKY_W * SKY_H);
  trees = new Float32Array(SKY_W);
  for (let i = 0; i < SKY_W; i++) {
    const a = ((i + 0.5) / SKY_W - 0.5) * Math.PI * 2, x = Math.cos(a), z = Math.sin(a);
    trees[i] = 0.1 + 0.11 * noise3(x * 2.2, z * 2.2, 5) + 0.05 * noise3(x * 9, z * 9, 2) + 0.025 * noise3(x * 34, z * 34, 9);
  }
  for (let j = SKY_H / 2; j < SKY_H; j++) {
    const el = ((j + 0.5) / SKY_H - 0.5) * Math.PI;
    for (let i = 0; i < SKY_W; i++) {
      const a = ((i + 0.5) / SKY_W - 0.5) * Math.PI * 2;
      const k = Math.cos(el) / (Math.sin(el) + 0.12);
      clouds[j * SKY_W + i] = fbm(Math.cos(a) * k * 1.3, Math.sin(a) * k * 1.3, 4.2, 5);
    }
  }
}

/** Writes a linear HDR equirect sky (RGBA float). The sun disc is left out: it is a separate light. */
export function renderSky(s: SunState, data: Float32Array) {
  if (!clouds || !trees) precompute();
  const sun = sunDirection(s);
  const I = SUN_TOA * s.intensity;

  // single scattering on a coarse grid; the result is smooth enough to interpolate
  const STEPS = 14;
  for (let j = 0; j <= LH; j++) {
    const el = Math.pow(j / LH, 1.6) * (Math.PI / 2);
    const mu = Math.sin(el), ce = Math.cos(el);
    const L = -RE * mu + Math.sqrt(RE * RE * (mu * mu - 1) + RA * RA);
    for (let i = 0; i < LW; i++) {
      const a = (i / LW - 0.5) * Math.PI * 2;
      const dx = Math.cos(a) * ce, dz = Math.sin(a) * ce;
      const cosT = dx * sun[0] + mu * sun[1] + dz * sun[2];
      const pr = (3 / (16 * Math.PI)) * (1 + cosT * cosT);
      const pm = (3 / (8 * Math.PI)) * ((1 - G * G) * (1 + cosT * cosT)) / ((2 + G * G) * Math.pow(1 + G * G - 2 * G * cosT, 1.5));
      let dr = 0, dm = 0, prev = 0;
      const sum = [0, 0, 0];
      for (let k = 0; k < STEPS; k++) {
        const t1 = L * Math.pow((k + 1) / STEPS, 2), t = (prev + t1) / 2, ds = t1 - prev;
        prev = t1;
        const px = dx * t, py = RE + mu * t, pz = dz * t;
        const r = Math.sqrt(px * px + py * py + pz * pz), h = r - RE;
        const hr = Math.exp(-h / HR) * ds, hm = Math.exp(-h / HM) * ds;
        dr += hr / 2; dm += hm / 2;
        const muS = (px * sun[0] + py * sun[1] + pz * sun[2]) / r;
        const [lr, lm] = depthToSpace(h, muS, 5);
        for (let c = 0; c < 3; c++) sum[c] += extinction(dr + lr, dm + lm, c) * (hr * BR[c] * pr + hm * BM * pm);
        dr += hr / 2; dm += hm / 2;
      }
      const o = (j * LW + i) * 3;
      // 1.45 stands in for the multiple scattering a single scattering march leaves out
      for (let c = 0; c < 3; c++) low[o + c] = sum[c] * I * 1.45;
    }
  }

  // light arriving on the ground, for the horizon and the lower hemisphere
  const direct = sunLight(s).irradiance;
  const clear = sunLight({ ...s, cloud: 0 }).irradiance;
  const up = Math.max(sun[1], 0.02);
  const overcast = (clear[0] + clear[1] + clear[2]) / 3 * up * 0.42 + I * 0.012;
  const skyE = low[(Math.floor(LH * 0.7) * LW) * 3 + 1] * Math.PI;
  const sunAz = Math.atan2(sun[2], sun[0]);

  for (let j = 0; j < SKY_H; j++) {
    const el = ((j + 0.5) / SKY_H - 0.5) * Math.PI, sinE = Math.sin(el);
    const fy = Math.pow(Math.max(el, 0) / (Math.PI / 2), 1 / 1.6) * LH;
    const y0 = Math.min(LH - 1, Math.floor(fy)), ty = fy - y0;
    for (let i = 0; i < SKY_W; i++) {
      const fx = ((i + 0.5) / SKY_W) * LW, x0 = Math.floor(fx) % LW, x1 = (x0 + 1) % LW, tx = fx - Math.floor(fx);
      const o = (j * SKY_W + i) * 4;
      const n = clouds![j * SKY_W + i];
      const cover = el > 0 ? smoothstep(0.16 - s.cloud * 0.75, 0.55 - s.cloud * 0.75, n) * smoothstep(0, 0.12, el) : 0;
      const a = ((i + 0.5) / SKY_W - 0.5) * Math.PI * 2;
      const cosT = Math.cos(el) * Math.cos(a - sunAz) * Math.cos(Math.asin(clamp(sun[1], -1, 1))) + sinE * sun[1];
      const tree = smoothstep(-0.006, 0.006, trees![i] - el);
      const sideLit = 0.5 - 0.5 * Math.cos(a - sunAz);
      for (let c = 0; c < 3; c++) {
        const top = mix(low[(y0 * LW + x0) * 3 + c], low[(y0 * LW + x1) * 3 + c], tx);
        const bot = mix(low[((y0 + 1) * LW + x0) * 3 + c], low[((y0 + 1) * LW + x1) * 3 + c], tx);
        let v = mix(top, bot, ty);
        const grey = (overcast / Math.PI) * (1 + 2 * Math.max(sinE, 0)) / 1.9 * (1 + n * 0.5);
        const lit = (clear[c] / Math.PI) * (0.35 + 0.45 * Math.pow(Math.max(cosT, 0), 6)) * (0.75 + up * 0.5);
        v = mix(v, mix(lit, grey, smoothstep(0.1, 0.85, s.cloud)), cover);
        const E = direct[c] * up + skyE + overcast * s.cloud;
        const foliage = [0.045, 0.065, 0.022][c] * (E / Math.PI) * (0.5 + 1.3 * sideLit) * (1 + n * 0.3);
        const ground = [0.2, 0.17, 0.125][c] * (E / Math.PI);
        v = mix(v, mix(ground, foliage, smoothstep(-0.05, 0.0, el)), el < -0.05 ? 1 : tree);
        data[o + c] = v;
      }
      data[o + 3] = 1;
    }
  }
}
