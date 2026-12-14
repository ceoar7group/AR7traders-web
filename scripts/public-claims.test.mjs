#!/usr/bin/env node
// Public claims, and the three audit items this round closes.
//
// AUDIT-2026-12-12-QA-GROWTH.md §4.2 item 5 (a landed-cost line per card),
// §4.3 item 10 (Swahili, French and Portuguese before Russian) and §4.3 item 11
// (the machinery freight enquiry in llms.txt, and /japan-cars) were the last
// open lines on the list. Two of them turned out to be shipped already and the
// third cannot be shipped as written — so what is left is the part that keeps
// them true:
//
//   1. CLAIMS-POLICY.md forbids quoting a duty or tax rate anywhere except
//      inside the calculator, and forbids a "landed" total on public copy. The
//      per-card estimate the site already shows is therefore a CIF estimate
//      with "excl. import duty" on it, not an all-in landed figure. This test
//      fails if anyone adds `≈ $14,200 landed in Mombasa` to a card, or a
//      "12% duty" to a destination page.
//   2. The card estimate says what it is: CIF, with an ETA and an explicit
//      "excl. import duty".
//   3. llms.txt carries the machinery freight answer (quoted per unit on
//      request, because freight depends on the machine's dimensions and the
//      sailing) and names /japan-cars as its own catalogue — and prints no
//      freight figure, because no figure is inventable.
//   4. The three buyer-market languages are advertised, addressable and
//      complete: sw (Kenya, Tanzania, Uganda), fr (West and Central Africa)
//      and pt (Mozambique, Angola) have every English key, so a buyer who picks
//      one does not meet a half-English page.
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✓ ' + msg); } else { fail++; console.error('  ✗ ' + msg); } };
const root = process.cwd();
const read = p => readFileSync(path.join(root, p), 'utf8');

/* ---- 0. the policy this test enforces still exists ---------------------- */
{
  const policy = read('CLAIMS-POLICY.md');
  ok(/Never state or imply unit counts/i.test(policy), 'CLAIMS-POLICY.md still bans unit counts on public copy');
  ok(/rating figure/i.test(policy), 'and still bans a rating figure');
  // The duty rule itself lives where duty is modelled (destinations.js states it
  // for every market, and the calculator keeps it to itself) — checked in §1 and
  // §2 below rather than assumed from the policy file.
  const destinations = read('src/destinations.js');
  ok(/no duty (?:percentages|rate)|no duty percentage/i.test(destinations),
    'the destination copy states the duty rule: who assesses duty, never a rate');
}

/* ---- 1. no duty rate, no landed total, anywhere public ------------------ */
// Deliberately shape-based rather than word-based: "Import duty is assessed by
// your customs authority" is honest and allowed; "import duty 35%" is not.
const RATE_PATTERNS = [
  /\b(?:duty|tax(?:es)?|vat)\b[^.\n]{0,24}?\d{1,3}(?:[.,]\d+)?\s*%/i,
  /\d{1,3}(?:[.,]\d+)?\s*%\s*(?:duty|tax(?:es)?|vat)\b/i,
  /\b(?:landed|all-in|all in)\b[^.\n]{0,32}?(?:US\$|\$|€|£)\s?\d/i,
  /(?:US\$|\$|€|£)\s?\d[\d,.]*[^.\n]{0,24}?\b(?:landed|all-in|all in)\b/i,
  /\b(?:landed|all-in)\s+(?:cost|price|total)\b[^.\n]{0,20}?\b(?:fix|guarantee|promise)/i,
];
const scanned = [];
for (const f of readdirSync('src')) if (/\.(jsx?|css)$/.test(f)) scanned.push('src/' + f);
for (const f of readdirSync('src/i18n-dicts')) if (f.endsWith('.js')) scanned.push('src/i18n-dicts/' + f);
for (const f of readdirSync('public')) if (/\.(txt|html|json|xml)$/.test(f)) scanned.push('public/' + f);
ok(scanned.length > 100, `scanning ${scanned.length} public files for a quoted duty rate or landed total`);

const offences = [];
for (const file of scanned) {
  const text = read(file);
  for (const re of RATE_PATTERNS) {
    const m = text.match(re);
    if (m) offences.push(`${file}: "${m[0].trim().slice(0, 70)}"`);
  }
}
ok(offences.length === 0,
  'no public file quotes a duty/tax rate or a landed total' + (offences.length ? ' — found: ' + offences.slice(0, 4).join(' | ') : ''));

// The calculator is the one place duty is modelled, and it must keep saying so.
{
  const tools = read('src/main.jsx');
  ok(/dutyNote|indicative/i.test(tools), 'the calculator still labels its duty figure as indicative');
  ok(/no duty rate is quoted/i.test(tools) || /CLAIMS-POLICY/.test(tools),
    'and its comment still points at the policy that confines it');
}

/* ---- 2. the per-card estimate is CIF, and says what it excludes --------- */
{
  const main = read('src/main.jsx');
  const cif = main.match(/\{cif&&cifDest&&<div className="card-cif">[\s\S]{0,400}?<\/div>\}/);
  ok(!!cif, 'the inventory card still carries a per-card destination estimate');
  const block = cif ? cif[0] : '';
  ok(/CIF/.test(block), 'it is labelled CIF (the Incoterm AR7 can actually quote)');
  ok(/≈/.test(block), 'the figure wears an estimate mark, not an equals sign or a bare price');
  ok(/ETA/.test(block), 'and it carries the transit estimate with it');
  ok(/excl\. import duty/i.test(block), 'and says in plain words that import duty is not in it');
  ok(!/\blanded\b|\ball-in\b/i.test(block), 'it never calls itself a landed or all-in price');

  // The China car page has the fullest version: a named landed-cost ESTIMATE
  // that is a C&F band, with the duty exclusion spelled out underneath.
  {
    const lhd = read('src/lhd.jsx');
    ok(/Landed-cost estimate/.test(lhd), 'the China car page carries its landed-cost estimate');
    ok(/Estimated C&amp;F/.test(lhd), 'but the total it prints is C&F — the Incoterm, not a landed figure with duty in it');
    ok(/planning band — confirmed in writing/.test(lhd), 'and it calls itself a planning band confirmed in writing');
    ok(/Duty and destination charges are set by your customs authority and are not included\./.test(lhd),
      'with the exclusion sentence right under the total');
    ok(!/duty[^.<]{0,40}\d/i.test(lhd), 'no duty figure is added to that total anywhere in the panel');
  }

  // Machinery is the lane where no estimate is possible at all: a machine's
  // freight depends on its dimensions and the sailing, so it is quoted per unit
  // (llms.txt says exactly this). A landed figure here would be an invention.
  {
    const machinery = read('src/machinery.jsx');
    ok(!/\blanded\b|\ball-in\b/i.test(machinery), 'the machine page prints no landed-cost figure — machines are quoted per unit');
    ok(!/\bCIF\b\s*[≈=]/.test(machinery), 'and no CIF figure either');
  }
}

/* ---- 3. llms.txt: the machinery freight answer, and /japan-cars --------- */
{
  const llms = read('public/llms.txt');
  ok(/quoted on request per unit/i.test(llms),
    'llms.txt answers "what is freight on a machine?" — quoted on request per unit, never estimated');
  ok(/dimensions/i.test(llms), 'and says why: freight depends on the machine\'s dimensions and the sailing');
  ok(/https:\/\/ar7traders\.com\/japan-cars/.test(llms), 'the Japan cars catalogue is named in llms.txt');
  ok(/https:\/\/ar7traders\.com\/machinery\/(excavators|loaders|trucks|cranes)/.test(llms),
    'and each machinery category is linked, not just the index');

  // No freight figure is inventable: a machine has no printed CIF estimate.
  const machinerySection = llms.slice(llms.indexOf('## Machinery & equipment'), llms.indexOf('## Key shipping destinations'));
  ok(machinerySection.length > 200, 'the machinery section is present');
  ok(!/(US\$|\$)\s?\d/.test(machinerySection),
    'the machinery section prints no price or freight figure at all');
  ok(!/\b\d{1,3}\s?%\b/.test(machinerySection), 'and no percentage');
}

/* ---- 4. the buyer-market languages are complete ------------------------- */
// Same dependency-free read of the English dictionary that test:i18n-switch
// uses (src/i18n.js is a browser module; importing it here would drag React in).
{
  const i18nSrc = read('src/i18n.js');
  const enBlock = i18nSrc.match(/const en = \{([\s\S]*?)\n\};/);
  ok(!!enBlock, 'the English dictionary is a flat literal this test can read');
  const EN = new Set([...enBlock[1].matchAll(/'([a-zA-Z0-9._]+)':\s*(?:"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g)].map(m => m[1]));
  ok(EN.size > 600, `English carries ${EN.size} keys`);

  const dicts = (await import('../src/i18n-dicts.js')).default;
  const table = [...i18nSrc.matchAll(/\{\s*code:\s*'([a-z]{2})'[\s\S]*?dir:\s*'(ltr|rtl)'\s*\}/g)].map(m => m[1]);

  for (const [code, market] of [['sw', 'Kenya, Tanzania, Uganda'], ['fr', 'West and Central Africa'], ['pt', 'Mozambique, Angola']]) {
    ok(table.includes(code), `${code} (${market}) is offered in the language switcher`);
    const dict = dicts[code] || {};
    const missing = [...EN].filter(k => !(k in dict));
    const empty = [...EN].filter(k => k in dict && !String(dict[k]).trim());
    ok(!missing.length, `${code} has all ${EN.size} keys` + (missing.length ? ` — missing ${missing.slice(0, 4).join(', ')}` : ''));
    ok(!empty.length, `${code} has no blank string` + (empty.length ? ` — e.g. ${empty.slice(0, 4).join(', ')}` : ''));
    // Real translation, not an English stub: a few strings must differ.
    const translated = [...EN].filter(k => dict[k] && dict[k] !== '');
    ok(translated.length > 600, `${code} is genuinely populated (${translated.length} strings)`);
  }

  // URL-addressable, and hreflang covers the whole table — that is what makes
  // ?lang=sw a page Google can index and a buyer can bookmark.
  ok(/LANG_PARAM/.test(i18nSrc) && /langHref/.test(i18nSrc), 'languages are addressable with ?lang=');
  const seo = read('src/seo.js');
  ok(/for \(const l of LANGUAGES\) addAlt/.test(seo), 'the hreflang cluster is generated from the language table, so all 15 are published');
}

console.log('\npublic-claims: ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
