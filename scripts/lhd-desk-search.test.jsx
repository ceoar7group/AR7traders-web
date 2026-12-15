// The Chinese cars desk — finding a car by name, and what a preview says about
// its photographs.
//
// Owner (2026-12-13):
//   • "like the japan car scraper this china car scraper should have option to
//     search and scrap cars via mentioning the car's name";
//   • "on this web all cars are without watermark yet the china car scrapper is
//     assuming them as water marked";
//   • "if i dont want to list any then cancel option".
//
// So this mounts the REAL desk with a stubbed API and checks the four things a
// screen has to get right, because no source-level assertion can see them:
//
//   1. Typing a name and pressing Search posts that name as `query` — it does
//      not silently crawl the whole catalogue.
//   2. The preview says which name it answers, and each car says which pictures
//      were left out and WHY (a logo is a logo, not a watermark).
//   3. A car whose gallery is thinner than the desk prefers is shown with that
//      note, not quietly dropped.
//   4. Cancel discards the preview and writes nothing; "0 cars ready" shows the
//      skip ledger instead of a guess about watermarks.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'https://ar7traders.com/crm',
  pretendToBeVisual: true
});

const g = globalThis;
const setGlobal = (k, v) => {
  try { g[k] = v; } catch { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); }
};
for (const k of ['window', 'document', 'navigator', 'location', 'history', 'HTMLElement', 'HTMLInputElement',
  'Element', 'Node', 'Event', 'MouseEvent', 'CustomEvent', 'KeyboardEvent', 'getComputedStyle',
  'localStorage', 'sessionStorage']) setGlobal(k, dom.window[k]);
setGlobal('requestAnimationFrame', cb => setTimeout(() => cb(Date.now()), 0));
setGlobal('cancelAnimationFrame', id => clearTimeout(id));
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('scrollTo', () => {});
setGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
setGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
setGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

const calls = [];
/** What the scrape step answers — replaced per case. */
let scrapeReply = () => ({ previews: [], skipped: [], warnings: [], note: 'Previews only.' });

setGlobal('fetch', async (url, options = {}) => {
  const u = String(url);
  const body = options?.body ? JSON.parse(options.body) : null;
  calls.push({ url: u, method: options.method || 'GET', body });
  const reply = (status, payload) => ({
    ok: status < 400, status,
    json: async () => payload, text: async () => JSON.stringify(payload)
  });
  if (u.includes('lhd=desk')) return reply(200, { cars: [], settings: {}, sources: [{ key: 'bymotorcar', label: 'China LHD export stock' }] });
  if (u.includes('lhd=scrape')) return reply(200, scrapeReply(body));
  if (u.includes('lhd=import')) return reply(200, { imported: 1, refreshed: 0, skipped: [], failed: [], thin: [], cars: [], note: '' });
  return reply(404, {});
});

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { LhdDesk } = await import('../src/crm-lhd.jsx');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; process.stderr.write('  ✗ ' + msg + '\n'); } };

const errors = [];
console.error = (...a) => { errors.push(a.map(String).join(' ')); };

const notices = [];
const host = document.createElement('div');
document.body.appendChild(host);
const root = createRoot(host);
await act(async () => {
  root.render(React.createElement(LhdDesk, { token: 'tok', notify: m => notices.push(String(m)), isAdmin: true }));
  await new Promise(r => setTimeout(r, 40));
});
await act(async () => { await new Promise(r => setTimeout(r, 40)); });

const click = async el => {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await new Promise(r => setTimeout(r, 40));
  });
};
const type = async (input, value) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 10));
  });
};
const text = () => host.textContent.replace(/\s+/g, ' ');

const nameInput = () => host.querySelector('.lhd-name-search input');
const searchButton = () => host.querySelector('.lhd-name-search-go');
const scrapeCalls = () => calls.filter(c => c.url.includes('lhd=scrape'));

// ===========================================================================
say('\n== 1. the name search exists, and it searches the SOURCE ==');
{
  ok(!!nameInput(), 'the Chinese cars desk has a "find a car by name" box');
  ok(!searchButton()?.disabled === false, 'its Search button starts disabled — an empty name searches nothing');
  await type(nameInput(), 'Chery Tiggo 9');
  ok((nameInput().value || '') === 'Chery Tiggo 9', 'the box takes the name');
  ok(searchButton().disabled === false, 'and the button wakes up once there is a name');
}

scrapeReply = () => ({
  ok: true,
  query: 'Chery Tiggo 9',
  previews: [{
    url: 'https://bymotorcar.com/product/used-chery-tiggo-9-2024-36807/',
    title: 'Used 2024 Chery Tiggo 9', brand: 'Chery', model: 'Tiggo 9', year: 2024, km: 22000,
    fuel: 'Petrol', body: 'SUV', transmission: 'Automatic', price_usd: 14302, source: 'bymotorcar',
    images: ['https://bymotorcar.com/wp-content/uploads/2026/12/used-chery-tiggo-9-2024-36807-1.jpg'],
    image: 'https://bymotorcar.com/wp-content/uploads/2026/12/used-chery-tiggo-9-2024-36807-1.jpg',
    photos_rejected: 2,
    photos_dropped: [
      { url: 'https://bymotorcar.com/wp-content/uploads/2026/12/logo.png', code: 'logo-shape', reason: 'the site logo or a banner, not a car photo' },
      { url: 'data:image/gif;base64,R0lGOD', code: 'not-http', reason: 'an inline placeholder, not a photograph' }
    ],
    photoShort: true, photosPreferred: 3
  }],
  skipped: [{ url: 'https://bymotorcar.com/product/used-leapmotor-t03-2023/', reason: 'does not mention "Chery Tiggo 9"' }],
  warnings: ['1 car came back with fewer photographs than the desk prefers. They are previewed anyway — untick any you would rather not list.'],
  diagnosis: [{ reason: 'does not mention "Chery Tiggo 9"', count: 1 }],
  note: 'Preview only, for the name “Chery Tiggo 9” — nothing was written.'
});

{
  await click(searchButton());
  const post = scrapeCalls().pop();
  ok(!!post, 'Search ran a scrape');
  ok(post?.body?.query === 'Chery Tiggo 9', `and posted the name as query ("${post?.body?.query}")`);
  ok(!('refresh' in (post?.body || {})) || post.body.refresh === false, 'with the desk’s own refresh setting, not a silent re-read');
  ok(/1 car ready for “Chery Tiggo 9”/.test(text()), 'the preview names the car it answers for');
  ok(/Preview only, for the name/.test(text()), 'and repeats the server’s own note about what was searched');
}

// ===========================================================================
say('\n== 2. the pictures it left out are named, and none of them is called watermarked ==');
{
  const body = text();
  ok(/2 pictures left out/.test(body), 'the card counts the pictures that were left out');
  ok(/the site logo or a banner, not a car photo/.test(body), 'and says the logo was a logo');
  ok(/an inline placeholder, not a photograph/.test(body), 'and that the placeholder was a placeholder');
  ok(!/watermark/i.test(body), 'nothing on the preview calls a clean car watermarked');
  ok(/1 of 1 photograph\(s\) kept/.test(body), 'the remaining photograph is ticked and kept');
  ok(/Only 1 publishable photograph/.test(body), 'a thin gallery is stated plainly');
  ok(/fewer photographs than the desk prefers/.test(body), 'and the run says so once, in the desk’s own words');
}

// ===========================================================================
say('\n== 3. cancel: list none of them, write nothing ==');
{
  const before = calls.filter(c => c.url.includes('lhd=import')).length;
  const cancel = [...host.querySelectorAll('button')].find(b => /Cancel preview/i.test(b.textContent || ''));
  ok(!!cancel, 'the preview offers Cancel');
  await click(cancel);
  ok(host.querySelector('.lhd-preview') === null, 'and it takes the preview away');
  ok(calls.filter(c => c.url.includes('lhd=import')).length === before, 'without importing anything');
  ok(notices.some(n => /Preview cleared — nothing was imported/.test(n)), 'saying so, so nobody thinks a car was written');
}

// ===========================================================================
say('\n== 4. "0 cars ready" explains WHY, from the skip ledger ==');
{
  scrapeReply = () => ({
    ok: true,
    previews: [],
    skipped: [
      { url: 'https://bymotorcar.com/product/a/', reason: 'no publishable photograph — 2 left out (the site logo or a banner, not a car photo)' },
      { url: 'https://bymotorcar.com/product/b/', reason: 'no publishable photograph — 2 left out (the site logo or a banner, not a car photo)' }
    ],
    warnings: ['Nothing came back for this run: 2 listings skipped — 2 × no publishable photograph — 2 left out (the site logo or a banner, not a car photo).'],
    diagnosis: [{ reason: 'no publishable photograph — N left out (the site logo or a banner, not a car photo)', count: 2 }],
    note: 'Previews only — nothing was written.'
  });
  await type(nameInput(), '');
  const runButton = [...host.querySelectorAll('.lhd-runbar button')].find(b => /Run scraper/.test(b.textContent || ''));
  await click(runButton);
  const post = scrapeCalls().pop();
  ok(!('query' in (post?.body || {})), 'the plain Run button crawls the catalogue — no stray query is sent');
  const body = text();
  ok(/No car passed the rules this run/.test(body), 'the empty preview says so');
  ok(host.querySelectorAll('.lhd-diagnosis li').length === 1, 'and lists the skip ledger');
  ok(/2× no publishable photograph/.test(body), 'with the count and the real reason');
  ok(/the site logo or a banner/.test(body), 'naming the picture that was left out');
  ok(!/watermark/i.test(body), 'never asserting a watermark nobody found');
}

// ===========================================================================
say('\n== 4b. a preview card shows its car even when the listing photo was refused ==');
{
  // Owner screenshot, 2026-12-13: a preview tile reading "no photo" sitting above
  // a gallery of twelve ticked photographs. The card read `car.image` — the
  // listing thumbnail the watermark rule is allowed to drop — and ignored the
  // gallery the import had just built.
  scrapeReply = () => ({
    ok: true,
    previews: [{
      url: 'https://bymotorcar.com/product/byd-seal-2025/',
      title: 'Used 2025 BYD Seal', brand: 'BYD', model: 'Seal', year: 2025, km: 8000,
      fuel: 'Electric', body: 'Sedan', transmission: 'Automatic', price_usd: 22400, source: 'bymotorcar',
      images: ['https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-front.webp',
               'https://bymotorcar.com/wp-content/uploads/2026/12/byd-seal-2025-rear.webp'],
      image: null,
      photos_rejected: 1,
      photos_dropped: [{ url: 'https://bymotorcar.com/wp-content/uploads/2026/12/logo.png', code: 'logo-shape', reason: 'the site logo or a banner, not a car photo' }],
      photoShort: false, photosPreferred: 3
    }],
    skipped: [], warnings: [], diagnosis: [],
    note: 'Preview only — nothing was written.'
  });
  const runButton = [...host.querySelectorAll('.lhd-runbar button')].find(b => /Run scraper/.test(b.textContent || ''));
  await click(runButton);
  const tile = host.querySelector('.lhd-preview');
  ok(!!tile, 'the preview renders');
  const img = tile?.querySelector('img');
  ok(!!img, 'the preview card carries a photograph');
  ok((img?.getAttribute('src') || '').includes('byd-seal-2025-front.webp'),
    `and it is the car’s own gallery cover, not a blank “no photo” (${img?.getAttribute('src') || 'none'})`);
  ok(!/no photo/.test(tile?.textContent || ''), 'nothing on the card says “no photo”');
  const cancel2 = [...host.querySelectorAll('button')].find(b => /Cancel preview/i.test(b.textContent || ''));
  if (cancel2) await click(cancel2);
}

say('\n== 5. the desk stayed healthy ==');
{
  ok(errors.length === 0, `no React errors (${errors.length})`);
  ok(!host.textContent.includes('The Chinese cars desk hit a problem'), 'the desk did not fall into its error panel');
}

await act(async () => { root.unmount(); });
host.remove();

say(`\nlhd-desk-search: ${pass} passed, ${fail} failed`);
// The desk holds a fetch and a timer; the assertions are done, so leave now
// rather than waiting for jsdom's handles to drain.
process.exit(fail ? 1 : 0);
