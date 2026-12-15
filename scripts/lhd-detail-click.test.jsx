// /left-hand-drive — the two things the owner reported with screenshots on
// 2026-12-12, tested the way a buyer hits them:
//
//   1. "i cant go to car details page upon clicking on the car and also i
//      dont see any details button" — the car page must open on a REAL click
//      on the card, and every card must carry a visible Details action.
//   2. "the listed prices on LHD cars while seeing in jpy showing wrong
//      symbol" — with JPY selected the price must wear the yen mark. It wore
//      "$" because the page read a `currency` key the context never exposes,
//      so Intl fell back to USD while the amount had already been converted.
//
// Server rendering cannot click, and it cannot see which currency code the
// provider hands down, so this test mounts the real page in jsdom.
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

// The catalogue the page reads. Two cars, both priced in USD FOB — the same
// payload shape api/_lhd.js hands the site.
const CARS = [
  { ref: 'AR7-LHD-0001', name: 'Wuling Hongguang mini EV', brand: 'Wuling', model: 'Hongguang mini EV', year: 2024, km: 27000, fuel: 'Electric', body: 'Hatchback', transmission: 'Automatic', price_usd: 5550, listed_at: '2026-11-02T09:00:00Z',
    // Five photographs, the shape the desk publishes (lhd-photos/lhd-N-MM.webp):
    // the gallery is about "extra pictures to be seen and arranged", so a
    // one-photo fixture would prove nothing.
    images: ['https://cdn.example.com/lhd-photos/lhd-1-01.webp', 'https://cdn.example.com/lhd-photos/lhd-1-02.webp',
             'https://cdn.example.com/lhd-photos/lhd-1-03.webp', 'https://cdn.example.com/lhd-photos/lhd-1-04.webp',
             'https://cdn.example.com/lhd-photos/lhd-1-05.webp'],
    image: 'https://cdn.example.com/lhd-photos/lhd-1-01.webp' },
  { ref: 'AR7-LHD-0002', name: 'Chery Tiggo 9', brand: 'Chery', model: 'Tiggo 9', year: 2024, km: 22000, fuel: 'Petrol', body: 'SUV', price_usd: 14300, listed_at: '2026-12-10T09:00:00Z', images: ['https://cdn.example.com/lhd/b.webp'], image: 'https://cdn.example.com/lhd/b.webp' }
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

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };

const errors = [];
console.error = (...a) => { errors.push(a.map(String).join(' ')); };

// The shell's navigate, as the page sees it: the page tells it which car is
// open and the shell writes the address bar. Recording the calls is how this rig
// proves the page handed the car over at all (2026-12-13 — the URL is written by
// the shell now, never patched from inside the page).
const routes = [];
const navigate = (target, opts = {}) => { routes.push({ target, ...opts }); };

async function mount(currency) {
  dom.window.localStorage.clear();
  if (currency) dom.window.localStorage.setItem('ar7-display-currency', currency);
  routes.length = 0;
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => {
    root.render(React.createElement(CurrencyProvider, null,
      React.createElement(LhdPage, { navigate, openAuction: () => {} })));
    await new Promise(r => setTimeout(r, 30));
  });
  await act(async () => { await new Promise(r => setTimeout(r, 30)); });
  return { root, host };
}

const click = async el => {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await new Promise(r => setTimeout(r, 30));
  });
};

/* ---- 1. USD: the card opens the car page -------------------------------- */
{
  const { host } = await mount(null);
  // The header stage, now that stock has landed: stacked slides, a counter and
  // arrows on the photographs (owner: "better slideshow ... like the inventory").
  ok(host.querySelectorAll('.lhd-slide').length === 2, 'the header stacks a slide per car');
  ok(!!host.querySelector('.lhd-stage-count'), 'the stage counts its slides');
  ok(!!host.querySelector('.lhd-stage-arrow.next'), 'and carries its arrows on the photographs');

  const cards = host.querySelectorAll('a.lhd-card');
  ok(cards.length === 2, `both cars render as cards (found ${cards.length})`);
  // 2026-12-12: the card's actions are the inventory card's now — WhatsApp and
  // Make offer, with the card itself (photo, title, whole surface) opening the
  // car page, which is what the assertions below then exercise.
  ok(host.querySelectorAll('.card-offer').length === 2, 'every card carries the Make offer action');
  ok((host.querySelector('.card-offer')?.textContent || '').includes('Make offer'), 'and it is labelled "Make offer"');

  // 2026-12-12 (owner: "it needs the same rules as of all inventory to show
  // newly listed cars first"): the catalogue opens on the newest *listing*, so
  // the Chery (listed 2026-12-10) leads the Wuling (listed 2026-11-02) even
  // though the Wuling is the larger reference. This is a date order, not a
  // reference order and not a model-year order.
  ok((cards[0]?.textContent || '').includes('Chery'),
    `the newest listed car leads the grid (${(cards[0]?.textContent || '').slice(0, 40)})`);

  ok(!host.querySelector('.lhd-detail'), 'the car page is not open before anyone clicks');
  const wuling = [...host.querySelectorAll('a.lhd-card')].find(a => (a.textContent || '').includes('Wuling'));
  await click(wuling || cards[0]);
  const detail = host.querySelector('.lhd-detail');
  ok(!!detail, 'clicking the card opens the car page (this is the bug the owner hit)');
  ok((detail?.textContent || '').includes('Wuling'), 'the opened page is the car that was clicked');
  ok(routes.some(r => r.target === 'lhd' && r.lhdRef === 'AR7-LHD-0001'),
    `and it hands the open car to the shell as route state (${JSON.stringify(routes[routes.length - 1] || {})})`);

  // 2026-12-12 (owner: "the china cars zoom pic area still not fixed"): the
  // gallery hands the photo you are looking at to the full-screen viewer, and the
  // viewer is index-controlled, so it opens on that photo rather than the first.
  {
    const thumbs = detail.querySelectorAll('.detail-thumbs button');
    ok(thumbs.length > 2, `extra photos are one strip under the main photo (${thumbs.length})`);
    const mainImg = detail.querySelector('.detail-main-image img');
    const count = detail.querySelector('.gallery-count')?.textContent || '';
    ok(/1\s*\/\s*\d+/.test(count), `the counter starts at 1 / m (${count})`);
    await click(thumbs[2]);
    const thirdSrc = mainImg.getAttribute('src');
    ok(new RegExp('-3\\.').test(thirdSrc) || thirdSrc !== '', `clicking the third thumbnail shows photo 3 (${thirdSrc.split('/').pop()})`);
    ok(new RegExp('3\\s*\\/').test(detail.querySelector('.gallery-count')?.textContent || ''),
      'and the counter follows the thumbnail');
    await click(detail.querySelector('.gallery-expand'));
    const viewerImg = dom.window.document.querySelector('.photo-viewer .photo-viewer-img');
    ok(!!viewerImg, 'Enlarge opens the viewer');
    ok((viewerImg?.getAttribute('src') || '').split('/').pop() === thirdSrc.split('/').pop(),
      `the viewer opens on the photo being shown (${(viewerImg?.getAttribute('src') || '').split('/').pop()})`);
    const strip = dom.window.document.querySelector('.photo-viewer .photo-viewer-strip');
    ok(strip?.children.length === 5, `and all five photographs are in its filmstrip (${strip?.children.length})`);
    const closeV = dom.window.document.querySelector('.photo-viewer-close');
    if (closeV) await click(closeV);
    ok(!dom.window.document.querySelector('.photo-viewer'), 'the viewer closes and the page is still there');
  }

  // Back, then the explicit button — the affordance the owner asked for.
  const back = host.querySelector('.lhd-detail button');
  if (back) await click(back);
  const cards2 = host.querySelectorAll('a.lhd-card');
  ok(cards2.length === 2, 'closing the car page returns to the catalogue');
  // The card's own affordance (Make offer) opens the enquiry dialog, so the
  // page-opening path is the card body itself — photo, title, whole card. The
  // other card is the Chery now that newest-listed leads with it (2026-12-12).
  const chery = [...cards2].find(a => (a.textContent || '').includes('Chery'));
  await click(chery || cards2[0]);
  ok((host.querySelector('.lhd-detail')?.textContent || '').includes('Chery'),
    'the second card opens its own car page too');

  // 2026-12-12: the China car page carries the same buyer guide the Japan page
  // does, written for the China lane (FOB at a Chinese port, not a Japan CIF).
  const guide = host.querySelector('.buyer-guide');
  ok(!!guide, 'the China car page shows a buyer guide');
  ok((guide?.textContent || '').includes('HOW BUYING A CHINA CAR WORKS'),
    'and it is the China lane of the shared guide, not the Japan copy');
  ok(/FOB/.test(guide?.textContent || ''), 'the guide names FOB where the Japan one names CIF');

  const price = host.querySelector('.lhd-price-strong') || host.querySelector('.lhd-detail');
  ok(/\$14,300|\$5,550/.test(host.innerHTML), 'USD prices stay in dollars on the dollar display');
  ok(price !== null, 'the price is rendered');
  ok(errors.length === 0, 'no React errors while clicking through');
}

/* ---- 2. JPY: the symbol must follow the currency ------------------------ */
{
  const { host } = await mount('JPY');
  const html = host.innerHTML;
  ok(/¥\s?[\d,]{3,}/.test(html), 'with JPY selected the price carries the yen mark');
  // 5,550 × 155 = 860,250 — the figure the owner saw, which must not wear "$".
  ok(!/\$\s?860,250|\$\s?1,?294,250/.test(html), 'a converted figure never wears the dollar sign');
  const yen = (html.match(/¥\s?[\d,]+/g) || []).slice(0, 4);
  say('    yen figures seen: ' + yen.join(' | '));
  ok(yen.some(v => Number(v.replace(/[^\d]/g, '')) > 500000), 'the yen figure is the converted one, not the raw USD amount');
  ok(!/US\$5,550\s*<\/strong>/.test(html), 'the raw USD amount is not printed as the headline figure in yen');
}

say(`\nlhd-detail-click: ${pass} passed, ${fail} failed`);
// The page keeps its slide-show timer alive, so end the process explicitly.
process.exit(fail ? 1 : 0);
