// The China catalogue in Russian — mounted, not grepped.
//
//   npm run test:lhd-i18n
//
// scripts/i18n-switch.test.mjs proves the keys exist and that src/lhd.jsx calls
// t(); it cannot prove the page a Russian visitor actually gets. This mounts the
// real provider and the real LhdPage in jsdom at /left-hand-drive?lang=ru and
// reads the rendered HTML back — the same standard the currency and inventory
// render tests use. 2026-12-15 (owner: "I want russian translation as well").
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  url: 'https://ar7traders.com/left-hand-drive?lang=ru', pretendToBeVisual: true
});
const g = globalThis;
const setGlobal = (k, v) => { try { g[k] = v; } catch { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); } };
for (const k of ['window', 'document', 'navigator', 'location', 'history', 'localStorage', 'CustomEvent', 'Event']) setGlobal(k, dom.window[k]);
setGlobal('requestAnimationFrame', cb => setTimeout(() => cb(Date.now()), 0));
setGlobal('cancelAnimationFrame', id => clearTimeout(id));
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('dispatchEvent', dom.window.dispatchEvent.bind(dom.window));
setGlobal('matchMedia', dom.window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })));
dom.window.matchMedia = g.matchMedia;
// The catalogue fetches its stock; an empty success is enough — the copy under
// test is the hero, the toolbar and the sort list, none of which needs a car.
g.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({ cars: [] }) });
g.window.fetch = g.fetch;
for (const name of ['IntersectionObserver', 'ResizeObserver']) {
  g[name] = class { observe() {} unobserve() {} disconnect() {} };
  g.window[name] = g[name];
}

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { LanguageProvider } = await import('../src/i18n.jsx');
const { LhdPage, LhdPage: _p } = await import('../src/lhd.jsx');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; say('  ✗ ' + msg); } };

const root = createRoot(document.getElementById('root'));
await act(async () => {
  root.render(React.createElement(LanguageProvider, null, React.createElement(LhdPage, { navigate: () => {} })));
});
await act(async () => { await new Promise(r => setTimeout(r, 400)); });
const html = document.body.innerHTML;

say('\n-- /left-hand-drive?lang=ru, rendered --');
ok(/lang=ru/.test(location.search), 'the page boots in Russian');
ok(/КИТАЙСКИЕ АВТОМОБИЛИ/.test(html), 'hero kicker is Russian');
ok(/Автомобили с левым рулём/.test(html), 'hero headline is Russian');
ok(/Сортировка/.test(html), 'the sort label is Russian');
ok(/Сначала старые объявления/.test(html), 'the sort options are Russian');
ok(/Избранное/.test(html), 'the saved toggle is Russian');
ok(/Любой бюджет/.test(html) && /Все типы кузова/.test(html), 'the toolbar selects are Russian');
ok(!/CHINA CARS · LEFT-HAND-DRIVE STOCK/.test(html), 'no English kicker is left behind');
ok(!/Browse China cars/.test(html), 'no English hero button is left behind');

say(`\nlhd-i18n-render: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
