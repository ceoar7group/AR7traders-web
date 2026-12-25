// Topic Scout + audit upgrade report — pure logic for the SEO desk.
//
// buildTopicIdeas() proposes article topics tied to THIS business: the live
// car stock, the machinery catalogue and the destination markets. Every topic
// ships with catalogue-derived FACTS (counts, models, year and price ranges)
// so the AI draft step can obey its own contract — "use ONLY supplied
// verified facts" — and never has to invent anything.
//
// buildUpgradeReport() turns a finished live crawl into a prioritised,
// copy-pastable upgrade report, split into what the desk operator can do
// alone and what needs a code change (the part to hand to a developer agent).
//
// Both functions are deterministic and side-effect free (tested in
// scripts/seo-topic-scout.test.mjs).

import { duplicateOf } from './article-dedupe.js';

const text = v => String(v ?? '').trim();
const usdOf = car => Number(String(car?.price || '').replace(/[^0-9.]/g, '')) || null;
const fmtUsd = n => '$' + Math.round(n).toLocaleString('en-US');
/** "SUV" → "SUVs", "Coupe" → "Coupes", "Hatchback" → "Hatchbacks". */
const pluralOf = word => {
  const w = text(word);
  if (!w) return '';
  return /s$/i.test(w) ? w : (w === w.toUpperCase() ? w + 'S' : w + 's');
};

/**
 * Body styles arrive from the catalogue as acronyms (MPV, SUV) mixed with
 * ordinary words (sedan, hatchback), and on 2026-12-25 the first published
 * scout article went out titled "Used mpvs from Japan" with a fact reading
 * "117 mpv vehicles". Two faults in one: a lower-cased acronym in a headline,
 * and the word "vehicles" bolted onto a noun that already means one. Acronyms
 * keep their capitals in every position; ordinary words are lower-case in a
 * sentence and Capitalised in a headline.
 */
const ACRONYMS = new Set(['mpv', 'mpvs', 'suv', 'suvs', 'cuv', 'phev', 'hev', 'ev', 'bev', '4wd', 'awd', 'rwd', 'jdm', 'kei', 'gt']);
const isAcronym = word => {
  const w = text(word);
  return ACRONYMS.has(w.toLowerCase()) || /^[A-Z0-9]{2,}$/.test(w);
};
/** "MPV" → "MPV"; "Sedan" → "sedan". For use inside a sentence. */
const bodyLabel = body => (isAcronym(body) ? text(body).toUpperCase() : text(body).toLowerCase());
/** "MPV" → "MPVs"; "Sedan" → "sedans"; headline → "Sedans". */
const bodyPlural = (body, { headline = false } = {}) => {
  const raw = text(body);
  if (!raw) return '';
  if (isAcronym(raw)) {
    const up = raw.toUpperCase();
    return /S$/.test(up) ? up : up + 's';
  }
  const plural = pluralOf(raw);
  return headline ? plural.charAt(0).toUpperCase() + plural.slice(1) : plural.toLowerCase();
};
/** Count occurrences, biggest first: [['Toyota Noah', 14], …] */
const countsDesc = (values, limit = 6) => {
  const map = new Map();
  for (const value of values) { const key = text(value); if (key) map.set(key, (map.get(key) || 0) + 1); }
  return [...map.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit);
};

/** Published-slug set so the scout never proposes a duplicate. */
const slugOf = title => text(title).toLowerCase()
  .replace(/[’'".,:;!?()&/]+/g, ' ').replace(/\s+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);

/**
 * Strip a leaked site-name suffix from an article title before it is stored.
 * 2026-11-10: an AI-drafted checklist went live titled "NZ Car Import
 * Checklist: ... | AR7 Traders" — the og:title suffix belongs to the <title>
 * template, never to the stored headline. Also catches the OCR-style
 * "I AR7 Traders" variant.
 */
export function cleanArticleTitle(title) {
  return text(title)
    .replace(/\s*[|\u2013\u2014-]\s*AR7\s*Traders\s*$/i, '')
    .replace(/\s+I\s+AR7\s*Traders\s*$/i, '')
    .trim();
}

// Countries the AI draft step likes to abbreviate when it retitles a
// checklist. slugOf("NZ Car Import Checklist...") contains "nz", not
// "new-zealand" — so subject dedupe must match the aliases too. Short
// aliases (nz, uk, uae, us...) only count as a hit on a word boundary inside
// the hyphenated slug, so "uk" never matches inside e.g. "fukuoka".
const SUBJECT_ALIASES = {
  'new-zealand': ['nz'],
  'united-kingdom': ['uk', 'britain', 'great-britain', 'england'],
  'united-arab-emirates': ['uae', 'dubai'],
  'uae': ['united-arab-emirates', 'dubai'],
  'usa': ['united-states', 'us', 'america'],
  'dr-congo': ['drc', 'democratic-republic-of-the-congo', 'democratic-republic-of-congo'],
  'trinidad-tobago': ['trinidad', 'tobago'],
  'papua-new-guinea': ['png']
};
const aliasHit = (slug, name) => {
  const safe = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 2026-12-25: "Used MPVs from Japan" shipped TWICE. The subject 'mpv' is a
  // short alias, matched only on a slug boundary — and the published slug says
  // "mpvs", so the boundary test never fired. Short aliases now accept a plural
  // 's' as well, which is the exact shape a body-style guide takes.
  return name.length <= 3
    ? new RegExp('(^|-)' + safe + 's?(-|$)').test(slug)
    : slug.includes(name);
};

// ---------------------------------------------------------------------------
// Cover pictures (2026-11-08 owner report: "the articles are using the same
// image… it should not use the same twice at all").
//
// Guide covers must be site assets (validateGuide requires /assets/ paths, so
// a hot-linked stock photo can never be an og:image). The scout now picks
// from pools — brand-matched first, generic second — and REFUSES to assign a
// cover that is already used by a published article or by another idea in
// the same batch. Only when every pooled asset is taken does it fall back to
// the first brand/generic entry rather than propose nothing.
// 2026-11-10 (owner report: "for nissan u added lambo image, for honda u
// added nissan, for suzuki u added honda"): every pooled asset below has been
// LOOKED AT, because several filenames lied about their content —
// honda-vezel--1 is a Nissan Serena, honda-vezel--2/--3 are Toyota Vitz,
// toyota-5 is a Nissan Murano with a competitor watermark, both toyota-h-*
// files carry a BE FORWARD watermark and inspection-shipping-5 shows another
// dealer's sign. None of those may ever be proposed as a cover. The pools
// now hold only verified-content, watermark-free assets; a cover from the
// wrong brand's pool is worse than a neutral one, so GENERIC holds only
// brand-neutral yard/port/inspection scenes.
const BRAND_COVERS = {
  toyota: [
    '/assets/used-japanese-cars-auction-export-toyota-1.webp',   // Noah
    '/assets/used-japanese-cars-auction-export-toyota-2.webp',   // Alphard
    '/assets/used-japanese-cars-auction-export-toyota-4.webp',   // Vellfire
    '/assets/og/inventory.jpg'                                   // Voxy
  ],
  honda: [
    '/assets/japan-used-car-export-stock-honda-vezel--4.webp',   // Vezel
    '/assets/og/auction.jpg'                                     // Vezel
  ],
  nissan: [
    '/assets/japan-used-car-export-stock-nissan-serena-1.webp'   // Serena
  ]
};
const GENERIC_COVERS = [
  '/assets/japan-car-auction-hall-1.jpg',                     // auction hall
  '/assets/japanese-car-auction-inspection-shipping-1.webp',  // export yard
  '/assets/japan-vehicle-export-port-aerial-1.jpg',           // port aerial
  '/assets/japanese-car-auction-inspection-shipping-2.webp',  // RoRo vessel
  '/assets/japan-car-carrier-trucks-1.jpg',                   // carrier truck
  '/assets/japanese-car-auction-inspection-shipping-3.webp',  // inspection bay
  // 2026-11-11: five NEW AR7-owned brand-neutral scenes (see LOGISTICS_COVERS
  // note) — appended, so existing pick order stays pinned.
  '/assets/covers/kei-truck-yard.webp',                       // kei truck rows
  '/assets/covers/family-wagon-lineup.webp',                  // family wagons
  '/assets/covers/engine-bay-inspection.webp',                // engine check
  '/assets/covers/showroom-key-handover.webp',                // key handover
  '/assets/covers/ev-charging-row.webp',                      // EV charging
  // 2026-12-25 (owner: "many recent articles don't have any pictures"): the
  // pool ran dry after six guides and pickCover() fell back to the same
  // auction-hall photograph three articles in a row. These are AR7-owned real
  // scenes that were sitting unused in the repo — appended, so the existing
  // pick order stays pinned.
  '/assets/covers/editorial-car-inspection.webp',             // inspection bay
  '/assets/covers/editorial-port-inspection.webp',            // port check
  '/assets/covers/editorial-vehicle-keys.webp',               // handover
  '/assets/covers/roro-ramp-loading.webp',                    // RoRo loading
  '/assets/covers/harbor-cranes-sunset.webp',                 // harbour cranes
  '/assets/covers/port-gantry-night.webp',                    // port gantry
  '/assets/covers/container-terminal-dusk.webp',              // container yard
  '/assets/covers/container-lashing-car.webp',                // lashing a car
  '/assets/covers/cargo-ship-at-sea.webp',                    // vessel at sea
  '/assets/covers/cargo-ship-horizon.webp',                   // vessel on horizon
  '/assets/covers/editorial-shipping-map.webp',               // route planning
  '/assets/covers/editorial-container-securing.webp'          // container loading
];
const LOGISTICS_COVERS = [
  '/assets/japan-vehicle-export-port-aerial-1.jpg',
  '/assets/og/shipping.jpg',
  '/assets/japanese-car-auction-inspection-shipping-2.webp',
  '/assets/japan-car-carrier-trucks-1.jpg',
  // 2026-11-10 round 23 (owner report: six checklists shipped wearing the SAME
  // port aerial): four NEW, AR7-owned logistics scenes widen the pool past the
  // size of one destination batch, so the exhausted-pool fallback below stops
  // being the common case.
  '/assets/covers/container-terminal-dusk.webp',
  '/assets/covers/roro-ramp-loading.webp',
  '/assets/covers/export-documents-desk.webp',
  '/assets/covers/cargo-ship-at-sea.webp',
  '/assets/japanese-car-auction-inspection-shipping-1.webp',
  '/assets/japanese-car-auction-inspection-shipping-3.webp',
  // 2026-11-11 (owner screenshot: duplicates were back): 31 live articles were
  // competing for ~18 distinct scenes, so no picking logic could keep covers
  // unique. Five NEW AR7-owned logistics scenes — appended so existing pick
  // order stays pinned.
  '/assets/covers/port-gantry-night.webp',
  '/assets/covers/harbor-cranes-sunset.webp',
  '/assets/covers/container-lashing-car.webp',
  '/assets/covers/cargo-ship-horizon.webp',
  '/assets/covers/customs-stamp-documents.webp'
];
// Assets whose CONTENT shows a brand (verified by eye, not by filename).
// suggestCoverFixes uses this to catch a cover wearing the WRONG make —
// the filename-derived guess is overridden where the filename lies.
const COVER_BRANDS = {
  '/assets/japan-used-car-export-stock-honda-vezel--1.webp': 'nissan',
  '/assets/japan-used-car-export-stock-honda-vezel--2.webp': 'toyota',
  '/assets/japan-used-car-export-stock-honda-vezel--3.webp': 'toyota',
  '/assets/japan-used-car-export-stock-honda-vezel--4.webp': 'honda',
  '/assets/japan-used-car-export-stock-honda-vezel--5.webp': 'honda',
  '/assets/japan-used-car-export-stock-nissan-serena-1.webp': 'nissan',
  '/assets/og/inventory.jpg': 'toyota',
  '/assets/og/auction.jpg': 'honda',
  '/assets/og/help.jpg': 'toyota',
  '/assets/used-japanese-cars-auction-export-toyota-5.webp': 'nissan',
  '/assets/showroom/hero-02-v2.webp': 'lamborghini'
};
// Covers that must never appear on an article at all: competitor or dealer
// branding is visible in the picture.
const BANNED_COVERS = new Set([
  '/assets/japan-used-car-export-inventory-toyota-h-1.webp',
  '/assets/japan-used-car-export-inventory-toyota-h-2.webp',
  '/assets/used-japanese-cars-auction-export-toyota-5.webp',
  '/assets/japanese-car-auction-inspection-shipping-5.webp'
]);

// ---------------------------------------------------------------------------
// Cover image doctor (2026-11-10 owner: "make a function in CRM to fix such
// issues later as well"; extended same day after the first pass shipped a
// Lamborghini on the Nissan guide — duplicates were fixed, brands were not).
// Pure and deterministic: given the article list it flags, in this order,
//   1. covers with visible competitor/dealer branding (BANNED_COVERS),
//   2. covers whose pictured make contradicts the title's make — judged by
//      verified CONTENT (COVER_BRANDS) first, filename token second,
//   3. missing covers,
//   4. duplicate covers (the best title↔image match keeps the image),
// and proposes a unique replacement for each offender from the audited
// pools — title's brand pool first, then neutral generic/logistics — never
// re-using an image already on ANY article or already proposed in the batch.
// Several assets are crops/re-exports of the SAME photograph under different
// names (.jpg/.webp twins, and the og/* social images). Two articles wearing
// two files of one photograph still LOOK like duplicates, so the doctor
// reasons about scenes, not paths: the basename without extension, plus the
// known og/* aliases (verified by eye).
const COVER_SCENE_ALIASES = {
  'shipping': 'japanese-car-auction-inspection-shipping-1', // og/shipping.jpg
  'auction': 'japan-used-car-export-stock-honda-vezel--4',  // og/auction.jpg
  'inventory': 'used-japanese-cars-auction-export-toyota-1' // og/inventory.jpg
};
export const coverSceneOf = image => {
  const path = text(image);
  if (!path) return '';
  const stem = (path.split('/').pop() || '').replace(/\.(jpe?g|webp|png)$/i, '');
  return path.startsWith('/assets/og/') && COVER_SCENE_ALIASES[stem] ? COVER_SCENE_ALIASES[stem] : stem;
};
const KNOWN_MAKES = ['toyota', 'honda', 'nissan', 'suzuki', 'mazda', 'subaru',
  'mitsubishi', 'daihatsu', 'lexus', 'isuzu', 'lamborghini', 'ferrari'];
const titleMakeOf = title => {
  const t = title.toLowerCase();
  return KNOWN_MAKES.find(b => t.includes(b)) || null;
};
const imageMakeOf = image => {
  if (COVER_BRANDS[image]) return COVER_BRANDS[image];
  const f = image.toLowerCase();
  return KNOWN_MAKES.find(b => f.includes(b)) || null;
};
export function suggestCoverFixes(articles = []) {
  const rows = articles.filter(a => a && a.id != null).map(a => ({
    id: a.id, title: text(a.title), image: text(a.image || a.img)
  }));
  const used = new Set(rows.map(r => coverSceneOf(r.image)).filter(Boolean));
  // Title↔image affinity: the picture really showing the title's make beats
  // everything; a neutral picture beats a wrong-make one.
  const affinity = r => {
    const want = titleMakeOf(r.title);
    const got = imageMakeOf(r.image);
    if (want && got === want) return 2;
    if (got && want && got !== want) return -1;
    return 0;
  };
  const nextFree = r => {
    const want = titleMakeOf(r.title);
    const logistics = /shipp|freight|port|roro|container|clearance|lane/i.test(r.title);
    const pools = [
      ...(want && BRAND_COVERS[want] ? [BRAND_COVERS[want]] : []),
      ...(logistics ? [LOGISTICS_COVERS] : []),
      GENERIC_COVERS, LOGISTICS_COVERS
    ];
    for (const pool of pools) for (const img of pool) {
      // Never hand out a banned asset, and never hand a WRONG make's picture
      // to a titled guide — a Suzuki guide takes a neutral yard over a Toyota.
      const poolMake = imageMakeOf(img);
      if (BANNED_COVERS.has(img)) continue;
      if (want && poolMake && poolMake !== want) continue;
      const scene = coverSceneOf(img);
      if (!used.has(scene)) { used.add(scene); return img; }
    }
    return null; // every pooled asset is taken — surface "no fix" honestly
  };
  const fixes = [];
  const fixed = new Set();
  const propose = (r, from, reason) => {
    if (fixed.has(r.id)) return;
    const to = nextFree(r);
    if (to) { fixed.add(r.id); fixes.push({ id: r.id, title: r.title, from, to, reason }); }
  };
  // 1. Banned branding and 2. wrong make — worst first.
  for (const r of rows) {
    if (!r.image) continue;
    if (BANNED_COVERS.has(r.image)) { propose(r, r.image, 'competitor branding visible in the picture'); continue; }
    const want = titleMakeOf(r.title), got = imageMakeOf(r.image);
    if (want && got && got !== want) propose(r, r.image, `cover shows a ${got}, the title says ${want}`);
  }
  // 3. Missing covers, in list order.
  for (const r of rows) {
    if (!r.image) propose(r, '', 'missing cover');
  }
  // 4. Duplicate groups: keep the best title match, re-cover the rest.
  const byImage = new Map();
  for (const r of rows) {
    if (!r.image || fixed.has(r.id)) continue;
    const scene = coverSceneOf(r.image);
    if (!byImage.has(scene)) byImage.set(scene, []);
    byImage.get(scene).push(r);
  }
  for (const [img, group] of byImage) {
    if (group.length < 2) continue;
    const keeper = group.reduce((best, r) => affinity(r) > affinity(best) ? r : best, group[0]);
    for (const r of group) {
      if (r !== keeper) propose(r, img, `duplicate of “${keeper.title}”`);
    }
  }
  return fixes;
}

export function buildTopicIdeas({ cars = [], machines = [], dests = [], published = [] } = {}) {
  const taken = new Set(published.map(a => slugOf(a.title)));
  // Subject-level coverage (2026-11-08 owner report: the desk kept proposing
  // "Buying a used Suzuki…" while "Used Suzuki Vehicles in Stock…" was
  // already live — the exact-slug check passed, the subject was still a
  // duplicate). A make/market is covered when ANY published title names it.
  const publishedSlugs = published.map(a => slugOf(a.title)).filter(Boolean);
  // 2026-11-10 owner report: the NZ and UK checklists each went live TWICE.
  // The AI draft step retitles articles ("NZ Car Import Checklist…" does not
  // contain "new-zealand"), so a bare slug-substring test misses the repeat.
  // A subject is covered when any published title names it OR a common alias.
  const covered = subject => {
    const t = slugOf(subject);
    if (!t) return false;
    const names = [t, ...(SUBJECT_ALIASES[t] || [])];
    return publishedSlugs.some(s => names.some(n => aliasHit(s, n)));
  };
  // Covers already in use — published articles' images are off the table.
  // Compared as SCENES (coverSceneOf), because .jpg/.webp twins and the og/*
  // aliases are the same photograph wearing different filenames.
  const usedCovers = new Set(published.map(a => coverSceneOf(a.img || a.image)).filter(Boolean));
  // When every scene is taken, rotate through the pool by least-used count
  // instead of handing EVERY remaining idea pools[0][0] — that fallback is how
  // six destination checklists all shipped wearing the same port aerial
  // (2026-11-10 owner screenshot).
  const fallbackUse = new Map();
  const pickCover = (...pools) => {
    for (const pool of pools) for (const img of pool) {
      if (BANNED_COVERS.has(img)) continue;
      const scene = coverSceneOf(img);
      if (!usedCovers.has(scene)) { usedCovers.add(scene); return img; }
    }
    // Every asset taken — last resort: the least-recycled scene, so repeats
    // spread across the pool instead of stacking on one image.
    let best = null, bestCount = Infinity;
    for (const pool of pools) for (const img of pool) {
      if (BANNED_COVERS.has(img)) continue;
      const n = fallbackUse.get(coverSceneOf(img)) || 0;
      if (n < bestCount) { best = img; bestCount = n; }
    }
    best = best || GENERIC_COVERS[0];
    fallbackUse.set(coverSceneOf(best), (fallbackUse.get(coverSceneOf(best)) || 0) + 1);
    return best;
  };
  const ideas = [];
  // Exact-slug AND word-order/alias dedupe: the UK checklist shipped twice
  // because "…to the UK" and "…to United Kingdom" are two slugs but one article.
  const publishedTitles = published.map(a => ({ title: a?.title || '', body: '' })).filter(a => a.title);
  const push = idea => {
    if (taken.has(slugOf(idea.title))) return;
    if (duplicateOf({ title: idea.title, body: '' }, publishedTitles)) return;
    ideas.push(idea);
  };

  // ---- 1. Brand guides from the LIVE stock (top makes with real depth) ----
  const live = cars.filter(c => c && c.published !== false);
  const byMake = new Map();
  for (const c of live) {
    if (!c.make) continue;
    if (!byMake.has(c.make)) byMake.set(c.make, []);
    byMake.get(c.make).push(c);
  }
  const makes = [...byMake.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 4);
  for (const [make, stock] of makes) {
    if (stock.length < 5) continue;
    if (covered(make)) continue; // a live article already owns this make
    const models = [...new Set(stock.map(c => c.model).filter(Boolean))];
    const years = stock.map(c => Number(c.year)).filter(Boolean);
    const prices = stock.map(usdOf).filter(Boolean);
    const facts = [
      `AR7 Traders currently lists ${stock.length} ${make} vehicles for export on ar7traders.com.`,
      `${make} models currently in the AR7 inventory include: ${models.slice(0, 6).join(', ')}.`,
      ...(years.length ? [`The listed ${make} stock spans model years ${Math.min(...years)} to ${Math.max(...years)}.`] : []),
      ...(prices.length ? [`Listed ${make} FOB asking prices currently range from ${fmtUsd(Math.min(...prices))} to ${fmtUsd(Math.max(...prices))} USD.`] : []),
      'AR7 Traders sources vehicles through Japanese auctions and dealer stock; website prices are indicative FOB figures and the binding figure is always the written quotation.',
      'Browsing the live stock: ar7traders.com/inventory filters by make, body type, fuel and budget.'
    ];
    push({
      id: 'make-' + make.toLowerCase().replace(/\s+/g, '-'),
      title: `Buying a used ${make} from Japan: what's in stock right now`,
      cat: 'BUYING GUIDE', kind: 'guide',
      img: pickCover(BRAND_COVERS[make.toLowerCase()] || [], GENERIC_COVERS),
      why: `${stock.length} ${make} vehicles live — searches for "used ${make.toLowerCase()} from japan" land on competitors' pages today.`,
      facts
    });
  }

  // ---- 2. Destination checklists from the markets we actually ship to -----
  for (const d of dests.slice(0, 8)) {
    const [country, port, transit] = d;
    if (covered(country)) continue; // a live article already owns this market
    const facts = [
      `AR7 Traders ships vehicles from Japan to ${country}, discharging at ${port}.`,
      `Typical sea transit from Japan to ${port} is ${transit}.`,
      `The destination guide at ar7traders.com covers ${country}'s ports, typical costs and the standard document pack (invoice, Bill of Lading, Japanese Export Certificate with translation).`,
      'Import duty, age limits and roadworthiness rules are set by the destination country and change without notice; buyers should confirm current rules with their customs authority or clearing agent before ordering.',
      'AR7 quotations state FOB or CIF terms explicitly; CIF adds the agreed sea freight and marine insurance to the named port.'
    ];
    push({
      id: 'dest-' + slugOf(country),
      title: `Shipping a car from Japan to ${country}: the pre-order checklist`,
      cat: 'LOGISTICS', kind: 'guide',
      img: pickCover(LOGISTICS_COVERS, GENERIC_COVERS),
      why: `"${country.toLowerCase()} import used car from japan" is a buying-intent query this site can own with one page.`,
      facts
    });
  }

  // ---- 3. Machinery guides from the catalogue ------------------------------
  const visibleMachines = machines.filter(m => m && !m.photosPending);
  if (visibleMachines.length >= 3 && !covered('machinery')) {
    const types = [...new Set(visibleMachines.map(m => m.type).filter(Boolean))];
    const brands = [...new Set(visibleMachines.map(m => m.brand).filter(Boolean))];
    push({
      id: 'machinery-overview',
      title: 'Buying used construction machinery for export: how AR7 sources it',
      cat: 'BUYING GUIDE', kind: 'guide',
      img: pickCover(['/assets/machinery/hero-yard.webp'], GENERIC_COVERS),
      why: 'The machinery desk has stock but almost no editorial surface for machinery buyers to find.',
      facts: [
        `AR7 Traders currently lists ${visibleMachines.length} machines for export, across these types: ${types.join(', ')}.`,
        ...(brands.length ? [`Brands currently in the machinery catalogue include: ${brands.slice(0, 6).join(', ')}.`] : []),
        'Machinery is sourced to order from vetted suppliers, quoted FOB with freight to the buyer\'s port on request.',
        'Each machine listing shows the inspection photos available to AR7; buyers can request additional condition documentation before committing.',
        'The machinery desk is at ar7traders.com/machinery, with one page per equipment type.'
      ]
    });
  }

  // ---- 4. Model guides from live stock ------------------------------------
  // 2026-12-18 owner screenshot: Topic Scout said "Every current suggestion
  // already exists as a published guide". It was telling the truth — the
  // generator only knew four makes, the eight destination markets and one
  // machinery piece, and all of those were written. The stock itself carries
  // far more subjects than that: models, body types, fuels and budget bands,
  // each with real live counts. These families are derived from the live
  // inventory, so they refresh themselves as stock moves.
  const byModel = new Map();
  for (const c of live) {
    const model = text(c.model);
    if (!model || !c.make) continue;
    const key = `${c.make} ${model}`;
    if (!byModel.has(key)) byModel.set(key, []);
    byModel.get(key).push(c);
  }
  const models = [...byModel.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 4);
  for (const [label, stock] of models) {
    if (stock.length < 3) continue;
    if (covered(label)) continue;
    const years = stock.map(c => Number(c.year)).filter(Boolean);
    const prices = stock.map(usdOf).filter(Boolean);
    const kms = stock.map(c => Number(String(c.km || '').replace(/[^0-9]/g, ''))).filter(n => n > 0);
    const fuels = [...new Set(stock.map(c => text(c.fuel)).filter(Boolean))];
    const bodies = [...new Set(stock.map(c => text(c.body)).filter(Boolean))];
    push({
      id: 'model-' + slugOf(label),
      title: `Used ${label} from Japan: years, mileage and what's in stock`,
      cat: 'BUYING GUIDE', kind: 'guide',
      img: pickCover(BRAND_COVERS[String(stock[0].make).toLowerCase()] || [], GENERIC_COVERS),
      why: `${stock.length} ${label} units are listed right now; the model name is what buyers actually search, and no page on the site owns it yet.`,
      facts: [
        `AR7 Traders currently lists ${stock.length} ${label} ${stock.length === 1 ? 'vehicle' : 'vehicles'} for export on ar7traders.com.`,
        ...(years.length ? [`The listed ${label} stock spans model years ${Math.min(...years)} to ${Math.max(...years)}.`] : []),
        ...(kms.length ? [`Recorded odometer readings on the listed ${label} stock run from ${Math.min(...kms).toLocaleString('en-US')} km to ${Math.max(...kms).toLocaleString('en-US')} km.`] : []),
        ...(prices.length ? [`Listed ${label} FOB asking prices currently range from ${fmtUsd(Math.min(...prices))} to ${fmtUsd(Math.max(...prices))} USD.`] : []),
        ...(fuels.length ? [`Fuel types in the current ${label} stock: ${fuels.join(', ')}.`] : []),
        ...(bodies.length ? [`Body styles in the current ${label} stock: ${bodies.join(', ')}.`] : []),
        'AR7 Traders sources vehicles through Japanese auctions and dealer stock; website prices are indicative FOB figures and the binding figure is always the written quotation.',
        `Live ${label} listings are on ar7traders.com/inventory with photos, grade and auction sheet where available.`
      ]
    });
  }

  // ---- 5. Body-style guides -------------------------------------------------
  const byBody = new Map();
  for (const c of live) {
    const body = text(c.body);
    if (!body) continue;
    if (!byBody.has(body)) byBody.set(body, []);
    byBody.get(body).push(c);
  }
  const bodies = [...byBody.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3);
  for (const [body, stock] of bodies) {
    if (stock.length < 5) continue;
    if (covered(`${body} cars`) || covered(body)) continue;
    const makes = [...new Set(stock.map(c => text(c.make)).filter(Boolean))];
    const prices = stock.map(usdOf).filter(Boolean);
    const years = stock.map(c => Number(c.year)).filter(Boolean);
    // 2026-12-25 (owner published the first scout article; it came out ~160
    // words long, restating six numbers): a guide can only be as useful as the
    // facts behind it. These are still catalogue-derived — no new claims — but
    // they now describe the stock the way a buyer looks at it: which models are
    // actually there, how the money is spread across the band boundaries, what
    // the odometer range looks like, which drive and fuel types are present.
    const label = bodyLabel(body);
    const modelCounts = countsDesc(stock.map(c => [text(c.make), text(c.model)].filter(Boolean).join(' ')), 6);
    const kms = stock.map(c => Number(String(c.km || '').replace(/[^0-9]/g, ''))).filter(n => n > 0);
    const drives = countsDesc(stock.map(c => text(c.drive || c.drv)), 4);
    const fuelsInStock = countsDesc(stock.map(c => text(c.fuel)), 4);
    const bands = [
      ['under $5,000', prices.filter(p => p < 5000).length],
      ['$5,000–$9,999', prices.filter(p => p >= 5000 && p < 10000).length],
      ['$10,000–$19,999', prices.filter(p => p >= 10000 && p < 20000).length],
      ['$20,000 and above', prices.filter(p => p >= 20000).length]
    ].filter(([, n]) => n > 0);
    const medianYear = years.length
      ? [...years].sort((a, b) => a - b)[Math.floor((years.length - 1) / 2)]
      : null;

    push({
      id: 'body-' + slugOf(body),
      title: `Used ${bodyPlural(body, { headline: true })} from Japan: what's in stock and what they cost`,
      cat: 'BUYING GUIDE', kind: 'guide',
      img: pickCover(GENERIC_COVERS),
      why: `"used ${text(body).toLowerCase()} from japan" is a body-style query; ${stock.length} units are live, so the page can answer it with real listings.`,
      facts: [
        `AR7 Traders currently lists ${stock.length} ${bodyPlural(body)} for export from Japan.`,
        ...(modelCounts.length ? [`Models present in the current ${label} stock, with how many of each: ${modelCounts.map(([m, n]) => `${m} (${n})`).join(', ')}.`] : []),
        ...(makes.length ? [`Makes represented: ${makes.slice(0, 8).join(', ')}.`] : []),
        ...(years.length ? [`Model years present: ${Math.min(...years)} to ${Math.max(...years)}${medianYear ? `; the median listing is a ${medianYear}` : ''}.`] : []),
        ...(prices.length ? [`Listed FOB asking prices range from ${fmtUsd(Math.min(...prices))} to ${fmtUsd(Math.max(...prices))} USD.`] : []),
        ...(bands.length ? [`How that range is spread across the ${stock.length} listings: ${bands.map(([b, n]) => `${b} — ${n}`).join('; ')}.`] : []),
        ...(kms.length ? [`Recorded odometer readings run from ${Math.min(...kms).toLocaleString('en-US')} km to ${Math.max(...kms).toLocaleString('en-US')} km.`] : []),
        ...(drives.length ? [`Drive types in this stock: ${drives.map(([d, n]) => `${d.toUpperCase()} (${n})`).join(', ')}.`] : []),
        ...(fuelsInStock.length ? [`Fuel types in this stock: ${fuelsInStock.map(([f, n]) => `${f} (${n})`).join(', ')}.`] : []),
        'AR7 Traders sources vehicles through Japanese auctions and dealer stock; website prices are indicative FOB figures and the binding figure is always the written quotation.',
        'Every listing carries the inspection photos AR7 holds; an auction sheet is supplied where one exists for that car.',
        `Buyers can filter the live ${label} listings by make, year, mileage and budget on ar7traders.com/inventory.`
      ]
    });
  }

  // ---- 6. Fuel guides -------------------------------------------------------
  const byFuel = new Map();
  for (const c of live) {
    const fuel = text(c.fuel);
    if (!fuel) continue;
    if (!byFuel.has(fuel)) byFuel.set(fuel, []);
    byFuel.get(fuel).push(c);
  }
  const fuels = [...byFuel.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 3);
  for (const [fuel, stock] of fuels) {
    if (stock.length < 5) continue;
    if (covered(`${fuel} cars`) || covered(fuel)) continue;
    const makes = [...new Set(stock.map(c => text(c.make)).filter(Boolean))];
    const prices = stock.map(usdOf).filter(Boolean);
    push({
      id: 'fuel-' + slugOf(fuel),
      title: `Used ${fuel.toLowerCase()} cars from Japan: live stock, models and prices`,
      cat: 'BUYING GUIDE', kind: 'guide',
      img: pickCover(GENERIC_COVERS),
      why: `Fuel choice is a filter buyers use before they pick a make; ${stock.length} ${fuel.toLowerCase()} units are live and no guide covers them.`,
      facts: [
        `AR7 Traders currently lists ${stock.length} ${fuel.toLowerCase()} ${stock.length === 1 ? 'vehicle' : 'vehicles'} for export.`,
        ...(makes.length ? [`Makes represented in the current ${fuel.toLowerCase()} stock: ${makes.slice(0, 8).join(', ')}.`] : []),
        ...(prices.length ? [`Listed FOB asking prices range from ${fmtUsd(Math.min(...prices))} to ${fmtUsd(Math.max(...prices))} USD.`] : []),
        'AR7 Traders sources vehicles through Japanese auctions and dealer stock; website prices are indicative FOB figures and the binding figure is always the written quotation.',
        'The live inventory filters by make, body type, fuel and budget at ar7traders.com/inventory.'
      ]
    });
  }

  // ---- 7. Budget guides -----------------------------------------------------
  // Bands come from the stock that exists, never from a wish list: a band is
  // only proposed when at least four live cars sit inside it.
  const priced = live.map(c => ({ car: c, usd: usdOf(c) })).filter(x => x.usd);
  const BANDS = [[0, 6000, 'under $6,000'], [6000, 10000, 'between $6,000 and $10,000'],
    [10000, 15000, 'between $10,000 and $15,000'], [15000, 25000, 'between $15,000 and $25,000']];
  for (const [lo, hi, label] of BANDS) {
    const band = priced.filter(x => x.usd >= lo && x.usd < hi).map(x => x.car);
    if (band.length < 4) continue;
    if (covered(`cars ${label}`) || covered(label)) continue;
    const makes = [...new Set(band.map(c => text(c.make)).filter(Boolean))];
    const bodies = [...new Set(band.map(c => text(c.body)).filter(Boolean))];
    push({
      id: 'band-' + String(hi),
      title: `Used cars from Japan ${label}: what a buyer actually gets`,
      cat: 'BUYING GUIDE', kind: 'guide',
      img: pickCover(GENERIC_COVERS),
      why: `Budget-led searches ("cheap used cars from japan ${label.replace(/[^0-9,]/g, ' ').trim()}") convert well and ${band.length} live cars answer them.`,
      facts: [
        `AR7 Traders currently lists ${band.length} vehicles with FOB asking prices ${label} USD.`,
        ...(makes.length ? [`Makes in this band right now: ${makes.slice(0, 8).join(', ')}.`] : []),
        ...(bodies.length ? [`Body styles in this band right now: ${bodies.slice(0, 8).join(', ')}.`] : []),
        `The cheapest and dearest cars inside this band are ${fmtUsd(Math.min(...band.map(c => usdOf(c)).filter(Boolean)))} and ${fmtUsd(Math.max(...band.map(c => usdOf(c)).filter(Boolean)))} FOB.`,
        'FOB is the price at the Japanese port; sea freight, insurance and destination duty are quoted separately and depend on the port and the destination country.',
        'Website prices are indicative; the written quotation is the binding figure.'
      ]
    });
  }

  return ideas;
}

// ---------------------------------------------------------------------------
// Audit → upgrade report.

/** Classify a failing/warning check: can the desk fix it alone, or is it code? */
const DESK_FIXABLE = new Set(['title', 'desc', 'keywords', 'h1', 'og-image', 'content']);

export function buildUpgradeReport(rows = [], { origin = 'https://ar7traders.com', now = new Date() } = {}) {
  const audited = rows.filter(r => r && Array.isArray(r.checks));
  const broken = rows.filter(r => r && !Array.isArray(r.checks));
  const failing = audited.filter(r => r.fails > 0);
  const warning = audited.filter(r => r.fails === 0 && r.warns > 0);
  const clean = audited.filter(r => r.fails === 0 && r.warns === 0);

  // Group every non-passing check across pages: one issue, N pages.
  const issues = new Map();
  for (const row of audited) {
    for (const check of row.checks) {
      if (check.status === 'pass') continue;
      const key = check.id + ':' + check.status;
      if (!issues.has(key)) issues.set(key, { id: check.id, label: check.label, status: check.status, fix: check.fix, detail: check.detail, paths: [] });
      issues.get(key).paths.push(row.path || row.url);
    }
  }
  const sorted = [...issues.values()].sort((a, b) =>
    (b.status === 'fail') - (a.status === 'fail') || b.paths.length - a.paths.length);

  const deskItems = sorted.filter(i => DESK_FIXABLE.has(i.id));
  const codeItems = sorted.filter(i => !DESK_FIXABLE.has(i.id));

  const lines = [];
  lines.push(`# AR7 Traders — SEO upgrade report (${now.toISOString().slice(0, 10)})`);
  lines.push('');
  lines.push(`Audited ${audited.length} live pages on ${origin}.`);
  lines.push(`Clean: ${clean.length} · warnings only: ${warning.length} · failing: ${failing.length}` +
    (broken.length ? ` · unreachable/errored: ${broken.length}` : ''));
  lines.push('');
  if (broken.length) {
    lines.push('## Unreachable pages (fix first — crawlers see these too)');
    for (const r of broken.slice(0, 10)) lines.push(`- ${r.path || r.url}: ${r.error || r.state}`);
    lines.push('');
  }
  const block = (title, items, note) => {
    if (!items.length) return;
    lines.push(`## ${title}`);
    if (note) lines.push(`_${note}_`);
    for (const issue of items) {
      lines.push(`- **${issue.label}** (${issue.status.toUpperCase()}) — ${issue.paths.length} page(s): ` +
        issue.paths.slice(0, 5).join(', ') + (issue.paths.length > 5 ? ` +${issue.paths.length - 5} more` : ''));
      if (issue.fix) lines.push(`  - Fix: ${issue.fix}`);
      else if (issue.detail) lines.push(`  - Detail: ${issue.detail}`);
    }
    lines.push('');
  };
  block('Fixable from this desk (titles, descriptions, headings, images, copy)', deskItems,
    'Edit the page or guide in the CRM — no code change needed.');
  block('Needs a code change (hand this section to your developer agent)', codeItems,
    'Paste this report into your Arena coding session; each item names the check and the affected paths.');
  if (!sorted.length && audited.length) lines.push('No failing or warning checks — every audited page passed. Re-run after the next content change.');
  return lines.join('\n');
}
