// "Inspection available" on the card (AUDIT-2026-12-12-QA-GROWTH.md §4.2 item 8).
//
// The pre-purchase inspection only appeared inside the enquiry flow — after the
// buyer had already picked a car. The audit asked for it on the card. This test
// checks the China cars card (the lane whose card is its own component) and the
// one sentence all three catalogues share; the inventory and machinery cards are
// asserted where the app is already mounted, in scripts/client-mount.test.jsx.
// It also checks the sentence stays inside CLAIMS-POLICY: an option the buyer can
// order, never a claim that we inspected the unit ourselves.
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

// Two China cars, the payload shape api/_lhd.js serves the page.
const CARS = [1, 2].map(n => ({
  ref: `AR7-LHD-000${n}`, name: n === 1 ? 'Wuling Hongguang mini EV' : 'Chery Tiggo 9',
  brand: n === 1 ? 'Wuling' : 'Chery', model: n === 1 ? 'Hongguang mini EV' : 'Tiggo 9',
  year: 2024, km: 20000 + n * 1000, fuel: 'Petrol', body: 'SUV', transmission: 'Automatic',
  price_usd: 5000 + n * 9000, listed_at: `2026-12-0${n}T09:00:00Z`,
  images: [`https://cdn.example.com/lhd/${n}.webp`], image: `https://cdn.example.com/lhd/${n}.webp`
}));
setGlobal('fetch', url => {
  const u = String(url);
  if (u.includes('lhd=list')) return Promise.resolve({ ok: true, status: 200, json: async () => ({ cars: CARS, updatedAt: null }), text: async () => '' });
  return Promise.resolve({ ok: false, status: 404, json: async () => ({}), text: async () => '' });
});

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
// Everything is mounted with the real client renderer: react-dom/server pulls
// node built-ins through `require`, which an ESM bundle cannot do.
const { CurrencyProvider } = await import('../src/currency.jsx');
const { LhdPage } = await import('../src/lhd.jsx');
const { InspectionBadge, INSPECTION_LABEL, INSPECTION_NOTE } = await import('../src/inspection-badge.jsx');
const { readFileSync } = await import('node:fs');

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; process.stdout.write('  ✓ ' + msg + '\n'); } else { fail++; process.stderr.write('  ✗ ' + msg + '\n'); } };
const eq = (a, b, msg) => ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);

/* ---- 1. the words ------------------------------------------------------- */
{
  eq(INSPECTION_LABEL, 'Inspection available', 'the card says "Inspection available"');
  eq(INSPECTION_NOTE, 'Third-party inspection available before payment, on request',
    'and states in full who does it and when it is paid for');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(React.createElement(InspectionBadge)); });
  const badge = host.querySelector('.inspection-badge');
  ok(!!badge, 'the badge renders');
  ok((badge?.textContent || '').includes(INSPECTION_LABEL), 'with its label');
  eq(badge?.getAttribute('aria-label'), INSPECTION_NOTE, 'and the full sentence for a screen reader');
  ok(!/we inspect|our inspection|inspected by AR7/i.test(host.innerHTML),
    'it never claims AR7 inspected the unit — the inspection is third-party and on request');
  root.unmount();
}

/* ---- 3. the China cars card --------------------------------------------- */
{
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(CurrencyProvider, null,
      React.createElement(LhdPage, { navigate: () => {}, openAuction: () => {} })));
    await new Promise(r => setTimeout(r, 40));
  });
  await act(async () => { await new Promise(r => setTimeout(r, 40)); });
  const cards = [...host.querySelectorAll('a.lhd-card')];
  ok(cards.length === 2, `both China cars render (${cards.length})`);
  ok(cards.every(c => c.querySelector('.inspection-badge')), 'every China cars card carries the badge');
  const badge = cards[0].querySelector('.inspection-badge');
  eq(badge?.getAttribute('aria-label'), INSPECTION_NOTE, 'with the same full sentence as the inventory card');
  ok((badge?.textContent || '').includes('Inspection available'), 'and the same visible words');
  ok(!host.querySelector('.lhd-detail .inspection-badge'), 'nothing is added to the car page that already said it in full');
}

/* ---- 5. one component, three lanes -------------------------------------- */
{
  for (const [name, file] of [['inventory', 'src/main.jsx'], ['China cars', 'src/lhd.jsx'], ['machinery', 'src/machinery.jsx']]) {
    const src = readFileSync(file, 'utf8');
    ok(/from '\.\/inspection-badge\.jsx'/.test(src), `${name} takes the badge from the shared module`);
    ok(/<InspectionBadge/.test(src), `${name} renders that component, not its own copy of the words`);
  }
  const badgeSrc = readFileSync('src/inspection-badge.jsx', 'utf8');
  ok(/Third-party inspection available before payment, on request/.test(badgeSrc),
    'the sentence is written once, so the three catalogues cannot drift');
  // CLAIMS-POLICY §2 forbids unsubstantiated performance claims; this one is a
  // service the site already offers, so no rating/percentage/count may ride along.
  ok(!/\d+\s*%|\d+\s*(cars|units|machines)\s*(sold|inspected)/i.test(badgeSrc),
    'and carries no figure, percentage or count — nothing CLAIMS-POLICY.md forbids');
}

console.log(`\ninspection-badge: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
