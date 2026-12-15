// Public-site routing.
//
// Vehicle details MUST survive a refresh. Two things historically broke that:
//   1. `#inventory?car=43` — many browsers keep only `#inventory` after reload
//      because `?` looks like a query string. Never put `?` in the hash.
//   2. Preview / iframe reloads that drop the pathname back to `/` or `/inventory`.
//
// We write the car into three places so any one of them is enough on reload:
//   • path   /inventory/STOCK
//   • hash   #/inventory/STOCK   (no question mark)
//   • sessionStorage last-open vehicle (restored only on an actual reload)

export const PAGES = new Set([
  'home', 'inventory', 'auction', 'services', 'brands', 'destinations', 'tools',
  'world', 'howbuy', 'news', 'about', 'reviews', 'faq', 'contact', 'account',
  'portal', 'crm', 'studio', 'shipping', 'machinery', 'seo', 'lhd',
  // /japan-cars — the Japan desk's published cars as their own public page.
  // Same catalogue surface as /inventory, scoped to imported Japan stock; the
  // detail page stays /inventory/<ref> so one car never has two URLs.
  'japan-cars',
  // /call/<room> — the free browser-to-browser voice call room the Call Desk
  // creates and shares with a customer. Noindex (see seo-url.js), no nav
  // entry: the only way in is a link an agent sent.
  'call',
  'privacy', 'cookies', 'terms'
]);

// Pages that used to exist and now live elsewhere. /japan-stock was folded
// into /inventory (2026-11): the public site has ONE all-cars page, and the
// imported dealer cars are part of it. Old links, bookmarks and hashes must
// land on the inventory list — never on a 404 or a stale duplicate surface.
export const PAGE_REDIRECTS = Object.freeze({ 'japan-stock': 'inventory' });

export const LAST_VEHICLE_KEY = 'ar7-open-vehicle';

export function decodeRef(ref) {
  if (ref == null || ref === '') return '';
  let raw = String(ref);
  try { raw = decodeURIComponent(raw); } catch { /* keep raw */ }
  // `#inventory%3Fcar%3D43` from browsers that encode the old query-in-hash.
  try { raw = decodeURIComponent(raw); } catch { /* already decoded */ }
  return raw;
}

import { carRef as _carRef, hrefFor as _hrefFor, machineHrefFor, brandFromSlug, slugify, carLandingPath, destinationPath } from './sitemap-helpers.js';
import { marketBySlug } from './model-markets.js';
export const carRef = _carRef;
export const hrefFor = _hrefFor;

export { slugify };

/** Inverse of slugify for matching against inventory rows. */
export const unslug = value => String(value || '').trim().toLowerCase().replace(/[-_]+/g, ' ');

/**
 * Indexable brand/model landing pages — the structure that carries search
 * traffic for every car exporter (/cars/toyota, /cars/toyota/land-cruiser).
 * Returning a real path (not a query string) is what lets these rank: the
 * query-string filter view stays canonical to the path.
 */
export function carLandingHref(make, model, country) {
  return carLandingPath(make, model, country);
}

export function carSlug(c) {
  return [c?.year, c?.make, c?.model, c?.id]
    .filter(v => v != null && v !== '')
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function findCar(list, ref) {
  const raw = decodeRef(ref);
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const num = Number(raw);
  const numOk = Number.isFinite(num) && String(num) === String(raw).trim();
  return (list || []).find(c => {
    if (c == null) return false;
    if (String(c.id) === raw) return true;
    if (numOk && Number(c.id) === num) return true;
    if (c.stock_no && String(c.stock_no) === raw) return true;
    if (c.sort_order != null && String(c.sort_order) === raw) return true;
    if (numOk && Number(c.sort_order) === num) return true;
    if (carSlug(c) === lower) return true;
    return false;
  }) || null;
}

function pathParts(pathname) {
  return String(pathname || '/').split('/').filter(Boolean);
}

function carFrom(...vals) {
  for (const v of vals) {
    const d = decodeRef(v);
    if (d) return d;
  }
  return null;
}

function parseHash(hash) {
  const raw = decodeRef(String(hash || '').replace(/^#/, ''));
  if (!raw) return { page: null, carId: null, make: null };
  const [hashPath, hashQuery = ''] = raw.split('?');
  const hashParts = pathParts('/' + (hashPath || '').replace(/^\/+/, ''));
  const hashParams = new URLSearchParams(hashQuery);
  const page = hashParts[0] || null;
  const carId = carFrom(
    (page === 'inventory' || page === 'news') ? hashParts[1] : null,
    hashParams.get('car'),
    hashParams.get('id')
  );
  return { page, carId, make: makeFrom(hashParams.get('make')) };
}

/** Brand filter carried in the URL as `?make=Toyota` (never in the hash). */
export function makeFrom(value) {
  const raw = decodeRef(value == null ? '' : value).trim();
  if (!raw) return null;
  if (/^(all|any)$/i.test(raw)) return null;
  return raw.slice(0, 40);
}

/**
 * Real, shareable href for "show me this brand's stock".
 *
 * 2026-10-03 (SEO): this used to return `/inventory?make=Toyota`. Filtered
 * query-string views have no independent ranking value and cannot be linked
 * from a sitemap, so brand links now point at the crawlable landing path
 * `/cars/toyota` (optionally `/cars/toyota/land-cruiser`). Old
 * `?make=` URLs still resolve — `parseRoute` reads them — and every page
 * canonicalises to the path form.
 */
export function inventoryHref(make, model, country) {
  const m = makeFrom(make);
  if (!m) return '/inventory';
  return carLandingHref(m, model, country);
}

export function parseRoute(loc = {}, { restoreOnReload = false } = {}) {
  const pathname = loc.pathname ?? '/';
  const search = loc.search ?? '';
  const hash = loc.hash ?? '';
  const params = new URLSearchParams(String(search).replace(/^\?/, ''));
  const parts = pathParts(pathname);
  const hashed = parseHash(hash);

  let page = null;
  let carId = null;
  let makeSlug = null;
  let modelSlug = null;
  let marketSlug = null;
  let machineType = null;
  let machineRef = null;
  let destSlug = null;
  let lhdRef = null;

  if (parts[0] === 'left-hand-drive') {
    // /left-hand-drive — the LHD catalogue (China-sourced stock). Its own page,
    // not a filter on /inventory: different price basis (USD FOB), different
    // photography rule, different buyer. The open car is carried as ?ref=…,
    // so a reload or a shared link lands on the same car without a second
    // route shape to keep in sync.
    page = 'lhd';
    // The open car travels in `?ref=` (2026-12-13, owner: "from a china car
    // page I click Inventory, then China cars, and it does not come back to the
    // china page"). The route never read that parameter, so the shell had no
    // idea which car was open: clicking the header link rewrote the same URL,
    // the early-return in writeLocation skipped the history entry, and the page
    // stayed on the car. The ref is part of the ROUTE now — read here, written
    // in writeLocation, so the address bar, Back/Forward and a shared link all
    // describe the same screen.
    lhdRef = (params.get('ref') || '').trim() || null;
  } else if (parts[0] === 'inventory') {
    page = 'inventory';
    carId = carFrom(parts[1], params.get('car'), hashed.carId);
  } else if (parts[0] === 'cars' && parts[1]) {
    // /cars/toyota, /cars/toyota/land-cruiser and /cars/toyota/land-cruiser/kenya
    // — indexable landing pages. The third segment is the MARKET (§4.3 item 9:
    // "Toyota Harrier for sale in Kenya"): the same filtered list, with that
    // route's port, transit and document pack around it. An unknown market
    // segment leaves `marketSlug` null, so the URL still resolves to the model
    // page instead of rendering a page about nothing.
    page = 'inventory';
    makeSlug = parts[1];
    modelSlug = parts[2] || null;
    marketSlug = (parts[2] && parts[3] && marketBySlug(parts[3])) ? slugify(decodeRef(parts[3])) : null;
  } else if (parts[0] === 'machinery' && parts[1]) {
    // /machinery/excavators, /machinery/loaders … — one indexable page per
    // equipment type, the way machinery marketplaces organise their catalogues.
    // /machinery/excavators/AR7-MC-001 is one machine: its own URL, its own
    // title, the same shape as /inventory/<ref> on the car side.
    page = 'machinery';
    machineType = unslug(parts[1]);
    machineRef = parts[2] ? decodeRef(parts[2]) : null;
  } else if (parts[0] === 'destinations' && parts[1]) {
    // /destinations/kenya, /destinations/united-kingdom … — one indexable page
    // per market. The hub's picker stays a control on /destinations; these are
    // the URLs a search engine can reach, share and rank (2026-10-08).
    page = 'destinations';
    destSlug = slugify(decodeRef(parts[1])) || null;
  } else if (parts[0] && PAGE_REDIRECTS[parts[0]]) {
    // A retired page — resolve straight to its successor (e.g. /japan-stock
    // → the merged /inventory list).
    page = PAGE_REDIRECTS[parts[0]];
  } else if (parts[0] && PAGES.has(parts[0])) {
    page = parts[0];
    carId = carFrom(parts[1], params.get('car'), hashed.carId);
  } else if (hashed.page && PAGE_REDIRECTS[hashed.page]) {
    page = PAGE_REDIRECTS[hashed.page];
  } else if (hashed.page && PAGES.has(hashed.page)) {
    page = hashed.page;
    carId = hashed.carId || carFrom(params.get('car'));
  } else if (!parts.length) {
    page = 'home';
    carId = carFrom(params.get('car'), hashed.carId);
  } else {
    page = parts[0];
    carId = carFrom(parts[1], params.get('car'), hashed.carId);
  }

  // The brand filter only means something on the inventory list. A deep link to
  // one car (`/inventory/43?make=Toyota`) must not filter the list behind it.
  const make = (page === 'inventory' && !carId)
    ? (brandFromSlug(decodeRef(makeSlug)) || makeFrom(params.get('make')) || hashed.make)
    : null;
  const model = (page === 'inventory' && !carId && modelSlug) ? unslug(modelSlug) : null;

  // A brand link is an explicit "show me this list" — never let the
  // last-open-vehicle restore hijack it into a detail page.
  // Only restore on an explicit boot-time reload check (`restoreOnReload`),
  // never during in-app navigation, popstate, or link href generation
  // (because `performance.getEntriesByType('navigation')[0].type === 'reload'`
  // stays true for the entire lifetime of a reloaded tab).
  if (!carId && !make && restoreOnReload && (page === 'inventory' || page === 'home' || !page)) {
    const saved = readLastVehicle();
    if (saved) {
      page = 'inventory';
      carId = saved;
    }
  }

  const market = (page === 'inventory' && !carId && marketSlug) ? (marketBySlug(marketSlug)?.country || null) : null;
  return {
    page: page || 'home', carId: carId || null, make, model,
    market, marketSlug: market ? marketSlug : null,
    machineType, machineRef: machineRef || null, destSlug: destSlug || null,
    // Only the LHD route carries it; every other page must not inherit a stale
    // ?ref= from whatever the buyer looked at last.
    lhdRef: page === 'lhd' ? lhdRef : null
  };
}

/** Accepts navigate() strings: 'inventory', 'inventory?car=43', '/inventory/43', '#contact'. */
export function parseNavTarget(target) {
  const raw = String(target || '').trim();
  if (!raw || raw === '/' || raw === 'home' || raw === '#home' || raw === '#') {
    return { page: 'home', carId: null };
  }
  if (raw.startsWith('/')) {
    const [path, rest = ''] = raw.split('?');
    const [query, hash = ''] = rest.split('#');
    return parseRoute({
      pathname: path,
      search: query ? '?' + query : '',
      hash: hash ? '#' + hash : ''
    });
  }
  return parseRoute({ pathname: '/', search: '', hash: '#' + raw.replace(/^#/, '') });
}

/** Hash form that never contains `?`, so a refresh cannot strip the car. */
export function hashFor(page, carId) {
  if (!page || page === 'home') return '';
  // /left-hand-drive has a real path; the hash form is its fallback only.
  if (page === 'lhd') return '#/left-hand-drive';
  if ((page === 'inventory' || page === 'news') && carId) {
    return '#/' + page + '/' + encodeURIComponent(String(carId));
  }
  return '#/' + page;
}

export function hrefFromTarget(target) {
  const r = typeof target === 'string' ? parseNavTarget(target) : (target || {});
  // A machine's own page has its own URL shape, like a car's. Without this the
  // href of every machinery <a> collapsed to /machinery, so the detail page was
  // unreachable by link — the bug the client-mount test now pins.
  if (r.page === 'machinery' && r.machineType) return machineHrefFor(r.machineType, r.machineRef);
  if (r.page === 'destinations' && r.destSlug) return destinationPath(r.destSlug);
  if (typeof target === 'string' && /^\/cars\/[^/?#]+(?:\/[^/?#]+)?(?:\/[^/?#]+)?\/?(?:[?#]|$)/i.test(target) && r.make && !r.carId) {
    return carLandingHref(r.make, r.model, r.market);
  }
  const href = hrefFor(r.page, r.carId);
  // Brand filters live in the query string, never in the hash (a `?` in the
  // hash is dropped by browsers on reload — see the note at the top).
  return r.make ? withSearch(href, 'make=' + encodeURIComponent(r.make)) : href;
}

export function withSearch(href, search) {
  const q = search instanceof URLSearchParams
    ? search.toString()
    : String(search || '').replace(/^\?/, '');
  if (!q) return href;
  return href + (href.includes('?') ? '&' : '?') + q;
}

export function canonicalHref(loc) {
  const route = parseRoute(loc);
  const params = new URLSearchParams(String(loc.search || '').replace(/^\?/, ''));
  params.delete('car');
  // `?q=` is the SearchAction entry point: every query lands on the same
  // inventory, so search-result URLs canonicalise to the clean page — Google
  // must never index one thin page per search phrase.
  params.delete('q');
  if (route.make) params.set('make', route.make);
  else params.delete('make');
  // One canonical per market page, exactly as for a machine or a brand landing.
  // A model-in-a-market page is its own URL (`/cars/toyota/harrier/kenya`), and
  // no `?make=` may ride along: two addresses for one page is how a landing
  // page competes with itself.
  if (route.page === 'inventory' && route.make && route.model && route.market) {
    params.delete('make');
    return carLandingPath(route.make, route.model, route.market) + hashFor(route.page, route.carId);
  }
  const base = (route.page === 'destinations' && route.destSlug)
    ? destinationPath(route.destSlug)
    : hrefFor(route.page, route.carId);
  return withSearch(base, params) + hashFor(route.page, route.carId);
}

/**
 * Click handler for real <a href> page links. A plain left-click is handled
 * in-app (SPA navigation); any other gesture — Ctrl/Cmd+click, Shift+click,
 * middle-click, right-click — falls through to the browser, so "Open link in
 * new tab / new window" works natively on every page link.
 */
export function linkClick(target, navigate, opts = {}) {
  return (e) => {
    if (e.defaultPrevented) return;
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    navigate(target, opts);
  };
}

export function isReload() {
  try {
    const nav = performance.getEntriesByType?.('navigation')?.[0];
    if (nav) return nav.type === 'reload';
    return performance.navigation?.type === 1;
  } catch { return false; }
}

export function readLastVehicle() {
  try { return sessionStorage.getItem(LAST_VEHICLE_KEY) || null; }
  catch { return null; }
}

export function rememberVehicle(carId) {
  try {
    if (carId) sessionStorage.setItem(LAST_VEHICLE_KEY, String(carId));
    else sessionStorage.removeItem(LAST_VEHICLE_KEY);
  } catch { /* private mode */ }
}

/** The shape of a China car's public reference (`AR7-LHD-0001`, `AR7-LHD`). */
export function isLhdCarRef(value) {
  return /^AR7-LHD(?:-\d+)?$/i.test(String(value ?? '').trim());
}

export function writeLocation(page, carId, { replace = false, make = null, model = null, market = null, machineType = null, machineRef = null, destSlug = null, lhdRef } = {}) {
  const params = new URLSearchParams(String(location.search || '').replace(/^\?/, ''));
  params.delete('car');
  // Which China car is open is route state, not a leftover query parameter
  // (2026-12-13). `lhdRef`:
  //   • a car ref  → that car is open: `?ref=<ref>`
  //   • null/''    → the catalogue: `ref` is removed (this is the header's
  //                   "China cars" link, which must come back to the list)
  //   • undefined  → not the caller's concern: keep whatever the address bar has,
  //                   which is how boot, popstate and the canonical rewrite keep
  //                   a reload on its car
  // `?ref=` is ALSO the referral share-code parameter (`/?ref=AR7-7KQ2M`,
  // main.jsx), and a share code may look exactly like a car ref, so the two are
  // told apart by shape: an LHD car ref is `AR7-LHD` or `AR7-LHD-1234`. A code
  // that is not one is left alone — a visitor arriving through a share link must
  // not lose the code by clicking a menu item — while a car ref is dropped by
  // every page that is not the China catalogue, so it can no longer ride along
  // onto /inventory the way it did before.
  const carriedRef = params.get('ref') || null;
  params.delete('ref');
  const wanted = lhdRef === undefined ? carriedRef : lhdRef;
  const carRef = page === 'lhd' && isLhdCarRef(wanted) ? String(wanted).trim() : null;
  const shareRef = !carRef && carriedRef && !isLhdCarRef(carriedRef) ? carriedRef : null;
  const nextRef = carRef || shareRef;
  if (nextRef) params.set('ref', nextRef);
  const m = makeFrom(make);
  params.delete('make');
  // A brand view lives at its landing path now, so the address bar, the
  // canonical and the sitemap all agree on one URL per brand. A machine page
  // keeps its own path for the same reason: refresh, share and Back must all
  // land on the machine, never on the catalogue.
  const path = (page === 'machinery' && machineType)
    ? machineHrefFor(machineType, machineRef)
    : (page === 'destinations' && destSlug) ? destinationPath(destSlug)
    : (m && page === 'inventory' && !carId) ? carLandingHref(m, model, market) : hrefFor(page, carId);
  // The CRM owns its own hash: /crm#leads or /crm#vehicles/listings name the
  // open desk (src/crm.jsx deskFromHash), so a refresh or shared link reopens
  // it. Only legacy route hashes (#/page shapes) may be replaced here —
  // without this guard the shell's initial writeLocation(replace:true) ran
  // before the lazy CRM chunk mounted and clobbered the desk with #/crm.
  const deskHash = (page === 'crm' && typeof location !== 'undefined' && /^#(?!\/)./.test(location.hash || ''))
    ? location.hash : '';
  const url = withSearch(path, params) + (deskHash || hashFor(page, carId));
  rememberVehicle(page === 'inventory' ? carId : null);
  const now = (typeof location === 'undefined')
    ? ''
    : location.pathname + (location.search || '') + (location.hash || '');
  if (now === url) return url;
  try {
    const fn = replace ? history.replaceState : history.pushState;
    fn.call(history, page === 'machinery' ? { page, carId, machineType, machineRef }
      : page === 'destinations' ? { page, carId, destSlug } : { page, carId }, '', url);
  } catch {
    try { location.hash = hashFor(page, carId).replace(/^#/, '') || ''; }
    catch { /* ignore */ }
  }
  return url;
}
