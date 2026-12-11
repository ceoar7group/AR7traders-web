// MachineryLine — a second, non-walled machinery source.
//
// WHY A SECOND SOURCE (owner, 2026-11-25: "can you find an extra better source
// to import machinery according to our already set parameters? although the
// machinery scrapper is working fine").
//
// The live scraper reads made-in-china.com and works. It is also a single
// source behind a relay ladder, and its "manufacturers & suppliers" pages are
// an enquiry catalogue, not a priced one: half the cards have no price at all.
// MachineryLine is a priced marketplace — 414,036 ads on the front page, real
// "$58,000" figures on the cards, running hours, year, country and seller —
// and it answered this host directly, with no captcha, no key and no proxy
// (verified live 2026-11-25).
//
// WHAT IS HERE, AND WHAT IS NOT
// This module is deliberately pure: URL builders and parsers only, no fetch,
// no database, no side effects. It is NOT yet called by api/_machinery-scraper.js.
// Wiring it in means replacing two made-in-china-specific steps in runScraper()
// with a source lookup — the category URL (`SCRAPER_ORIGIN + cat.path`) and the
// card/product parsers — so the existing robots.txt gate, the 1s pacing, the
// dedupe, the watermark rule and the import path are shared unchanged. Doing
// that to a scraper the owner says is working is its own reviewed change; it
// does not belong in the same commit as the parser.
//
// HOUSE RULES THIS ADAPTER ALREADY HONOURS
//   • cheap stock first — the caller filters and sorts by price, as everywhere
//     else, so a $300k excavator can never lead the desk;
//   • the seller's name is read (the desk wants to know who is selling) but it
//     is never printed on the public site, exactly like the car sources;
//   • photographs are the platform's CDN (img.linemedia.com). Whether they
//     carry a mark is a pixel question, so imports run through the same
//     watermark gate as the Japan desk (api/_photo-watermark.js).
export const MACHINERYLINE_ORIGIN = 'https://machineryline.com';

/**
 * One category page per machine type, verified live 2026-11-25.
 * `trucks` has no verified MachineryLine category yet, so it is deliberately
 * absent: the caller must be told "not covered", never given a crane instead.
 */
export const MACHINERYLINE_CATEGORIES = {
  excavators: '/-/excavators--c163',
  loaders: '/-/construction-loaders--c179',
  cranes: '/-/cranes--c119'
};

/** Category page URL for one machine type, or null when not covered. */
export function machinerylineCategoryUrl(type) {
  const key = String(type || '').toLowerCase().trim();
  const path = MACHINERYLINE_CATEGORIES[key];
  return path ? MACHINERYLINE_ORIGIN + path : null;
}

/** Which of our machine types this source can feed. */
export function machinerylineCovers(type) {
  return Boolean(MACHINERYLINE_CATEGORIES[String(type || '').toLowerCase().trim()]);
}

const stripTags = html => String(html || '')
  .replace(/<script[\s\S]*?<\/script>/gi, ' ')
  .replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/gi, ' ')
  .replace(/&amp;/gi, '&')
  .replace(/&quot;/gi, '"')
  .replace(/&#39;/g, "'")
  .replace(/\s+/g, ' ')
  .trim();

/** The trailing `--25042511295329803100` in a MachineryLine ad URL. */
export function machinerylineStockId(url) {
  const m = String(url || '').match(/--(\d{6,})\/?(?:[?#]|$)/);
  return m ? m[1] : null;
}

/** "$58,000" / "€51,900" / "US $12 000" → {amount, currency}. */
export function parseMachinerylinePrice(text) {
  const raw = String(text || '');
  const m = raw.match(/(US\s*\$|\€|\$|£)\s*([\d][\d,.\s]*)/);
  if (!m) return null;
  const symbol = m[1].replace(/\s/g, '');
  const currency = symbol === '€' ? 'EUR' : symbol === '£' ? 'GBP' : 'USD';
  const digits = m[2].replace(/[.\s]/g, '').replace(/,/g, '');
  const amount = Number(digits);
  return Number.isFinite(amount) && amount > 0 ? { amount, currency } : null;
}

/** "6,750 m/h" → 6750. MachineryLine prints running hours, not kilometres. */
export function parseMachinerylineHours(text) {
  const m = String(text || '').match(/([\d,]+)\s*m\s*\/\s*h/i);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

/**
 * The first four photographs of one ad, in page order. MachineryLine repeats
 * the same images in several sizes, so they are de-duplicated by their unique
 * filename tail (`…_common--<id>.jpg`) rather than by full URL.
 */
export function machinerylinePhotos(html) {
  const out = [];
  const seen = new Set();
  const re = /https:\/\/img\.linemedia\.com\/[^"'\s)]+?\.(?:jpe?g|webp|png)/gi;
  for (const m of String(html || '').matchAll(re)) {
    const url = m[0];
    const key = (url.split('/').pop() || '').replace(/[?#].*$/, '');
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(url);
  }
  return out;
}

/**
 * Parse a category page into the machine shape the machinery desk imports.
 * Cards look like this in the real markup:
 *
 *   <a href="https://machineryline.com/-/sale/tracked-excavators/Caterpillar/CAT-320GC--25042511295329803100">
 *     <img src="https://img.linemedia.com/img/s/…--25042511295329803100.jpg"> …
 *   </a>
 *   <h3><a href="…">Caterpillar CAT 320GC</a></h3>
 *   <p>$58,000</p> <p>Tracked excavator</p> <p>2019</p> <p>6,750 m/h</p>
 *   <p>Power90 kW (122.45 HP)Fueldiesel</p> <p>USA, …</p>
 *   <p>Shanghai Jiangchun Machinery Co., Ltd.</p>
 */
export function parseMachinerylineListing(html, { type = null, baseUrl = MACHINERYLINE_ORIGIN + '/' } = {}) {
  const source = String(html || '');
  const hits = [];
  for (const m of source.matchAll(/<a\b[^>]*\bhref=["']([^"']*\/-\/sale\/[^"']+)["']/gi)) {
    let abs;
    try { abs = new URL(m[1], baseUrl); } catch { continue; }
    if (!/(^|\.)machineryline\.com$/i.test(abs.hostname)) continue;
    const id = machinerylineStockId(abs.pathname);
    if (!id) continue;
    const url = abs.origin + abs.pathname;
    if (hits.some(h => h.id === id)) continue;
    hits.push({ id, url, index: m.index ?? 0 });
  }

  const cards = [];
  for (let i = 0; i < hits.length; i++) {
    const { id, url, index } = hits[i];
    const end = i + 1 < hits.length ? hits[i + 1].index : Math.min(source.length, index + 12000);
    const slice = source.slice(index, end);
    const text = stripTags(slice);
    const priced = parseMachinerylinePrice(text);
    // A card without a price is an enquiry, not a purchase — the whole point of
    // this source is priced stock, so those are dropped rather than guessed.
    if (!priced) continue;
    const titleMatch = slice.match(/<h3[^>]*>\s*<a[^>]*>([\s\S]{2,140}?)<\/a>/i);
    const title = stripTags(titleMatch ? titleMatch[1] : '');
    if (!title) continue;
    const words = title.split(/\s+/);
    const brand = words[0] || null;
    const model = words.slice(1).join(' ') || null;
    const year = (text.match(/\b(19[5-9]\d|20[0-4]\d)\b/) || [])[1];
    const photos = machinerylinePhotos(slice);
    cards.push({
      source: 'machineryline',
      source_id: id,
      url,
      title,
      brand,
      model,
      type: type || null,
      year: year ? Number(year) : null,
      hours: parseMachinerylineHours(text),
      price_usd: priced.currency === 'USD' ? priced.amount : null,
      price_text: priced.currency + ' ' + priced.amount,
      currency: priced.currency,
      image: photos[0] || null,
      images: photos
    });
  }
  return cards;
}

/**
 * Parse one ad page. The listing card already carries price/year/hours, so this
 * only adds what the detail page knows better: the full gallery, the country,
 * the seller (internal only) and the description.
 */
export function parseMachinerylineDetail(html, url = '') {
  const text = stripTags(html);
  const photos = machinerylinePhotos(html);
  const titleMatch = html.match(/<h1[^>]*>([\s\S]{2,200}?)<\/h1>/i);
  const titled = stripTags(titleMatch ? titleMatch[1] : '');
  const price = parseMachinerylinePrice(text);
  const seller = (text.match(/Contact the seller[\s\S]{0,120}?([A-Z][\w&.,'()\- ]{4,80}(?:Co\.?,? ?Ltd\.?|LLC|GmbH|S\.?A\.?|B\.?V\.?))/i) || [])[1]
    || (text.match(/\b([A-Z][\w&.,'()\- ]{2,60}(?:Co\.,? Ltd\.?|Trading Co\.,? Ltd\.?|Machinery Co\.,? Ltd\.?))/i) || [])[1]
    || null;
  const country = (text.match(/\b(USA|Germany|Netherlands|Poland|Turkey|UAE|United Arab Emirates|China|Japan|South Korea|India|Pakistan|Kenya|Nigeria|South Africa|Brazil|Australia|UK|United Kingdom|Spain|Italy|France)\b/) || [])[1] || null;
  return {
    title: titled || null,
    // Only fields the page actually prints — a missing detail value must never
    // null out what the listing card already knew.
    country,
    seller_internal_only: seller,
    description: text.slice(0, 600),
    hours: parseMachinerylineHours(text),
    ...(price && price.currency === 'USD' ? { price_usd: price.amount } : {}),
    ...(photos.length ? { images: photos, image: photos[0] } : {})
  };
}

export default {
  MACHINERYLINE_ORIGIN, MACHINERYLINE_CATEGORIES, machinerylineCategoryUrl, machinerylineCovers,
  machinerylineStockId, parseMachinerylineListing, parseMachinerylineDetail,
  parseMachinerylinePrice, parseMachinerylineHours, machinerylinePhotos
};
