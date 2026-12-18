// Whole-site sweep: boot the real app in jsdom, then walk it.
//
// Why a third client test exists (client-mount.test.jsx pins navigation and the
// header; crm-render.test.jsx renders the CRM): neither one ever opens every
// page the site actually publishes. A page can render and still be wrong —
// two <h1>s, no canonical, a title that repeats another page's, a section that
// throws only when it is the route you landed on and not the one you navigated
// away from.
//
// This test crawls. It starts at `/`, follows every internal link it finds, then
// adds the deep routes that no nav entry reaches (all 27 destination guides,
// brand/model/model×market landings, one vehicle, one machine, the China
// catalogue, the Japan catalogue, the legal pages, the call room, an unknown
// path). Every route must:
//   • render without the error boundary,
//   • log nothing to console.error,
//   • carry exactly one <h1>,
//   • carry an absolute canonical and a title,
//   • not share its title with another route.
//
// A finding here is a bug, not a style opinion. 2026-12-18.
import { JSDOM } from 'jsdom';

const MAX_ROUTES = 160;
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'https://ar7traders.com/',
  pretendToBeVisual: true
});

const g = globalThis;
const setGlobal = (k, v) => {
  try { g[k] = v; } catch { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); }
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
dom.window.scrollTo = () => {};
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.matchMedia = dom.window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
dom.window.IntersectionObserver = class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } };
dom.window.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
setGlobal('scrollTo', dom.window.scrollTo);
setGlobal('matchMedia', dom.window.matchMedia);
setGlobal('IntersectionObserver', dom.window.IntersectionObserver);
setGlobal('ResizeObserver', dom.window.ResizeObserver);
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('dispatchEvent', dom.window.dispatchEvent.bind(dom.window));
setGlobal('localStorage', dom.window.localStorage);
setGlobal('sessionStorage', dom.window.sessionStorage);
// No backend in a sweep: every request 404s, so pages fall back to their
// bundled seed data exactly as they do when an API is briefly down.
setGlobal('fetch', () => Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' }));

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { App } = await import('../src/main.jsx');
const { CurrencyProvider } = await import('../src/currency.jsx');
const { DEST } = await import('../src/destinations.js');
const { destinationPath } = await import('../src/sitemap-helpers.js');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };

const errors = [];
const realError = console.error;
console.error = (...a) => { errors.push(a.map(String).join(' ')); };
const crashText = 'The page failed to load';

const container = document.createElement('div');
document.body.appendChild(container);
let root;
await act(async () => {
  root = createRoot(container);
  root.render(React.createElement(CurrencyProvider, null, React.createElement(App)));
});

const goto = async path => {
  errors.length = 0;
  await act(async () => {
    dom.window.history.pushState({}, '', path);
    dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate', { state: {} }));
  });
};

const one = sel => document.head.querySelector(sel);
const canon = () => one('link[rel="canonical"]')?.getAttribute('href') || '';

const seen = [];
async function visit(path) {
  await goto(path);
  const body = document.body.textContent || '';
  const h1s = [...document.querySelectorAll('h1')].filter(h => (h.textContent || '').trim());
  const rec = {
    path,
    title: (document.title || '').trim(),
    robots: document.head.querySelector('meta[name="robots"]')?.getAttribute('content') || '',
    canonical: canon(),
    h1: h1s.length,
    crash: body.includes(crashText),
    // owner report 2026-12-18: a one-car brand page read "1 vehicles"
    oneVehicles: /\b1\s+vehicles\b/i.test(body) || /\b1 of \d+\s+vehicles?\b/i.test(body),
    errors: [...new Set(errors)].filter(e => !/not wrapped in act|Not implemented|jsdom|Warning: Each child/i.test(e)),
    anchors: [...document.querySelectorAll('a[href]')].map(a => a.outerHTML.slice(0, 220)),
    links: [...document.querySelectorAll('a[href]')]
      .map(a => a.getAttribute('href'))
      .filter(h => h && h.startsWith('/') && !h.startsWith('//'))
      .map(h => h.split('#')[0].split('?')[0])
  };
  seen.push(rec);
  return rec;
}

// ---- 1. crawl the site from the home page --------------------------------
console.log('\n-- crawling every page the site links to --');
const queue = ['/'];
const done = new Set();
while (queue.length && done.size < MAX_ROUTES) {
  const path = queue.shift();
  if (done.has(path)) continue;
  done.add(path);
  const rec = await visit(path);
  for (const link of rec.links) if (!done.has(link) && !queue.includes(link)) queue.push(link);
  if (rec.crash) bad(`  ! ${path} hit the error boundary`);
}

// ---- 2. the deep routes nothing links to --------------------------------
const deep = [
  '/left-hand-drive',
  '/japan-cars',
  '/cars/toyota',
  '/cars/toyota/harrier',
  '/cars/toyota/harrier/kenya',
  '/inventory/43',
  '/machinery',
  '/privacy',
  '/cookies',
  '/terms',
  '/call/sweep-room',
  '/this-page-does-not-exist'
];
// The country name is not the URL: /destinations/kenya, never /destinations/Kenya.
for (const row of DEST) deep.push(destinationPath(row[0]));
for (const path of deep) {
  if (done.has(path)) continue;
  done.add(path);
  const rec = await visit(path);
  if (rec.crash) bad(`  ! ${path} hit the error boundary`);
}

// ---- 3. the assertions ---------------------------------------------------
console.log(`\n-- ${seen.length} routes rendered --`);
const crashed = seen.filter(r => r.crash);
ok(crashed.length === 0, `no route hits the error boundary${crashed.length ? ': ' + crashed.map(r => r.path).join(', ') : ''}`);

const noisy = seen.filter(r => r.errors.length);
ok(noisy.length === 0, `no route logs an error${noisy.length ? ': ' + noisy.slice(0, 4).map(r => `${r.path} → ${r.errors[0].slice(0, 160)}`).join(' | ') : ''}`);

const noH1 = seen.filter(r => r.h1 !== 1);
ok(noH1.length === 0, `every route has exactly one <h1>${noH1.length ? ': ' + noH1.map(r => `${r.path}(${r.h1})`).join(', ') : ''}`);

const noCanon = seen.filter(r => !/^https:\/\/ar7traders\.com\//.test(r.canonical));
ok(noCanon.length === 0, `every route carries an absolute canonical${noCanon.length ? ': ' + noCanon.slice(0, 6).map(r => `${r.path} → ${r.canonical || 'none'}`).join(', ') : ''}`);

const noTitle = seen.filter(r => r.title.length < 8);
ok(noTitle.length === 0, `every route carries a title${noTitle.length ? ': ' + noTitle.map(r => r.path).join(', ') : ''}`);

// An alias is allowed to repeat the title of the page it canonicalises to:
// /cars/toyota/harrier/kenya is deliberately the Harrier page when the market
// has too few cars to earn its own. Two SELF-canonical pages may not: that is
// two URLs claiming to be the same page while both are the page.
const selfCanonical = r => r.canonical === `https://ar7traders.com${r.path}`;
const byTitle = new Map();
for (const r of seen) {
  if (!r.title || !selfCanonical(r)) continue;
  byTitle.set(r.title, [...(byTitle.get(r.title) || []), r.path]);
}
const dupes = [...byTitle.entries()].filter(([, paths]) => paths.length > 1);
ok(dupes.length === 0, `no two self-canonical routes share a title${dupes.length ? ': ' + dupes.slice(0, 4).map(([t, p]) => `${p.join(' = ')} → “${t}”`).join(' | ') : ''}`);

const byCanon = new Map();
for (const r of seen) {
  if (!r.canonical || !selfCanonical(r)) continue;
  byCanon.set(r.canonical, [...(byCanon.get(r.canonical) || []), r.path]);
}
const canonDupes = [...byCanon.entries()].filter(([, paths]) => paths.length > 1);
ok(canonDupes.length === 0, `no two pages claim the same canonical${canonDupes.length ? ': ' + canonDupes.slice(0, 4).map(([c, p]) => `${p.join(' = ')} → ${c}`).join(' | ') : ''}`);

// Every route that is not an alias must be canonical to itself — an alias is a
// deliberate redirect, anything else pointing elsewhere is a page that has given
// up its own URL by accident.
// A count of one is singular in every text the site renders (owner report: the
// Aston Martin page read "1 vehicles").
const pluralBugs = seen.filter(r => r.oneVehicles).map(r => r.path);
ok(pluralBugs.length === 0,
  `no page says "1 vehicles" or "1 of N vehicles"${pluralBugs.length ? ': ' + pluralBugs.slice(0, 5).join(', ') : ''}`);

// Model landings must be families, not trims (2026-12-18): the site used to
// link /cars/toyota/alphard, /cars/toyota/alphard-z AND
// /cars/toyota/alphard-2-5s-c-package, and a first-word rule produced
// /cars/toyota/land from "Land Cruiser Prado TX". Thin pages competing with
// each other, linked from every car page.
const modelPaths = seen
  .map(r => r.path.split('/'))
  .filter(parts => parts.length === 4 && parts[1] === 'cars')
  .map(parts => ({ make: parts[2], model: parts[3] }));
const trims = modelPaths.filter(a => modelPaths.some(b =>
  b.make === a.make && b.model !== a.model && a.model.startsWith(b.model + '-')));
ok(trims.length === 0,
  `no model landing is a trim of another (${modelPaths.length} model pages)${trims.length ? ': ' + trims.slice(0, 5).map(t => `/cars/${t.make}/${t.model}`).join(', ') : ''}`);

const notFound = seen.find(r => r.path === '/this-page-does-not-exist');
ok(!!notFound && /Page not found/.test(notFound.title),
  `an unknown address says so in its own title (${notFound ? notFound.title : 'route not visited'})`);
ok(!!notFound && /noindex/.test(notFound.robots),
  `…and is kept out of the index (robots: ${notFound ? notFound.robots || 'none' : '-'})`);

const stray = seen.filter(r => !selfCanonical(r) && r.canonical && !/\/call\//.test(r.path));
const aliases = stray.map(r => `${r.path} → ${r.canonical.replace('https://ar7traders.com', '')}`);
// Allowed self-aliasing: a model-in-a-market page (too thin to stand alone), a
// vehicle opened by another of its own references, and any noindex route (the
// not-found page points at `/` precisely so it is not indexed as a copy of it).
const badAlias = stray.filter(r => !(/noindex/.test(r.robots) || /^\/cars\/[^/]+\/[^/]+\/[^/]+$/.test(r.path) || /^\/inventory\//.test(r.path)));
ok(badAlias.length === 0,
  `only a model-in-a-market page, a vehicle's second reference or a noindex route may alias itself${badAlias.length ? ': ' + badAlias.map(r => `${r.path} → ${r.canonical} [robots: ${r.robots || 'none'}]`).join(', ') : ''}`);

console.error = realError;
await act(async () => { root.unmount(); });
say(`\nroute-sweep: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
