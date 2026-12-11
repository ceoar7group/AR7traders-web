// /left-hand-drive — AR7's LHD (left-hand-drive) stock page.
//
// Half the world drives on the right, and China's domestic market is LHD, so
// this page sits beside /inventory rather than inside it: same card grammar,
// same search/sort/grid-list controls, same "one URL per car" rule, but its own
// catalogue (api/_lhd.js), its own price basis (USD FOB) and its own promise —
// every photograph here is watermark-free and re-hosted by AR7.
//
// What the page must never say: where the stock came from. No supplier name,
// no marketplace, no source link. The API does not even send those fields
// (see toPublicLhd):
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft, ArrowRight, BadgeCheck, Camera, CarFront, Check, Gauge, Images, LayoutGrid,
  LayoutList, MapPin, MessageCircle, Search, ShieldCheck, Ship, X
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

function LhdCard({ car, onOpen, currency, convert }) {
  return (
    <article className="lhd-card">
      <button className="lhd-card-media" onClick={() => onOpen(car)} type="button" aria-label={`Open ${nameOf(car)}`}>
        <img src={car.image} alt={nameOf(car)} loading="lazy" decoding="async" />
        <span className="lhd-badge"><BadgeCheck size={13} /> LHD · verified spec</span>
        {car.images?.length > 1 && <span className="lhd-photo-count"><Images size={13} /> {car.images.length}</span>}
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
          {car.fuel && <span>{car.fuel}</span>}
          {car.body && <span>{car.body}</span>}
          {car.transmission && <span>{car.transmission}</span>}
        </div>
        <div className="lhd-card-foot">
          <div>
            <strong>{usd(car.price_usd, currency, convert)}</strong>
            <small>Indicative FOB</small>
          </div>
          <button className="lhd-cta" onClick={() => onOpen(car)} type="button">
            View <ArrowRight size={15} />
          </button>
        </div>
      </div>
    </article>
  );
}

function LhdDetail({ car, onBack, onEnquire, waNumber, currency, convert }) {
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
            <img src={photos[active]} alt={nameOf(car)} />
            {photos.length > 1 && (
              <>
                <button className="lhd-nav prev" onClick={() => setActive(i => (i - 1 + photos.length) % photos.length)} type="button" aria-label="Previous photo"><ArrowLeft size={18} /></button>
                <button className="lhd-nav next" onClick={() => setActive(i => (i + 1) % photos.length)} type="button" aria-label="Next photo"><ArrowRight size={18} /></button>
              </>
            )}
            <span className="lhd-gallery-count"><Camera size={13} /> {active + 1} / {photos.length}</span>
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
          </div>
          <ul className="lhd-assurances">
            <li><ShieldCheck size={15} /> Every photo on this page is watermark-free and hosted by AR7</li>
            <li><Ship size={15} /> RoRo or container from a China port, documents included</li>
            <li><Check size={15} /> Third-party inspection available before payment</li>
          </ul>
        </div>
      </div>
    </section>
  );
}

export function LhdPage({ navigate, openAuction, initialRef = null }) {
  const [state, setState] = useState({ loading: true, cars: [] });
  const [query, setQuery] = useState('');
  const [body, setBody] = useState('all');
  const [sort, setSort] = useState('price_asc');
  const [layout, setLayout] = useState('grid');
  const [openRef, setOpenRef] = useState(initialRef);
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

  const bodies = useMemo(() => {
    const set = new Set(state.cars.map(c => c.body).filter(Boolean));
    return ['all', ...Array.from(set).sort()];
  }, [state.cars]);

  const cars = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = state.cars.filter(car => {
      if (body !== 'all' && car.body !== body) return false;
      if (!q) return true;
      return [car.ref, car.brand, car.model, car.name, car.year, car.fuel, car.body]
        .filter(Boolean).join(' ').toLowerCase().includes(q);
    });
    const dir = sort === 'price_desc' ? -1 : 1;
    return list.slice().sort((a, b) => {
      const ap = Number(a.price_usd) || Infinity;
      const bp = Number(b.price_usd) || Infinity;
      if (ap !== bp) return (ap - bp) * dir;
      return (Number(b.year) || 0) - (Number(a.year) || 0);
    });
  }, [state.cars, query, body, sort]);

  const openCar = cars.find(c => c.ref === openRef) || state.cars.find(c => c.ref === openRef) || null;
  const cheapest = state.cars.reduce((min, c) => (Number(c.price_usd) > 0 && (!min || Number(c.price_usd) < min) ? Number(c.price_usd) : min), null);
  const go = ref => {
    setOpenRef(ref);
    if (navigate) navigate('lhd', { lhdRef: ref });
  };
  const enquire = car => {
    if (typeof openAuction === 'function') {
      openAuction({ kind: 'lhd', ref: car.ref, title: nameOf(car), price: car.price_usd, source: 'lhd' });
    }
  };

  return (
    <main className="lhd-page">
      <header className="lhd-hero">
        <div className="lhd-hero-copy">
          <p className="kicker">LEFT-HAND-DRIVE STOCK</p>
          <h1>Left-hand-drive cars, sourced from China and shipped to your port.</h1>
          <p>
            China's domestic market is left-hand drive, so the world's largest car market is also the
            cheapest place to buy LHD stock. AR7 picks the cars worth buying, verifies the specification,
            and quotes you one FOB price with the export documents included.
          </p>
          <div className="lhd-hero-actions">
            <a className="lhd-cta primary" href="#lhd-stock"><CarFront size={16} /> Browse {state.cars.length || 'the'} LHD cars</a>
            {settings.phone && <a className="lhd-cta ghost" href={telHref(settings.phone)}>Call the desk</a>}
          </div>
        </div>
        <ul className="lhd-hero-stats">
          <li><strong>{state.loading ? '—' : state.cars.length}</strong><span>cars in stock</span></li>
          <li><strong>{cheapest ? usd(cheapest, currency, convert) : '—'}</strong><span>from, indicative FOB</span></li>
          <li><strong>LHD</strong><span>verified, every car</span></li>
          <li><strong>0</strong><span>watermarked photos</span></li>
        </ul>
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
        <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort by price">
          <option value="price_asc">Price: low → high</option>
          <option value="price_desc">Price: high → low</option>
        </select>
        <div className="lhd-layout" role="group" aria-label="Layout">
          <button className={layout === 'grid' ? 'active' : ''} onClick={() => setLayout('grid')} type="button" aria-label="Grid view"><LayoutGrid size={16} /></button>
          <button className={layout === 'list' ? 'active' : ''} onClick={() => setLayout('list')} type="button" aria-label="List view"><LayoutList size={16} /></button>
        </div>
      </section>

      {state.loading ? (
        <p className="lhd-empty">Loading LHD stock…</p>
      ) : cars.length === 0 ? (
        <div className="lhd-empty">
          <CarFront size={30} />
          <h2>{state.cars.length ? 'No car matches those filters' : 'LHD stock is arriving'}</h2>
          <p>
            {state.cars.length
              ? 'Clear the search or choose another body type.'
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
            <LhdCard key={car.ref} car={car} onOpen={() => go(car.ref)} currency={currency} convert={convert} />
          ))}
        </div>
      )}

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
    </main>
  );
}

export default LhdPage;
