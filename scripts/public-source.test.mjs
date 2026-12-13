#!/usr/bin/env node
// Guard: the public site never names or links to the dealer-stock source.
//
//   node scripts/public-source.test.mjs
//
// The owner's rule (2026-10): no goo-net.com string in customer-facing markup,
// meta, JSON-LD or llms.txt, and no link back to the original listing from the
// public app. Service-level marketing copy on the services/trade pages is
// deliberate SEO and stays; the Japan dealer stock page, the shell HTML,
// llms.txt and the meta titles must not carry the source name.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.error('  ✗ ' + name); }
}
const read = p => readFileSync(fileURLToPath(new URL('../' + p, import.meta.url)), 'utf8');
// The source's brand name — not the internal endpoint id (/api/goonet-stock).
const SOURCE_NAME = /goo-?net(?![-_a-z])/i;

const main = read('src/main.jsx');
const innerPage = read('src/inner-page.jsx');
const html = read('index.html');
const llms = read('public/llms.txt');
const robots = read('public/robots.txt');
const seo = read('src/seo.js');
const sitemap = read('public/sitemap.xml');

console.log('\n-- no source links in the public app --');
ok(!/goonet_url/.test(main) && !/goonet_url/.test(innerPage), 'src/main.jsx and src/inner-page.jsx never read goonet_url (the deleted Goo-net card/lightbox links stay deleted)');
ok(!/goo-net\.com/i.test(main.replace(/https:\/\/picture1\.goo-net\.com\/[^'"\s]*/g, '')) && !/goo-net\.com/i.test(innerPage),
  'no goo-net.com URL in src/main.jsx or src/inner-page.jsx outside stored photo data');
ok(!/goo-net\.com/i.test(html), 'index.html links no goo-net.com URL');
ok(!/goo-net\.com/i.test(seo), 'src/seo.js names no goo-net.com URL');

console.log('\n-- the source is not named in customer-facing copy or meta --');
// 2026-11-03: JapanStockPage is retired — imported dealer cars now surface on
// the merged /inventory page, so the guard covers the whole public app file
// (stored photo-host URLs and the internal endpoint id are excluded above).
const publicCopy = (main + '\n' + innerPage)
  .replace(/https:\/\/picture1\.goo-net\.com\/[^'"\s]*/g, '')
  .replace(/goonet[-_a-z]*/gi, '')
  // Service-level marketing copy (reviews/services pages) names the source as
  // deliberate SEO per the owner's rule above — only that exact phrase is
  // exempt; listings, cards and detail pages must never name it.
  .replace(/Goo-net dealer stock/g, '');
ok(!main.includes('function JapanStockPage') && !innerPage.includes('function JapanStockPage'), 'the retired JapanStockPage component stays deleted');
ok(!SOURCE_NAME.test(publicCopy), 'the public app copy never names the source');
ok(!/Goo-?\s?net/i.test(html), 'index.html copy never names the source');
ok(!/Goo-?\s?net/i.test(llms), 'public/llms.txt never names the source');
// 2026-12-12 (owner: "check seo ... better reach"): llms.txt is the file answer
// engines read first. It described the Japan catalogue and the machinery desk
// but never mentioned the China cars catalogue at all, so an assistant asked
// "who exports left-hand-drive cars from China?" had nothing to quote.
for (const [needle, why] of [
  ['/left-hand-drive', 'the China cars catalogue'],
  ['/machinery', 'the machinery catalogue'],
  ['/inventory', 'the Japan car inventory'],
  ['FOB at a Chinese port', 'the China price basis'],
  ['sourced to order', 'that machines are sourced to order, not held in stock']
]) {
  ok(llms.includes(needle), `public/llms.txt describes ${why} (${needle})`);
}
ok(!/Goo-?\s?net/i.test(robots), 'public/robots.txt never names the source');
ok(!/Goo-?\s?net/i.test(sitemap), 'the sitemap never names the source');
ok(!/Goo-?\s?net/i.test(seo), 'meta titles/descriptions never name the source');
ok(/Japan Stock/.test(innerPage), 'the inventory grouping labels imported cars as Japan stock, not as the source');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
