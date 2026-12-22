'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEFAULTS, Studio, type Settings, type Status } from '@/lib/studio';
import { Poster } from './Poster';
import { SunDial } from './SunDial';

const LIGHTS: { name: string; set: Partial<Settings> }[] = [
  { name: 'Sabah', set: { azimuth: -82, elevation: 17, intensity: 1, cloud: 0.05, exposure: 0.5 } },
  { name: 'Öğle', set: { azimuth: 35, elevation: 68, intensity: 1, cloud: 0, exposure: -0.6 } },
  { name: 'İkindi', set: { azimuth: 118, elevation: 34, intensity: 1, cloud: 0.04, exposure: 0 } },
  { name: 'Gün batımı', set: { azimuth: 84, elevation: 7, intensity: 1.2, cloud: 0.02, exposure: 0.9 } },
  { name: 'Ters ışık', set: { azimuth: 168, elevation: 38, intensity: 1.2, cloud: 0, exposure: 0.4 } },
  { name: 'Bulutlu', set: { azimuth: -60, elevation: 48, intensity: 1, cloud: 0.8, exposure: 0.6 } },
];
const QUALITY = [{ name: 'Hızlı', samples: 96 }, { name: 'Foto', samples: 256 }, { name: 'Baskı', samples: 2048 }];
const STOPS = [1.4, 2, 2.8, 4, 5.6, 8, 11, 16];

const decayWord = (d: number) => (d < 0.2 ? 'taze' : d < 0.4 ? 'solacak' : d < 0.7 ? 'soluyor' : 'solmuş');

function fromUrl(): Settings {
  const q = new URLSearchParams(window.location.search), s = { ...DEFAULTS };
  for (const k of Object.keys(s) as (keyof Settings)[]) { const v = q.get(k); if (v !== null && Number.isFinite(Number(v)) && v !== '') s[k] = Number(v); }
  return s;
}

function Slider(p: { label: string; value: number; min: number; max: number; step: number; text: string; onChange: (v: number) => void }) {
  return (
    <label className="slider">
      <span>{p.label}</span><em aria-hidden="true">{p.text}</em>
      <input type="range" min={p.min} max={p.max} step={p.step} value={p.value} aria-valuetext={p.text} onChange={(e) => p.onChange(Number(e.target.value))}
        style={{ '--fill': `${((p.value - p.min) / (p.max - p.min)) * 100}%` } as React.CSSProperties} />
    </label>
  );
}

export default function StudioView() {
  const stage = useRef<HTMLDivElement>(null), studio = useRef<Studio | null>(null);
  const [settings, setSettings] = useState<Settings>(fromUrl);
  const [status, setStatus] = useState<Status>({ stage: 'loading', label: 'Başlıyor', progress: 0 });
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState(() => new URLSearchParams(window.location.search).get('ui') !== '0');
  const [started, setStarted] = useState(false);
  const first = useRef(settings);
  // the still only matches the default scene; it steps aside once the live picture is clean, or on any change
  const [poster, setPoster] = useState(() => panel && (Object.keys(DEFAULTS) as (keyof Settings)[]).every((k) => k === 'samples' || settings[k] === DEFAULTS[k]));

  useEffect(() => {
    // a canvas can only ever hold one GPU context, and StrictMode mounts twice in development
    const el = document.createElement('canvas');
    stage.current!.append(el);
    const s = new Studio(el, (st) => { setStatus(st); if (st.stage === 'rendering' || st.stage === 'done') setStarted(true); }, () => setPoster(false));
    studio.current = s;
    if (process.env.NODE_ENV !== 'production') (window as unknown as { studio: Studio }).studio = s;
    let gone = false;
    s.init(first.current).catch((e: Error) => {
      if (gone) return;
      console.error(e);
      setError(e.message === 'NO_WEBGPU'
        ? 'Bu sahne WebGPU ile çiziliyor ve tarayıcı bir ekran kartı bulamadı. Güncel Chrome ya da Edge ile, donanım hızlandırma açıkken deneyin.'
        : `Sahne açılamadı: ${e.message}`);
    });
    return () => { gone = true; s.dispose(); el.remove(); studio.current = null; };
  }, []);

  useEffect(() => { studio.current?.update(settings); }, [settings]);
  useEffect(() => { studio.current?.setInset(panel ? 268 : 0); }, [panel]);
  const set = useCallback((p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p })), []);

  const save = useCallback(async () => {
    const blob = await studio.current?.snapshot();
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `natürmort-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'h' || e.key === 'H') setPanel((v) => !v);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, []);

  return (
    <main className="studio" data-stage={error ? 'error' : status.stage}>
      <div ref={stage} className="stage" onDoubleClick={(e) => studio.current?.focusAt(e.clientX, e.clientY)} />
      <Poster shown={poster && !error} />

      {!started && !error && (
        <div className={poster ? 'veil clear' : 'veil'} role="status">
          <p>{status.label}</p>
          <div className="bar"><i style={{ width: `${status.progress * 100}%` }} /></div>
        </div>
      )}
      {error && <div className="veil" role="alert"><p>{error}</p></div>}

      {started && !error && panel && (
        <aside className="panel" aria-label="Işık ve kamera">
          <SunDial azimuth={settings.azimuth} elevation={settings.elevation} onChange={(azimuth, elevation) => set({ azimuth, elevation })} />
          <p className="read"><span>Yükseklik <b>{settings.elevation}°</b></span><span>Yön <b>{settings.azimuth}°</b></span></p>
          <div className="chips" role="group" aria-label="Hazır ışıklar">
            {LIGHTS.map((l) => <button key={l.name} aria-pressed={Object.entries(l.set).every(([k, v]) => settings[k as keyof Settings] === v)} onClick={() => set(l.set)}>{l.name}</button>)}
          </div>
          <Slider label="Güneş şiddeti" value={settings.intensity} min={0} max={3} step={0.05} text={`${Math.round(settings.intensity * 100)}%`} onChange={(intensity) => set({ intensity })} />
          <Slider label="Bulut" value={settings.cloud} min={0} max={1} step={0.02} text={`${Math.round(settings.cloud * 100)}%`} onChange={(cloud) => set({ cloud })} />
          <Slider label="Çiçekler" value={settings.decay} min={0} max={1} step={0.02} text={decayWord(settings.decay)} onChange={(decay) => set({ decay })} />
          <hr />
          <Slider label="Pozlama" value={settings.exposure} min={-3} max={3} step={0.1} text={`${settings.exposure > 0 ? '+' : ''}${settings.exposure.toFixed(1)} EV`} onChange={(exposure) => set({ exposure })} />
          <Slider label="Diyafram" value={Math.max(0, STOPS.indexOf(settings.aperture))} min={0} max={STOPS.length - 1} step={1} text={`f/${settings.aperture}`} onChange={(i) => set({ aperture: STOPS[i] })} />
          <div className="chips three" role="group" aria-label="Kalite">
            {QUALITY.map((q) => <button key={q.name} aria-pressed={settings.samples === q.samples} onClick={() => set({ samples: q.samples })}>{q.name}</button>)}
          </div>
          <div className="actions">
            <button className="primary" onClick={save}>Fotoğrafı kaydet</button>
            <button onClick={() => studio.current?.resetCamera()}>Kadrajı sıfırla</button>
          </div>
          <p className="hint">Sürükle: dolaş. Çift tıkla: oraya odakla. H: paneli gizle.</p>
        </aside>
      )}
      {started && !error && panel && (
        <div className="status" aria-live="off"><span>{status.label}</span><div className="bar"><i style={{ width: `${status.progress * 100}%` }} /></div></div>
      )}
    </main>
  );
}
