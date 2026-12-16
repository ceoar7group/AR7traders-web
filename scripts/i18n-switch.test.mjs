#!/usr/bin/env node
// Language-switch parity guard (npm run test:i18n-switch).
//
//   node scripts/i18n-switch.test.mjs
//
// WHY THIS EXISTS
// ---------------
// The language switcher offers 15 languages. Before the six screens a buyer
// meets first were translated, picking Arabic translated the machinery desk
// and left the hero, the inventory toolbar, the enquiry form, the contact
// block and the footer in English — a page that looked broken rather than
// translated. This suite is the ratchet that stops that drifting back:
//
//   1. every dictionary has exactly the keys English has, and none are empty;
//   2. the trading terms that must never be machine-translated (FOB, CIF,
//      RoRo) survive in Latin script in every language;
//   3. the six translated screens actually call t() rather than hard-coding
//      English, so a translated string is really what renders;
//   4. every t('key') in the source resolves to a real English key — a typo
//      would silently fall back to English and never be noticed.
//
// It prints per-language coverage so a gap is visible rather than silent.
//
// NOTE ON COPY QUALITY: the ps (Pashto), ha (Hausa) and sw (Swahili)
// dictionaries were written by an agent. They are structurally complete but
// need review by a native speaker before being treated as final copy.
import fs from 'node:fs';
import { readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
let pass = 0, fail = 0;
const ok = (cond, name) => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.error('  ✗ ' + name); }
};

// ---- load English (the source of truth) -----------------------------------
// src/i18n.js is not imported directly: it is a browser module and pulling it
// in here would drag React with it. The `en` object is a flat literal, so
// reading the keys and values out of the source is exact and dependency-free.
const i18nSrc = fs.readFileSync(path.join(ROOT, 'src/i18n.js'), 'utf8');
const enBlock = i18nSrc.match(/const en = \{([\s\S]*?)\n\};/);
if (!enBlock) { console.error('✗ could not find the `en` dictionary in src/i18n.js'); process.exit(1); }

const EN = {};
for (const m of enBlock[1].matchAll(/'([a-zA-Z0-9._]+)':\s*("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g)) {
  const raw = m[2].slice(1, -1).replace(/\\'/g, "'").replace(/\\"/g, '"').replace(/\\n/g, '\n');
  EN[m[1]] = raw;
}
const EN_KEYS = Object.keys(EN);
console.log(`\n-- English source of truth: ${EN_KEYS.length} keys --`);

const dicts = (await import('../src/i18n-dicts.js')).default;
const LANGS = Object.keys(dicts);

// ---- the language table ---------------------------------------------------
const langTable = [...i18nSrc.matchAll(/\{\s*code:\s*'([a-z]{2})'[\s\S]*?dir:\s*'(ltr|rtl)'\s*\}/g)]
  .map(m => ({ code: m[1], dir: m[2] }));
ok(langTable.length === 15, `LANGUAGES advertises ${langTable.length} languages (English + 14)`);
ok(langTable.every(l => l.code === 'en' || LANGS.includes(l.code)),
  'every advertised language except English has a dictionary');
ok(langTable.filter(l => l.dir === 'rtl').map(l => l.code).sort().join(',') === 'ar,fa,ps,ur',
  'the four RTL languages are ar, fa, ps, ur');

// ---- 1. parity + no empty values -----------------------------------------
console.log('\n-- key parity across the 14 dictionaries --');
let parityBad = 0;
for (const lang of LANGS) {
  const dict = dicts[lang];
  const missing = EN_KEYS.filter(k => !(k in dict));
  const empty = EN_KEYS.filter(k => k in dict && !String(dict[k]).trim());
  const extra = Object.keys(dict).filter(k => !EN_KEYS.includes(k));
  const covered = EN_KEYS.length - missing.length - empty.length;
  const pct = ((covered / EN_KEYS.length) * 100).toFixed(1);
  const clean = !missing.length && !empty.length && !extra.length;
  if (!clean) parityBad++;
  console.log(`  ${clean ? '✓' : '✗'} ${lang}: ${covered}/${EN_KEYS.length} keys (${pct}%)` +
    (missing.length ? ` — missing ${missing.length}: ${missing.slice(0, 4).join(', ')}` : '') +
    (empty.length ? ` — empty ${empty.length}: ${empty.slice(0, 4).join(', ')}` : '') +
    (extra.length ? ` — orphaned ${extra.length}: ${extra.slice(0, 4).join(', ')}` : ''));
}
ok(parityBad === 0, `all ${LANGS.length} dictionaries match English exactly (${EN_KEYS.length} keys, none empty, no orphans)`);

// ---- 2. trading terms stay in Latin script -------------------------------
// FOB, CIF and RoRo are Incoterms / shipping terms. Transliterating them into
// Cyrillic, Arabic or Chinese makes a quotation unrecognisable to the freight
// forwarder who has to honour it, so every language keeps the Latin token.
console.log('\n-- trading terms stay in Latin script --');
const TERMS = ['FOB', 'CIF', 'RoRo'];
let termBad = 0;
for (const term of TERMS) {
  const keysWithTerm = EN_KEYS.filter(k => EN[k].includes(term));
  if (!keysWithTerm.length) { console.log(`  · ${term} does not appear in the English copy — nothing to check`); continue; }
  for (const lang of LANGS) {
    for (const key of keysWithTerm) {
      if (!String(dicts[lang][key]).includes(term)) {
        console.error(`    ${lang}.${key} lost "${term}"`);
        termBad++;
      }
    }
  }
  ok(termBad === 0,
    `${term} survives in all 14 languages (${keysWithTerm.length} key${keysWithTerm.length === 1 ? '' : 's'}: ${keysWithTerm.join(', ')})`);
}

// ---- 3. the pinned screens actually call t() -----------------------------
// A dictionary can be complete while the screen still hard-codes English, so
// this pins the call sites rather than the strings.
console.log('\n-- the pinned buyer-first screens read their copy through t() --');
const mainSrc = fs.readFileSync(path.join(ROOT, 'src/main.jsx'), 'utf8');
const innerPageSrc = fs.readFileSync(path.join(ROOT, 'src/inner-page.jsx'), 'utf8');
const machinerySrc = fs.readFileSync(path.join(ROOT, 'src/machinery.jsx'), 'utf8');
const SCREENS = [
  ['home hero', 'src/main.jsx', mainSrc, 'hero.h1a'],
  ['inventory toolbar', 'src/inner-page.jsx', innerPageSrc, 'inv.searchPlaceholder'],
  ['enquiry form', 'src/enquiry-form.jsx', fs.readFileSync(path.join(ROOT, 'src/enquiry-form.jsx'), 'utf8'), 'enq.h2'],
  ['contact block', 'src/main.jsx', mainSrc, 'contact.getInTouch'],
  ['footer', 'src/main.jsx', mainSrc, 'footer.subscribe'],
  ['machinery "tell us the machine"', 'src/machinery.jsx', machinerySrc, 'machinery.tellUs'],
  // 2026-11-18: the signed-in My Account view (orders, payments, shipment
  // tracking) joined the translated screens — a buyer who switched the site
  // to Urdu or French must not meet an English-only account page.
  ['my account: shipment tracking', 'src/customer-portal.jsx',
    fs.readFileSync(path.join(ROOT, 'src/customer-portal.jsx'), 'utf8'), 'ma.shipTitle'],
  ['my account: payments table', 'src/customer-portal.jsx',
    fs.readFileSync(path.join(ROOT, 'src/customer-portal.jsx'), 'utf8'), 'ma.payTitle'],
  // Round 19: the account side-panels and cards joined too — refer-a-friend,
  // saved cars, saved searches, profile and password were the last hardcoded
  // English on an otherwise translated page.
  ['my account: refer a friend', 'src/customer-portal.jsx',
    fs.readFileSync(path.join(ROOT, 'src/customer-portal.jsx'), 'utf8'), 'ma.refTitle'],
  ['my account: saved searches', 'src/customer-portal.jsx',
    fs.readFileSync(path.join(ROOT, 'src/customer-portal.jsx'), 'utf8'), 'ma.alTitle'],
  ['my account: saved cars', 'src/customer-portal.jsx',
    fs.readFileSync(path.join(ROOT, 'src/customer-portal.jsx'), 'utf8'), 'ma.favTitle'],
  ['my account: profile panel', 'src/customer-portal.jsx',
    fs.readFileSync(path.join(ROOT, 'src/customer-portal.jsx'), 'utf8'), 'ma.pfTitle'],
  ['my account: password panel', 'src/customer-portal.jsx',
    fs.readFileSync(path.join(ROOT, 'src/customer-portal.jsx'), 'utf8'), 'ma.pwTitle'],
  ['enquiry form: referral code field', 'src/enquiry-form.jsx',
    fs.readFileSync(path.join(ROOT, 'src/enquiry-form.jsx'), 'utf8'), 'enq.refLabel'],
  // 2026-12-15 (owner: "translations needs to be upgraded further"): the China
  // catalogue was English-only in all fifteen languages — no t() call in the
  // file at all. Hero, sort list and card actions are pinned so it cannot
  // slide back.
  ['china catalogue: hero', 'src/lhd.jsx',
    fs.readFileSync(path.join(ROOT, 'src/lhd.jsx'), 'utf8'), 'lhd.h1a'],
  ['china catalogue: sort list', 'src/lhd.jsx',
    fs.readFileSync(path.join(ROOT, 'src/lhd.jsx'), 'utf8'), 'lhd.sortNewest'],
  ['china catalogue: card actions', 'src/lhd.jsx',
    fs.readFileSync(path.join(ROOT, 'src/lhd.jsx'), 'utf8'), 'lhd.offer'],
  ['china catalogue: empty state', 'src/lhd.jsx',
    fs.readFileSync(path.join(ROOT, 'src/lhd.jsx'), 'utf8'), 'lhd.noMatch']
];
for (const [name, file, src, key] of SCREENS) {
  ok(src.includes(`t('${key}')`), `${name} calls t('${key}') (${file})`);
}

// ---- 3b. the hard-coded-English ledger -----------------------------------
// Translating a screen is not a one-off: a new English string is invisible in
// every other language until someone re-reads the file. This counts the copy
// that still bypasses t() — JSX text nodes and placeholder/aria-label/title
// attributes that start with a capital letter — and fails when a screen grows
// past its recorded debt. Lowering a number is always allowed; raise one only
// with an edit that really adds English copy, and say why here.
console.log('\n-- hard-coded English still to translate (ratchet) --');
{
  // Measured 2026-12-15, after the China catalogue's hero, toolbar, sort list
  // and card/detail actions moved into the dictionaries (lhd.jsx was 80+).
  const LEDGER = {
    'src/lhd.jsx': 53,          // remaining: hero stage empty state, freight panel, FAQ, compare modal
    'src/crm-lhd.jsx': 46,      // internal desk: staff-only screens, lowest priority
    'src/machinery.jsx': 83,
    'src/legal.jsx': 39,
    'src/inner-page.jsx': 85
  };
  const count = src => {
    let n = 0;
    for (const _ of src.matchAll(/(?:placeholder|aria-label|title)="([A-Z][^"<>{}]{2,60})"/g)) n++;
    for (const _ of src.matchAll(/>\s*([A-Z][A-Za-z0-9 ,.'’&/!?()\-–—:]{2,70})\s*</g)) n++;
    return n;
  };
  for (const [file, ceiling] of Object.entries(LEDGER)) {
    const n = count(fs.readFileSync(path.join(ROOT, file), 'utf8'));
    ok(n <= ceiling, `${file}: ${n} hard-coded English string(s), ceiling ${ceiling}`);
  }
}

// ---- 4. every t('key') in the source resolves ----------------------------
// A typo falls back to English silently at runtime; this makes it a failure.
console.log('\n-- every t() call resolves to a real English key --');
const srcFiles = fs.readdirSync(path.join(ROOT, 'src'))
  .filter(f => /\.(jsx?|js)$/.test(f))
  .map(f => ({ file: 'src/' + f, text: fs.readFileSync(path.join(ROOT, 'src', f), 'utf8') }));
const usedKeys = new Set();
const dynamicPrefixes = new Set();
// Keys are always namespaced (`hero.h1a`), which also filters out the
// `t('key')` illustrative mention inside src/i18n.js's own header comment.
for (const { text } of srcFiles) {
  for (const m of text.matchAll(/\bt\(\s*'([a-zA-Z0-9]+(?:\.[a-zA-Z0-9_]+)+)'/g)) usedKeys.add(m[1]);
  // 2026-11-11: the header's dropdown tuples carry their i18n key as the
  // 4th element and render it through t(x[3]) — collect those keys too, so
  // the indirection doesn't read as "translated but never rendered".
  for (const m of text.matchAll(/,\s*'(nav\.[a-zA-Z0-9_]+)'\s*\]/g)) usedKeys.add(m[1]);
  // 2026-11-11: car-card status badges translate at display time through the
  // STATUS_LABEL_KEY map in main.jsx, whose VALUES are i18n keys ('card.*')
  // rather than inline t() literals — count those as used too.
  for (const m of text.matchAll(/:\s*'(card\.[a-zA-Z0-9_]+)'/g)) usedKeys.add(m[1]);
  // 2026-11-12: FAQ Q&A keys are built by index — t('faq.q'+(i+1)) — and FAQ
  // topics route through the FAQ_TOPIC_KEY map. Mark every EN key that starts
  // with such a dynamic prefix (or appears as a map value 'faq.*') as used.
  for (const m of text.matchAll(/\bt\(\s*'([a-zA-Z0-9]+\.[a-zA-Z0-9_.]*)'\s*\+/g)) dynamicPrefixes.add(m[1]);
  for (const m of text.matchAll(/:\s*'(faq\.[a-zA-Z0-9_]+)'/g)) usedKeys.add(m[1]);
}
// Expand dynamic prefixes: a t('faq.q'+…) call marks every faq.q* EN key as
// used, and the truncated 'faq.q' literal the first regex collected is not a
// real key — drop it from the unknown check.
for (const p of dynamicPrefixes) {
  usedKeys.delete(p);
  for (const k of Object.keys(EN)) if (k.startsWith(p)) usedKeys.add(k);
}
const unknown = [...usedKeys].filter(k => !(k in EN));
ok(unknown.length === 0,
  `all ${usedKeys.size} distinct t() keys in src/ exist in English` +
  (unknown.length ? ` — unknown: ${unknown.join(', ')}` : ''));

// ---- 4b. FAQ drift guard --------------------------------------------------
// The /faq page renders en['faq.qN'/'faq.aN'] while the FAQPage JSON-LD in
// seo.js renders FAQ_ITEMS directly. If either side is edited alone, visible
// content and structured data drift apart — pin them equal.
{
  const { FAQ_ITEMS } = await import(path.join(ROOT, 'src/seo.js'));
  ok(FAQ_ITEMS.length === 14, `FAQ_ITEMS still has 14 entries (currently ${FAQ_ITEMS.length}) — the /faq page translates q1..q14`);
  let drift = 0;
  FAQ_ITEMS.forEach(([q, a], i) => {
    if (EN[`faq.q${i + 1}`] !== q) drift++;
    if (EN[`faq.a${i + 1}`] !== a) drift++;
  });
  ok(drift === 0, `en faq.q*/faq.a* match seo.js FAQ_ITEMS exactly (${drift} drifted)`);
}

// ---- 5. dead weight -------------------------------------------------------
// An English key no screen asks for is dead weight in fourteen dictionaries.
// This is reported rather than failed: at the time the six screens were wired,
// a set of machinery-desk keys already existed in the dictionaries that no
// screen had ever called. Closing that gap is tracked work, and printing the
// list is what stops it growing.
const unused = EN_KEYS.filter(k => !usedKeys.has(k));
console.log(`\n-- keys translated but not yet rendered by any screen --`);
console.log(`  ${EN_KEYS.length - unused.length}/${EN_KEYS.length} English keys are used by a screen`);
if (unused.length) {
  console.log(`  ${unused.length} not yet wired:`);
  for (const k of unused) console.log(`    ${k}`);
}
ok(unused.length <= 31,
  `no MORE than the 31 known machinery/nav keys are left unwired (currently ${unused.length})`);

// ---- 6. RTL: the nine physical leading edges ------------------------------
// The site is built on flex/grid, so setting `dir` flips most of it for free.
// These nine declarations had a physical left/right doing the job of a leading
// edge and did not flip. Each is pinned twice: the override must exist, and the
// physical declaration it overrides must still be there — if someone replaces
// the upstream property with a logical one, the override becomes dead CSS and
// this tells them to delete it rather than leaving both behind.
console.log('\n-- RTL: physical leading edges have an override --');
const rtlCss = fs.readFileSync(path.join(ROOT, 'src/i18n.css'), 'utf8');
// pages-static.css: static-page rules split out of extra-pages.css on
// 2026-11-12 (they now ride the lazy pages-static chunk) — same selectors,
// so the RTL overrides in i18n.css still apply to them.
const cssSources = ['styles.css', 'expanded.css', 'site-layout.css', 'machinery.css', 'extra-pages.css', 'pages-static.css', 'pages.css', 'inner-page.css']
  .map(f => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8')).join('\n');

const RTL_FIXES = [
  ['WhatsApp button position', '.wa-float{', 'right:14px'],
  ['WhatsApp label gap', '.wa-float:hover b{', 'margin-left:10px'],
  ['nav bar asymmetric padding', '.nav{', 'padding:0 14px 0 20px'],
  ['nav dropdown anchor', '.nav-drop-panel{', 'left:50%'],
  ['machine detail table rows', '.mch-detail-specs th,', 'text-align:left'],
  ['"Auction access" nav divider', '.navlinks .auction-link{', 'border-left:1px solid var(--line)'],
  ['FAQ answer indent', '.accordions article>p{', 'padding:0 35px 22px 0'],
  ['services tab active marker', '.service-tabs button.active{', 'padding-left:12px'],
  ['portal sidebar active marker', '.portal-demo aside button.active{', 'border-left:2px solid var(--gold)'],
  ['stat separators', '.demo-strip div{', 'border-right:1px solid #ffffff20'],
  ['nav hover underline origin', '.navlinks a:after,', 'transform-origin:left']
];
let rtlBad = 0;
for (const [name, selector, physical] of RTL_FIXES) {
  // A selector can be declared more than once (base + responsive + theme), so
  // every occurrence is checked rather than only the first match.
  const stillPhysical = cssSources.split(selector).slice(1)
    .some(tail => tail.split('}')[0].includes(physical));
  const hasOverride = rtlCss.includes(`html[dir="rtl"] ${selector.replace(/\{$/, '')}`) ||
    rtlCss.includes(`html[dir="rtl"] ${selector.replace(/\{$/, '').split(',').pop().trim()}`);
  if (!stillPhysical) { console.error(`    ${name}: upstream ${selector} no longer uses ${physical} — delete the override`); rtlBad++; }
  if (!hasOverride) { console.error(`    ${name}: no html[dir="rtl"] override for ${selector}`); rtlBad++; }
}
ok(rtlBad === 0, `all ${RTL_FIXES.length} physical leading edges are overridden for RTL (and none are dead)`);

// ---- URL-addressable languages (?lang= — 2026-11 international SEO) --------
// The language lives in the URL as well as localStorage: ?lang=ur opens any
// page in Urdu, applySeo publishes the hreflang cluster, and each variant is
// self-canonical. These pins stop the three halves drifting apart.
console.log('\n-- URL-addressable languages --');
{
  const i18nJs = fs.readFileSync(path.join(ROOT, 'src/i18n.js'), 'utf8');
  const i18nJsx = fs.readFileSync(path.join(ROOT, 'src/i18n.jsx'), 'utf8');
  const seoJs = fs.readFileSync(path.join(ROOT, 'src/seo.js'), 'utf8');
  ok(/export const LANG_PARAM = 'lang'/.test(i18nJs), "the URL parameter is 'lang' and shared from src/i18n.js");
  ok(/langFromSearch\(location\.search\)/.test(i18nJsx), 'a ?lang= in the URL wins on arrival (browserDefault reads it first)');
  ok(i18nJsx.indexOf('langFromSearch(location.search)') < i18nJsx.indexOf('localStorage.getItem(LANG_KEY)'),
    'the URL is consulted before localStorage');
  ok(/history\.replaceState\(history\.state/.test(i18nJsx), 'switching languages rewrites ?lang= in place — no history entry');
  ok(/hreflang/.test(seoJs) && /'x-default'/.test(seoJs), 'applySeo publishes the hreflang cluster with an x-default');
  ok(/langHref\(url, l\.code\)/.test(seoJs), 'the cluster is built from the clean canonical for every language');
  ok(/addEventListener\('ar7:language'/.test(seoJs), 'the SEO head re-stamps itself when the language changes');
}

// ---- the dictionaries are one chunk per language --------------------------
// 2026-11-26: `import('./i18n-dicts.js')` was a single 637 kB / 201 KiB-gzipped
// chunk, so an Urdu reader on a phone downloaded thirteen languages they will
// never read. src/i18n.jsx now imports one language. These assertions keep the
// three pieces in step — the language table, the loader map, and the files —
// because a language that is advertised but has no loader simply never loads,
// and the visitor silently stays in English.
console.log('\n-- one dictionary per language, loaded on demand --');
{
  // Comments are stripped first: the provider's own explanation of *why* the
  // aggregator is gone quotes the import it replaced.
  const provider = fs.readFileSync(path.join(ROOT, 'src/i18n.jsx'), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
  const loaders = [...provider.matchAll(/^\s*([a-z]{2}):\s*\(\)\s*=>\s*import\('\.\/i18n-dicts\/([a-z]{2})\.js'\)/gm)]
    .map(m => ({ key: m[1], file: m[2] }));
  const advertised = langTable.map(l => l.code).filter(c => c !== 'en');
  ok(loaders.length === advertised.length && loaders.every(l => l.key === l.file),
    `the provider has exactly one loader per language (${loaders.length})`);
  const unloaded = advertised.filter(c => !loaders.some(l => l.key === c));
  ok(unloaded.length === 0, `every advertised language has a loader${unloaded.length ? ': missing ' + unloaded.join(', ') : ''}`);
  ok(!/import\('\.\/i18n-dicts\.js'\)/.test(provider),
    'the provider does NOT import the all-languages aggregator — that is the 206 kB chunk this replaced');

  // The files on disk, and the aggregator, must agree with the loader map.
  const files = readdirSync(path.join(ROOT, 'src/i18n-dicts')).filter(f => f.endsWith('.js')).map(f => f.replace(/\.js$/, '')).sort();
  ok(files.join(',') === [...advertised].sort().join(','),
    `src/i18n-dicts/ holds one file per advertised language (${files.length})`);
  ok(Object.keys(dicts).sort().join(',') === files.join(','),
    'the aggregator re-exports exactly those files (it exists for these tests, not for the app)');

  // A dictionary edited in one place and not the other would be a silent fork,
  // so compare the per-language module with what the aggregator hands these
  // assertions.
  let forked = 0;
  for (const code of files) {
    const own = (await import(`../src/i18n-dicts/${code}.js`)).default;
    if (Object.keys(own).length !== Object.keys(dicts[code] || {}).length) forked++;
    else if (Object.keys(own).some(k => own[k] !== dicts[code][k])) forked++;
  }
  ok(forked === 0, `each language module matches the aggregator (${forked} forked)`);
}

// ---- coverage report ------------------------------------------------------
console.log('\n-- per-language coverage --');
const identicalAllow = new Set(['footer.newsPlaceholder']);   // an e-mail example, same in every script
for (const lang of LANGS) {
  const dict = dicts[lang];
  const same = EN_KEYS.filter(k => dict[k] === EN[k] && !identicalAllow.has(k) && EN[k].length > 18);
  console.log(`  ${lang}: ${EN_KEYS.length} strings, ${same.length} still identical to English`);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
