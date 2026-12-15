// /left-hand-drive — the four navigation faults the owner reported with
// screenshots on 2026-12-13, walked through in a real browser DOM:
//
//   1. "an extra line running below the slide" — a gold bar that read as a
//      timer sat under the hero caption. It must be gone, and the stage must
//      keep nothing that animates for the full slide interval.
//   2. "ctrl click on the car does not open it in a new tab" — the cards and the
//      hero slides swallowed every click with preventDefault(), so Ctrl/Cmd,
//      Shift and middle-click could not reach the browser.
//   3. "from a china car page I click Inventory, then China cars and it does not
//      come back" — the open car lived in `?ref=` outside the route, so the
//      header link rewrote the same URL and the page never moved. The list and
//      the car are two honest routes now.
//   4. a reload/share of `/left-hand-drive?ref=…` must still open that car.
//
// `navigate` in these tests is the app's own: the shell writes the address bar
// and hands the route back down, which is exactly what was broken.
import { JSDOM } from 'jsdom';

const START = '/left-hand-drive';
const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'https://ar7traders.com' + START,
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
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('dispatchEvent', dom.window.dispatchEvent.bind(dom.window));
setGlobal('localStorage', dom.window.localStorage);
setGlobal('sessionStorage', dom.window.sessionStorage);
dom.window.scrollTo = () => {};
setGlobal('scrollTo', dom.window.scrollTo);
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.matchMedia = dom.window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
setGlobal('matchMedia', dom.window.matchMedia);
setGlobal('IntersectionObserver', class { constructor(cb) { this.cb = cb; } observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
setGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

// Two cars, the shape api/_lhd.js hands the site.
const CARS = [
  { ref: 'AR7-LHD-0001', name: 'Wuling Hongguang mini EV', brand: 'Wuling', model: 'Hongguang mini EV', year: 2024, km: 27000, fuel: 'Electric', body: 'Hatchback', transmission: 'Automatic', price_usd: 5550, listed_at: '2026-11-02T09:00:00Z',
    images: ['https://cdn.example.com/lhd-photos/lhd-1-01.webp', 'https://cdn.example.com/lhd-photos/lhd-1-02.webp'],
    image: 'https://cdn.example.com/lhd-photos/lhd-1-01.webp' },
  { ref: 'AR7-LHD-0002', name: 'Chery Tiggo 9', brand: 'Chery', model: 'Tiggo 9', year: 2024, km: 22000, fuel: 'Petrol', body: 'SUV', price_usd: 14300, listed_at: '2026-12-10T09:00:00Z',
    images: ['https://cdn.example.com/lhd/b.webp'], image: 'https://cdn.example.com/lhd/b.webp' }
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
const { App } = await import('../src/main.jsx');
const { CurrencyProvider } = await import('../src/currency.jsx');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };

const errors = [];
// jsdom logs this when an anchor click is NOT prevented — which is exactly what
// the Ctrl-click assertions want to see. In a browser that click opens a tab;
// jsdom has no tab, so it says so. Drop that one notice, keep everything else.
const JSDOM_NAV = /Not implemented: navigation/;
console.error = (...a) => {
  const line = a.map(String).join(' ');
  if (JSDOM_NAV.test(line)) return;
  errors.push(line);
};

const settle = async (ms = 60) => { await act(async () => { await new Promise(r => setTimeout(r, ms)); }); };

async function bootAt(path) {
  dom.window.history.replaceState({}, '', path);
  for (const el of [...document.body.children]) el.remove();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => { root.render(React.createElement(CurrencyProvider, null, React.createElement(App))); });
  // The China desk is a lazy chunk: wait for it to land and for stock to arrive.
  for (let i = 0; i < 12 && !document.querySelector('.lhd-page, .lhd-detail'); i++) await settle(40);
  await settle(40);
  return { root, host };
}

const search = () => dom.window.location.search || '';
const pathname = () => dom.window.location.pathname;
const refInUrl = () => new URLSearchParams(search()).get('ref');

const click = async (el, opts = {}) => {
  let seen = null;
  const handler = e => { seen = e; };
  el.addEventListener('click', handler, { once: true });
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0, ...opts }));
    await new Promise(r => setTimeout(r, 40));
  });
  el.removeEventListener('click', handler);
  return seen;
};

const link = href => document.querySelector(`a[href="${href}"]`);

async function main() {
  /* ---- 1. a shared link opens the car, and the timer line is gone -------- */
  {
    await bootAt(`/left-hand-drive?ref=AR7-LHD-0001`);
    ok(!!document.querySelector('.lhd-detail'), 'a shared /left-hand-drive?ref=… link opens that car');
    ok(/Wuling/.test(document.querySelector('.lhd-detail')?.textContent || ''), 'and it is the car the link named');
    ok(refInUrl() === 'AR7-LHD-0001', `the address bar still names it (${search()})`);
  }

  /* ---- 1b. the stage on the catalogue: no timer line, links only -------- */
  {
    await bootAt(START);
    const stage = document.querySelector('.lhd-stage');
    ok(!!stage, 'the catalogue carries the hero stage');
    if (stage) {
      ok(!stage.querySelector('.lhd-stage-progress'), 'the gold line under the slide is gone (no .lhd-stage-progress)');
      const slides = [...stage.querySelectorAll('.lhd-slide')];
      ok(slides.length > 0, `the stage still stacks its slides (${slides.length})`);
      ok(slides.every(sl => sl.tagName === 'A'), 'every hero slide is a real link, like the inventory stage');
      ok(slides.some(sl => /^\/left-hand-drive\?ref=AR7-LHD-/.test(sl.getAttribute('href') || '')),
        'and its href is the car’s own URL');
      ok(!stage.querySelector('[class*="progress"]'), 'nothing under the slide animates for the whole interval');
    }
  }

  /* ---- 2. Ctrl/Cmd/middle-click opens a new tab, plain click opens the car */
  {
    await bootAt(START);
    const card = document.querySelector('a.lhd-card');
    ok(!!card, 'the catalogue renders its cards');
    ok((card?.getAttribute('href') || '') === '/left-hand-drive?ref=AR7-LHD-0002'
      || /^\/left-hand-drive\?ref=AR7-LHD-/.test(card?.getAttribute('href') || ''),
      `each card links to its own car page (${card?.getAttribute('href')})`);

    const plain = await click(card);
    ok(plain && plain.defaultPrevented, 'a plain click is handled in-app (never a full page load)');
    ok(!!document.querySelector('.lhd-detail'), 'and it opens the car');

    await bootAt(START);
    const card2 = document.querySelector('a.lhd-card');
    const ctrl = await click(card2, { ctrlKey: true });
    ok(ctrl && ctrl.defaultPrevented === false,
      'Ctrl-click is left to the browser — the new tab opens on the card’s own URL');
    ok(!document.querySelector('.lhd-detail'), 'and the current tab does not navigate');
    ok(refInUrl() === null, 'the catalogue URL stays clean while the new tab opens');

    const meta = await click(card2, { metaKey: true });
    ok(meta && meta.defaultPrevented === false, 'Cmd-click (macOS) behaves the same');
    const middle = await click(card2, { button: 1 });
    ok(middle && middle.defaultPrevented === false, 'so does middle-click');

    // The hero's active slide is a link too.
    const stage = document.querySelector('.lhd-stage');
    const active = stage?.querySelector('.lhd-slide.active');
    ok(!!active, 'the hero has an active slide');
    if (active) {
      const ctrlSlide = await click(active, { ctrlKey: true });
      ok(ctrlSlide && ctrlSlide.defaultPrevented === false, 'Ctrl-click on the hero slide opens a new tab as well');
      ok(!document.querySelector('.lhd-detail'), 'and does not switch the current tab');
    }
  }

  /* ---- 3. China car → Inventory → China cars comes back ----------------- */
  {
    await bootAt(`/left-hand-drive?ref=AR7-LHD-0001`);
    ok(!!document.querySelector('.lhd-detail'), 'starting on a China car page');

    const chinaLink = link('/left-hand-drive');
    ok(!!chinaLink, 'the header carries the China cars link');
    await click(chinaLink);
    ok(pathname() === '/left-hand-drive' && search() === '', `China cars clears the open car (${pathname() + search()})`);
    ok(!document.querySelector('.lhd-detail'), 'and the car page closes');
    ok(!!document.querySelector('.lhd-card'), 'the catalogue is back');

    // Open a car again, then take the long way round: Inventory, then China.
    await click(document.querySelector('a.lhd-card'));
    ok(!!document.querySelector('.lhd-detail'), 'a card opens its car again');
    ok(refInUrl() === 'AR7-LHD-0002' || refInUrl() === 'AR7-LHD-0001', `the URL names the open car (${search()})`);

    const invLink = link('/inventory');
    ok(!!invLink, 'the header carries the Inventory link');
    await click(invLink);
    ok(pathname() === '/inventory', 'Inventory is reached');
    ok(refInUrl() === null, `?ref= does not ride along onto /inventory (${search()})`);

    await click(link('/left-hand-drive'));
    ok(pathname() === '/left-hand-drive', 'China cars comes back to the China page');
    ok(!!document.querySelector('.lhd-card'), 'with the catalogue on screen — not the car that was open before');
    ok(!document.querySelector('.lhd-detail'), 'and no car page left open');
  }

  /* ---- 4. the open car is a shareable, reloadable URL ------------------- */
  {
    await bootAt(START);
    await click(document.querySelector('a.lhd-card'));
    const openRef = refInUrl();
    ok(!!openRef, `opening a car puts it in the URL (${search()})`);

    // A reload is a fresh mount at the same address.
    await bootAt(`/left-hand-drive?ref=${openRef}`);
    ok(!!document.querySelector('.lhd-detail'), 'reloading that URL reopens the same car');
    ok((document.querySelector('.lhd-detail')?.textContent || '').includes('Chery')
      || (document.querySelector('.lhd-detail')?.textContent || '').includes('Wuling'),
      'and it is a real car page');

    // Back/Forward are the shell's, and they follow the same route state.
    await act(async () => {
      dom.window.history.pushState({}, '', '/left-hand-drive');
      dom.window.dispatchEvent(new dom.window.PopStateEvent('popstate', { state: {} }));
      await new Promise(r => setTimeout(r, 60));
    });
    ok(!document.querySelector('.lhd-detail'), 'Back to the catalogue URL closes the car page');
    ok(!!document.querySelector('.lhd-card'), 'and shows the list');
  }

  ok(errors.length === 0, `no React errors along the way${errors.length ? ' — ' + errors[0].slice(0, 160) : ''}`);

  say(`\nlhd-navigation: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

await main();
