// CRM → Chinese cars desk (left-hand-drive stock sourced in China).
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
//   5. Edit a car that is already on the desk (2026-12-12 owner: "the chinese
//      car desk doesnt have editing option"). Correcting a mileage, a price or
//      a photograph used to mean delete-and-re-import, which lost the
//      reference and the gallery; Edit fixes the row in place instead.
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
  AlertTriangle, Check, CheckSquare, ExternalLink, Loader2, Pencil, Play, RefreshCw,
  Save, Search, Square, Trash2, Upload, X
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
    err.problems = Array.isArray(data?.problems) ? data.problems : null;
    err.storage = data?.storage || null;
    err.ownerAction = data?.ownerAction || data?.storage?.ownerAction || null;
    throw err;
  }
  return data;
};

const money = n => (Number(n) > 0 ? `US$${Math.round(Number(n)).toLocaleString()}` : '—');
const carName = c => c?.name || [c?.brand, c?.model].filter(Boolean).join(' ') || c?.title || 'Unnamed car';
/**
 * The photograph the preview card shows.
 *
 * 2026-12-13 (owner screenshot: a tile reading "no photo" above a gallery of
 * twelve ticked photographs): the card read `car.image` — the LISTING's
 * thumbnail, which the watermark rule is allowed to drop — and ignored the
 * gallery the import had just built. A car is not photograph-less because its
 * listing card was; fall back to the first photograph that survived.
 */
const previewPhoto = car => car?.image || (Array.isArray(car?.images) ? car.images.find(Boolean) : '') || '';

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
          <h3>The Chinese cars desk hit a problem</h3>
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
  // Preview editing (owner, 2026-12-12): "all units and all pictures to
  // unselect any if not required and also to edit price before importing".
  // Keyed by preview index; nothing here writes — it rides on the import call.
  const [edits, setEdits] = useState({});
  const [previewQuery, setPreviewQuery] = useState('');
  // 2026-12-13 (owner): "like the japan car scraper this china car scraper
  // should have option to search and scrap cars via mentioning the car's name".
  // The desk keeps the typed name, and shows it on the preview it produced, so
  // a stale preview can never be mistaken for an answer to a new name.
  const [nameQuery, setNameQuery] = useState('');
  const [searchedFor, setSearchedFor] = useState('');
  // Storage hygiene (owner, 2026-12-12): every import copies photographs into
  // our bucket, and a rebuilt gallery leaves the old copies behind with nothing
  // pointing at them. The desk can report them, and remove them on a second,
  // explicit click. Referenced files are never touched.
  const [cleanup, setCleanup] = useState({ busy: false, report: null, error: null });
  // Manual editing (2026-12-12 owner: "the chinese car desk doesnt have editing
  // option"). `editor` holds one car at a time: the draft the operator is
  // typing into, the gallery as it stood (so a removed photo can be put back),
  // and whatever the server refused. Nothing is written until Save.
  const [editor, setEditor] = useState(null);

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

  const runScraper = async (query = '') => {
    const name = String(query || '').trim();
    setRun({ busy: true, report: null, error: null });
    setSelected(new Set());
    setSearchedFor(name);
    try {
      const report = await api(token, '/api/site-content?lhd=scrape', {
        method: 'POST',
        body: JSON.stringify({
          source: desk.settings?.lhd_scraper_source || null,
          sort: desk.settings?.lhd_scraper_sort || 'price_asc',
          limit: Number(desk.settings?.lhd_scraper_batch) || 8,
          refresh: refreshExisting,
          ...(name ? { query: name } : {})
        })
      });
      const rows = asArray(report?.previews);
      setRun({ busy: false, report: { ...report, previews: rows }, error: null });
      // Everything cheap is ticked by default — the operator removes, not adds.
      setSelected(new Set(rows.map((_, i) => i)));
      // Every photograph starts kept; the price box starts empty (= the
      // computed quote), so an untouched preview imports exactly as before.
      setEdits(Object.fromEntries(rows.map((car, i) => [i, {
        price: '',
        keep: asArray(car?.images?.length ? car.images : (car?.image ? [car.image] : []))
      }])));
      setPreviewQuery('');
      notify(rows.length
        ? `${rows.length} car${rows.length === 1 ? '' : 's'} ready to review${name ? ` for “${name}”` : ''} — untick any you do not want.`
        : `${name ? `No car matching “${name}” came back` : 'The crawl returned no cars'} — the notes below say why.`);
    } catch (err) {
      setRun({ busy: false, report: null, error: err.message });
      notify(err.message);
    }
  };

  /** Discard a preview without writing anything — "list none of them". */
  const cancelPreview = () => {
    setRun({ busy: false, report: null, error: null });
    setSelected(new Set());
    setEdits({});
    setPreviewQuery('');
    setSearchedFor('');
    notify('Preview cleared — nothing was imported.');
  };

  const importSelected = async () => {
    const chosen = previews
      .map((car, i) => {
        const edit = edits[i] || {};
        const kept = asArray(edit.keep);
        const all = asArray(car?.images?.length ? car.images : (car?.image ? [car.image] : []));
        const price = Number(edit.price);
        const next = { ...car };
        // Only send what the operator actually changed, so the server-side
        // rules keep owning everything else.
        if (kept.length && kept.length !== all.length) next.keep_images = kept;
        if (Number.isFinite(price) && price > 0) next.list_price_usd = price;
        return { car: next, i };
      })
      .filter(({ i }) => selected.has(i))
      .map(({ car }) => car);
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
    if (!quiet && typeof window !== 'undefined' && !window.confirm(`Remove ${carName(car)} (${car.ref}) from the Chinese cars desk?`)) return false;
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
      && !window.confirm(`Delete ${chosen.length} car${chosen.length === 1 ? '' : 's'} from the Chinese cars desk?`)) return;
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

  // ---- Editing one existing car ------------------------------------------
  const openEditor = (car) => {
    const gallery = asArray(car.images);
    setEditor({
      id: car.id,
      ref: car.ref || null,
      busy: false,
      problems: [],
      gallery,
      draft: {
        brand: car.brand || '',
        model: car.model || '',
        year: car.year ?? '',
        km: car.km ?? '',
        fuel: car.fuel || '',
        body: car.body || '',
        transmission: car.transmission || '',
        engine: car.engine || '',
        price_usd: car.price_usd ?? '',
        summary: car.summary || '',
        published: car.published !== false,
        images: gallery
      }
    });
  };

  const closeEditor = () => setEditor(null);

  const patchDraft = (key, value) => setEditor(prev => (prev
    ? { ...prev, problems: [], draft: { ...prev.draft, [key]: value } }
    : prev));

  const toggleDraftPhoto = (src) => setEditor(prev => {
    if (!prev) return prev;
    const images = prev.draft.images.includes(src)
      ? prev.draft.images.filter(u => u !== src)
      : [...prev.draft.images, src];
    return { ...prev, problems: [], draft: { ...prev.draft, images } };
  });

  const saveEditor = async () => {
    if (!editor) return;
    const d = editor.draft;
    // Send every editable field: an emptied box must clear the value, not be
    // read as "leave it alone" (which is what an omitted key would mean).
    const patch = {
      brand: d.brand,
      model: d.model,
      year: d.year,
      km: d.km === '' ? null : d.km,
      fuel: d.fuel,
      body: d.body,
      transmission: d.transmission,
      engine: d.engine,
      price_usd: d.price_usd,
      summary: d.summary,
      published: d.published,
      images: d.images
    };
    setEditor(prev => (prev ? { ...prev, busy: true, problems: [] } : prev));
    try {
      const out = await api(token, '/api/site-content?lhd=update', {
        method: 'POST',
        body: JSON.stringify({ id: editor.id, patch })
      });
      const saved = out?.car || {};
      setDesk(prev => ({
        ...prev,
        cars: prev.cars.map(c => (c.id === editor.id ? { ...c, ...saved, id: c.id } : c))
      }));
      notify(out?.note || `${carName(saved)} saved.`);
      setEditor(null);
      if (onRefresh) await onRefresh();
    } catch (err) {
      setEditor(prev => (prev
        ? { ...prev, busy: false, problems: asArray(err.problems).length ? asArray(err.problems) : [err.message] }
        : prev));
    }
  };

  const runCleanup = async (confirm) => {
    setCleanup(c => ({ ...c, busy: true, error: null }));
    try {
      const out = await api(token, '/api/site-content?lhd=cleanup', {
        method: 'POST',
        body: JSON.stringify({ confirm })
      });
      setCleanup({ busy: false, report: out, error: null });
      notify(out.note || 'Storage checked.');
    } catch (err) {
      setCleanup({ busy: false, report: null, error: err.message });
      notify(err.message);
    }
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
  const lookupNote = cleanup.error
    ? cleanup.error
    : 'Every import copies photographs into AR7 storage. A rebuilt gallery leaves the old copies behind — check for unused ones here; a photo any car still shows is never removed.';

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

        <div className="lhd-storage">
          <div>
            <strong>Photo storage</strong>
            <span>
              {cleanup.report
                ? cleanup.report.note
                : lookupNote}
            </span>
          </div>
          <div className="lhd-storage-actions">
            <button type="button" onClick={() => runCleanup(false)} disabled={cleanup.busy || !isAdmin}>
              {cleanup.busy ? <Loader2 className="spin" size={14} /> : <Search size={13} />} Check unused photos
            </button>
            {cleanup.report && cleanup.report.orphanCount > 0 && (
              <button
                type="button"
                className="danger"
                disabled={cleanup.busy || !isAdmin}
                onClick={() => {
                  if (typeof window !== 'undefined' && !window.confirm(`Remove ${cleanup.report.orphanCount} unused photo(s) (${(cleanup.report.orphanBytes / 1048576).toFixed(1)} MB)? Every photo a car still uses is kept.`)) return;
                  runCleanup(true);
                }}
              >
                <Trash2 size={13} /> Remove {cleanup.report.orphanCount} unused
              </button>
            )}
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
            <label className="lhd-refresh-toggle" title="Re-read cars that are already in the desk and update them in place — this is how a wrong gallery or spec gets repaired.">
              <input
                type="checkbox"
                checked={refreshExisting}
                disabled={!isAdmin || run.busy}
                onChange={e => setRefreshExisting(e.target.checked)}
              />
              Refresh cars already in the desk
            </label>
            <label className="lhd-name-search" title="Type a car's name and the source's own product search is used — only cards that mention the name are read.">
              Find a car by name
              <span className="lhd-name-search-row">
                <input
                  value={nameQuery}
                  onChange={e => setNameQuery(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && isAdmin && !run.busy && nameQuery.trim()) runScraper(nameQuery); }}
                  placeholder="e.g. Chery Tiggo 9"
                  disabled={!isAdmin || run.busy}
                  aria-label="Find a car by name"
                />
                <button
                  type="button"
                  className="lhd-name-search-go"
                  onClick={() => runScraper(nameQuery)}
                  disabled={!isAdmin || run.busy || !nameQuery.trim()}
                >
                  <Search size={13} /> Search
                </button>
              </span>
            </label>
            <button className="crm-sync" onClick={() => runScraper()} disabled={!isAdmin || run.busy} type="button">
              {run.busy ? <Loader2 className="spin" /> : <Play />} {run.busy ? 'Crawling…' : 'Run scraper (preview only)'}
            </button>
          </div>
          <p className="lhd-runbar-note">
            A marked photograph is never published — the crawl drops it and keeps the car, so a logo or a banner on the page
            costs that picture, not the listing. A car with no publishable photograph at all is skipped, and the notes say
            which picture went and why.
            {' '}Leave "Refresh cars already in the desk" unticked for a normal run: known cars are skipped, new ones collected.
          </p>
        </section>

        {run.error && <p className="lhd-alert">{run.error}</p>}

        {run.report && (
          <section className="lhd-preview">
            <header>
              <div>
                <h3>
                  Preview — {previews.length} car{previews.length === 1 ? '' : 's'} ready
                  {searchedFor ? ` for “${searchedFor}”` : ''}
                </h3>
                <p>{run.report.note || 'Nothing has been written yet.'}</p>
              </div>
              <div className="lhd-preview-tools">
                <label className="lhd-preview-search">
                  <Search size={13} />
                  <input
                    value={previewQuery}
                    onChange={e => setPreviewQuery(e.target.value)}
                    placeholder="Search this preview…"
                    aria-label="Search the preview"
                  />
                </label>
                <button
                  onClick={() => setSelected(allTicked ? new Set() : new Set(previews.map((_, i) => i)))}
                  type="button"
                >
                  {allTicked ? <Square size={14} /> : <CheckSquare size={14} />} {allTicked ? 'Untick all' : 'Tick all'}
                </button>
                <button className="crm-sync" onClick={importSelected} disabled={!isAdmin || busyId === 'import' || !selected.size} type="button">
                  {busyId === 'import' ? <Loader2 className="spin" /> : <Upload size={14} />} Import {selected.size || 0} selected
                </button>
                {/* "If I don't want to list any then cancel" — one click, nothing written. */}
                <button className="lhd-preview-cancel" onClick={cancelPreview} disabled={run.busy} type="button">
                  <X size={14} /> Cancel preview
                </button>
              </div>
            </header>

            {asArray(run.report.warnings).length > 0 && (
              <ul className="lhd-warnings">
                {asArray(run.report.warnings).slice(0, 4).map((w, i) => <li key={i}>{w}</li>)}
              </ul>
            )}

            {previews.length === 0 ? (
              <div className="lhd-empty-note">
                <p>
                  No car passed the rules this run{searchedFor ? ` for “${searchedFor}”` : ''} — the notes above say which rule stopped it.
                </p>
                {asArray(run.report.diagnosis).length > 0 && (
                  <ul className="lhd-diagnosis" aria-label="Why nothing came back">
                    {asArray(run.report.diagnosis).slice(0, 4).map((d, i) => (
                      <li key={i}><b>{d.count}×</b> {d.reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="lhd-preview-grid">
                {previews.map((car, i) => ({ car, i })).filter(({ car }) => {
                  const q = previewQuery.trim().toLowerCase();
                  if (!q) return true;
                  return [car?.brand, car?.model, car?.name, car?.title, car?.year, car?.fuel, car?.body]
                    .filter(Boolean).join(' ').toLowerCase().includes(q);
                }).map(({ car, i }) => {
                  const ticked = selected.has(i);
                  const photos = asArray(edits[i]?.keep);
                  const allPhotos = asArray(car?.images?.length ? car.images : (car?.image ? [car.image] : []));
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
                        {previewPhoto(car)
                          ? <img src={previewPhoto(car)} alt={carName(car)} loading="lazy" />
                          : <span className="lhd-no-photo">no photo</span>}
                        <span className="lhd-tick">{ticked ? <Check size={14} /> : null}</span>
                      </button>
                      <div className="lhd-preview-body">
                        <p className="lhd-preview-ref">{car?.year || '—'} · {car?.km != null ? `${Number(car.km).toLocaleString()} km` : 'mileage n/a'}</p>
                        <h4>{carName(car)}</h4>
                        <p className="lhd-preview-price">{money(car?.price_usd)} <small>FOB</small></p>
                        <p className="lhd-preview-specs">{[car?.fuel, car?.body, car?.transmission].filter(Boolean).join(' · ') || 'specs on the page'}</p>
                        {allPhotos.length > 0 && (
                          <div className="lhd-preview-photos" role="group" aria-label={`Photographs for ${carName(car)} — untick any you do not want published`}>
                            {allPhotos.slice(0, 12).map(src => {
                              const kept = photos.includes(src);
                              return (
                                <button
                                  key={src}
                                  type="button"
                                  className={kept ? 'lhd-photo kept' : 'lhd-photo dropped'}
                                  aria-pressed={kept}
                                  title={kept ? 'Untick to leave this photograph out' : 'Tick to keep this photograph'}
                                  onClick={() => setEdits(prev => {
                                    const current = prev[i] || { price: '', keep: allPhotos };
                                    const nextKeep = current.keep.includes(src)
                                      ? current.keep.filter(u => u !== src)
                                      : [...current.keep, src];
                                    return { ...prev, [i]: { ...current, keep: nextKeep } };
                                  })}
                                >
                                  <img src={src} alt="" loading="lazy" />
                                  <span className="lhd-photo-tick">{kept ? <Check size={11} /> : null}</span>
                                </button>
                              );
                            })}
                          </div>
                        )}
                        <p className="lhd-preview-photo-note">
                          {photos.length} of {allPhotos.length} photograph(s) kept
                          {photos.length < allPhotos.length ? ' — the rest will not be published' : ''}
                        </p>
                        <label className="lhd-preview-price-edit">
                          <span>List price (US$)</span>
                          <input
                            type="number"
                            min="1"
                            step="50"
                            inputMode="numeric"
                            value={edits[i]?.price ?? ''}
                            placeholder={car?.price_usd ? String(Math.round(Number(car.price_usd))) : 'quote'}
                            disabled={!isAdmin}
                            aria-label={`List price for ${carName(car)}`}
                            onChange={e => setEdits(prev => ({
                              ...prev,
                              [i]: { price: e.target.value, keep: (prev[i]?.keep ?? allPhotos) }
                            }))}
                          />
                          <small>leave blank for the computed quote</small>
                        </label>
                        {car?.photos_rejected > 0 && (
                          <p className="lhd-preview-warn">
                            {car.photos_rejected} picture{car.photos_rejected === 1 ? '' : 's'} left out
                            {asArray(car.photos_dropped).length
                              ? ` — ${[...new Set(asArray(car.photos_dropped).map(d => d?.reason).filter(Boolean))].slice(0, 3).join('; ')}`
                              : ' — a logo, a banner or a marked copy'}
                          </p>
                        )}
                        {car?.photoShort && (
                          <p className="lhd-preview-warn">
                            Only {allPhotos.length} publishable photograph{allPhotos.length === 1 ? '' : 's'} —{' '}
                            {car?.gallery_source === 'none'
                              // 2026-12-18: the desk used to claim "the page shows one" whenever it found one
                              // photograph, and it was wrong twice. Say what was actually read instead.
                              ? 'no photo gallery could be read from the source page.'
                              : `the page shows ${allPhotos.length === 1 ? 'one' : 'few'}.`}{' '}
                            Tick "Refresh cars already in the desk" and run again with a link if you want a fuller gallery.
                          </p>
                        )}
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
                <React.Fragment key={car.id}>
                  <div className={editor?.id === car.id ? 'lhd-stock-row editing' : 'lhd-stock-row'}>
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
                        className="lhd-edit-open"
                        onClick={() => (editor?.id === car.id ? closeEditor() : openEditor(car))}
                        disabled={!isAdmin || busyId === car.id}
                        type="button"
                        title={`Edit ${carName(car)} — details, price and photographs`}
                        aria-expanded={editor?.id === car.id}
                      >
                        <Pencil size={13} /> Edit
                      </button>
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

                  {editor?.id === car.id && (
                    <form
                      className="lhd-edit"
                      // noValidate: the server's rules are the ones that matter,
                      // and they arrive as sentences in the panel. Native
                      // validation would block the submit silently and leave the
                      // operator with a button that does nothing.
                      noValidate
                      onSubmit={e => { e.preventDefault(); saveEditor(); }}
                      aria-label={`Edit ${carName(car)}`}
                    >
                      <div className="lhd-edit-head">
                        <strong>Editing {editor.ref || car.ref}</strong>
                        <span>The website shows the new details the moment you save.</span>
                        <button type="button" className="lhd-edit-close" onClick={closeEditor} title="Cancel"><X size={14} /></button>
                      </div>

                      {editor.problems.length > 0 && (
                        <ul className="lhd-edit-problems">
                          {editor.problems.map((p, i) => <li key={i}>{p}</li>)}
                        </ul>
                      )}

                      <div className="lhd-edit-grid">
                        <label>
                          <span>Make / brand</span>
                          <input value={editor.draft.brand} onChange={e => patchDraft('brand', e.target.value)} maxLength={40} placeholder="e.g. BYD" />
                        </label>
                        <label>
                          <span>Model</span>
                          <input value={editor.draft.model} onChange={e => patchDraft('model', e.target.value)} maxLength={80} placeholder="e.g. Song Plus" />
                        </label>
                        <label>
                          <span>Model year</span>
                          <input type="number" min="1950" max="2100" inputMode="numeric" value={editor.draft.year} onChange={e => patchDraft('year', e.target.value)} />
                        </label>
                        <label>
                          <span>Mileage (km)</span>
                          <input type="number" min="0" step="1" inputMode="numeric" value={editor.draft.km} onChange={e => patchDraft('km', e.target.value)} />
                        </label>
                        <label>
                          <span>Fuel</span>
                          <input value={editor.draft.fuel} onChange={e => patchDraft('fuel', e.target.value)} maxLength={30} placeholder="Petrol / Electric / Hybrid" list="lhd-fuel-options" />
                          <datalist id="lhd-fuel-options">
                            <option value="Petrol" /><option value="Diesel" /><option value="Hybrid" /><option value="Electric" /><option value="Plug-in hybrid" />
                          </datalist>
                        </label>
                        <label>
                          <span>Body</span>
                          <input value={editor.draft.body} onChange={e => patchDraft('body', e.target.value)} maxLength={30} placeholder="SUV / Sedan / Van" />
                        </label>
                        <label>
                          <span>Transmission</span>
                          <input value={editor.draft.transmission} onChange={e => patchDraft('transmission', e.target.value)} maxLength={30} placeholder="Automatic / Manual" />
                        </label>
                        <label>
                          <span>Engine</span>
                          <input value={editor.draft.engine} onChange={e => patchDraft('engine', e.target.value)} maxLength={24} placeholder="1.5T / 150 kW" />
                        </label>
                        <label>
                          <span>Price to customer (US$)</span>
                          <input
                            type="number"
                            min="50"
                            step="50"
                            inputMode="numeric"
                            value={editor.draft.price_usd}
                            onChange={e => patchDraft('price_usd', e.target.value)}
                          />
                          <small>Rounds to the nearest US$50, the same step every quote uses.</small>
                        </label>
                        <label className="lhd-edit-wide">
                          <span>Summary shown on the card</span>
                          <textarea rows={2} maxLength={400} value={editor.draft.summary} onChange={e => patchDraft('summary', e.target.value)} placeholder="Optional — one or two lines about condition, options or delivery" />
                        </label>
                      </div>

                      <div className="lhd-edit-photos" role="group" aria-label="Photographs — untick any that should not be published">
                        <p className="lhd-edit-photos-head">
                          Photographs — {editor.draft.images.length} of {editor.gallery.length} kept.
                          The first kept photo is the card cover.
                        </p>
                        <div className="lhd-edit-photo-strip">
                          {editor.gallery.map(src => {
                            const kept = editor.draft.images.includes(src);
                            return (
                              <button
                                key={src}
                                type="button"
                                className={kept ? 'lhd-photo kept' : 'lhd-photo dropped'}
                                aria-pressed={kept}
                                title={kept ? 'Untick to leave this photograph out' : 'Tick to keep this photograph'}
                                onClick={() => toggleDraftPhoto(src)}
                              >
                                <img src={src} alt="" loading="lazy" />
                                <span className="lhd-photo-tick">{kept ? <Check size={11} /> : null}</span>
                                {kept && src === editor.draft.images[0] ? <span className="lhd-photo-cover">cover</span> : null}
                              </button>
                            );
                          })}
                        </div>
                        {editor.gallery.length === 0 && <p className="lhd-empty-note">This car has no photographs yet — add one from a fresh import before publishing.</p>}
                        {editor.draft.images.length === 0 && editor.gallery.length > 0 && editor.draft.published && (
                          <p className="lhd-edit-warn">
                            <AlertTriangle size={12} /> A published car needs at least one photograph — tick one back, or untick Published.
                          </p>
                        )}
                      </div>

                      <div className="lhd-edit-foot">
                        <label className="lhd-edit-publish">
                          <input type="checkbox" checked={editor.draft.published} onChange={e => patchDraft('published', e.target.checked)} />
                          <span>Published on the website</span>
                        </label>
                        <div className="lhd-edit-actions">
                          <button type="button" onClick={closeEditor} disabled={editor.busy}>Cancel</button>
                          <button type="submit" className="primary" disabled={editor.busy}>
                            {editor.busy ? <Loader2 className="spin" size={14} /> : <Save size={14} />} Save changes
                          </button>
                        </div>
                      </div>
                    </form>
                  )}
                </React.Fragment>
              ))}
            </div>
          )}
        </section>
      </div>
    </LhdDeskBoundary>
  );
}

export default LhdDesk;
