import { DataTexture, FloatType, LinearFilter, LinearSRGBColorSpace, ClampToEdgeWrapping, Raycaster, RectAreaLight, RepeatWrapping, RGBAFormat, Scene, Vector2, Vector3, WebGPURenderer } from 'three/webgpu';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { PhysicalCamera } from 'three-gpu-pathtracer';
import { OIDNDenoiser, TRANSMISSIVE_BACKGROUND_ENVIRONMENT, WebGPUPathTracer } from 'three-gpu-pathtracer/webgpu';
import { initUNetFromURL } from 'oidn-webgpu';
import { applyFilmLook } from './film';
import { SKY_H, SKY_W, sunDirection, sunLight, type SunState } from './sky';
import { loadTextures, StillLife } from './still-life';

export type Settings = SunState & {
  /** age of the bouquet, 0..1 */
  decay: number;
  /** stops, relative to the default exposure */
  exposure: number;
  /** f-number */
  aperture: number;
  samples: number;
};

export const DEFAULTS: Settings = { azimuth: 118, elevation: 34, intensity: 1, cloud: 0.04, decay: 0.42, exposure: 0, aperture: 5.6, samples: 256 };

export type Status = { stage: 'loading' | 'compiling' | 'rendering' | 'denoising' | 'done' | 'error'; label: string; progress: number };

const DENOISER_WEIGHTS = '/oidn/rt_hdr_alb_nrm.tza';
const BASE_EXPOSURE = 0.4;
const SUN_DISTANCE = 600;
/** Samples behind the first denoised picture, shown while the full render is still collecting light. */
const DRAFT_SAMPLES = 16;
/** Samples behind the second one, the first at full resolution. The render then carries on from these. */
const PROOF_SAMPLES = 48;
/** Pixels traced for the draft and for the full render. Larger windows are scaled up, except for prints. */
const DRAFT_PIXELS = 0.55e6, FULL_PIXELS = 2.6e6, PRINT_SAMPLES = 2048;
/** GPU milliseconds per frame: short while things move, long once they rest, which traces about twice as fast. */
const MOVING_MS = 22, RESTING_MS = 60, REST_AFTER_MS = 150;
const HOME = { position: new Vector3(1.2, 3.9, 14.2), target: new Vector3(0.0, 1.62, -0.4) };

export class Studio {
  private renderer!: WebGPURenderer;
  private tracer!: WebGPUPathTracer;
  private denoiser!: OIDNDenoiser;
  private scene = new Scene();
  private camera = new PhysicalCamera(21, 1, 0.1, 200);
  private controls!: OrbitControls;
  private still!: StillLife;
  private sun = new RectAreaLight(0xffffff, 1, 1, 1);
  private sky: DataTexture;
  private skyWorker!: Worker;
  private skySpare: ArrayBuffer | null = null;
  private skyBusy = false;
  private skyNext: SunState | null = null;
  private skyReady: (() => void) | null = null;
  private settings: Settings = { ...DEFAULTS };
  private ready = false;
  private disposed = false;
  private building = false;
  private rebuild = false;
  private capture: ((b: Blob | null) => void) | null = null;
  private observer?: ResizeObserver;
  private inset = 0;
  /** Holds the latest denoised picture above the live canvas, which goes back to showing raw samples. */
  private proof = document.createElement('canvas');
  private draft = true;
  private finished = false;
  private changedAt = 0;

  constructor(private canvas: HTMLCanvasElement, private onStatus: (s: Status) => void, private onLive: () => void) {
    this.sky = new DataTexture(new Float32Array(SKY_W * SKY_H * 4), SKY_W, SKY_H, RGBAFormat, FloatType);
    this.sky.colorSpace = LinearSRGBColorSpace;
    this.sky.wrapS = RepeatWrapping; this.sky.wrapT = ClampToEdgeWrapping;
    this.sky.minFilter = this.sky.magFilter = LinearFilter;
  }

  async init(initial: Settings) {
    this.settings = { ...initial };
    const load = (label: string, progress: number) => this.onStatus({ stage: 'loading', label, progress });
    load('Ekran kartı hazırlanıyor', 0.02);

    // meshes, textures and denoiser weights do not need the GPU, so they get a head start
    this.still = new StillLife(this.scene);
    const built = this.still.build(loadTextures(), this.settings.decay, (done) => load('Nesneler hazırlanıyor', 0.1 + 0.75 * done));
    built.catch(() => {}); // reported where it is awaited
    void fetch(DENOISER_WEIGHTS).catch(() => {});

    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('NO_WEBGPU');
    if (this.disposed) return;
    const { maxStorageBufferBindingSize, maxBufferSize, maxTextureDimension2D } = adapter.limits;
    this.renderer = new WebGPURenderer({
      canvas: this.canvas, antialias: false, powerPreference: 'high-performance',
      requiredLimits: { maxStorageBufferBindingSize, maxBufferSize, maxTextureDimension2D },
    });
    await this.renderer.init();
    if (this.disposed) { this.renderer.dispose(); return; }
    applyFilmLook(this.renderer);
    this.applyExposure();

    const tracer = this.tracer = new WebGPUPathTracer(this.renderer);
    tracer.commonAttributes = ['normal'];
    tracer.maxBounces = 10;
    tracer.maxSubsurfaceBounces = 96;
    tracer.transmissiveBackground = TRANSMISSIVE_BACKGROUND_ENVIRONMENT;
    tracer.filterGlossyFactor = 0.5;
    // any clamp at all removes the caustics: they are rare paths that hit the sun's disc directly
    tracer.clampIndirect = 0;
    tracer.targetFrameTime = MOVING_MS;
    this.denoiser = new OIDNDenoiser({ initUNetFromURL, auxWeightsUrl: DENOISER_WEIGHTS });
    this.denoiser.addEventListener('error', (e) => console.error('[denoiser]', e.error));
    tracer.setDenoiser(this.denoiser);
    tracer.addEventListener('progress', (e) => {
      if (!this.ready) {
        if (e.stage === 'building') load('Işın ağacı kuruluyor', 0.8 + 0.12 * (e.progress ?? 0));
        else if (e.stage === 'compiling') load('Işık çekirdekleri derleniyor', 0.94);
        return;
      }
      if (this.building) return;
      if (e.stage === 'rendering' && this.draft) this.onStatus({ stage: 'rendering', label: 'Taslak hesaplanıyor', progress: (e.progress ?? 0) * 0.1 });
      else if (e.stage === 'rendering') this.onStatus({ stage: 'rendering', label: `${Math.round(e.samples?.avg ?? 0)} / ${this.settings.samples} örnek`, progress: Math.min(1, (e.samples?.avg ?? 0) / this.settings.samples) });
      else if (e.stage === 'denoising') this.onStatus({ stage: 'denoising', label: 'Son kumlanma temizleniyor', progress: e.progress ?? 0 });
      else this.onStatus({ stage: 'compiling', label: 'Işık çekirdekleri derleniyor', progress: e.progress ?? 0 });
    });
    tracer.addEventListener('complete', () => { this.finished = true; });
    this.proof.className = 'proof';
    this.proof.hidden = true;
    this.canvas.after(this.proof);

    this.camera.position.copy(HOME.position);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.target.copy(HOME.target);
    Object.assign(this.controls, { minDistance: 3.5, maxDistance: 17, minPolarAngle: 0.5, maxPolarAngle: 1.5, minAzimuthAngle: -0.95, maxAzimuthAngle: 0.95, enableDamping: true, dampingFactor: 0.12, rotateSpeed: 0.5 });
    this.controls.update();
    this.focusOn(new Vector3(0.75, 0.55, 0.45));
    this.applyAperture();
    this.controls.addEventListener('change', () => { this.cameraMoved(); });

    this.skyWorker = new Worker(new URL('./sky.worker.ts', import.meta.url), { type: 'module' });
    this.skyWorker.onmessage = (e: MessageEvent<Float32Array<ArrayBuffer>>) => this.receiveSky(e.data);
    const skyDone = new Promise<void>((r) => { this.skyReady = r; });
    this.applySun();

    Object.assign(this.sun, { isCircular: true, visibleToCameraRays: false });
    this.scene.add(this.sun);
    this.scene.environment = this.sky;
    this.scene.background = this.sky;

    this.resize();
    await skyDone;
    if (this.disposed) return;
    await built;
    if (this.disposed) return;

    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(this.canvas.parentElement!);
    load('Işın ağacı kuruluyor', 0.8);
    await new Promise((r) => setTimeout(r));
    this.scene.updateMatrixWorld(true);
    await this.tracer.setScene(this.scene, this.camera);
    if (this.disposed) return;
    this.ready = true;
    this.invalidate();
    this.renderer.setAnimationLoop(this.frame);
  }

  private frame = () => {
    this.controls.update();
    if (performance.now() - this.changedAt > REST_AFTER_MS) this.tracer.targetFrameTime = RESTING_MS;
    this.tracer.renderSample();
    if (this.finished) {
      this.finished = false;
      if (this.tracer.maxSamples < this.settings.samples) this.refine();
      else {
        this.proof.hidden = true;
        this.onLive();
        this.onStatus({ stage: 'done', label: 'Fotoğraf hazır', progress: 1 });
      }
      this.draft = false;
    }
    if (this.capture) { const done = this.capture; this.capture = null; (this.proof.hidden ? this.canvas : this.proof).toBlob(done, 'image/png'); }
  };

  private scaleTo(pixels: number) { return Math.min(1, Math.sqrt(pixels / (this.canvas.width * this.canvas.height))); }

  private get fullScale() { return this.settings.samples >= PRINT_SAMPLES ? 1 : this.scaleTo(FULL_PIXELS); }

  /** Keeps the denoised picture on screen and renders the next, better one underneath it. Must run in the frame that drew it. */
  private refine() {
    this.onLive();
    this.proof.width = this.canvas.width;
    this.proof.height = this.canvas.height;
    this.proof.getContext('2d')!.drawImage(this.canvas, 0, 0);
    this.proof.hidden = false;
    this.tracer.renderScale = this.fullScale;
    this.tracer.maxSamples = this.draft && this.settings.samples > PROOF_SAMPLES * 1.5 ? PROOF_SAMPLES : this.settings.samples;
  }

  /** The picture on screen no longer matches the scene: start again from a quick draft. */
  private invalidate() {
    this.proof.hidden = true;
    this.draft = true;
    this.finished = false;
    this.changedAt = performance.now();
    this.tracer.targetFrameTime = MOVING_MS;
    this.tracer.renderScale = this.settings.samples > DRAFT_SAMPLES ? Math.min(this.fullScale, this.scaleTo(DRAFT_PIXELS)) : this.fullScale;
    this.tracer.maxSamples = Math.min(DRAFT_SAMPLES, this.settings.samples);
  }

  private cameraMoved() {
    if (!this.ready) return;
    this.onLive();
    this.invalidate();
    this.tracer.updateCamera();
  }

  update(next: Settings) {
    const prev = this.settings;
    this.settings = { ...next };
    if (!this.tracer) return;
    if (Object.keys(next).some((k) => prev[k as keyof Settings] !== next[k as keyof Settings])) this.onLive();
    if (prev.azimuth !== next.azimuth || prev.elevation !== next.elevation || prev.intensity !== next.intensity || prev.cloud !== next.cloud) this.applySun();
    if (prev.exposure !== next.exposure) { this.applyExposure(); this.proof.hidden = true; }
    if (prev.aperture !== next.aperture) { this.applyAperture(); this.cameraMoved(); }
    if (prev.samples !== next.samples && this.ready) { this.invalidate(); this.tracer.reset(); }
    if (prev.decay !== next.decay) void this.ageFlowers();
  }

  private applyExposure() { this.renderer.toneMappingExposure = BASE_EXPOSURE * Math.pow(2, this.settings.exposure); }

  /** The scene is in decimetres while the camera model assumes metres, hence the factor of ten. */
  private applyAperture() { this.camera.fStop = this.settings.aperture / 10; }

  private applySun() {
    const s: SunState = { azimuth: this.settings.azimuth, elevation: this.settings.elevation, intensity: this.settings.intensity, cloud: this.settings.cloud };
    if (this.skyBusy) { this.skyNext = s; return; }
    this.skyBusy = true;
    this.pendingSun = s;
    this.skyWorker.postMessage({ sun: s, buffer: this.skySpare }, this.skySpare ? [this.skySpare] : []);
    this.skySpare = null;
  }
  private pendingSun: SunState = DEFAULTS;

  /** The disc and the sky it belongs to are always swapped together. */
  private receiveSky(data: Float32Array<ArrayBuffer>) {
    this.skyBusy = false;
    if (this.disposed) return;
    const old = this.sky.image.data as Float32Array;
    this.sky.image.data = data;
    this.skySpare = old.buffer as ArrayBuffer;
    this.sky.needsUpdate = true;

    const { irradiance: E, angle } = sunLight(this.pendingSun), d = sunDirection(this.pendingSun);
    const peak = Math.max(E[0], E[1], E[2], 1e-6), sinA = Math.sin(angle);
    this.sun.position.set(d[0], d[1], d[2]).multiplyScalar(SUN_DISTANCE);
    this.sun.lookAt(0, 0, 0);
    this.sun.width = this.sun.height = 2 * SUN_DISTANCE * Math.tan(angle);
    this.sun.color.setRGB(E[0] / peak, E[1] / peak, E[2] / peak, LinearSRGBColorSpace);
    this.sun.intensity = peak / (Math.PI * sinA * sinA);
    this.sun.updateMatrixWorld(true);
    if (this.ready) { this.invalidate(); this.tracer.updateLights(); this.tracer.updateEnvironment(); }
    this.skyReady?.(); this.skyReady = null;
    if (this.skyNext) { this.skyNext = null; this.applySun(); }
  }

  private async ageFlowers() {
    if (!this.ready) return;
    if (this.building) { this.rebuild = true; return; }
    this.building = true;
    do {
      this.rebuild = false;
      await this.still.setDecay(this.settings.decay);
      if (this.disposed) return;
      this.invalidate();
      this.scene.updateMatrixWorld(true);
      await this.tracer.setScene(this.scene, this.camera);
    } while (this.rebuild && !this.disposed);
    this.building = false;
  }

  private focusOn(p: Vector3) {
    const dir = this.camera.getWorldDirection(new Vector3());
    this.camera.focusDistance = Math.max(0.5, p.clone().sub(this.camera.position).dot(dir));
  }

  /** Focuses on whatever is under the given client coordinates. */
  focusAt(clientX: number, clientY: number) {
    if (!this.ready) return;
    const b = this.canvas.getBoundingClientRect(), ray = new Raycaster();
    ray.setFromCamera(new Vector2(((clientX - b.left) / b.width) * 2 - 1, 1 - ((clientY - b.top) / b.height) * 2), this.camera);
    const hit = ray.intersectObject(this.still.group, true)[0];
    if (!hit) return;
    this.focusOn(hit.point);
    this.cameraMoved();
  }

  resetCamera() {
    this.camera.position.copy(HOME.position);
    this.controls.target.copy(HOME.target);
    this.controls.update();
    this.focusOn(new Vector3(0.75, 0.55, 0.45));
    this.cameraMoved();
  }

  private resize() {
    const el = this.canvas.parentElement!, w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    // keep the arrangement in frame on narrow windows
    this.camera.fov = 21 * Math.max(1, Math.min(2.4, 1.72 / this.camera.aspect));
    if (this.inset && w > 900) this.camera.setViewOffset(w, h, this.inset / 2, 0, w, h); else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    this.cameraMoved();
  }

  /** Shifts the picture sideways so the control panel does not sit on the subject. */
  setInset(px: number) {
    this.inset = px;
    if (this.renderer && this.observer) this.resize();
  }

  /** GPU figures, read by the render tests. */
  get stats() { return { frameTime: this.tracer?.frameTime, budget: this.tracer?.frameBudget, renderTime: this.tracer?.getRenderTime() }; }

  snapshot() { return new Promise<Blob | null>((r) => { if (this.ready) this.capture = r; else r(null); }); }

  dispose() {
    this.disposed = true;
    this.observer?.disconnect();
    this.proof.remove();
    this.still?.dispose();
    this.controls?.dispose();
    this.skyWorker?.terminate();
    this.renderer?.setAnimationLoop(null);
    this.tracer?.dispose();
    this.renderer?.dispose();
  }
}
