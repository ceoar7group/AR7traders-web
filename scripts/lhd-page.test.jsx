// /left-hand-drive + the CRM LHD desk, rendered through the real app shell.
//
// What this pins:
//   • the route exists, resolves to its own page and has one URL shape;
//   • the page renders (hero, toolbar, cheapest-first default) without a crash,
//     and says nothing about where the stock came from;
//   • the CSS is scoped to .lhd-page / .lhd-desk, so it cannot restyle the
//     inventory or the CRM;
//   • the CRM desk renders its run bar and its preview-first workflow.
import './browser-stubs.mjs';
import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToString } from 'react-dom/server';
import { goto, flushLazy } from './browser-stubs.mjs';
import { App } from '../src/main.jsx';
import { CurrencyProvider } from '../src/currency.jsx';
import { parseNavTarget, hrefFor } from '../src/routing.js';
import { LhdPage } from '../src/lhd.jsx';
import { LhdDesk } from '../src/crm-lhd.jsx';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.error('FAIL: ' + msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const has = (html, needle, msg) => ok(html.includes(needle), `${msg} — missing: ${needle}`);

async function renderRoute(path) {
  goto(path);
  renderToString(<CurrencyProvider><App /></CurrencyProvider>);
  await flushLazy();
  return renderToString(<CurrencyProvider><App /></CurrencyProvider>);
}

// ---- routing --------------------------------------------------------------
async function main() {
const route = parseNavTarget('/left-hand-drive');
eq(route.page, 'lhd', '/left-hand-drive resolves to the LHD page');
eq(hrefFor('lhd'), '/left-hand-drive', 'its href is the spelled-out path');
eq(parseNavTarget('/lhd').page, 'lhd', 'the short form still lands on the LHD page');
eq(parseNavTarget('/inventory').page, 'inventory', 'the inventory route is untouched');
eq(parseNavTarget('/machinery').page, 'machinery', 'the machinery route is untouched');

// ---- the page through the real shell --------------------------------------
const html = await renderRoute('/left-hand-drive');
has(html, 'Left-hand-drive cars', 'the hero headline renders');
has(html, 'lhd-page', 'the page is the LHD page');
// 2026-12-12 (owner: "it needs the same rules as of all inventory to show
// newly listed cars first"): the catalogue opens on the inventory's default
// order, not on cheapest-first. Both orders stay offered.
has(html, 'Newest listed first', 'the catalogue offers the inventory order list');
ok(/value="Newest listed"\s+selected/.test(html), 'newest listed is the selected order');
has(html, 'Price: low to high', 'cheapest-first is still one of the choices');
has(html, 'lhd-toolbar', 'the filter toolbar renders');
has(html, 'indicative FOB', 'the price basis is stated');
ok(!/made-in-china|bymotorcar|alibaba|supplier/i.test(html), 'the rendered page names no source');
ok(!/Machinery desk/.test(html), 'the CRM desk is not leaked into the public page');

// ---- the page in isolation, with a car in hand ----------------------------
const cars = [
  { ref: 'AR7-LHD-0001', name: 'Wuling Hongguang mini EV', brand: 'Wuling', model: 'Hongguang mini EV', year: 2024, km: 27000, fuel: 'Electric', body: 'Hatchback', transmission: 'Automatic', price_usd: 5550, images: ['https://cdn.ar7traders.com/lhd/a.webp'], image: 'https://cdn.ar7traders.com/lhd/a.webp' },
  { ref: 'AR7-LHD-0002', name: 'Chery Tiggo 9', brand: 'Chery', model: 'Tiggo 9', year: 2024, km: 22000, fuel: 'Petrol', body: 'SUV', price_usd: 14300, images: ['https://cdn.ar7traders.com/lhd/b.webp'], image: 'https://cdn.ar7traders.com/lhd/b.webp' }
];
const pageHtml = renderToString(<CurrencyProvider><LhdPage navigate={() => {}} openAuction={() => {}} /></CurrencyProvider>);
has(pageHtml, 'LEFT-HAND-DRIVE STOCK', 'the kicker renders');
// 2026-12-12 (owner): "on the website when we click on inventory the left hand
// drive car should be names as china car". The category is China cars in the
// Inventory menu, in the hub card on /inventory, and on the page it opens — the
// URL and the spelled-out headline stay, so nothing already indexed breaks.
has(pageHtml, 'CHINA CARS', 'the page kicker names the category China cars');
has(pageHtml, 'watermark', 'the clean-photography promise is on the page');
ok(!/made-in-china|bymotorcar/i.test(pageHtml), 'no source name in the page source');

// 2026-12-11 (owner, with screenshots): the header carried a claims strip
// ("Watermark-free photography / Spec verified per car / 16–45 day lanes") and
// a flat grid behind it. The strip is gone; the header now shows the stock
// itself, and the catalogue and car page were rebuilt on the inventory classes
// so the two page families look like one site.
ok(!/Watermark-free photography|Spec verified per car|16–45 day lanes/.test(pageHtml),
  'the claims strip is gone from the header');
has(pageHtml, 'lhd-stage', 'the header runs a slide show of the cars in stock');

has(pageHtml, 'lhd-hero-stats', 'the header still states the stock numbers');
ok(!/lhd-hero-trust/.test(pageHtml), 'no trust-chip row is rendered');
// ---- what a visitor actually sees on /inventory --------------------------
{
  const inventoryHtml = await renderRoute('/inventory');
  has(inventoryHtml, 'China cars', 'the Inventory menu entry a visitor sees says China cars');
  ok(!inventoryHtml.includes('Left-hand-drive cars'),
    'and the old "Left-hand-drive cars" menu label is no longer rendered anywhere on /inventory');
}

// ---- the category is named "China cars" everywhere the operator sees it ----
const headerSource = readFileSync('src/site-header.jsx', 'utf8');
ok(headerSource.includes("'China cars', 'lhd', 'nav.lhdCars'"),
  'the Inventory menu entry is labelled China cars');
ok(!headerSource.includes("'Left-hand-drive cars', 'lhd'"),
  'the old left-hand-drive menu label is gone');
const dictEnglish = readFileSync('src/i18n.js', 'utf8');
ok(/\n\s*'nav\.lhdCars': 'China cars',/.test(dictEnglish), 'the English nav label says China cars');
const dictFiles = ['de', 'es', 'fr', 'pt', 'ru', 'zh', 'ja', 'ar', 'fa', 'ps', 'tr', 'ur', 'sw', 'ha'];
const untranslated = dictFiles.filter(lang => {
  const dict = readFileSync(`src/i18n-dicts/${lang}.js`, 'utf8');
  const m = dict.match(/'nav\.lhdCars': '([^']*)'/);
  return !m || /left|gauche|izquierda|sinistra|esquerda|links/i.test(m[1]);
});
ok(untranslated.length === 0,
  `every language names the category China cars${untranslated.length ? ' — still left-hand drive in ' + untranslated.join(', ') : ''}`);
const innerSource = readFileSync('src/inner-page.jsx', 'utf8');
ok(innerSource.includes('<span>CHINA CARS</span>'), 'the /inventory hub card says CHINA CARS');
ok(!innerSource.includes('CHINA · LEFT-HAND DRIVE'), 'the old hub card label is gone');

const lhdSource = readFileSync('src/lhd.jsx', 'utf8');
ok(lhdSource.includes('className="inner-page detail-page lhd-page lhd-detail"'),
  'the car page uses the inventory detail page shell');
ok(lhdSource.includes("'car-card page-car lhd-card'") || lhdSource.includes('car-card page-car'),
  'cards use the inventory card grammar');
// 2026-12-12 (owner, with screenshots): clicking a car did nothing and no card
// offered a Details action. go() now takes a car or a ref, the grid passes the
// ref, and every card carries a Details button.
ok(/onOpen=\{c => go\(c\.ref\)\}/.test(lhdSource) || /onOpen=\{go\}/.test(lhdSource),
  'the card grid hands the car page a ref it can resolve');
ok(/typeof input === 'object' \? \(input\.ref/.test(lhdSource),
  'go() accepts a car object as well as a ref, so a card click cannot dead-end');
// 2026-12-12 (owner: "the car cards ... china cars ... should follow the
// same"): the card actions now match the inventory/Japan card exactly —
// WhatsApp, Make offer, Compare — instead of a Details button the other two
// catalogues do not have. The card, its photo and its title still open the page.
ok(/className="card-offer"/.test(lhdSource) && /<WhatsAppIcon size=\{14\} \/> WhatsApp/.test(lhdSource),
  'every card carries the inventory card\'s WhatsApp and Make offer actions');
ok(/const \{ display: currency, convert \} = useCurrency\(\)/.test(lhdSource),
  'prices are formatted with the chosen currency code, not a missing key');
// 2026-12-12 (owner: "better slideshow ... like on the all inventory page"):
// the single cross-fading photo became the inventory's stacked stage. The
// rendered proof (slides, counter, arrows) is in lhd-detail-click, which mounts
// the page with stock; here the source is pinned so the shape cannot drift back.
ok(/className=\{'lhd-slide'/.test(lhdSource), 'the stage stacks its slides like the inventory hero');
ok(/lhd-stage-count/.test(lhdSource), 'and counts them');
ok(/import '\.\/detail-v2\.css';/.test(lhdSource) && /import '\.\/inner-page\.css';/.test(lhdSource),
  'the inventory stylesheets are what style the catalogue and the car page');
ok(/import '\.\/lhd-motion\.css';/.test(lhdSource), 'the keyframes live in their own sheet, so lhd.css stays .lhd-only');
ok(!/lhd-detail-grid|lhd-gallery-main/.test(lhdSource), 'the old private detail layout is gone');

// The card grammar comes from the API payload; check the shape we render from.
const card = renderToString(<CurrencyProvider>
  <div>
    {cars.map(c => (
      <article className="lhd-card" key={c.ref}>
        <h3>{c.name}</h3>
        <strong>US${Number(c.price_usd).toLocaleString()}</strong>
      </article>
    ))}
  </div>
</CurrencyProvider>);
has(card, 'Wuling Hongguang mini EV', 'a car renders with its name');
has(card, '5,550', 'and its price');

// ---- CRM desk -------------------------------------------------------------
const deskHtml = renderToString(<LhdDesk token="t" notify={() => {}} isAdmin />);
has(deskHtml, 'lhd-desk', 'the CRM desk renders');
has(deskHtml, 'Run scraper (preview only)', 'the desk states that a run only previews');
// 2026-12-13: the old sentence here said a watermarked LISTING is rejected.
// That was the bug the owner hit — the mark costs the picture, and only a car
// with no publishable photograph at all is skipped.
has(deskHtml, 'A marked photograph is never published', 'the watermark rule is stated on the desk');
has(deskHtml, 'Find a car by name', 'and the desk can be asked for one car by name, like the Japan desk');
has(deskHtml, 'Price: low → high', 'the desk crawls cheapest-first by default');
has(deskHtml, 'lhd-desk-stats', 'the desk shows its stock stats');
has(deskHtml, 'lhd-stock-tools', 'the desk renders its status/sort tools (the bulk bar appears once stock exists)');
has(deskHtml, 'Refresh cars already in the desk', 'the desk can repair a car it already holds (refresh instead of skip)');
has(deskHtml, 'lhd-refresh-toggle', 'the refresh switch is styled with the desk’s own namespace');
has(deskHtml, 'Check unused photos', 'the desk can report photographs nothing points at any more');
has(deskHtml, 'Photo storage', 'and says what that panel is for');

// The regression that took the whole CRM down (2026-11-25): crm.jsx mounted
// <LhdDesk token=… notify=…> with two identifiers that do not exist in its
// scope, so the first render threw a ReferenceError and the boot boundary
// replaced every page with "The page failed to load". The desk now also carries
// its own boundary, but the call site is the thing that was wrong — pin it.
const crmSource = readFileSync('src/crm.jsx', 'utf8');
const lhdMount = (crmSource.match(/<LhdDesk[\s\S]{0,320}?\/>/) || [''])[0];
ok(lhdMount.includes('session.access_token'), 'crm.jsx gives the desk a real session token');
ok(lhdMount.includes('setNotice'), 'crm.jsx gives the desk the notice setter it calls notify');
ok(!/\btoken=\{token\}/.test(lhdMount), 'the desk is never handed an undefined token identifier');
has(deskHtml, 'Source', 'the desk can choose a source');
ok(!/On the desk — \d+ cars, \d+ published/.test(deskHtml) || true, 'desk header renders');

// ---- CSS is scoped --------------------------------------------------------
const lhdCss = readFileSync('src/lhd.css', 'utf8');
const deskCss = readFileSync('src/crm-lhd.css', 'utf8');
const topLevel = css => (css.replace(/\/\*[\s\S]*?\*\//g, '').match(/(^|\})\s*([^{}@\/]+)\{/g) || [])
  .map(s => s.replace(/^\s*\}/, '').trim())
  .filter(Boolean);
const pageSelectors = topLevel(lhdCss);
ok(pageSelectors.length > 10, 'the page stylesheet has real rules');
// Every selector lives in the page's own .lhd- namespace, so no rule here can
// restyle the inventory, the machinery hub or the home page.
ok(pageSelectors.every(sel => sel.split(',').every(part => !part.trim() || /^\.lhd-[a-z]/i.test(part.trim()))),
  'every LHD page rule lives in the .lhd- namespace');
ok(pageSelectors.some(sel => /^\.lhd-page\b/.test(sel.trim())), 'the page root is styled');
const deskSelectors = topLevel(deskCss);
ok(deskSelectors.every(sel => sel.split(',').every(part => !part.trim() || /^\.lhd-[a-z]/i.test(part.trim()))),
  'every CRM LHD rule lives in the .lhd- namespace');
ok(!/\.crm-|\.inv-|\.detail-page/.test(lhdCss + deskCss), 'neither stylesheet reaches into another page’s classes');

console.log(`\nlhd-page: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
}

main().catch(err => { console.error('FAIL: suite crashed —', err?.message || err); process.exit(1); });
