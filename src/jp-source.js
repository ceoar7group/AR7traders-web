// Japanese used-car sources — the registry that lets the importer change source
// without changing anything else.
//
// WHY THIS EXISTS (owner, 2026-11-25): goo-net Exchange answers Vercel's
// datacenter IPs with a bot-gate stub, so every crawl needs a reader relay. When
// that relay's balance ran out the importer stopped dead. A car business cannot
// depend on one walled catalogue plus one paid proxy, so the crawl step became
// pluggable: the band, the price walk, the quality gate, the value pass and the
// promotion rules are shared, and only "which URL do I read, and how do I parse
// it" lives in an adapter.
//
// Sources are checked before they are added — several well-known names are
// unusable from a serverless function and must NOT be added on reputation:
//   • carused.jp   → reCAPTCHA interstitial (verified 2026-11-25)
//   • exportfrom.jp → luxury/exotic only (Ferrari, Lamborghini: $200k+), wrong
//                     market for a cheap-stock policy
//   • beforward.jp → older markup, heavier pages; kept as a candidate, not wired
// SBT Japan (sbtjapan.com) is wired: server-rendered cards, a stock id per car,
// its own price bands, and a plain detail page. Verified live 2026-11-25.
import {
  EXCHANGE_BASE, DEFAULT_SEARCH_URL, SEARCH_BANDS, normalizeSearchBand,
  translateSearchUrl, parseListingPage, parseDetailPage, detailUrlFor
} from '../scripts/goonet-core.mjs';

/** Canonical source keys for the Japan dealer stock desk. */
export const JP_SOURCES = {
  goonet: {
    key: 'goonet',
    label: 'Goo-net Exchange (needs a reader relay)',
    origin: EXCHANGE_BASE,
    // goo-net's own price shelves, in JPY (see SEARCH_BANDS).
    bandUrl: band => SEARCH_BANDS[normalizeSearchBand(band)]?.url || DEFAULT_SEARCH_URL,
    customUrl: saved => translateSearchUrl(saved) || DEFAULT_SEARCH_URL,
    paged: true
  },
  sbtjapan: {
    key: 'sbtjapan',
    label: 'SBT Japan (reads directly — no relay needed)',
    origin: 'https://www.sbtjapan.com',
    // SBT's own price shelves, in USD. The cheapest shelf is the default, the
    // same policy as the JPY bands: walk the cheap end low → high.
    bands: {
      cheap: '/used-cars/cars-under-6000',
      value: '/used-cars/cars-under-10000',
      mid: '/used-cars/cars-under-20000'
    },
    bandUrl: band => {
      const key = normalizeSearchBand(band);
      const path = JP_SOURCES.sbtjapan.bands[key] || JP_SOURCES.sbtjapan.bands.cheap;
      return JP_SOURCES.sbtjapan.origin + path;
    },
    customUrl: saved => {
      const raw = String(saved || '').trim();
      if (/^https?:\/\/(www\.)?sbtjapan\.com\//i.test(raw)) return raw;
      return JP_SOURCES.sbtjapan.bandUrl('cheap');
    },
    paged: true
  }
};

export const DEFAULT_JP_SOURCE = 'goonet';

/** Which source a stored setting means (unknown → goo-net, the historical one). */
export function normalizeJpSource(key) {
  const k = String(key || '').trim().toLowerCase();
  return JP_SOURCES[k] ? k : DEFAULT_JP_SOURCE;
}

/** True when this source can be read without a reader relay. */
export function sourceNeedsRelay(key) {
  return normalizeJpSource(key) === 'goonet';
}

/** The listing URL for a page of a source's crawl. */
export function jpListingUrl({ source = DEFAULT_JP_SOURCE, page = 1, band = 'cheap', customUrl = null } = {}) {
  const key = normalizeJpSource(source);
  const spec = JP_SOURCES[key];
  const base = customUrl && normalizeSearchBand(band) === 'custom'
    ? spec.customUrl(customUrl)
    : spec.bandUrl(band);
  const n = Math.max(1, Math.floor(Number(page) || 1));
  if (n === 1) return base;
  return base + (base.includes('?') ? '&' : '?') + 'page=' + n;
}

// ---------------------------------------------------------------------------
// SBT Japan parsing
// ---------------------------------------------------------------------------
const SBT_STOCK_ID = /\/(?:used-cars\/[^/]+\/[^/]+|vehicle)\/([A-Za-z0-9-]{4,})\/?(?:[?#]|$)/;

/** Stock id for an SBT detail URL (AY5871), or null. */
export function sbtStockId(url) {
  const m = String(url || '').match(SBT_STOCK_ID);
  return m ? m[1] : null;
}

const stripTags = html => String(html || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/\s+/g, ' ')
  .trim();

/** "2015/10 TOYOTA VITZ F" → {year, month, make, model, grade}. */
export function parseSbtTitle(title) {
  const text = stripTags(title).replace(/\s+/g, ' ').trim();
  const m = text.match(/^(\d{4})\/(\d{1,2})\s+(.+)$/);
  const year = m ? Number(m[1]) : (text.match(/\b(19[5-9]\d|20[0-4]\d)\b/) || [])[1];
  const rest = (m ? m[3] : text).trim();
  const words = rest.split(/\s+/).filter(Boolean);
  const make = (words[0] || '').replace(/[^A-Za-z&.-]/g, '');
  // The model is everything up to the grade; SBT prints the model in capitals
  // and appends a free-text grade ("F", "HYBRID Z", "1.5 RS"). Keeping the whole
  // remainder as the model is the honest read: splitting on a guessed grade
  // would be inventing structure the page does not have.
  const model = words.slice(1).join(' ');
  return {
    year: year ? Number(year) : null,
    month: m ? Number(m[2]) : null,
    make: make || null,
    model: model || null,
    grade: null
  };
}

/** Card price in USD ("$3,180" → 3180). */
export function parseSbtPrice(text) {
  const m = String(text || '').match(/(?:US\s*\$|\$)\s*([\d,]+(?:\.\d{1,2})?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** Mileage in km ("55,000km" → 55000). */
export function parseSbtKm(text) {
  const m = String(text || '').match(/([\d,]+)\s*km\b/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/** Every distinct car photo for one stock id, in page order. */
export function sbtPhotos(html, stockId) {
  const out = [];
  const seen = new Set();
  // Full path, not a fragment: the photo URL is
  // https://img.sbtjapan.com/img/carphoto/AY5871/normal/f.jpg?v=… — dropping
  // "/img/…/f.jpg" and keeping only the host produced a broken <img> for every
  // car, which the quality gate would then reject as "no usable photos".
  const re = /(?:https?:\/\/[^"'()\s]+)?\/img\/carphoto\/([^/"'()\s]+)\/([^/"'()\s]+)\/([^"'()\s?#]+)/gi;
  for (const m of String(html || '').matchAll(re)) {
    if (stockId && m[1].toUpperCase() !== String(stockId).toUpperCase()) continue;
    // "repair/280.jpg" is the auction/repair sheet and "sbtcs/inspect_en.jpg"
    // the inspection form: documents, not photos of the car.
    if (/^(normal|thumb\d*|large|small|main)$/i.test(m[2]) === false && /^(repair|sbtcs|doc|docs)$/i.test(m[2])) continue;
    if (/^(no|none|blank|dummy|inspect)/i.test(m[3])) continue;
    const path = '/img/carphoto/' + m[1] + '/' + m[2] + '/' + m[3];
    if (seen.has(path)) continue;
    seen.add(path);
    out.push('https://img.sbtjapan.com' + path);
  }
  return out;
}

/**
 * Parse an SBT listing page into the goo-net card shape the rest of the
 * importer already speaks: `goonet_id`, `stock_no`, `url`, `make`, `model`,
 * `year`, `price`, `price_usd`, `images`, `km`. Downstream code (band filter,
 * value pass, quality gate, promotion) then needs no special case at all.
 */
export function parseSbtListing(html, { baseUrl = 'https://www.sbtjapan.com/used-cars/' } = {}) {
  const source = String(html || '');
  // Cards begin at each detail link; a card's own slice ends at the next one.
  const hits = [];
  for (const m of source.matchAll(/<a\b[^>]*\bhref=["']([^"']*\/used-cars\/[^"']+\/[A-Za-z0-9-]{4,}\/?(?:[?#][^"']*)?)["']/gi)) {
    let abs;
    try { abs = new URL(m[1], baseUrl); } catch { continue; }
    if (!/(^|\.)sbtjapan\.com$/i.test(abs.hostname)) continue;
    const id = sbtStockId(abs.pathname);
    if (!id) continue;
    const url = abs.origin + abs.pathname;
    if (hits.some(h => h.id === id)) continue;
    hits.push({ id, url, index: m.index ?? 0 });
  }
  const cards = [];
  for (let i = 0; i < hits.length; i++) {
    const { id, url, index } = hits[i];
    const end = i + 1 < hits.length ? hits[i + 1].index : Math.min(source.length, index + 9000);
    const slice = source.slice(index, end);
    const text = stripTags(slice);
    // The headline is the anchor text that starts with "YYYY/MM MAKE MODEL".
    const titleMatch = slice.match(/>\s*((?:19|20)\d{2}\/\d{1,2}[^<]{2,80})\s*</);
    const title = titleMatch ? titleMatch[1] : '';
    const parsed = parseSbtTitle(title || text.slice(0, 120));
    const priceUsd = parseSbtPrice(text);
    const km = parseSbtKm(text);
    if (!parsed.make || priceUsd === null) continue; // a facet link, not a car
    const photos = sbtPhotos(slice, id);
    cards.push({
      source: 'sbtjapan',
      goonet_id: id,
      stock_no: id,
      url,
      make: parsed.make,
      model: parsed.model,
      year: parsed.year,
      km,
      price: '$' + priceUsd.toLocaleString(),
      price_usd: priceUsd,
      images: photos.length ? photos : [],
      image: photos[0] || null
    });
  }
  return cards;
}

/**
 * The car's own price. SBT labels it "Vehicle Price" / "Vehicle Price$3,600";
 * the "Estimated total to destination port" above it is car + freight and must
 * never be read as the price.
 */
export function parseSbtVehiclePrice(text) {
  const raw = String(text || '');
  const m = raw.match(/vehicle\s*price\s*(?:US\s*\$|\$)?\s*([\d,]+(?:\.\d{1,2})?)/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** "RHD" → "Right Hand Drive" (the shape the rest of the catalogue uses). */
export function normalizeSteering(value) {
  const v = String(value || '').trim();
  if (/^rhd$/i.test(v) || /^right/i.test(v)) return 'Right Hand Drive';
  if (/^lhd$/i.test(v) || /^left/i.test(v)) return 'Left Hand Drive';
  return v || null;
}

/** Body type from the bare bullet list under the <h1> (SBT prints it there). */
export function sbtBodyFromBullets(html) {
  const BODIES = ['hatchback', 'sedan', 'suv', 'station wagon', 'wagon', 'minivan',
    'van', 'coupe', 'convertible', 'pickup', 'truck', 'bus', 'mpv', 'kei'];
  const head = String(html || '').match(/<h1[^>]*>[\s\S]*?<\/h1>([\s\S]{0,900})/i);
  if (!head) return null;
  const text = stripTags(head[1]).toLowerCase();
  for (const b of BODIES) {
    if (new RegExp('\\b' + b + '\\b').test(text)) {
      return b.split(' ').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
    }
  }
  return null;
}

/** Spec rows from an SBT detail page ("Mileage 55,000km", "Steering Right"). */
export function parseSbtSpecs(html) {
  const text = stripTags(html);
  const pick = re => {
    const m = text.match(re);
    return m ? m[1].trim() : null;
  };
  return {
    mileage: pick(/\bmileage\s*[:：]?\s*([\d,]+\s*km)/i),
    engine: pick(/\bengine\s*(?:size|capacity)?\s*[:：]?\s*([\d,.]+\s*(?:cc|l))\b/i),
    // One word only: stripTags() runs the whole table into one line, so a
    // greedy "letters and spaces" capture swallowed the NEXT field's label
    // ("Automatic Fuel Petro"). Values here are single tokens by nature
    // (Automatic / Manual / CVT; Petrol / Diesel / Hybrid).
    transmission: pick(/\btransmission\s*[:：]?\s*([A-Za-z][A-Za-z/+-]{1,19})/i),
    fuel: pick(/\bfuel\s*[:：]?\s*([A-Za-z][A-Za-z()+-]{1,19})/i),
    // SBT prints "SteeringRHD" — normalised to the words the rest of the
    // catalogue uses, never guessed: only the two values the page prints.
    steering: pick(/\bsteering\s*[:：]?\s*(RHD\b|LHD\b|(?:right|left)[\s-]*hand(?:\s*drive)?)/i),
    drive: pick(/\bdrive\s*[:：]?\s*([0-9A-Za-z-]{2,12})/i),
    // Body types are sometimes two words ("Station Wagon"), so the capture
    // stops at the next label instead of guessing a word count.
    body: pick(/\bbody\s*type\s*[:：]?\s*([A-Za-z][A-Za-z-]*(?:\s+[A-Za-z][A-Za-z-]*)?)(?=\s*(?:doors?|seats?|body\s*color|model|mileage|engine|transmission|fuel|drive|steering|dimension)\b|$)/i),
    modelCode: pick(/\bmodel\s*(?:code)?\s*[:：]?\s*([A-Z][A-Z0-9]*-[A-Z0-9]{3,12})/i),
    chassis: pick(/\bchassis\s*(?:no\.?|number)?\s*[:：]?\s*([A-Za-z0-9-]{4,24})/i),
    grade: pick(/\bgrade\s*[:：]?\s*([A-Za-z0-9 .-]{1,24})/i)
  };
}

/**
 * Parse an SBT detail page into the shape `parseDetailPage()` returns for
 * goo-net, so the import loop is source-agnostic.
 */
export function parseSbtDetail(html, url = '') {
  const id = sbtStockId(url) || '';
  const photos = sbtPhotos(html, id);
  const specs = parseSbtSpecs(html);
  const text = stripTags(html);
  const titleMatch = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const parsed = parseSbtTitle(titleMatch ? titleMatch[1] : text.slice(0, 160));
  const detail = {
    images: photos,
    title: titleMatch ? stripTags(titleMatch[1]) : (parsed.make ? [parsed.make, parsed.model].filter(Boolean).join(' ') : null),
    year: parsed.year,
    km: parseSbtKm(specs.mileage || text),
    make: parsed.make,
    model: parsed.model,
    // ONLY the labelled "Vehicle Price". SBT also prints "Estimated total to
    // destination port" (car + freight + insurance, e.g. $5,938 for a $3,600
    // car) and pricing-detail rows — reading the first dollar figure on the
    // page would import freight as the car's price and break the price band.
    price_usd: parseSbtVehiclePrice(text),
    // Flat fields the importer's row builder reads (it wants fuel/body by
    // name, not nested under specs).
    fuel: specs.fuel || null,
    body: specs.body || sbtBodyFromBullets(html) || null,
    transmission: specs.transmission || null,
    steering: normalizeSteering(specs.steering),
    drive: specs.drive || null,
    engine: specs.engine || null,
    model_code: specs.modelCode || null,
    specs: {
      engine: specs.engine || null,
      transmission: specs.transmission || null,
      fuel: specs.fuel || null,
      steering: specs.steering || null,
      drive: specs.drive || null,
      model_code: specs.modelCode || null,
      chassis: specs.chassis || null,
      grade: specs.grade || null
    },
    // Fields goo-net's parser fills that SBT does not expose on the page.
    grade: null,
    repairHistory: null,
    description: ''
  };
  // A detail page that did not print a field must not erase what the card
  // already knew: mergeCardAndDetail() spreads the detail over the card, so a
  // null here would wipe a year or a mileage the listing page gave us.
  for (const key of ['title', 'year', 'km', 'make', 'model', 'price_usd', 'fuel', 'body', 'transmission', 'steering', 'drive', 'engine', 'model_code']) {
    if (detail[key] === null || detail[key] === undefined || detail[key] === '') delete detail[key];
  }
  return detail;
}

// ---------------------------------------------------------------------------
// One interface for the importer
// ---------------------------------------------------------------------------

/**
 * The adapter the importer uses for one source. Everything the crawl needs,
 * and nothing else — the band, the price walk and the gates stay in the
 * importer where they are shared by every source.
 */
export function jpAdapter({ source = DEFAULT_JP_SOURCE, band = 'cheap', customUrl = null } = {}) {
  const key = normalizeJpSource(source);
  if (key === 'sbtjapan') {
    return {
      key,
      label: JP_SOURCES.sbtjapan.label,
      needsRelay: false,
      listingUrlFor: page => jpListingUrl({ source: key, page, band, customUrl }),
      // Same return shape as parseListingPage(): {cars, ...}.
      parseListing: (html, baseUrl) => ({ cars: parseSbtListing(html, { baseUrl }) }),
      parseDetail: (html, url) => parseSbtDetail(html, url),
      detailUrlFor: card => card.url || null,
      info: { band: 'usd:' + (JP_SOURCES.sbtjapan.bands[normalizeSearchBand(band)] || 'cheap') }
    };
  }
  return {
    key: 'goonet',
    label: JP_SOURCES.goonet.label,
    needsRelay: true,
    listingUrlFor: page => {
      const base = jpListingUrl({ source: 'goonet', page, band, customUrl });
      return base;
    },
    parseListing: (html, baseUrl) => parseListingPage(html, baseUrl),
    parseDetail: (html, url) => parseDetailPage(html, url),
    detailUrlFor: card => card.url || detailUrlFor(card.goonet_id),
    info: { band: normalizeSearchBand(band) }
  };
}

export default {
  JP_SOURCES, DEFAULT_JP_SOURCE, normalizeJpSource, sourceNeedsRelay, jpListingUrl,
  parseSbtListing, parseSbtDetail, parseSbtTitle, sbtStockId, jpAdapter
};
