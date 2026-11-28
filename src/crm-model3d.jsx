// CRM card: build a real 3D model from a vehicle's own photographs.
//
// 2026-11-28 (owner: "i dont have paid 3d service but i want realistic 3d model
// of the same cars in the pics, realistic walkaround of the same car").
//
// The reconstruction itself happens at Meshy, whose free plan needs no card
// (200 credits a month, roughly six to ten vehicles). This card is the button,
// the progress, and — when something is wrong — the exact reason and the fix,
// because "nothing happened" is the least useful answer a CRM can give.
//
// Flow: Generate → the server creates the task (one short request) → this card
// asks again every 12 s → when the model is ready the server downloads it into
// our own storage and the public 360° view gains a "3D model" tab.
import { useCallback, useEffect, useRef, useState } from 'react';

const POLL_MS = 12000;

async function call(token, action, body) {
  const method = body ? 'POST' : 'GET';
  const res = await fetch(`/api/site-content?model3d=${action}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {})
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'The 3D request failed'), { data, status: res.status });
  return data;
}

export default function CrmModel3D({ token, stock, images = [], publicHref = null }) {
  const ref = stock ? `car:${stock}` : null;
  const [state, setState] = useState({ loading: true });
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const timer = useRef(null);

  const load = useCallback(async () => {
    if (!ref) { setState({ loading: false, keyConfigured: false, entry: null }); return; }
    try {
      const data = await call(token, 'status');
      setState({ loading: false, keyConfigured: !!data.keyConfigured, note: data.note, entry: data.models?.[ref] || null });
    } catch (error) {
      setState({ loading: false, error: error.message });
    }
  }, [token, ref]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const entry = state.entry || null;
  const working = entry && ['queued', 'running', 'storing'].includes(entry.status);

  const advance = useCallback(async ({ force = false } = {}) => {
    if (!ref) return;
    setBusy(true);
    setNote('');
    try {
      const data = await call(token, 'advance', { kind: 'car', ref: stock, images, force });
      setState(prev => ({ ...prev, entry: data.entry || prev.entry, keyConfigured: true }));
      if (data.pending) setNote('Meshy is reconstructing the car — this page will check again on its own.');
      if (data.entry?.status === 'ready') setNote('Model ready — the 360° view on the website now has a 3D tab for this vehicle.');
      if (data.code === 'PROVIDER_FAILED') setNote(data.error || 'Meshy could not reconstruct this vehicle.');
    } catch (error) {
      setNote(error.message || 'The 3D request failed.');
    } finally {
      setBusy(false);
    }
  }, [token, stock, images, ref]);

  // Keep asking while a job is in flight, so the owner never has to babysit it.
  useEffect(() => {
    clearTimeout(timer.current);
    if (!working) return undefined;
    timer.current = setTimeout(() => { advance(); }, POLL_MS);
    return () => clearTimeout(timer.current);
  }, [working, entry?.status, advance]);

  if (!ref) return null;

  const status = entry?.status || 'none';
  const percent = Number.isFinite(entry?.progress) ? Math.max(0, Math.min(100, entry.progress)) : null;

  return (
    <section className="crm-model3d" aria-live="polite">
      <div className="crm-model3d-head">
        <b>3D model</b>
        <span className={`crm-model3d-pill ${status}`}>{label(status)}</span>
      </div>
      <p>
        Build a real 3D model of this car from its own photographs, then orbit it in the
        website&rsquo;s 360° view. Meshy&rsquo;s free plan is enough: 200 credits a month, about
        20&ndash;30 per vehicle, no card.
      </p>
      {!state.keyConfigured && !state.loading && (
        <p className="crm-alert">
          No 3D provider key yet. Sign up free at meshy.ai, copy an API key, and add it in Vercel as
          <code> MESHY_API_KEY </code> (Production + Preview). Then press Generate.
        </p>
      )}
      {entry?.error && <p className="crm-alert">{entry.error}</p>}
      {percent != null && working && (
        <div className="crm-model3d-bar" role="progressbar" aria-valuenow={percent} aria-valuemin="0" aria-valuemax="100">
          <i style={{ width: `${percent}%` }} />
        </div>
      )}
      <div className="crm-model3d-actions">
        <button type="button" className="primary-btn" disabled={busy || !state.keyConfigured} onClick={() => advance()}>
          {busy ? 'Working…' : status === 'ready' ? 'Rebuild the model' : working ? 'Check progress' : 'Generate 3D model'}
        </button>
        {status === 'ready' && publicHref && (
          <a className="outline-btn" href={publicHref} target="_blank" rel="noreferrer">Open on the website</a>
        )}
        {status === 'failed' && (
          <button type="button" className="outline-btn" disabled={busy} onClick={() => advance({ force: true })}>Try again</button>
        )}
      </div>
      {note && <p className="crm-hint">{note}</p>}
      {entry?.at && <p className="crm-hint">Last update {new Date(entry.at).toLocaleString()}</p>}
    </section>
  );
}

function label(status) {
  switch (status) {
    case 'ready': return 'Ready';
    case 'queued': return 'Queued';
    case 'running': return 'Reconstructing';
    case 'storing': return 'Saving';
    case 'failed': return 'Failed';
    default: return 'Not generated';
  }
}
