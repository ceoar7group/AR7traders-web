// One card, one detail page, one viewer — for all three catalogues.
//
// The owner's complaint (2026-12-12) was not that a page was broken; it was that
// Japan cars, China cars and machinery had drifted into three different designs:
//
//   "the car cards and car details page are different in japan cars and china
//    car and machinery like the format is not the same ... other 2 segments like
//    machinery and china cars should follow the same"
//   "China cars and machinery detail pages also dont have all the function and
//    options which are available in Japan car details page"
//
// This suite is the contract that keeps them together. It is deliberately
// source-level: the four files it reads own the three catalogues, and a new
// fourth card grammar, a bespoke lightbox or a detail page that quietly loses
// the Share/Save/Chat options fails here rather than in a customer's browser.
//
//   node scripts/catalogue-parity.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8');
const main = read('../src/main.jsx');          // inventory + Japan car cards
const inner = read('../src/inner-page.jsx');   // inventory / Japan detail page
const lhd = read('../src/lhd.jsx');            // China cars
const mch = read('../src/machinery.jsx');      // machinery
const viewer = read('../src/photo-viewer.jsx');
const actions = read('../src/vehicle-actions.jsx');

// The card and the detail page live in different files for Japan/inventory
// (VehicleCard is in main.jsx because the home page uses it too), so each
// catalogue names both.
const CATALOGUES = [
  { name: 'japan/inventory', card: main, source: inner },
  { name: 'china cars', card: lhd, source: lhd },
  { name: 'machinery', card: mch, source: mch }
];

let passed = 0;
const ok = (cond, msg) => {
  if (cond) { passed++; console.log('ok  : ' + msg); return; }
  console.error('FAIL: ' + msg);
  process.exitCode = 1;
  throw new Error(msg);
};

console.log('\n1) one full-screen viewer, mounted by every catalogue');
{
  ok(/createPortal\(/.test(viewer), 'the shared viewer portals to <body>');
  ok(/role="dialog"/.test(viewer) && /aria-modal/.test(viewer),
    'it is a real dialog, so a screen reader announces it as one');
  // The gallery may not regress into per-page lightboxes: the three catalogues
  // must render PhotoViewer and none of them may draw its own overlay again.
  for (const cat of CATALOGUES) {
    ok(/import \{ PhotoViewer \} from '\.\/photo-viewer\.jsx'/.test(cat.source),
      `${cat.name}: imports the shared PhotoViewer`);
    ok(/<PhotoViewer[\s\S]{0,400}?photos=\{/.test(cat.source),
      `${cat.name}: mounts it with the listing's own photographs`);
    const legacy = ['gallery-lightbox', 'lhd-lightbox', 'mch-lightbox'].filter(cls =>
      new RegExp(`className=(?:"|\\{)[^"']*\\b${cls}\\b`).test(cat.source));
    ok(legacy.length === 0,
      `${cat.name}: keeps no lightbox of its own${legacy.length ? ' (found ' + legacy.join(', ') + ')' : ''}`);
  }
}

console.log('\n2) every card offers the same two actions, in the same place');
{
  for (const cat of CATALOGUES) {
    ok(/className="card-wa"/.test(cat.card), `${cat.name}: card carries the WhatsApp action`);
    ok(/className="card-offer"/.test(cat.card), `${cat.name}: card carries the Make offer action`);
    ok(/className="card-actions"/.test(cat.card), `${cat.name}: both sit in the shared .card-actions row`);
  }
  // One photograph per card, on all three: the machinery card used to carry an
  // in-card thumbnail strip, which made a machine card taller than a car card in
  // the same grid. The strip lives on the machine's own page.
  ok(!/className="mch-thumbs"/.test(mch),
    'machine cards show one photograph, like the car cards (no in-card strip)');

  // The inventory and Japan cards are the reference; they must not drift either.
  ok(/className="card-wa"/.test(main) && /className="card-offer"/.test(main),
    'the inventory/Japan card is still the reference grammar');
}

console.log('\n3) every detail page carries the same options');
{
  // The requirement passed to the shared stack — Make an offer, Enquire now,
  // WhatsApp, Chat Now, Save, Share — is a contract, so it is asserted there…
  for (const fn of ['onOffer', 'onEnquire', 'onChat', 'onToggleSave', 'onShare']) {
    ok(new RegExp(`\\b${fn}\\b`).test(actions), `the shared stack renders ${fn}`);
  }
  // …and each catalogue has to wire every one of them.
  for (const cat of CATALOGUES) {
    const start = cat.source.indexOf('<VehicleActions');
    ok(start > -1, `${cat.name}: detail page mounts the shared action stack`);
    const end = cat.source.indexOf('/>', start);
    ok(end > start, `${cat.name}: and closes it`);
    const block = cat.source.slice(start, end + 2);
    for (const prop of ['onOffer', 'onEnquire', 'onChat', 'onToggleSave', 'onShare']) {
      ok(new RegExp(`${prop}=`).test(block), `${cat.name}: wires ${prop}`);
    }
    ok(/className="sheet-box"/.test(cat.source),
      `${cat.name}: shows the condition & documentation box`);
    ok(/className="detail-mobile-cta"/.test(cat.source),
      `${cat.name}: shows the sticky phone action bar`);
    ok(/detail-page/.test(cat.source),
      `${cat.name}: its section carries the shared .detail-page scope, so one stylesheet styles all three`);
  }
}

console.log('\n4) every catalogue explains how buying works, in its own lane');
{
  ok(/export function BuyerGuide/.test(read('../src/buyer-guide.jsx')),
    'one guide component, shared (no third copy of the five stages)');
  ok(/<BuyerGuide car=\{selected\} navigate=\{navigate\}\/>|<BuyerGuide car=\{selected\} navigate=\{navigate\} \/>/.test(inner),
    'japan/inventory renders the guide (the default lane)');
  ok(/<BuyerGuide lane="china"/.test(lhd), 'china cars renders the guide in the China lane');
  ok(/<BuyerGuide lane="machinery"/.test(mch), 'machinery renders the guide in its own lane');
  for (const cat of CATALOGUES) {
    ok(/import \{ ?BuyerGuide ?\} from '\.\/buyer-guide\.jsx'/.test(cat.source),
      `${cat.name}: imports the shared guide`);
  }
  ok(read('../src/buyer-guide.css').includes('.buyer-guide-steps'),
    'and its styles travel with it, so all three lanes are styled the same');
}

console.log('\n5) the price on every catalogue is labelled the same way');
{
  ok(/FOB/.test(lhd) && /FOB/.test(mch) && /FOB/.test(inner),
    'China cars, machinery and inventory all describe the price as FOB');
  ok(/indicative/i.test(mch), 'machinery still marks its figure as indicative');
}

console.log(`\ncatalogue-parity: ${passed} passed, ${process.exitCode ? 1 : 0} failed`);
