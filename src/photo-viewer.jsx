// One full-screen photo viewer for every catalogue AR7 publishes: Japan and
// China cars, and machinery.
//
// WHY IT EXISTS
// 2026-12-12 (owner): "the zoom interface i like more of china cars and
// machinery, so for japan cars use the same format for viewing the image in
// zoom or full screen as of china cars." The three pages each carried their own
// lightbox — a zoom-to-1.5x stage for Japan cars, a plain image for China cars,
// another for machinery — so the same gesture behaved three different ways:
// some closed on Escape, some did not; some counted the photos, some did not;
// only one locked the page behind it. The owner kept the China-cars behaviour,
// so that behaviour is now the only one, in one file, and every page mounts it.
//
// WHAT IT DOES
//   • a dark, blurred stage with the photograph as large as the viewport allows
//   • previous / next arrows, a live "3 / 7" counter, the car or machine name
//   • Escape closes, ← / → step, a horizontal swipe steps on a phone
//   • the page behind cannot scroll while it is open, and focus goes to Close
//     and returns to whatever opened the viewer when it closes
//   • nothing is zoomed inside the image: the photograph is shown whole, at the
//     best size the screen allows, which is what the China cars page did
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import './photo-viewer.css';

const clampIndex = (i, n) => (n > 0 ? ((i % n) + n) % n : 0);

export function PhotoViewer({ photos = [], index = 0, onIndex, onClose, title = '', meta = '', label = 'photograph' }) {
  const count = photos.length;
  const at = clampIndex(index, count);
  const closeRef = useRef(null);
  const restoreRef = useRef(null);
  const touchRef = useRef(null);
  const [loaded, setLoaded] = useState(false);

  // Reset the fade when the photograph changes, so a slow image never looks
  // like a blank stage.
  useEffect(() => { setLoaded(false); }, [at, count]);

  // Warm the two neighbours. A buyer on a 4G connection stepping through 12
  // machine photographs should not watch a blank stage on every arrow; the
  // next and previous files are fetched while the current one is being looked
  // at. Cheap (two requests, browser-cached) and only after the viewer opens.
  useEffect(() => {
    if (typeof window === 'undefined' || !count) return;
    for (const i of [clampIndex(at + 1, count), clampIndex(at - 1, count)]) {
      if (i === at || !photos[i]) continue;
      const img = new window.Image();
      img.decoding = 'async';
      img.src = photos[i];
    }
  }, [at, count, photos]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    restoreRef.current = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const target = closeRef.current;
    if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prevOverflow;
      const back = restoreRef.current;
      if (back && typeof back.focus === 'function') back.focus({ preventScroll: true });
    };
  }, []);

  const step = dir => {
    if (!count || !onIndex) return;
    onIndex(clampIndex(at + dir, count));
  };

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onKey = e => {
      if (e.key === 'Escape') { e.preventDefault(); onClose?.(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
      // Keep Tab inside the dialog: the viewer is modal, so nothing behind it
      // should be reachable while it is open.
      else if (e.key === 'Tab') {
        const focusables = document.querySelectorAll('.photo-viewer button');
        if (!focusables.length) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
        else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!count || typeof document === 'undefined') return null;

  const caption = [title, meta].filter(Boolean).join(' · ');

  return createPortal(
    <div
      className="photo-viewer"
      role="dialog"
      aria-modal="true"
      aria-label={`${title || 'Photograph'} — ${label} ${at + 1} of ${count}`}
      onClick={onClose}
      onTouchStart={e => {
        // A horizontal drag that starts on the filmstrip is scrolling the
        // filmstrip — treat it as a photo change and the buyer can never reach
        // the ninth thumbnail on a phone.
        const onStrip = e.target && e.target.closest && e.target.closest('.photo-viewer-strip');
        touchRef.current = (!onStrip && e.touches[0]) ? e.touches[0].clientX : null;
      }}
      onTouchEnd={e => {
        const start = touchRef.current;
        touchRef.current = null;
        if (start == null || !e.changedTouches[0]) return;
        const dx = e.changedTouches[0].clientX - start;
        if (Math.abs(dx) > 45) step(dx < 0 ? 1 : -1);
      }}
    >
      <div className="photo-viewer-stage" onClick={e => e.stopPropagation()}>
        <div className="photo-viewer-bar">
          <span className="photo-viewer-title">
            {caption ? <b>{caption}</b> : null}
            <small aria-live="polite">{at + 1} / {count}</small>
          </span>
          <button
            ref={closeRef}
            type="button"
            className="photo-viewer-close"
            onClick={onClose}
            aria-label="Close the enlarged photograph"
            title="Close (Esc)"
          >
            <X />
          </button>
        </div>

        <div className="photo-viewer-frame">
          <img
            key={photos[at]}
            className={loaded ? 'photo-viewer-img is-loaded' : 'photo-viewer-img'}
            src={photos[at]}
            alt={`${title || 'Photograph'} — ${label} ${at + 1} of ${count}`}
            width="1600"
            height="1100"
            decoding="async"
            onLoad={() => setLoaded(true)}
            onError={() => setLoaded(true)}
          />
          {count > 1 && (
            <>
              <button type="button" className="photo-viewer-arrow prev" onClick={() => step(-1)} aria-label="Previous photograph">
                <ChevronLeft />
              </button>
              <button type="button" className="photo-viewer-arrow next" onClick={() => step(1)} aria-label="Next photograph">
                <ChevronRight />
              </button>
            </>
          )}
        </div>

        {count > 1 && (
          <div className="photo-viewer-strip" role="group" aria-label={`All ${count} photographs`}>
            {photos.map((src, i) => (
              <button
                key={src + i}
                type="button"
                className={i === at ? 'active' : ''}
                aria-current={i === at ? 'true' : undefined}
                aria-label={`Show photograph ${i + 1}`}
                onClick={() => onIndex?.(i)}
              >
                <img src={src} alt="" loading="lazy" decoding="async" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}

export default PhotoViewer;
