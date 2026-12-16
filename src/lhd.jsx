// /left-hand-drive — AR7's LHD (left-hand-drive) stock page.
//
// Half the world drives on the right, and China's domestic market is LHD, so
// this page sits beside /inventory rather than inside it: its own catalogue
// (api/_lhd.js), its own price basis (USD FOB) — but the same visual system,
// the same card grammar and the same detail page as the Japan stock. A buyer
// who has browsed /inventory should recognise everything here.
//
// 2026-12-11 (owner, with screenshots): the header's "watermark-free
// photography / spec verified per car / 16–45 day lanes" strip is gone — a
// claims row is not a hero. In its place the header now runs a slide show of
// the actual cars in stock, and the catalogue and the car page were rebuilt on
// the inventory classes (pages.css, inner-page.css, detail-v2.css) instead of a
// private look. The owner's other report that day — soft photographs, the
// marketplace's crest as photo #2, other cars in the strip — was a parsing
// fault and is fixed in src/lhd-source.js, not here.
//
// What the page must never say: where the stock came from. No supplier name,
// no marketplace, no source link — toPublicLhd() does not even send those
// fields, and the tests assert the rendered HTML names no source.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  BadgeCheck, CalendarDays, Camera, CarFront, Check, ChevronDown,
  BadgePercent, ChevronLeft, ChevronRight, ClipboardCheck, Fuel, Gauge, Images, MapPin, Maximize2,
  MessageCircle, Scale, Search, Settings2, Ship, Sparkles, Trash2, X
} from 'lucide-react';
import { WhatsAppIcon } from './brand-icons.jsx';
import { useCurrency } from './currency.jsx';
import { telHref, useSettings, waLink } from './site-settings.js';
// The action stack is the car detail page's own component, so all three
// catalogues offer the same enquiry paths (2026-12-12: "China cars and
// machinery detail pages also dont have all the function and options which are
// available in Japan car details page").
import { VehicleActions } from './vehicle-actions.jsx';
import { useShareAction } from './share-action.js';
// The Japan page's buyer guide, in the China lane (2026-12-12: the two newer
// catalogues were missing the options the Japan page has).
import { BuyerGuide } from './buyer-guide.jsx';
import { InspectionBadge } from './inspection-badge.jsx';
// The catalogue's own copy (hero, toolbar, card and detail actions) reads
// from the dictionaries since 2026-12-15 — the China page used to be
// English-only in every language.
import { useLang } from './i18n.jsx';
import './pages.css';
import './inner-page.css';
import './detail-v2.css';
import './detail-responsive.css';
import './lhd.css';
import './lhd-motion.css';
import { observeVisibleCarousel } from './visible-carousel.js';
// The same full-screen viewer Japan cars and machinery use (2026-12-12: one
// zoom behaviour across the whole site).
import { PhotoViewer } from './photo-viewer.jsx';
// 2026-12-12 (owner: "it needs the same rules as of all inventory to show newly
// listed cars first and also the pages once there are many cars so also the
// option of number of cars per page"): the China cars catalogue now uses the
// inventory's own order, pager and per-page choice rather than its own idea of
// both. `compareNewestListed` is the same function the inventory sorts with, so
// "newest listed" means the same thing on every catalogue.
import { compareNewestListed, compareOldestListed, hasListingDates } from './listing-order.js';
import { Pager, PER_PAGE_CHOICES, readPerPage, writePerPage, pageSlice } from './pager.jsx';
// Compare (2026-12-13, §4.2 item 7): the tray and the modal are the inventory's
// own, shared with the machinery catalogue. The China cars lane used to render a
// table inside the page, three cars wide, with no tray and no way to close it.
import { COMPARE_MAX, toggleCompare as applyCompare, CompareTray, CompareModal } from './compare-tray.jsx';
// 2026-12-12: China cars was the last catalogue with no way to be watched. The
// bar is the same component the inventory and machinery mount; only the wording
// and the lane marker differ (src/lhd-search.js carries the marker into the
// criteria, and api/_stock-alerts.js reads the LHD catalogue for it).
import { SaveSearchBar } from './save-search-bar.jsx';
import { lhdCriteria } from './lhd-search.js';
import { useCustomerSession } from './customer-session.jsx';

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

const fmtUsd = (amount, currency, convert) => {
  if (!Number.isFinite(Number(amount))) return 'On request';
  const shown = typeof convert === 'function' ? convert(Number(amount)) : Number(amount);
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency: currency || 'USD', maximumFractionDigits: 0 }).format(shown);
  } catch {
    return `US$${Math.round(Number(amount)).toLocaleString()}`;
  }
};

/**
 * The price as the desk quotes it. LHD prices are USD FOB, so when the visitor's
 * display currency is something else the converted figure is shown with the USD
 * basis beside it — a converted number on its own reads like a different car.
 */
const usd = (amount, currency, convert) => fmtUsd(amount, currency, convert);
const priceNote = (amount, currency) => {
  if (!Number.isFinite(Number(amount))) return 'quotation on request';
  const code = String(currency || 'USD').toUpperCase();
  if (code === 'USD') return 'indicative FOB';
  return `≈ US$${Math.round(Number(amount)).toLocaleString()} FOB`;
};

const kmText = n => (Number.isFinite(Number(n)) && Number(n) >= 0 ? `${Number(n).toLocaleString()} km` : 'Mileage on request');
const nameOf = car => car?.name || [car?.brand, car?.model].filter(Boolean).join(' ') || 'Left-hand-drive vehicle';
const photosOf = car => {
  const list = Array.isArray(car?.images) ? car.images.filter(Boolean) : [];
  if (list.length) return list;
  return car?.image ? [car.image] : [];
};
const lhdHref = ref => (ref ? `/left-hand-drive?ref=${encodeURIComponent(ref)}` : '/left-hand-drive');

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
  ['Do the photographs belong to AR7?', 'Yes. Every picture is re-hosted in AR7 storage at full resolution and checked for watermarks. If a photo carries anyone else\'s mark or web address, the car is not listed on this page at all.']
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

/**
 * Does this click belong to the browser rather than to us?
 *
 * 2026-12-13 (owner: "ctrl click on the car does not open it in a new tab").
 * Every China-card click called `preventDefault()` whatever the modifier keys
 * said, so Ctrl/Cmd-click, Shift-click, middle-click and "open in new tab"
 * from the context menu all fell into the page's own handler and just switched
 * the current tab. These cards are real links to `/left-hand-drive?ref=…`
 * (`lhdHref`), so the fix is to keep our hands off any click the browser can
 * read as "somewhere else": the href is already right and the route parses it.
 */
function modifiedClick(e) {
  return !!(e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button > 0));
}

// ---------------------------------------------------------------------------
// Hero: a slide show of the cars that are actually in stock
// ---------------------------------------------------------------------------
// The owner asked for "a nice and advanced animation or slides of cars" and for
// the claims strip to go.
//
// 2026-12-12 (owner, round 2): "the header of chinese cars ... needs better
// slideshow or slides of cars like on the all inventory page already exists".
// The single cross-fading photo became the inventory hero's stacked stage: the
// neighbouring cars sit either side, dimmed and scaled back, the arrows ride on
// the photographs instead of above them, and a counter says where you are. It
// still advances itself, pauses on hover/focus and while the tab is hidden, can
// be driven by arrows, dots or a tap on a side car, and falls back to one still
// frame on an empty catalogue or with reduced motion.
function HeroStage({ cars, currency, convert, loading, onOpen }) {
  const slides = useMemo(() => cars.filter(c => photosOf(c).length).slice(0, 6), [cars]);
  const [at, setAt] = useState(0);
  const [paused, setPaused] = useState(false);
  const stageRef = useRef(null);
  const count = slides.length;
  // 2026-12-12: the inventory hero can be dragged and driven by the keyboard
  // (main.jsx dragDown/dragUp, and the arrows listen on the stage). This stage
  // only had arrows and dots, so a phone — where the header *is* the first
  // thing a buyer meets — could not swipe it. Same interaction as inventory.
  const dragRef = useRef(null);
  const swipedRef = useRef(false);
  const active = count ? slides[Math.min(at, count - 1)] : null;
  const step = by => setAt(i => (i + by + count) % count);
  const onPointerDown = e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    dragRef.current = { x: e.clientX };
  };
  const onPointerUp = e => {
    const start = dragRef.current;
    dragRef.current = null;
    if (!start) return;
    const dx = e.clientX - start.x;
    if (Math.abs(dx) > 40) { swipedRef.current = true; step(dx < 0 ? 1 : -1); }
  };
  // A real drag must never also open the car underneath it.
  const onClickCapture = e => {
    if (!swipedRef.current) return;
    swipedRef.current = false;
    e.preventDefault();
    e.stopPropagation();
  };
  const onKeyDown = e => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  };

  useEffect(() => { if (at > count - 1) setAt(0); }, [count, at]);

  // 2026-12-13 (owner: "the slides are not as smooth as the inventory ones"):
  // the inventory stage advances ONLY while it is on screen — observeVisibleCarousel,
  // the same helper the home stock rail uses. This one kept a plain setInterval,
  // so every 5.2 seconds it re-rendered six slides and their captions while the
  // buyer was scrolling the catalogue two screens below, which is work done in
  // the middle of somebody else's animation. Same gate as inventory now: timer
  // runs while the stage is visible, stops when it leaves, and never runs at all
  // for a reduced-motion visitor.
  useEffect(() => {
    if (count < 2 || paused) return undefined;
    let reduced = false;
    try { reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false; } catch { reduced = false; }
    if (reduced) return undefined;
    return observeVisibleCarousel(stageRef.current, () => {
      const hidden = typeof document !== 'undefined' && document.visibilityState === 'hidden';
      if (hidden) return;
      setAt(i => (i + 1) % count);
    }, { every: 5200 });
  }, [count, paused]);

  if (loading) {
    return <div className="lhd-stage is-loading" aria-hidden="true"><span className="lhd-stage-skeleton" /></div>;
  }
  if (!active) {
    return (
      <div className="lhd-stage is-empty">
        <div className="lhd-stage-empty">
          <CarFront size={30} />
          <b>New stock lands weekly</b>
          <span>Tell the desk the model, budget and port and we source it from our China network.</span>
        </div>
      </div>
    );
  }
  return (
    <div
      ref={stageRef}
      className={'lhd-stage' + (count > 1 ? ' is-draggable' : '')}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={() => { dragRef.current = null; }}
      onClickCapture={onClickCapture}
      onKeyDown={onKeyDown}
      role="group"
      aria-roledescription="carousel"
      aria-label={`${count} China cars in stock`}
      style={{ touchAction: 'pan-y' }}
    >
      {slides.map((car, i) => {
        let off = (i - at + count) % count;
        if (off > count / 2) off -= count;
        const far = Math.abs(off);
        return (
          /* A real link, like the inventory hero's slides (.hero-slide): the
             href is the car's own URL, so Ctrl/Cmd-click, middle-click and
             "open in new tab" work — and a target=_blank is never needed
             (2026-12-13, owner: "ctrl click does not open in a new tab"). */
          <a
            key={car.ref}
            href={lhdHref(car.ref)}
            className={'lhd-slide' + (off === 0 ? ' active' : '')}
            style={{
              // 26% (not 52%): the slides are 430px wide inside a narrower
              // column now, so a shorter throw keeps the peeking neighbour
              // inside the hero's column gap instead of over the headline.
              transform: `translateX(${off * 26}%) scale(${Math.max(1 - far * 0.15, 0.55)})`,
              opacity: far > 1 ? 0 : 1 - far * 0.22,
              zIndex: 10 - far,
              '--slide-dim': far ? Math.min(far * 0.3, 0.55) : 0,
              pointerEvents: far > 1 ? 'none' : 'auto',
              transition: far > 1 ? 'none' : undefined,
              // A slide that cannot be seen must not keep a compositor layer
              // alive; the ones that can are promoted up front, as inventory's
              // are (2026-12-12).
              willChange: far > 1 ? 'auto' : 'transform, opacity'
            }}
            onClick={e => {
              if (modifiedClick(e)) return;            // the browser's own tab
              e.preventDefault();
              if (off === 0) onOpen(car); else setAt(i);
            }}
            tabIndex={far > 1 ? -1 : 0}
            aria-hidden={far > 1 || undefined}
            aria-label={off === 0 ? `Open ${nameOf(car)}` : `Show ${nameOf(car)}`}
          >
            <img
              src={photosOf(car)[0]}
              alt={off === 0 ? nameOf(car) : ''}
              width="820" height="550"
              /* The neighbours peek during the first transition, so the two
                 slides either side of the active one load eagerly — a slide
                 that arrives as an empty card is the other reason the China
                 header felt less smooth than inventory's (2026-12-12). */
              loading={far <= 1 ? 'eager' : 'lazy'}
              fetchPriority={off === 0 ? 'high' : far <= 1 ? 'auto' : 'low'}
              decoding="async"
              draggable="false"
            />
            <span className="lhd-slide-cap">
              <span className="lhd-stage-ref">{car.ref}</span>
              <strong>{nameOf(car)}</strong>
              <span className="lhd-stage-facts">
                {car.year ? `${car.year} · ` : ''}{kmText(car.km)}{car.fuel ? ` · ${car.fuel}` : ''}
              </span>
              <span className="lhd-stage-price">
                {usd(car.price_usd, currency, convert)} <small>{priceNote(car.price_usd, currency)}</small>
              </span>
            </span>
          </a>
        );
      })}
      {count > 1 && (
        <>
          <button className="lhd-stage-arrow prev" onClick={() => step(-1)} type="button" aria-label="Previous car"><ChevronLeft size={18} /></button>
          <button className="lhd-stage-arrow next" onClick={() => step(1)} type="button" aria-label="Next car"><ChevronRight size={18} /></button>
        </>
      )}
      <span className="lhd-stage-count" aria-hidden="true">{at + 1}/{count} · LHD stock</span>
      {count > 1 && (
        <div className="lhd-stage-dots" role="tablist" aria-label="Cars in stock">
          {slides.map((car, i) => (
            <button
              key={car.ref}
              role="tab"
              aria-selected={i === at}
              aria-label={nameOf(car)}
              className={i === at ? 'on' : ''}
              onClick={() => setAt(i)}
              type="button"
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Catalogue card — the inventory card, with LHD's own facts
// ---------------------------------------------------------------------------
function LhdCard({ car, onOpen, onOffer, onCompare, inCompare, saved, onSave, currency, convert, waNumber, layout }) {
  const { t } = useLang();
  const photos = photosOf(car);
  const waMsg = `Hello AR7, I'm interested in the ${car.year ? car.year + ' ' : ''}${nameOf(car)} (ref ${car.ref}) — left-hand drive, China stock. Please send the FOB quotation.`;
  return (
    <a
      className={'car-card page-car lhd-card' + (inCompare ? ' comparing' : '')}
      href={lhdHref(car.ref)}
      /* Ctrl/Cmd/Shift/middle-click keeps the browser's own behaviour: the href
         is the car's URL and /left-hand-drive?ref=… renders that car, so a new
         tab opens on the right page (2026-12-13). */
      onClick={e => { if (modifiedClick(e)) return; e.preventDefault(); onOpen(car); }}
    >
      <div className="car-image">
        {photos[0]
          ? <img loading={layout === 'list' ? 'eager' : 'lazy'} decoding="async" width="820" height="550" src={photos[0]} alt={nameOf(car)} />
          : <span className="lhd-noimg"><CarFront size={26} /> photographs on request</span>}
        <span className="status">LHD · China stock</span>
        {photos.length > 1 && <span className="lhd-photo-count"><Images size={12} /> {photos.length}</span>}
        <span className="lhd-fav">
          <button
            className={saved ? 'on' : ''}
            onClick={e => { e.preventDefault(); e.stopPropagation(); onSave(car.ref); }}
            type="button"
            aria-pressed={saved}
            aria-label={saved ? `Remove ${nameOf(car)} from saved cars` : `Save ${nameOf(car)}`}
            title={saved ? 'Remove from saved cars' : 'Save this car'}
          >
            <Sparkles size={15} />
          </button>
        </span>
      </div>
      <div className="car-info">
        <div className="car-head">
          <div className="car-head-txt">
            <span className="make">{car.brand || 'LHD'}</span>
            <h3>{car.model || nameOf(car)}</h3>
          </div>
          <span className="lhd-ref-chip">{car.ref}</span>
        </div>
        <div className="specs">
          <span><CalendarDays size={13} /> {car.year || '—'}</span>
          <span><Gauge size={13} /> {kmText(car.km)}</span>
          <span><Fuel size={13} /> {car.fuel || '—'}</span>
          {car.transmission && <span>{car.transmission}</span>}
        </div>
        <div className="car-bottom">
          <div>
            <small>{priceNote(car.price_usd, currency)}</small>
            <strong className="lhd-price-strong">{usd(car.price_usd, currency, convert)}</strong>
          </div>
          <InspectionBadge compact className="lhd-inspection" />
          {car.body && <span className="lhd-body-chip">{car.body}</span>}
        </div>
        <div className="card-actions">
          {/* 2026-12-12 (owner: "the car cards ... format is not the same
              ... china cars ... should follow the same"): the inventory and
              Japan cards open with WhatsApp, then Make offer, then the Compare
              chip. China cars now do exactly that — the photo, the title and
              the card itself still open the car page. */}
          <button
            type="button"
            className="card-wa"
            onClick={e => {
              e.preventDefault(); e.stopPropagation();
              if (waNumber) window.open(waLink(waNumber, waMsg), '_blank', 'noopener');
              else onOpen(car);
            }}
          >
            <WhatsAppIcon size={14} /> WhatsApp
          </button>
          <button
            type="button"
            className="card-offer"
            aria-haspopup="dialog"
            aria-label={`Make an offer on the ${car.year ? car.year + ' ' : ''}${nameOf(car)}`}
            onClick={e => {
              e.preventDefault(); e.stopPropagation();
              if (onOffer) onOffer({ kind: 'lhd-offer', vehicle_interest: `${nameOf(car)} (${car.ref})`, stock_ref: car.ref });
              else onOpen(car);
            }}
          >
            <BadgePercent size={14} /> {t('lhd.offer')}
          </button>
          <button
            type="button"
            className={'cmp-chip' + (inCompare ? ' on' : '')}
            aria-pressed={!!inCompare}
            onClick={e => { e.preventDefault(); e.stopPropagation(); onCompare(car.ref); }}
          >
            <Scale size={13} /> {inCompare ? t('lhd.added') : t('lhd.compare')}
          </button>
        </div>
        <div className="loc"><MapPin size={12} /> {t('lhd.chinaToPort')}</div>
      </div>
    </a>
  );
}

// ---------------------------------------------------------------------------
// Landed-cost estimator
// ---------------------------------------------------------------------------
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

// ---------------------------------------------------------------------------
// Car page — the inventory detail page's exact grammar
// ---------------------------------------------------------------------------
function LhdDetail({ car, cars, onBack, onOpen, onNavigate, onEnquire, onChat, settings, onOffer, waNumber, currency, convert, saved, onSave, onCompare, compare }) {
  const { t } = useLang();
  const [active, setActive] = useState(0);
  const [zoom, setZoom] = useState(false);
  const photos = car ? photosOf(car) : [];
  const index = car ? cars.findIndex(c => c.ref === car.ref) : -1;
  const prev = index > 0 ? cars[index - 1] : null;
  const next = index >= 0 && index < cars.length - 1 ? cars[index + 1] : null;
  // Same share behaviour as the Japan and machinery pages: the phone's sheet
  // where there is one, a copied message everywhere else.
  const { note: shareNote, share } = useShareAction();

  useEffect(() => { setActive(0); setZoom(false); }, [car?.ref]);


  if (!car) return null;
  const isSaved = saved.includes(car.ref);
  const inCompare = compare.includes(car.ref);
  const specs = [
    { icon: CalendarDays, label: 'Model year', value: car.year || '—' },
    { icon: Gauge, label: 'Mileage', value: kmText(car.km) },
    { icon: Fuel, label: 'Fuel', value: car.fuel || '—' },
    { icon: CarFront, label: 'Body', value: car.body || '—' },
    { icon: BadgeCheck, label: 'Steering', value: 'Left-hand drive' },
    { icon: Ship, label: 'Export port', value: 'China, export ready' }
  ];
  if (car.transmission) specs.push({ icon: Settings2, label: 'Transmission', value: car.transmission });
  if (car.engine) specs.push({ icon: Gauge, label: 'Engine', value: car.engine });

  return (
    <section className="inner-page detail-page lhd-page lhd-detail">
      <div className="shell">
        <div className="detail-topbar">
          <button className="back-btn" onClick={onBack} type="button"><ChevronLeft /><span>{t('lhd.backToStock')}</span></button>
          <nav className="detail-vehicle-nav" aria-label="Browse LHD stock">
            <button type="button" aria-label="Previous car" disabled={!prev} onClick={() => onOpen(prev)}><ChevronLeft /><span className="nav-word">Previous car</span></button>
            <span><b>{index + 1}</b> of {cars.length} <small>LHD cars</small></span>
            <button type="button" aria-label="Next car" disabled={!next} onClick={() => onOpen(next)}><span className="nav-word">Next car</span><ChevronRight /></button>
          </nav>
        </div>

        <div className="detail-grid">
          <div className="detail-gallery">
            <div className="detail-main-image">
              {photos[active]
                ? <img
                    src={photos[active]}
                    alt={`${nameOf(car)} — photo ${active + 1}`}
                    width="620"
                    height="400"
                    loading="eager"
                    decoding="async"
                    fetchPriority="high"
                    onClick={() => setZoom(true)}
                  />
                : <span className="lhd-noimg big"><Camera size={30} /> photographs on request</span>}
            </div>
            <div className="detail-gallery-toolbar">
              {photos.length > 1 && (
                <>
                  <button className="gallery-arrow prev" onClick={() => setActive(i => (i - 1 + photos.length) % photos.length)} aria-label="Previous photo" type="button"><ChevronLeft /></button>
                  <span className="gallery-count" aria-live="polite"><b>{active + 1}</b><i>/</i>{photos.length}</span>
                  <button className="gallery-arrow next" onClick={() => setActive(i => (i + 1) % photos.length)} aria-label="Next photo" type="button"><ChevronRight /></button>
                </>
              )}
              <button className="gallery-expand" onClick={() => setZoom(true)} type="button" disabled={!photos.length}><Maximize2 /> {t('lhd.enlarge')}</button>
            </div>
            {photos.length > 1 && (
              <div className="detail-thumbs">
                {photos.map((src, i) => (
                  <button
                    key={src + i}
                    className={i === active ? 'active' : ''}
                    aria-current={i === active ? 'true' : undefined}
                    onClick={() => setActive(i)}
                    type="button"
                  >
                    <img src={src} alt={`${nameOf(car)} photo ${i + 1}`} loading="lazy" decoding="async" />
                    <small>{i === 0 ? 'Main' : 'View ' + (i + 1)}</small>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="detail-info">
            <div className="kicker detail-eyebrow">
              <span className="eyebrow-dot" aria-hidden="true" />
              Left-hand-drive stock
              <span className="stock-ref">{car.ref}</span>
            </div>
            <h1>
              <span className="detail-make">{car.brand || ''}</span>
              <em className="detail-model">{car.model || nameOf(car)}</em>
            </h1>
            <div className="detail-price">
              <small>{priceNote(car.price_usd, currency)}</small>
              <b>{usd(car.price_usd, currency, convert)}</b>
            </div>
            <div className="detail-specs">
              {specs.map(s => (
                <span key={s.label}>
                  <s.icon />
                  <b>{s.value}</b>
                  <small>{s.label}</small>
                </span>
              ))}
            </div>
            <VehicleActions
              car={{
                year: car.year,
                make: car.brand,
                model: car.model || nameOf(car),
                // The share text quotes the price the page prints, in the
                // visitor's chosen currency, exactly like the Japan page does.
                price: car.price_usd ? `${usd(car.price_usd, currency, convert)} FOB` : ''
              }}
              stockRef={car.ref}
              settings={settings || {}}
              saved={isSaved}
              shareNote={shareNote}
              onOffer={onOffer ? () => onOffer({ kind: 'lhd', vehicle_interest: `${nameOf(car)} (${car.ref})`, stock_ref: car.ref }) : null}
              onEnquire={() => onEnquire(car)}
              onChat={onChat}
              onToggleSave={() => onSave(car.ref)}
              onShare={() => share({
                title: `${nameOf(car)} — ${car.ref}`,
                text: `${nameOf(car)}${car.year ? ` (${car.year})` : ''} — stock ${car.ref}${car.price_usd ? ` · ${usd(car.price_usd, currency, convert)} FOB` : ''}. Left-hand drive from China by AR7 Traders.`,
                url: typeof location !== 'undefined' ? location.origin + lhdHref(car.ref) : ''
              })}
            />
            {/* Compare is LHD's own tool, so it keeps its own row rather than
                being squeezed into the shared three-row stack. */}
            <div className="detail-actions-row lhd-compare-row">
              <button className={'ghost-btn' + (inCompare ? ' on' : '')} onClick={() => onCompare(car.ref)} type="button" aria-pressed={inCompare}>
                <Scale /> {inCompare ? 'In compare' : 'Add to compare'}
              </button>
            </div>
            <ul className="lhd-assurances">
              <li><Check size={14} /> Third-party inspection available before payment</li>
              <li><Ship size={14} /> RoRo or container from a China port, export documents included</li>
              <li><BadgeCheck size={14} /> Specification re-checked before the written quotation</li>
            </ul>
            {/* The Japan page's condition & documentation box (2026-12-12: the
                China cars page was missing the options the Japan page offers). */}
            <div className="sheet-box">
              <ClipboardCheck />
              <div>
                <b>Condition &amp; documentation</b>
                <p>Ask the China desk for this car&rsquo;s inspection report, export documents and walkaround before you commit — the full picture is sent before any payment.</p>
              </div>
            </div>
          </div>
        </div>

        <FreightPanel car={car} currency={currency} convert={convert} />

        <BuyerGuide lane="china" car={car} navigate={onNavigate} />

        {/* Sticky phone bar, the car pages' own element. */}
        <div className="detail-mobile-cta" role="group" aria-label={`Enquire about the ${nameOf(car)}`}>
          <div className="dmc-price">
            <small>{priceNote(car.price_usd, currency)}</small>
            <b>{usd(car.price_usd, currency, convert)}</b>
          </div>
          <button className="dmc-cta" type="button" aria-haspopup="dialog" onClick={() => onEnquire(car)}>Request a quote</button>
          {waNumber ? (
            <a className="dmc-enquire" href={waLink(waNumber, `Hello AR7, I am interested in ${car.ref} — ${nameOf(car)} (LHD). Please send the FOB quotation and photos.`)} target="_blank" rel="noreferrer">WhatsApp</a>
          ) : (
            <button className="dmc-enquire" type="button" onClick={() => onEnquire(car)}>{t('lhd.enquire')}</button>
          )}
        </div>

        {zoom && photos[active] && (
          <PhotoViewer
            photos={photos}
            index={active}
            onIndex={setActive}
            onClose={() => setZoom(false)}
            title={nameOf(car)}
            meta={car.ref}
            label="car photograph"
          />
        )}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------
// Compare
// ---------------------------------------------------------------------------
// The rows the China cars lane compares on. The frame, the Remove buttons and
// the quotation CTA come from src/compare-tray.jsx; only these seven lines are
// this lane's own. Price is the FOB figure the card states, in the currency the
// visitor chose.
function lhdCompareRows(currency, convert) {
  return [
    ['Price (FOB)', c => usd(c.price_usd, currency, convert)],
    ['Year', c => c.year || '—'],
    ['Mileage', c => kmText(c.km)],
    ['Fuel', c => c.fuel || '—'],
    ['Body', c => c.body || '—'],
    ['Transmission', c => c.transmission || '—'],
    ['Engine', c => c.engine || '—'],
    ['Steering', () => 'Left-hand drive']
  ];
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------
export function LhdPage({ navigate, initialRef = null, openAuction, openChat }) {
  const { t } = useLang();
  const [state, setState] = useState({ loading: true, cars: [] });
  const [query, setQuery] = useState('');
  const [body, setBody] = useState('all');
  const [fuel, setFuel] = useState('all');
  const [budget, setBudget] = useState('all');
  const [yearFrom, setYearFrom] = useState('all');
  // Newest listed first, exactly as the all-inventory page opens (owner,
  // 2026-12-12). Price-ascending used to be the default here, which put a
  // 2019 unit that had just arrived below a 2024 car listed last year.
  const [sort, setSort] = useState('Newest listed');
  const [perPage, setPerPage] = useState(() => readPerPage('ar7-lhd-pp'));
  const [pageNo, setPageNo] = useState(1);
  const [layout, setLayout] = useState('grid');
  // Which car is open is a ROUTE (shell state, parsed from ?ref=), owned by the
  // shell and handed down. The local copy lets a click open the page instantly
  // — it is reconciled with the route below, so the header's "China cars" link
  // (which clears the ref) really does bring the list back.
  const [openRef, setOpenRef] = useState(() => initialRef || null);
  const routedRef = useRef(initialRef || null);
  const [compare, setCompare] = useState([]);
  // The modal is a boolean, not a string: it is a portal, so nothing about it
  // may depend on where the page scrolls.
  const [showCmp, setShowCmp] = useState(false);
  const [saved, setSaved] = useState(readSaved);
  const [onlySaved, setOnlySaved] = useState(false);
  const [faqOpen, setFaqOpen] = useState(0);
  const detailRef = useRef(null);
  const settings = useSettings() || {};
  const customer = useCustomerSession();
  // 2026-12-12 (owner screenshot: JPY selected, "$1,294,250" shown): the
  // currency context exposes the chosen code as `display`, never `currency`.
  // Destructuring a missing key left Intl defaulting to USD, so a figure
  // converted into yen wore a dollar sign. Bind the real code.
  const { display: currency, convert } = useCurrency();
  const waNumber = settings.whatsapp || settings.whatsapp_number || settings.phone;

  useEffect(() => {
    let live = true;
    loadLhdCars().then(next => { if (live) setState({ loading: false, ...next }); });
    return () => { live = false; };
  }, []);

  // The shell owns the URL: Back/Forward, a shared link and the header links all
  // arrive here as a new `initialRef`. Follow it — but only when it actually
  // changed, so the page's own click (which set the route itself) is not
  // immediately undone by a stale prop.
  useEffect(() => {
    const next = initialRef || null;
    if (next === routedRef.current) return;
    routedRef.current = next;
    setOpenRef(next);
  }, [initialRef]);

  useEffect(() => {
    if (openRef && detailRef.current) detailRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [openRef]);

  const toggleSave = useCallback(ref => {
    setSaved(prev => {
      const next = prev.includes(ref) ? prev.filter(r => r !== ref) : [...prev, ref];
      writeSaved(next);
      return next;
    });
  }, []);

  // The cap and the refusal message live in src/compare-tray.jsx, so all three
  // lanes answer a fifth pick the same way: the tray says four is the most.
  const toggleCompare = useCallback(ref => {
    setCompare(prev => applyCompare(prev, ref, COMPARE_MAX).list);
  }, []);
  const clearCompare = useCallback(() => { setCompare([]); setShowCmp(false); }, []);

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
    const list = filtered.slice();
    const price = c => { const n = Number(c.price_usd); return Number.isFinite(n) && n > 0 ? n : Infinity; };
    const km = c => { const n = Number(c.km); return Number.isFinite(n) && n > 0 ? n : Infinity; };
    const year = c => Number(c.year) || 0;
    switch (sort) {
      // The same nine choices as the all-inventory sort, in the same order and
      // with the same meaning — "Newest listed" is a listing date, never a
      // model year (src/listing-order.js explains why that distinction matters).
      case 'Newest listed':
      case 'Newest first': return list.sort(compareNewestListed);
      case 'Oldest listed': return list.sort(compareOldestListed);
      case 'Price: high to low': return list.sort((a, b) => price(b) - price(a));
      case 'Mileage: low to high': return list.sort((a, b) => km(a) - km(b));
      case 'Mileage: high to low': return list.sort((a, b) => km(b) - km(a));
      case 'Year: newest first':
      case 'year_desc': return list.sort((a, b) => year(b) - year(a));
      case 'Year: oldest first': return list.sort((a, b) => year(a) - year(b));
      case 'Price: low to high':
      case 'price_asc':
      default: return list.sort((a, b) => {
        if (price(a) !== price(b)) return price(a) - price(b);
        return compareNewestListed(a, b);
      });
    }
  }, [filtered, sort]);

  // Pagination, the inventory's own rules: the chooser persists, changing a
  // filter or the sort returns to page one, and an emptied shelf never leaves
  // the visitor on page four of one.
  const paged = useMemo(() => pageSlice(cars, pageNo, perPage), [cars, pageNo, perPage]);
  const pageCars = paged.items;
  useEffect(() => { setPageNo(1); }, [query, body, fuel, budget, yearFrom, onlySaved, sort, perPage]);
  const setPp = v => { setPerPage(v); writePerPage('ar7-lhd-pp', v); };
  const goPage = v => {
    setPageNo(v);
    try { document.getElementById('lhd-stock')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* no DOM */ }
  };

  // The header stage shows the newest LISTED cars, in listing order, whatever
  // the catalogue below is currently filtered or sorted to — the same rule the
  // grid opens with (2026-12-12).
  const heroCars = useMemo(() => state.cars.slice().sort(compareNewestListed), [state.cars]);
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

  // 2026-12-12 (owner: "i cant go to car details page upon clicking on the
  // car"): cards hand `go()` the whole car, hero/compare hand it a ref, and
  // the old code stored whatever it got as the open ref — an object never
  // matched a car, so clicking a card did nothing. Accept both shapes.
  const go = input => {
    const next = input && typeof input === 'object' ? (input.ref || null) : (input || null);
    routedRef.current = next;
    setOpenRef(next);
    // The address bar is written by the shell, not behind its back: `?ref=` is
    // route state now (routing.js), so Back/Forward, a reload and the "China
    // cars" link in the header all agree about which screen this is.
    if (navigate) navigate('lhd', { lhdRef: next, scroll: false });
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

  if (openCar) {
    return (
      <div ref={detailRef}>
        <LhdDetail
          car={openCar}
          cars={cars.length ? cars : state.cars}
          currency={currency}
          convert={convert}
          waNumber={waNumber}
          settings={settings || {}}
          onChat={openChat}
          onOffer={openAuction}
          saved={saved}
          onSave={toggleSave}
          onBack={() => go(null)}
          onNavigate={navigate}
          onEnquire={enquire}
          onOpen={c => c && go(c.ref)}
          onCompare={toggleCompare}
          compare={compare}
        />
        {related.length > 0 && (
          <section className="lhd-related lhd-related-under">
            <div className="shell">
              <h2>Other LHD stock near this price</h2>
              <div className="car-grid full-grid">
                {related.map(r => (
                  <a key={r.ref} className="car-card page-car" href={lhdHref(r.ref)} onClick={e => { if (modifiedClick(e)) return; e.preventDefault(); go(r.ref); }}>
                    <div className="car-image">
                      {photosOf(r)[0]
                        ? <img src={photosOf(r)[0]} alt={nameOf(r)} loading="lazy" decoding="async" width="820" height="550" />
                        : <span className="lhd-noimg"><CarFront size={24} /> no photo</span>}
                    </div>
                    <div className="car-info">
                      <div className="car-head"><div className="car-head-txt"><span className="make">{r.brand || 'LHD'}</span><h3>{r.model || nameOf(r)}</h3></div></div>
                      <div className="specs">
                        <span><CalendarDays size={13} /> {r.year || '—'}</span>
                        <span><Gauge size={13} /> {kmText(r.km)}</span>
                      </div>
                      <div className="car-bottom"><div><small>{priceNote(r.price_usd, currency)}</small><strong className="lhd-price-strong">{usd(r.price_usd, currency, convert)}</strong></div></div>
                    </div>
                  </a>
                ))}
              </div>
            </div>
          </section>
        )}
      </div>
    );
  }

  return (
    <main className="lhd-page">
      <header className="lhd-hero">
        <div className="shell lhd-hero-grid">
          <div className="lhd-hero-copy">
            {/* 2026-12-12 (owner): the Inventory menu names this category "China cars",
               so the page it opens says the same thing. The headline keeps the
               spelled-out left-hand-drive wording for search. */}
            <p className="lhd-kicker"><span className="live-dot" aria-hidden="true" /> {t('lhd.kicker')}</p>
            <h1>{t('lhd.h1a')}<br />{t('lhd.h1b')}</h1>
            <p className="lhd-hero-lede">{t('lhd.lede')}</p>
            <div className="lhd-hero-actions">
              <a className="primary" href="#lhd-stock"><CarFront size={16} /> {t('lhd.browse')}</a>
              <button className="ghost-btn" onClick={() => openAuction?.({ kind: 'lhd', source: 'lhd-hero' })} type="button">
                <MessageCircle size={16} /> {t('lhd.source')}
              </button>
            </div>
            <dl className="lhd-hero-stats">
              <div><dt>{t('lhd.stock')}</dt><dd>{state.loading ? '—' : state.cars.length}</dd></div>
              <div><dt>{t('lhd.fromFob')}</dt><dd>{cheapest ? usd(cheapest, currency, convert) : '—'}</dd></div>
              <div><dt>{t('lhd.newestYear')}</dt><dd>{newest || '—'}</dd></div>
            </dl>
          </div>
          <HeroStage
            cars={heroCars}
            currency={currency}
            convert={convert}
            loading={state.loading}
            onOpen={ref => go(ref)}
          />
        </div>
      </header>

      <section className="shell lhd-catalogue" id="lhd-stock">
        <div className="lhd-toolbar" aria-label="Filter LHD stock">
          <label className="lhd-search">
            <Search size={16} />
            <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('lhd.search')} aria-label="Search LHD stock" />
            {query && <button onClick={() => setQuery('')} type="button" aria-label="Clear search"><X size={14} /></button>}
          </label>
          <select value={body} onChange={e => setBody(e.target.value)} aria-label="Body type">
            {bodies.map(b => <option key={b} value={b}>{b === 'all' ? t('lhd.allBodies') : b}</option>)}
          </select>
          <select value={fuel} onChange={e => setFuel(e.target.value)} aria-label="Fuel">
            {fuels.map(f => <option key={f} value={f}>{f === 'all' ? 'All fuels' : f}</option>)}
          </select>
          <select value={budget} onChange={e => setBudget(e.target.value)} aria-label="Budget">
            <option value="all">{t('lhd.anyBudget')}</option>
            {budgets.map(b => (
              <option key={b.key} value={b.key}>
                {usd(b.lo, currency, convert)} – {usd(b.hi, currency, convert)}
              </option>
            ))}
          </select>
          <select value={yearFrom} onChange={e => setYearFrom(e.target.value)} aria-label="Model year from">
            <option value="all">{t('lhd.anyYear')}</option>
            {years.map(y => <option key={y} value={y}>{t('lhd.yearFrom', { y })}</option>)}
          </select>
          <button
            className={onlySaved ? 'lhd-saved-toggle on' : 'lhd-saved-toggle'}
            onClick={() => setOnlySaved(v => !v)}
            type="button"
            aria-pressed={onlySaved}
            title="Show only the cars you saved"
          >
            <Sparkles size={14} /> {t('lhd.saved')} {saved.length ? `(${saved.length})` : ''}
          </button>
        </div>

        <div className="results-line lhd-results">
          <span>{t('lhd.resultsLine', { shown: cars.length, total: state.cars.length })}{state.loading ? ' · loading…' : ''}</span>
          {sort === 'Newest listed' && cars.length > 0 && (
            <em className="sort-hint">{hasListingDates(cars) ? 'Newest listings first' : 'Newest additions first'}</em>
          )}
          {activeFilters.length > 0 && (
            <div className="lhd-active-filters">
              {activeFilters.map(f => (
                <button key={f.label} onClick={f.clear} type="button">{f.label} <X size={12} /></button>
              ))}
              <button className="lhd-clear-all" onClick={clearAll} type="button">{t('lhd.clearAll')}</button>
            </div>
          )}
          <div className="lhd-results-right">
            {/* 2026-12-12: the sort list is the all-inventory list. "Newest
                listed" leads because that is the default, and a hint beside the
                count says which order it actually produced — listing dates when
                the records carry them, reference order when they do not. */}
            <label className="lhd-sort">
              <span>{t('lhd.sort')}</span>
              <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort by">
                {/* The option VALUES are the sort keys the catalogue compares
                    against, so they stay English; only the label a buyer reads
                    is translated. */}
                <option value="Newest listed">{t('lhd.sortNewest')}</option>
                <option value="Oldest listed">{t('lhd.sortOldest')}</option>
                <option value="Price: low to high">{t('lhd.sortPriceLow')}</option>
                <option value="Price: high to low">{t('lhd.sortPriceHigh')}</option>
                <option value="Mileage: low to high">{t('lhd.sortKmL')}</option>
                <option value="Mileage: high to low">{t('lhd.sortKmH')}</option>
                <option value="Year: newest first">{t('lhd.sortYearNew')}</option>
                <option value="Year: oldest first">{t('lhd.sortYearOld')}</option>
              </select>
            </label>
            <label className="lhd-sort pp-select">
              <span>Show</span>
              <select value={perPage} onChange={e => setPp(Number(e.target.value))} aria-label="Cars per page">
                {PER_PAGE_CHOICES.map(v => <option key={v} value={v}>{v}</option>)}
              </select>
              <span className="pp-tail">per page{paged.total > 1 ? ` · page ${paged.page} of ${paged.total}` : ''}</span>
            </label>
            <div className="view-toggle" role="group" aria-label="Layout">
              <button type="button" aria-pressed={layout === 'grid'} aria-label="Grid view" onClick={() => setLayout('grid')}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="7" height="7" /><rect x="14" y="3" width="7" height="7" /><rect x="3" y="14" width="7" height="7" /><rect x="14" y="14" width="7" height="7" /></svg></button>
              <button type="button" aria-pressed={layout === 'list'} aria-label="List view" onClick={() => setLayout('list')}><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2"><path d="M4 6h16M4 12h16M4 18h16" /></svg></button>
            </div>
          </div>
        </div>

        <CompareTray
          items={compareCars}
          nameOf={nameOf}
          imageOf={c => c.image}
          onOpen={c => go(c.ref)}
          onClear={clearCompare}
          onCompare={() => setShowCmp(true)}
        />

        {showCmp && (
          <CompareModal
            items={compareCars}
            rows={lhdCompareRows(currency, convert)}
            kicker="CHINA CARS · COMPARE"
            title={`${compareCars.length} ${compareCars.length === 1 ? 'car' : 'cars'} side by side`}
            nameOf={nameOf}
            imageOf={c => c.image}
            onRemove={c => toggleCompare(c.ref)}
            onClose={() => setShowCmp(false)}
            onQuote={() => openAuction?.({
              kind: 'lhd',
              source: 'lhd-compare',
              refs: compareCars.map(c => c.ref),
              title: compareCars.map(nameOf).join(' · ')
            })}
          />
        )}

        {state.loading ? (
          <div className="car-grid full-grid" aria-label="Loading LHD stock">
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
            <h2>{state.cars.length ? t('lhd.noMatch') : t('lhd.emptyTitle')}</h2>
            <p>
              {state.cars.length
                ? 'Clear the search or choose another body type. The desk can also watch for the exact car you want.'
                : 'Tell the desk the model, budget and destination port and we will source it from our China network — usually within a week.'}
            </p>
            {typeof openAuction === 'function' && (
              <button className="primary" onClick={() => openAuction({ kind: 'lhd', source: 'lhd-empty' })} type="button">
                <MessageCircle size={16} /> Ask the desk to source one
              </button>
            )}
          </div>
        ) : (
          <div className={'car-grid full-grid' + (layout === 'list' ? ' list-view lhd-list' : '')}>
            {pageCars.map(car => (
              <LhdCard
                key={car.ref}
                car={car}
                layout={layout}
                onOpen={c => go(c.ref)}
                onOffer={openAuction}
                onCompare={toggleCompare}
                inCompare={compare.includes(car.ref)}
                saved={saved.includes(car.ref)}
                onSave={toggleSave}
                currency={currency}
                convert={convert}
                waNumber={waNumber}
              />
            ))}
          </div>
        )}
        {!state.loading && cars.length > 0 && (
          <Pager page={paged.page} total={paged.total} onGo={goPage} label="China cars pages" />
        )}
        {/* 2026-12-12 (owner: the machinery and China lanes should offer what the
            inventory does): filters that cannot be remembered are a dead end once
            the buyer leaves the page. The criteria carry `lane: 'lhd'`, so the
            nightly sweep matches them against the China catalogue and links each
            hit to its own car page; the desk copy goes to the address the site
            already publishes. */}
        {/* Rendered while the catalogue is still loading as well as after: the
            machinery bar does, and an alert affordance that appears only once
            stock has arrived is one a slow connection never sees. */}
        <SaveSearchBar
          lane="lhd"
          signedIn={!!customer.session}
          session={customer.session}
          criteria={lhdCriteria({
            body, fuel,
            priceMin: (budgets.find(b => b.key === budget) || {}).lo ?? null,
            priceMax: (budgets.find(b => b.key === budget) || {}).hi ?? null,
            yearMin: yearFrom === 'all' ? null : Number(yearFrom)
          })}
          matches={cars.length}
          navigate={navigate}
          openAuction={openAuction}
          fallbackInterest={[query.trim(), body !== 'all' ? body : '', fuel !== 'all' ? fuel : ''].filter(Boolean).join(' ') + ' — left-hand-drive stock alert'}
        />
      </section>

      <section className="lhd-steps">
        <div className="shell">
          <h2>From a China port to your driveway</h2>
          <ol className="lhd-steps-list">
            <li><strong>1 · Choose or brief</strong><span>Pick a car on this page, or tell the desk the model, budget and port.</span></li>
            <li><strong>2 · Quote in writing</strong><span>One FOB figure for the car, then freight and insurance for your lane.</span></li>
            <li><strong>3 · Inspect and pay</strong><span>Optional third-party inspection, photographs and video before the balance.</span></li>
            <li><strong>4 · Ship and clear</strong><span>Export documents from China, tracking to your port, help with customs.</span></li>
          </ol>
        </div>
      </section>

      <section className="lhd-notes">
        <div className="shell">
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
              <p>We re-host every photograph ourselves at full resolution. If a picture carries anyone else's watermark we do not list the car at all.</p>
            </article>
          </div>
        </div>
      </section>

      <section className="lhd-faq">
        <div className="shell">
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
        </div>
      </section>

      <section className="lhd-cta-band">
        <div className="shell">
          <div>
            <h2>Nothing here fits? We source to order.</h2>
            <p>Give the desk a model, a budget and a destination port. We quote from our China network, usually within a week.</p>
          </div>
          <div className="lhd-cta-band-actions">
            {typeof openAuction === 'function' && (
              <button className="primary" onClick={() => openAuction({ kind: 'lhd', source: 'lhd-band' })} type="button">
                <MessageCircle size={16} /> Ask the desk
              </button>
            )}
            {settings.phone && <a className="ghost-btn" href={telHref(settings.phone)}>Call the desk</a>}
          </div>
        </div>
      </section>
    </main>
  );
}

export default LhdPage;
