// CRM → LHD desk.
//
// The owner's workflow, in order, on one screen:
//   1. Run the scraper. It writes NOTHING — it returns previews with a photo,
//      a price and a tick box each.
//   2. Untick the cars you do not want (this is the "share a preview before
//      importing so I can unselect some" step).
//   3. Import the rest. Photographs are copied into AR7's own bucket on the
//      way in, so no supplier URL is ever published.
//   4. Publish / unpublish / delete from the same list.
//
// Nothing here names the source to a customer: the desk can show the source of
// a *preview* (the operator needs to know what they are looking at) but the
// public payload is built by toPublicLhd() and carries none of it.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check, CheckSquare, ExternalLink, Loader2, Play, RefreshCw, Search, Square, Trash2, Upload
} from 'lucide-react';
import './crm-lhd.css';

const api = async (token, path, options = {}) => {
  const res = await fetch(path, {
    ...options,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: 'Bearer ' + token } : {}),
      ...(options.headers || {})
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
};

const money = n => (Number(n) > 0 ? `US$${Math.round(Number(n)).toLocaleString()}` : '—');
const carName = c => c?.name || [c?.brand, c?.model].filter(Boolean).join(' ') || c?.title || 'Unnamed car';

export function LhdDesk({ token, notify = () => {}, isAdmin = true, onRefresh = null }) {
  const [desk, setDesk] = useState({ loading: true, cars: [], settings: {}, sources: [] });
  const [run, setRun] = useState({ busy: false, report: null, error: null });
  const [selected, setSelected] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    setDesk(d => ({ ...d, loading: true }));
    try {
      const data = await api(token, '/api/site-content?lhd=desk');
      setDesk({ loading: false, cars: data.cars || [], settings: data.settings || {}, sources: data.sources || [] });
    } catch (err) {
      setDesk(d => ({ ...d, loading: false, error: err.message }));
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const previews = run.report?.previews || [];
  const allTicked = previews.length > 0 && previews.every((_, i) => selected.has(i));

  const runScraper = async () => {
    setRun({ busy: true, report: null, error: null });
    setSelected(new Set());
    try {
      const report = await api(token, '/api/site-content?lhd=scrape', {
        method: 'POST',
        body: JSON.stringify({
          source: desk.settings?.lhd_scraper_source || null,
          sort: desk.settings?.lhd_scraper_sort || 'price_asc',
          limit: Number(desk.settings?.lhd_scraper_batch) || 8
        })
      });
      setRun({ busy: false, report, error: null });
      const n = report.previews?.length || 0;
      // Everything cheap is ticked by default — the operator removes, not adds.
      setSelected(new Set(Array.from({ length: n }, (_, i) => i)));
      notify(n ? `${n} car${n === 1 ? '' : 's'} ready to review — untick any you do not want.` : 'The crawl returned no cars. See the notes below.');
    } catch (err) {
      setRun({ busy: false, report: null, error: err.message });
      notify(err.message);
    }
  };

  const importSelected = async () => {
    const chosen = previews.filter((_, i) => selected.has(i));
    if (!chosen.length) { notify('Untick fewer — nothing is selected.'); return; }
    setBusyId('import');
    try {
      const out = await api(token, '/api/site-content?lhd=import', {
        method: 'POST',
        body: JSON.stringify({ previews: chosen })
      });
      notify(`Imported ${out.imported} car${out.imported === 1 ? '' : 's'}${out.skipped?.length ? `, ${out.skipped.length} already on the desk` : ''}.`);
      setSelected(new Set());
      setRun({ busy: false, report: null, error: null });
      await load();
      if (onRefresh) await onRefresh();
    } catch (err) { notify(err.message); } finally { setBusyId(null); }
  };

  const toggleCar = async (car) => {
    setBusyId(car.id);
    try {
      await api(token, '/api/site-content?lhd=publish', {
        method: 'POST',
        body: JSON.stringify({ id: car.id, published: !car.published })
      });
      setDesk(d => ({ ...d, cars: d.cars.map(c => (c.id === car.id ? { ...c, published: !c.published } : c)) }));
    } catch (err) { notify(err.message); } finally { setBusyId(null); }
  };

  const removeCar = async (car) => {
    if (typeof window !== 'undefined' && !window.confirm(`Remove ${carName(car)} (${car.ref}) from the LHD desk?`)) return;
    setBusyId(car.id);
    try {
      await api(token, '/api/site-content?lhd=delete', { method: 'POST', body: JSON.stringify({ id: car.id }) });
      setDesk(d => ({ ...d, cars: d.cars.filter(c => c.id !== car.id) }));
      notify('Removed.');
    } catch (err) { notify(err.message); } finally { setBusyId(null); }
  };

  const cars = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? desk.cars.filter(c => [c.ref, c.name, c.brand, c.model, c.year, c.status].filter(Boolean).join(' ').toLowerCase().includes(q))
      : desk.cars;
    return list.slice().sort((a, b) => (Number(a.price_usd) || Infinity) - (Number(b.price_usd) || Infinity));
  }, [desk.cars, query]);

  const published = desk.cars.filter(c => c.published !== false).length;

  return (
    <div className="lhd-desk">
      <div className="crm-page-head">
        <div>
          <p>
            Left-hand-drive stock sourced from China. The scraper only ever produces a <strong>preview</strong>:
            nothing is written until you import the cars you kept, and photographs are copied into AR7's own
            storage on the way in, so no supplier page is ever named on the website.
          </p>
        </div>
        <div className="crm-tools">
          <label><Search /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search LHD stock…" /></label>
          <button onClick={load} title="Refresh" type="button"><RefreshCw /></button>
        </div>
      </div>

      <section className="lhd-runbar">
        <div className="lhd-runbar-fields">
          <label>
            Source
            <select
              value={desk.settings?.lhd_scraper_source || 'bymotorcar'}
              disabled={!isAdmin || run.busy}
              onChange={e => setDesk(d => ({ ...d, settings: { ...d.settings, lhd_scraper_source: e.target.value } }))}
            >
              {(desk.sources.length ? desk.sources : [{ key: 'bymotorcar', label: 'China LHD export stock' }]).map(s => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </select>
          </label>
          <label>
            Cars per run
            <input
              type="number" min="1" max="16"
              value={desk.settings?.lhd_scraper_batch || '8'}
              disabled={!isAdmin || run.busy}
              onChange={e => setDesk(d => ({ ...d, settings: { ...d.settings, lhd_scraper_batch: e.target.value } }))}
            />
          </label>
          <label>
            Order
            <select
              value={desk.settings?.lhd_scraper_sort || 'price_asc'}
              disabled={!isAdmin || run.busy}
              onChange={e => setDesk(d => ({ ...d, settings: { ...d.settings, lhd_scraper_sort: e.target.value } }))}
            >
              <option value="price_asc">Price: low → high</option>
              <option value="price_desc">Price: high → low</option>
              <option value="source">Source order</option>
            </select>
          </label>
          <button className="crm-sync" onClick={runScraper} disabled={!isAdmin || run.busy} type="button">
            {run.busy ? <Loader2 className="spin" /> : <Play />} {run.busy ? 'Crawling…' : 'Run scraper (preview only)'}
          </button>
        </div>
        <p className="lhd-runbar-note">
          Watermarked listings are rejected outright — a car whose photos carry someone else's mark never reaches this desk.
        </p>
      </section>

      {run.error && <p className="lhd-alert">{run.error}</p>}

      {run.report && (
        <section className="lhd-preview">
          <header>
            <div>
              <h3>Preview — {previews.length} car{previews.length === 1 ? '' : 's'} ready</h3>
              <p>{run.report.note || 'Nothing has been written yet.'}</p>
            </div>
            <div className="lhd-preview-tools">
              <button
                onClick={() => setSelected(allTicked ? new Set() : new Set(previews.map((_, i) => i)))}
                type="button"
              >
                {allTicked ? <Square size={14} /> : <CheckSquare size={14} />} {allTicked ? 'Untick all' : 'Tick all'}
              </button>
              <button className="crm-sync" onClick={importSelected} disabled={!isAdmin || busyId === 'import' || !selected.size} type="button">
                {busyId === 'import' ? <Loader2 className="spin" /> : <Upload size={14} />} Import {selected.size || 0} selected
              </button>
            </div>
          </header>

          {run.report.warnings?.length > 0 && (
            <ul className="lhd-warnings">
              {run.report.warnings.slice(0, 4).map((w, i) => <li key={i}>{w}</li>)}
            </ul>
          )}

          {previews.length === 0 ? (
            <p className="lhd-empty-note">No car passed the rules this run. The notes above say which rule stopped it.</p>
          ) : (
            <div className="lhd-preview-grid">
              {previews.map((car, i) => {
                const ticked = selected.has(i);
                return (
                  <article key={car.url || i} className={ticked ? 'lhd-preview-card ticked' : 'lhd-preview-card'}>
                    <button
                      className="lhd-preview-photo"
                      onClick={() => setSelected(prev => {
                        const next = new Set(prev);
                        if (next.has(i)) next.delete(i); else next.add(i);
                        return next;
                      })}
                      type="button"
                      aria-pressed={ticked}
                      title={ticked ? 'Untick this car' : 'Tick this car'}
                    >
                      {car.image ? <img src={car.image} alt={carName(car)} loading="lazy" /> : <span className="lhd-no-photo">no photo</span>}
                      <span className="lhd-tick">{ticked ? <Check size={14} /> : null}</span>
                    </button>
                    <div className="lhd-preview-body">
                      <p className="lhd-preview-ref">{car.year || '—'} · {car.km != null ? `${Number(car.km).toLocaleString()} km` : 'mileage n/a'}</p>
                      <h4>{carName(car)}</h4>
                      <p className="lhd-preview-price">{money(car.price_usd)} <small>FOB</small></p>
                      <p className="lhd-preview-specs">{[car.fuel, car.body, car.transmission].filter(Boolean).join(' · ') || 'specs on the page'}</p>
                      {car.photos_rejected > 0 && <p className="lhd-preview-warn">{car.photos_rejected} marked photo(s) discarded</p>}
                      {car.url && (
                        <a href={car.url} target="_blank" rel="noreferrer noopener" className="lhd-preview-link">
                          open source page <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {run.report.skipped?.length > 0 && (
            <details className="lhd-skipped">
              <summary>{run.report.skipped.length} listing(s) skipped — why</summary>
              <ul>
                {run.report.skipped.slice(0, 25).map((s, i) => <li key={i}>{s.reason}{s.url ? ` — ${s.url}` : ''}</li>)}
              </ul>
            </details>
          )}
        </section>
      )}

      <section className="lhd-stock">
        <header>
          <h3>On the desk — {desk.cars.length} car{desk.cars.length === 1 ? '' : 's'}, {published} published</h3>
        </header>
        {desk.loading ? (
          <p className="lhd-empty-note">Loading…</p>
        ) : cars.length === 0 ? (
          <p className="lhd-empty-note">Nothing here yet. Run the scraper above, or paste a source page.</p>
        ) : (
          <div className="lhd-stock-table">
            {cars.map(car => (
              <div className="lhd-stock-row" key={car.id}>
                <div className="lhd-stock-photo">
                  {car.image ? <img src={car.image} alt={carName(car)} loading="lazy" /> : <span>—</span>}
                </div>
                <div className="lhd-stock-main">
                  <p className="lhd-preview-ref">{car.ref} · {car.year || '—'} · {car.km != null ? `${Number(car.km).toLocaleString()} km` : 'km n/a'}</p>
                  <h4>{carName(car)}</h4>
                  <p className="lhd-preview-specs">{[car.fuel, car.body, car.transmission].filter(Boolean).join(' · ')}</p>
                </div>
                <div className="lhd-stock-price">{money(car.price_usd)}</div>
                <div className="lhd-stock-actions">
                  <button
                    className={car.published !== false ? 'on' : ''}
                    onClick={() => toggleCar(car)}
                    disabled={!isAdmin || busyId === car.id}
                    type="button"
                    title={car.published !== false ? 'Hide from the website' : 'Publish to the website'}
                  >
                    {car.published !== false ? 'Published' : 'Hidden'}
                  </button>
                  <button className="danger" onClick={() => removeCar(car)} disabled={!isAdmin || busyId === car.id} type="button" title="Delete this car">
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default LhdDesk;
