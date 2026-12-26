import { useImperativeHandle, useRef, type Ref } from 'react';
import { last, stops } from './hero-scene/route';

export interface Gauge {
  update: (u: number, height: number) => void;
  hint: (text: string | null) => void;
}

const HEIGHT = 236;
const SURFACE = 26;
// Compress the depth, or the deep would flatten everything else.
const down = (y: number) => y > 0 ? SURFACE - 5 * y : SURFACE + 34 * Math.sqrt(-y);

/** How deep the reader is, in the margin of the page. */
const DepthGauge = ({ ref, paused, onPause }: { ref: Ref<Gauge>; paused: boolean; onPause?: () => void }) => {
  const marker = useRef<SVGGElement>(null);
  const line = useRef<SVGPathElement>(null);
  const place = useRef<HTMLSpanElement>(null);
  const depth = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLParagraphElement>(null);

  useImperativeHandle(ref, () => ({
    update(u, height) {
      const y = down(height).toFixed(1);
      marker.current?.setAttribute('transform', `translate(14 ${y})`);
      line.current?.setAttribute('d', `M14 ${SURFACE}V${y}`);
      const metres = Math.round(-height);
      const text = metres > 0 ? `${metres} m` : '0 m';
      if (depth.current && depth.current.textContent !== text) depth.current.textContent = text;
      const name = stops[Math.min(last, Math.max(0, Math.round((u - 0.5) / 2)))].place;
      if (place.current && place.current.textContent !== name) place.current.textContent = name;
    },
    hint(text) {
      if (!tip.current) return;
      if (text) tip.current.textContent = text;
      tip.current.classList.toggle('is-shown', !!text);
    },
  }), []);

  return (
    <aside className="hud" aria-label="Scenen i bakgrunden">
      <span ref={place} className="hud-place" aria-hidden="true">{stops[0].place}</span>
      <svg className="hud-route" width="28" height={HEIGHT} viewBox={`0 0 28 ${HEIGHT}`} aria-hidden="true">
        <path className="hud-ahead" d={`M14 4V${HEIGHT - 8}`} />
        {[2, 5, 10, 20, 30].map(metres => <path key={metres} className="hud-ahead" d={`M9 ${down(-metres).toFixed(1)}h10`} />)}
        <path ref={line} className="hud-behind" />
        <path className="hud-surface" d={`M2 ${SURFACE}q4 -5 8 0t8 0 8 0`} />
        <g ref={marker} transform={`translate(14 ${down(3.2)})`}><circle className="hud-marker" r="6" /></g>
      </svg>
      <span ref={depth} className="hud-depth" aria-hidden="true">0 m</span>
      {onPause && (
        <button type="button" className="hud-pause" onClick={onPause} aria-label={paused ? 'Starta rörelserna i bakgrunden' : 'Pausa rörelserna i bakgrunden'}>
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            {paused ? <path d="M4 2.5v11l9.5-5.5z" /> : <path d="M3.5 2.5h3v11h-3zM9.5 2.5h3v11h-3z" />}
          </svg>
        </button>
      )}
      <p ref={tip} className="hud-tip" aria-hidden="true" />
    </aside>
  );
};

export default DepthGauge;
