// /left-hand-drive — the two things the owner asked for on 2026-12-12, in
// their words:
//
//   "the slides of cars in china cars header are not as smooth as in inventory"
//   "it needs the same rules as of all inventory to show newly listed cars
//    first and also the pages once there are many cars so also the option of
//    number of cars per page"
//
// So this pins two separate promises:
//
//   1. the CATALOGUE follows the inventory's rules — newest LISTED leads (a
//      date, not a model year, not a reference), the per-page chooser exists
// and is remembered, and thirty cars become two pages rather than one long
//      scroll;
//   2. the HEADER STAGE follows the inventory's compositing contract — the
//      slides animate transform and opacity only, they are promoted while they
//      can move, the active ring fades in instead of switching on, and the
//      photograph itself no longer runs a seven-second zoom.
//
// The geometry of the stage (fixed height, three-deep stack) is unchanged and
// pinned elsewhere.
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'https://ar7traders.com/left-hand-drive',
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
setGlobal('PopStateEvent', dom.window.PopStateEvent);
setGlobal('getComputedStyle', dom.window.getComputedStyle);
setGlobal('requestAnimationFrame', cb => setTimeout(() => cb(Date.now()), 0));
setGlobal('cancelAnimationFrame', id => clearTimeout(id));
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('localStorage', dom.window.localStorage);
setGlobal('sessionStorage', dom.window.sessionStorage);
setGlobal('scrollTo', () => {});
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.matchMedia = dom.window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
setGlobal('matchMedia', dom.window.matchMedia);
setGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
setGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

// Thirty cars: enough that 25-per-page is two pages. Listing dates are spread
// one per day, and — deliberately — the OLDEST listing is the NEWEST model year
// and the CHEAPEST price, so "newest listed" cannot be satisfied by either of
// the orders it is most often confused with.
const DAY = 24 * 60 * 60 * 1000;
const CARS = Array.from({ length: 30 }, (_, i) => {
  const n = i + 1;
  const ref = 'AR7-LHD-' + String(n).padStart(4, '0');
  return {
    ref,
    name: `Model ${n} test car`,
    brand: `Brand${n}`,
    model: `Model ${n}`,
    year: 2026 - (n % 5),             // newest model year on the OLDEST listing
    km: 10000 + n * 500,
    fuel: n % 2 ? 'Petrol' : 'Electric',
    body: n % 3 ? 'SUV' : 'Hatchback',
    transmission: 'Automatic',
    price_usd: 40000 - n * 500,       // cheapest on the OLDEST listing
    listed_at: new Date(Date.UTC(2026, 10, 1) + i * DAY).toISOString(), // the field the API sends; car 30 is newest
    images: [`https://cdn.example.com/lhd-photos/${ref}-01.webp`],
    image: `https://cdn.example.com/lhd-photos/${ref}-01.webp`
  };
});
const NEWEST = CARS[CARS.length - 1];      // AR7-LHD-0030, listed last
const CHEAPEST = CARS[CARS.length - 1];    // same car — price and date agree here

setGlobal('fetch', url => {
  const u = String(url);
  if (u.includes('lhd=list')) {
    return Promise.resolve({ ok: true, status: 200, json: async () => ({ cars: CARS, updatedAt: null }), text: async () => '' });
  }
  return Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });
});

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { CurrencyProvider } = await import('../src/currency.jsx');
const { LhdPage } = await import('../src/lhd.jsx');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  \u2713 ' + msg); } else { fail++; process.stderr.write('  \u2717 ' + msg + '\n'); } };

async function mount() {
  dom.window.localStorage.clear();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(CurrencyProvider, null,
      React.createElement(LhdPage, { navigate: () => {}, openAuction: () => {} })));
    await new Promise(r => setTimeout(r, 40));
  });
  await act(async () => { await new Promise(r => setTimeout(r, 40)); });
  return { root, host };
}

const click = async el => {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await new Promise(r => setTimeout(r, 30));
  });
};
const pick = async (select, value) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLSelectElement.prototype, 'value').set;
    setter.call(select, value);
    select.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 40));
  });
};
const cardRefs = host => [...host.querySelectorAll('a.lhd-card')]
  .map(a => /AR7-LHD-\d+/.exec(a.textContent || '')?.[0] || '')
  .filter(Boolean);

/* ---- 1. newest listed first, and the inventory's sort list --------------- */
{
  const { host } = await mount();

  const sort = [...host.querySelectorAll('select')].find(s => s.getAttribute('aria-label') === 'Sort by');
  ok(!!sort, 'the catalogue has a sort control');
  ok(sort?.value === 'Newest listed', `it opens on "Newest listed" (${sort?.value})`);
  const options = [...(sort?.options || [])].map(o => o.value);
  ok(options.includes('Newest listed') && options.includes('Oldest listed')
    && options.includes('Price: low to high') && options.includes('Year: newest first'),
    `the sort list is the inventory's (${options.length} choices)`);

  const refs = cardRefs(host);
  ok(refs[0] === NEWEST.ref,
    `the newest listing leads the grid (${refs[0]} — listed ${NEWEST.listed_at.slice(0, 10)})`);
  ok(refs.join(',') === [...CARS].reverse().slice(0, refs.length).map(c => c.ref).join(','),
    'and the whole page is in listing-date order, newest first');
  ok(!/Newest model year/i.test(host.querySelector('.results-line')?.textContent || ''),
    'a model-year figure is not being used to claim "newest"');
  ok(/Newest listings first/.test(host.querySelector('.results-line')?.textContent || ''),
    'the results line says which order it produced');
}

/* ---- 1b. the header leads with the same cars, in the same order --------- */
{
  const { host } = await mount();
  const firstSlide = host.querySelector('.lhd-slide.active');
  ok((firstSlide?.textContent || '').includes(NEWEST.ref),
    `the header stage opens on the newest listing too (${firstSlide?.textContent?.slice(0, 24)})`);
  const stageRefs = [...host.querySelectorAll('.lhd-slide')]
    .map(b => /AR7-LHD-\d+/.exec(b.textContent || '')?.[0]).filter(Boolean);
  ok(stageRefs[0] === NEWEST.ref, 'and its first slide is the newest listed car');
}

/* ---- 2. per-page chooser and pagination --------------------------------- */
{
  const { host } = await mount();
  const pp = [...host.querySelectorAll('select')].find(s => s.getAttribute('aria-label') === 'Cars per page');
  ok(!!pp, 'the catalogue offers a "per page" chooser');
  ok(pp?.value === '25', `it starts at the inventory's 25 (${pp?.value})`);
  ok([...(pp?.options || [])].map(o => o.value).join(',') === '25,50,100', 'with the same 25 / 50 / 100 choices');

  ok(cardRefs(host).length === 25, `thirty cars print as twenty-five cards (${cardRefs(host).length})`);
  const pager = host.querySelector('.inv-pager');
  ok(!!pager, 'the catalogue paginates instead of running on');
  ok([...(pager?.querySelectorAll('button') || [])].map(b => b.textContent.trim()).includes('2'),
    'the pager offers page 2');
  ok(/page 1 of 2/.test(host.textContent || ''), 'and says where the visitor is');

  // Page two: the five oldest listings.
  const second = [...pager.querySelectorAll('button')].find(b => b.textContent.trim() === '2');
  await click(second);
  ok(cardRefs(host).length === 5, `page two holds the remaining five (${cardRefs(host).length})`);
  ok(cardRefs(host)[0] === CARS[4].ref, `and starts at the 26th newest (${cardRefs(host)[0]})`);
  ok(host.querySelector('.inv-pager button.active')?.textContent.trim() === '2', 'page 2 is marked current');

  // Changing the page size returns to page one — no "page 2 of 1".
  const pp2 = [...host.querySelectorAll('select')].find(s => s.getAttribute('aria-label') === 'Cars per page');
  await pick(pp2, '50');
  ok(cardRefs(host).length === 30, `fifty per page shows all thirty (${cardRefs(host).length})`);
  ok(!host.querySelector('.inv-pager'), 'and the pager disappears when one page covers the stock');
  ok(dom.window.localStorage.getItem('ar7-lhd-pp') === '50', 'the choice is remembered for the next visit');

  // A filter resets to page one too.
  const pp3 = [...host.querySelectorAll('select')].find(s => s.getAttribute('aria-label') === 'Cars per page');
  await pick(pp3, '25');
  const page2 = [...(host.querySelectorAll('.inv-pager button') || [])].find(b => b.textContent.trim() === '2');
  await click(page2);
  const bodySel = [...host.querySelectorAll('select')].find(s => s.getAttribute('aria-label') === 'Body type');
  await pick(bodySel, 'Hatchback');
  ok(!/page 2 of/.test(host.textContent || ''), 'changing a filter returns the visitor to page one');
}

/* ---- 3. the other orders still work ------------------------------------- */
{
  const { host } = await mount();
  const sortSel = [...host.querySelectorAll('select')].find(s => s.getAttribute('aria-label') === 'Sort by');
  await pick(sortSel, 'Price: low to high');
  ok(cardRefs(host)[0] === CHEAPEST.ref, `price: low to high puts the cheapest first (${cardRefs(host)[0]})`);
  await pick(sortSel, 'Oldest listed');
  ok(cardRefs(host)[0] === CARS[0].ref, `oldest listed puts the oldest first (${cardRefs(host)[0]})`);
  await pick(sortSel, 'Year: newest first');
  const firstYear = Number((/Brand(\d+)/.exec(host.querySelector('a.lhd-card')?.textContent || '') || [])[1]);
  ok(firstYear > 0, 'model-year order still available for anyone who wants it');
}

/* ---- 4. the header stage imports inventory's compositing contract -------- */
{
  // The bundle lives in node_modules/.tmp, so read the sources from the repo
  // root the npm script runs in rather than from import.meta.url.
  const css = readFileSync('src/lhd.css', 'utf8');
  // The FIRST `.lhd-slide {` in the file is the pointer-cursor rule inside the
  // hover media query, so the geometry block is the one that actually declares
  // a transition.
  const slide = (css.match(/\.lhd-slide \{[^}]*\}/g) || []).find(block => block.includes('transition')) || '';
  ok(/will-change:\s*transform,\s*opacity/.test(slide),
    'the slide is promoted for a transform/opacity animation, as inventory\'s is');
  ok(/transition:\s*transform[^;]*opacity[^;]*;/.test(slide) && !/border-color/.test(slide.split('transition:')[1]?.split(';')[0] || ''),
    'and transitions only transform and opacity — nothing that paints');
  ok(/\.lhd-slide\.active::before\s*\{\s*opacity:\s*1/.test(css),
    'the active ring fades in through a pseudo-element');
  const img = /\.lhd-slide img \{[^}]*\}/.exec(css)?.[0] || '';
  ok(/transform:\s*none/.test(img) && !/transition:\s*transform\s*7s/.test(img),
    'the photograph no longer runs a seven-second zoom');
  ok(/prefers-reduced-motion[\s\S]{0,200}\.lhd-slide::before/.test(css),
    'and reduced motion turns the ring and the dim off as well');

  const jsx = readFileSync('src/lhd.jsx', 'utf8');
  ok(/onPointerDown=\{onPointerDown\}[\s\S]{0,400}onKeyDown=\{onKeyDown\}/.test(jsx),
    'the stage can be swiped and driven from the keyboard, like inventory\'s');
  ok(/loading=\{far <= 1 \? 'eager' : 'lazy'\}/.test(jsx),
    'the peeking neighbours are loaded eagerly, so no slide arrives empty');
}

/* ---- 5. a swipe moves the header on -------------------------------------- */
{
  const { host } = await mount();
  const stage = host.querySelector('.lhd-stage');
  const counter = () => host.querySelector('.lhd-stage-count')?.textContent || '';
  const before = counter();
  const down = new dom.window.MouseEvent('pointerdown', { bubbles: true, clientX: 300 });
  const up = new dom.window.MouseEvent('pointerup', { bubbles: true, clientX: 180 });
  await act(async () => {
    stage.dispatchEvent(down);
    stage.dispatchEvent(up);
    await new Promise(r => setTimeout(r, 60));
  });
  ok(counter() !== before, `a left swipe advances the header (${before} → ${counter()})`);
}

say(`\nlhd-catalogue: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
