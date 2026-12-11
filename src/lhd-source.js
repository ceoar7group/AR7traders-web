// Left-hand-drive (LHD) stock — the shared source module for the scraper, the
// import agent, the public page and the CRM desk.
//
// Why a second market at all: AR7 already sells RHD cars sourced from Japan.
// Half the world drives on the right, so the same customer base asks for LHD
// stock — and China is the natural source (every domestic Chinese car is LHD).
// This module is where the LHD rules live, in one place, so the scraper, the
// desk and the public page cannot drift apart:
//
//   1. WATERMARKS ARE REJECTED, NOT HIDDEN (owner decision, 2026-11-25 —
//      "option a"). A listing whose photographs carry a marketplace mark is
//      not imported at all. That is stricter than the machinery desk (which
//      flags a marked photo and still imports the machine) and it is
//      deliberate: an LHD card is mostly photograph, and a marked photo on a
//      public page misrepresents the car.
//
//   2. THE SOURCE IS NEVER NAMED. The public payload carries no source URL, no
//      supplier name, no marketplace brand, no supplier SKU and no contact
//      details. Everything a buyer sees is AR7: the reference, the price, the
//      specs and the photographs. sanitiseLhdText() strips marketplace names,
//      company suffixes, URLs, e-mails and phone numbers out of any text that
//      came off a supplier page, and toPublicLhd() rebuilds the payload field
//      by field instead of spreading the row.
//
//   3. CHEAPEST FIRST. The same low → high policy as the car importer: the
//      price walk sorts ascending by default and only an explicit
//      `price_desc`/`source` changes it.
//
// The parsers are deliberately tolerant: supplier markup changes without
// notice, so they read the *rendered text* of a card rather than depending on
// class names, and they say what they could not read instead of guessing.
import { looksWatermarked } from './machinery-source.js';

/** Where the LHD desk can crawl. One entry per adapter. */
export const LHD_SOURCES = {
  bymotorcar: {
    key: 'bymotorcar',
    label: 'China LHD export stock (structured, watermark-free)',
    origin: 'https://bymotorcar.com',
    listingPath: '/product-tag/lhd-left-hand-drive/',
    pagePath: n => (n <= 1 ? '/product-tag/lhd-left-hand-drive/' : `/product-tag/lhd-left-hand-drive/page/${n}/`),
    // The site's own filter has this exact option; using it means the crawl
    // page order already starts at the cheapest car.
    sortPath: 'price-asc',
    requiresLhd: true
  },
  madeinchina: {
    key: 'madeinchina',
    label: 'Made-in-China LHD catalogue (photos are usually marked → most listings rejected)',
    origin: 'https://www.made-in-china.com',
    listingPath: '/products-search/hot-china-products/Left_Hand_Drive_Cars.html',
    pagePath: () => '/products-search/hot-china-products/Left_Hand_Drive_Cars.html',
    // The catalogue is one long page; asking for "page 2" would refetch it.
    paged: false,
    sortPath: null,
    requiresLhd: true
  }
};

export const DEFAULT_LHD_SOURCE = 'bymotorcar';

/** Which source key a stored value means (unknown → default). */
export function normalizeLhdSource(key) {
  const k = String(key || '').trim().toLowerCase();
  return LHD_SOURCES[k] ? k : DEFAULT_LHD_SOURCE;
}

/** Listing URL for a source + page number. */
export function lhdListingUrl(sourceKey, page = 1) {
  const s = LHD_SOURCES[normalizeLhdSource(sourceKey)];
  const n = Math.max(1, Math.floor(Number(page) || 1));
  return s.origin + s.pagePath(n);
}

// ---------------------------------------------------------------------------
// Watermarks
// ---------------------------------------------------------------------------
// looksWatermarked() (src/machinery-source.js) is the single detector: it
// knows the explicit stems ("watermark", "wm_", "_wm.", "logo_overlay") and
// the marketplace CDNs whose served copies always carry a mark. On top of it
// this module adds the filename shapes suppliers use for a branded copy.
const LHD_LOGO_SHAPE = /(?:^|[/_-])(logo|brand|watermark|banner|placeholder|no-?image|spacer)(?:[/_.-]|$)/i;

/** True when a photograph may not be published for an imported LHD car. */
export function lhdPhotoRejected(src) {
  const url = String(src || '').trim();
  if (!url) return true;
  if (looksWatermarked(url)) return true;
  let path = url;
  try { path = new URL(url).pathname; } catch { /* relative or malformed */ }
  if (LHD_LOGO_SHAPE.test(path)) return true;
  // A marketplace product photo host we already know marks its copies.
  if (/made-in-china\.com/i.test(url)) return true;
  return false;
}

/**
 * Split a candidate photo list into publishable and rejected, keeping order and
 * dropping duplicates. Rejection is by URL, which is what we can prove.
 */
export function splitLhdPhotos(urls) {
  const seen = new Set();
  const clean = [];
  const rejected = [];
  for (const raw of Array.isArray(urls) ? urls : []) {
    const src = String(raw || '').trim();
    if (!src || seen.has(src)) continue;
    seen.add(src);
    if (lhdPhotoRejected(src)) rejected.push(src);
    else clean.push(src);
  }
  return { clean, rejected };
}

// ---------------------------------------------------------------------------
// Anonymising supplier text
// ---------------------------------------------------------------------------
const MARKETPLACE_NAMES = [
  'made-in-china', 'made in china', 'madeinchina', 'm.i.c.', 'mic',
  'alibaba', 'aliexpress', 'globalsources', 'dhgate', '1688', 'taobao',
  'bymotorcar', 'jobon motor', 'jobon-motor', 'sincar', 'fxcautocar'
];
const COMPANY_NOISE = [
  /\b(?:co\.?,?\s*ltd\.?|company limited|limited|ltd\.?|llc|inc\.?|gmbh|corp\.?|corporation|group)\b/gi,
  /\b(?:import\s*(?:&|and)\s*export|trading\s*(?:co\.?|company)|supplier|manufacturer|factory|wholesaler?|distributor|exporter)\b/gi
];
const CONTACT_NOISE = [
  // Whole contact sentences go first, so no "contact … or .com" husk survives.
  /\b(?:contact|call|email|e-mail|enquir(?:y|ies)|inquiry|message)\b[^.!?]{0,120}[.!?]?/gi,
  /https?:\/\/\S+/gi,
  /\bwww\.\S+/gi,
  /\b[\w.+-]+@[\w-]+\.[\w.]+\b/gi,
  /\b(?:whats?app|wechat|skype|telegram)\s*[:：]?\s*[\w+.-]+/gi,
  /\+\d[\d\s()-]{6,}\d/g,
  // Husks left behind by the removals above.
  /\b\.com\b/gi,
  /\b(?:or|and)\b(?=\s*[,;.]|\s*$)/gi
];

/**
 * Strip marketplace identity, company names and contact details out of any
 * text that came off a supplier page. Facts (year, mileage, spec words) are
 * kept; identity is removed. Returns a single tidy line.
 */
export function sanitiseLhdText(input, { max = 240 } = {}) {
  let text = String(input || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) return '';
  for (const name of MARKETPLACE_NAMES) {
    text = text.replace(new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi'), ' ');
  }
  for (const re of CONTACT_NOISE) text = text.replace(re, ' ');
  for (const re of COMPANY_NOISE) text = text.replace(re, ' ');
  // "China Frontlander Reliable Used Gasoline Automobiles" — the marketplace
  // prefixes every product title with "China", and every LHD car on the site is
  // from China, so the word carries no information for a buyer.
  text = text.replace(/^\s*(?:china|chinese)\b[\s,:-]*/i, ' ');
  text = text.replace(/\s*[-–—|·]\s*$/, '');
  text = text.replace(/\s{2,}/g, ' ').replace(/^[\s,;:|-]+|[\s,;:|-]+$/g, '').trim();
  return text.slice(0, max).trim();
}

// ---------------------------------------------------------------------------
// Parsing
// ---------------------------------------------------------------------------
const stripTags = html => String(html || '').replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&').replace(/\s+/g, ' ').trim();

/** USD amount from text ("$22,000", "US$ 7,900", "12,775.00 USD"). */
export function parseUsd(text) {
  const t = String(text || '');
  const m = t.match(/(?:US\s*\$|\bUSD\s*\$?|\$)\s*([\d,]+(?:\.\d{1,2})?)/i)
    || t.match(/([\d,]+(?:\.\d{1,2})?)\s*(?:USD|US\$)/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/** Kilometres from text ("22,000 km", "51000km", "Mileage 0 KM"). */
export function parseKm(text) {
  const m = String(text || '').match(/([\d,]+)\s*(?:km|kms|kilomet(?:er|re)s?)\b/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/** Model year from text ("Year2027", "2024 Chery Tiggo 9", a 4-digit 19xx/20xx). */
export function parseYear(text) {
  const t = String(text || '');
  const explicit = t.match(/\b(?:year|model\s*year)\s*[:：]?\s*(19\d{2}|20\d{2})\b/i);
  if (explicit) return Number(explicit[1]);
  const any = t.match(/\b(19[5-9]\d|20[0-4]\d)\b/);
  return any ? Number(any[1]) : null;
}

/** Fuel, body and drivetrain words a card may carry. */
export function parseSpecs(text) {
  const t = String(text || '');
  const fuel = (t.match(/\b(EV|BEV|PHEV|HEV|plug-?in hybrid|hybrid|gasoline|petrol|diesel|electric)\b/i) || [])[1] || null;
  const body = (t.match(/\b(SUV|sedan|saloon|MPV|minivan|hatchback|pickup(?:\s*truck)?|crossover|wagon|coupe)\b/i) || [])[1] || null;
  const steering = (t.match(/\bsteering\s*[:：]?\s*(LHD|RHD|left[\s-]*hand|right[\s-]*hand)/i) || [])[1] || null;
  const transmission = (t.match(/\b(automatic|manual|AT|MT|CVT|DCT)\b/i) || [])[1] || null;
  return {
    fuel: fuel ? normaliseFuel(fuel) : null,
    body: body ? normaliseBody(body) : null,
    steering: steering ? (/^(lhd|left)/i.test(steering) ? 'LHD' : 'RHD') : null,
    transmission: transmission ? normaliseTransmission(transmission) : null
  };
}

function normaliseFuel(v) {
  const s = String(v).toLowerCase();
  if (s === 'ev' || s === 'bev' || s === 'electric') return 'Electric';
  if (s === 'phev' || s.includes('plug')) return 'Plug-in hybrid';
  if (s === 'hev' || s === 'hybrid') return 'Hybrid';
  if (s === 'gasoline' || s === 'petrol') return 'Petrol';
  if (s === 'diesel') return 'Diesel';
  return null;
}
function normaliseBody(v) {
  const s = String(v).toLowerCase();
  if (s.startsWith('suv') || s === 'crossover') return 'SUV';
  if (s.startsWith('sedan') || s === 'saloon') return 'Sedan';
  if (s === 'mpv' || s === 'minivan') return 'MPV';
  if (s.startsWith('hatch')) return 'Hatchback';
  if (s.startsWith('pickup')) return 'Pickup';
  if (s === 'wagon') return 'Wagon';
  if (s === 'coupe') return 'Coupe';
  return v;
}
function normaliseTransmission(v) {
  const s = String(v).toLowerCase();
  if (s === 'at' || s === 'automatic' || s === 'cvt' || s === 'dct') return 'Automatic';
  if (s === 'mt' || s === 'manual') return 'Manual';
  return null;
}

/** Brand/model from a cleaned title like "Used 2024 Chery Tiggo 9". */
export function splitBrandModel(title) {
  let t = sanitiseLhdText(title, { max: 120 })
    .replace(/^(?:used|new|wholesale|export\s*ready|second\s*hand)\b[\s,:–-]*/i, '')
    .trim();
  t = t.replace(/^(19|20)\d{2}\s+/, '');
  const words = t.split(/\s+/).filter(Boolean);
  if (!words.length) return { brand: '', model: '' };
  const brand = words[0].replace(/[,.;:]+$/, '');
  const model = words.slice(1).join(' ').replace(/[,.;:]+$/, '');
  return { brand, model: model || brand };
}

/**
 * Product URLs on a listing page for one source.
 * bymotorcar: /product/<slug>/ — made-in-china: /product/<hash>/<Title>.html.
 */
export function extractLhdLinks(html, baseUrl, sourceKey = DEFAULT_LHD_SOURCE) {
  const key = normalizeLhdSource(sourceKey);
  const out = [];
  const seen = new Set();
  for (const m of String(html || '').matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)) {
    let abs;
    try { abs = new URL(m[1].trim(), baseUrl); } catch { continue; }
    if (!/bymotorcar\.com$|made-in-china\.com$/i.test(abs.hostname)) continue;
    const p = abs.pathname;
    const isProduct = key === 'bymotorcar'
      ? /^\/product\/[a-z0-9-]+\/?$/i.test(p)
      : /\/product\/[^/]+\/[^/]+\.html?$/i.test(p) || /(^|\/)product_[^/]+\.html?$/i.test(p);
    if (!isProduct) continue;
    const url = abs.origin + p;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

/**
 * Parse one listing page into preview records. Each record is everything the
 * desk needs to show a card *before* any import happens: title, year, km,
 * fuel/body, price and the listing's own photo (if it is clean).
 */
export function parseLhdListing(html, { sourceKey = DEFAULT_LHD_SOURCE, baseUrl = null } = {}) {
  const key = normalizeLhdSource(sourceKey);
  const pageUrl = baseUrl || lhdListingUrl(key, 1);
  const source = String(html || '');
  // Every product link with its position, so a card's slice is *its own* markup
  // and cannot borrow the next card's price or the previous card's mileage.
  const hits = [];
  for (const m of source.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)) {
    let abs;
    try { abs = new URL(m[1].trim(), pageUrl); } catch { continue; }
    if (!/bymotorcar\.com$|made-in-china\.com$/i.test(abs.hostname)) continue;
    const p = abs.pathname;
    const isProduct = key === 'bymotorcar'
      ? /^\/product\/[a-z0-9-]+\/?$/i.test(p)
      : /\/product\/[^/]+\/[^/]+\.html?$/i.test(p) || /(^|\/)product_[^/]+\.html?$/i.test(p);
    if (!isProduct) continue;
    const url = abs.origin + p;
    if (hits.some(h => h.url === url)) continue;
    hits.push({ url, index: m.index ?? 0 });
  }
  const rows = [];
  for (let i = 0; i < hits.length; i++) {
    const { url, index } = hits[i];
    const end = i + 1 < hits.length ? hits[i + 1].index : Math.min(source.length, index + 4000);
    const slice = source.slice(index, end);
    const text = stripTags(slice);
    const titleMatch = slice.match(/<h[1-4][^>]*>([\s\S]*?)<\/h[1-4]>/i);
    const title = sanitiseLhdText(titleMatch ? titleMatch[1] : '', { max: 140 });
    const priceUsd = parseUsd(text);
    const year = parseYear(text + ' ' + url);
    const km = parseKm(text);
    const specs = parseSpecs(text);
    const imgMatch = slice.match(/<img\b[^>]*\b(?:data-src|data-lazy-src|src)=["']([^"']+)["']/i);
    let image = null;
    if (imgMatch) { try { image = new URL(imgMatch[1], pageUrl).toString(); } catch { image = null; } }
    // A Made-in-China catalogue card is often just a link with a keyword-stuffed
    // anchor; its price and specs live on the product page. Only a card with no
    // text at all is unusable at this stage — the detail read fills the rest.
    if (!title && !priceUsd && !text) continue;
    const { brand, model } = splitBrandModel(title || url);
    const rejected = image ? lhdPhotoRejected(image) : 0;
    rows.push({
      source: key,
      url,
      title: title || [brand, model].filter(Boolean).join(' '),
      brand,
      model,
      year,
      km,
      price_usd: priceUsd,
      fuel: specs.fuel,
      body: specs.body,
      steering: specs.steering,
      transmission: specs.transmission,
      image: image && !rejected ? image : null,
      photos_rejected: rejected ? 1 : 0
    });
  }
  return rows;
}

/**
 * Parse a single product page. Returns the same shape as a listing row plus the
 * gallery and the specs read off the page. `photos` has already been through
 * the watermark rule: only clean photographs are returned, and the count of
 * rejected ones is reported so the desk can say why.
 */
export function parseLhdProduct(html, { url = '', sourceKey = DEFAULT_LHD_SOURCE } = {}) {
  const key = normalizeLhdSource(sourceKey);
  const source = String(html || '');
  const text = stripTags(source);
  const h1 = source.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  const ogTitle = (source.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) || [])[1];
  const title = sanitiseLhdText(h1 ? h1[1] : (ogTitle || ''), { max: 140 });

  // Gallery: every content image on the page, in order, plus og:image.
  const urls = [];
  const ogImage = (source.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || [])[1];
  if (ogImage) urls.push(ogImage);
  for (const m of source.matchAll(/<img\b[^>]*\b(?:data-src|data-lazy-src|data-original|srcset|src)=["']([^"']+)["']/gi)) {
    const raw = m[1].split(/\s+/)[0];
    if (!raw) continue;
    try { urls.push(new URL(raw, url || 'https://example.invalid/').toString()); } catch { /* skip */ }
  }
  const { clean, rejected } = splitLhdPhotos(urls);
  const photoSet = [];
  const seenPhoto = new Set();
  for (const src of clean) {
    // Thumbnail derivatives of the same photo collapse to one entry.
    const key2 = src.replace(/-\d+x\d+(?=\.\w+$)/, '').replace(/\?.*$/, '');
    if (seenPhoto.has(key2)) continue;
    seenPhoto.add(key2);
    photoSet.push(src);
  }

  const priceUsd = parseUsd(text);
  const year = parseYear(title + ' ' + text.slice(0, 4000));
  const km = parseKm(text);
  const specs = parseSpecs(text);
  const { brand, model } = splitBrandModel(title);
  const engine = (text.match(/\b(\d\.\d)\s*L\b/) || [])[1] || null;

  return {
    source: key,
    url,
    title: title || [brand, model].filter(Boolean).join(' '),
    brand,
    model,
    year,
    km,
    price_usd: priceUsd,
    fuel: specs.fuel,
    body: specs.body,
    steering: specs.steering,
    transmission: specs.transmission,
    engine: engine ? `${engine}L` : null,
    images: photoSet,
    photos_rejected: rejected.length,
    summary: ''
  };
}

// ---------------------------------------------------------------------------
// Filtering, sorting, publishing
// ---------------------------------------------------------------------------
export function normalizeLhdSort(sort) {
  const s = String(sort || '').trim().toLowerCase();
  if (s === 'price_desc' || s === 'desc') return 'price_desc';
  if (s === 'source' || s === 'none') return 'source';
  if (s === 'value') return 'value';
  return 'price_asc';
}

/**
 * Apply the LHD gates and order. Gates, in order:
 *   • RHD listings are not LHD stock — skip;
 *   • a car with no price cannot be ranked or sold — skip;
 *   • fewer than `minPhotos` clean photographs — skip (watermark rule);
 *   • the optional USD ceiling from the desk.
 * Price order is low → high by default, exactly like the car importer.
 */
export function filterAndSortLhd(rows, { sort = 'price_asc', maxPriceUsd = null, minPhotos = 1 } = {}) {
  const order = normalizeLhdSort(sort);
  const maxUsd = Number(maxPriceUsd) > 0 ? Number(maxPriceUsd) : null;
  const min = Math.max(1, Math.floor(Number(minPhotos) || 1));
  const kept = [];
  const filteredOut = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const photos = Array.isArray(row?.images) ? row.images : (row?.image ? [row.image] : []);
    if (row?.steering && row.steering !== 'LHD') { filteredOut.push({ row, reason: 'right-hand drive' }); continue; }
    if (!(Number(row?.price_usd) > 0)) { filteredOut.push({ row, reason: 'no price on the listing' }); continue; }
    if (photos.length < min) {
      filteredOut.push({ row, reason: `only ${photos.length} clean photo(s) — watermark-free listings need ${min}+` });
      continue;
    }
    if (maxUsd && Number(row.price_usd) > maxUsd) {
      filteredOut.push({ row, reason: `US$${Number(row.price_usd).toLocaleString()} exceeds the US$${maxUsd.toLocaleString()} ceiling` });
      continue;
    }
    kept.push(row);
  }
  if (order === 'source') return { kept, filteredOut };
  const dir = order === 'price_desc' ? -1 : 1;
  const sorted = kept
    .map((row, idx) => ({ row, idx, price: Number(row.price_usd) }))
    .sort((a, b) => {
      if (order === 'value') {
        const as = Number(a.row.deal?.score ?? -1);
        const bs = Number(b.row.deal?.score ?? -1);
        if (as !== bs) return bs - as;
        return a.price - b.price;
      }
      if (a.price !== b.price) return (a.price - b.price) * dir;
      return a.idx - b.idx;
    })
    .map(e => e.row);
  return { kept: sorted, filteredOut };
}

/** Public reference for a row: AR7-LHD-0142. Supplier SKUs never appear. */
export function lhdRef(row) {
  if (!row) return '';
  if (row.ref) return String(row.ref);
  const n = Number(row.serial ?? row.id);
  return Number.isFinite(n) ? `AR7-LHD-${String(Math.round(n)).padStart(4, '0')}` : 'AR7-LHD';
}

/**
 * The public payload. Built field by field — never a spread — so a new column
 * added to the table (a source URL, a supplier name, a cost) cannot leak onto
 * the website by accident. There is no `source`, no `url`, no `supplier`, no
 * `dealer` and no contact field here, by construction.
 */
export function toPublicLhd(row) {
  if (!row || row.published === false) return null;
  const images = (Array.isArray(row.images) ? row.images : []).filter(src => !lhdPhotoRejected(src));
  if (!images.length) return null; // an LHD card is a photograph; no clean photo, no card
  const brand = sanitiseLhdText(row.brand || '', { max: 40 });
  const model = sanitiseLhdText(row.model || row.title || '', { max: 80 });
  const name = [brand, model].filter(Boolean).join(' ').trim();
  return {
    ref: lhdRef(row),
    name: name || 'Left-hand-drive vehicle',
    brand,
    model,
    year: Number(row.year) || null,
    km: Number.isFinite(Number(row.km)) ? Number(row.km) : null,
    fuel: sanitiseLhdText(row.fuel || '', { max: 30 }) || null,
    body: sanitiseLhdText(row.body || '', { max: 30 }) || null,
    transmission: sanitiseLhdText(row.transmission || '', { max: 30 }) || null,
    engine: sanitiseLhdText(row.engine || '', { max: 24 }) || null,
    steering: 'LHD',
    price_usd: Number(row.price_usd) > 0 ? Math.round(Number(row.price_usd)) : null,
    images,
    image: images[0],
    location: 'China',
    availability: 'Available',
    summary: sanitiseLhdText(row.summary || '', { max: 400 })
  };
}

/** Everything the app must never publish, for the test that proves it cannot. */
export const LHD_FORBIDDEN_PUBLIC_KEYS = Object.freeze([
  'source', 'source_url', 'source_last_seen_at', 'url', 'supplier', 'supplier_name',
  'supplier_sku', 'company', 'company_name', 'dealer', 'dealer_name', 'vendor',
  'contact', 'contact_name', 'phone', 'email', 'whatsapp', 'adapter', 'rights_basis',
  'cost_price', 'buy_price', 'markup', 'serial'
]);
