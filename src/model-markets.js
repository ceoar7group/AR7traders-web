// Model × market landing pages — "Toyota Harrier for sale in Kenya".
//
// Audited gap (§4.3 item 9 of AUDIT-2026-12-12-QA-GROWTH.md): the site had one
// page per brand and one per model, and one page per destination, but not the
// page a buyer actually types: a MODEL in a MARKET. BE FORWARD ranks for exactly
// that shape, and it is the only honest way to answer it — the answer depends on
// what is in stock *now*, in that model, and which port we would ship it to.
//
// Two rules decide everything here:
//
//   1. THE GATE. A model×market page exists only when that model has at least
//      MODEL_MARKET_MIN_CARS published cars. A thin page ("2 Toyota Harriers for
//      sale in Zambia") is worse than no page: it competes with the model page
//      for the same query and loses. The gate is computed from the same rows the
//      catalogue renders, so a page can never advertise stock the site would
//      refuse to show.
//
//   2. THE FACTS ARE THE SITE'S OWN. The port, the transit window and the
//      document pack come from src/destinations.js — the module the market guide
//      and the SEO layer already read — so a model×market page, its
//      /destinations/<country> guide and its structured data cannot disagree.
//      Transit stays a planning estimate and no duty rate is ever quoted
//      (CLAIMS-POLICY.md: that is the buyer's own customs authority's number).
//
// Kept dependency-light and browser-safe: the router, the SPA page, the sitemap
// and the crawler renderer all import it.
import { DEST } from './destinations.js';
import { slugify, carLandingPath } from './sitemap-helpers.js';

/** How many cars a model needs before a page for it exists at all. */
export const MODEL_MARKET_MIN_CARS = 3;

/** How many markets a model gets pages for — the site's own priority order. */
export const MODEL_MARKET_LIMIT = 8;

/** How many model×market pages the site will ever publish at once. */
export const MODEL_MARKET_PAGE_LIMIT = 40;

/** The markets we build pages for, in the order src/destinations.js ranks them. */
export function topMarkets(limit = MODEL_MARKET_LIMIT) {
  const n = Math.max(1, Math.floor(Number(limit) || MODEL_MARKET_LIMIT));
  return DEST.slice(0, n).map(d => ({
    country: d[0],
    slug: slugify(d[0]),
    port: d[1],
    transit: d[2]
  }));
}

/** One market by its URL slug (`united-kingdom`), or null. */
export function marketBySlug(slug) {
  const key = slugify(slug);
  if (!key) return null;
  return topMarkets(MODEL_MARKET_LIMIT)
    .concat(DEST.slice(MODEL_MARKET_LIMIT).map(d => ({ country: d[0], slug: slugify(d[0]), port: d[1], transit: d[2] })))
    .find(m => m.slug === key) || null;
}

/** A car we would actually show: published, not sold, not parked. */
export function isSellableCar(car) {
  if (!car || car.published === false) return false;
  const status = String(car.status ?? '').toLowerCase();
  if (!status) return true;
  return !/(sold|reserved|unavailable|delisted|archived|withdrawn)/.test(status);
}

/**
 * The cars of one make+model family. The model matches exactly or as a prefix
 * (`harrier` matches `Harrier`, `Harrier Premium`), which is the same rule the
 * crawler-rendered model page uses — one definition of "this model".
 */
export function carsForModel(cars, make, model) {
  const makeSlug = slugify(make);
  const modelSlug = slugify(model);
  if (!makeSlug) return [];
  return (Array.isArray(cars) ? cars : []).filter(c => {
    if (!isSellableCar(c)) return false;
    if (slugify(c.make) !== makeSlug) return false;
    if (!modelSlug) return true;
    const m = slugify(c.model);
    return m === modelSlug || m.startsWith(modelSlug + '-');
  });
}

/** `/cars/toyota/harrier/kenya` — the single definition of this page's URL. */
export function modelMarketPath(make, model, country) {
  const market = typeof country === 'string' && DEST.some(d => slugify(d[0]) === slugify(country))
    ? country
    : null;
  return carLandingPath(make, model, market);
}

/**
 * Everything one model×market page needs to render, plus whether it may exist.
 *
 * `eligible` is the gate, and it is deliberately about the MODEL, not the
 * market: if three Harriers are in stock, the page for each of the eight markets
 * is a real page (the shipping facts differ, the stock does not). Under three,
 * every market page for that model is refused — including the one someone may
 * have bookmarked.
 */
export function modelMarketPage({ cars = [], make, model, country, min = MODEL_MARKET_MIN_CARS } = {}) {
  const market = marketBySlug(country);
  const threshold = Math.max(1, Math.floor(Number(min) || MODEL_MARKET_MIN_CARS));
  const stock = carsForModel(cars, make, model);
  const makeName = stock[0]?.make || titleFrom(make);
  const modelName = stock[0]?.model || titleFrom(model);
  if (!market) return { eligible: false, reason: 'unknown market', count: stock.length, market: null, cars: [], path: null, make: makeName, model: modelName };
  return {
    eligible: stock.length >= threshold,
    reason: stock.length >= threshold ? null : `only ${stock.length} in stock — a page needs ${threshold}`,
    count: stock.length,
    threshold,
    market,
    cars: stock,
    make: makeName,
    model: modelName,
    path: modelMarketPath(makeName, modelName, market.country)
  };
}

/** The copy a model×market page renders and a crawler is served. */
export function modelMarketCopy({ make, model, country, count = 0, port = '', transit = '' } = {}) {
  const subject = [make, model].filter(Boolean).join(' ').trim() || 'Used cars';
  const where = country || '';
  const n = Number(count) > 0 ? Number(count) : 0;
  return {
    kicker: `JAPAN → ${String(where).toUpperCase()}${port ? ` · ${port}` : ''}`,
    h1: `${subject} for sale in ${where}`,
    // The count is the reason the page exists; never print "0 … in stock".
    lede: n
      ? `${n} ${subject} ${n === 1 ? 'car' : 'cars'} in stock in Japan now, export-ready to ${where}${port ? ` through ${port}` : ''}. Every price on this page is an indicative FOB figure, confirmed by a written quotation.`
      : `We source ${subject} in Japan and ship to ${where}. Tell us the year, grade and budget and the Japan desk quotes what is actually available.`,
    facts: [
      ['Port of discharge', port || 'quoted per booking'],
      ['Planning transit', transit ? `${transit} — estimate; schedules and transshipment vary` : 'quoted per sailing'],
      ['Loading ports in Japan', 'Yokohama · Nagoya · Osaka · Kobe'],
      ['Price basis', 'Indicative FOB; CIF and port charges quoted in writing']
    ],
    title: `${subject} for sale in ${where} — FOB prices, ${port || 'export'} shipping | AR7 Traders`,
    description: n
      ? `${n} ${subject} ${n === 1 ? 'car' : 'cars'} in stock for export to ${where}${port ? ` (${port})` : ''}. Inspected in Japan, documented for your customs agent, FOB prices shown and CIF quoted in writing.`
      : `${subject} sourced in Japan for buyers in ${where}. Inspection, export certificate and shipping arranged by AR7 Traders.`
  };
}

/** Title-case a URL slug for display when no live row spells it. */
function titleFrom(slug) {
  return String(slug || '')
    .split('-')
    .filter(Boolean)
    .map(w => w ? w[0].toUpperCase() + w.slice(1) : w)
    .join(' ');
}

/**
 * Every model×market page the catalogue justifies right now.
 *
 * Ordered by stock count (the models people actually buy first), capped at
 * MODEL_MARKET_PAGE_LIMIT so the sitemap stays a list of pages we stand behind
 * rather than a crawl budget. Each entry carries its own count, so the caller
 * can say "3 available" on the link it renders.
 */
export function modelMarketPages(cars, {
  markets = topMarkets(),
  min = MODEL_MARKET_MIN_CARS,
  limit = MODEL_MARKET_PAGE_LIMIT
} = {}) {
  const threshold = Math.max(1, Math.floor(Number(min) || MODEL_MARKET_MIN_CARS));
  const groups = new Map();
  for (const car of Array.isArray(cars) ? cars : []) {
    if (!isSellableCar(car)) continue;
    const make = String(car.make || '').trim();
    const model = String(car.model || '').trim();
    if (!slugify(make) || !slugify(model)) continue;
    const key = slugify(make) + '/' + slugify(model);
    const entry = groups.get(key) || { make, model, count: 0 };
    entry.count += 1;
    groups.set(key, entry);
  }
  const eligible = [...groups.values()]
    .filter(g => g.count >= threshold)
    .sort((a, b) => b.count - a.count || a.make.localeCompare(b.make) || a.model.localeCompare(b.model));

  const pages = [];
  for (const group of eligible) {
    for (const market of markets) {
      if (pages.length >= Math.max(1, limit)) return pages;
      pages.push({
        make: group.make,
        model: group.model,
        count: group.count,
        country: market.country,
        marketSlug: market.slug,
        port: market.port,
        transit: market.transit,
        path: modelMarketPath(group.make, group.model, market.country)
      });
    }
  }
  return pages;
}

/** The sibling market pages for one model: everything except `current`. */
export function siblingMarkets(cars, { make, model, country, min = MODEL_MARKET_MIN_CARS, markets = topMarkets() } = {}) {
  const page = modelMarketPage({ cars, make, model, country, min });
  if (!page.eligible) return [];
  const current = slugify(country);
  return markets
    .filter(m => m.slug !== current)
    .map(m => ({ ...m, path: modelMarketPath(page.make, page.model, m.country) }));
}

export default { MODEL_MARKET_MIN_CARS, MODEL_MARKET_LIMIT, topMarkets, modelMarketPage, modelMarketPages, modelMarketPath, modelMarketCopy, siblingMarkets, carsForModel };
