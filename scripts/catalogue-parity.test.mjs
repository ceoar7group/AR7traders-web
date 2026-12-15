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

console.log('\n6) every detail page shows its photographs the same way');
{
  // 2026-12-12 (owner, picture 3: "machinery doesnt have that"): the machine page
  // had a bare photograph over a wrapping grid of thumbnails while the car pages
  // had one main shot, a toolbar and a single strip. Same three rows now, and the
  // same class names, so one stylesheet draws all three.
  for (const cat of CATALOGUES) {
    ok(/className="[^"]*\bdetail-gallery\b/.test(cat.source), `${cat.name}: renders .detail-gallery`);
    ok(/className="[^"]*\bdetail-main-image\b/.test(cat.source), `${cat.name}: with one main photograph`);
    ok(/className="[^"]*\bdetail-gallery-toolbar\b/.test(cat.source), `${cat.name}: a toolbar under it`);
    ok(/className="gallery-count"/.test(cat.source), `${cat.name}: showing "n / m"`);
    ok(/className="gallery-arrow prev"/.test(cat.source) && /className="gallery-arrow next"/.test(cat.source),
      `${cat.name}: with previous and next arrows`);
    // The label is translated since 2026-12-15, so the English word no longer
    // appears in src/lhd.jsx; every lane must still carry the control.
    ok(/className="gallery-expand"/.test(cat.source) && /Enlarge|t\('lhd\.enlarge'\)/.test(cat.source),
      `${cat.name}: and an Enlarge control`);
    ok(/className="[^"]*\bdetail-thumbs\b/.test(cat.source), `${cat.name}: the extra photographs sit in one strip`);
    ok(!/mch-detail-strip/.test(cat.source), `${cat.name}: no wrapping thumbnail grid of its own`);
  }
  // The 3D walkaround is the car lanes' extra; machinery offers a walkaround
  // VIDEO in the same slot, because machines have no model to spin.
  ok(/gallery-spin/.test(inner) && /3D walkaround/.test(inner), 'the car detail page offers the 3D walkaround');
  ok(/gallery-spin/.test(mch) && /walkaround video/.test(mch), 'the machine page offers a walkaround video in that slot');
}

console.log('\n7) every catalogue opens on the same order, with the same controls');
{
  // "it needs the same rules as of all inventory to show newly listed cars first
  //  and also the pages once there are many cars so also the option of number of
  //  cars per page" (owner, 2026-12-12).
  const lanes = [
    { name: 'inventory/Japan', source: inner, storage: 'ar7-inv-pp' },
    { name: 'china cars', source: lhd, storage: 'ar7-lhd-pp' },
    { name: 'machinery', source: mch, storage: 'ar7-mch-pp' }
  ];
  for (const lane of lanes) {
    ok(new RegExp(`useState\\('Newest listed'\\)`).test(lane.source),
      `${lane.name}: opens on newest listed`);
    ok(/compareNewestListed/.test(lane.source),
      `${lane.name}: uses the shared listing-date order, not a second one`);
    ok(new RegExp(`readPerPage\\('${lane.storage}'\\)`).test(lane.source),
      `${lane.name}: remembers its per-page choice under ${lane.storage}`);
    ok(new RegExp(`writePerPage\\('${lane.storage}'`).test(lane.source),
      `${lane.name}: and writes it back`);
    ok(/PER_PAGE_CHOICES/.test(lane.source), `${lane.name}: offers the shared 25 / 50 / 100`);
    ok(/<Pager /.test(lane.source), `${lane.name}: mounts the shared pager`);
    ok(/pageSlice\(/.test(lane.source), `${lane.name}: and slices its own list with it`);
  }
  const pager = read('../src/pager.jsx');
  ok(/export function Pager/.test(pager) && /export function pageSlice/.test(pager),
    'there is exactly one pager implementation in the app');
  ok((main.match(/function Pager|const Pager/g) || []).length === 0
    && (lhd.match(/function Pager|const Pager/g) || []).length === 0
    && (mch.match(/function Pager|const Pager/g) || []).length === 0,
    'and no catalogue keeps a copy of its own');
}

console.log('\n8) every catalogue can be watched, not just browsed');
{
  // The stock-alert bar is the inventory's component, mounted in each lane with
  // its own wording; the machinery lane was the last to get one (2026-12-12).
  ok(/import \{ SaveSearchBar \} from '\.\/save-search-bar\.jsx'/.test(inner)
    || /import \{SaveSearchBar\} from '\.\/save-search-bar\.jsx'/.test(inner),
    'inventory mounts the shared alert bar');
  ok(/import \{SaveSearchBar\} from '\.\/save-search-bar\.jsx'/.test(mch),
    'machinery mounts the same component');
  ok(/lane="machinery"/.test(mch), 'in the machinery lane');
  ok(/machineryCriteria\(/.test(mch), 'with criteria the machinery sweep can match');
  ok(/lane: 'machinery'|MACHINERY_LANE/.test(read('../src/machinery-search.js')),
    'and the lane travels with the saved search');
  // 2026-12-12: China cars was the last catalogue with no way to be watched.
  ok(/import \{ SaveSearchBar \} from '\.\/save-search-bar\.jsx'/.test(lhd),
    'china cars mounts the same alert bar');
  ok(/lane="lhd"/.test(lhd), 'in the China-cars lane');
  ok(/lhdCriteria\(/.test(lhd), 'with criteria the sweep can match against that catalogue');
  ok(/lane: 'lhd'|LHD_LANE/.test(read('../src/lhd-search.js')),
    'and its lane travels with the saved search');
  ok(/lhd: \{/.test(read('../src/save-search-bar.jsx')),
    'the component carries China-cars wording of its own (FOB, not "landed in Japan")');
}

console.log(`\ncatalogue-parity: ${passed} passed, ${process.exitCode ? 1 : 0} failed`);
