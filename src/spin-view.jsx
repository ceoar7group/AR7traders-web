// The 360° walkaround — the dedicated button beside Enlarge on a vehicle page.
//
// 2026-11-25 (owner: "add a 3D/4D walkaround / 360° view with its own dedicated
// button, using the best free AI/tech for it").
//
// 2026-11-28 (owner, after seeing a generated 3D car: "not this 3d model is not
// good, not at all, in 3d model it should show the actual car which pics are
// attached"). He is right, and the generated car is gone: a shape invented from
// a body class is not this vehicle, and putting one under a $14,000 listing is
// a lie the buyer can see. What is here now is the actual car — the listing's
// own photographs, turned in real time:
//
//   • drag or swipe to turn it, and it keeps turning when you let go (inertia);
//   • arrow keys step it, the scrubber jumps to any frame;
//   • zoom (wheel, pinch or the +/− buttons) and pan while zoomed;
//   • auto-spin until the buyer takes over, and tilt steering on a phone;
//   • a frame counter, and honest wording about how many photographs exist.
//
// Turning these photographs into a photo-real 3D mesh needs gaussian splatting
// or a neural 3D service — metered per car, which this site's free-tier rule
// forbids. When a listing does carry a generated model, it will be shown here;
// until then the photographs are the walkaround, because they are the car.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { spinFrames, spinLabel, PX_PER_FRAME, wrapFrame } from './spin-frames.js';
import Vehicle3D from './vehicle-3d.jsx';

const ZOOM_MIN = 1;
const ZOOM_MAX = 3;

export default function SpinView({ open, onClose, images = [], title = 'Vehicle', model = null }) {
  const frames = useMemo(() => spinFrames(images), [images]);
  const [index, setIndex] = useState(0);
  const [spinning, setSpinning] = useState(true);
  const [tilt, setTilt] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  // Only a real, finished reconstruction of this car earns a 3D tab. No model,
  // no tab — the photographs are the car.
  const hasModel = !!(model && model.glb);
  const [mode, setMode] = useState('photos');
  const dragRef = useRef(null);
  const tiltRef = useRef(null);
  const inertiaRef = useRef(null);
  const posRef = useRef(0);
  const zoomRef = useRef(1);
  const count = frames.length;
  zoomRef.current = zoom;

  const step = useCallback(delta => {
    if (!count) return;
    posRef.current = wrapFrame(posRef.current + delta, count);
    setIndex(wrapFrame(Math.round(posRef.current), count));
  }, [count]);

  const jumpTo = useCallback(position => {
    if (!count) return;
    posRef.current = wrapFrame(position, count);
    setIndex(wrapFrame(Math.round(posRef.current), count));
  }, [count]);

  // Auto-spin: a slow, steady rotation until the buyer takes over.
  useEffect(() => {
    if (!open || !spinning || count < 2) return undefined;
    const id = setInterval(() => step(1), 260);
    return () => clearInterval(id);
  }, [open, spinning, count, step]);

  // Inertia: after a flick the vehicle keeps turning and settles, the way a
  // real turntable does. One rAF chain, cancelled the moment the buyer grabs it.
  const startInertia = useCallback(velocity => {
    if (inertiaRef.current) cancelAnimationFrame(inertiaRef.current);
    let speed = velocity;
    const run = () => {
      speed *= 0.92;
      if (Math.abs(speed) < 0.01 || !count) { inertiaRef.current = null; return; }
      posRef.current = wrapFrame(posRef.current + speed, count);
      setIndex(wrapFrame(Math.round(posRef.current), count));
      inertiaRef.current = requestAnimationFrame(run);
    };
    inertiaRef.current = requestAnimationFrame(run);
  }, [count]);

  useEffect(() => () => { if (inertiaRef.current) cancelAnimationFrame(inertiaRef.current); }, []);

  useEffect(() => {
    if (!open) { setLoaded(false); setSpinning(true); setZoom(1); setOffset({ x: 0, y: 0 }); setMode('photos'); posRef.current = 0; return undefined; }
    setLoaded(false);
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); onClose?.(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setSpinning(false); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setSpinning(false); step(1); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoom(z => Math.min(ZOOM_MAX, Number((z + 0.25).toFixed(2)))); }
      else if (e.key === '-') { e.preventDefault(); setZoom(z => Math.max(ZOOM_MIN, Number((z - 0.25).toFixed(2)))); }
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previous; };
  }, [open, onClose, step]);

  // Frames are preloaded so a fast drag never shows a blank card.
  useEffect(() => {
    if (!open || !count) return;
    frames.slice(0, 8).forEach(src => { const img = new Image(); img.decoding = 'async'; img.src = src; });
  }, [open, frames, count]);

  // Device-orientation steering (opt-in, because iOS asks permission).
  const enableTilt = useCallback(async () => {
    try {
      const api = typeof window !== 'undefined' ? window.DeviceOrientationEvent : null;
      if (api && typeof api.requestPermission === 'function') {
        const granted = await api.requestPermission();
        if (granted !== 'granted') return false;
      }
      if (!api) return false;
      const onTilt = e => {
        const heading = e.alpha ?? 0;
        const next = Math.floor((((heading % 360) + 360) % 360) / 360 * count);
        if (Number.isFinite(next)) jumpTo(next);
      };
      window.addEventListener('deviceorientation', onTilt);
      tiltRef.current = onTilt;
      setTilt(true);
      setSpinning(false);
      return true;
    } catch {
      return false;
    }
  }, [count, jumpTo]);

  useEffect(() => () => {
    if (tiltRef.current) window.removeEventListener('deviceorientation', tiltRef.current);
    tiltRef.current = null;
  }, []);

  if (!open) return null;

  const pointers = new Map();
  let pinch = null;

  const onPointerDown = e => {
    setSpinning(false);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (inertiaRef.current) { cancelAnimationFrame(inertiaRef.current); inertiaRef.current = null; }
    dragRef.current = { x: e.clientX, y: e.clientY, startOffset: offset, moved: 0 };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinch = { distance: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  };

  const onPointerMove = e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2 && pinch) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      const next = pinch.zoom * (distance / Math.max(1, pinch.distance));
      setZoom(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number(next.toFixed(2)))));
      return;
    }
    if (!dragRef.current || !count) return;
    const dx = e.clientX - dragRef.current.x;
    const dy = e.clientY - dragRef.current.y;
    dragRef.current.moved = Math.max(dragRef.current.moved, Math.abs(dx) + Math.abs(dy));
    if (zoomRef.current > 1) {
      // Zoomed in: the drag pans the photograph instead of turning the car.
      setOffset({
        x: Math.max(-1, Math.min(1, dragRef.current.startOffset.x + (dx / 220) / zoomRef.current)),
        y: Math.max(-1, Math.min(1, dragRef.current.startOffset.y + (dy / 220) / zoomRef.current))
      });
      return;
    }
    if (Math.abs(dx) < 4) return;
    posRef.current = wrapFrame(posRef.current - dx / PX_PER_FRAME, count);
    setIndex(wrapFrame(Math.round(posRef.current), count));
    dragRef.current.velocity = -dx / PX_PER_FRAME;
    dragRef.current.x = e.clientX;
    dragRef.current.y = e.clientY;
  };

  const onPointerUp = e => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    const velocity = dragRef.current?.velocity || 0;
    dragRef.current = null;
    // A flick keeps the vehicle turning; a plain grab just stops it.
    if (zoom === 1 && Math.abs(velocity) > 0.15) startInertia(velocity);
  };

  const onWheel = e => {
    if (!open) return;
    e.preventDefault();
    setZoom(z => Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Number((z + (e.deltaY < 0 ? 0.15 : -0.15)).toFixed(2)))));
  };

  const resetView = () => { setZoom(1); setOffset({ x: 0, y: 0 }); };

  const overlay = (
    <div
      className="spin-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`360° walkaround — ${title}`}
      tabIndex={-1}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose?.(); } }}
      onClick={e => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className="spin-card">
        <header className="spin-head">
          <div>
            <b>360° walkaround</b>
            <small>{title}</small>
          </div>
          <button type="button" className="spin-close" onClick={onClose} aria-label="Close the 360° walkaround">Close</button>
        </header>
        {hasModel && (
          <div className="spin-tabs" role="tablist" aria-label="How to view this vehicle">
            <button type="button" role="tab" aria-selected={mode === 'photos'} className={mode === 'photos' ? 'active' : ''} onClick={() => setMode('photos')}>
              Photographs{count ? ` (${count})` : ''}
            </button>
            <button type="button" role="tab" aria-selected={mode === 'model'} className={mode === 'model' ? 'active' : ''} onClick={() => setMode('model')}>
              3D model
            </button>
          </div>
        )}
        {hasModel && mode === 'model' ? (
          <div className="spin-stage spin-stage-3d">
            <Vehicle3D glb={model.glb} title={title} />
          </div>
        ) : (
        <div
          className="spin-stage"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onWheel={onWheel}
          onDoubleClick={() => setSpinning(s => !s)}
        >
          {count ? (
            <img
              src={frames[index]}
              alt={`${title} — 360° view, frame ${index + 1} of ${count}`}
              draggable="false"
              onLoad={() => setLoaded(true)}
              onError={() => setLoaded(false)}
              width="820"
              height="550"
              decoding="async"
              style={{
                transform: `scale(${zoom}) translate(${offset.x * 30}%, ${offset.y * 30}%)`,
                transition: dragRef.current ? 'none' : 'transform 140ms ease-out'
              }}
            />
          ) : (
            <div className="spin-empty">No photographs on file for this vehicle yet — ask our team for a walkaround video.</div>
          )}
          {count > 1 && <span className="spin-badge" aria-live="polite"><b>{index + 1}</b> / {count}</span>}
          {!loaded && count ? <span className="spin-loading" aria-hidden="true">Loading frame…</span> : null}
        </div>
        )}
        {!hasModel || mode === 'photos' ? <>{count > 1 && (
          <label className="spin-scrub">
            <span>Frame <b>{index + 1}</b> of {count}</span>
            <input
              type="range"
              min="1"
              max={count}
              step="1"
              value={index + 1}
              aria-label={`Walkaround frame, ${index + 1} of ${count}`}
              onChange={e => { setSpinning(false); jumpTo(Number(e.target.value) - 1); }}
            />
          </label>
        )}
        <div className="spin-controls">
          <button type="button" onClick={() => { setSpinning(false); step(-1); }} aria-label="Rotate left">◀</button>
          <button type="button" className="spin-play" onClick={() => setSpinning(s => !s)} aria-pressed={spinning}>
            {spinning ? 'Pause spin' : 'Auto-spin'}
          </button>
          <button type="button" onClick={() => { setSpinning(false); step(1); }} aria-label="Rotate right">▶</button>
          <button type="button" onClick={() => setZoom(z => Math.min(ZOOM_MAX, Number((z + 0.25).toFixed(2))))} disabled={zoom >= ZOOM_MAX} aria-label="Zoom in">Zoom +</button>
          <button type="button" onClick={() => setZoom(z => Math.max(ZOOM_MIN, Number((z - 0.25).toFixed(2))))} disabled={zoom <= ZOOM_MIN} aria-label="Zoom out">Zoom −</button>
          <button type="button" onClick={resetView} disabled={zoom === 1 && !offset.x && !offset.y} aria-label="Reset the view">Reset</button>
          <button type="button" className="spin-tilt" onClick={enableTilt} aria-pressed={tilt} disabled={tilt}>
            {tilt ? 'Tilt steering on' : 'Tilt to look'}
          </button>
        </div>
        <p className="spin-note">
          {spinLabel(count)} Drag the vehicle{zoom > 1 ? ' to pan' : ', or use the arrow keys'};
          {' '}the wheel zooms.
        </p></> : (
          <p className="spin-note">3D model reconstructed from this vehicle&rsquo;s own photographs — drag to orbit it, or switch to Photographs to see the originals.</p>
        )}
      </div>
    </div>
  );

  // Portalled to <body>: the overlay is position:fixed, and any ancestor with a
  // transform or filter would otherwise become its containing block and shrink
  // it to a card in the corner of the page.
  return createPortal(overlay, document.body);
}
