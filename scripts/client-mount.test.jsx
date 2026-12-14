// Client-mount test: the site is rendered with the real react-dom client
// inside jsdom and then actually navigated. Server rendering cannot catch the
// class of bug this exists for — hook-order violations and state that breaks
// when a component re-renders with different props — because SSR only ever
// renders once.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'https://ar7traders.com/',
  pretendToBeVisual: true
});

// Install the jsdom globals before main.jsx is imported: it reads `document`
// at module scope. Some of these (navigator) are getter-only on Node 22.
const g = globalThis;
const setGlobal = (k, v) => {
  try { g[k] = v; }
  catch { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); }
};
setGlobal('window', dom.window);
setGlobal('document', dom.window.document);
setGlobal('navigator', dom.window.navigator);
setGlobal('location', dom.window.location);
setGlobal('history', dom.window.history);
setGlobal('HTMLElement', dom.window.HTMLElement);
setGlobal('Element', dom.window.Element);
setGlobal('Node', dom.window.Node);
setGlobal('Event', dom.window.Event);
setGlobal('MouseEvent', dom.window.MouseEvent);
setGlobal('CustomEvent', dom.window.CustomEvent);
setGlobal('KeyboardEvent', dom.window.KeyboardEvent);
setGlobal('PopStateEvent', dom.window.PopStateEvent);
setGlobal('getComputedStyle', dom.window.getComputedStyle);
setGlobal('requestAnimationFrame', cb => setTimeout(() => cb(Date.now()), 0));
setGlobal('cancelAnimationFrame', id => clearTimeout(id));
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);

// jsdom does not implement these; the site calls them on navigation.
dom.window.scrollTo = () => {};
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.matchMedia = dom.window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
// Records what each observer watches (never fires on its own), so a test can
// scroll one specific element "into view" by calling its callback.
const ioInstances = [];
dom.window.IntersectionObserver = class {
  constructor(cb) { this.cb = cb; this.targets = []; ioInstances.push(this); }
  observe(el) { this.targets.push(el); }
  unobserve() {}
  disconnect() { this.targets = []; }
  takeRecords() { return []; }
};
dom.window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
setGlobal('scrollTo', dom.window.scrollTo);
setGlobal('matchMedia', dom.window.matchMedia);
setGlobal('IntersectionObserver', dom.window.IntersectionObserver);
setGlobal('ResizeObserver', dom.window.ResizeObserver);

// main.jsx calls the bare `addEventListener` global (fine in a browser, where
// it is window's); jsdom only puts it on the window object.
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('dispatchEvent', dom.window.dispatchEvent.bind(dom.window));

// jsdom ships a real localStorage/sessionStorage for the url we gave it.
setGlobal('localStorage', dom.window.localStorage);
setGlobal('sessionStorage', dom.window.sessionStorage);
let resolveArticles;
const articleResponse = new Promise(resolve => { resolveArticles = resolve; });
setGlobal('fetch', url => {
  if (String(url).includes('entity=articles')) return articleResponse;
  // An unrelated stalled stock feed must not prevent article hydration.
  if (String(url).includes('/api/goonet-stock?')) return new Promise(() => {});
  return Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });
});

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { App } = await import('../src/main.jsx');
const { CurrencyProvider } = await import('../src/currency.jsx');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };

// Anything React or the app logs as an error is a failure: "rendered fewer
// hooks than expected" surfaces exactly this way.
const errors = [];
const realError = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ')); };
const crash = () => document.body.textContent.includes('The page failed to load');
// Only ever assert on our own root's markup.
const html = () => document.body.innerHTML;

function newContainer() {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

async function boot() {
  const root = createRoot(newContainer());
  await act(async () => { root.render(React.createElement(CurrencyProvider, null, React.createElement(App))); });
  return root;
}

const goto = async (path) => {
  await act(async () => {
    dom.window.history.pushState({}, '', path);
    dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate', { state: {} }));
  });
};

const clickLink = async (selectorText) => {
  const links = [...document.querySelectorAll('a')];
  const el = links.find(a => (a.textContent || '').trim() === selectorText);
  if (!el) return false;
  await act(async () => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  return true;
};

const root = await boot();
let unmounted = false;
ok(!crash(), 'the site mounts without the boot error boundary');
ok(document.querySelector('.site'), 'the site shell renders');
{
  await goto('/news/live-article-from-the-database');
  ok(!!document.querySelector('.article-missing'), 'a not-yet-loaded live article initially uses the fallback state');
  await act(async () => {
    resolveArticles({ok: true, json: async () => [
      {id:'live-news-test', title:'Live article from the database', category:'MARKET WATCH', date:'Nov 16, 2026', read_min:3, image:'/assets/og/help.jpg', excerpt:'Published test guide', body:'Live article body.', published:true},
      {id:'private-news-test', title:'Unpublished test draft', category:'MARKET WATCH', body:'Private draft', published:false}
    ]});
    await new Promise(r => setTimeout(r, 50));
  });
  ok(document.querySelector('.news-article h2')?.textContent === 'Live article from the database', 'live article deep link loads after the article response, even while stock is stalled');
  await goto('/news');
  ok([...document.querySelectorAll('.news-card h2')].some(el => el.textContent === 'Live article from the database'), 'published database article appears on the public guide list');
  ok(!document.body.textContent.includes('Unpublished test draft'), 'unpublished articles are not displayed');
  ok([...document.querySelectorAll('.news-card h2')].some(el => el.textContent === 'Checking your Japanese vehicle export documents'), 'built-in guides remain available alongside live articles');
  await goto('/');
}
{
  // 2026-10-07 hero rebuild: the `.hero-vignettes` chip pair is gone. Both
  // desks are still one click away — as the hero's own two CTA anchors, which
  // unlike the old `onClick={()=>go('inventory')}` button are real hrefs, so
  // Ctrl/Cmd-click, middle-click and crawlers all work.
  // 2026-11-10 hero v3: the CTA row moved into the stage foot band under the
  // photograph, merged with the facts chips into one horizontal strip.
  const stockLinks = [...document.querySelectorAll('.hero .stage-foot .hero-cta a')];
  ok(stockLinks.length === 2, `the hero CTA row is two real anchors (got ${stockLinks.length})`);
  ok(stockLinks[0]?.getAttribute('href') === '/inventory' && stockLinks[1]?.getAttribute('href') === '/machinery',
    'both desks are keyboard-focusable same-site anchors to their real pages');
  ok(stockLinks.every(a => a.classList.contains('primary') || a.classList.contains('ghost-btn')),
    'the two anchors keep the hero CTA styling, not a bare text link');
  ok(!document.querySelector('.hero-copy .hero-vignettes'),
    'the duplicated vignette chips no longer float over the photograph');
  // 2026-11-10 hero v3: the facts row lives in the stage's foot band under
  // the photograph (.stage-foot) — nothing is layered on the stage photograph.
  const facts = document.querySelector('.hero .stage-foot .hero-facts');
  ok(!!facts, 'the hero renders its facts row inside the stage foot band');
  ok(!!facts?.querySelector('.route-strip') && !!facts?.querySelector('.auction-chip'),
    'the facts row carries the shipping-lane strip and the next-auction chip');
  ok(!document.querySelector('.hero-visual .floating-card') && !document.querySelector('.hero-visual .floating-badge'),
    'no card or badge is absolutely positioned on the vehicle photograph');
  ok(!document.querySelector('.hero-visual .spark'), 'the six decorative sparkles are gone from the photo box');
  ok((facts?.textContent || '').includes('Shipping lane · ') && (facts?.textContent || '').includes('Next auction · '),
    'both facts cards label themselves');
  // 2026-11-09 (owner direction): the "sample" tag was removed from both cards.
  ok((facts?.querySelectorAll('.card-demo') || []).length === 0,
    'neither facts card carries the retired "sample" tag');
  const counter = document.querySelector('.hero-card .car-counter');
  const before = counter?.textContent.trim();
  const next = document.querySelector('.hero-carousel-controls button[aria-label="Next"]');
  ok(!!next, 'the stock visual exposes an accessible next control');
  if (next) await act(async () => { next.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  ok(!!counter && counter.textContent.trim() !== before, 'the next control changes the featured stock slide');
  const previous = document.querySelector('.hero-carousel-controls button[aria-label="Prev"]');
  ok(!!previous, 'the stock visual exposes an accessible previous control');
  if (previous) await act(async () => { previous.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
}

// Homepage car actions remain independent of the full-card detail link.
{
  const card = document.querySelector('#inventory .home-car-card');
  const cover = card?.querySelector('.home-car-cover-link');
  const detail = card?.querySelector('.home-car-details');
  const wa = card?.querySelector('.card-wa');
  const offer = card?.querySelector('.card-offer');
  const fav = card?.querySelector('.fav');
  const href = cover?.getAttribute('href');
  const ref = href?.split('/').pop();
  ok(!!card && !!href && detail?.getAttribute('href') === href, 'home vehicle card and Details link target the same real vehicle');
  ok(wa?.tagName === 'A' && wa.target === '_blank' && wa.rel.includes('noopener') && decodeURIComponent(wa.href).includes(ref), 'WhatsApp is a safe link prefilled with the selected stock reference');
  ok(!!offer && !!fav && !card.querySelector('a button, a a'), 'offer and favourite controls are not nested inside links');
  if (fav) {
    const before = fav.getAttribute('aria-pressed');
    await act(async () => { fav.click(); });
    ok(fav.getAttribute('aria-pressed') !== before && location.pathname === '/', 'favourite toggles without navigating');
    await act(async () => { fav.click(); });
  }
  if (offer) {
    await act(async () => { offer.click(); await new Promise(r => setTimeout(r, 250)); });
    ok(location.pathname === '/' && !!document.querySelector('.enquiry-modal'), 'Make offer opens a dialog without navigating');
    ok(document.querySelector('.enquiry-modal input[name="stock_ref"]')?.value === ref && document.querySelector('.enquiry-modal input[name="vehicle_interest"]')?.value.includes(ref), 'offer form carries the exact vehicle reference');
    await act(async () => { document.querySelector('.enquiry-modal .modal-x')?.click(); });
  }
  if (detail) {
    await act(async () => { detail.dispatchEvent(new dom.window.MouseEvent('click', {bubbles:true, cancelable:true})); });
    ok(location.pathname === href, 'Details opens the selected vehicle');
    await goto('/');
  }
}

// ---- navigate every route, back and forth ----------------------------------
// path -> text that must be on screen once we get there. Without this, a
// navigation that silently fails would pass the "keeps the app alive" check.
const ROUTES = [
  ['/', 'Any vehicle. Any machine.'], // 2026-11-10 round 5: headline rewritten — scope in six words, drive sides live in the lead
  ['/inventory', 'inv-toolbar'],
  ['/japan-stock', 'inv-toolbar'],   // retired page: resolves to the merged /inventory list
  ['/services', 'AR7 SERVICE'],
  ['/machinery', 'Machines sourced from China'],
  ['/japan-stock', 'inv-toolbar'],
  ['/brands', 'brands'],
  ['/tools', 'Calculator'],
  ['/auction', 'AUCTION'],
  ['/shipping', 'One clear route'],
  ['/howbuy', 'Tell us the car'],
  ['/news', 'NEWS'],
  ['/reviews', 'Verified Buyer Feedback'],
  ['/faq', 'POPULAR QUESTIONS'],
  ['/about', 'ABOUT'],
  ['/contact', 'Contact'],
  // 2026-11-08: the hub's kicker dropped the word "demo" from visible copy.
  ['/destinations', 'ROUTE FINDER'],
  // 2026-10-08: each market has its own page; mounting it must show that
  // market's H1, not the hub's picker.
  ['/destinations/kenya', 'Import a used car from Japan to Kenya'],
  ['/destinations/united-kingdom', 'Import a used car from Japan to United Kingdom'],
  ['/world', 'world-page'],
  ['/account', 'AR7'],
  ['/studio', 'AR7'],
  ['/portal', 'portal-demo'],
  ['/japan-stock', 'inv-toolbar'],
  ['/crm', 'crm-'],
  ['/inventory', 'inv-toolbar'],
  ['/services', 'AR7 SERVICE']
];
for (const [path, marker] of ROUTES) {
  await goto(path);
  const markup = document.body.innerHTML;
  ok(!crash(), `navigating to ${path} keeps the app alive`);
  ok(markup.includes(marker), `${path} actually shows its own content ("${marker}")`);
}
// Google sign-in is deferred: neither account tab should offer the option.
await goto('/account');
ok(!document.body.textContent.includes('Continue with Google'), 'login does not show the deferred Google option');
const signupTab = document.querySelector('.account-tabs button');
if (signupTab) await act(async () => { signupTab.dispatchEvent(new dom.window.MouseEvent('click', {bubbles:true})); });
ok(!!document.querySelector('input[name="password"]') && !document.body.textContent.includes('Continue with Google'),
  'signup keeps its email/password form without the Google option');
ok(errors.filter(e => /hook|Hooks|reusable|rendered fewer/i.test(e)).length === 0,
  `no hook-order violations while navigating${errors.some(e => /hook/i.test(e)) ? ' — ' + errors.find(e => /hook/i.test(e)) : ''}`);

// ---- the header actually drives navigation ---------------------------------
{
  await goto('/');
  // Japan dealer stock is now in the Inventory dropdown
  const invBtn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim().startsWith('Inventory'));
  ok(!!invBtn, 'the Inventory dropdown button exists');
  if (invBtn) {
    await act(async () => { invBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
    ok(invBtn.getAttribute('aria-expanded') === 'true', 'clicking Inventory sets aria-expanded');
    // /japan-stock is retired: the dropdown carries no link to it any more,
    // and imported dealer cars live in All Inventory.
    const jpLink = [...document.querySelectorAll('.inventory-panel a')].find(a => (a.textContent || '').trim() === 'Japan dealer stock');
    ok(!jpLink, 'the retired Japan dealer stock page is no longer linked from the Inventory dropdown');
    const invLink = [...document.querySelectorAll('.inventory-panel a')].find(a => (a.textContent || '').trim() === 'All Inventory');
    ok(!!invLink, 'All Inventory is in the Inventory dropdown');
    if (invLink) {
      await act(async () => { invLink.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
      ok(location.pathname === '/inventory' || document.body.innerHTML.includes('inv-toolbar'),
        'clicking All Inventory lands on the merged inventory page');
    }
    await act(async () => { document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    ok(invBtn.getAttribute('aria-expanded') === 'false', 'Escape closes the Inventory panel');
  }
  ok(!crash(), 'the app survives the click-driven navigation');
}

// ---- the dropdowns open and close ------------------------------------------
{
  await goto('/');
  const btn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim().startsWith('Brands'));
  ok(!!btn, 'the Brands dropdown button exists');
  if (btn) {
    await act(async () => { btn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
    ok(btn.getAttribute('aria-expanded') === 'true', 'clicking Brands sets aria-expanded');
    ok(!!document.querySelector('.brands-panel a'), 'the Brands panel lists brand links');
    await act(async () => { document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    ok(btn.getAttribute('aria-expanded') === 'false', 'Escape closes the Brands panel');
  }
  const moreBtn = [...document.querySelectorAll('.nav-more > button')][0];
  ok(!!moreBtn, 'the More dropdown button exists');
  if (moreBtn) {
    await act(async () => { moreBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
    ok(moreBtn.getAttribute('aria-expanded') === 'true' && document.querySelector('.nav-more')?.classList.contains('open'),
      'clicking More opens the More dropdown');
    const destLink = document.querySelector('.more-panel a[href="/destinations"]');
    if (destLink) {
      destLink.focus();
      await act(async () => { destLink.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
      ok(moreBtn.getAttribute('aria-expanded') === 'false' && !document.querySelector('.nav-more')?.classList.contains('open'),
        'clicking a dropdown link closes the dropdown on the next page');
      ok(!document.querySelector('.nav-more')?.contains(document.activeElement),
        'clicking a dropdown link blurs focus inside the dropdown so it never stays stuck open');
    }
  }
}

// Model landing routes keep their full URL across navigation, hash updates and remount.
{
  await goto('/cars/toyota/prius');
  ok(location.pathname === '/cars/toyota/prius', 'popstate preserves the model landing path');
  await act(async () => { location.hash = '#/inventory'; dom.window.dispatchEvent(new dom.window.HashChangeEvent('hashchange')); });
  ok(location.pathname === '/cars/toyota/prius', 'hash handling preserves the model landing path');
  const modelRoot = await boot();
  ok(location.pathname === '/cars/toyota/prius', 'initial mount and refresh preserve the model landing path');
  await act(async () => { modelRoot.unmount(); });
  await goto('/inventory');
  await goto('/cars/toyota/prius#/inventory');
  ok(location.pathname === '/cars/toyota/prius', 'returning to the model page preserves the path');
}

// Every car card says the inspection option out loud (§4.2 item 8). The
// inventory and the Japan catalogue share VehicleCard, so one pass over the
// rendered grid covers both page families.
{
  await goto('/inventory');
  const cards = [...document.querySelectorAll('a.car-card')];
  ok(cards.length > 0, 'the inventory renders car cards');
  ok(cards.every(c => c.querySelector('.inspection-badge')),
    'every car card says "Inspection available"');
  const badge = cards[0]?.querySelector('.inspection-badge');
  ok((badge?.getAttribute('aria-label') || '') === 'Third-party inspection available before payment, on request',
    'with the full sentence for a screen reader — the words on the card stay short');
}

// The showroom must not bury Japan inventory under every curated car.
// 2026-11-29: /inventory now opens on "Newest listed first", so the curated
// showroom block is reached by choosing Featured — the feature is kept, it is
// just no longer the default order.
{
  await goto('/inventory');
  const sortSelect = () => [...document.querySelectorAll('.inv-facets select')]
    .find(el => el.getAttribute('aria-label') === 'Sort filter');
  const chooseSort = async value => {
    const select = sortSelect();
    if (!select) return;
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set;
    await act(async () => {
      setter.call(select, value);
      select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    });
  };
  ok(!!sortSelect() && sortSelect().value === 'Newest listed',
    'the inventory opens on newest-listed first');
  await chooseSort('Featured');
  let showroom = document.querySelector('.showroom-group');
  ok(!!showroom && showroom.querySelectorAll('.car-card').length === 6, 'showroom initially renders six cards');
  let more = showroom?.querySelector('.showroom-more button');
  ok(!!more && /View more/.test(more.textContent), 'showroom offers a view-more action');
  if (more) await act(async () => { more.dispatchEvent(new dom.window.MouseEvent('click', {bubbles:true})); });
  ok(showroom?.querySelectorAll('.car-card').length === 12, 'view more adds six cards');
  more = showroom?.querySelector('.showroom-more button');
  if (more && /View more/.test(more.textContent)) await act(async () => { more.dispatchEvent(new dom.window.MouseEvent('click', {bubbles:true})); });
  more = showroom?.querySelector('.showroom-more button');
  ok(!!more && /Show fewer/.test(more.textContent), 'expanded showroom can be collapsed');
  if (more) await act(async () => { more.dispatchEvent(new dom.window.MouseEvent('click', {bubbles:true})); });
  ok(showroom?.querySelectorAll('.car-card').length === 6, 'collapse restores six cards');
  await chooseSort('Newest listed');   // leave the page as a visitor finds it
  ok(!document.querySelector('.showroom-group'), 'and newest-listed puts the merged list back');
}

// ---- back navigation from a car details page returns to inventory ----------
{
  const { cars } = await import('../src/main.jsx');
  const stock = cars[0].stock_no;
  // Simulate a tab that was reloaded earlier in its lifetime.
  const origPerf = dom.window.performance.getEntriesByType;
  dom.window.performance.getEntriesByType = type => (type === 'navigation' ? [{ type: 'reload' }] : []);
  try {
    await goto('/inventory/' + encodeURIComponent(stock));
    ok(!!document.querySelector('.detail-page'), 'opening a vehicle renders .detail-page');
    const gallery = document.querySelector('.detail-gallery');
    ok(!!gallery && !gallery.querySelector('.detail-orb, .hero-orb'), 'vehicle detail photos no longer carry the decorative globe');
    ok(!!gallery?.querySelector('.detail-main-image img') && !!gallery.querySelector('.detail-gallery-toolbar .gallery-expand'),
      'the main vehicle photo and enlarge control remain available');
    const nextPhoto = gallery?.querySelector('.detail-gallery-toolbar .gallery-arrow.next');
    const mainPhoto = gallery?.querySelector('.detail-main-image img');
    ok(gallery?.querySelectorAll('.detail-main-image button').length === 0, 'the main image has no duplicate overlay arrows');
    if (nextPhoto && mainPhoto) {
      const before = mainPhoto.getAttribute('src');
      await act(async () => { nextPhoto.dispatchEvent(new dom.window.MouseEvent('click', {bubbles:true})); });
      const after = mainPhoto.getAttribute('src');
      ok(before !== after, 'clicking the gallery toolbar next arrow changes the vehicle photo');
      await act(async () => { window.dispatchEvent(new dom.window.KeyboardEvent('keydown', {key:'ArrowLeft',bubbles:true,cancelable:true})); });
      ok(mainPhoto.getAttribute('src') === before, 'keyboard left arrow returns to the previous photo');
    } else ok(false, 'multiple-photo vehicle shows a next arrow in the gallery toolbar');
    const nextVehicle = document.querySelector('.detail-vehicle-nav button:last-child');
    ok(!!nextVehicle && !nextVehicle.disabled, 'vehicle details offer a next vehicle control');
    if(nextVehicle && !nextVehicle.disabled){
      await act(async()=>{nextVehicle.dispatchEvent(new dom.window.MouseEvent('click',{bubbles:true}));});
      ok(dom.window.location.pathname.includes(encodeURIComponent(cars[1].stock_no)), 'next vehicle opens the next inventory listing');
      await goto('/inventory/' + encodeURIComponent(stock));
    }
    const enlarge = document.querySelector('.detail-gallery .gallery-expand');
    if (enlarge) await act(async () => { enlarge.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
    ok(!!document.querySelector('.photo-viewer[role="dialog"]'), 'the gallery zoom/lightbox still opens from vehicle details');
    // 2026-12-12: the viewer is index-controlled, so Enlarge must open on the
    // photograph the gallery is showing -- not the first one, and not the one the
    // visitor looked at five seconds ago.
    {
      const viewerPhoto = document.querySelector('.photo-viewer .photo-viewer-img');
      const galleryPhoto = document.querySelector('.detail-gallery .detail-main-image img');
      const shownSrc = viewerPhoto?.getAttribute('src') || '';
      const gallerySrc = galleryPhoto?.getAttribute('src') || '';
      const same = shownSrc && gallerySrc && (shownSrc.split('?')[0].endsWith(gallerySrc.split('?')[0].split('/').pop()));
      ok(same, `zooming opens on the photo being shown (${shownSrc.split('/').pop()} vs ${gallerySrc.split('/').pop()})`);
    }
    const closeLightbox = document.querySelector('.photo-viewer-close');
    if (closeLightbox) await act(async () => { closeLightbox.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
    ok(!document.querySelector('.photo-viewer'), 'the zoom/lightbox still closes normally');
    const backBtn = document.querySelector('.detail-page .back-btn');
    ok(!!backBtn, 'vehicle detail page renders the Back to inventory control');
    if (backBtn) {
      await act(async () => { backBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
      ok(!document.querySelector('.detail-page') && dom.window.location.pathname === '/inventory',
        'clicking Back to inventory leaves the detail page and returns to /inventory even after a tab reload');
    }
    // Also verify browser Back (popstate) from a vehicle detail page.
    await goto('/inventory/' + encodeURIComponent(stock));
    ok(!!document.querySelector('.detail-page'), 're-opening a vehicle renders .detail-page');
    await goto('/inventory');
    ok(!document.querySelector('.detail-page') && dom.window.sessionStorage.getItem('ar7-open-vehicle') === null,
      'browser Back (popstate) to /inventory closes the vehicle detail page and clears ar7-open-vehicle');
  } finally {
    dom.window.performance.getEntriesByType = origPerf;
  }
}

// ---- clicking a machine opens its own page (not the catalogue) -------------
// Regression, 2026-10-03: the machinery cards rendered hrefs and were clickable,
// but the router only knew car paths — so a click rewrote the address bar to
// /machinery and the machine's page never appeared. The owner reported exactly
// that symptom. This test clicks a real card and follows a real related-machines
// link, and asserts the URL and the detail markup both change.
{
  const { MACHINES } = await import('../src/machinery-data.js');
  const first = MACHINES.find(m => m.photosPending !== true && MACHINES.some(o => o.ref === m.ref));
  const path = '/machinery/excavators/' + encodeURIComponent('AR7-MC-001');

  await goto('/machinery');
  ok(!!document.querySelector('.mch-card'), 'the machinery catalogue renders machine cards');
  // AUDIT-2026-12-12-QA-GROWTH.md §4.2 item 8: the pre-purchase inspection used
  // to be mentioned only inside the enquiry flow. Every machine card now says so,
  // with the full sentence behind it for a screen reader.
  {
    const mch = [...document.querySelectorAll('.mch-card')];
    ok(mch.length > 0 && mch.every(c => c.querySelector('.inspection-badge')),
      'every machine card says "Inspection available"');
    const badge = mch[0]?.querySelector('.inspection-badge');
    ok(/Inspection available/.test(badge?.textContent || ''), 'in those words');
    ok((badge?.getAttribute('aria-label') || '') === 'Third-party inspection available before payment, on request',
      'and says who inspects and when it is paid for');
  }
  // 2026-11-29: machines now lead with the newest listing (the highest
  // reference on the built-in catalogue), so the test follows the card for
  // AR7-MC-001 wherever it sits rather than assuming the first card is it.
  const links = [...document.querySelectorAll('.mch-view, .mch-photo-link')];
  const card = links.find(a => a.getAttribute('href') === path) || links[0];
  ok(!!card, 'a machine card exposes a "View machine" link with a real href');
  ok((card?.getAttribute('href') || '') === path,
    `every card links to the machine's own page (AR7-MC-001 → ${path})`);

  if (card) {
    await act(async () => { card.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
  }
  ok(dom.window.location.pathname === path,
    `clicking a machine navigates to its page (${dom.window.location.pathname})`);
  ok(!!document.querySelector('.mch-detail-page'),
    'the machine detail page renders after the click');
  ok(document.body.textContent.includes('AR7-MC-001'),
    'the detail page shows the machine reference, not the catalogue');
  // 2026-12-12 (owner, picture 3): the machine page had a bare photo over a grid
  // of 15 thumbnails. It now carries the car pages' gallery: counter, arrows,
  // Enlarge, and one strip of extra photos.
  {
    const machineGallery = document.querySelector('.mch-detail-page .detail-gallery');
    ok(!!machineGallery, 'the machine page uses the shared gallery, not its old grid');
    ok(!document.querySelector('.mch-detail-page .mch-detail-strip'), 'the wrapping thumbnail grid is gone');
    ok(/\d+\s*\/\s*\d+/.test(machineGallery?.querySelector('.gallery-count')?.textContent || ''),
      `the counter reads "n / m" (${machineGallery?.querySelector('.gallery-count')?.textContent})`);
    const strip = machineGallery?.querySelector('.detail-thumbs');
    ok(!!strip && strip.children.length > 1, 'extra photos sit in one strip');
    const machineNext = machineGallery?.querySelector('.gallery-arrow.next');
    const machineMain = machineGallery?.querySelector('.detail-main-image img');
    const beforeShot = machineMain?.getAttribute('src') || '';
    if (machineNext) await act(async () => { machineNext.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
    ok(machineMain && (machineMain.getAttribute('src') || '') !== beforeShot,
      'the machine next arrow changes the photograph');
    const enlargeMachine = machineGallery?.querySelector('.gallery-expand');
    if (enlargeMachine) await act(async () => { enlargeMachine.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
    ok(!!document.querySelector('.photo-viewer[role="dialog"]'), 'and Enlarge opens the viewer on a machine');
    const machineViewerPhoto = document.querySelector('.photo-viewer .photo-viewer-img');
    const machineShown = (machineMain?.getAttribute('src') || '').split('/').pop();
    const machineZoomed = (machineViewerPhoto?.getAttribute('src') || '').split('/').pop();
    ok(!!machineViewerPhoto && machineZoomed === machineShown,
      `with the photograph the gallery is showing, not the first one (${machineZoomed} vs ${machineShown})`);
    const machineClose = document.querySelector('.photo-viewer-close');
    if (machineClose) await act(async () => { machineClose.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
    ok(!document.querySelector('.photo-viewer'), 'the machine viewer closes again');
    ok(!/China, China/.test(document.body.textContent), 'the location is not printed twice as "China, China"');
  }

  // Related machines on that page are links to other machines, and they work
  // in-app without a reload.
  const related = document.querySelector('.mch-related-card');
  ok(!!related, 'the detail page offers related machines');
  const relatedHref = related?.getAttribute('href') || '';
  if (related) {
    await act(async () => { related.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    ok(dom.window.location.pathname === relatedHref && relatedHref !== path,
      `a related-machine link opens that machine (${dom.window.location.pathname})`);
    ok(!!document.querySelector('.mch-detail-page'), 'and still renders a machine detail page');
  }

  // The detail page's enquiry buttons must actually open the dialog — the
  // owner reported "Request a quotation" doing nothing in production
  // (2026-11-04; a stale-deploy chunk failure). This pins the happy path end
  // to end: click → enquiry dialog with the machinery copy.
  await goto(path);
  ok(!!document.querySelector('.mch-crumbs'),
    'the machine page shows a breadcrumb trail (Machinery / type / ref)');
  // 2026-12-12: the machine page now mounts the car pages' own action stack,
  // so the enquiry button reads "Enquire now" like Japan and China cars do.
  const quoteBtn = [...document.querySelectorAll('.detail-actions button')].find(b => (b.textContent || '').trim().startsWith('Enquire now'));
  ok(!!quoteBtn, 'the detail page offers the enquiry button the car pages use');
  if (quoteBtn) {
    await act(async () => { quoteBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    await act(async () => { await new Promise(r => setTimeout(r, 250)); });
    ok(!!document.querySelector('.modal-backdrop'), 'clicking it opens the enquiry dialog');
    ok(document.body.textContent.includes('Request a machinery quotation'),
      'and the dialog carries the machinery-desk copy, not the generic contact form');
    const closeBtn = document.querySelector('.modal-x');
    if (closeBtn) await act(async () => { closeBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    ok(!document.querySelector('.modal-backdrop'), 'the dialog closes cleanly');
  }

  // 2026-12-12 (owner): the freight estimate is a real enquiry, not a link —
  // pick a port, press the button, get the freight dialog with that port and
  // that machine already named.
  {
    await goto(path);
    const portSelect = document.querySelector('.mch-freight-port select');
    ok(!!portSelect, 'the machine page has a destination-port selector for freight');
    await act(async () => { portSelect.value = 'Mombasa, Kenya'; portSelect.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
    const freightBtn = [...document.querySelectorAll('button')].find(b => (b.textContent || '').trim().startsWith('Request a freight estimate'));
    ok(!!freightBtn, 'and a freight-estimate button');
    await act(async () => { freightBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    await act(async () => { await new Promise(r => setTimeout(r, 250)); });
    ok(!!document.querySelector('.modal-backdrop'), 'pressing it opens the enquiry dialog');
    const dialogText = document.querySelector('.modal-backdrop')?.textContent || '';
    ok(/FREIGHT & CIF ESTIMATE/i.test(dialogText), 'the dialog is the freight enquiry, not the generic contact form');
    const interest = document.querySelector('.modal-backdrop input[name="vehicle_interest"]')?.value || '';
    ok(interest.includes('AR7-MC-001') && interest.includes('Mombasa, Kenya'),
      `and it carries the machine and the chosen port (${interest})`);
    const modalX = document.querySelector('.modal-x');
    if (modalX) await act(async () => { modalX.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    ok(!document.querySelector('.modal-backdrop'), 'and closes cleanly');
  }

  // 2026-12-12: the machine catalogue offers the stock alert the car lanes have,
  // in machinery words, and its "Or message us" path files a machinery enquiry.
  {
    await goto('/machinery');
    const bar = document.querySelector('.stock-alert-bar');
    ok(!!bar, 'the machinery catalogue renders the stock-alert bar');
    ok(/new machines/i.test(bar?.textContent || ''), 'and it says machines, not vehicles');
    const messageBtn = [...(bar?.querySelectorAll('button') || [])]
      .find(b => (b.textContent || '').trim() === 'Or message us');
    ok(!!messageBtn, 'a visitor without an account is offered the message path');
    if (messageBtn) {
      await act(async () => { messageBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
      await act(async () => { await new Promise(r => setTimeout(r, 250)); });
      const dialog = document.querySelector('.modal-backdrop');
      ok(!!dialog, 'it opens the enquiry dialog');
      ok(/machinery/i.test(dialog?.textContent || ''), 'as a machinery enquiry, not the generic contact form');
      const modalX = document.querySelector('.modal-x');
      if (modalX) await act(async () => { modalX.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    }
  }

  // 2026-12-12 (owner: "proceed further with what's deliberately not done about
  // machines"): machinery had no comparison at all. Pick two units, open the
  // table, check it says the right things about them, then clear it.
  {
    await goto('/machinery');
    const chips = [...document.querySelectorAll('.mch-card .cmp-chip')]
      .filter(b => b.tagName === 'BUTTON');
    ok(chips.length >= 2, `every machine card carries a Compare toggle (${chips.length} found)`);
    ok(chips.every(b => b.getAttribute('aria-pressed') === 'false'),
      'and it starts unpressed, so a screen reader announces the real state');
    const firstRef = () => document.querySelector('.cmp-tray b')?.textContent || '';
    await act(async () => { chips[0].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    ok(!!document.querySelector('.cmp-tray'), 'adding a machine raises the comparison tray');
    ok(/1 selected/.test(firstRef()), 'the tray counts what is in it');
    ok(document.querySelectorAll('.mch-card .cmp-chip[aria-pressed="true"]').length === 1,
      'the chosen card says it is added');

    await act(async () => {
      const now = [...document.querySelectorAll('.mch-card .cmp-chip')]
        .filter(b => b.tagName === 'BUTTON' && b.getAttribute('aria-pressed') === 'false');
      now[0].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    });
    ok(/2 selected/.test(firstRef()), 'a second machine joins the comparison');

    const openBtn = document.querySelector('.cmp-tray-open');
    await act(async () => { openBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    const modal = document.querySelector('.cmp-modal');
    ok(!!modal, 'the tray opens the comparison table');
    ok(modal.getAttribute('role') === 'dialog' && modal.getAttribute('aria-modal') === 'true',
      'and it is a real dialog, not a styled div');
    const heads = [...modal.querySelectorAll('thead th b')].map(b => b.textContent.trim()).filter(Boolean);
    ok(heads.length === 2, `both machines are column headings (${heads.join(' / ')})`);
    const rows = [...modal.querySelectorAll('tbody th')].map(th => th.textContent.trim());
    ok(rows.includes('Price (indicative FOB)') && rows.includes('Usage') && rows.includes('Reference'),
      'the table compares the numbers that decide the purchase');
    ok(!document.querySelector('.cmp-tray'), 'the tray steps out of the way while the table is open');

    // The quote button opens the enquiry dialog with both references in it.
    const quote = [...modal.querySelectorAll('button')].find(b => /^Request a quote/.test((b.textContent || '').trim()));
    ok(!!quote, 'the table offers one quotation for the selection');
    await act(async () => { quote.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    await act(async () => { await new Promise(r => setTimeout(r, 250)); });
    const interest = document.querySelector('.modal-backdrop input[name="vehicle_interest"]')?.value || '';
    ok(/AR7-MC-/.test(interest), `the quotation request names the machines (${interest.slice(0, 90)})`);
    const modalX = document.querySelector('.modal-x');
    if (modalX) await act(async () => { modalX.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    await act(async () => { await new Promise(r => setTimeout(r, 150)); });
    ok(!document.querySelector('.modal-backdrop'), 'and the enquiry dialog closes cleanly');
  }

  // Share works on machines too, and shares the machine — not a car, not a
  // bare URL. The link draws the machinery card (/api/og/m/<ref>), so a
  // forwarded machine arrives looking like the listing.
  {
    const written = [];
    Object.defineProperty(dom.window.navigator, 'clipboard', {
      value: { writeText: async t => { written.push(t); } }, configurable: true
    });
    const shareBtn = () => document.querySelector('.detail-actions button[aria-label^="Share the "]');
    // The shared stack confirms in the button's own label ("Share" → "Link
    // copied" → "Shared"), with the tick beside it.
    const shareNote = () => (shareBtn()?.textContent || '').trim();
    await goto(path);
    ok(!!shareBtn() && shareBtn().getAttribute('aria-label').includes('Doosan DX300LC-9C'),
      'the machine page offers a labelled Share action beside the enquiry buttons');
    await act(async () => { shareBtn().dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    ok(written.length === 1 && written[0].includes(location.origin + path),
      'sharing a machine copies its own URL');
    ok(written[0].includes('AR7-MC-001') && written[0].includes('indicative FOB'),
      'and the message carries the reference and the indicative price the page shows');
    ok(shareNote().includes('Link copied') && shareBtn().classList.contains('is-done'),
      'the clipboard path confirms with "Link copied" on the machine page too');
    Object.defineProperty(dom.window.navigator, 'share', {
      value: async payload => { written.push(payload.url); }, configurable: true
    });
    await act(async () => { await new Promise(r => setTimeout(r, 1900)); });
    await act(async () => { shareBtn().dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    ok(written.length === 2 && written[1].includes(path),
      'with a native sheet available it shares the same machine URL');
    ok(shareNote().includes('Shared'), 'and confirms with "Shared"');
    delete dom.window.navigator.share;
    await act(async () => { await new Promise(r => setTimeout(r, 1900)); });
  }

  // Ctrl/Cmd-click must NOT be hijacked: that is how a buyer opens a machine
  // in a new tab. The handler leaves the event alone.
  await goto('/machinery');
  const modCard = document.querySelector('.mch-view') || document.querySelector('.mch-photo-link');
  let prevented = false;
  if (modCard) {
    const ev = new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ctrlKey: true });
    await act(async () => { modCard.dispatchEvent(ev); });
    prevented = ev.defaultPrevented;
  }
  ok(!prevented, 'Ctrl/Cmd-click on a machine card is left to the browser (open in new tab)');
  ok(dom.window.location.pathname === '/machinery',
    'Ctrl/Cmd-click does not navigate the current tab');

  // Back to the catalogue keeps working.
  await goto('/machinery');
  ok(!!document.querySelector('.mch-card') && !document.querySelector('.mch-detail-page'),
    'returning to /machinery shows the catalogue again, never a stale machine page');

  // Browser Back/Forward (popstate), the way a visitor actually uses it.
  await goto('/machinery');
  await goto(path);
  ok(!!document.querySelector('.mch-detail-page'), 'forward navigation to a machine page renders it');
  await goto('/machinery');
  ok(!!document.querySelector('.mch-card') && !document.querySelector('.mch-detail-page'),
    'browser Back from a machine page returns to the catalogue');
  await goto(path);
  ok(!!document.querySelector('.mch-detail-page') && dom.window.location.pathname === path,
    'browser Forward returns to the same machine, not to the catalogue');

  // 2026-12-12: Save on a machine page used to write to the browser and
  // nothing could read it back — a dead-end action. The catalogue now carries a
  // "Saved" filter, and it follows a Save made on the machine's own page.
  {
    try { dom.window.localStorage.removeItem('ar7-saved-machines'); } catch { /* empty */ }
    await goto('/machinery');
    ok(!document.querySelector('.mch-saved-toggle'),
      'with nothing saved the catalogue shows no Saved filter');
    await goto(path);
    const saveBtn = [...document.querySelectorAll('.detail-actions button')]
      .find(b => (b.getAttribute('aria-label') || '').startsWith('Save the '));
    ok(!!saveBtn, 'the machine page offers Save');
    await act(async () => { saveBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    ok(saveBtn.getAttribute('aria-pressed') === 'true', 'and it reports the saved state');
    await goto('/machinery');
    const toggle = document.querySelector('.mch-saved-toggle');
    ok(!!toggle && toggle.textContent.includes('1'),
      'the catalogue then shows the Saved filter with that machine counted');
    await act(async () => { toggle.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    const refs = [...document.querySelectorAll('.mch-card .mch-view, .mch-card .mch-title-link')].map(a => a.getAttribute('href'));
    ok(refs.length > 0 && refs.every(h => h && h.endsWith('AR7-MC-001')),
      `saved-only shows just the saved machine (${refs.length} card(s))`);
    // Switching it off brings the catalogue back — the filter must not become
    // a trap the next navigation inherits.
    await act(async () => { document.querySelector('.mch-saved-toggle').dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); });
    ok(document.querySelectorAll('.mch-card').length > 1,
      'turning the Saved filter off shows the whole catalogue again');
    try { dom.window.localStorage.removeItem('ar7-saved-machines'); } catch { /* empty */ }
  }

  // A type link followed in-app must move the filter, not just the address bar.
  await goto('/machinery');
  await goto('/machinery/loaders');
  const typeHero = document.querySelector('.mch-hero, .machinery-hero');
  ok(dom.window.location.pathname === '/machinery/loaders' && !!typeHero,
    'in-app navigation to a machinery type page keeps its path');
  const typeNames = [...document.querySelectorAll('.mch-card .mch-type')].map(e => e.textContent.trim());
  ok(typeNames.length > 0 && typeNames.every(n => n === 'Loader'),
    `a type page lists only that type, after navigation too (${[...new Set(typeNames)].join(', ') || 'none'})`);
}

// ---- the 900+ founder stat counts up once it scrolls into view -------------
// Server markup carries the finished figure (pages suite). On the client the
// stat arms at 0 before first paint, waits for its IntersectionObserver, then
// counts to the final figure and lands in is-done (which pops the gold "+").
{
  await goto('/about');
  const stat = document.querySelector('.founder-stat--about');
  const live = () => stat?.querySelector('.founder-stat-live')?.textContent;
  ok(!!stat && stat.classList.contains('is-armed') && live() === '0',
    `the founder stat waits at 0 until it is scrolled into view (${stat?.className} / ${live()})`);
  ok(stat?.querySelector('.sr-only')?.textContent === '900+', 'screen readers get the real 900+ while the digits are at 0');
  const io = ioInstances.find(o => o.targets.includes(stat));
  ok(!!io, 'the founder stat is watched by an IntersectionObserver');
  if (io) {
    // COUNT_MS (2000) + the 120ms start delay, with margin
    await act(async () => { io.cb([{ isIntersecting: true, target: stat }]); await new Promise(r => setTimeout(r, 2600)); });
    ok(stat.classList.contains('is-done') && live() === '900',
      `scrolled into view, it counts up and lands on 900 (${stat.className} / ${live()})`);
    ok(!!stat.querySelector('.founder-stat-glint'), 'the landing glint overlay renders once the count is done');
  }
  ok(!crash(), 'the app survives the founder-stat count-up');
}

// ---- the /reviews carousel slides and market filters work ------------------
{
  await goto('/reviews');
  const slider = document.querySelector('.reviews-slider');
  const nextBtn = document.querySelector('.slider-ctrl-btn.next');
  const prevBtn = document.querySelector('.slider-ctrl-btn.prev');
  const playBtn = document.querySelector('.slider-ctrl-btn.play-toggle');
  ok(!!slider && !!nextBtn && !!prevBtn && !!playBtn, 'reviews slider and its controls mount on /reviews');
  const activeSlideIdx = () => document.querySelector('.review-slide.is-active')?.getAttribute('data-slide-index');
  ok(activeSlideIdx() === '0', 'reviews slider starts on slide 0');
  await act(async () => { nextBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
  ok(activeSlideIdx() === '1' && document.querySelector('.review-slide.is-active')?.classList.contains('dir-next'),
    'clicking Next advances the review slider to slide 1 with dir-next animation class');
  await act(async () => { prevBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
  ok(activeSlideIdx() === '0' && document.querySelector('.review-slide.is-active')?.classList.contains('dir-prev'),
    'clicking Prev returns the review slider to slide 0 with dir-prev animation class');
  await act(async () => { playBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
  ok(playBtn.getAttribute('aria-pressed') === 'true' && playBtn.classList.contains('is-paused'),
    'clicking the play/pause toggle pauses auto-slide');
  const bizFilter = [...document.querySelectorAll('.reviews-filter-btn')].find(b => (b.textContent || '').includes('Car Businesses'));
  ok(!!bizFilter, 'Car Businesses filter tab exists on /reviews');
  if (bizFilter) {
    await act(async () => { bizFilter.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
    const cards = [...document.querySelectorAll('.review-grid-card')];
    ok(cards.length > 0 && cards.every(c => c.classList.contains('is-business-card')),
      'filtering by Car Businesses shows only dealership/trade buyer reviews');
  }
}

// ---- the vehicle page's action stack, driven through the real <App/> --------
// Chat Now must open the existing ChatWidget through its ref (no DOM queries, no
// second chat system); WhatsApp must name the car on screen; and Save, Share and
// Enquire now must keep working beside them.
{
  const { cars } = await import('../src/main.jsx');
  const { carRef } = await import('../src/routing.js');
  const written = [];
  Object.defineProperty(dom.window.navigator, 'clipboard', { value: { writeText: async t => { written.push(t); } }, configurable: true });
  const pathFor = c => '/inventory/' + encodeURIComponent(carRef(c));
  const stockRef = c => c.stock_no || ('AR7-' + (26000 + c.id));      // the reference the page itself prints
  const label = el => (el.textContent || '').replace(/\s+/g, ' ').trim();
  const control = text => [...document.querySelectorAll('.detail-actions button, .detail-actions a')].find(el => label(el) === text);
  const click = async el => { await act(async () => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })); }); };
  const panel = () => document.querySelector('.aw-panel');
  const chatInput = () => panel()?.querySelector('input');
  const waLink = () => control('WhatsApp');
  const waText = () => { try { return new URL(waLink()?.getAttribute('href') || '').searchParams.get('text') || ''; } catch { return ''; } };

  await goto(pathFor(cars[0]));
  ok(['Enquire now', 'WhatsApp', 'Chat Now', 'Save', 'Share'].every(t => !!control(t)),
    'the vehicle page shows Enquire now, WhatsApp, Chat Now, Save and Share');

  // WhatsApp: a new-tab link whose message follows the car on screen (no stale state between vehicles)
  ok(waLink()?.tagName === 'A' && waLink().getAttribute('href').startsWith('https://wa.me/') && waLink().getAttribute('target') === '_blank'
      && /\bnoopener\b/.test(waLink().getAttribute('rel')) && /\bnoreferrer\b/.test(waLink().getAttribute('rel')),
    'WhatsApp is a link to wa.me that opens a new tab with rel="noopener noreferrer"');
  ok(waText().includes(`${cars[0].make} ${cars[0].model}`) && waText().includes(stockRef(cars[0])),
    `its prefilled message names the vehicle on screen and its stock reference (${stockRef(cars[0])})`);
  await goto(pathFor(cars[1]));
  ok(waText().includes(`${cars[1].make} ${cars[1].model}`) && waText().includes(stockRef(cars[1])) && !waText().includes(stockRef(cars[0])),
    `opening another vehicle re-points WhatsApp at it (${stockRef(cars[1])})`);
  await goto(pathFor(cars[0]));

  // Chat Now: opens the real assistant through its ref
  ok(!panel(), 'the chat assistant starts closed');
  const chat = control('Chat Now');
  ok(chat?.tagName === 'BUTTON' && chat.getAttribute('type') === 'button' && !chat.hasAttribute('href'),
    'Chat Now is a real <button type="button">');
  chat.focus();                                   // a mouse click would do this in a browser
  await click(chat);
  ok(!!panel() && panel().getAttribute('role') === 'dialog' && panel().getAttribute('aria-label') === 'AR7 Traders assistant',
    'Chat Now opens the existing ChatWidget panel (role=dialog)');
  ok(!!chatInput() && document.activeElement === chatInput(), 'opening the chat moves focus to its message box');
  ok(document.querySelector('.aw-float')?.getAttribute('aria-expanded') === 'true', 'the floating chat toggle reflects that it is open');
  chat.focus();                                   // pressing the button moves focus onto it, away from the message box
  ok(document.activeElement === chat, 'focus is on the Chat Now button before it is pressed a second time');
  await click(chat);
  ok(document.querySelectorAll('.aw-panel').length === 1 && document.activeElement === chatInput(),
    'pressing Chat Now again keeps a single panel open and refocuses its message box');
  let leaked = false;
  const spy = () => { leaked = true; };
  document.addEventListener('keydown', spy);
  await act(async () => { chatInput().dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
  document.removeEventListener('keydown', spy);
  ok(!panel(), 'Escape closes the chat');
  ok(document.activeElement === chat, 'and hands focus back to the Chat Now button that opened it');
  ok(!leaked, 'Escape inside the chat does not also close whatever sits beneath it');
  await click(document.querySelector('.aw-float'));
  ok(!!panel(), 'the floating chat toggle still opens the same panel');
  await click(document.querySelector('.aw-float'));
  ok(!panel(), 'and still closes it');

  // Save / Share / Enquire now keep working
  await click(control('Save'));
  ok(!!control('Saved') && control('Saved').classList.contains('fav-on') && control('Saved').querySelector('svg')?.getAttribute('fill') === 'currentColor',
    'Save still saves the vehicle (Saved, filled heart)');
  await click(control('Saved'));
  ok(!!control('Save') && !control('Saved'), 'and un-saves it again');

  // Share without a native sheet (desktop, or any browser that lacks it) copies
  // a message that carries the car and the link — not a bare URL.
  await click(control('Share'));
  ok(written.length === 1 && written[0].includes(location.origin + '/inventory/') && written[0].includes(encodeURIComponent(carRef(cars[0]))),
    'Share copies a message containing this vehicle\'s URL');
  ok(written[0].includes(stockRef(cars[0])) && written[0].includes(`${cars[0].make} ${cars[0].model}`),
    'and that message names the car and its stock reference, so a forward makes sense on its own');
  ok(!!control('Link copied') && control('Link copied').classList.contains('is-done'), 'the clipboard path confirms with "Link copied"');
  await act(async () => { await new Promise(r => setTimeout(r, 1900)); });
  ok(!!control('Share') && !control('Link copied'), 'the confirmation resets after a moment');

  // Share WITH a native sheet (a phone): the platform UI does the work, the
  // button says "Shared", and nothing is written to the clipboard behind it.
  const shared = [];
  Object.defineProperty(dom.window.navigator, 'share', {
    value: async payload => { shared.push(payload); }, configurable: true
  });
  await click(control('Share'));
  ok(shared.length === 1 && shared[0].url.includes('/inventory/') && shared[0].url.includes(encodeURIComponent(carRef(cars[0]))),
    'with navigator.share available, Share hands the platform this vehicle\'s link');
  ok(shared[0].title.includes(cars[0].make) && shared[0].text.includes(stockRef(cars[0])),
    'and names the car in the sheet title and text');
  ok(!!control('Shared') && control('Shared').classList.contains('is-done'),
    'the native path confirms with "Shared", not "Link copied"');
  ok(written.length === 1, 'and it does not also copy to the clipboard');

  // A cancelled sheet is not a share and must not claim one.
  Object.defineProperty(dom.window.navigator, 'share', {
    value: async () => { const e = new Error('cancelled'); e.name = 'AbortError'; throw e; }, configurable: true
  });
  await act(async () => { await new Promise(r => setTimeout(r, 1900)); });
  await click(control('Share'));
  ok(!!control('Share') && !control('Shared') && !control('Link copied') && written.length === 1,
    'closing the share sheet says nothing and copies nothing');

  // Share that the platform refuses for any other reason falls back to copying.
  Object.defineProperty(dom.window.navigator, 'share', {
    value: async () => { throw new Error('NotAllowedError'); }, configurable: true
  });
  await click(control('Share'));
  ok(written.length === 2 && !!control('Link copied'),
    'a rejected native share still leaves the visitor with the copied message');
  delete dom.window.navigator.share;
  await act(async () => { await new Promise(r => setTimeout(r, 1900)); });
  await click(control('Enquire now'));
  ok(!!document.querySelector('.modal-backdrop .modal'), 'Enquire now still opens the access modal');
  await click(document.querySelector('.modal .modal-x'));
  ok(!document.querySelector('.modal-backdrop'), 'and the modal closes again');
  ok(!crash(), 'the app survives the whole vehicle-actions walkthrough');
}

// ---- a vehicle deep link survives a reload ---------------------------------
{
  const { cars } = await import('../src/main.jsx');
  const stock = cars[0].stock_no;
  await goto('/inventory/' + encodeURIComponent(stock));
  const body = document.body.textContent;
  ok(!crash(), `the deep link /inventory/${stock} renders`);
  ok(body.includes(cars[0].model), `the deep link shows the car (${cars[0].model}), not just the list`);
  // Reload: unmount, then a fresh root must restore the same car from the URL.
  await act(async () => { root.unmount(); });
  const root2 = createRoot(newContainer());
  await act(async () => { root2.render(React.createElement(CurrencyProvider, null, React.createElement(App))); });
  ok(document.body.textContent.includes(cars[0].model), 'the same deep link still resolves after a remount');
  await act(async () => { root2.unmount(); });
  unmounted = true;
}

// Saved refs resolve against the live inventory, including missing listings.
{
  const { SavedCars } = await import('../src/customer-portal.jsx');
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ok:true,json:async()=>({refs:['STOCK-1','REMOVED']})});
  const node = document.createElement('div'); document.body.appendChild(node);
  const cardRoot = createRoot(node);
  try {
    await act(async()=>{cardRoot.render(React.createElement(SavedCars,{session:{access_token:'test'},navigate:()=>{},cars:[{id:1,stock_no:'STOCK-1',year:2020,make:'Toyota',model:'Prius',km:'32,000',price:'$9,000',image:'/assets/ar7-mark-128.webp'}]}));});
    ok(node.textContent.includes('2020 Toyota Prius') && node.textContent.includes('$9,000') && node.querySelector('img'),
      'saved car card shows its actual name, price and photo');
    ok(node.querySelector('a[href="/inventory/STOCK-1"]') && node.textContent.includes('REMOVED') && node.textContent.includes('Not found in the current inventory'),
      'saved cards link to available vehicles and retain an honest missing listing state');
  } finally {await act(async()=>{cardRoot.unmount()});node.remove();globalThis.fetch=oldFetch;}
}

console.error = realError;
const real = errors.filter(e => !/not wrapped in act|Not implemented|jsdom/i.test(e));
ok(real.length === 0, `nothing was logged as an error${real.length ? ': ' + real.slice(0, 3).join(' || ').slice(0, 400) : ''}`);

if (!unmounted) await act(async () => { root.unmount(); });
say(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
