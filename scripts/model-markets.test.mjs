#!/usr/bin/env node
// Model × market landing pages — "Toyota Harrier for sale in Kenya".
//
// AUDIT-2026-12-12-QA-GROWTH.md §4.3 item 9, the highest-ceiling SEO item left:
// the site had /cars/toyota, /cars/toyota/harrier and /destinations/kenya, but
// not the page a buyer actually types — a MODEL in a MARKET. The gate is the
// whole point of the item ("gate it on having ≥3 cars so it is never a thin
// page"), so this file pins the gate everywhere it is enforced:
//
//   1. src/model-markets.js — the one definition of the page, its count, its
//      copy and its URL.
//   2. The sitemap — a model under the gate is never advertised, a model over
//      it is advertised once per market, and it stops being advertised when the
//      stock goes.
//   3. The crawler renderer — a gated page is indexable with a market H1 and a
//      self-canonical; an under-gate page is noindex and canonicalises to the
//      model page, so it cannot compete with it.
//   4. The router and the SEO head — the same gate, so what is rendered, what
//      is canonical and what is advertised cannot disagree.
import {
  MODEL_MARKET_MIN_CARS, MODEL_MARKET_LIMIT, MODEL_MARKET_PAGE_LIMIT,
  topMarkets, marketBySlug, isSellableCar, carsForModel,
  modelMarketPath, modelMarketPage, modelMarketPages, modelMarketCopy, siblingMarkets
} from '../src/model-markets.js';
import { carLandingPath } from '../src/sitemap-helpers.js';
import { buildVehicleXml } from '../api/site-content.js';
import { buildCarsLandingHeadHtml } from '../api/_crawler-render.js';
import { carsLandingSeo } from '../src/seo.js';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.error('FAIL: ' + msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const deep = (a, b, msg) => eq(JSON.stringify(a), JSON.stringify(b), msg);

// A catalogue with one model over the gate, one under it, one with a model
// family spelled two ways, plus the rows a page must never count.
const car = (make, model, extra = {}) => ({ make, model, year: 2019, price: '$20,000', status: 'In Stock', published: true, ...extra });
const CARS = [
  car('Toyota', 'Harrier'), car('Toyota', 'Harrier'), car('Toyota', 'Harrier'),
  car('Toyota', 'Harrier Premium'),            // same family, prefix match
  car('Toyota', 'Hiace'), car('Toyota', 'Hiace'), // under the gate
  car('Nissan', 'X-Trail'), car('Nissan', 'X-Trail'), car('Nissan', 'X-Trail'), car('Nissan', 'X-Trail'),
  car('Toyota', 'Harrier', { published: false }),  // hidden: never counted
  car('Toyota', 'Harrier', { status: 'Sold' }),    // not sellable: never counted
  car('Toyota', 'Harrier', { status: 'Reserved' })
];

// ---------------------------------------------------------------- 1. the gate
eq(MODEL_MARKET_MIN_CARS, 3, 'the gate is three cars — the audit’s own number');
eq(MODEL_MARKET_LIMIT, 8, 'and eight markets, the audit’s other number');
eq(topMarkets().length, 8, 'the top eight markets are offered');
deep(topMarkets().map(m => m.country), ['Pakistan', 'UAE', 'Kenya', 'United Kingdom', 'New Zealand', 'Tanzania', 'Australia', 'USA'],
  'in the site’s own priority order (src/destinations.js), not invented');
eq(topMarkets()[2].port, 'Mombasa', 'each market keeps its real port');
ok(/days/.test(topMarkets()[2].transit), 'and its planning transit window');

eq(marketBySlug('united-kingdom')?.country, 'United Kingdom', 'a market resolves from its URL slug');
eq(marketBySlug('not-a-country'), null, 'an unknown market resolves to nothing, never to DEST[0]');
eq(marketBySlug('')?.country, undefined, 'and an empty slug resolves to nothing');

ok(isSellableCar(car('Toyota', 'Harrier')), 'a published car in stock is sellable');
ok(!isSellableCar({ make: 'Toyota', published: false }), 'an unpublished car is not');
ok(!isSellableCar({ make: 'Toyota', status: 'Sold' }), 'a sold car is not');
ok(!isSellableCar({ make: 'Toyota', status: 'Reserved' }), 'nor a reserved one');
ok(isSellableCar({ make: 'Toyota' }), 'a car with no status is assumed sellable — the catalogue shows it');

eq(carsForModel(CARS, 'Toyota', 'Harrier').length, 4, 'the model family counts every matching published car');
eq(carsForModel(CARS, 'toyota', 'harrier premium').length, 1, 'and matches a longer model name too');
eq(carsForModel(CARS, 'Toyota', 'Hiace').length, 2, 'the under-gate model has two');

eq(modelMarketPath('Toyota', 'Harrier', 'Kenya'), '/cars/toyota/harrier/kenya', 'the page URL');
eq(carLandingPath('Toyota', 'Harrier', 'Kenya'), '/cars/toyota/harrier/kenya', 'built by the one shared path helper');
eq(carLandingPath('Toyota', 'Harrier'), '/cars/toyota/harrier', 'and the model page is unchanged');
eq(modelMarketPath('Toyota', 'Harrier', 'Atlantis'), '/cars/toyota/harrier', 'an unknown market never becomes a URL');

const live = modelMarketPage({ cars: CARS, make: 'Toyota', model: 'Harrier', country: 'kenya' });
ok(live.eligible, 'a model with four cars passes the gate');
eq(live.count, 4, 'the page states its own count');
eq(live.market.port, 'Mombasa', 'with the market’s port');
eq(live.path, '/cars/toyota/harrier/kenya', 'and its canonical path');

const thin = modelMarketPage({ cars: CARS, make: 'Toyota', model: 'Hiace', country: 'kenya' });
ok(!thin.eligible, 'a model with two cars does not get a page');
ok(/only 2 in stock/.test(thin.reason || ''), `and says why (“${thin.reason}”)`);
eq(thin.path, '/cars/toyota/hiace/kenya', 'the URL still resolves — a bookmark must not dead-end');

const unknown = modelMarketPage({ cars: CARS, make: 'Toyota', model: 'Harrier', country: 'atlantis' });
ok(!unknown.eligible && unknown.reason === 'unknown market', 'an unknown market is refused before any count');

// ---------------------------------------------------------------- 2. the pages
const pages = modelMarketPages(CARS);
eq(pages.length, 16, 'two models over the gate × eight markets');
ok(pages.every(p => p.count >= MODEL_MARKET_MIN_CARS), 'every advertised page clears the gate');
ok(!pages.some(p => /hiace/i.test(p.path)), 'the under-gate model is not advertised at all');
deep([...new Set(pages.map(p => p.make + ' ' + p.model))].sort(), ['Nissan X-Trail', 'Toyota Harrier'],
  'exactly the models that have the stock');
eq(modelMarketPages(CARS, { limit: 5 }).length, 5, 'the page limit caps what one build may emit');
ok(MODEL_MARKET_PAGE_LIMIT >= 8 && MODEL_MARKET_PAGE_LIMIT <= 100, 'and the cap is a sane number');

const gone = modelMarketPages(CARS.filter(c => !(c.make === 'Nissan')));
ok(!gone.some(p => /x-trail/.test(p.path)), 'when a model sells down, its market pages stop being advertised');

// ---------------------------------------------------------------- 3. the copy
const copy = modelMarketCopy({ make: 'Toyota', model: 'Harrier', country: 'Kenya', count: 4, port: 'Mombasa', transit: '24–30 days' });
eq(copy.h1, 'Toyota Harrier for sale in Kenya', 'the H1 is the query a buyer types');
ok(/^Toyota Harrier for sale in Kenya — /.test(copy.title), `the title leads with it (“${copy.title}”)`);
ok(/Mombasa/.test(copy.title), 'and names the port');
ok(/4 Toyota Harrier cars in stock/.test(copy.lede), `the lede states the real count (“${copy.lede}”)`);
ok(/estimate/.test(copy.facts.find(([k]) => /transit/i.test(k))[1]), 'transit is an estimate, as CLAIMS-POLICY requires');
ok(!/\b(duty|tax)\s*(rate|of|is)\s*\d/i.test(JSON.stringify(copy)), 'no duty rate is ever quoted');
ok(/written quotation|quoted in writing/i.test(copy.lede), 'and the price basis is FOB-until-quoted');

const zero = modelMarketCopy({ make: 'Toyota', model: 'Harrier', country: 'Kenya', count: 0, port: 'Mombasa', transit: '24–30 days' });
ok(!/0 Toyota/.test(zero.lede), 'a page never prints "0 cars in stock"');
ok(/We source Toyota Harrier/.test(zero.lede), 'it says what we do instead');

const siblings = siblingMarkets(CARS, { make: 'Toyota', model: 'Harrier', country: 'Kenya' });
eq(siblings.length, MODEL_MARKET_LIMIT - 1, 'the other seven markets are offered');
ok(!siblings.some(m => m.country === 'Kenya'), 'never the one you are on');
ok(siblings.every(m => m.path.startsWith('/cars/toyota/harrier/')), 'each links to the model in that market');
eq(siblingMarkets(CARS, { make: 'Toyota', model: 'Hiace', country: 'Kenya' }).length, 0,
  'an under-gate model offers no market links either');

// ---------------------------------------------------------------- 4. the sitemap
const row = (no, make, model) => ({ stock_no: no, make, model, year: 2019, price: '$20,000', status: 'In Stock', published: true, updated_at: '2026-12-10T00:00:00Z' });
const xml = buildVehicleXml([
  row('A1', 'Toyota', 'Harrier'), row('A2', 'Toyota', 'Harrier'), row('A3', 'Toyota', 'Harrier'),
  row('B1', 'Toyota', 'Hiace'), row('B2', 'Toyota', 'Hiace')
], []);
const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace(/^https?:\/\/[^/]+/, ''));
const marketLocs = locs.filter(l => l.startsWith('/cars/') && l.split('/').length === 5);
eq(marketLocs.length, 8, 'one entry per market for the model that clears the gate');
ok(marketLocs.every(l => l.startsWith('/cars/toyota/harrier/')), 'and no entry for the model that does not');
ok(locs.includes('/cars/toyota/harrier'), 'the model page itself is still listed');
ok(!marketLocs.some(l => /hiace/.test(l)), 'the two-car model is never advertised');
ok(/<lastmod>2026-12-10<\/lastmod>/.test(xml), 'entries carry the newest listing date, never an invented one');

// ---------------------------------------------------------------- 5. the crawler
const stock = n => [...Array(n)].map((_, i) => ({ id: i, stock_no: 'S' + i, make: 'Toyota', model: 'Harrier', year: 2018 + i, price: '$20,000', published: true, status: 'In Stock' }));
const head = html => {
  const g = re => (html.match(re) || [])[1] || '';
  return {
    robots: g(/name="robots" content="([^"]+)"/),
    canonical: g(/rel="canonical" href="([^"]+)"/).replace(/^https?:\/\/[^/]+/, ''),
    h1: g(/<h1[^>]*>([^<]+)/).trim(),
    title: g(/<title>([^<]+)/)
  };
};
const gated = head(buildCarsLandingHeadHtml(stock(4), { make: 'toyota', model: 'harrier', market: 'kenya', full: true }));
eq(gated.robots, 'index,follow', 'a gated page is indexable');
eq(gated.canonical, '/cars/toyota/harrier/kenya', 'and canonicalises to itself');
eq(gated.h1, 'Toyota Harrier for sale in Kenya', 'with the market H1');
ok(/Kenya/.test(gated.title), 'and the market title');

const thinHead = head(buildCarsLandingHeadHtml(stock(2), { make: 'toyota', model: 'harrier', market: 'kenya', full: true }));
eq(thinHead.robots, 'noindex,follow', 'an under-gate page is noindex');
eq(thinHead.canonical, '/cars/toyota/harrier', 'and consolidates to the model page');
ok(!/for sale in Kenya/.test(thinHead.h1), 'so it never presents itself as a thin market page');

const modelHead = head(buildCarsLandingHeadHtml(stock(4), { make: 'toyota', model: 'harrier', full: true }));
eq(modelHead.canonical, '/cars/toyota/harrier', 'the model page is unchanged by any of this');
eq(modelHead.robots, 'index,follow', 'and still indexable');

const gatedHtml = buildCarsLandingHeadHtml(stock(4), { make: 'toyota', model: 'harrier', market: 'kenya', full: true });
ok(/Mombasa/.test(gatedHtml), 'the page states the real port');
ok(/estimate/.test(gatedHtml), 'and that transit is an estimate');
ok(/destinations\/kenya/.test(gatedHtml), 'and links to the market guide');
ok(/harrier\/united-kingdom/.test(gatedHtml), 'and to the same model in the other markets');
ok(!/duty rate/i.test(gatedHtml), 'never quoting a duty rate');

const thinHtml = buildCarsLandingHeadHtml(stock(2), { make: 'toyota', model: 'harrier', market: 'kenya', full: true });
ok(/being sourced now|fewer than 3 are in stock/.test(thinHtml), 'the thin URL says the model is being sourced');

// ---------------------------------------------------------------- 6. the head
const seoLive = carsLandingSeo('Toyota', 'Harrier', 4, 'kenya');
eq(seoLive.canonicalPath, '/cars/toyota/harrier/kenya', 'the SEO head canonicals to the market page when the gate passes');
eq(seoLive.h1, 'Toyota Harrier for sale in Kenya', 'and uses the market H1');
const seoThin = carsLandingSeo('Toyota', 'Harrier', 2, 'kenya');
eq(seoThin.canonicalPath, '/cars/toyota/harrier', 'and to the model page when it does not');
ok(!/for sale in Kenya/.test(seoThin.h1), 'with the model page’s own heading');
const seoModel = carsLandingSeo('Toyota', 'Harrier', 4, null);
eq(seoModel.canonicalPath, '/cars/toyota/harrier', 'the model page is untouched');
eq(carsLandingSeo('Toyota', 'Harrier', 4, 'atlantis').canonicalPath, '/cars/toyota/harrier',
  'an unknown market never invents a canonical');

console.log(`\nmodel-markets: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
