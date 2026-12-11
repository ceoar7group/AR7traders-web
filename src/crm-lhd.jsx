// CRM → LHD desk.
//
// The owner's workflow, in order, on one screen:
//   1. Run the scraper. It writes NOTHING — it returns previews with a photo,
//      a price and a tick box each.
//   2. Untick the cars you do not want (this is the "share a preview before
//      importing so I can unselect some" step).
//   3. Import the rest. Photographs are copied into AR7's own bucket on the
//      way in, so no supplier URL is ever published.
//   4. Publish / unpublish / delete from the same list — one car at a time, or
//      a whole selection at once.
//
// Nothing here names the source to a customer: the desk can show the source of
// a *preview* (the operator needs to know what they are looking at) but the
// public payload is built by toPublicLhd() and carries none of it.
//
// 2026-11-25 — the desk took the whole CRM down. crm.jsx passed `token` and
// `notify`, two identifiers that do not exist in its scope, so the first render
// threw a ReferenceError and the boot boundary replaced every page with "The
// page failed to load". Two things changed: crm.jsx now passes the session
// token and setNotice, and this file carries its own error boundary so a
// data-shape surprise can only ever cost the desk panel, never the CRM.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle, Check, CheckSquare, ExternalLink, Loader2, Play, RefreshCw, Search,
  Square, Trash2, Upload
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
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.storage = data?.storage || null;
    err.ownerAction = data?.ownerAction || data?.storage?.ownerAction || null;
    throw err;
  }
  return data;
};

const money = n => (Number(n) > 0 ? `US$${Math.round(Number(n)).toLocaleString()}` : '—');
const carName = c => c?.name || [c?.brand, c?.model].filter(Boolean).join(' ') || c?.title || 'Unnamed car';
const asArray = v => (Array.isArray(v) ? v : []);

/** Any render-time surprise stays inside the desk panel. */
class LhdDeskBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) { return { error }; }
  componentDidCatch() { /* reported to the panel; the CRM keeps working */ }
  render() {
    if (this.state.error) {
      return (
        <div className="lhd-desk lhd-desk-crash">
          <AlertTriangle size={22} />
          <h3>The LHD desk hit a problem</h3>
          <p>{String(this.state.error?.message || this.state.error || 'Unknown error')}</p>
          <p className="lhd-desk-crash-hint">
            The rest of the CRM is unaffected. Reload the desk; if it keeps failing, the data table is the
            first place to look (owner action: run <code>supabase/lhd-cars.sql</code> if it has not been run).
          </p>
          <button type="button" onClick={() => this.setState({ error: null })}>Reload the desk</button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function LhdDesk({ token, notify = () => {}, isAdmin = true, onRefresh = null }) {
  const [desk, setDesk] = useState({ loading: true, cars: [], settings: {}, sources: [], error: null, storage: null });
  const [run, setRun] = useState({ busy: false, report: null, error: null });
  const [selected, setSelected] = useState(() => new Set());
  const [picked, setPicked] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sort, setSort] = useState('price_asc');
  const [busyId, setBusyId] = useState(null);
  // 2026-12-11: the crawl used to skip every car already in the desk, so a bad
  // gallery or a wrong spec could never be repaired. With this ticked the crawl
  // re-reads those cars and the import updates the row in place (same
  // reference, same published state, fresh photographs).
  const [refreshExisting, setRefreshExisting] = useState(false);

  const load = useCallback(async () => {
    setDesk(d => ({ ...d, loading: true, error: null }));
    try {
      const data = await api(token, '/api/site-content?lhd=desk');
      setDesk({
        loading: false,
        cars: asArray(data?.cars),
        settings: data?.settings && typeof data.settings === 'object' ? data.settings : {},
        sources: asArray(data?.sources),
        error: null,
        storage: data?.storage || null
      });
    } catch (err) {
      setDesk(d => ({ ...d, loading: false, cars: asArray(d.cars), error: err.message, storage: err.storage || null }));
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  const previews = asArray(run.report?.previews);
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
          limit: Number(desk.settings?.lhd_scraper_batch) || 8,
          refresh: refreshExisting
        })
      });
      const rows = asArray(report?.previews);
      setRun({ busy: false, report: { ...report, previews: rows }, error: null });
      // Everything cheap is ticked by default — the operator removes, not adds.
      setSelected(new Set(rows.map((_, i) => i)));
      notify(rows.length
        ? `${rows.length} car${rows.length === 1 ? '' : 's'} ready to review — untick any you do not want.`
        : 'The crawl returned no cars. See the notes below.');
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
        body: JSON.stringify({ previews: chosen, refresh: refreshExisting })
      });
      notify(`Imported ${out.imported} car${out.imported === 1 ? '' : 's'}${out.refreshed ? `, refreshed ${out.refreshed}` : ''}${out.skipped?.length ? `, ${out.skipped.length} already on the desk` : ''}.`);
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

  const removeCar = async (car, { quiet = false } = {}) => {
    if (!quiet && typeof window !== 'undefined' && !window.confirm(`Remove ${carName(car)} (${car.ref}) from the LHD desk?`)) return false;
    try {
      await api(token, '/api/site-content?lhd=delete', { method: 'POST', body: JSON.stringify({ id: car.id }) });
      setDesk(d => ({ ...d, cars: d.cars.filter(c => c.id !== car.id) }));
      setPicked(prev => { const next = new Set(prev); next.delete(car.id); return next; });
      return true;
    } catch (err) { notify(err.message); return false; }
  };

  // Bulk actions run one request per car (the endpoint takes one id), so each
  // result is real before the next starts — no optimistic "all done".
  const bulk = async (kind) => {
    const chosen = desk.cars.filter(c => picked.has(c.id));
    if (!chosen.length) return;
    if (kind === 'delete' && typeof window !== 'undefined'
      && !window.confirm(`Delete ${chosen.length} car${chosen.length === 1 ? '' : 's'} from the LHD desk?`)) return;
    setBusyId('bulk');
    let done = 0;
    for (const car of chosen) {
      if (kind === 'delete') {
        if (await removeCar(car, { quiet: true })) done++;
      } else {
        const target = kind === 'publish';
        try {
          await api(token, '/api/site-content?lhd=publish', {
            method: 'POST', body: JSON.stringify({ id: car.id, published: target })
          });
          setDesk(d => ({ ...d, cars: d.cars.map(c => (c.id === car.id ? { ...c, published: target } : c)) }));
          done++;
        } catch (err) { notify(err.message); break; }
      }
    }
    setBusyId(null);
    setPicked(new Set());
    notify(`${done} car${done === 1 ? '' : 's'} ${kind === 'delete' ? 'deleted' : kind === 'publish' ? 'published' : 'hidden'}.`);
    if (onRefresh) await onRefresh();
  };

  const cars = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = desk.cars.filter(c => {
      if (statusFilter === 'published' && c.published === false) return false;
      if (statusFilter === 'hidden' && c.published !== false) return false;
      if (!q) return true;
      return [c.ref, c.name, c.brand, c.model, c.year, c.status].filter(Boolean).join(' ').toLowerCase().includes(q);
    });
    list = list.slice();
    if (sort === 'price_desc') list.sort((a, b) => (Number(b.price_usd) || -1) - (Number(a.price_usd) || -1));
    else if (sort === 'year_desc') list.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
    else list.sort((a, b) => (Number(a.price_usd) || Infinity) - (Number(b.price_usd) || Infinity));
    return list;
  }, [desk.cars, query, statusFilter, sort]);

  const published = desk.cars.filter(c => c.published !== false).length;
  const prices = desk.cars.map(c => Number(c.price_usd)).filter(n => Number.isFinite(n) && n > 0);
  const cheapest = prices.length ? Math.min(...prices) : null;
  const average = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : null;
  const allPicked = cars.length > 0 && cars.every(c => picked.has(c.id));
  const storageWarning = desk.storage && desk.storage.state === 'unavailable';

  return (
    <LhdDeskBoundary>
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

        {(desk.error || storageWarning) && (
          <div className="lhd-alert">
            <AlertTriangle size={15} />
            <div>
              <strong>{desk.error ? 'The desk could not read its table.' : 'The LHD table is not ready yet.'}</strong>
              <span>{desk.error || 'Run supabase/lhd-cars.sql in the Supabase SQL editor, then reload this desk.'}</span>
            </div>
          </div>
        )}

        <ul className="lhd-desk-stats">
          <li><strong>{desk.loading ? '—' : desk.cars.length}</strong><span>cars on the desk</span></li>
          <li><strong>{published}</strong><span>published live</span></li>
          <li><strong>{cheapest ? money(cheapest) : '—'}</strong><span>cheapest FOB</span></li>
          <li><strong>{average ? money(average) : '—'}</strong><span>average FOB</span></li>
        </ul>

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
            <label className="lhd-refresh-toggle" title="Re-read cars that are already in the desk and update them in place — this is how a wrong gallery or spec gets repaired.">
              <input
                type="checkbox"
                checked={refreshExisting}
                disabled={!isAdmin || run.busy}
                onChange={e => setRefreshExisting(e.target.checked)}
              />
              Refresh cars already in the desk
            </label>
            <button className="crm-sync" onClick={runScraper} disabled={!isAdmin || run.busy} type="button">
              {run.busy ? <Loader2 className="spin" /> : <Play />} {run.busy ? 'Crawling…' : 'Run scraper (preview only)'}
            </button>
          </div>
          <p className="lhd-runbar-note">
            Watermarked listings are rejected outright — a car whose photos carry someone else's mark never reaches this desk.
            {' '}Leave "Refresh cars already in the desk" unticked for a normal run: known cars are skipped, new ones collected.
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

            {asArray(run.report.warnings).length > 0 && (
              <ul className="lhd-warnings">
                {asArray(run.report.warnings).slice(0, 4).map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            )}

            {previews.length === 0 ? (
              <p className="lhd-empty-note">No car passed the rules this run. The notes above say which rule stopped it.</p>
            ) : (
              <div className="lhd-preview-grid">
                {previews.map((car, i) => {
                  const ticked = selected.has(i);
                  return (
                    <article key={car?.url || i} className={ticked ? 'lhd-preview-card ticked' : 'lhd-preview-card'}>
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
                        {car?.image
                          ? <img src={car.image} alt={carName(car)} loading="lazy" />
                          : <span className="lhd-no-photo">no photo</span>}
                        <span className="lhd-tick">{ticked ? <Check size={14} /> : null}</span>
                      </button>
                      <div className="lhd-preview-body">
                        <p className="lhd-preview-ref">{car?.year || '—'} · {car?.km != null ? `${Number(car.km).toLocaleString()} km` : 'mileage n/a'}</p>
                        <h4>{carName(car)}</h4>
                        <p className="lhd-preview-price">{money(car?.price_usd)} <small>FOB</small></p>
                        <p className="lhd-preview-specs">{[car?.fuel, car?.body, car?.transmission].filter(Boolean).join(' · ') || 'specs on the page'}</p>
                        {car?.photos_rejected > 0 && <p className="lhd-preview-warn">{car.photos_rejected} marked photo(s) discarded</p>}
                        {car?.url && (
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

            {asArray(run.report.skipped).length > 0 && (
              <details className="lhd-skipped">
                <summary>{asArray(run.report.skipped).length} listing(s) skipped — why</summary>
                <ul>
                  {asArray(run.report.skipped).slice(0, 25).map((s, i) => (
                    <li key={i}>{s?.reason}{s?.url ? ` — ${s.url}` : ''}</li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        )}

        <section className="lhd-stock">
          <header>
            <h3>On the desk — {desk.cars.length} car{desk.cars.length === 1 ? '' : 's'}, {published} published</h3>
            <div className="lhd-stock-tools">
              <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} aria-label="Filter by status">
                <option value="all">All stock</option>
                <option value="published">Published only</option>
                <option value="hidden">Hidden only</option>
              </select>
              <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort the desk">
                <option value="price_asc">Price: low → high</option>
                <option value="price_desc">Price: high → low</option>
                <option value="year_desc">Newest first</option>
              </select>
            </div>
          </header>

          {cars.length > 0 && (
            <div className="lhd-bulkbar">
              <button
                type="button"
                onClick={() => setPicked(allPicked ? new Set() : new Set(cars.map(c => c.id)))}
              >
                {allPicked ? <Square size={13} /> : <CheckSquare size={13} />} {allPicked ? 'Unpick all' : 'Pick all'}
              </button>
              <span>{picked.size} picked</span>
              <button type="button" disabled={!isAdmin || !picked.size || busyId === 'bulk'} onClick={() => bulk('publish')}>Publish</button>
              <button type="button" disabled={!isAdmin || !picked.size || busyId === 'bulk'} onClick={() => bulk('hide')}>Hide</button>
              <button type="button" className="danger" disabled={!isAdmin || !picked.size || busyId === 'bulk'} onClick={() => bulk('delete')}>
                <Trash2 size={13} /> Delete
              </button>
              {busyId === 'bulk' && <Loader2 className="spin" size={14} />}
            </div>
          )}

          {desk.loading ? (
            <p className="lhd-empty-note">Loading…</p>
          ) : cars.length === 0 ? (
            <p className="lhd-empty-note">
              {desk.cars.length ? 'No car matches those filters.' : 'Nothing here yet. Run the scraper above, or paste a source page.'}
            </p>
          ) : (
            <div className="lhd-stock-table">
              {cars.map(car => (
                <div className="lhd-stock-row" key={car.id}>
                  <label className="lhd-stock-pick">
                    <input
                      type="checkbox"
                      checked={picked.has(car.id)}
                      onChange={e => setPicked(prev => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(car.id); else next.delete(car.id);
                        return next;
                      })}
                      aria-label={`Pick ${carName(car)}`}
                    />
                  </label>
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
    </LhdDeskBoundary>
  );
}

export default LhdDesk;
