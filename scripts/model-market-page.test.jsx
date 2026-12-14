// "Toyota Harrier for sale in Kenya" — the model-in-a-market page as a visitor
// sees it, rendered through the real App.
//
// The unit test (scripts/model-markets.test.mjs) pins the gate, the copy and the
// canonical. This one pins the PAGE: that /cars/toyota/harrier/kenya actually
// renders the market band with the port, the transit estimate and the sibling
// markets, that the model page points at its markets (so they are not orphans),
// and that a model under the gate says it is being sourced instead of showing a
// near-empty page. AUDIT-2026-12-12-QA-GROWTH.md §4.3 item 9.
import './browser-stubs.mjs';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { goto, flushLazy } from './browser-stubs.mjs';
import { App, cars } from '../src/main.jsx';
import { CurrencyProvider } from '../src/currency.jsx';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.error('FAIL: ' + msg); } };
const has = (html, needle, msg) => ok(html.includes(needle), `${msg} — missing: ${needle}`);
const hasNot = (html, needle, msg) => ok(!html.includes(needle), `${msg} — unexpected: ${needle}`);

async function renderRoute(path) {
  goto(path);
  renderToString(<CurrencyProvider><App /></CurrencyProvider>);
  await flushLazy();
  return renderToString(<CurrencyProvider><App /></CurrencyProvider>);
}

const car = (i, make, model, extra = {}) => ({
  id: `mk-${make}-${i}`, stock_no: `MK${i}`, make, model,
  year: 2019, km: 60000, fuel: 'Petrol', body: 'SUV', tr: 'AT', st: 'RHD',
  price: 20000, price_usd: 20000,
  image: '/assets/ar7-mark-460.webp', images: ['/assets/ar7-mark-460.webp'],
  status: 'In Stock', published: true, ...extra
});

async function main() {
  // ---- a model over the gate: four Harriers, two Hiace ---------------------
  cars.length = 0;
  cars.push(
    car(1, 'Toyota', 'Harrier'), car(2, 'Toyota', 'Harrier'),
    car(3, 'Toyota', 'Harrier'), car(4, 'Toyota', 'Harrier'),
    car(5, 'Toyota', 'Hiace'), car(6, 'Toyota', 'Hiace')
  );

  const marketDoc = await renderRoute('/cars/toyota/harrier/kenya');
  const start = marketDoc.indexOf('class="inner-page"');
  ok(start > 0, 'the market page rendered its own section');
  const page = start > 0 ? marketDoc.slice(start) : marketDoc;

  // The heading a buyer searched for, not the model page's generic one. The
  // site's landing heads break the line before the promise (the model page does
  // the same), so the words are checked with the markup removed — a `<br>` must
  // not glue "Harrier" and "for" together as "Harrierfor" when read out.
  const text = html => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  ok(text(page).includes('Toyota Harrier for sale in Kenya'),
    'the H1 reads "Toyota Harrier for sale in Kenya"');
  has(page, 'landing-market', 'the market band renders');
  // Facts that are true and useful: the real port, an honest transit window.
  has(page, 'Mombasa', 'the band names the real port of discharge');
  ok(/day/i.test(page), 'the band gives the planning transit window');
  ok(/estimate/i.test(page), 'and says the transit is an estimate, never a promise');
  has(page, 'destinations/kenya', 'it links to the Kenya guide');
  has(page, 'harrier/united-kingdom', 'and to the same model in the other markets');
  // The claim floor: no duty/tax figure is invented here.
  ok(!/duty rate|tax rate/i.test(page), 'no duty or tax rate is quoted');
  has(page, '4', 'the real count is shown');

  // ---- the model page points at its markets (no sitemap-only orphans) ------
  const modelDoc = await renderRoute('/cars/toyota/harrier');
  const mStart = modelDoc.indexOf('class="inner-page"');
  const modelPage = mStart > 0 ? modelDoc.slice(mStart) : modelDoc;
  has(modelPage, 'landing-market-nav', 'the model page offers its markets');
  has(modelPage, 'Ship this model to', 'with a plain label');
  has(modelPage, 'harrier/kenya', 'including Kenya');
  has(modelPage, 'harrier/pakistan', 'and the other markets it ships to');

  // ---- a model under the gate: no band promising what we do not have ------
  const thinDoc = await renderRoute('/cars/toyota/hiace/kenya');
  const tStart = thinDoc.indexOf('class="inner-page"');
  const thinPage = tStart > 0 ? thinDoc.slice(tStart) : thinDoc;
  ok(/We are sourcing this model now/i.test(thinPage), 'the thin page says the model is being sourced');
  hasNot(thinPage, 'for sale in Kenya', 'and never claims a market page it cannot fill');
  hasNot(thinPage, 'Hiace export to Kenya', 'nor presents itself as an export page');
  has(thinPage, 'landing-market', 'the facts band still answers the shipping question');
  hasNot(thinPage, 'landing-market-others', 'but offers no sibling markets, because there are none');
  hasNot(thinPage, 'landing-market-nav', 'the thin model does not advertise markets either');

  console.log(`\nmodel-market-page: ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(1); });
