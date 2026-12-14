// Machinery & construction equipment page (loaded on demand from /machinery).
//
// The page is part of the car site's business: AR7 sources cars from Japanese
// auctions and heavy equipment from vetted Chinese suppliers. Everything on
// this page is presented as an enquiry catalogue — every price is labelled
// indicative FOB and confirmed by written quotation — and the main call to
// action is a quotation request through the site's own lead form.
//
// Each card opens a page of its own, /machinery/<type>/<REF>, exactly the way a
// car opens at /inventory/<ref>: a URL a buyer can send to a colleague, a title
// and a price a search engine can index, and a link the site's own sitemap can
// carry. The card's thumbnail strip stays on the card (it is a preview), but
// the photo and the "N photos" button both go to the page.
//
// A stock-specific discount (the CRM's "Price offers" panel or `npm run
// offer`) is applied here from src/offers.js: the card and detail page show
// the list price, reduced price and saving for this reference alone.
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {
  ArrowLeft, ArrowLeftRight, ArrowRight, BadgeCheck, BadgePercent, Bookmark, Camera, Check, ChevronLeft, ChevronRight, ClipboardCheck, Container, Gauge, Maximize2,
  Images, LayoutGrid, LayoutList, MapPin, MessageCircle, PackageCheck, Search, Settings2, Share2, Ship,
  ShieldCheck, Sparkles, Trash2, Truck, Wrench, X
} from 'lucide-react';
import {WhatsAppIcon} from './brand-icons.jsx';
import {useCurrency} from './currency.jsx';
import {useSettings, telHref, waLink} from './site-settings.js';
import {useLang} from './i18n.jsx';
import {
  MACHINES, MACHINE_TYPES, MACHINERY_NOTE, listPriceUSD, machineImages, machinesByType,
  machineByRef, machineHref, machineYear, machineHours, machineYearText,
  machineLoc, machineBrandLockup, machineShareMessage, machineUsdLabel
} from './machinery-data.js';
import { photoSrcSet, photoThumb } from './photo-srcset.js';
// One full-screen viewer for every catalogue (2026-12-12) — machinery keeps its
// behaviour, Japan cars adopt it.
import { PhotoViewer } from './photo-viewer.jsx';
import { useMachineryVersion } from './machinery-hydrate.jsx';
import {useStockDiscounts, stockDiscountFor, priceWithOffer, formatDate} from './offers.js';
import {compareNewestListed, compareOldestListed} from './listing-order.js';
import { InspectionBadge } from './inspection-badge.jsx';
// One compare rule for all three lanes (2026-12-13, §4.2 item 7): the cap and
// the refusal live in src/compare-tray.jsx, not copied into each catalogue.
import { COMPARE_MAX, toggleCompare as applyCompare } from './compare-tray.jsx';
import {useShareAction} from './share-action.js';
// Machinery stock alerts (2026-12-12). The bar is the inventory's own component;
// the session hook is in the always-loaded bundle, so the machinery chunk does
// not have to be handed one by <App>.
import {SaveSearchBar} from './save-search-bar.jsx';
import {useCustomerSession} from './customer-session.jsx';
import {machineryCriteria} from './machinery-search.js';
// 2026-12-12: the same pager and per-page choice the car catalogues use. Twelve
// machines fit on one page today; the machinery desk is the lane most likely to
// grow, and a catalogue that prints everything until it is unwieldy is how the
// China cars page got into trouble in the first place.
import {Pager, PER_PAGE_CHOICES, readPerPage, writePerPage, pageSlice} from './pager.jsx';
// The action stack and the shared photo viewer are the car detail page's own
// components (2026-12-12: "machinery detail pages also dont have all the
// function and options which are available in Japan car details page").
import {VehicleActions} from './vehicle-actions.jsx';
import {BuyerGuide} from './buyer-guide.jsx';
import {EXPORT_PORTS} from './export-ports.js';
import {MACHINERY_FAQS} from './seo.js';
import './pages.css';
import './machinery.css';
// The car detail pages' surfaces (condition & documentation box, the sticky
// phone action bar). 2026-12-12: machinery now wears the same ones.
import './detail-v2.css';
import './detail-responsive.css';

// The catalogue's FAQ block — rendered visibly on the hub and every type page,
// and mirrored in the FAQPage JSON-LD that src/seo.js emits for the same
// routes. One source of truth, so markup and copy cannot drift.
function MachineryFaq({start}){
 const faqs = MACHINERY_FAQS[String(start || '').toLowerCase()] || MACHINERY_FAQS.all;
 const label = start && start !== 'All' ? start : 'machinery';
 return <section className="mch-faq" aria-labelledby="mch-faq-title">
  <div className="kicker">COMMON QUESTIONS</div>
  <h2 id="mch-faq-title">{start && start !== 'All' ? start : 'Machinery export'}, answered.</h2>
  <div className="mch-faq-list">
   {faqs.map(([q, a]) => (
    <details key={q}>
     <summary>{q}</summary>
     <p>{a}</p>
    </details>
   ))}
  </div>
 </section>;
}

const TRUST = [
  [ClipboardCheck, 'Supplier vetting', 'Dealer and factory checks before a machine is offered to you.'],
  [Camera, 'Photo & video survey', 'Walkaround, hour-meter and cold-start video before payment.'],
  [Ship, 'Shipping arranged', 'Container, flat-rack, breakbulk or RoRo — quoted to your port.'],
  [PackageCheck, 'Spares & manuals', 'Parts sourcing and operator manuals after delivery.']
];

// One unique, keyword-shaped intro per catalogue page: /machinery/excavators
// must not read like the generic landing page.
const MACHINE_INTRO = {
  Excavators: 'Crawler excavators from 13 to 37 tonnes — Doosan, Sany, XCMG and Komatsu — sourced to order from vetted Chinese suppliers, inspected with photos and video, and shipped to your port as breakbulk, flat-rack or container cargo.',
  Loaders: 'Wheel loaders from 3 to 6 tonnes for aggregates, batching plants and bulk handling, sourced to order from vetted Chinese suppliers with inspection photos and shipping to your port.',
  Trucks: 'Tipper trucks and tractor heads from Shacman, Sinotruk and Howo — heavy haulage machines sourced to order from vetted Chinese suppliers, shipped breakbulk with export documents.',
  Cranes: 'Truck cranes and rough-terrain cranes from Zoomlion and XCMG, sourced to order from vetted Chinese suppliers with lifting certificates, inspection video and shipping to your port.',
  All: 'Excavators, wheel loaders, tippers and cranes sourced to order from vetted Chinese suppliers — inspected, photographed and shipped to your port with the paperwork handled.'
};

// `Number(null)` is 0, so the null test comes first: an unstated hour meter
// reads "hours on request", never "0 h" (2026-10-08, machineHours in
// src/machinery-data.js is the one place that decides).
const usageOf = m => {
  const h = machineHours(m);
  if (h == null) return m.type === 'Trucks' ? 'km on request' : 'hours on request';
  return m.type === 'Trucks' ? `${h.toLocaleString('en-US')} km` : `${h.toLocaleString('en-US')} h`;
};

/* --------------------------------------------------------------------------
   Compare
   Two or three machines, the numbers that decide the purchase, side by side.
   The base rows are the same on every unit; the specification rows are the
   union of the selected machines' own specs, in first-seen order, with an em
   dash where a unit does not state one. A blank is never invented: a machine
   with "hours on request" says exactly that.
   -------------------------------------------------------------------------- */
export function machineCompareRows(machines = [], fmt = v => String(v)) {
  const base = [
    ['Price (indicative FOB)', m => fmt(listPriceUSD(m))],
    ['Model year', m => (machineYear(m) == null ? 'Not stated' : String(machineYear(m)))],
    ['Usage', m => usageOf(m)],
    ['Type', m => m.type || '—'],
    ['Make', m => m.brand || '—'],
    ['Location', m => machineLoc(m)],
    ['Reference', m => m.ref]
  ];
  const labels = [];
  for (const m of machines) {
    for (const [label] of m.specs || []) {
      if (label && !labels.includes(label)) labels.push(label);
    }
  }
  const specRows = labels.map(label => [label, m => {
    const hit = (m.specs || []).find(([k]) => k === label);
    return hit ? hit[1] : '—';
  }]);
  return base.concat(specRows);
}

function MachineCompare({ machines, onRemove, onClear, onClose, onQuote, fmt }) {
  const rows = machineCompareRows(machines, fmt);
  const n = machines.length;
  const closeRef = useRef(null);
  // The reference implementation on the inventory page is a click-only modal.
  // For machinery it is a real dialog: Escape closes it, the page behind cannot
  // scroll while it is open, focus lands on Close and returns to whatever opened
  // it. A comparison a keyboard user cannot leave is a trap, not at tool.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;
    const restore = document.activeElement;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeRef.current?.focus?.({ preventScroll: true });
    const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); onClose(); } };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
      if (restore && typeof restore.focus === 'function') restore.focus({ preventScroll: true });
    };
  }, [onClose]);
  if (typeof document === 'undefined') return null;
  // Portalled from here, not from the page: `.inner-page` carries
  // content-visibility, which makes it the containing block for a fixed
  // descendant — the modal would be clipped inside the page instead of covering
  // the screen (scripts/overlay-portal.test.mjs exists for exactly this).
  return createPortal(
    <div className="cmp-backdrop" onClick={onClose}>
      <div className="cmp-modal mch-cmp-modal" onClick={e => e.stopPropagation()}
        role="dialog" aria-modal="true" aria-label={`Compare ${n} machine${n === 1 ? '' : 's'}`}>
        <div className="cmp-head">
          <div>
            <div className="kicker">COMPARE</div>
            <h2>{n} machine{n === 1 ? '' : 's'} side by side</h2>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close the comparison"><X/></button>
        </div>
        <div className="mch-cmp-scroll">
          <table className="mch-cmp-table">
            <thead>
              <tr>
                <th scope="col"><span className="sr-only">Specification</span></th>
                {machines.map(m => (
                  <th key={m.ref} scope="col">
                    {machineImages(m)[0]
                      ? <img loading="lazy" decoding="async" width="820" height="560" src={machineImages(m)[0]} alt={`${m.name} — ${m.ref}`}/>
                      : <span className="mch-cmp-nophoto">Photos on request</span>}
                    <b>{m.name}</b>
                    <button type="button" onClick={() => onRemove(m.ref)} aria-label={`Remove the ${m.name} from the comparison`}>
                      <Trash2 size={12}/> Remove
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([label, get]) => (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  {machines.map(m => <td key={m.ref + label}>{get(m)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mch-cmp-note">
          Indicative FOB, China port. Freight and CIF depend on the machine's dimensions and the sailing,
          so they are quoted per unit for your port — never guessed on a table.
        </p>
        <div className="cmp-cta">
          <button className="primary" type="button" onClick={() => {
            onQuote({
              kind: 'machinery',
              stock_ref: machines.map(m => m.ref).join(', '),
              vehicle_interest: `Quotation for ${n} machine${n === 1 ? '' : 's'}: ${machines.map(m => `${m.name} (${m.ref})`).join(', ')}`,
              message: `I would like a quotation for these ${n} machine${n === 1 ? '' : 's'}, including freight and CIF to my port: ${machines.map(m => `${m.name} (${m.ref})`).join(', ')}. `
            });
            onClose();
          }}>Request a quote for {n === 1 ? 'this machine' : `these ${n}`} <ArrowRight/></button>
          <button className="text-btn" type="button" onClick={onClear}><Trash2 size={13}/> Clear the comparison</button>
        </div>
      </div>
    </div>,
    document.body
  );
}

/* --------------------------------------------------------------------------
   Machine detail view — the whole walkaround, the full spec table and the
   reference number a buyer quotes when they enquire. This is where the extra
   photos earn their place: a buyer spending USD 40k wants to see the machine
   from more than one angle before they ask for a quotation.
   -------------------------------------------------------------------------- */
/**
 * One machine's own page. Same shape as a car's detail page on purpose: big
 * photograph, the facts in a table, the price with any live offer on it, the
 * reference number, and a way to ask about it. Nothing here claims the unit is
 * in stock — the wording says "sourced to order" everywhere a buyer might read
 * it as stock.
 */
/**
 * Saved machines, kept in the browser exactly like saved cars (no account
 * needed, nothing sent anywhere). Machinery had no Save action at all; the
 * Japan and China pages both have one, and the owner asked for the same
 * options everywhere.
 */
const SAVED_MACHINES_KEY = 'ar7-saved-machines';
const SAVED_MACHINES_EVENT = 'ar7:saved-machines';
const readSavedMachines = () => {
  try {
    const list = JSON.parse(localStorage.getItem(SAVED_MACHINES_KEY) || '[]');
    return Array.isArray(list) ? list.filter(x => typeof x === 'string') : [];
  } catch { return []; }
};
function useSavedMachines() {
  const [saved, setSaved] = useState(readSavedMachines);
  const toggle = ref => setSaved(prev => {
    const next = prev.includes(ref) ? prev.filter(x => x !== ref) : [...prev, ref];
    try { localStorage.setItem(SAVED_MACHINES_KEY, JSON.stringify(next)); } catch { /* private mode */ }
    // The catalogue and the machine page mount this hook separately; the event
    // keeps the "Saved" filter in step with a Save pressed on the detail page.
    try { window.dispatchEvent(new Event(SAVED_MACHINES_EVENT)); } catch { /* SSR */ }
    return next;
  });
  return [saved, toggle];
}

/** Read-only view of the saved list, so the catalogue can filter by it. */
function useSavedMachineRefs() {
  const [saved, setSaved] = useState(readSavedMachines);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const sync = () => setSaved(readSavedMachines());
    window.addEventListener(SAVED_MACHINES_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(SAVED_MACHINES_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return saved;
}

function MachineDetailPage({machine, navigate, onQuote, onChat, settings}) {
  const {fmt} = useCurrency();
  // Same share behaviour as the car pages (share-action.js): the phone's native
  // sheet, or a copied message everywhere else. The link draws the machinery
  // card (/api/og/m/<ref>), so a forwarded machine looks like the listing.
  const {note: shareNote, share} = useShareAction();
  const {t} = useLang();
  const discounts = useStockDiscounts();
  const offer = stockDiscountFor(discounts, 'machine', machine.ref);
  useMachineryVersion();
  const photos = machineImages(machine);
  const [shot, setShot] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [savedMachines, toggleSavedMachine] = useSavedMachines();
  const isSaved = savedMachines.includes(machine.ref);
  // The freight enquiry remembers the port the buyer picked on this page.
  const [port, setPort] = useState(EXPORT_PORTS[0]);
  const label = machine.type.endsWith('s') ? machine.type.slice(0, -1) : machine.type;
  const percent = offer?.percent || 0;
  const price = priceWithOffer(listPriceUSD(machine), percent);
  const related = MACHINES.filter(m => m.id !== machine.id && m.type === machine.type).slice(0, 3);
  const back = `/machinery/${machine.type.toLowerCase()}`;
  const shareMachine = () => share({
    title: `${machine.name} — ${machine.ref}`,
    // USD with the currency spelled out, exactly as the card writes it: a
    // forwarded machine must not say "$62,500" while its card says
    // "US$62,500" (or a converted figure the recipient cannot reproduce).
    text: machineShareMessage(machine, machineUsdLabel(machine)),
    url: location.origin + machineHref(machine)
  });
  const crumbLink = (href, onClickPath) => e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(onClickPath ?? href);
  };
  return <section className="inner-page machinery-page mch-detail-page detail-page">
    <div className="shell page-content">
      {/* The visible twin of the BreadcrumbList JSON-LD this page already
          publishes — a buyer always sees where they are and has a one-tap
          way back to the type catalogue or the whole desk. */}
      <nav className="mch-crumbs" aria-label="Breadcrumb">
        <a href="/machinery" onClick={crumbLink('/machinery')}>Machinery</a>
        <span aria-hidden="true">/</span>
        <a href={back} onClick={crumbLink(back)}>{machine.type}</a>
        <span aria-hidden="true">/</span>
        <b aria-current="page">{machine.ref}</b>
      </nav>
      <a className="back-btn" href={back} onClick={crumbLink(back)}>
        <ArrowLeft size={14}/> Back to {machine.type}
      </a>

      <div className="mch-detail">
        {/* 2026-12-12 (owner, third time of asking): "check the first 2 pictures
            they are correct way for the pictures and extra pictures to be seen
            and arranged ... machinery doesnt have that as you see in 3rd pic."
            The machine page had a bare photograph above a wrapping grid of
            fifteen tiny thumbnails — no arrows, no counter, no Enlarge — while
            the Japan and China car pages had the studio plate, a control row
            (back / 3 of 12 / forward, then Enlarge) and a single filmstrip that
            scrolls sideways once a listing has more than five photographs.
            Machinery now renders the same three rows with the same class names,
            so the arrangement, the styling and the keyboard behaviour are the
            car pages' own rather than a second implementation of them. */}
        <div className="mch-detail-gallery detail-gallery">
          {photos.length
            ? <div className="detail-main-image">
                <button className="mch-detail-shot" type="button" onClick={() => setZoom(true)}
                  aria-label={`Enlarge the ${machine.name} photograph`}>
                  <img width="900" height="600" src={photos[shot]} srcSet={photoSrcSet(photos[shot])} loading="eager" decoding="async" fetchPriority="high"
                    sizes="(max-width:650px) 100vw, (max-width:900px) 100vw, 46vw"
                    alt={`${machine.name} ${label.toLowerCase()} offered for export from China — ${machine.ref}, photo ${shot + 1} of ${photos.length}`}/>
                </button>
              </div>
            : <div className="mch-nophoto large">
                <Camera/>
                <b>Photos on request</b>
                <span>Photos and a walkaround video of this unit are sent by the desk before any payment. This is the one part of a listing we will not improvise.</span>
              </div>}
          {price.hasOffer && <span className="mch-offer-flag"><Sparkles size={13}/> {price.percent}% off{offer?.until ? ` · ends ${offer.until.slice(8, 10)}/${offer.until.slice(5, 7)}` : ''}</span>}
          <div className="detail-gallery-toolbar">
            {photos.length > 1 && (
              <>
                <button className="gallery-arrow prev" type="button" aria-label="Previous photograph"
                  onClick={() => setShot(i => (i - 1 + photos.length) % photos.length)}><ChevronLeft/></button>
                <span className="gallery-count" aria-live="polite"><b>{shot + 1}</b><i>/</i>{photos.length}</span>
                <button className="gallery-arrow next" type="button" aria-label="Next photograph"
                  onClick={() => setShot(i => (i + 1) % photos.length)}><ChevronRight/></button>
              </>
            )}
            {/* The car pages offer a 3D walkaround here. A machine has no 3D
                model, but the same slot is where a machinery buyer wants the one
                thing we promise and cannot pre-render: the video of this unit
                starting and working. It files the enquiry that asks for it. */}
            <button className="gallery-spin" type="button"
              onClick={() => onQuote({ kind: 'machinery', stock_ref: machine.ref,
                vehicle_interest: `${machine.name} (${machine.ref}) — walkaround video`,
                message: `Please send me the walkaround and cold-start video of the ${machine.name} (${machine.ref}). ` })}>
              <Camera/> Request walkaround video
            </button>
            <button className="gallery-expand" type="button" disabled={!photos.length}
              onClick={() => setZoom(true)}><Maximize2/> Enlarge</button>
          </div>
          {photos.length > 1 && (
            <div className="detail-thumbs">
              {photos.map((src, i) => (
                <button key={src + i} type="button" className={i === shot ? 'active' : ''}
                  aria-current={i === shot ? 'true' : undefined}
                  onClick={() => setShot(i)} aria-label={`Show photograph ${i + 1} of ${photos.length}`}>
                  <img loading="lazy" decoding="async" width="150" height="100" src={photoThumb(src)} alt=""/>
                  <small>{i === 0 ? 'Main' : 'View ' + (i + 1)}</small>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="mch-detail-info">
          <div className="kicker">{label.toUpperCase()} · {t('machinery.ref')} <b>{machine.ref}</b></div>
          <h1>{machine.name}</h1>
          <p className="mch-detail-summary">{machine.summary}</p>
          <div className="mch-detail-price">
            <small>{t('machinery.indicative')}</small>
            {price.hasOffer
              ? <div className="mch-price-row">
                  <s>{fmt(price.was)}</s>
                  <b>{fmt(price.now)}</b>
                  <span className="mch-save-chip">Save {fmt(price.saving)}</span>
                </div>
              : <b>{fmt(price.now)}</b>}
            {price.hasOffer && <em className="mch-offer-line">Individual stock discount{offer?.until ? ` — ends ${formatDate(offer.until)}` : ''}. Indicative FOB price; confirmed with your written quotation.</em>}
          </div>
          <div className="mch-detail-meta">
            <span><Gauge/> {machineYearText(machine)} · {usageOf(machine)}</span>
            <span><MapPin/> {machineLoc(machine)}</span>
            <span><PackageCheck/> Sourced to order</span>
          </div>
          <table className="mch-detail-specs">
            <tbody>
              {[[t('machinery.year'), machineYearText(machine)], [t('machinery.usage'), usageOf(machine)], [t('machinery.location'), machineLoc(machine)]]
                .concat(machine.specs)
                .map(([k, v]) => <tr key={k}><th>{k}</th><td>{v}</td></tr>)}
            </tbody>
          </table>
          {/* 2026-12-12 (owner): machinery had no CIF slot at all. Car freight is
              a range we can print; machine freight is not — it depends on the
              unit's dimensions, whether it needs a flat-rack or a container, and
              the sailing. So the slot exists and says "estimate on request", and
              the button files a real freight enquiry for the chosen port. */}
          <div className="mch-freight-card">
            <div className="mch-freight-head">
              <Ship/>
              <div>
                <b>Freight &amp; CIF — estimate on request</b>
                <p>The price above is FOB at the Chinese port. Freight, marine insurance and documents depend on this unit&rsquo;s dimensions and the sailing, so they are quoted in writing for your port — not printed as a guess.</p>
              </div>
            </div>
            <div className="mch-freight-actions">
              <label className="mch-freight-port">
                <span>Destination port</span>
                <select value={port} onChange={e => setPort(e.target.value)} aria-label="Destination port for the freight estimate">
                  {EXPORT_PORTS.map(p => <option key={p}>{p}</option>)}
                </select>
              </label>
              <button className="outline-btn" type="button" aria-haspopup="dialog"
                onClick={() => onQuote({
                  kind: 'machinery-freight',
                  vehicle_interest: `${machine.name} (${machine.ref}) — freight & CIF estimate to ${port}`,
                  message: `Please quote freight, insurance and documents for the ${machine.name} (ref ${machine.ref}) to ${port}. FOB is ${machineUsdLabel(machine)}.`,
                  stock_ref: machine.ref,
                  destination_port: port
                })}>
                Request a freight estimate <ArrowRight/>
              </button>
            </div>
          </div>
          <ul className="mch-detail-assurance">
            <li><ClipboardCheck/> Supplier vetted before the unit is offered — dealer and factory checks on file</li>
            <li><Camera/> Cold-start video, hour-meter close-up and full walkaround before you pay</li>
            <li><Ship/> Container, flat-rack or breakbulk freight quoted to your port</li>
            <li><Settings2/> Attachments and specifications can be changed to your requirement</li>
          </ul>
          {/* The same stack the Japan and China car pages use — Make an offer,
              Enquire now, WhatsApp, Chat Now, Save, Share — rather than a
              bespoke pair of pills and two icon-only buttons. */}
          <VehicleActions
            car={{
              // machine.name already carries the brand ("Doosan DX300LC-9C"),
              // so only the year is prepended — make stays empty and the
              // enquiry never reads "Doosan Doosan".
              year: machine.year,
              make: '',
              model: machine.name,
              price: machineUsdLabel(machine) ? `${machineUsdLabel(machine)} FOB` : ''
            }}
            stockRef={machine.ref}
            settings={settings || {}}
            saved={isSaved}
            shareNote={shareNote}
            onOffer={() => onQuote({ kind: 'machinery-offer', vehicle_interest: `${machine.name} (${machine.ref})`, stock_ref: machine.ref })}
            onEnquire={() => onQuote({ kind: 'machinery', vehicle_interest: `${machine.name} (${machine.ref})`, stock_ref: machine.ref })}
            onChat={onChat}
            onToggleSave={() => toggleSavedMachine(machine.ref)}
            onShare={shareMachine}
          />
          {/* The car pages' condition & documentation box, worded for a
              machine: what a buyer gets before any money moves. */}
          <div className="sheet-box">
            <ClipboardCheck/>
            <div>
              <b>Condition &amp; documentation</b>
              <p>Vetted-supplier record, hour-meter close-up, cold-start video and a full walkaround of this unit before you commit — ask the machinery desk for them and they are sent before any payment.</p>
            </div>
          </div>
          <p className="mch-detail-note">
            Photos show the unit offered, not a library shot. The quotation confirms the final price, the specification
            and freight to your port; nothing is payable before you have seen the walkaround video.
          </p>
        </div>
      </div>

      {/* Sticky phone bar (same element the car pages use): on a phone the
          enquiry pair follows the buyer down the page instead of sitting 900px
          above their thumb. */}
      <div className="detail-mobile-cta" role="group" aria-label={`Enquire about the ${machine.name}`}>
        <div className="dmc-price">
          <small>{t('machinery.indicative')}</small>
          <b>{fmt(price.now)}</b>
        </div>
        <button className="dmc-cta" type="button" aria-haspopup="dialog"
          onClick={() => onQuote({ kind: 'machinery-offer', vehicle_interest: `${machine.name} (${machine.ref})`, stock_ref: machine.ref })}>
          Make an offer
        </button>
        <button className="dmc-enquire" type="button" aria-haspopup="dialog"
          onClick={() => onQuote({ kind: 'machinery', vehicle_interest: `${machine.name} (${machine.ref})`, stock_ref: machine.ref })}>
          Enquire now
        </button>
      </div>

      <BuyerGuide lane="machinery" car={machine} navigate={navigate} />

      {related.length > 0 && (
        <div className="mch-related">
          <div className="kicker">MORE {machine.type.toUpperCase()}</div>
          <h2>Other {machine.type.toLowerCase()} we can quote</h2>
          <div className="mch-related-grid">
            {related.map(m => {
              const relatedDiscount = stockDiscountFor(discounts, 'machine', m.ref);
              const pct = relatedDiscount?.percent || 0;
              const p = priceWithOffer(listPriceUSD(m), pct);
              return <a key={m.id} className="mch-related-card" href={machineHref(m)}
                onClick={e => {
                  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                  e.preventDefault();
                  navigate(machineHref(m));
                }}>
                {machineImages(m)[0] && <img loading="lazy" decoding="async" width="420" height="290" src={machineImages(m)[0]}
                  srcSet={photoSrcSet(machineImages(m)[0])} sizes="(max-width:650px) 100vw, (max-width:1100px) 45vw, 300px"
                  alt={`${m.name} for export — ${m.ref}`}/>}
                <b>{m.name}</b>
                <small>{machineYearText(m)} · {usageOf(m)} · {m.location}</small>
                {p.hasOffer ? <span className="mch-related-price"><s>{fmt(p.was)}</s> <b>{fmt(p.now)}</b></span> : <span className="mch-related-price"><b>{fmt(p.now)}</b></span>}
              </a>;
            })}
          </div>
        </div>
      )}
    </div>

    {zoom && photos.length > 0 && (
      <PhotoViewer
        photos={photos}
        index={shot}
        onIndex={setShot}
        onClose={() => setZoom(false)}
        title={machine.name}
        meta={machine.ref}
        label="machine photograph"
      />
    )}
  </section>;
}

function MachineCard({machine, onQuote, navigate, discounts, waNumber, onCompare, comp}) {
  const {fmt} = useCurrency();
  const {t} = useLang();
  const lockup = machineBrandLockup(machine);
  const label = lockup.label;
  const photos = machineImages(machine);
  const offer = stockDiscountFor(discounts, 'machine', machine.ref);
  const percent = offer?.percent || 0;
  const price = priceWithOffer(listPriceUSD(machine), percent);
  const href = machineHref(machine);
  const open = () => navigate(href);
  const openWa = () => {
    const msg = `Hello AR7, I'm interested in the ${machine.name} (ref ${machine.ref}) on your website. Is it still available?`;
    if (typeof window !== 'undefined') window.open(waLink(waNumber, msg), '_blank', 'noopener');
  };
  // Leave modified clicks to the browser: Ctrl/Cmd/middle-click opens the
  // machine in a new tab, exactly like a car card. A plain click is ours.
  const openClick = e => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    open();
  };
  return <article className="mch-card">
    <div className="mch-photo">
      {/* A unit we have no photograph of yet says so. Pointing the card at
          another machine's photo would be a lie the buyer discovers at the
          port, so the gap is shown rather than papered over. */}
      {photos.length
        ? <a className="mch-photo-link" href={href} onClick={openClick}
            aria-label={`Open the ${machine.name} page — ${machine.ref}`}>
            <img loading="lazy" decoding="async" width="820" height="560" src={photos[0]}
              srcSet={photoSrcSet(photos[0])} sizes="(max-width:650px) 100vw, 50vw"
              alt={`${machine.name} ${label.toLowerCase()} available for export — ${machine.ref}`}/>
          </a>
        : <button className="mch-nophoto" type="button" onClick={open}>
            <Camera/>
            <b>Photos on request</b>
            <span>We send photographs and a walkaround video of the unit before any payment.</span>
          </button>}
      <span className="mch-type">{label}</span>
      {price.hasOffer && <span className="mch-offer-flag"><Sparkles size={12}/> {price.percent}% off</span>}
      {/* 2026-12-12 (owner: the three catalogues must share one card format):
          the in-card thumbnail strip is gone — a car card shows one photograph
          and a count badge, and a machine card now does the same. The strip
          still exists on the machine's own page, and the badge opens it. */}
      {photos.length > 0 && <button className="mch-expand" type="button" onClick={open}
        aria-label={`View the ${machine.name} page — ${photos.length} photo${photos.length === 1 ? '' : 's'}`}>
        <Images size={13}/> {photos.length} {t('machinery.photos')}
      </button>}
    </div>
    <div className="mch-info">
      <div className="car-head">
        <span className="mch-brand-mark" aria-hidden="true">{lockup.code || <Wrench size={15}/>}</span>
        <div className="car-head-txt">
          <span className="make">{lockup.eyebrow}</span>
          <a className="mch-title-link" href={href} onClick={openClick}><b className="mch-title">{machine.name}</b></a>
        </div>
      </div>
      <p>{machine.summary}</p>
      <div className="mch-meta"><span><Gauge/> {machineYearText(machine)} · {usageOf(machine)}</span>{machine.specs[0] && <span><Wrench/> {machine.specs[0][0]}: <b>{machine.specs[0][1]}</b></span>}</div>
      <ul className="mch-specs">{machine.specs.slice(1).map(([k, v]) => <li key={k}><small>{k}</small><b>{v}</b></li>)}</ul>
      <div className="car-bottom mch-ledger">
        <div>
          <small>{t('machinery.indicative')}</small>
          {price.hasOffer
            ? <span className="mch-price-row"><s>{fmt(price.was)}</s> <b>{fmt(price.now)}</b></span>
            : <b>{fmt(price.now)}</b>}
          {price.hasOffer && <small className="mch-offer-line">{offer?.until ? `Individual discount ends ${formatDate(offer.until)}. ` : 'Individual stock discount. '}Indicative FOB; confirmed in quotation.</small>}
        </div>
        {/* On the card, before the enquiry — a machine can be inspected
            (mechanical report or load test) before payment, exactly as the
            buyer guide says for this desk. */}
        <InspectionBadge compact className="mch-inspection" />
      </div>
      <div className="card-actions">
        <button type="button" className="card-wa" aria-label={`WhatsApp us about the ${machine.name}`} onClick={openWa}><WhatsAppIcon size={14}/> WhatsApp</button>
        <button type="button" className="card-offer" aria-label={`Make offer on the ${machine.name}`} onClick={() => onQuote({kind: 'machinery-offer', vehicle_interest: `${machine.name} (${machine.ref})`, stock_ref: machine.ref})}><BadgePercent/> Make offer</button>
        {/* 2026-12-12 (owner: "proceed further with what's deliberately not done
            about machines"): machinery was the one catalogue with no comparison.
            A buyer choosing between three 20-tonne excavators had to hold the
            numbers in their head or open three tabs. Same chip, same tray and
            same table as the inventory cards — the reference format — so the
            gesture is identical on every catalogue. WCAG 2.5.3: the aria-label
            starts with the visible word. */}
        {onCompare && <button type="button" className={'cmp-chip' + (comp ? ' on' : '')} aria-pressed={!!comp}
          aria-label={comp ? `Added — remove the ${machine.name} from the comparison` : `Compare the ${machine.name}`}
          onClick={e => { e.preventDefault(); e.stopPropagation(); onCompare(machine.ref); }}>
          <ArrowLeftRight size={13}/>{comp ? <><Check size={12}/> Added</> : 'Compare'}
        </button>}
        <a className="cmp-chip mch-view" href={href} onClick={openClick} aria-label={`View machine ${machine.name} — ${machine.ref}`}>View machine <ArrowRight/></a>
      </div>
      <div className="loc"><MapPin/> {machineLoc(machine)} · {t('machinery.ref')} {machine.ref}</div>
    </div>
  </article>;
}

// Price bands mirror beforward's "Shop By Price" (fob_price_from/to): buyers
// think in bands, not in sliders, and a band is a link a crawler can follow.
const PRICE_BANDS = [
  ['Any', null, null],
  ['Under $30k', null, 30000],
  ['$30k – $50k', 30000, 50000],
  ['$50k – $80k', 50000, 80000],
  ['$80k+', 80000, null]
];

export function MachineryPage({navigate, openAuction, openChat, initialType, machineRef}) {
  const s = useSettings();
  const {t} = useLang();
  const {fmt} = useCurrency();
  const discounts = useStockDiscounts();
  // /machinery/excavators pre-selects the filter; "all" (plural, lower case)
  // and any unknown slug fall back to the full catalogue.
  const start = MACHINE_TYPES.find(t => t.toLowerCase() === String(initialType || '').toLowerCase()) || 'All';
  const [type, setType] = useState(start);
  // /machinery/<type> can be reached by an in-app link while the page is
  // already mounted (a related card, a footer link, Back). The prop changes —
  // so the filter has to follow it, or the URL says Loaders while the list
  // still shows Excavators.
  useEffect(() => { setType(start); }, [start]);
  // /machinery/excavators/AR7-MC-001 is one machine's own page. An unknown
  // reference is handled below: it says so and offers the desk, never renders
  // a machine that does not exist.
  const onMachinePage = MACHINE_TYPES.some(t => t.toLowerCase() === String(initialType || '').toLowerCase()) && !!machineRef;
  const machine = onMachinePage ? machineByRef(machineRef) : null;
  // Facets, all client-side: the catalogue is small enough to filter in the
  // browser, and a filter that costs a round trip is a filter nobody uses.
  const [make, setMake] = useState('All');
  const [band, setBand] = useState('Any');
  const [yearFrom, setYearFrom] = useState('Any');
  // 2026-11-29 (owner: "same goes for machines"). A freshly imported machine is
  // the one a buyer has not seen yet, so it leads the catalogue; "Featured"
  // (the hand-set order) is still in the dropdown.
  const [sort, setSort] = useState('Newest listed');
  const [perPage, setPerPage] = useState(() => readPerPage('ar7-mch-pp'));
  const [pageNo, setPageNo] = useState(1);
  // A machine can be saved from its own page; without this the action was a
  // dead end (the cars have a saved list, machinery had nothing to look at).
  const savedRefs = useSavedMachineRefs();
  // Stock alerts need to know whether the visitor already has an account: the
  // bar says "Sign in for e-mail alerts" to a stranger and "Save this search" to
  // a buyer, and only a signed-in one can actually save.
  const customer = useCustomerSession();
  // Compare (2026-12-12). Refs, not objects, so a CRM refresh of the machines
  // cannot leave a stale copy in the table; four is the most that fits a table
  // a phone can scroll without losing the first column.
  const [comp, setComp] = useState([]);
  const [showCmp, setShowCmp] = useState(false);
  const toggleCompare = useCallback(ref => {
    setComp(prev => applyCompare(prev, ref, COMPARE_MAX).list);
  }, []);
  const [savedOnly, setSavedOnly] = useState(false);
  // Un-saving the last machine (or another tab clearing the list) must not
  // leave the catalogue filtered to nothing with a pressed pill to explain it.
  useEffect(() => {
    if (savedOnly && savedRefs.length === 0) setSavedOnly(false);
  }, [savedOnly, savedRefs.length]);
  const [mchView, setMchView] = useState(() => {
    try { return localStorage.getItem('ar7-mch-view') === 'list' ? 'list' : 'grid'; }
    catch { return 'grid'; }
  });
  const setView = v => {
    setMchView(v);
    try { localStorage.setItem('ar7-mch-view', v); } catch {}
  };
  // Redraw when the CRM's machines land, so the catalogue shows the live list.
  useMachineryVersion();

  const brands = [...new Set(MACHINES.map(m => m.brand))].sort();
  // Only years somebody stated are offered as filters: a machine with no year
  // cannot promise to be "2019 or newer", and a null option in the dropdown
  // would filter to nothing.
  const years = [...new Set(MACHINES.map(machineYear).filter(y => y != null))].sort((a, b) => b - a);
  const [, lo, hi] = PRICE_BANDS.find(b => b[0] === band) || PRICE_BANDS[0];

  const list = useMemo(() => {
    let out = machinesByType(type);
    if (make !== 'All') out = out.filter(m => m.brand === make);
    if (lo != null) out = out.filter(m => listPriceUSD(m) >= lo);
    if (hi != null) out = out.filter(m => listPriceUSD(m) <= hi);
    if (yearFrom !== 'Any') out = out.filter(m => (machineYear(m) || 0) >= Number(yearFrom));
    if (savedOnly) out = out.filter(m => savedRefs.includes(m.ref));
    const by = {
      'Newest listed': compareNewestListed,
      'Oldest listed': compareOldestListed,
      'Featured': null,
      'FOB price: low to high': (a, b) => listPriceUSD(a) - listPriceUSD(b),
      'FOB price: high to low': (a, b) => listPriceUSD(b) - listPriceUSD(a),
      'Model year: newest first': (a, b) => (machineYear(b) || 0) - (machineYear(a) || 0),
      'Lowest hours': (a, b) => (machineHours(a) || 0) - (machineHours(b) || 0)
    }[sort];
    return by ? [...out].sort(by) : out;
  }, [type, make, band, yearFrom, sort, lo, hi, savedOnly, savedRefs]);
  // One page at a time, the car catalogues' rules: the choice persists, a
  // filter or sort change returns to page one, and the pager disappears when a
  // single page covers the stock.
  const paged = useMemo(() => pageSlice(list, pageNo, perPage), [list, pageNo, perPage]);
  const setPp = v => { setPerPage(v); writePerPage('ar7-mch-pp', v); };
  const goPage = v => {
    setPageNo(v);
    try { document.querySelector('.mch-toolbar')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); } catch { /* no DOM */ }
  };
  useEffect(() => { setPageNo(1); }, [type, make, band, yearFrom, sort, savedOnly, perPage]);

  const counts = MACHINE_TYPES.map(t => [t, MACHINES.filter(m => m.type === t).length]);
  const filtersOn = make !== 'All' || band !== 'Any' || yearFrom !== 'Any';
  const typeHref = slug => '/machinery/' + String(slug).toLowerCase();

  if (onMachinePage) {
    if (machine) return <MachineDetailPage machine={machine} navigate={navigate} onQuote={openAuction} onChat={openChat} settings={s}/>;
    return <section className="inner-page machinery-page mch-detail-page">
      <div className="shell page-content">
        <a className="back-btn" href={typeHref(initialType)}
          onClick={e => {
            if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            e.preventDefault();
            navigate(typeHref(initialType));
          }}>
          <ArrowLeft size={14}/> Back to {start}
        </a>
        <div className="mch-empty">
          <h1>That machine is not on the site any more.</h1>
          <p>It may have been sold, or the link may be out of date. Tell us the model and we will find another unit
            like it — or browse what we can quote today.</p>
          <button className="primary" type="button" onClick={() => navigate('/machinery')}>Browse machinery <ArrowRight/></button>
          <button className="text-btn" type="button" onClick={openAuction}>Ask for this model</button>
        </div>
      </div>
    </section>;
  }

  return <section className="inner-page machinery-page">
    <div className="page-hero machinery-hero">
      {/* The yard itself, behind a scrim. Decorative, so it is a background on
          a flex item rather than an <img loading="lazy" decoding="async"> a crawler would count as content —
          the hero's job is to show a clean, current machine, not to describe
          one. See MACHINERY-SOURCES.md, "Photo standards". */}
      <div className="machinery-hero-bg" aria-hidden="true"/>
      <div className="shell">
        <div className="kicker">{t('machinery.kicker')}</div>
        {start === 'All'
          /* The headline states the scope of work, not a slogan: sourced to
             order from vetted Chinese suppliers, inspected, quoted to your
             port. "Ready to work" claimed stock we do not hold. */
          ? <h1>Machines sourced from China,<br/><em>quoted to your port.</em></h1>
          : <h1>{start === 'Trucks' ? 'Tipper trucks' : start}<br/><em>for export.</em></h1>}
        <p>{MACHINE_INTRO[start] || MACHINE_INTRO.All}</p>
        <div className="mch-hero-actions">
          <button className="gold-btn" type="button" onClick={openAuction}>Request a quotation <ArrowRight/></button>
          <a className="ghost-btn" href={telHref(s.contact_phone)}>Call the desk</a>
          <a className="ghost-btn" href={waLink(s.whatsapp_number, 'Hello AR7 Traders, I need a quotation for construction machinery.')} target="_blank" rel="noopener noreferrer"><MessageCircle/> WhatsApp</a>
        </div>
        <div className="mch-hero-stats">
          <span><b>Excavators</b> 1.5t – 40t</span>
          <span><b>Loaders</b> wheel &amp; backhoe</span>
          <span><b>Trucks</b> tippers &amp; tractor heads</span>
          <span><b>Cranes</b> truck &amp; rough terrain</span>
        </div>
      </div>
    </div>

    <div className="shell page-content">
      <div className="mch-trust">
        {TRUST.map(([I, title, body]) => <div key={title}><I/><b>{title}</b><span>{body}</span></div>)}
      </div>

      <div className="mch-toolbar">
        <div className="inv-chips" role="tablist" aria-label="Machine type">
          <div>
            {[['All', MACHINES.length], ...counts].map(([t, n]) => <button key={t} type="button" role="tab" aria-selected={type === t} className={type === t ? 'active' : ''} onClick={() => setType(t)}>{t} <i>{n}</i></button>)}
          </div>
        </div>
        <div className="mch-facets">
          <label>
            <span>Make</span>
            <select value={make} onChange={e => setMake(e.target.value)} aria-label="Filter by make">
              <option>All</option>
              {brands.map(b => <option key={b}>{b}</option>)}
            </select>
          </label>
          <label>
            <span>FOB price</span>
            <select value={band} onChange={e => setBand(e.target.value)} aria-label="Filter by FOB price band">
              {PRICE_BANDS.map(([label]) => <option key={label}>{label}</option>)}
            </select>
          </label>
          <label>
            <span>Year from</span>
            <select value={yearFrom} onChange={e => setYearFrom(e.target.value)} aria-label="Filter by model year">
              <option>Any</option>
              {years.map(y => <option key={y}>{y}</option>)}
            </select>
          </label>
          <label>
            <span>Sort</span>
            <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Sort machines">
              {['Newest listed', 'Oldest listed', 'Featured', 'FOB price: low to high', 'FOB price: high to low', 'Model year: newest first', 'Lowest hours'].map(x => <option key={x}>{x}</option>)}
            </select>
          </label>
          {savedRefs.length > 0 && (
            <button
              className={'mch-saved-toggle' + (savedOnly ? ' active' : '')}
              type="button"
              aria-pressed={savedOnly}
              onClick={() => setSavedOnly(v => !v)}
            >
              <Bookmark size={13} /> Saved <i>{savedRefs.length}</i>
            </button>
          )}
          {filtersOn && <button className="mch-clear" type="button" onClick={() => { setMake('All'); setBand('Any'); setYearFrom('Any'); }}>Clear filters</button>}
          {comp.length > 0 && (
            <button className="mch-cmp-open" type="button" onClick={() => setShowCmp(true)}>
              <ArrowLeftRight size={13}/> Compare <i>{comp.length}</i>
            </button>
          )}
          <label className="mch-pp">
            <span>Show</span>
            <select value={perPage} onChange={e => setPp(Number(e.target.value))} aria-label="Machines per page">
              {PER_PAGE_CHOICES.map(v => <option key={v} value={v}>{v}</option>)}
            </select>
            <span className="pp-tail">per page{paged.total > 1 ? ` · page ${paged.page} of ${paged.total}` : ''}</span>
          </label>
          <span className="mch-count-group">
            <span className="mch-count"><b>{list.length}</b> {list.length === 1 ? 'machine' : 'machines'} match</span>
            <div className="view-toggle" role="group" aria-label="Layout">
              <button type="button" className={mchView === 'grid' ? 'active' : ''} aria-pressed={mchView === 'grid'} aria-label={t('inv.viewGrid')} title={t('inv.viewGrid')} onClick={() => setView('grid')}><LayoutGrid size={14}/></button>
              <button type="button" className={mchView === 'list' ? 'active' : ''} aria-pressed={mchView === 'list'} aria-label={t('inv.viewList')} title={t('inv.viewList')} onClick={() => setView('list')}><LayoutList size={14}/></button>
            </div>
          </span>
        </div>
        <p className="mch-note">{MACHINERY_NOTE}</p>
      </div>

      <div className={`mch-grid${mchView === 'list' ? ' list-view' : ''}`}>
        {paged.items.map(m => <MachineCard key={m.id} machine={m} onQuote={openAuction} navigate={navigate} discounts={discounts} waNumber={s.whatsapp_number}
          onCompare={toggleCompare} comp={comp.includes(m.ref)}/>)}
      </div>
      {list.length > 0 && (
        <Pager page={paged.page} total={paged.total} onGo={goPage} label="Machinery pages" />
      )}
      {list.length === 0 && (
        <div className="mch-empty">
          <b>{savedOnly ? 'No saved machines yet.' : 'No machine matches those filters.'}</b>
          <p>{savedOnly
            ? 'Save a machine from its own page and it waits here — on this device, with no account needed.'
            : 'The catalogue is what we can source this month, not everything we can get. Tell us the model and we will find the unit — used stock moves faster than any listing.'}</p>
          {savedOnly
            ? <button className="primary" type="button" onClick={() => setSavedOnly(false)}>Show every machine</button>
            : <button className="primary" type="button" onClick={openAuction}>Request a machine</button>}
        </div>
      )}

      {/* 2026-12-12 (owner: "proceed further with what's deliberately not done
          about machines"): the machinery desk had no stock alerts at all — the
          filters were a dead end once the buyer left the page. Criteria travel
          with the `lane: 'machinery'` marker, so the nightly sweep matches them
          against the machinery catalogue (src/machinery-search.js) and links
          each hit to its own machine page. The e-mail copy is the car lane's
          component with the machinery wording; the desk copy goes to the
          address the site already publishes for machinery enquiries. */}
      <SaveSearchBar
        lane="machinery"
        signedIn={!!customer.session}
        session={customer.session}
        criteria={machineryCriteria({ make, type, priceMin: lo, priceMax: hi, yearMin: yearFrom === 'Any' ? null : Number(yearFrom) })}
        matches={list.length}
        navigate={navigate}
        openAuction={openAuction}
        fallbackInterest="Machinery stock alert — tell me when a matching machine arrives"
      />

      <div className="mch-band">
        <div>
          <div className="kicker">{t('machinery.cantSee')}</div>
          <h2>{t('machinery.tellUs')}</h2>
          <p>{t('machinery.tellUsBody')}</p>
        </div>
        <div className="mch-band-actions">
          <button className="primary" type="button" onClick={openAuction}>Request a machine <ArrowRight/></button>
          <button className="text-btn" type="button" onClick={() => navigate('contact')}>Contact the export desk</button>
        </div>
      </div>

      {/* The promise that matters most to a buyer who arrived for one machine:
          the catalogue is a sample, not the limit. Kept free of numbers we
          cannot evidence — no "10,000 units", no "5 years of importing" — and
          free of the word stock, because we do not hold these machines. */}
      <section className="mch-any" aria-labelledby="mch-any-title">
        <div className="mch-any-copy">
          <div className="kicker">IF YOU DON'T SEE IT, ASK FOR IT</div>
          <h2 id="mch-any-title">Tell us the machine. We'll find it — anywhere in China.</h2>
          <p>
            The machines on this page are the ones we can present today, not the limit of what we can get.
            Doosan, Sany, XCMG, LiuGong, SDLG, Shacman, Sinotruk, Zoomlion — and the models between them.
            Send us a make and model, a photo of a machine like the one you want, or the job it has to do,
            and our China desk goes to the factories and yards that build or hold it.
          </p>
          <p>
            Every unit is checked before it is offered to you: hours verified against the meter and the service
            record, structure and undercarriage inspected, and a cold-start video with a full walkaround sent
            before you pay anything. If a model only exists in a spec sheet, we will tell you that too.
          </p>
          <ul className="mch-any-list">
            <li><BadgeCheck/> <b>Quality checked before it is quoted</b><span>Inspection photos, hour-meter reading and a walkaround video — on every unit, before payment.</span></li>
            <li><Settings2/> <b>Specified the way you need it</b><span>Attachments, boom and arm lengths, tyres, buckets, guards and paint can be specified for your job and your market.</span></li>
            <li><Sparkles/> <b>Customised to your order</b><span>Tell us the working conditions — quarry, port, farm, mine, road project — and we match the configuration and quote it as one package.</span></li>
            <li><Ship/> <b>Shipped and documented</b><span>Container, flat-rack or breakbulk freight to your port with the export paperwork prepared before loading.</span></li>
            <li><Wrench/> <b>Parts and support after arrival</b><span>Filters, undercarriage and common spares sourced with the machine, plus operator and service manuals.</span></li>
          </ul>
        </div>
        <div className="mch-any-card">
          <h3>Ask for a machine</h3>
          <p>Two lines are enough — the model, or the work it has to do, and the port it ships to.</p>
          <button className="primary" type="button" onClick={openAuction}>Send us the model <ArrowRight/></button>
          <button className="text-btn" type="button" onClick={() => navigate('contact')}>
            <Search size={13}/> Or message the export desk
          </button>
          <div className="mch-any-samples" aria-label="Examples of machines we are asked for">
            <span>Komatsu PC200</span><span>XCMG XE215C</span><span>Sany SY215C</span><span>SDLG LG956</span>
            <span>Zoomlion QY25</span><span>Howo 371 tipper</span><span>Cat 320D2</span><span>Any 1.5t – 40t class</span>
          </div>
          <small className="mch-any-note">
            Sourced to order from vetted Chinese suppliers. We quote what exists and what it costs —
            we never invent availability.
          </small>
        </div>
      </section>

      <div className="mch-ship">
        <h3>How machinery reaches you</h3>
        <div className="mch-ship-grid">
          <div><span>01</span><b>Enquiry &amp; quotation</b><p>You send the model and destination; we reply with the unit, price and freight options.</p></div>
          <div><span>02</span><b>Inspection &amp; video</b><p>We visit the machine, verify hours and take photos and video before any payment.</p></div>
          <div><span>03</span><b>Loading &amp; documents</b><p>Flat-rack, container or breakbulk loading with export documents and loading photos.</p></div>
          <div><span>04</span><b>Arrival &amp; support</b><p>We share arrival documents and help with spare parts and manuals after delivery.</p></div>
        </div>
      </div>

      <MachineryFaq start={start}/>
    </div>

    {comp.length > 0 && !showCmp && createPortal(
      <div className="cmp-tray" role="region" aria-label="Machine comparison tray">
        <span className="cmp-tray-cars">
          {comp.map(ref => machineByRef(ref)).filter(Boolean).map(m => machineImages(m)[0]
            ? <img key={m.ref} src={machineImages(m)[0]} alt={m.name} width="54" height="36" loading="lazy" decoding="async"/>
            : null)}
        </span>
        <b>{comp.length} selected</b>
        {comp.length >= COMPARE_MAX && <span className="cmp-tray-note" role="status">Four is the most you can compare</span>}
        <button className="cmp-tray-open" type="button" onClick={() => setShowCmp(true)}><ArrowLeftRight size={13}/> Compare</button>
        <button className="cmp-tray-clear" type="button" onClick={() => setComp([])} aria-label="Clear comparison"><X size={14}/></button>
      </div>,
      document.body
    )}

    {showCmp && (
      <MachineCompare
        machines={comp.map(ref => machineByRef(ref)).filter(Boolean)}
        onRemove={ref => setComp(v => v.filter(r => r !== ref))}
        onClear={() => { setComp([]); setShowCmp(false); }}
        onClose={() => setShowCmp(false)}
        onQuote={openAuction}
        fmt={fmt}
      />
    )}
  </section>;
}
