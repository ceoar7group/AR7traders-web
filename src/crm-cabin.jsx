// Which photographs are this car's CABIN — the CRM side of "sit inside the car".
//
// 2026-11-28 (owner: "even sit inside the car and view like he is sitting
// himself in real like a realistic car experience on web").
//
// The detail page can only put a buyer in the driver's seat if it knows which
// photographs were taken from inside. A file name is a hint, never a fact — so
// this card lets the desk say so explicitly, for one car at a time:
//
//   • tick the cabin photographs;
//   • mark a 360° panorama if there is one (that is the true seated view);
//   • it saves to site_settings.stock_interiors through ?model3d=interior.
//
// The hint at the bottom is the free path to the best version of this: a phone's
// panorama mode, photographed from the driver's seat, is a real 360° cabin for
// nothing. No service, no card, no subscription.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { looksInterior, isPanorama } from './cockpit.js';
import VehicleCockpit from './vehicle-cockpit.jsx';

export default function CrmCabin({ token, stock, photos = [], className = '' }) {
  const all = useMemo(() => (Array.isArray(photos) ? photos.filter(Boolean) : []), [photos]);
  const [picked, setPicked] = useState(() => all.filter(src => looksInterior(src)));
  const [panorama, setPanorama] = useState('');
  const [status, setStatus] = useState('idle'); // idle | loading | saving | saved | error
  const [message, setMessage] = useState('');
  const [loadedFor, setLoadedFor] = useState(null);
  const [preview, setPreview] = useState(false);

  // What is already saved for this stock wins over any guess from the names.
  useEffect(() => {
    if (!token || !stock || loadedFor === stock) return undefined;
    let alive = true;
    setStatus('loading');
    fetch(`/api/site-content?model3d=interior&ref=${encodeURIComponent(stock)}`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => (res.ok ? res.json() : Promise.reject(new Error('Could not read the cabin set.'))))
      .then(body => {
        if (!alive) return;
        const saved = body?.interior;
        if (saved) {
          setPicked(Array.isArray(saved.photos) ? saved.photos.filter(src => all.includes(src)) : []);
          setPanorama(saved.panorama && all.includes(saved.panorama) ? saved.panorama : (saved.panorama || ''));
          setMessage('Saved cabin set loaded.');
        }
        setStatus('idle');
        setLoadedFor(stock);
      })
      .catch(error => {
        if (!alive) return;
        setStatus('idle');
        setMessage(`${error.message} Ticks below are still a good guess from the file names.`);
        setLoadedFor(stock);
      });
    return () => { alive = false; };
  }, [token, stock, all, loadedFor]);

  const toggle = useCallback(src => {
    setPicked(list => (list.includes(src) ? list.filter(x => x !== src) : [...list, src]));
    setStatus('idle');
    setPanorama(current => (current === src ? '' : current));
  }, []);

  const choosePanorama = useCallback(src => {
    setPanorama(src);
    setPicked(list => (list.includes(src) ? list : [...list, src]));
    setStatus('idle');
  }, []);

  const save = useCallback(async () => {
    if (!token || !stock) return;
    setStatus('saving');
    setMessage('');
    try {
      const res = await fetch('/api/site-content?model3d=interior', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ kind: 'car', ref: stock, photos: picked, panorama: panorama || null })
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || 'The cabin set could not be saved.');
      setStatus('saved');
      setMessage(body.note || 'Saved.');
    } catch (error) {
      setStatus('error');
      setMessage(error.message || 'The cabin set could not be saved.');
    }
  }, [token, stock, picked, panorama]);

  if (!all.length) {
    return (
      <section className={`crm-cabin ${className}`.trim()}>
        <div className="crm-cabin-head">
          <b>Sit inside the car</b>
        </div>
        <p>Add photographs first. The seated cabin view is built from this car’s own interior photographs — there is nothing to show until there are some.</p>
      </section>
    );
  }

  const autoDetected = all.filter(src => looksInterior(src)).length;

  return (
    <section className={`crm-cabin ${className}`.trim()}>
      <div className="crm-cabin-head">
        <b>Sit inside the car</b>
        <span className={`crm-model3d-pill ${picked.length ? 'ready' : ''}`}>
          {picked.length ? `${picked.length} cabin photo${picked.length === 1 ? '' : 's'}` : 'no cabin set'}
        </span>
      </div>
      <p>
        Tick the photographs taken <b>inside</b> this car. The detail page then offers a
        “Sit inside” view: the buyer sits at seat height and looks around the cabin.
        {autoDetected ? ` ${autoDetected} suggested from the file names — check them.` : ''}
      </p>

      <div className="crm-cabin-grid">
        {all.map((src, index) => {
          const on = picked.includes(src);
          const pano = panorama === src;
          const panoGuess = isPanorama({ src });
          return (
            <div key={src + index} className={`crm-cabin-card ${on ? 'is-on' : ''}`}>
              <button
                type="button"
                className="crm-cabin-thumb"
                onClick={() => toggle(src)}
                aria-pressed={on}
                aria-label={on ? `Remove photo ${index + 1} from the cabin set` : `Use photo ${index + 1} in the cabin view`}
              >
                <img src={src} alt="" loading="lazy" decoding="async" width="120" height="80" />
                <span className="crm-cabin-tick" aria-hidden="true">{on ? '✓' : '+'}</span>
              </button>
              <div className="crm-cabin-meta">
                <small>Photo {index + 1}{panoGuess ? ' · looks like a panorama' : ''}</small>
                <button
                  type="button"
                  className={`crm-cabin-pano ${pano ? 'is-on' : ''}`}
                  onClick={() => choosePanorama(src)}
                  aria-pressed={pano}
                >
                  {pano ? '360° cabin panorama' : 'Mark as 360° panorama'}
                </button>
              </div>
            </div>
          );
        })}
      </div>

      <div className="crm-cabin-actions">
        <button type="button" className="crm-save-btn" onClick={save} disabled={!token || status === 'saving'}>
          {status === 'saving' ? 'Saving…' : 'Save cabin set'}
        </button>
        <button
          type="button"
          className="crm-ghost-btn"
          onClick={() => setPreview(true)}
          disabled={!picked.length}
        >
          Preview the seated view
        </button>
        <button
          type="button"
          className="crm-ghost-btn"
          onClick={() => { setPicked([]); setPanorama(''); setStatus('idle'); setMessage('Cleared — press Save to remove the cabin view for this car.'); }}
        >
          Clear
        </button>
        {message && <span className={`crm-cabin-msg ${status === 'error' ? 'crm-alert' : ''}`}>{message}</span>}
      </div>

      {preview && (
        <div className="crm-cabin-preview" role="dialog" aria-modal="true" aria-label="Seated cabin view preview">
          <div className="crm-cabin-preview-card">
            <header>
              <b>What the buyer sees</b>
              <button type="button" onClick={() => setPreview(false)} aria-label="Close the preview">Close</button>
            </header>
            <div className="crm-cabin-preview-stage">
              <VehicleCockpit
                photos={picked}
                panorama={panorama || null}
                steering={''}
                title={`${stock || 'this car'} — preview`}
                labelled
              />
            </div>
          </div>
        </div>
      )}

      <p className="crm-cabin-hint">
        <b>The best cabin view is free and takes two minutes:</b> on any phone, open the camera,
        choose <b>Pano</b>, stand where the driver sits and turn slowly through a full circle.
        Upload that one image, mark it <b>360° cabin panorama</b> and buyers can sit in this car
        and look anywhere — no service, no card, no subscription.
      </p>
    </section>
  );
}
