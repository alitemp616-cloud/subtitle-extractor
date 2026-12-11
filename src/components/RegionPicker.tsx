import React, { useRef, useState } from 'react';
import { OcrRegion } from '../types';

const MIN = 0.03; // smallest allowed rectangle, as a fraction of the frame
const HANDLES = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Drag = { mode: string; sx: number; sy: number; orig: OcrRegion };

export default function RegionPicker({
  imageUrl,
  initial,
  onConfirm,
  onCancel,
}: {
  imageUrl: string;
  initial: OcrRegion;
  onConfirm: (region: OcrRegion, whiteText: boolean) => void;
  onCancel: () => void;
}) {
  const [region, setRegion] = useState<OcrRegion>(initial);
  const [whiteText, setWhiteText] = useState(true);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);

  function point(e: React.PointerEvent) {
    const r = box.current!.getBoundingClientRect();
    return { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1) };
  }

  function start(e: React.PointerEvent, mode: string) {
    e.stopPropagation();
    box.current!.setPointerCapture(e.pointerId);
    const p = point(e);
    drag.current = { mode, sx: p.x, sy: p.y, orig: region };
  }

  function move(e: React.PointerEvent) {
    const d = drag.current;
    if (!d) return;
    const p = point(e);
    const o = d.orig;

    if (d.mode === 'draw') {
      setRegion({
        x: Math.min(d.sx, p.x),
        y: Math.min(d.sy, p.y),
        width: Math.abs(p.x - d.sx),
        height: Math.abs(p.y - d.sy),
      });
    } else if (d.mode === 'move') {
      setRegion({
        ...o,
        x: clamp(o.x + p.x - d.sx, 0, 1 - o.width),
        y: clamp(o.y + p.y - d.sy, 0, 1 - o.height),
      });
    } else {
      let l = o.x, r = o.x + o.width, t = o.y, b = o.y + o.height;
      if (d.mode.includes('w')) l = clamp(p.x, 0, r - MIN);
      if (d.mode.includes('e')) r = clamp(p.x, l + MIN, 1);
      if (d.mode.includes('n')) t = clamp(p.y, 0, b - MIN);
      if (d.mode.includes('s')) b = clamp(p.y, t + MIN, 1);
      setRegion({ x: l, y: t, width: r - l, height: b - t });
    }
  }

  function end() {
    const d = drag.current;
    drag.current = null;
    // A click (or tiny drag) on the background must not leave a useless sliver.
    if (d?.mode === 'draw' && (region.width < MIN || region.height < MIN)) setRegion(d.orig);
  }

  const pct = (v: number) => `${v * 100}%`;

  return (
    <div className="card fade-in">
      <div className="video-title">Select the subtitle area</div>
      <p className="text-sm text-tertiary" style={{ margin: '4px 0 12px' }}>
        This is a frame from the middle of the video. Drag the box over where the subtitles appear, resize it with the
        handles, or drag anywhere on the picture to draw a new one. Only the area inside the box is read.
      </p>

      <div
        ref={box}
        className="region-stage"
        onPointerDown={(e) => start(e, 'draw')}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      >
        <img src={imageUrl} alt="Video frame" draggable={false} />
        <div
          className="region-rect"
          style={{ left: pct(region.x), top: pct(region.y), width: pct(region.width), height: pct(region.height) }}
          onPointerDown={(e) => start(e, 'move')}
        >
          {HANDLES.map((h) => (
            <div key={h} className={`region-handle region-handle-${h}`} onPointerDown={(e) => start(e, h)} />
          ))}
        </div>
      </div>

      <label className="text-sm mt-16" style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer' }}>
        <input type="checkbox" checked={whiteText} onChange={(e) => setWhiteText(e.target.checked)} style={{ marginTop: 3 }} />
        <span>
          <strong>Subtitles are white</strong>
          <span className="text-tertiary"> — filters out busy backgrounds for cleaner text. Turn this off if the subtitles are gray, dark or outlined.</span>
        </span>
      </label>

      <div className="mt-16 flex-row" style={{ flexWrap: 'wrap' }}>
        <button className="btn btn-primary btn-lg" onClick={() => onConfirm(region, whiteText)}>
          Use this area
        </button>
        <button className="btn btn-secondary" onClick={() => setRegion({ x: 0, y: 0.7, width: 1, height: 0.3 })}>
          Reset to bottom 30%
        </button>
        <button className="btn btn-ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}
