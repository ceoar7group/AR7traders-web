import {
  parseRoute, parseNavTarget, hrefFor, hrefFromTarget, canonicalHref,
  findCar, carRef, carSlug, hashFor, writeLocation, makeFrom, inventoryHref,
  LAST_VEHICLE_KEY, PAGES, PAGE_REDIRECTS
} from '../src/routing.js';

let failed = 0;
const ok = (cond, msg) => {
  if (!cond) { failed++; console.error('FAIL:', msg); }
  else console.log('ok  :', msg);
};

ok(hrefFromTarget('/cars/toyota/prius') === '/cars/toyota/prius', 'model links expose their indexable path');
ok(hrefFromTarget('/cars/toyota') === '/cars/toyota', 'brand links expose their indexable path');
ok(parseRoute({ pathname: '/', hash: '', search: '' }).page === 'home', 'bare path is home');
ok(parseRoute({ pathname: '/inventory', hash: '', search: '' }).page === 'inventory', '/inventory is inventory');
ok(parseRoute({ pathname: '/inventory/43', hash: '', search: '' }).carId === '43', '/inventory/43 keeps the car id');
ok(parseRoute({ pathname: '/inventory/0710232A30260801W001', hash: '', search: '' }).carId === '0710232A30260801W001', 'stock numbers stay in the path');

const legacy = parseRoute({ pathname: '/', hash: '#inventory?car=43', search: '' });
ok(legacy.page === 'inventory' && legacy.carId === '43', 'legacy #inventory?car=43 still opens the car');

const encoded = parseRoute({ pathname: '/', hash: '#inventory%3Fcar%3D43', search: '' });
ok(encoded.page === 'inventory' && encoded.carId === '43', 'encoded #inventory%3Fcar%3D43 still opens the car');

const dual = parseRoute({ pathname: '/inventory/43', hash: '#/inventory/43', search: '' });
ok(dual.page === 'inventory' && dual.carId === '43', 'path + #/inventory/43 dual-write still opens the car');

const hashOnly = parseRoute({ pathname: '/', hash: '#/inventory/43', search: '' });
ok(hashOnly.page === 'inventory' && hashOnly.carId === '43', '#/inventory/43 (no question mark) opens the car');

const stripped = parseRoute({ pathname: '/', hash: '#inventory', search: '' });
ok(stripped.page === 'inventory' && !stripped.carId, 'stripped #inventory is the list when nothing is saved');

const legacySlash = parseRoute({ pathname: '/', hash: '#inventory/44', search: '' });
ok(legacySlash.page === 'inventory' && legacySlash.carId === '44', 'legacy #inventory/44 still opens the car');

ok(parseRoute({ pathname: '/', hash: '#contact', search: '' }).page === 'contact', 'legacy #contact still works');
ok(parseNavTarget('inventory?car=51').carId === '51', 'navigate("inventory?car=51") parses');
ok(parseNavTarget('inventory').page === 'inventory' && !parseNavTarget('inventory').carId, 'navigate("inventory") is the list');
ok(hrefFor('inventory', '43') === '/inventory/43', 'href for a car is a real path');
ok(hashFor('inventory', '43') === '#/inventory/43', 'hash for a car never contains ?');
ok(!hashFor('inventory', '43').includes('?'), 'vehicle hash has no question mark');
ok(hrefFromTarget('inventory?car=43') === '/inventory/43', 'old navigate target becomes /inventory/43');
ok(canonicalHref({ pathname: '/', hash: '#inventory?car=43', search: '' }) === '/inventory/43#/inventory/43', 'canonical upgrade writes path and safe hash');
ok(canonicalHref({ pathname: '/inventory/43', hash: '', search: '?embed=1' }) === '/inventory/43?embed=1#/inventory/43', 'embed query is preserved next to the hash');

// ---- Brand filter: /cars/toyota (was /inventory?make=Toyota) --------------
// The header's Brands dropdown must produce a real link that survives a
// refresh, a new tab and a copy/paste — not an in-memory "pending" variable.
//
// 2026-10-03 (SEO): brand links became crawlable landing paths, because a
// query-string view can never rank on its own or be listed in the sitemap.
// Old ?make= URLs still parse (see brandQuery below) and canonicalise to
// the path, so no inbound link breaks.
ok(makeFrom('Toyota') === 'Toyota', 'makeFrom keeps a real brand');
ok(makeFrom('All') === null && makeFrom('') === null && makeFrom(null) === null, 'makeFrom drops the "All" placeholder');
ok(inventoryHref('Toyota') === '/cars/toyota', 'brand link is an indexable landing path');
ok(inventoryHref('All') === '/inventory', '"All brands" links to the plain list');
ok(inventoryHref('Mercedes-Benz') === '/cars/mercedes-benz', 'hyphenated brands slug cleanly');
ok(inventoryHref('Toyota', 'Land Cruiser') === '/cars/toyota/land-cruiser', 'model links get their own landing path');

// The landing path round-trips: URL → make → same landing path.
const landing = parseRoute({ pathname: '/cars/toyota/land-cruiser', hash: '', search: '' });
ok(landing.page === 'inventory' && landing.make === 'Toyota' && landing.model === 'land cruiser',
  '/cars/toyota/land-cruiser parses make and model');
ok(parseRoute({ pathname: '/cars/mercedes-benz', hash: '', search: '' }).make === 'Mercedes-Benz',
  'a hyphenated brand slug survives the round trip');
ok(parseRoute({ pathname: '/cars', hash: '', search: '' }).page !== 'inventory',
  '/cars without a brand is not a landing page');

// Machinery type pages.
const mExc = parseRoute({ pathname: '/machinery/excavators', hash: '', search: '' });
ok(mExc.page === 'machinery' && mExc.machineType === 'excavators', '/machinery/excavators carries the type');
ok(parseRoute({ pathname: '/machinery', hash: '', search: '' }).machineType === null,
  'the machinery hub carries no type');

const brandQuery = parseRoute({ pathname: '/inventory', hash: '', search: '?make=Toyota' });
ok(brandQuery.page === 'inventory' && brandQuery.make === 'Toyota' && !brandQuery.carId, '/inventory?make=Toyota carries the brand filter');
ok(parseNavTarget('/inventory?make=Nissan').make === 'Nissan', 'navigate("/inventory?make=Nissan") parses the brand');
ok(parseNavTarget('inventory?make=Nissan').make === 'Nissan', 'navigate("inventory?make=Nissan") parses the brand');
ok(hrefFromTarget('inventory?make=Nissan') === '/inventory?make=Nissan', 'brand navigate target becomes a shareable href');
ok(!hashFor('inventory', null).includes('?'), 'brand hash still never contains ?');
ok(!hrefFromTarget('inventory?make=Nissan').includes('#'), 'brand href keeps the filter out of the hash');

const brandAndCar = parseRoute({ pathname: '/inventory/43', hash: '', search: '?make=Toyota' });
ok(!brandAndCar.make && brandAndCar.carId === '43', 'a car deep link ignores the brand filter behind it');

ok(canonicalHref({ pathname: '/inventory', hash: '', search: '?make=Toyota&embed=1' }) === '/inventory?make=Toyota&embed=1#/inventory', 'canonical keeps a legacy brand query with other params');

// `?q=` is the SearchAction entry point (seo.js WebSite node): every search
// phrase shows the same inventory, so the canonical must drop the query —
// one indexable page, not one thin page per phrase.
ok(canonicalHref({ pathname: '/inventory', hash: '', search: '?q=land+cruiser' }) === '/inventory#/inventory', 'a SearchAction query canonicalises to the clean inventory page');
ok(canonicalHref({ pathname: '/inventory', hash: '', search: '?q=corolla&make=Toyota' }) === '/inventory?make=Toyota#/inventory', 'dropping q never loses the brand filter next to it');

// writeLocation must persist the filter (and clear it when we leave the list).
const store = { [LAST_VEHICLE_KEY]: '51' };
globalThis.sessionStorage = {
  getItem: k => store[k] || null,
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
let pushed = '';
globalThis.location = { pathname: '/', search: '', hash: '', origin: 'https://ar7traders.com' };
globalThis.history = { pushState: (s, t, url) => { pushed = url; }, replaceState: (s, t, url) => { pushed = url; } };
ok(writeLocation('inventory', null, { make: 'Toyota' }) === '/cars/toyota#/inventory', 'writeLocation writes the landing path for a brand');
ok(pushed === '/cars/toyota#/inventory', 'the landing path reaches history.pushState');
ok(writeLocation('inventory', null, { make: 'Toyota', model: 'prius' }) === '/cars/toyota/prius#/inventory', 'model landing survives the initial history write');
ok(parseRoute({pathname:'/cars/toyota/prius', hash:'#/inventory', search:''}).model === 'prius', 'model landing survives a refresh');
location.pathname = '/inventory'; location.search = '?make=Toyota'; location.hash = '#/inventory';
ok(writeLocation('inventory', null) === '/inventory#/inventory', 'leaving a brand clears ?make from the URL');
location.search = ''; location.hash = '';
ok(writeLocation('inventory', '43', { make: 'Toyota' }) === '/inventory/43#/inventory/43', 'opening a car drops the brand filter from the URL');
ok(parseRoute({ pathname: '/inventory', hash: '', search: '?make=Toyota' }, { restoreOnReload: true }).carId === null, 'a brand link is never hijacked by the last-open vehicle');
// The language variant (?lang=ur — 2026-11 international SEO) must survive
// navigation: writeLocation rebuilds the query from location.search and may
// only ever drop `car` and `make`. An Urdu reader who taps Contact must not
// be flipped back to English by the router.
location.pathname = '/'; location.search = '?lang=ur'; location.hash = '';
ok(writeLocation('contact', null) === '/contact?lang=ur#/contact', 'writeLocation carries the ?lang= language variant across navigation');
ok(writeLocation('inventory', '43') === '/inventory/43?lang=ur#/inventory/43', 'opening a car keeps the language variant too');
location.search = '';

// ---- the China car is route state (2026-12-13) ----------------------------
// Owner: "from a china car page I click Inventory, then China cars and it does
// not come back". The open car lives in `?ref=`; the route has to read it, the
// write has to be able to clear it, and `?ref=` is ALSO the referral share-code
// parameter — so the two are told apart by shape, never by position.
const lhdRoute = parseRoute({ pathname: '/left-hand-drive', search: '?ref=AR7-LHD-0007', hash: '' });
ok(lhdRoute.page === 'lhd' && lhdRoute.lhdRef === 'AR7-LHD-0007', 'the China route carries the open car');
ok(parseRoute({ pathname: '/left-hand-drive', search: '', hash: '' }).lhdRef === null, 'with no ref there is no open car');
ok(parseRoute({ pathname: '/inventory', search: '?ref=AR7-LHD-0007', hash: '' }).lhdRef === null,
  'and no other page inherits one');

location.pathname = '/left-hand-drive'; location.search = '?ref=AR7-LHD-0007'; location.hash = '';
ok(writeLocation('lhd', null, { lhdRef: null }) === '/left-hand-drive#/left-hand-drive',
  'China cars from a car page clears the ref (this is the dead end the owner hit)');
location.search = '?ref=AR7-LHD-0007';
ok(writeLocation('lhd', null, { lhdRef: 'AR7-LHD-0009' }) === '/left-hand-drive?ref=AR7-LHD-0009#/left-hand-drive',
  'opening another car writes that car');
location.search = '?ref=AR7-LHD-0007';
ok(writeLocation('lhd', null, {}) === '/left-hand-drive?ref=AR7-LHD-0007#/left-hand-drive',
  'boot and popstate keep the car they found (no lhdRef argument = not the caller’s business)');
ok(writeLocation('inventory', null, {}) === '/inventory#/inventory',
  'a car ref never rides along onto /inventory');
location.search = '?ref=AR7-7KQ2M';
ok(writeLocation('lhd', null, {}) === '/left-hand-drive?ref=AR7-7KQ2M#/left-hand-drive',
  'a referral share code is not a car ref and is left in place');
ok(writeLocation('inventory', null, {}) === '/inventory?ref=AR7-7KQ2M#/inventory',
  'a visitor who arrived through a share link keeps the code when they browse');
location.search = '';

// ---- a machine's own page is a real URL, not just renderable --------------
// Regression: clicking a machine used to write /machinery to the address bar
// and show the catalogue, because hrefFromTarget/writeLocation only knew car
// paths. The click-through itself is pinned in client-mount.test.jsx; these
// are the URL-shape guarantees underneath it.
ok(hrefFromTarget('/machinery/excavators/AR7-MC-001') === '/machinery/excavators/AR7-MC-001',
  'hrefFromTarget keeps a machine page path (so the <a href> a crawler follows is the machine)');
ok(hrefFromTarget('/machinery/excavators/AR7-MC-001?x=1#y') === '/machinery/excavators/AR7-MC-001',
  'a machine path survives query/hash noise');
ok(hrefFromTarget('/machinery/loaders/AR7-MC-007') === '/machinery/loaders/AR7-MC-007',
  'a specific machine in another type keeps its own path');
ok(hrefFromTarget('/machinery') === '/machinery' && hrefFromTarget('/machinery/loaders') === '/machinery/loaders',
  'the machinery hub and type pages keep their list paths');
location.pathname = '/machinery'; location.search = ''; location.hash = '';
ok(writeLocation('machinery', null, { machineType: 'excavators', machineRef: 'AR7-MC-001' }) === '/machinery/excavators/AR7-MC-001#/machinery',
  'writeLocation writes the machine path, so refresh and share land on the machine');
ok(pushed === '/machinery/excavators/AR7-MC-001#/machinery', 'the machine path reaches history.pushState');
ok(writeLocation('machinery', null, { machineType: 'excavators' }) === '/machinery/excavators#/machinery',
  'a type link still writes the type page');
ok(writeLocation('machinery', null) === '/machinery#/machinery',
  'leaving a machine clears the type from the address bar');
ok(parseNavTarget('/machinery/excavators/AR7-MC-001').machineRef === 'AR7-MC-001',
  'navigate("/machinery/excavators/AR7-MC-001") carries the ref into the router');


// ---- one market's own URL (/destinations/kenya) ---------------------------
// 2026-10-08 (traffic): the hub's picker is a control on one page — invisible
// to a search engine. "import a used car from japan to kenya" needs a URL that
// can answer it, so each market gets a path, a canonical and a sitemap entry.
ok(parseRoute({ pathname: '/destinations/kenya', hash: '', search: '' }).destSlug === 'kenya',
  '/destinations/kenya carries the market slug');
ok(parseRoute({ pathname: '/destinations/united-kingdom', hash: '', search: '' }).destSlug === 'united-kingdom',
  'a two-word market keeps its hyphenated slug');
ok(parseRoute({ pathname: '/destinations', hash: '', search: '' }).destSlug === null,
  'the hub itself carries no slug, so it still renders the picker');
ok(parseRoute({ pathname: '/destinations/Kenya', hash: '', search: '' }).destSlug === 'kenya',
  'a capitalised market link resolves to the same slug');
ok(hrefFromTarget('/destinations/kenya') === '/destinations/kenya',
  'hrefFromTarget keeps the market path, so the <a href> a crawler follows is the market');
ok(hrefFromTarget('/destinations/kenya?x=1#y') === '/destinations/kenya',
  'and it survives query/hash noise');
ok(canonicalHref({ pathname: '/destinations/kenya', search: '', hash: '' }).startsWith('/destinations/kenya'),
  'one canonical per market — the hub and the market page never share one');
location.pathname = '/destinations'; location.search = ''; location.hash = '';
ok(writeLocation('destinations', null, { destSlug: 'kenya' }) === '/destinations/kenya#/destinations',
  'writeLocation writes the market path, so refresh and share land on the market');
ok(pushed === '/destinations/kenya#/destinations', 'the market path reaches history.pushState');
ok(writeLocation('destinations', null) === '/destinations#/destinations',
  'leaving a market clears the slug from the address bar');
ok(parseNavTarget('/destinations/pakistan').destSlug === 'pakistan',
  'navigate("/destinations/pakistan") carries the slug into the router');

store[LAST_VEHICLE_KEY] = '51'; // the writeLocation calls above clear it
const restored = parseRoute({ pathname: '/', hash: '', search: '' }, { restoreOnReload: true });
ok(restored.page === 'inventory' && restored.carId === '51', 'reload of / restores the last open vehicle');
const restoredHash = parseRoute({ pathname: '/', hash: '#inventory', search: '' }, { restoreOnReload: true });
ok(restoredHash.page === 'inventory' && restoredHash.carId === '51', 'reload of #inventory restores the last open vehicle');

// Once a tab has been reloaded once, performance.getEntriesByType('navigation')[0].type
// stays 'reload' for the lifetime of the tab. Explicit in-app navigation and
// popstate back to /inventory must NEVER be hijacked by sessionStorage.
globalThis.performance = { getEntriesByType: () => [{ type: 'reload' }] };
ok(parseNavTarget('inventory').carId === null, 'parseNavTarget("inventory") is never hijacked by reload navigation timing');
ok(parseNavTarget('/inventory').carId === null, 'parseNavTarget("/inventory") is never hijacked by reload navigation timing');
ok(hrefFromTarget('inventory') === '/inventory', 'hrefFromTarget("inventory") stays /inventory after a reload');
ok(parseRoute({ pathname: '/inventory', hash: '#/inventory', search: '' }).carId === null, 'parseRoute without restoreOnReload does not reopen the saved car on back navigation');
delete globalThis.performance;

const cars = [
  { id: 'uuid-43', make: 'Toyota', model: 'Harrier S', year: 2023, stock_no: '0710232A30260801W001', sort_order: 43 },
  { id: 1, make: 'Rolls-Royce', model: 'Ghost', year: 2023 }
];
ok(findCar(cars, '43')?.make === 'Toyota', 'find by sort_order when CRM keeps uuid ids');
ok(findCar(cars, 43)?.make === 'Toyota', 'find by number sort_order');
ok(findCar(cars, '0710232A30260801W001')?.id === 'uuid-43', 'find by stock number');
ok(findCar(cars, carSlug(cars[0]))?.id === 'uuid-43', 'find by slug');
ok(carRef(cars[0]) === '0710232A30260801W001', 'prefer stock number in the URL');
ok(carRef(cars[1]) === '1', 'fall back to id when no stock number');
ok(!findCar(cars, 'missing'), 'unknown ref returns null — do not silently pick another car');

// ---- retired page redirects -----------------------------------------------
// /japan-stock merged into /inventory: both the path and the legacy hash form
// must resolve to the inventory page, never to a dead route.
ok(parseRoute({ pathname: '/japan-stock', hash: '', search: '' }).page === 'inventory', '/japan-stock resolves to inventory');
ok(parseRoute({ pathname: '/', hash: '#/japan-stock', search: '' }).page === 'inventory', '#/japan-stock resolves to inventory');
ok(PAGE_REDIRECTS['japan-stock'] === 'inventory', 'PAGE_REDIRECTS maps japan-stock to inventory');
ok(![...PAGES].includes('japan-stock'), 'japan-stock is no longer a registered page');

// ---- a model in a market (§4.3 item 9) ------------------------------------
// /cars/toyota/harrier/kenya is one page with one URL. It must parse into the
// three parts, keep its own canonical, and never turn an unknown third segment
// into a dead end — an unknown country is the model page, which is what the
// address meant before the market pages existed.
const marketRoute = parseRoute({ pathname: '/cars/toyota/harrier/kenya', hash: '', search: '' });
ok(marketRoute.page === 'inventory', 'a model-in-a-market URL is the inventory page');
ok(marketRoute.make === 'Toyota' && marketRoute.model === 'harrier', 'with the make and model recovered');
ok(marketRoute.marketSlug === 'kenya' && marketRoute.market === 'Kenya', 'and the market named, not just slugged');
ok(hrefFromTarget('/cars/toyota/harrier/kenya') === '/cars/toyota/harrier/kenya', 'the path survives link normalisation');
ok(inventoryHref('Toyota', 'harrier', 'Kenya') === '/cars/toyota/harrier/kenya', 'and inventoryHref can build it');
ok(inventoryHref('Toyota', 'harrier') === '/cars/toyota/harrier', 'the model page is unchanged');
const unknownMarket = parseRoute({ pathname: '/cars/toyota/harrier/atlantis', hash: '', search: '' });
ok(unknownMarket.make === 'Toyota' && unknownMarket.model === 'harrier', 'an unknown market keeps the model page');
ok(!unknownMarket.market && !unknownMarket.marketSlug, 'and never invents a market');

console.log(failed ? `\n${failed} FAILURES` : '\nALL PASS');
process.exit(failed ? 1 : 0);
