// Machinery scraper preview — every photograph, ticked, and a cancel that
// writes nothing.
//
// Owner (2026-12-13): "like the china car scraper the japan car scraper and
// machinery scraper should have previews of all the pics and select unselect
// option and also if i dont want to list any then cancel option".
//
// The China desk and the Japan desk already showed every photograph with a tick
// each; the machinery preview showed the FIRST photograph and nothing else, so
// a supplier page's junk second picture could only be removed after importing
// it. This test mounts the REAL panel against a stubbed API and drives it:
//
//   1. Every photograph of every candidate is on screen, with a count.
//   2. Unticking one changes the count and is what the confirm sends — the
//      machine that was touched carries two pictures, the one that was not is
//      sent exactly as the scraper returned it.
//   3. Cancel preview puts the review away, sends no confirm, and says so.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'https://ar7traders.com/crm',
  pretendToBeVisual: true
});

const g = globalThis;
const setGlobal = (k, v) => {
  try { g[k] = v; } catch { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); }
};
for (const k of ['window', 'document', 'navigator', 'location', 'history', 'HTMLElement', 'Element',
  'Node', 'Event', 'MouseEvent', 'CustomEvent', 'KeyboardEvent', 'getComputedStyle',
  'localStorage', 'sessionStorage']) setGlobal(k, dom.window[k]);
setGlobal('requestAnimationFrame', cb => setTimeout(() => cb(Date.now()), 0));
setGlobal('cancelAnimationFrame', id => clearTimeout(id));
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
setGlobal('scrollTo', () => {});
setGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
setGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
setGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('dispatchEvent', dom.window.dispatchEvent.bind(dom.window));
dom.window.scrollTo = () => {};
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
dom.window.confirm = () => true;

const errors = [];
console.error = (...a) => { errors.push(a.map(String).join(' ')); };

const PHOTO = (name, n) => `https://image.made-in-china.com/${name}-${n}.jpg`;
const CANDIDATES = [
  {
    name: 'Sany SY215C excavator', brand: 'Sany', model: 'SY215C', type: 'Excavators', year: 2021,
    hours: 4200, supplierPrice: 41000, listPrice: 51250,
    images: [PHOTO('sany', 1), PHOTO('sany', 2), PHOTO('sany', 3)],
    specs: [['Operating weight', '21.5 t']],
    source: { url: 'https://supplier.example/sany-sy215c', rights: 'supplier-listing', adapter: 'product-page' }
  },
  {
    name: 'Komatsu PC200-8 excavator', brand: 'Komatsu', model: 'PC200-8', type: 'Excavators', year: 2020,
    hours: 5100, supplierPrice: 52000, listPrice: 65000,
    images: [PHOTO('komatsu', 1), PHOTO('komatsu', 2)],
    specs: [],
    source: { url: 'https://supplier.example/komatsu-pc200', rights: 'supplier-listing', adapter: 'product-page' }
  }
];

const requests = [];
setGlobal('fetch', async (url, options = {}) => {
  const value = String(url);
  const body = options.body ? JSON.parse(options.body) : {};
  requests.push({ url: value, method: options.method || 'GET', body });
  const answer = (status, payload) => ({
    ok: status >= 200 && status < 300, status,
    json: async () => payload, text: async () => JSON.stringify(payload)
  });
  if (value.includes('import=machinery&step=scraper')) {
    return answer(200, {
      ok: true,
      machines: CANDIDATES,
      previews: CANDIDATES.map(() => ({ warnings: [], review: { pass: true } })),
      skipped: [], warnings: [], stats: { previews: CANDIDATES.length },
      note: 'Previews only — nothing was written.'
    });
  }
  if (value.includes('import=machinery&step=confirm')) {
    // Echo back what was written so the panel's receipt is a clean write.
    return answer(200, {
      imported: (body.machines || []).length, updated: 0, rePriced: [],
      skipped: [], invalid: [], failed: [], machines: []
    });
  }
  if (value.includes('/api/settings')) return answer(200, {});
  return answer(404, { error: 'not found' });
});

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { MachineryImportPanel } = await import('../src/crm.jsx');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; process.stderr.write('  ✗ ' + msg + '\n'); } };

const click = async el => {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await new Promise(r => setTimeout(r, 30));
  });
};
const mount = async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const notices = [];
  await act(async () => {
    root.render(React.createElement(MachineryImportPanel, {
      token: 'photo-token', canWrite: true, notify: m => notices.push(String(m)), onImported: () => {}, machines: []
    }));
    await new Promise(r => setTimeout(r, 30));
  });
  await act(async () => { await new Promise(r => setTimeout(r, 30)); });
  return { host, root, notices, unmount: async () => { await act(async () => root.unmount()); host.remove(); } };
};
const text = host => host.textContent.replace(/\s+/g, ' ');

const panel = await mount();
const runButton = [...panel.host.querySelectorAll('button')].find(b => /run scraper/i.test(b.textContent));
await click(runButton);

// ===========================================================================
say('\n== 1. every photograph of every candidate is on screen ==');
{
  const cards = panel.host.querySelectorAll('.crm-scraper-list > li');
  ok(cards.length === 2, `both candidates are previewed (${cards.length})`);
  const strips = panel.host.querySelectorAll('.crm-scraper-photos');
  ok(strips.length === 2, `each candidate has a photograph strip (${strips.length})`);
  const first = cards[0].querySelectorAll('.crm-scraper-photo');
  ok(first.length === 3, `the first machine shows all three of its photographs (${first.length})`);
  ok(cards[1].querySelectorAll('.crm-scraper-photo').length === 2, 'the second shows both of its two');
  ok(/3 of 3 photographs will be imported/.test(text(cards[0])),
    'and the count says all of them are in — the default is unchanged');
  ok([...first].every(b => b.getAttribute('aria-pressed') === 'true'), 'every photograph starts ticked');
}

// ===========================================================================
say('\n== 2. unticking one is respected by the confirm ==');
{
  const cards = panel.host.querySelectorAll('.crm-scraper-list > li');
  const second = cards[0].querySelectorAll('.crm-scraper-photo')[1];
  ok(/Untick to leave this photograph out/.test(second.getAttribute('title') || ''), 'a ticked photograph offers to be left out');
  await click(second);
  ok(second.getAttribute('aria-pressed') === 'false', 'clicking it unticks that photograph');
  ok(/2 of 3 photographs will be imported/.test(text(panel.host.querySelectorAll('.crm-scraper-list > li')[0])),
    'and the count follows immediately');
  ok(second.getAttribute('title') === 'Tick to keep this photograph', 'the same control puts it back');
}

await click([...panel.host.querySelectorAll('.crm-import-actions button')].find(b => /confirm import/i.test(b.textContent)));
{
  const post = requests.filter(r => r.url.includes('step=confirm')).pop();
  ok(!!post, 'Confirm import posted');
  const machines = post?.body?.machines || [];
  ok(machines.length === 2, `both machines were sent (${machines.length})`);
  ok(JSON.stringify(machines[0].images) === JSON.stringify([PHOTO('sany', 1), PHOTO('sany', 3)]),
    `the touched machine carries exactly the two photographs that were kept (${JSON.stringify(machines[0].images)})`);
  ok(JSON.stringify(machines[1].images) === JSON.stringify(CANDIDATES[1].images),
    'the untouched machine is sent exactly as the scraper returned it');
  ok(!errors.some(e => /Warning|Invalid/.test(e)), 'no React complaints while the ticks changed');
}
await panel.unmount();

// ===========================================================================
say('\n== 3. cancel: list none of them, write nothing ==');
{
  const p = await mount();
  await click([...p.host.querySelectorAll('button')].find(b => /run scraper/i.test(b.textContent)));
  ok(!!p.host.querySelector('.crm-scraper-review'), 'the review is on screen');
  const confirmsBefore = requests.filter(r => r.url.includes('step=confirm')).length;
  const cancel = [...p.host.querySelectorAll('.crm-scraper-selection button')].find(b => /cancel preview/i.test(b.textContent));
  ok(!!cancel, 'the review offers Cancel preview');
  await click(cancel);
  ok(!p.host.querySelector('.crm-scraper-review'), 'and it takes the whole review away');
  ok(!p.host.querySelector('.crm-scraper-list'), 'with no candidates left on screen');
  ok(requests.filter(r => r.url.includes('step=confirm')).length === confirmsBefore, 'nothing was confirmed');
  ok(p.notices.some(n => /Preview cancelled — nothing was imported/.test(n)),
    `and the desk says so (“${p.notices.at(-1)}”)`);
  await p.unmount();
}

say(`\nmachinery-photos: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
