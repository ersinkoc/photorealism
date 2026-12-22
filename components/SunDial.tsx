'use client';
import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

const R = 74;
export const MIN_ELEVATION = 4, MAX_ELEVATION = 86;
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));
const wrap = (a: number) => ((a + 540) % 360) - 180;

/** The sky seen from above the table: the rim is the horizon, the middle is straight overhead. */
export function SunDial({ azimuth, elevation, onChange }: { azimuth: number; elevation: number; onChange: (azimuth: number, elevation: number) => void }) {
  const ref = useRef<SVGSVGElement>(null);
  const a = (azimuth * Math.PI) / 180, r = R * (1 - elevation / 90);
  const x = Math.sin(a) * r, y = Math.cos(a) * r;
  const shadow = clamp(9 / Math.tan((elevation * Math.PI) / 180), 3, 46);

  const move = (e: PointerEvent) => {
    const b = ref.current!.getBoundingClientRect(), k = 180 / b.width;
    const px = (e.clientX - b.left - b.width / 2) * k, py = (e.clientY - b.top - b.height / 2) * k;
    onChange(Math.round((Math.atan2(px, py) * 180) / Math.PI), Math.round(clamp(90 * (1 - Math.hypot(px, py) / R), MIN_ELEVATION, MAX_ELEVATION)));
  };
  const key = (e: KeyboardEvent) => {
    const s = e.shiftKey ? 10 : 2;
    const d = { ArrowLeft: [-s, 0], ArrowRight: [s, 0], ArrowUp: [0, s], ArrowDown: [0, -s] }[e.key];
    if (!d) return;
    e.preventDefault();
    onChange(wrap(azimuth + d[0]), clamp(elevation + d[1], MIN_ELEVATION, MAX_ELEVATION));
  };

  return (
    <svg ref={ref} className="dial" viewBox="-90 -90 180 180" tabIndex={0} role="slider" aria-label="Güneşin yönü ve yüksekliği"
      aria-valuemin={-180} aria-valuemax={180} aria-valuenow={azimuth} aria-valuetext={`Yön ${azimuth} derece, yükseklik ${elevation} derece`}
      onKeyDown={key}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); move(e); }}
      onPointerMove={(e) => { if (e.currentTarget.hasPointerCapture(e.pointerId)) move(e); }}>
      <circle r={R} className="dial-sky" />
      <circle r={(R * 2) / 3} className="dial-ring" /><circle r={R / 3} className="dial-ring" />
      <line x1={-R} x2={R} y1={-R - 7} y2={-R - 7} className="dial-wall" />
      <path d={`M -5 ${R + 13} L 0 ${R + 5} L 5 ${R + 13} Z`} className="dial-camera" />
      <line x1={0} y1={0} x2={-Math.sin(a) * shadow} y2={-Math.cos(a) * shadow} className="dial-shadow" />
      <circle r={4.5} className="dial-object" />
      <line x1={0} y1={0} x2={x} y2={y} className="dial-ray" />
      <circle cx={x} cy={y} r={9} className="dial-sun" />
    </svg>
  );
}
