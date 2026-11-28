// The 360° experience as the buyer meets it — rendered in a DOM, not just
// described (npm run test:cockpit-render).
//
// 2026-11-28. This is the test that answers the owner's actual question: "can I
// sit inside the car and look around like I am there?" It mounts the real
// SpinView and clicks through it:
//
//   • a car with cabin photographs offers "Sit inside" and nothing else guesses;
//   • a car without them offers no such tab — no generic cabin, ever;
//   • stepping in shows the cabin view with its honest wording;
//   • "Get out" puts the buyer back outside;
//   • a 360° panorama is called a panorama, and photographs are called
//     photographs — the words are the promise.
import { JSDOM } from 'jsdom';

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
setGlobal('Event', dom.window.Event);
setGlobal('CustomEvent', dom.window.CustomEvent);
setGlobal('PointerEvent', dom.window.MouseEvent);
setGlobal('Image', dom.window.Image);
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('devicePixelRatio', 1);
setGlobal('ResizeObserver', class {
  constructor(cb) { this.cb = cb; }
  observe() { this.cb?.([{ contentRect: { width: 900, height: 520 } }]); }
  unobserve() {}
  disconnect() {}
});
setGlobal('HTMLCanvasElement', dom.window.HTMLCanvasElement);
// jsdom has no WebGL: the viewer must survive that with a message, not a crash.
dom.window.HTMLCanvasElement.prototype.getContext = () => null;

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { default: SpinView } = await import('../src/spin-view.jsx');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };

const PHOTOS = [
  'https://cdn.ar7.test/ar7-42-front-quarter.webp',
  'https://cdn.ar7.test/ar7-42-side.webp',
  'https://cdn.ar7.test/ar7-42-interior-01.webp',
  'https://cdn.ar7.test/ar7-42-dashboard.webp'
];

const mount = async props => {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  await act(async () => { root.render(React.createElement(SpinView, { open: true, onClose() {}, onViewPhotos() {}, images: PHOTOS, title: '2021 Toyota Land Cruiser', ...props })); });
  return {
    host,
    body: document.body,
    click: async text => {
      const el = [...document.body.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(text));
      if (!el) throw new Error(`no button starting with "${text}"`);
      await act(async () => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })); });
    },
    unmount: async () => { await act(async () => { root.unmount(); }); host.remove(); }
  };
};
const texts = () => [...document.body.querySelectorAll('button, p, b, small, span, h4')].map(el => el.textContent).join(' | ');

say('\n1) no model yet: it says so, and never fakes a walkaround with a picture');
{
  const view = await mount({ images: [PHOTOS[0], PHOTOS[1]] });
  ok(!document.body.querySelector('.spin-tabs'), 'no tabs, because there is nothing 3D to switch between');
  ok(!document.body.querySelector('img'), 'and no photograph is used to pretend it is 3D — "i dont need slide show"');
  const said = texts();
  ok(/not ready yet/i.test(said), 'the overlay says the 3D walkaround is not ready');
  ok(/all 2 photographs/i.test(said), 'and that it will be built from all of this car’s photographs');
  ok(/See the photographs/.test(said), 'with the photographs one press away');
  await view.unmount();
}

say('\n2) a car with cabin photographs offers "Sit inside" — and only that');
{
  const interior = { photos: [PHOTOS[2], PHOTOS[3]], panorama: null };
  const view = await mount({ interior });
  ok(!document.body.querySelector('.spin-tabs'), 'a cabin without a model does not conjure a tab out of nowhere');
  ok(/not ready yet/i.test(texts()), 'the car is still honestly "not ready" until its model exists');
  await view.unmount();

  // The cabin is reachable once the model exists — walked in from the door.
  const withModel = await mount({ interior, model: { glb: 'https://cdn.ar7.test/models3d/car-AR7-42.glb' } });
  const labels2 = [...document.body.querySelectorAll('.spin-tabs button')].map(b => b.textContent.trim());
  ok(labels2.some(l => /Sit inside/.test(l)), `with a model, the cabin is offered (${labels2.join(' / ')})`);
  await withModel.click('Sit inside');
  await act(async () => { await new Promise(r => setTimeout(r, 520)); });
  ok(document.body.querySelector('.vcabin'), 'stepping in mounts the cabin viewer');
  const said = texts();
  ok(/cabin photographs/i.test(said), 'the wording says it is built from these cabin photographs');
  ok(!/360° cabin panorama/i.test(said), 'and does not call separate photographs a panorama');
  ok(/Right-hand|Left-hand|not recorded/.test(said), 'the steering side is stated from the listing, or said to be unrecorded');
  ok(/Get out/.test(said), 'there is a way back out');

  await withModel.click('Get out');
  await act(async () => { await new Promise(r => setTimeout(r, 420)); });
  ok(!document.body.querySelector('.vcabin'), 'and getting out really leaves the cabin');
  await withModel.unmount();
}

say('\n3) a real 360° panorama is called one — and the cabin is the panorama');
{
  const interior = { photos: ['https://cdn.ar7.test/ar7-42-cabin-panorama.webp'], panorama: 'https://cdn.ar7.test/ar7-42-cabin-panorama.webp' };
  const view = await mount({ interior, model: { glb: 'https://cdn.ar7.test/models3d/car-AR7-42.glb' } });
  await view.click('Sit inside');
  await act(async () => { await new Promise(r => setTimeout(r, 520)); });
  const said = texts();
  ok(/360° cabin panorama/i.test(said), 'a panorama is described as a full 360° cabin panorama');
  ok(/drag, or tilt your phone, to look around/i.test(said), 'and the buyer is told how to look around it');
  // No WebGL in jsdom: the viewer must say so rather than take the page down.
  ok(document.body.querySelector('.vcabin'), 'the cabin still renders its frame and controls without WebGL');
  await view.unmount();
}

say('\n4) with a model, the outside is a walkaround that ends at the door');
{
  const model = { glb: 'https://cdn.ar7.test/models3d/car-AR7-42.glb' };
  const interior = { photos: [PHOTOS[2]], panorama: null };
  const view = await mount({ model, interior });
  const labels = [...document.body.querySelectorAll('.spin-tabs button')].map(b => b.textContent.trim());
  ok(labels.length === 2, `two places to be: ${labels.join(' / ')} — walking around it, or sitting in it`);
  ok(!labels.some(l => /Photographs/.test(l)), 'there is no photographs tab inside the 3D walkaround');
  ok(!/3D walkaround/.test(labels.join(' ')) || labels.includes('Walk around it'), 'the overlay itself is the walkaround');
  await act(async () => { await new Promise(r => setTimeout(r, 60)); });
  const said = texts();
  ok(/Walk around/.test(said) && /Inspect \(orbit\)/.test(said), 'the exterior has first-person walking and an orbit view');
  ok(/Sit inside/.test(said), 'and it offers the way into the car');
  ok(/Reconstructed from this listing’s own photographs/.test(said), 'never losing sight of where the model came from');
  await view.unmount();
}

say('\n5) the overlay is still the full-screen dialog #222 fixed');
{
  const view = await mount({ images: [PHOTOS[0], PHOTOS[1]] });
  const overlay = document.body.querySelector('.spin-overlay');
  ok(!!overlay, 'the overlay is portalled straight into <body>');
  ok(overlay.parentElement === document.body, 'and not nested inside a positioned ancestor');
  ok(overlay.getAttribute('aria-modal') === 'true', 'it is announced as a modal dialog');
  await view.unmount();
}

say('');
say(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
