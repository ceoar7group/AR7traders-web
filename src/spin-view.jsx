// The 3D walkaround — the dedicated button beside Enlarge on a vehicle page.
//
// 2026-11-25 (owner: "add a 3D/4D walkaround / 360° view with its own dedicated
// button, using the best free AI/tech for it").
// 2026-11-28 (owner, after a generated stand-in: "not this 3d model is not good,
// not at all, in 3d model it should show the actual car which pics are attached").
// 2026-11-28, second pass: "even sit inside the car … not some random 360 views".
// 2026-11-29, after the depth experiment: "its very bad, its not combining all
// images to build a complete car 3d walkaround, also i dont need photgraphs
// section in 3d walkaround … i wanted a complete 3d walk around around of the
// whole car i dont need slide show of the cars pics".
//
// He is right, twice over, and this file is now what he asked for:
//
//   • This overlay is 3D ONLY. There is no photograph slideshow inside it — the
//     photographs live on the page behind, where they belong.
//   • What it shows is ONE model of the WHOLE car, reconstructed from all of
//     this car's photographs (api/_model3d.js), walked around at eye height or
//     orbited, and, when the cabin is known, sat inside.
//   • No model yet? It says so plainly and offers the photographs on the page —
//     it never fakes a walkaround with a picture.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { cabinFor } from './cockpit.js';
import Vehicle3D from './vehicle-3d.jsx';
import VehicleCockpit from './vehicle-cockpit.jsx';

export default function SpinView({
  open, onClose, images = [], title = 'Vehicle', model = null, interior = null,
  steering = '', onViewPhotos = null, building = false
}) {
  // Only a real, finished reconstruction of THIS car earns the walkaround.
  const hasModel = !!(model && model.glb);
  const count = Array.isArray(images) ? images.filter(Boolean).length : 0;
  const cabin = useMemo(() => cabinFor({ images, tagged: interior }), [images, interior]);
  const hasCabin = !!(cabin.panorama || cabin.photos.length);
  const [mode, setMode] = useState('model');
  const [entering, setEntering] = useState(false);
  const [enterTimer, setEnterTimer] = useState(null);

  useEffect(() => {
    if (!open) { setMode('model'); setEntering(false); return undefined; }
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); onClose?.(); } };
    document.addEventListener('keydown', onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = previous; };
  }, [open, onClose]);

  useEffect(() => () => { if (enterTimer) clearTimeout(enterTimer); }, [enterTimer]);

  // Getting in is a step through the door, not a tab switch.
  const enterCabin = useCallback(() => {
    setEntering('in');
    const id = setTimeout(() => { setMode('inside'); setEntering(false); }, 420);
    setEnterTimer(id);
  }, []);

  const leaveCabin = useCallback(() => {
    setEntering('out');
    const id = setTimeout(() => { setMode('model'); setEntering(false); }, 320);
    setEnterTimer(id);
  }, []);

  if (!open) return null;

  const heading = mode === 'inside' ? 'Sitting inside the car' : '3D walkaround';

  const overlay = (
    <div
      className="spin-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={`3D walkaround — ${title}`}
      tabIndex={-1}
      onClick={e => { if (e.target === e.currentTarget) onClose?.(); }}
    >
      <div className={`spin-card ${entering ? 'is-entering' : ''}`}>
        <header className="spin-head">
          <div>
            <b>{heading}</b>
            <small>{title}</small>
          </div>
          <button type="button" className="spin-close" onClick={onClose} aria-label="Close the 3D walkaround">Close</button>
        </header>

        {hasModel && (
          <>
            {hasCabin && (
              <div className="spin-tabs" role="tablist" aria-label="Where you are with this car">
                <button type="button" role="tab" aria-selected={mode === 'model'} className={mode === 'model' ? 'active' : ''} onClick={() => setMode('model')}>
                  Walk around it
                </button>
                <button type="button" role="tab" aria-selected={mode === 'inside'} className={mode === 'inside' ? 'active' : ''} onClick={enterCabin}>
                  Sit inside
                </button>
              </div>
            )}

            {mode === 'model' && (
              <div className="spin-stage spin-stage-3d">
                <Vehicle3D
                  glb={model.glb}
                  title={title}
                  onSitInside={hasCabin ? enterCabin : null}
                  sitInsideLabel="Sit inside"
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
          </>
        )}

        {!hasModel && (
          <div className="spin-waiting">
            <p className="spin-waiting-kicker">3D walkaround</p>
            <h4>{building ? 'This car’s 3D walkaround is being built' : 'This car’s 3D walkaround is not ready yet'}</h4>
            <p>
              We build it from <b>all {count || 'the'} photographs of this exact car</b> — one model of the
              whole vehicle, not a slideshow. {building
                ? 'Reconstruction takes a few minutes; the page will show it as soon as it is done.'
                : 'The photographs on this page show every angle in full detail in the meantime.'}
            </p>
            {onViewPhotos && (
              <button type="button" className="spin-waiting-btn" onClick={onViewPhotos}>
                See the photographs{count ? ` (${count})` : ''}
              </button>
            )}
          </div>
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
