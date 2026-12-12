// /japan-cars — the Japan desk's published stock as its own public page.
//
// What this pins (owner, 2026-12-12):
//   • the route exists and has one URL shape (/japan-cars);
//   • it renders the ALL-INVENTORY design, because it is the inventory list
//     code, scoped — hero, toolbar, facets, cards, detail shell;
//   • showroom stock can never leak into it, and the Japan detail page is the
//     canonical /inventory/<ref> one (no second URL per car);
//   • the all-inventory page still carries every car it carried before, and
//     points at the other catalogues instead of pretending they are cars.
import './browser-stubs.mjs';
import React from 'react';
import { readFileSync } from 'node:fs';
import { renderToString } from 'react-dom/server';
import { goto, flushLazy } from './browser-stubs.mjs';
import { App, cars } from '../src/main.jsx';
import { CurrencyProvider } from '../src/currency.jsx';
import { parseNavTarget, hrefFor } from '../src/routing.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.error('FAIL: ' + msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const has = (html, needle, msg) => ok(html.includes(needle), `${msg} — missing: ${needle}`);
const hasNot = (html, needle, msg) => ok(!html.includes(needle), `${msg} — unexpected: ${needle}`);

async function renderRoute(path) {
  goto(path);
  renderToString(<CurrencyProvider><App /></CurrencyProvider>);
  await flushLazy();
  return renderToString(<CurrencyProvider><App /></CurrencyProvider>);
}

async function main() {
  // ---- routing ------------------------------------------------------------
  eq(parseNavTarget('/japan-cars').page, 'japan-cars', '/japan-cars resolves to its own page');
  eq(hrefFor('japan-cars'), '/japan-cars', 'its href is the spelled-out path');
  eq(parseNavTarget('/inventory').page, 'inventory', 'the inventory route is untouched');
  eq(parseNavTarget('/left-hand-drive').page, 'lhd', 'the LHD route is untouched');
  eq(parseNavTarget('/machinery').page, 'machinery', 'the machinery route is untouched');
  eq(parseNavTarget('/japan-stock').page, 'inventory', 'the retired japan-stock link still lands on inventory');

  // ---- the catalogue: Japan imports in, showroom stock out ----------------
  // The live feed hydrates `cars` in production; here it is filled directly so
  // the render can be asserted without a network.
  cars.length = 0;
  cars.push(
    {
      id: 'jdk-1001', imported: true, stock_no: '1001', make: 'Toyota', model: 'Alphard 2.5SC',
      year: 2020, km: 49000, fuel: 'Petrol', body: 'MPV', tr: 'AT', st: 'RHD',
      price: 24500, price_usd: 24500, image: '/assets/ar7-mark-460.webp', images: ['/assets/ar7-mark-460.webp'],
      status: 'New Arrival', published: true
    },
    {
      id: 'jdk-1002', imported: true, stock_no: '1002', make: 'Nissan', model: 'X-Trail',
      year: 2021, km: 31000, fuel: 'Petrol', body: 'SUV', tr: 'AT', st: 'RHD',
      price: 19800, price_usd: 19800, image: '/assets/ar7-mark-460.webp', images: ['/assets/ar7-mark-460.webp'],
      status: 'New Arrival', published: true
    },
    {
      id: '3', stock_no: 'AR7-26003', make: 'Audi', model: 'R8 V10', year: 2021, km: 9000,
      fuel: 'Petrol', body: 'Supercar', tr: 'AT', st: 'RHD', price: 155000,
      image: '/assets/ar7-mark-460.webp', images: ['/assets/ar7-mark-460.webp'], published: true
    }
  );

  const japanDocument = await renderRoute('/japan-cars');
  // The shell (header nav, footer brands) sits around every page, so the page
  // assertions are made on the page's own markup — otherwise "Audi" in the
  // footer would look like showroom stock leaking into the Japan page.
  const pageStart = japanDocument.indexOf('class="inner-page"');
  ok(pageStart > 0, 'the Japan page rendered its own section');
  const japan = pageStart > 0 ? japanDocument.slice(pageStart) : japanDocument;
  has(japan, 'Japan <em>cars</em>', 'the hero headline names the page');
  has(japan, 'JAPAN CARS', 'the kicker names the page');
  has(japan, 'Toyota', 'a Japan-imported car renders');
  has(japan, 'Nissan', 'the second Japan-imported car renders');
  hasNot(japan, 'Audi', 'showroom stock is scoped out of the Japan page');
  hasNot(japan, 'R8', 'and none of its details leak either');
  has(japan, 'inv-toolbar', 'the inventory toolbar is what the page uses');
  has(japan, 'inv-facets', 'the inventory facets are what the page uses');
  hasNot(japan, 'inv-brand-pulse', 'the whole-catalogue brand strip is not shown as if it were Japan stock');
  has(japan, 'car-grid', 'cards use the inventory grid');

  // 2026-12-12 (owner: "the header of chinese cars and japan cars needs better
  // slideshow or slides of cars like on the all inventory page already exists").
  // The Japan page header used to carry no picture at all; it now runs the very
  // same stacked stage the inventory hero uses, fed from the Japan catalogue.
  has(japan, 'inv-stage', 'the Japan header runs the inventory slide show');
  has(japan, 'inv-slide', 'with car slides in it');
  has(japan, 'Previous car', 'and the stage arrows');
  ok(/inv-slide[\s\S]{0,600}(Toyota|Nissan)/.test(japan),
    'the slides are the Japan cars on this page, not showroom stock');
  ok(!/inv-slide[\s\S]{0,400}(R8|Audi)/.test(japan), 'no showroom car reaches the Japan stage');

  // The detail page stays the canonical /inventory/<ref> route: one car, one URL.
  const inner = readFileSync('src/inner-page.jsx', 'utf8');
  ok(inner.includes("const japanOnly = page === 'japan-cars';"),
    'the page is the inventory component scoped, not a second implementation');
  ok(inner.includes('const cars = japanOnly ? allCars.filter(isImportedCar) : allCars;'),
    'the scope is applied by shadowing the catalogue once, so no filter can forget it');
  ok(/const selected = \(page === 'inventory' \|\| japanOnly\) && vehicleId/.test(inner),
    'a car can be opened on the Japan page too');
  ok(/navigate\(`inventory\?car=\$\{carRef\(car\)\}`/.test(inner),
    'cards open the one canonical car page (/inventory/<ref>)');

  // ---- all inventory keeps everything, and points at the other catalogues --
  const inventory = await renderRoute('/inventory');
  const invStart = inventory.indexOf('class="inner-page"');
  const invPage = invStart > 0 ? inventory.slice(invStart) : inventory;
  has(invPage, 'Audi', 'the all-inventory page still shows showroom stock');
  has(invPage, 'Toyota', 'and the Japan-imported cars');
  has(invPage, 'inv-brand-pulse', 'its own brand strip is untouched');
  // The "everything we list" band loads its counts on the client, so it renders
  // nothing during SSR — which is exactly why the page must not depend on it.
  ok(inner.includes('<AlsoListedBand navigate={navigate}/>'),
    'the "everything we list" band is mounted on the all-inventory page');
  ok(inner.includes('ALSO LISTED ON THE WEBSITE'), 'and it says what it is');
  ok(/\?lhd=list/.test(inner) && /\?machinery=list/.test(inner),
    'the band counts the other two catalogues from their own endpoints');

  // ---- the page is reachable, and says nothing about the source -----------
  const header = readFileSync('src/site-header.jsx', 'utf8');
  ok(/\[CarFront, 'Japan cars', 'japan-cars', 'nav\.japanCars'\]/.test(header),
    'the Inventory menu links the Japan cars page');
  ok(!/goo-net|goonet|goo\.net/i.test(japan), 'the public page names no source');

  // ---- SEO: one title, one canonical, in the sitemap ----------------------
  const seo = readFileSync('src/seo.js', 'utf8');
  ok(seo.includes("'japan-cars':['Japan Cars for Export | AR7 Traders'"),
    'the page carries its own title and description');
  const sitemap = readFileSync('public/sitemap.xml', 'utf8');
  ok(sitemap.includes('<loc>https://ar7traders.com/japan-cars</loc>'), 'the page is in the sitemap');
  const vercel = readFileSync('vercel.json', 'utf8');
  ok(vercel.includes('|japan-cars|'), 'the SPA route is rewritten to index.html');

  console.log(`\njapan-cars-page: ${pass} passed, ${fail} failed`);
  if (fail) process.exitCode = 1;
}

main().catch(err => { console.error(err); process.exit(1); });
