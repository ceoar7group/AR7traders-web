// The 360° experience — the dedicated button beside Enlarge on a vehicle page.
//
// 2026-11-25 (owner: "add a 3D/4D walkaround / 360° view with its own dedicated
// button, using the best free AI/tech for it").
//
// 2026-11-28 (owner, after seeing a generated 3D car: "not this 3d model is not
// good, not at all, in 3d model it should show the actual car which pics are
// attached"). He was right, and the invented body is gone.
//
// 2026-11-28, second pass — what he actually wanted, in his words: "complete
// experience of the car like he can rotate tilt or even sit inside the car and
// view like he is sitting himself in real like a realistic car experience on
// web, from 360 all i want was that, not some random 360 views".
//
// So there are three ways to be with this car, all of them this car:
//
//   PHOTOGRAPHS — the listing's own photographs, turned in real time (drag,
//                 inertia, zoom, pan, scrubber, tilt steering, keyboard).
//   3D MODEL    — the reconstruction of this car: walk around it at eye height,
//                 or orbit it. Ends at the door with "Sit inside".
//   SIT INSIDE  — the seated cabin view: this car's own cabin photographs
//                 wrapped around the driver's seat, or a true 360° interior
//                 panorama on the inside of a sphere. Look around, tilt, lean in.
//
// Nothing here invents a car or a cabin. A tab only exists when the thing behind
// it exists, and the notes say exactly what the buyer is looking at.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { spinFrames, spinLabel, PX_PER_FRAME, wrapFrame } from './spin-frames.js';
import { cabinFor } from './cockpit.js';
import Vehicle3D from './vehicle-3d.jsx';
import VehicleCockpit from './vehicle-cockpit.jsx';
import DepthView from './depth-view.jsx';

const ZOOM_MIN = 1;
const ZOOM_MAX = 3;

export default function SpinView({
  open, onClose, images = [], title = 'Vehicle', model = null, interior = null, steering = ''
}) {
  const frames = useMemo(() => spinFrames(images), [images]);
  const [index, setIndex] = useState(0);
  const [spinning, setSpinning] = useState(true);
  const [tilt, setTilt] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  // Every listing can be walked in 3D from the photographs it already has
  // (2026-11-28, third pass: "i want you to do it from available pics"). The
  // depth view needs no key, no service and no CRM work; a real .glb, when one
  // exists, is offered as a second, fuller option.
  const hasDepth = frames.length > 0;
  // Only a real, finished reconstruction of this car earns a 3D model tab, and
  // only this car's own cabin photographs earn "Sit inside".
  const hasModel = !!(model && model.glb);
  const cabin = useMemo(() => cabinFor({ images, tagged: interior }), [images, interior]);
  const hasCabin = !!(cabin.panorama || cabin.photos.length);
  const [mode, setMode] = useState('photos');
  const [entering, setEntering] = useState(false);
  const dragRef = useRef(null);
  const tiltRef = useRef(null);
  const inertiaRef = useRef(null);
  const posRef = useRef(0);
  const zoomRef = useRef(1);
  const enterTimer = useRef(null);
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

  // Getting in and out of the car is a step, not a tab switch: a short fade
  // says "you are moving into the cabin" instead of teleporting the buyer.
  const enterCabin = useCallback(() => {
    setEntering('in');
    clearTimeout(enterTimer.current);
    enterTimer.current = setTimeout(() => { setMode('inside'); setEntering(false); }, 420);
  }, []);

  const leaveCabin = useCallback(() => {
    setEntering('out');
    clearTimeout(enterTimer.current);
    enterTimer.current = setTimeout(() => {
      setMode(hasModel ? 'model' : 'photos');
      setEntering(false);
    }, 320);
  }, [hasModel]);

  useEffect(() => () => clearTimeout(enterTimer.current), []);

  // Auto-spin: a slow, steady rotation until the buyer takes over.
  useEffect(() => {
    if (!open || !spinning || count < 2 || mode !== 'photos') return undefined;
    const id = setInterval(() => step(1), 260);
    return () => clearInterval(id);
  }, [open, spinning, count, step, mode]);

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
    if (!open) {
      setLoaded(false); setSpinning(true); setZoom(1); setOffset({ x: 0, y: 0 });
      setMode('photos'); setEntering(false); posRef.current = 0;
      return undefined;
    }
    setLoaded(false);
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); onClose?.(); }
      else if (mode !== 'photos') return;
      else if (e.key === 'ArrowLeft') { e.preventDefault(); setSpinning(false); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setSpinning(false); step(1); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); setZoom(z => Math.min(ZOOM_MAX, Number((z + 0.25).toFixed(2)))); }
      else if (e.key === '-') { e.preventDefault(); setZoom(z => Math.max(ZOOM_MIN, Number((z - 0.25).toFixed(2)))); }
    };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previous; };
  }, [open, onClose, step, mode]);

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

  const heading = mode === 'inside' ? 'Sitting inside the car'
    : mode === 'model' ? 'The whole car in 3D'
      : mode === 'depth' ? '3D walkaround' : '360° photographs';

  const overlay = (
    <div
      className="spin-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`360° vehicle experience — ${title}`}
      tabIndex={-1}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); onClose?.(); } }}
      onClick={e => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className={`spin-card ${entering ? 'is-entering' : ''}`}>
        <header className="spin-head">
          <div>
            <b>{heading}</b>
            <small>{title}</small>
          </div>
          <button type="button" className="spin-close" onClick={onClose} aria-label="Close the 360° view">Close</button>
        </header>

        <div className="spin-tabs" role="tablist" aria-label="How to view this vehicle">
          <button type="button" role="tab" aria-selected={mode === 'photos'} className={mode === 'photos' ? 'active' : ''} onClick={() => setMode('photos')}>
            Photographs{count ? ` (${count})` : ''}
          </button>
          {hasDepth && (
            <button type="button" role="tab" aria-selected={mode === 'depth'} className={mode === 'depth' ? 'active' : ''} onClick={() => setMode('depth')}>
              3D walkaround
            </button>
          )}
          {hasModel && (
            <button type="button" role="tab" aria-selected={mode === 'model'} className={mode === 'model' ? 'active' : ''} onClick={() => setMode('model')}>
              Full 3D model
            </button>
          )}
          {hasCabin && (
            <button type="button" role="tab" aria-selected={mode === 'inside'} className={mode === 'inside' ? 'active' : ''} onClick={enterCabin}>
              Sit inside
            </button>
          )}
        </div>

        {mode === 'depth' && hasDepth && (
          <div className="spin-stage spin-stage-3d">
            <DepthView
              photo={frames[0]}
              title={title}
              onPhotographs={() => setMode('photos')}
            />
          </div>
        )}

        {mode === 'model' && hasModel && (
          <div className="spin-stage spin-stage-3d">
            <Vehicle3D
              glb={model.glb}
              title={title}
              onSitInside={hasCabin ? enterCabin : null}
              sitInsideLabel={`Sit inside${cabin.panorama ? ' — 360° cabin' : ''}`}
            />
          </div>
        )}

        {mode === 'inside' && hasCabin && (
          <div className="spin-stage spin-stage-3d">
            <VehicleCockpit
              photos={cabin.photos}
              panorama={cabin.panorama}
              steering={steering}
              title={title}
              labelled={cabin.tagged}
              onExit={leaveCabin}
            />
          </div>
        )}

        {mode === 'photos' && (
          <>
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
            {count > 1 && (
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
              {' '}The <b>3D walkaround</b> lifts one of these photographs into real depth, in your browser.
              {hasModel ? ' The Full 3D model tab puts you beside this car at eye height.' : ''}
              {hasCabin ? ' Sit inside puts you in the driver’s seat, looking out.' : ' Ask us for cabin photographs and you can sit inside this one.'}
            </p>
          </>
        )}

        {entering && (
          <div className="spin-enter-fade" aria-live="polite">
            {entering === 'in' ? 'Stepping into the cabin…' : 'Getting out…'}
          </div>
        )}
      </div>
    </div>
  );

  // Portalled to <body>: the overlay is position:fixed, and any ancestor with a
  // transform or filter would otherwise become its containing block and shrink
  // it to a card in the corner of the page.
  return createPortal(overlay, document.body);
}
