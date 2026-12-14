// Compare, across all three catalogues (AUDIT-2026-12-12-QA-GROWTH.md §4.2
// item 7: "pick up to four, see specs side by side").
//
// The inventory and the machinery catalogue each had a floating tray plus a
// modal; the China cars lane had a table inside the page, three cars wide, that
// could not be closed. This test mounts the real China cars page, clicks the
// real chips, and then checks the one rule all three lanes now share — plus the
// source-level fact that there is only one place that rule is written.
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
setGlobal('KeyboardEvent', dom.window.KeyboardEvent);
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

// Five cars — one more than the tray may hold, which is the whole point.
const CAR = (n, name, usd) => ({
  ref: `AR7-LHD-000${n}`, name, brand: name.split(' ')[0], model: name, year: 2024, km: 20000 + n * 1000,
  fuel: 'Petrol', body: n === 5 ? 'SUV' : 'Hatchback', transmission: 'Automatic', engine: '1.5 L',
  price_usd: usd, listed_at: `2026-12-0${n}T09:00:00Z`,
  images: [`https://cdn.example.com/lhd-photos/lhd-${n}-01.webp`], image: `https://cdn.example.com/lhd-photos/lhd-${n}-01.webp`
});
const CARS = [
  CAR(1, 'Wuling Hongguang mini EV', 5550),
  CAR(2, 'Chery Tiggo 9', 14300),
  CAR(3, 'Geely Coolray', 12800),
  CAR(4, 'BYD Dolphin', 16700),
  CAR(5, 'Haval H6', 18900)
];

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
const { COMPARE_MAX, toggleCompare } = await import('../src/compare-tray.jsx');
const { readFileSync } = await import('node:fs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; process.stdout.write('  ✓ ' + msg + '\n'); } else { fail++; process.stderr.write('  ✗ ' + msg + '\n'); } };
const eq = (a, b, msg) => ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

const errors = [];
console.error = (...a) => { errors.push(a.map(String).join(' ')); };

async function mount() {
  dom.window.localStorage.clear();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const quotes = [];
  await act(async () => {
    root.render(React.createElement(CurrencyProvider, null,
      React.createElement(LhdPage, { navigate: () => {}, openAuction: q => quotes.push(q) })));
    await new Promise(r => setTimeout(r, 40));
  });
  await act(async () => { await new Promise(r => setTimeout(r, 40)); });
  return { root, host, quotes };
}

const click = async el => {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await new Promise(r => setTimeout(r, 30));
  });
};
// The tray and the modal are portals into document.body, not children of the
// mounted host — that is what keeps them above the page, so the test looks
// where a visitor's eye does: the body.
const chips = host => [...host.querySelectorAll('a.lhd-card .cmp-chip')];

/* ---- 1. the rule, on its own -------------------------------------------- */
{
  eq(COMPARE_MAX, 4, 'four is the most anything can be compared (§4.2 item 7)');
  const base = ['a', 'b'];
  const added = toggleCompare(base, 'c');
  eq(added.list.join(''), 'abc', 'a pick is appended');
  eq(added.rejected, false, 'and is not a refusal');
  eq(base.join(''), 'ab', 'the input list is never mutated');
  eq(toggleCompare(['a', 'b', 'c'], 'b').list.join(''), 'ac', 'picking an added item removes it');
  const four = toggleCompare(toggleCompare(toggleCompare(['a'], 'b').list, 'c').list, 'd').list;
  eq(four.length, 4, 'four fit');
  const fifth = toggleCompare(four, 'e');
  eq(fifth.list.length, 4, 'a fifth is refused');
  eq(fifth.rejected, true, 'and says so, instead of silently doing nothing');
  eq(toggleCompare(four, 'c').list.length, 3, 'but removing one from a full tray still works');
}

/* ---- 2. the China cars page, clicked ------------------------------------ */
{
  const { host, quotes } = await mount();
  const cards = host.querySelectorAll('a.lhd-card');
  ok(cards.length === 5, `all five cars render (found ${cards.length})`);
  ok(chips(host).length === 5, 'every card carries a Compare chip');
  ok(!document.body.querySelector('.cmp-tray'), 'no tray is shown before anything is picked');

  const pick = async i => click(chips(host)[i]);
  await pick(0); await pick(1);
  const tray = document.body.querySelector('.cmp-tray');
  ok(!!tray, 'picking a car raises the floating tray (it did not exist on this lane before)');
  eq(tray.querySelector('b')?.textContent, '2 selected', 'the tray counts what is in it');
  ok(tray.querySelectorAll('.cmp-tray-cars img').length <= 2, 'with a thumbnail per car');
  ok(!document.body.querySelector('.cmp-tray-note'), 'and no "full" note before the tray is full');

  await pick(2); await pick(3);
  eq(document.body.querySelectorAll('.cmp-tray b')[0]?.textContent, '4 selected', 'four cars go in');
  ok(!!document.body.querySelector('.cmp-tray-note'), 'at four the tray says four is the most');
  await pick(4);
  eq(document.body.querySelectorAll('.cmp-tray b')[0]?.textContent, '4 selected', 'a fifth pick is refused, not silently dropped');
  ok(host.querySelectorAll('a.lhd-card .cmp-chip.on').length === 4, 'exactly four chips read "Added"');

  // The modal is the inventory's modal: same frame, same Remove, same CTA.
  await click(document.body.querySelector('.cmp-tray-open'));
  const modal = document.body.querySelector('.cmp-modal');
  ok(!!modal, 'Compare opens the side-by-side modal');
  ok(!!document.body.querySelector('.cmp-backdrop'), 'over a backdrop, above the page');
  eq(modal.querySelectorAll('thead th').length - 1, 4, 'one column per car');
  const head = modal.querySelector('h2')?.textContent || '';
  ok(/4 cars side by side/i.test(head), `the heading states the count (“${head}”)`);
  const rows = [...modal.querySelectorAll('tbody tr')].map(tr => tr.querySelector('th')?.textContent);
  ok(rows.includes('Price (FOB)'), 'the table compares FOB prices');
  ok(rows.includes('Mileage') && rows.includes('Transmission'), 'and the specs a buyer decides on');
  ok(rows.includes('Steering'), 'including steering');
  ok([...modal.querySelectorAll('tbody tr')].find(tr => tr.querySelector('th')?.textContent === 'Steering')
    ?.textContent.includes('Left-hand drive'), 'which says left-hand drive, because every one of these is');
  ok(/^\s*\$/.test([...modal.querySelectorAll('tbody tr')].find(tr => tr.querySelector('th')?.textContent === 'Price (FOB)')
    ?.querySelector('td')?.textContent || ''), 'prices keep the dollar headline on the dollar display');
  ok(modal.querySelectorAll('thead th button').length >= 4, 'each column can be removed');

  // Removing one leaves three, and the tray follows.
  await click([...modal.querySelectorAll('thead th button')].find(b => b.textContent.includes('Remove')));
  eq(document.body.querySelectorAll('.cmp-modal thead th').length - 1, 3, 'Remove drops that car from the table');
  eq(document.body.querySelectorAll('.cmp-tray b')[0]?.textContent, '3 selected', 'and from the tray');
  ok(!document.body.querySelector('.cmp-tray-note'), 'the full note goes when the tray is no longer full');

  // Escape closes the modal and leaves the tray — a close is not a clear.
  await act(async () => {
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await new Promise(r => setTimeout(r, 20));
  });
  ok(!document.body.querySelector('.cmp-modal'), 'Escape closes the comparison');
  ok(!!document.body.querySelector('.cmp-tray'), 'the tray stays, so nothing picked is lost');

  // The CTA asks about the cars that are actually in the tray.
  await click(document.body.querySelector('.cmp-tray-open'));
  await click([...document.body.querySelectorAll('.cmp-modal .cmp-cta button')][0]);
  const quote = quotes[quotes.length - 1] || {};
  eq(quote.source, 'lhd-compare', 'the modal CTA opens a China cars enquiry');
  eq((quote.refs || []).length, 3, 'quoting the three cars being compared');

  // Clearing is the one action that empties it.
  await click(document.body.querySelector('.cmp-tray-clear'));
  ok(!document.body.querySelector('.cmp-tray'), 'clearing removes the tray');
  ok(!document.body.querySelector('.cmp-modal'), 'and closes the modal, so nothing is left open over an empty tray');
  ok(host.querySelectorAll('a.lhd-card .cmp-chip.on').length === 0, 'every chip reads Compare again');
}

/* ---- 3. one rule, three lanes ------------------------------------------- */
{
  const tray = readFileSync('src/compare-tray.jsx', 'utf8');
  ok(/export const COMPARE_MAX = 4/.test(tray), 'the cap is written once, in src/compare-tray.jsx');
  const lhd = readFileSync('src/lhd.jsx', 'utf8');
  const mach = readFileSync('src/machinery.jsx', 'utf8');
  const inv = readFileSync('src/inner-page.jsx', 'utf8');
  for (const [name, src] of [['China cars', lhd], ['machinery', mach], ['inventory', inv]]) {
    ok(/from '\.\/compare-tray\.jsx'/.test(src), `${name} takes the compare rule from the shared module`);
    ok(/applyCompare\(/.test(src), `${name} applies it rather than re-implementing the cap`);
  }
  ok(!/slice\(-3\)|slice\(-4\)/.test(lhd + mach + inv), 'no lane slices its own list to a private cap');
  ok(!/function CompareTray/.test(lhd), 'the China cars lane no longer defines its own tray');
  ok(!/lhd-compare-table/.test(readFileSync('src/lhd.css', 'utf8')), 'and its private table styling is gone');
  ok(!errors.length, `no React errors while clicking through${errors.length ? ': ' + errors[0] : ''}`);
}

console.log(`\ncar-compare: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
