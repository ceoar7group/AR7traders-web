// /left-hand-drive — AR7's LHD (left-hand-drive) stock page.
//
// Half the world drives on the right, and China's domestic market is LHD, so
// this page sits beside /inventory rather than inside it: same card grammar,
// same "one URL per car" rule, but its own catalogue (api/_lhd.js), its own
// price basis (USD FOB) and its own promise — every photograph here is
// watermark-free and re-hosted by AR7.
//
// 2026-11-25 (owner: "the design and UI and background for LHD cars is not
// good for website please rebuild and add advanced features"). The page was a
// toolbar over a flat grid. It is now a proper catalogue surface: a designed
// hero, real facets (budget, year, fuel, body), a compare tray, saved cars that
// survive a reload, a landed-cost estimator per destination port, and an FAQ
// that answers the questions the desk actually gets asked.
//
// What the page must never say: where the stock came from. No supplier name,
// no marketplace, no source link — toPublicLhd() does not even send those
// fields, and the tests assert the rendered HTML names no source.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Camera, CarFront, Check, ChevronDown, Clock, Fuel,
  Gauge, Images, LayoutGrid, LayoutList, MapPin, MessageCircle, Scale, Search, ShieldCheck,
  Ship, Sparkles, Trash2, X
} from 'lucide-react';
import { WhatsAppIcon } from './brand-icons.jsx';
import { useCurrency } from './currency.jsx';
import { telHref, useSettings, waLink } from './site-settings.js';
import './pages.css';
import './lhd.css';

/** Fetch the published LHD catalogue. Empty on failure — never a broken page. */
async function loadLhdCars() {
  try {
    const res = await fetch('/api/site-content?lhd=list', { headers: { accept: 'application/json' } });
    if (!res.ok) return { cars: [] };
    const data = await res.json();
    return { cars: Array.isArray(data?.cars) ? data.cars : [], updatedAt: data?.updatedAt || null };
  } catch {
    return { cars: [] };
  }
}

const usd = (n, currency, convert) => {
  if (!Number.isFinite(Number(n))) return 'On request';
  const shown = typeof convert === 'function' ? convert(Number(n)) : Number(n);
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 0 }).format(shown);
  } catch {
    return `US$${Math.round(Number(n)).toLocaleString()}`;
  }
};

const kmText = n => (Number.isFinite(Number(n)) && Number(n) >= 0 ? `${Number(n).toLocaleString()} km` : 'Mileage on request');
const nameOf = car => car?.name || [car?.brand, car?.model].filter(Boolean).join(' ') || 'Left-hand-drive vehicle';

// Destination ports we actually ship to, with an indicative RoRo/container
// band per unit. These are planning numbers, not a quote — the panel says so.
const PORTS = [
  { key: 'karachi', label: 'Karachi, Pakistan', low: 1300, high: 2100, days: '21–30 days' },
  { key: 'port-qasim', label: 'Port Qasim, Pakistan', low: 1250, high: 2000, days: '21–30 days' },
  { key: 'mombasa', label: 'Mombasa, Kenya', low: 1500, high: 2400, days: '24–34 days' },
  { key: 'dar', label: 'Dar es Salaam, Tanzania', low: 1550, high: 2450, days: '25–35 days' },
  { key: 'lagos', label: 'Lagos, Nigeria', low: 1900, high: 3100, days: '32–45 days' },
  { key: 'durban', label: 'Durban, South Africa', low: 1400, high: 2300, days: '24–34 days' },
  { key: 'jebel-ali', label: 'Jebel Ali, UAE', low: 900, high: 1600, days: '16–24 days' },
  { key: 'aqaba', label: 'Aqaba, Jordan', low: 1100, high: 1900, days: '20–28 days' },
  { key: 'santos', label: 'Santos, Brazil', low: 2400, high: 3800, days: '40–55 days' },
  { key: 'callao', label: 'Callao, Peru', low: 2200, high: 3600, days: '38–50 days' }
];

// What the desk is asked most often. Kept on the page so the answers do not
// live in a sales inbox.
const FAQS = [
  ['Are these cars really left-hand drive?', 'Yes. China is a left-hand-drive market and every car on this page is LHD. Each listing carries a verified specification, and the steering side is re-checked on the photographs and the export documents before we quote.'],
  ['Is the price the final price?', 'No — it is an indicative FOB price for the car at the China port. Freight, insurance and destination duty are quoted separately and in writing, and the estimator on each car gives a planning band for the main ports.'],
  ['Can I inspect the car before paying?', 'Yes. A third-party inspection can be ordered for any unit, and the report is sent to you before the balance is due. Photographs, video and the inspection sheet are available on request.'],
  ['Which documents come with the car?', 'Export invoice, packing list, bill of lading, certificate of origin and the customs declaration from the China side. We tell you up front which documents your destination customs requires so nothing is missing on arrival.'],
  ['How long does shipping take?', 'Between roughly 16 and 45 days depending on the lane. The estimator shows the band for your port, and the desk tracks the vessel until the car is released.'],
  ['Do the photographs belong to AR7?', 'Yes. Every picture is re-hosted in AR7 storage and checked for watermarks. If a photo carries anyone else\'s mark or web address, the car is not listed on this page at all.']
];

function readSaved() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem('ar7.lhd.saved');
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(x => typeof x === 'string').slice(0, 60) : [];
  } catch { return []; }
}

function writeSaved(list) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem('ar7.lhd.saved', JSON.stringify(list.slice(0, 60)));
  } catch { /* storage full or blocked — a bookmark is not worth a crash */ }
}

function LhdCard({ car, onOpen, onCompare, inCompare, saved, onSave, currency, convert }) {
  return (
    <article className={'lhd-card' + (inCompare ? ' comparing' : '')}>
      <button className="lhd-card-media" onClick={() => onOpen(car)} type="button" aria-label={`Open ${nameOf(car)}`}>
        {car.image
          ? <img src={car.image} alt={nameOf(car)} loading="lazy" decoding="async" />
          : <span className="lhd-card-noimg"><CarFront size={26} /> photos on request</span>}
        <span className="lhd-badge"><BadgeCheck size={13} /> LHD · verified spec</span>
        {car.images?.length > 1 && <span className="lhd-photo-count"><Images size={13} /> {car.images.length}</span>}
        <span className="lhd-card-save">
          <button
            className={saved ? 'on' : ''}
            onClick={e => { e.stopPropagation(); onSave(car.ref); }}
            type="button"
            aria-pressed={saved}
            title={saved ? 'Remove from saved cars' : 'Save this car'}
          >
            <Sparkles size={13} /> {saved ? 'Saved' : 'Save'}
          </button>
        </span>
      </button>
      <div className="lhd-card-body">
        <p className="lhd-ref">{car.ref}</p>
        <h3>{nameOf(car)}</h3>
        <ul className="lhd-facts">
          <li><Gauge size={14} /> {car.year || 'Year on request'}</li>
          <li><CarFront size={14} /> {kmText(car.km)}</li>
          <li><MapPin size={14} /> China → your port</li>
        </ul>
        <div className="lhd-chips">
          {car.fuel && <span><Fuel size={12} /> {car.fuel}</span>}
          {car.body && <span>{car.body}</span>}
          {car.transmission && <span>{car.transmission}</span>}
        </div>
        <div className="lhd-card-foot">
          <div>
            <strong>{usd(car.price_usd, currency, convert)}</strong>
            <small>Indicative FOB</small>
          </div>
          <div className="lhd-card-actions">
            <button
              className={inCompare ? 'lhd-compare-toggle on' : 'lhd-compare-toggle'}
              onClick={() => onCompare(car.ref)}
              type="button"
              aria-pressed={inCompare}
              title={inCompare ? 'Remove from comparison' : 'Add to comparison'}
            >
              <Scale size={14} /> {inCompare ? 'Comparing' : 'Compare'}
            </button>
            <button className="lhd-cta" onClick={() => onOpen(car)} type="button">
              View <ArrowRight size={15} />
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}

function FreightPanel({ car, currency, convert }) {
  const [portKey, setPortKey] = useState(PORTS[0].key);
  const port = PORTS.find(p => p.key === portKey) || PORTS[0];
  const price = Number(car.price_usd) || 0;
  const fmt = n => usd(n, currency, convert);
  return (
    <section className="lhd-freight" aria-label="Landed cost estimator">
      <header>
        <h3><Ship size={16} /> Landed-cost estimate</h3>
        <span className="lhd-freight-note">planning band — confirmed in writing</span>
      </header>
      <label className="lhd-field">
        Destination port
        <select value={portKey} onChange={e => setPortKey(e.target.value)}>
          {PORTS.map(p => <option key={p.key} value={p.key}>{p.label}</option>)}
        </select>
      </label>
      <ul className="lhd-freight-rows">
        <li><span>Car, FOB</span><strong>{fmt(price)}</strong></li>
        <li><span>Freight + insurance</span><strong>{fmt(port.low)} – {fmt(port.high)}</strong></li>
        <li><span>Sailing time</span><strong>{port.days}</strong></li>
        <li className="total"><span>Estimated C&amp;F</span><strong>{fmt(price + port.low)} – {fmt(price + port.high)}</strong></li>
      </ul>
      <p className="lhd-freight-fine">
        Duty and destination charges are set by your customs authority and are not included.
      </p>
    </section>
  );
}

function LhdDetail({ car, onBack, onEnquire, waNumber, currency, convert, related, onOpen, onCompare, compare }) {
  const [active, setActive] = useState(0);
  if (!car) return null;
  const photos = Array.isArray(car.images) && car.images.length ? car.images : [car.image].filter(Boolean);
  const specs = [
    ['Reference', car.ref],
    ['Model year', car.year || '—'],
    ['Mileage', kmText(car.km)],
    ['Steering', 'Left-hand drive (LHD)'],
    ['Fuel', car.fuel || '—'],
    ['Body', car.body || '—'],
    ['Transmission', car.transmission || '—'],
    ['Engine', car.engine || '—'],
    ['Location', 'China (export ready)'],
    ['Price basis', 'Indicative FOB — confirmed by written quotation']
  ];
  return (
    <section className="lhd-detail">
      <button className="lhd-back" onClick={onBack} type="button"><ArrowLeft size={16} /> All LHD stock</button>
      <div className="lhd-detail-grid">
        <div className="lhd-gallery">
          <div className="lhd-gallery-main">
            {photos[active]
              ? <img src={photos[active]} alt={nameOf(car)} />
              : <span className="lhd-card-noimg"><Camera size={26} /> photographs on request</span>}
            {photos.length > 1 && (
              <>
                <button className="lhd-nav prev" onClick={() => setActive(i => (i - 1 + photos.length) % photos.length)} type="button" aria-label="Previous photo"><ArrowLeft size={18} /></button>
                <button className="lhd-nav next" onClick={() => setActive(i => (i + 1) % photos.length)} type="button" aria-label="Next photo"><ArrowRight size={18} /></button>
              </>
            )}
            <span className="lhd-gallery-count"><Camera size={13} /> {active + 1} / {Math.max(photos.length, 1)}</span>
          </div>
          {photos.length > 1 && (
            <div className="lhd-thumbs">
              {photos.map((src, i) => (
                <button key={src + i} className={i === active ? 'active' : ''} onClick={() => setActive(i)} type="button" aria-label={`Photo ${i + 1}`}>
                  <img src={src} alt="" loading="lazy" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="lhd-detail-side">
          <p className="lhd-ref">{car.ref}</p>
          <h1>{nameOf(car)}</h1>
          <p className="lhd-price">{usd(car.price_usd, currency, convert)} <small>indicative FOB</small></p>
          <dl className="lhd-specs">
            {specs.map(([k, v]) => (
              <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          <div className="lhd-actions">
            <button className="lhd-cta primary" onClick={() => onEnquire(car)} type="button">
              <MessageCircle size={16} /> Request a quotation
            </button>
            {waNumber && (
              <a className="lhd-cta ghost" href={waLink(waNumber, `Hello AR7, I am interested in ${car.ref} — ${nameOf(car)} (LHD). Please send the FOB quotation and photos.`)} target="_blank" rel="noreferrer">
                <WhatsAppIcon /> WhatsApp the desk
              </a>
            )}
            <button className="lhd-cta ghost" onClick={() => onCompare(car.ref)} type="button">
              <Scale size={16} /> {compare.includes(car.ref) ? 'Remove from compare' : 'Add to compare'}
            </button>
          </div>
          <ul className="lhd-assurances">
            <li><ShieldCheck size={15} /> Every photo on this page is watermark-free and hosted by AR7</li>
            <li><Ship size={15} /> RoRo or container from a China port, documents included</li>
            <li><Check size={15} /> Third-party inspection available before payment</li>
          </ul>
        </div>
      </div>

      <FreightPanel car={car} currency={currency} convert={convert} />

      {related.length > 0 && (
        <section className="lhd-related">
          <h2>Other LHD stock near this price</h2>
          <div className="lhd-related-grid">
            {related.map(r => (
              <button key={r.ref} className="lhd-related-card" onClick={() => onOpen(r)} type="button">
                {r.image ? <img src={r.image} alt={nameOf(r)} loading="lazy" /> : <span className="lhd-card-noimg">no photo</span>}
                <span className="lhd-related-body">
                  <strong>{nameOf(r)}</strong>
                  <small>{r.year || '—'} · {kmText(r.km)}</small>
                  <em>{usd(r.price_usd, currency, convert)} FOB</em>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
    </section>
  );
}

function CompareTray({ cars, onRemove, onClear, onOpen }) {
  if (!cars.length) return null;
  const rows = [
    ['Price (FOB)', c => usd(c.price_usd)],
    ['Year', c => c.year || '—'],
    ['Mileage', c => kmText(c.km)],
    ['Fuel', c => c.fuel || '—'],
    ['Body', c => c.body || '—'],
    ['Transmission', c => c.transmission || '—'],
    ['Engine', c => c.engine || '—']
  ];
  return (
    <section className="lhd-compare" aria-label="Compare LHD cars">
      <header>
        <h3><Scale size={16} /> Comparing {cars.length} car{cars.length === 1 ? '' : 's'}</h3>
        <button onClick={onClear} type="button" className="lhd-compare-clear"><X size={14} /> Clear</button>
      </header>
      <div className="lhd-compare-scroll">
        <table className="lhd-compare-table">
          <thead>
            <tr>
              <th scope="col">Spec</th>
              {cars.map(c => (
                <th key={c.ref} scope="col">
                  <button onClick={() => onOpen(c)} type="button" className="lhd-compare-name">{nameOf(c)}</button>
                  <button onClick={() => onRemove(c.ref)} type="button" className="lhd-compare-drop" aria-label={`Remove ${nameOf(c)}`}><Trash2 size={12} /></button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, get]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                {cars.map(c => <td key={c.ref + label}>{get(c)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function LhdPage({ navigate, openAuction, initialRef = null }) {
  const [state, setState] = useState({ loading: true, cars: [] });
  const [query, setQuery] = useState('');
  const [body, setBody] = useState('all');
  const [fuel, setFuel] = useState('all');
  const [budget, setBudget] = useState('all');
  const [yearFrom, setYearFrom] = useState('all');
  const [sort, setSort] = useState('price_asc');
  const [layout, setLayout] = useState('grid');
  const [openRef, setOpenRef] = useState(initialRef);
  const [compare, setCompare] = useState([]);
  const [saved, setSaved] = useState(readSaved);
  const [onlySaved, setOnlySaved] = useState(false);
  const [faqOpen, setFaqOpen] = useState(0);
  const detailRef = useRef(null);
  const settings = useSettings() || {};
  const { currency, convert } = useCurrency();

  useEffect(() => {
    let live = true;
    loadLhdCars().then(next => { if (live) setState({ loading: false, ...next }); });
    return () => { live = false; };
  }, []);

  useEffect(() => { if (initialRef) setOpenRef(initialRef); }, [initialRef]);
  useEffect(() => { if (openRef && detailRef.current) detailRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [openRef]);

  const toggleSave = useCallback(ref => {
    setSaved(prev => {
      const next = prev.includes(ref) ? prev.filter(r => r !== ref) : [...prev, ref];
      writeSaved(next);
      return next;
    });
  }, []);

  const toggleCompare = useCallback(ref => {
    setCompare(prev => (prev.includes(ref) ? prev.filter(r => r !== ref) : [...prev, ref].slice(-3)));
  }, []);

  const bodies = useMemo(() => {
    const set = new Set(state.cars.map(c => c.body).filter(Boolean));
    return ['all', ...Array.from(set).sort()];
  }, [state.cars]);

  const fuels = useMemo(() => {
    const set = new Set(state.cars.map(c => c.fuel).filter(Boolean));
    return ['all', ...Array.from(set).sort()];
  }, [state.cars]);

  // Budget bands are built from the stock that is actually here, so the facets
  // never offer an empty shelf. Prices are USD FOB, cheapest band first.
  const budgets = useMemo(() => {
    const prices = state.cars.map(c => Number(c.price_usd)).filter(n => Number.isFinite(n) && n > 0);
    if (!prices.length) return [];
    const ceil = Math.ceil(Math.max(...prices) / 5000) * 5000;
    const step = ceil > 40000 ? 10000 : 5000;
    const out = [];
    for (let lo = 0; lo < ceil; lo += step) out.push({ key: `${lo}-${lo + step}`, lo, hi: lo + step });
    return out;
  }, [state.cars]);

  const years = useMemo(() => {
    const set = new Set(state.cars.map(c => Number(c.year)).filter(y => y > 1950));
    return Array.from(set).sort((a, b) => b - a);
  }, [state.cars]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return state.cars.filter(car => {
      if (body !== 'all' && car.body !== body) return false;
      if (fuel !== 'all' && car.fuel !== fuel) return false;
      if (onlySaved && !saved.includes(car.ref)) return false;
      if (yearFrom !== 'all' && (Number(car.year) || 0) < Number(yearFrom)) return false;
      if (budget !== 'all') {
        const band = budgets.find(b => b.key === budget);
        const price = Number(car.price_usd);
        if (band && Number.isFinite(price) && (price < band.lo || price >= band.hi)) return false;
      }
      if (!q) return true;
      return [car.ref, car.brand, car.model, car.name, car.year, car.fuel, car.body]
        .filter(Boolean).join(' ').toLowerCase().includes(q);
    });
  }, [state.cars, query, body, fuel, budget, yearFrom, onlySaved, saved, budgets]);

  const cars = useMemo(() => {
    const dir = sort === 'price_desc' ? -1 : 1;
    const list = filtered.slice();
    if (sort === 'year_desc') return list.sort((a, b) => (Number(b.year) || 0) - (Number(a.year) || 0));
    if (sort === 'km_asc') return list.sort((a, b) => (Number(a.km) || Infinity) - (Number(b.km) || Infinity));
    return list.sort((a, b) => {
      const ap = Number(a.price_usd) || Infinity;
      const bp = Number(b.price_usd) || Infinity;
      if (ap !== bp) return (ap - bp) * dir;
      return (Number(b.year) || 0) - (Number(a.year) || 0);
    });
  }, [filtered, sort]);

  const openCar = cars.find(c => c.ref === openRef) || state.cars.find(c => c.ref === openRef) || null;
  const compareCars = compare.map(ref => state.cars.find(c => c.ref === ref)).filter(Boolean);
  const cheapest = state.cars.reduce((min, c) => (Number(c.price_usd) > 0 && (!min || Number(c.price_usd) < min) ? Number(c.price_usd) : min), null);
  const newest = state.cars.reduce((max, c) => Math.max(max, Number(c.year) || 0), 0);
  const activeFilters = [
    body !== 'all' && { label: body, clear: () => setBody('all') },
    fuel !== 'all' && { label: fuel, clear: () => setFuel('all') },
    budget !== 'all' && { label: 'Budget band', clear: () => setBudget('all') },
    yearFrom !== 'all' && { label: `From ${yearFrom}`, clear: () => setYearFrom('all') },
    onlySaved && { label: 'Saved only', clear: () => setOnlySaved(false) },
    query.trim() && { label: `“${query.trim()}”`, clear: () => setQuery('') }
  ].filter(Boolean);

  const go = ref => {
    setOpenRef(ref);
    if (navigate) navigate('lhd', { lhdRef: ref });
  };
  const enquire = car => {
    if (typeof openAuction === 'function') {
      openAuction({ kind: 'lhd', ref: car.ref, title: nameOf(car), price: car.price_usd, source: 'lhd' });
    }
  };
  const related = useMemo(() => {
    if (!openCar) return [];
    const base = Number(openCar.price_usd) || 0;
    return state.cars
      .filter(c => c.ref !== openCar.ref && (!base || Math.abs((Number(c.price_usd) || 0) - base) <= base * 0.4))
      .slice(0, 3);
  }, [openCar, state.cars]);

  const clearAll = () => {
    setQuery(''); setBody('all'); setFuel('all'); setBudget('all'); setYearFrom('all'); setOnlySaved(false);
  };

  return (
    <main className="lhd-page">
      <header className="lhd-hero">
        <div className="lhd-hero-glow" aria-hidden="true" />
        <div className="lhd-hero-grid">
          <div className="lhd-hero-copy">
            <p className="lhd-kicker">LEFT-HAND-DRIVE STOCK</p>
            <h1>Left-hand-drive cars,<br />sourced from China and shipped to your port.</h1>
            <p className="lhd-hero-lede">
              China's domestic market is left-hand drive, so the world's largest car market is also the
              cheapest place to buy LHD stock. AR7 picks the cars worth buying, verifies the specification,
              and quotes you one FOB price with the export documents included.
            </p>
            <div className="lhd-hero-actions">
              <a className="lhd-cta primary" href="#lhd-stock"><CarFront size={16} /> Browse {state.cars.length || 'the'} LHD cars</a>
              <button className="lhd-cta ghost" onClick={() => openAuction?.({ kind: 'lhd', source: 'lhd-hero' })} type="button">
                <MessageCircle size={16} /> Source a car for me
              </button>
            </div>
            <ul className="lhd-hero-trust">
              <li><ShieldCheck size={14} /> Watermark-free photography</li>
              <li><BadgeCheck size={14} /> Spec verified per car</li>
              <li><Clock size={14} /> 16–45 day lanes</li>
            </ul>
          </div>
          <ul className="lhd-hero-stats">
            <li><strong>{state.loading ? '—' : state.cars.length}</strong><span>cars in stock</span></li>
            <li><strong>{cheapest ? usd(cheapest, currency, convert) : '—'}</strong><span>from, indicative FOB</span></li>
            <li><strong>{newest ? newest : '—'}</strong><span>newest model year</span></li>
            <li><strong>LHD</strong><span>verified, every car · 0 watermarked photos</span></li>
          </ul>
        </div>
        <div className="lhd-hero-lanes" aria-hidden="true">
          <span /><span /><span /><span /><span />
        </div>
      </header>

      {openCar ? (
        <div ref={detailRef}>
          <LhdDetail
            car={openCar}
            currency={currency}
            convert={convert}
            waNumber={settings.whatsapp || settings.phone}
            onBack={() => go(null)}
            onEnquire={enquire}
            related={related}
            onOpen={c => go(c.ref)}
            onCompare={toggleCompare}
            compare={compare}
          />
        </div>
      ) : null}

      <section className="lhd-toolbar" id="lhd-stock" aria-label="Filter LHD stock">
        <label className="lhd-search">
          <Search size={16} />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search make, model, year…" aria-label="Search LHD stock" />
          {query && <button onClick={() => setQuery('')} type="button" aria-label="Clear search"><X size={14} /></button>}
        </label>
        <select value={body} onChange={e => setBody(e.target.value)} aria-label="Body type">
          {bodies.map(b => <option key={b} value={b}>{b === 'all' ? 'All body types' : b}</option>)}
        </select>
        <select value={fuel} onChange={e => setFuel(e.target.value)} aria-label="Fuel">
          {fuels.map(f => <option key={f} value={f}>{f === 'all' ? 'All fuels' : f}</option>)}
        </select>
        <select value={budget} onChange={e => setBudget(e.target.value)} aria-label="Budget">
          <option value="all">Any budget</option>
          {budgets.map(b => (
            <option key={b.key} value={b.key}>
              {usd(b.lo, currency, convert)} – {usd(b.hi, currency, convert)}
            </option>
          ))}
        </select>
        <select value={yearFrom} onChange={e => setYearFrom(e.target.value)} aria-label="Model year from">
          <option value="all">Any year</option>
          {years.map(y => <option key={y} value={y}>{y} or newer</option>)}
        </select>
        <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort by price">
          <option value="price_asc">Price: low → high</option>
          <option value="price_desc">Price: high → low</option>
          <option value="year_desc">Newest first</option>
          <option value="km_asc">Lowest mileage</option>
        </select>
        <button
          className={onlySaved ? 'lhd-saved-toggle on' : 'lhd-saved-toggle'}
          onClick={() => setOnlySaved(v => !v)}
          type="button"
          aria-pressed={onlySaved}
          title="Show only the cars you saved"
        >
          <Sparkles size={14} /> Saved {saved.length ? `(${saved.length})` : ''}
        </button>
        <div className="lhd-layout" role="group" aria-label="Layout">
          <button className={layout === 'grid' ? 'active' : ''} onClick={() => setLayout('grid')} type="button" aria-label="Grid view"><LayoutGrid size={16} /></button>
          <button className={layout === 'list' ? 'active' : ''} onClick={() => setLayout('list')} type="button" aria-label="List view"><LayoutList size={16} /></button>
        </div>
      </section>

      <div className="lhd-results-bar">
        <p>
          <strong>{cars.length}</strong> of {state.cars.length} car{state.cars.length === 1 ? '' : 's'}
          {state.loading ? ' · loading…' : ''}
        </p>
        {activeFilters.length > 0 && (
          <div className="lhd-active-filters">
            {activeFilters.map(f => (
              <button key={f.label} onClick={f.clear} type="button">
                {f.label} <X size={12} />
              </button>
            ))}
            <button className="lhd-clear-all" onClick={clearAll} type="button">Clear all</button>
          </div>
        )}
      </div>

      <CompareTray
        cars={compareCars}
        onRemove={toggleCompare}
        onClear={() => setCompare([])}
        onOpen={c => go(c.ref)}
      />

      {state.loading ? (
        <div className="lhd-grid" aria-label="Loading LHD stock">
          {[0, 1, 2].map(i => (
            <div key={i} className="lhd-skeleton-card" aria-hidden="true">
              <span className="lhd-skeleton-media" />
              <span className="lhd-skeleton-line" />
              <span className="lhd-skeleton-line short" />
            </div>
          ))}
        </div>
      ) : cars.length === 0 ? (
        <div className="lhd-empty">
          <CarFront size={30} />
          <h2>{state.cars.length ? 'No car matches those filters' : 'LHD stock is arriving'}</h2>
          <p>
            {state.cars.length
              ? 'Clear the search or choose another body type. The desk can also watch for the exact car you want.'
              : 'Tell the desk the model, budget and destination port and we will source it from our China network — usually within a week.'}
          </p>
          {typeof openAuction === 'function' && (
            <button className="lhd-cta primary" onClick={() => openAuction({ kind: 'lhd', source: 'lhd-empty' })} type="button">
              <MessageCircle size={16} /> Ask the desk to source one
            </button>
          )}
        </div>
      ) : (
        <div className={layout === 'list' ? 'lhd-grid list' : 'lhd-grid'}>
          {cars.map(car => (
            <LhdCard
              key={car.ref}
              car={car}
              onOpen={() => go(car.ref)}
              onCompare={toggleCompare}
              inCompare={compare.includes(car.ref)}
              saved={saved.includes(car.ref)}
              onSave={toggleSave}
              currency={currency}
              convert={convert}
            />
          ))}
        </div>
      )}

      <section className="lhd-steps">
        <h2>From a China port to your driveway</h2>
        <ol className="lhd-steps-list">
          <li><strong>1 · Choose or brief</strong><span>Pick a car on this page, or tell the desk the model, budget and port.</span></li>
          <li><strong>2 · Quote in writing</strong><span>One FOB figure for the car, then freight and insurance for your lane.</span></li>
          <li><strong>3 · Inspect and pay</strong><span>Optional third-party inspection, photographs and video before the balance.</span></li>
          <li><strong>4 · Ship and clear</strong><span>Export documents from China, tracking to your port, help with customs.</span></li>
        </ol>
      </section>

      <section className="lhd-notes">
        <h2>How LHD buying works here</h2>
        <div className="lhd-notes-grid">
          <article>
            <h3>One price, FOB</h3>
            <p>Every figure on this page is an indicative FOB price for the car at a China port. Freight, insurance and destination duty are quoted separately and in writing.</p>
          </article>
          <article>
            <h3>Specification verified</h3>
            <p>Year, mileage, fuel, body and transmission are checked against the car before we quote — and a third-party inspection report can be ordered for any unit.</p>
          </article>
          <article>
            <h3>Clean photography</h3>
            <p>We re-host every photograph ourselves. If a picture carries anyone else's watermark we do not list the car at all.</p>
          </article>
        </div>
      </section>

      <section className="lhd-faq">
        <h2>Questions the desk gets asked</h2>
        <div className="lhd-faq-list">
          {FAQS.map(([q, a], i) => (
            <div key={q} className={faqOpen === i ? 'lhd-faq-item open' : 'lhd-faq-item'}>
              <button onClick={() => setFaqOpen(faqOpen === i ? -1 : i)} type="button" aria-expanded={faqOpen === i}>
                <span>{q}</span>
                <ChevronDown size={16} />
              </button>
              {faqOpen === i && <p>{a}</p>}
            </div>
          ))}
        </div>
      </section>

      <section className="lhd-cta-band">
        <div>
          <h2>Nothing here fits? We source to order.</h2>
          <p>Give the desk a model, a budget and a destination port. We quote from our China network, usually within a week.</p>
        </div>
        <div className="lhd-cta-band-actions">
          {typeof openAuction === 'function' && (
            <button className="lhd-cta primary" onClick={() => openAuction({ kind: 'lhd', source: 'lhd-band' })} type="button">
              <MessageCircle size={16} /> Ask the desk
            </button>
          )}
          {settings.phone && <a className="lhd-cta ghost" href={telHref(settings.phone)}>Call the desk</a>}
        </div>
      </section>
    </main>
  );
}

export default LhdPage;
