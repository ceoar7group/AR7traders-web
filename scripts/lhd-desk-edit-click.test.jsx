// The Chinese cars desk — editing a car that is already on the desk.
//
// Owner (2026-12-12): "the chinese car desk doesnt have editing option".
// A source-level check cannot tell whether the Edit control actually opens a
// usable form, so this mounts the real LhdDesk in jsdom with a stubbed API and
// drives it the way the operator will:
//
//   • every stock row carries Edit;
//   • clicking it opens the form with the car's own values in the boxes;
//   • unticking a photograph takes it out of the gallery that is sent;
//   • Save sends exactly what was typed, to ?lhd=update, once;
//   • a refusal from the server is shown in the form and keeps the editor open;
//   • Cancel closes without a request.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', {
  url: 'https://ar7traders.com/crm',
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
setGlobal('HTMLInputElement', dom.window.HTMLInputElement);
setGlobal('Element', dom.window.Element);
setGlobal('Node', dom.window.Node);
setGlobal('Event', dom.window.Event);
setGlobal('MouseEvent', dom.window.MouseEvent);
setGlobal('CustomEvent', dom.window.CustomEvent);
setGlobal('KeyboardEvent', dom.window.KeyboardEvent);
setGlobal('getComputedStyle', dom.window.getComputedStyle);
setGlobal('requestAnimationFrame', cb => setTimeout(() => cb(Date.now()), 0));
setGlobal('cancelAnimationFrame', id => clearTimeout(id));
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('localStorage', dom.window.localStorage);
setGlobal('sessionStorage', dom.window.sessionStorage);
setGlobal('scrollTo', () => {});
setGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
setGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} });
setGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });

const OWN = 'https://xyz.supabase.co/storage/v1/object/public/lhd-photos/lhd/a.webp';
const OWN2 = 'https://xyz.supabase.co/storage/v1/object/public/lhd-photos/lhd/b.webp';

const car = (id, ref, model, price, images) => ({
  id, ref, name: `Chery ${model}`, brand: 'Chery', model, title: `Chery ${model}`,
  year: 2024, km: 22000, fuel: 'Petrol', body: 'SUV', transmission: 'Automatic', engine: '2.0T',
  price_usd: price, summary: 'One owner.', images, image: images[0],
  published: true, status: 'Available', photos_rejected: 0, photos_mirrored: images.length
});

let rows = [
  car('car-1', 'AR7-LHD-0001', 'Tiggo 9', 14300, [OWN, OWN2]),
  car('car-2', 'AR7-LHD-0002', 'Tiggo 7', 9900, [OWN])
];

const calls = [];
let updateReply = null; // set per case: (payload) => ({ ok, status, body })

setGlobal('fetch', async (url, options = {}) => {
  const u = String(url);
  const body = options?.body ? JSON.parse(options.body) : null;
  calls.push({ url: u, method: options.method || 'GET', body });
  const reply = (status, payload) => ({
    ok: status < 400, status,
    json: async () => payload, text: async () => JSON.stringify(payload)
  });
  if (u.includes('lhd=desk')) {
    return reply(200, {
      cars: rows,
      settings: {},
      sources: [{ key: 'default', label: 'Default' }]
    });
  }
  if (u.includes('lhd=update')) {
    if (updateReply) return updateReply(body);
    const target = rows.find(r => r.id === body.id) || {};
    const merged = { ...target, ...body.patch, name: `${body.patch.brand} ${body.patch.model}` };
    rows = rows.map(r => (r.id === body.id ? merged : r));
    return reply(200, { id: body.id, car: merged, dropped: [], note: 'Saved. The website shows the new details.' });
  }
  return reply(404, {});
});

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { LhdDesk } = await import('../src/crm-lhd.jsx');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };

const errors = [];
console.error = (...a) => { errors.push(a.map(String).join(' ')); };

const notices = [];
const host = document.createElement('div');
document.body.appendChild(host);
const root = createRoot(host);
await act(async () => {
  root.render(React.createElement(LhdDesk, {
    token: 'tok', notify: m => notices.push(m), isAdmin: true, onRefresh: null
  }));
  await new Promise(r => setTimeout(r, 40));
});
await act(async () => { await new Promise(r => setTimeout(r, 40)); });

const click = async el => {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 }));
    await new Promise(r => setTimeout(r, 30));
  });
};

// jsdom does not run a form's activation behaviour from a click on its submit
// button, so fire the submit event the button would fire. React's onSubmit sees
// exactly what a browser sends.
const submit = async form => {
  await act(async () => {
    // Dispatched rather than requestSubmit(): jsdom runs constraint validation
    // on requestSubmit and silently does nothing when a field is invalid, which
    // would make this test pass for the wrong reason.
    form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
    await new Promise(r => setTimeout(r, 60));
  });
};

const type = async (input, value) => {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
    const proto = input.tagName === 'TEXTAREA'
      ? dom.window.HTMLTextAreaElement.prototype
      : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, value);
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    await new Promise(r => setTimeout(r, 10));
  });
};

/* ---- 1. the control exists on every row --------------------------------- */
{
  const rowEls = host.querySelectorAll('.lhd-stock-row');
  ok(rowEls.length === 2, `both cars are on the desk (found ${rowEls.length})`);
  const edits = host.querySelectorAll('.lhd-stock-actions .lhd-edit-open');
  ok(edits.length === 2, 'every stock row carries an Edit control (this is the missing option the owner hit)');
  ok((edits[0]?.textContent || '').trim().includes('Edit'), 'and it is labelled Edit');
  ok(!host.querySelector('.lhd-edit'), 'no editor is open before anyone clicks');
}

// Rows are listed cheapest first, so find the row by its reference rather than
// by position — the test must not depend on the sort order the desk defaults to.
const rowFor = ref => [...host.querySelectorAll('.lhd-stock-row')].find(r => (r.textContent || '').includes(ref));
const editButtonFor = ref => rowFor(ref)?.querySelector('.lhd-edit-open');
const fieldByLabel = (form, label) => [...form.querySelectorAll('label')]
  .find(l => (l.querySelector('span')?.textContent || '').trim() === label)
  ?.querySelector('input, textarea');

/* ---- 2. it opens with that car's values --------------------------------- */
{
  await click(editButtonFor('AR7-LHD-0001'));
  const form = host.querySelector('form.lhd-edit');
  ok(!!form, 'clicking Edit opens the editor');
  ok((form?.textContent || '').includes('Editing AR7-LHD-0001'), 'the editor names the car it is editing');
  ok(fieldByLabel(form, 'Make / brand')?.value === 'Chery', 'the brand box is filled from the car');
  ok(fieldByLabel(form, 'Model')?.value === 'Tiggo 9', 'the model box is filled from the car');
  ok(fieldByLabel(form, 'Price to customer (US$)')?.value === '14300', 'the price box is filled from the car');
  ok(fieldByLabel(form, 'Mileage (km)')?.value === '22000', 'the mileage box is filled from the car');
  ok(fieldByLabel(form, 'Model year')?.value === '2024', 'the year box is filled from the car');
  ok(form.querySelectorAll('.lhd-edit-photo-strip .lhd-photo').length === 2, 'its whole gallery is shown so any photo can be dropped');
  ok(form.querySelectorAll('.lhd-photo-cover').length === 1, 'the cover photo is marked');
  ok(!!form.querySelector('input[type="checkbox"]:checked'), 'the published switch reflects the car');
}

/* ---- 3. Save sends what was typed, once -------------------------------- */
{
  const form = host.querySelector('form.lhd-edit');
  await type(fieldByLabel(form, 'Model'), 'Tiggo 9 Pro');
  await type(fieldByLabel(form, 'Price to customer (US$)'), '15820');
  // Untick the second photograph.
  const photos = form.querySelectorAll('.lhd-edit-photo-strip .lhd-photo');
  await click(photos[1]);
  const before = calls.filter(c => c.url.includes('lhd=update')).length;
  ok(host.querySelector('form.lhd-edit button[type="submit"]') !== null, 'the panel has a Save submit button');
  await submit(host.querySelector('form.lhd-edit'));
  const updates = calls.filter(c => c.url.includes('lhd=update'));
  ok(updates.length === before + 1, 'Save sends exactly one update request');
  const sent = updates[updates.length - 1].body;
  ok(sent.id === 'car-1', 'the request names the car being edited');
  ok(sent.patch.model === 'Tiggo 9 Pro', 'the typed model is sent');
  ok(sent.patch.price_usd === '15820', 'the typed price is sent');
  ok(Array.isArray(sent.patch.images) && sent.patch.images.length === 1, 'the unticked photograph is not in the gallery sent');
  ok(sent.patch.images[0] === OWN, 'the kept photograph is the one that stays');
  ok(!host.querySelector('form.lhd-edit'), 'the editor closes after a successful save');
  ok((rowFor('AR7-LHD-0001').textContent || '').includes('Tiggo 9 Pro'),
    'the row shows the new model without a page reload');
  ok(notices.some(n => /saved/i.test(n)), 'the operator is told it saved');
}

/* ---- 4. a refusal is shown, not swallowed ------------------------------- */
{
  updateReply = () => ({
    ok: false, status: 400,
    json: async () => ({ error: 'Model year must be between 1950 and 2027.', problems: ['Model year must be between 1950 and 2027.'] }),
    text: async () => ''
  });
  await click(editButtonFor('AR7-LHD-0002'));
  const form = host.querySelector('form.lhd-edit');
  ok((form.textContent || '').includes('Editing AR7-LHD-0002'), 'the second car opens its own editor');
  await type(fieldByLabel(form, 'Model year'), '1800');
  await submit(host.querySelector('form.lhd-edit'));
  const stillOpen = host.querySelector('form.lhd-edit');
  ok(!!stillOpen, 'a refused save keeps the editor open so nothing typed is lost');
  ok((stillOpen.textContent || '').includes('Model year must be between 1950 and 2027.'),
    'the server\'s reason is shown in the form');
  ok(stillOpen.querySelector('.lhd-edit-problems') !== null, 'and it is styled as a problem list');
}

/* ---- 5. Cancel writes nothing ----------------------------------------- */
{
  const before = calls.filter(c => c.url.includes('lhd=update')).length;
  await click(host.querySelector('.lhd-edit-actions button'));
  ok(!host.querySelector('form.lhd-edit'), 'Cancel closes the editor');
  ok(calls.filter(c => c.url.includes('lhd=update')).length === before, 'Cancel sends no request');
}

ok(errors.length === 0, `no React errors while editing${errors.length ? ' — ' + errors[0] : ''}`);
say(`\nlhd-desk-edit-click: ${pass} passed, ${fail} failed`);
await act(async () => { root.unmount(); });
process.exit(fail ? 1 : 0);
