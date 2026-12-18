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
    requiresLhd: true,
    // 2026-12-13 (owner): "like the japan car scraper this china car scraper
    // should have option to search and scrap cars via mentioning the car's
    // name". This is the source's own product search — the same index its
    // catalogue uses, so a name that is on the site is found there.
    searchPath: q => `/?s=${encodeURIComponent(q)}&post_type=product`,
    // 2026-12-18: the theme now draws the photographs of a car with JavaScript —
    // the product page itself carries the featured image and nothing else — so
    // the page's own photograph list is read from the store API the page draws
    // from (public, no key, allowed by the source's robots.txt).
    galleryApi: slug => `https://bymotorcar.com/wp-json/wc/store/v1/products?slug=${encodeURIComponent(slug)}&_fields=id,images`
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
    requiresLhd: true,
    searchPath: q => `/products-search/hot-china-products/${encodeURIComponent(q.replace(/\s+/g, '_'))}.html`
  }
};

/** The source's own product-data address for a product page (null when none). */
export function lhdGalleryApiUrl(sourceKey, productUrl) {
  const s = LHD_SOURCES[normalizeLhdSource(sourceKey)];
  const slug = lhdProductSlug(productUrl);
  if (!s || !slug || typeof s.galleryApi !== 'function') return null;
  try { return s.galleryApi(slug) || null; } catch { return null; }
}

/**
 * The photograph addresses in the source's product-data answer.
 *
 * Deliberately dumb: it reads the addresses the source lists for the product,
 * in the source's order, and nothing else. The watermark rule, the derivative
 * resolution and the de-duplication all happen afterwards, exactly as they do
 * for a gallery read out of the page.
 */
export function lhdApiGalleryPhotos(text) {
  let data = null;
  try { data = JSON.parse(String(text || '')); } catch { return []; }
  const products = Array.isArray(data) ? data : (Array.isArray(data?.products) ? data.products : []);
  const out = [];
  for (const product of products) {
    for (const image of Array.isArray(product?.images) ? product.images : []) {
      const src = typeof image === 'string' ? image : (image && (image.src || image.url));
      if (typeof src === 'string' && /^https?:\/\//i.test(src)) out.push(src);
    }
  }
  return out;
}

export const DEFAULT_LHD_SOURCE = 'bymotorcar';

/**
 * The source's own keyword-search address for a car name ("Chery Tiggo 9"), or
 * null when that source has no search the desk can rely on.
 *
 * Deliberately the SOURCE's search, not ours: the desk asks the catalogue that
 * has the car. The result is then read by the same parser as any listing page,
 * so a search hit becomes an ordinary preview — same gallery rules, same
 * watermark rule, same tick boxes.
 */
export function lhdSearchUrl(sourceKey, query, page = 1) {
  const s = LHD_SOURCES[normalizeLhdSource(sourceKey)];
  const q = String(query || '').trim().replace(/\s+/g, ' ');
  if (!s || !q || typeof s.searchPath !== 'function') return null;
  const n = Math.max(1, Math.floor(Number(page) || 1));
  const path = s.searchPath(q);
  // Only the first page of a search is read by default: a name search is
  // narrow by nature, and paging a search result set is how a crawl stops
  // being about the car the operator named.
  return s.origin + (n <= 1 ? path : path + (path.includes('?') ? '&' : '?') + `paged=${n}`);
}

/** Does the text of a card actually mention what the operator asked for? */
export function lhdMatchesQuery(row, query) {
  const tokens = String(query || '').toLowerCase().split(/[^a-z0-9]+/).filter(t => t.length > 1);
  if (!tokens.length) return true;
  const hay = [row?.title, row?.brand, row?.model, row?.url].filter(Boolean).join(' ').toLowerCase().replace(/[-_/]+/g, ' ');
  return tokens.every(t => hay.includes(t));
}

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

/**
 * "brand-new" is a description of the car, not a logo.
 *
 * 2026-12-13: a source names its uploads after the product slug, and a slug like
 * `used-chery-tiggo-9-2024-brand-new-2.webp` contains the token `brand`, which
 * the branding rule read as "this is the site's brand plate" and dropped. The
 * photograph was the car. Found while investigating the owner's report that
 * clean cars were being rejected; pinned by a test so the rule cannot creep
 * back.
 */
function withoutNewness(path) {
  return String(path || '').replace(/brand[_-]?new/gi, 'newness');
}

/**
 * WHY a photograph may not be published, as a reason a person can read — or
 * null when it is publishable.
 *
 * 2026-12-13 (owner report): "on this web all cars are without watermark yet the
 * china car scrapper is assuming them as water marked". The rule was right; the
 * REPORT was not. Every refusal now carries its own reason, so the desk can say
 * which photograph went and why instead of stamping a car "watermarked".
 */
export function lhdPhotoRejection(src) {
  const url = String(src || '').trim();
  if (!url) return { code: 'empty', reason: 'empty address' };
  // 2026-12-13: a lazy-load placeholder is written into `src` as a data URI
  // (`data:image/gif;base64,R0lGOD…`). It is not a photograph of anything, and
  // publishing it would put a one-pixel gif on a car's page. Only a DECLARED,
  // non-http scheme is refused here — a site-relative path is how our own
  // seeded stock is stored, and dropping those would empty the catalogue.
  if (/^[a-z][a-z0-9+.-]*:/i.test(url) && !/^https?:/i.test(url)) {
    return { code: 'placeholder', reason: 'an inline placeholder, not a photograph' };
  }
  if (looksWatermarked(url)) return { code: 'watermark-uri', reason: 'a marketplace copy that is always marked' };
  let path = url;
  try { path = new URL(url).pathname; } catch { /* relative or malformed */ }
  if (LHD_LOGO_SHAPE.test(withoutNewness(path))) return { code: 'logo-shape', reason: 'the site logo or a banner, not a car photo' };
  // A marketplace product photo host we already know marks its copies.
  if (/made-in-china\.com/i.test(url)) return { code: 'marketplace', reason: 'a marketplace CDN that marks every copy' };
  return null;
}

/** True when a photograph may not be published for an imported LHD car. */
export function lhdPhotoRejected(src) {
  return lhdPhotoRejection(src) !== null;
}

/**
 * Split a candidate photo list into publishable and rejected, keeping order and
 * dropping duplicates. Rejection is by URL, which is what we can prove.
 *
 * `rejected` is the list of addresses (the shape every caller already reads);
 * `dropped` is the same list with its reason, for the desk.
 */
export function splitLhdPhotos(urls) {
  const seen = new Set();
  const clean = [];
  const rejected = [];
  const dropped = [];
  for (const raw of Array.isArray(urls) ? urls : []) {
    const src = String(raw || '').trim();
    if (!src || seen.has(src)) continue;
    seen.add(src);
    const why = lhdPhotoRejection(src);
    if (why) { rejected.push(src); dropped.push({ url: src, code: why.code, reason: why.reason }); }
    else clean.push(src);
  }
  return { clean, rejected, dropped };
}

// ---------------------------------------------------------------------------
// Photograph resolution (2026-12-11 owner report: "the cars pictures are
// blurred … each car's second pic is the pic of the website … pictures of
// other cars")
// ---------------------------------------------------------------------------
// Three separate faults showed up on the first live import, all of them in the
// gallery, none of them in the watermark rule:
//
//   • WordPress serves every upload in derivatives — `car-1.webp` (original),
//     `car-1-768x576.webp`, `car-1-150x150.webp`. A product page lists the
//     thumbnail in `src` and hides the full-size in `data-large_image` / the
//     gallery anchor. We were taking `src`, so the page showed a 150×150 file
//     blown up to 620px: soft, exactly as the owner described.
//   • The site logo and the theme's brand plate are ordinary <img> tags on the
//     same page, so the crest became photo #2 of every car.
//   • "Related products" thumbnails are other cars, and they were being
//     collected as if they were this car's photographs.
//
// The fix is three rules, each provable from the URL alone: prefer the
// untouched original (strip the `-WxH` derivative suffix), keep only uploads
// whose filename belongs to this product's slug, and drop the known branding
// shapes. No guessing, no image decoding, no dependency.
const PHOTO_SIZE_SUFFIX = /(?:-scaled)?-(\d{2,4})x(\d{2,4})(?=\.[a-z0-9]{2,5}$)/i;

/** The untouched upload behind a WordPress/WooCommerce derivative. */
export function lhdPhotoOriginal(src) {
  const url = String(src || '').trim();
  if (!url) return '';
  const cut = url.indexOf('?');
  const base = cut === -1 ? url : url.slice(0, cut);
  const query = cut === -1 ? '' : url.slice(cut);
  return base.replace(PHOTO_SIZE_SUFFIX, '') + query;
}

/** Pixel area a derivative declares (0 when the URL is already the original). */
export function lhdPhotoArea(src) {
  const m = String(src || '').match(PHOTO_SIZE_SUFFIX);
  return m ? Number(m[1]) * Number(m[2]) : 0;
}

/** The product slug a source URL is about (`…/product/used-chery-tiggo-9-2024-36807/`). */
export function lhdProductSlug(url) {
  try {
    const m = new URL(String(url || '')).pathname.match(/\/product\/([a-z0-9-]+)\/?$/i);
    return m ? m[1].toLowerCase() : '';
  } catch { return ''; }
}

/** Last path segment, lowercased — the filename an upload is stored under. */
function photoBasename(src) {
  try {
    const path = new URL(String(src || ''), 'https://example.invalid/').pathname;
    return decodeURIComponent(path.split('/').pop() || '').toLowerCase();
  } catch { return ''; }
}

/**
 * URLs to try, in order, when copying one photograph.
 *
 * The gallery is built from originals, which is what the public page should
 * show. A source that has pruned its untouched upload (or a host that refuses
 * it) still serves the 768px derivative the product page itself displayed, so
 * one retry keeps the car rather than losing it. Nothing here invents a URL for
 * a non-WordPress host.
 */
export function lhdPhotoAttempts(src) {
  const url = String(src || '').trim();
  if (!url) return [];
  const attempts = [url];
  if (!PHOTO_SIZE_SUFFIX.test(url) && /\/wp-content\/uploads\//i.test(url)) {
    attempts.push(url.replace(/(\.[a-z0-9]{2,5})(\?.*)?$/i, '-768x576$1$2'));
    attempts.push(url.replace(/(\.[a-z0-9]{2,5})(\?.*)?$/i, '-1024x768$1$2'));
  }
  return attempts;
}

const BRAND_IMAGE_SHAPE = /(?:^|[-_])(?:logo|brand|crest|banner|sprite|favicon|placeholder|no-?image|spacer|avatar)(?:[-_.]|$)/i;

// ---------------------------------------------------------------------------
// Where on the page a car's own photographs live
// ---------------------------------------------------------------------------
// 2026-12-13 (owner, second report of the same fault: "some 3-4 unnecessary
// images of other cars are always there"): scoping the gallery by filename
// alone was not enough. When a product's uploads are not named after its slug
// the scope came back empty and the fallback pool was EVERY image on the page —
// the header carousel, the "you may also like" rail and the site's brand plate
// among them, which is exactly what the desk was showing next to a BYD Seal.
//
// The page still says which block is the gallery, so the fix reads it: the
// product gallery wrapper (WooCommerce's `.woocommerce-product-gallery`, or the
// theme's `product-gallery` / `product-images` / `product-slider`), and, for the
// whole-page fallback, everything EXCEPT the related/upsell rails. Both are
// structural facts of the HTML as served — no guessing, no image decoding.
const GALLERY_WRAPPER = /(?:woocommerce-product-gallery|product[-_]gallery|product[-_]images|product[-_]media|single[-_]product[-_]gallery|gallery[-_]slider|product[-_]slider)/i;
const RELATED_BLOCK = /(?:^|[-_ ])(?:related|upsells?|cross[-_]?sells?|recommend\w*|suggest\w*|recently[-_]viewed|you[-_]may[-_]also)(?:[-_ ]|$)/i;
const BLOCK_TAGS = new Set(['div', 'section', 'ul', 'ol', 'aside', 'figure', 'article']);

/** Where the element that opens at `open` ends: the index after its close tag. */
function elementEnd(source, open, tag) {
  const re = new RegExp(`<${tag}\\b|</${tag}\\s*>`, 'gi');
  re.lastIndex = open;
  let depth = 0;
  let m;
  while ((m = re.exec(source))) {
    if (m[0].charAt(1) === '/') { depth -= 1; if (depth === 0) return m.index + m[0].length; }
    else depth += 1;
  }
  return -1;
}

/** The opening tags of `source` that carry a class attribute. */
function classTags(source) {
  return source.matchAll(/<([a-z][a-z0-9]*)\b[^>]*\bclass\s*=\s*["']([^"']*)["'][^>]*>/gi);
}

const PHOTO_ATTR = [
  /data-large_image=["']([^"']+)["']/i,
  /data-original=["']([^"']+)["']/i,
  /data-zoom-image=["']([^"']+)["']/i,
  /data-src=["']([^"']+)["']/i,
  /data-lazy-src=["']([^"']+)["']/i,
  /srcset=["']([^"']+)["']/i,
  /\bsrc=["']([^"']+)["']/i
];

/** The photograph address an <img> tag points at ('' when it points at none). */
function imgTagPhoto(tag) {
  for (const re of PHOTO_ATTR) {
    const m = String(tag || '').match(re);
    const raw = m ? String(m[1]).split(/[\s,]+/)[0] : '';
    if (raw) return raw;
  }
  return '';
}

/**
 * The inner HTML of the product's gallery block, or '' when the page has none.
 *
 * A theme that renders its gallery with JavaScript still ships the wrapper, and
 * a wrapper with no <img> inside is fine: the declared-gallery reader follows.
 */
export function lhdGalleryRegion(html) {
  const source = String(html || '');
  for (const m of classTags(source)) {
    const tag = m[1].toLowerCase();
    if (!BLOCK_TAGS.has(tag)) continue;
    if (!GALLERY_WRAPPER.test(m[2])) continue;
    const start = m.index + m[0].length;
    const end = elementEnd(source, m.index, tag);
    if (end > start) return source.slice(start, end - (`</${tag}>`).length);
  }
  return '';
}

// 2026-12-18 (owner, third report of the same fault — "why i am still seeing 1
// pic preview … the previous already imported cars have all the pics"): the
// gallery was read by CLASS NAME, and bymotorcar's current theme has no wrapper
// class in that list at all. The product page still shows the car's six
// photographs side by side; the parser simply never looked at them, found the
// single featured image the page declares, and honestly reported "the page shows
// one" — the one thing that was untrue.
//
// So the gallery is found structurally when no wrapper is: the run of
// photograph addresses around the product's own featured image. A run stops at
// a heading, a table, a form, a nav, a footer, or a paragraph of prose — which
// is what separates a gallery strip from the header carousel above it and the
// "you may also like" rail below it — and it must stay inside one upload
// folder, because that folder is the batch this car was uploaded with. Two
// distinct photographs or more, or there is no run: a genuinely single-photo
// page keeps its single photo.
const RUN_BOUNDARY = /<h[1-6]\b|<table\b|<form\b|<footer\b|<nav\b|<aside\b/i;
const RUN_MAX_TEXT = 200;
const RUN_MAX_PHOTOS = 16;

/** The words of a photograph's file name, numbers dropped (`…-Aion-UT-1.jpg`). */
function nameWords(src) {
  return photoBasename(src)
    .replace(/\.[a-z0-9]+$/i, '')
    .split(/[-_ ]+/)
    .map(w => w.toLowerCase())
    .filter(w => w.length >= 3 && !/^\d+$/.test(w));
}

/** The upload folder an address lives in (`…/uploads/2026/05/`), or ''. */
function photoFolder(src) {
  try {
    const path = new URL(String(src || ''), 'https://example.invalid/').pathname;
    return path.slice(0, path.lastIndexOf('/') + 1);
  } catch { return ''; }
}

/**
 * The product's own photograph run: the <img>/gallery-anchor addresses that sit
 * shoulder to shoulder with its featured image, as a slice of the page.
 *
 * Returns '' when the featured image is not on the page, when nothing sits
 * beside it, or when only one distinct photograph is in reach.
 */
export function lhdGalleryRun(html, { anchor = '', baseUrl = '' } = {}) {
  const source = String(html || '');
  const base = baseUrl || 'https://example.invalid/';
  const resolve = raw => {
    try { return new URL(String(raw || ''), base).toString(); } catch { return ''; }
  };
  const refs = [];
  const scan = /<img\b[^>]*>|<a\b[^>]*\bhref=["']([^"']+\.(?:jpe?g|png|webp|avif))["'][^>]*>/gi;
  let m;
  while ((m = scan.exec(source))) {
    const url = resolve(m[1] || imgTagPhoto(m[0]));
    if (!url) continue;
    refs.push({
      start: m.index,
      end: m.index + m[0].length,
      url,
      photo: photoBasename(lhdPhotoOriginal(url)),
      folder: photoFolder(url)
    });
  }
  const anchorPhoto = photoBasename(lhdPhotoOriginal(anchor));
  // The featured image leads. When the page does not show it as an <img> (a
  // theme that sets a banner as the share image), the product's own slug is the
  // next anchor: `gac-aion-ut-2026-120577` and `…-GAC-Aion-UT-Exterior-1-2.webp`
  // share "gac" and "aion", and no other car's upload does.
  const slugWords = nameWords(`https://x/${lhdProductSlug(baseUrl)}`);
  let seed = anchorPhoto ? refs.findIndex(r => r.photo === anchorPhoto) : -1;
  if (seed < 0 && slugWords.length) {
    seed = refs.findIndex(r => nameWords(r.url).some(w => slugWords.includes(w)));
  }
  if (seed < 0) return '';
  const sameFolder = (a, b) => !a.folder || !b.folder || a.folder === b.folder;
  const adjacent = (before, after) => {
    const between = source.slice(refs[before].end, refs[after].start);
    if (RUN_BOUNDARY.test(between)) return false;
    // A related / upsell / "you may also like" block opening between two
    // photographs means the second one belongs to another car, however close it
    // sits and whatever folder it was uploaded to.
    for (const tag of classTags(between)) if (RELATED_BLOCK.test(tag[2])) return false;
    // Prose between two photographs means they belong to different things: a
    // gallery strip separates its thumbnails with links, not sentences.
    const text = between.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return text.length <= RUN_MAX_TEXT;
  };
  // Going forward, the strip is what follows the featured image: same upload
  // folder, nothing but links and a few characters between thumbnails.
  let lo = seed;
  let hi = seed;
  while (hi + 1 < refs.length && hi - lo + 1 < RUN_MAX_PHOTOS && adjacent(hi, hi + 1) && sameFolder(refs[lo], refs[hi + 1])) hi++;
  // Going back, the header carousel of OTHER cars sits just above the product
  // area, so a photograph is only taken from before the featured image when it
  // is recognisably the same car — it shares a word of its name ("…-Aion-UT-").
  const anchorWords = nameWords(anchor);
  const sameCar = ref => !anchorWords.length || nameWords(ref.url).some(w => anchorWords.includes(w));
  while (lo > 0 && hi - lo + 1 < RUN_MAX_PHOTOS && adjacent(lo - 1, lo) && sameFolder(refs[lo - 1], refs[hi]) && sameCar(refs[lo - 1])) lo--;
  const distinct = new Set(refs.slice(lo, hi + 1).map(r => r.photo)).size;
  if (distinct < 2) return '';
  // The run is handed to the caller as a page slice, so it gets the same
  // related-rail strip the whole-page fallback gets.
  return stripRelatedBlocks(source.slice(refs[lo].start, refs[hi].end));
}

/**
 * The page with its related / upsell / "you may also like" rails cut out.
 *
 * Only used for the last-resort whole-page sweep: those rails are other cars,
 * and other cars must never end up in this car's gallery.
 */
export function stripRelatedBlocks(html) {
  let source = String(html || '');
  let guard = 0;
  while (guard++ < 40) {
    let cut = null;
    for (const m of classTags(source)) {
      const tag = m[1].toLowerCase();
      if (!BLOCK_TAGS.has(tag)) continue;
      if (!RELATED_BLOCK.test(m[2])) continue;
      const end = elementEnd(source, m.index, tag);
      if (end > m.index) { cut = [m.index, end]; break; }
    }
    if (!cut) break;
    source = source.slice(0, cut[0]) + ' ' + source.slice(cut[1]);
  }
  return source;
}

/**
 * Pick the gallery for one product out of every image URL on its page.
 *
 * `slug` scopes the set: bymotorcar names each upload after the product slug,
 * so the car's own photographs (and nothing else on the page) start with it.
 * When the page carries no scoped images at all — a different source, a theme
 * change — the whole clean set is used, minus the branding shapes, which is
 * the behaviour the earlier importer had. Every returned URL is the original
 * upload, de-duplicated, in page order.
 */
/**
 * Photograph addresses a product page STATES in its own data, before any <img>
 * tag is read.
 *
 * 2026-12-13 (owner report: every bymotorcar car came back with no publishable
 * photograph). WordPress themes increasingly render the gallery with
 * JavaScript: the visible <img> tags are lazy placeholders and the real upload
 * addresses live in JSON-LD (`"@type":"Product"` → `image`), in WooCommerce's
 * `data-product_gallery` / `data-product_variations`, or in a gallery JSON
 * blob. Reading only <img> therefore finds nothing, and a car with no address at
 * all is indistinguishable from a car whose photos were all marked — which is
 * exactly how "no photos found" got reported as "watermarked".
 *
 * Everything here is read from the page as served. Nothing is guessed: a value
 * that is not an absolute http(s) address is skipped.
 */
export function lhdDeclaredPhotos(html, { baseUrl = '' } = {}) {
  const source = String(html || '');
  const out = [];
  const push = raw => {
    const value = String(raw || '').trim().replace(/\\\//g, '/');
    if (!value || !/^https?:\/\//i.test(value)) return;
    try { out.push(new URL(value, baseUrl || undefined).toString()); } catch { /* skip */ }
  };
  // JSON-LD: Product.image is a string or an array of strings/ImageObjects.
  const collectImage = node => {
    if (!node) return;
    if (typeof node === 'string') { push(node); return; }
    if (Array.isArray(node)) { node.forEach(collectImage); return; }
    if (typeof node === 'object') {
      if (typeof node.url === 'string') push(node.url);
      if (typeof node.contentUrl === 'string') push(node.contentUrl);
    }
  };
  for (const m of source.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let data = null;
    try { data = JSON.parse(String(m[1]).trim()); } catch { continue; }
    const nodes = Array.isArray(data) ? data : (Array.isArray(data?.['@graph']) ? data['@graph'] : [data]);
    for (const node of nodes) {
      const type = String(node?.['@type'] || '');
      if (!/product/i.test(type)) continue;
      collectImage(node.image);
      collectImage(node.thumbnailUrl);
    }
  }
  // WooCommerce stores the gallery as an escaped JSON array on the wrapper.
  for (const m of source.matchAll(/data-(?:product_gallery|product-gallery|images|gallery)=["']([^"']+)["']/gi)) {
    let list = null;
    try { list = JSON.parse(String(m[1]).replace(/&quot;/g, '"').replace(/&#0?39;/g, "'")); } catch { list = null; }
    if (Array.isArray(list)) { for (const item of list) { if (typeof item === 'string') push(item); else collectImage(item); } continue; }
    // A plain space/comma separated list is how some themes write it.
    for (const part of String(m[1]).split(/[\s,]+/)) push(part);
  }
  return out;
}

export function pickLhdGallery(urls, { slug = '', max = 12, declared = [], gallerySweep = false } = {}) {
  const key = String(slug || '').trim().toLowerCase();
  const scopedIn = list => (key ? list.filter(src => photoBasename(src).startsWith(key)) : []);
  const declaredClean = splitLhdPhotos(declared).clean;
  const declaredScoped = scopedIn(declaredClean);
  const { clean } = splitLhdPhotos(urls);
  const scannedScoped = scopedIn(clean);
  const cleanRest = clean.filter(src => !BRAND_IMAGE_SHAPE.test(withoutNewness(photoBasename(src))));
  // Order of trust (2026-12-13): what the page DECLARES its gallery to be, then
  // the uploads named after this product, then — only when the page says
  // nothing at all — every clean image left after the branding shapes go.
  //
  // 2026-12-18 (owner: "why the china cars scrapper only picking 1 pic each
  // car"). That rule was a CEILING as well as an order, and it broke the desk
  // the day bymotorcar's upload filenames stopped matching product slugs: the
  // JSON-LD echoes the featured image (`aion-ut-1.jpg`), that one filename
  // still starts with the slug, so `scoped` was non-empty — and the five real
  // gallery photographs beside it (`IMG_2041.jpg` and friends) were thrown
  // away. Nothing was "rejected", so the desk honestly reported "the page
  // shows one", which was the one thing that was untrue.
  //
  // The declared set must therefore LEAD, not cap — but only where widening is
  // structurally safe: `gallerySweep` is true when the caller read the page's
  // own product-gallery block (`.woocommerce-product-gallery` and its theme
  // equivalents), where every image is this car's by construction. On the
  // whole-page fallback (no wrapper: header carousel, brand plate and
  // "you may also like" rail in the same document) the set is NOT widened —
  // that is the "3-4 unnecessary images of other cars" fault of 2026-12-13 and
  // it must not come back.
  const lead = [...declaredScoped, ...scannedScoped.filter(src => !declaredScoped.includes(src))];
  const widen = list => (gallerySweep
    ? [...list, ...cleanRest.filter(src => !list.includes(src))]
    : list);
  const pool = lead.length ? widen(lead)
    : declaredClean.length ? widen(declaredClean)
    : cleanRest;
  const seen = new Set();
  const out = [];
  for (const src of pool) {
    const original = lhdPhotoOriginal(src);
    if (!original || seen.has(original)) continue;
    seen.add(original);
    out.push(original);
    if (out.length >= Math.max(1, max)) break;
  }
  return out;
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
    // Numeric entities were reaching the page verbatim ("LYNK &#038; CO 03").
    // WordPress escapes "&" as &#038; in titles, so decode every numeric form
    // before the named ones — a buyer should never see an entity on a card.
    .replace(/&#x([0-9a-f]{1,6});/gi, (m, hex) => {
      const n = parseInt(hex, 16);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    })
    .replace(/&#(\d{1,7});/g, (m, dec) => {
      const n = Number(dec);
      return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ' ';
    })
    .replace(/&mdash;/gi, '—').replace(/&ndash;/gi, '–')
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

// ---------------------------------------------------------------------------
// Labelled facts (2026-12-11 owner report: wrong fuel/body/year on the cards)
// ---------------------------------------------------------------------------
// The first import ran the *generic* card regexes over the whole product page,
// and a product page is full of qualifying words that are not the car:
//
//   • "Steering Type: Electric Power Steering" made every car Electric;
//   • a "Pickup" filter link in the header made every car a Pickup;
//   • "Reg Year 2023.11" (first registration) beat the title's model year.
//
// A product page states its facts under labels, so read them there first and
// only fall back to the generic pass when a label is missing. Phrase noise that
// reads like a spec but is not one ("electric power steering") is stripped
// before the fallback runs.
const SPEC_NOISE = [
  /\belectric\s+(?:power\s+)?steering\b/gi,
  /\belectric\s+(?:windows?|mirrors?|adjustment|parking|seat|tailgate)\b/gi,
  /\bpower\s+steering\b/gi,
  /\b(?:remote|smart)\s+key\b/gi
];

/** The text just after a label — "Fuel TypeGasolinePowertrain1.5L" → "Gasoline…". */
function labelledWindow(text, labelPattern, span = 48) {
  const t = String(text || '');
  if (!labelPattern) return '';
  const re = new RegExp('(?:' + labelPattern + ')\\s*[:：]?\\s*([\\s\\S]{1,' + Math.max(4, span) + '})', 'i');
  const m = t.match(re);
  return m ? m[1] : '';
}

const pickWord = (window, words) => (String(window || '').match(words) || [])[0] || '';

/**
 * Facts read from a product page the way the page states them: title first,
 * then labelled fields, then the generic card pass as a last resort.
 */
export function parseProductFacts(text, title = '') {
  const raw = String(text || '');
  const clean = SPEC_NOISE.reduce((acc, re) => acc.replace(re, ' '), raw);
  const generic = parseSpecs(clean);

  const fuelWord = pickWord(labelledWindow(raw, 'Fuel\\s*Type', 24), /\b(?:plug-?in\s*hybrid|phev|bev|hev|hybrid|gasoline|petrol|diesel|electric|ev)\b/i);
  const bodyWord = pickWord(labelledWindow(raw, 'Vehicle\\s*Type', 24), /\b(suv|sedan|saloon|mpv|minivan|hatchback|pickup(?:\s*truck)?|crossover|wagon|coupe)\b/i);
  const trWindow = labelledWindow(raw, 'Transmission\\s*Type', 40) || labelledWindow(raw, 'Gearbox', 40) || labelledWindow(raw, 'Shifting\\s*Method', 40);
  const trWord = /automatic|cvt|dct|dual\s*clutch/i.test(trWindow) ? 'automatic'
    : /manual|\bMT\b|MT\s*(?:Transmission|\()|gear\s*MT/i.test(trWindow) ? 'manual' : '';

  const titleYear = parseYear(String(title || ''));
  const modelYear = parseYear(labelledWindow(raw, 'Model\\s*Year', 12));
  const regYear = parseYear(labelledWindow(raw, 'Reg\\s*Year', 12));

  const displacement = pickWord(labelledWindow(raw, 'Powertrain', 16), /\b\d\.\d\s*L?\b/)
    || pickWord(labelledWindow(raw, 'Displacement\\s*\\(L\\)', 12), /\b\d\.\d\b/)
    || pickWord(clean, /\b\d\.\d\s*L\b/);
  const litre = (String(displacement).match(/(\d\.\d)/) || [])[1] || null;
  // "Powertrain0.0L" is how an EV states that it has no displacement.
  const engine = litre && Number(litre) > 0 ? litre : null;

  return {
    fuel: fuelWord ? normaliseFuel(fuelWord) : generic.fuel,
    body: bodyWord ? normaliseBody(bodyWord) : generic.body,
    steering: generic.steering,
    transmission: trWord ? normaliseTransmission(trWord) : generic.transmission,
    year: titleYear || modelYear || regYear || null,
    engine: engine ? `${engine}L` : null
  };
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
  if (s === 'phev' || /plug/.test(s)) return 'Plug-in hybrid';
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
/** Is this path one of the source's own product pages? */
export function isLhdProductPath(pathname, sourceKey = DEFAULT_LHD_SOURCE) {
  const key = normalizeLhdSource(sourceKey);
  const p = String(pathname || '');
  return key === 'bymotorcar'
    ? /^\/product\/[a-z0-9-]+\/?$/i.test(p)
    : /\/product\/[^/]+\/[^/]+\.html?$/i.test(p) || /(^|\/)product_[^/]+\.html?$/i.test(p);
}

export function extractLhdLinks(html, baseUrl, sourceKey = DEFAULT_LHD_SOURCE) {
  const out = [];
  const seen = new Set();
  for (const m of String(html || '').matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)) {
    let abs;
    try { abs = new URL(m[1].trim(), baseUrl); } catch { continue; }
    if (!/bymotorcar\.com$|made-in-china\.com$/i.test(abs.hostname)) continue;
    const p = abs.pathname;
    if (!isLhdProductPath(p, sourceKey)) continue;
    const url = abs.origin + p;
    if (seen.has(url)) continue;
    seen.add(url);
    out.push(url);
  }
  return out;
}

/**
 * Where a source publishes its whole product list when its catalogue pages
 * cannot be walked.
 *
 * 2026-12-14 (owner: "china car scrapper is not importing more cars may be it's
 * not going to the next page while crawling"). It is not: bymotorcar's LHD
 * catalogue is one script-driven page — "Showing 287 Vehicles" with a "Load More
 * Vehicles" button — and `/product-tag/lhd-left-hand-drive/page/2/` answers with
 * the *same* sixteen first cars. The crawl asked for page 2, got page 1's
 * sixteen back, deduped them, found nothing new, and reported "16 listings
 * skipped — 16× already in the desk" for ever.
 *
 * The source does publish every product address in its WordPress sitemap, which
 * is static, small, and readable without running the button's JavaScript. That is
 * the fallback: when the catalogue pages stop producing new cars, read the
 * product sitemap and treat its addresses as candidates — price, gallery and
 * specs are then read from each product page exactly as before.
 */
export function lhdSitemapCandidates(sourceKey = DEFAULT_LHD_SOURCE) {
  const spec = LHD_SOURCES[normalizeLhdSource(sourceKey)];
  return [`${spec.origin}/product-sitemap.xml`, `${spec.origin}/wp-sitemap.xml`];
}

/**
 * Read a sitemap: the product addresses in a urlset, and the child sitemaps of
 * an index that look like they hold products. Covers both WordPress shapes
 * (`product-sitemap.xml` from Yoast or Rank Math, `wp-sitemap-posts-product-1.xml`
 * from core).
 */
export function parseLhdSitemap(xml, { baseUrl = null, sourceKey = DEFAULT_LHD_SOURCE } = {}) {
  const key = normalizeLhdSource(sourceKey);
  const base = baseUrl || lhdSitemapCandidates(key)[0];
  const products = [];
  const children = [];
  const seen = new Set();
  for (const m of String(xml || '').matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)) {
    let abs;
    try { abs = new URL(unescapeLhdUrl(m[1]), base); } catch { continue; }
    const url = abs.origin + abs.pathname;
    if (seen.has(url)) continue;
    if (isLhdProductPath(abs.pathname, key)) {
      seen.add(url);
      products.push(url);
    } else if (/sitemap/i.test(abs.pathname) && /product/i.test(abs.pathname)) {
      seen.add(url);
      children.push(url);
    }
  }
  return { products, children };
}

/** The few entities a sitemap carries inside a URL. */
function unescapeLhdUrl(value) {
  return String(value || '')
    .replace(/&#0?38;|&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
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
    if (!isLhdProductPath(p, key)) continue;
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

  // Gallery: the product's own uploads, at full resolution. `data-large_image`
  // and the gallery anchor carry the original; `srcset` and `src` usually carry
  // a derivative, which lhdPhotoOriginal() maps back to the original.
  // The page's OWN statement of its gallery (JSON-LD / gallery JSON) comes
  // first: a theme that renders its gallery with JavaScript leaves the <img>
  // tags empty, and reading only those is what made every car look
  // photograph-less (2026-12-13). It is also the authoritative set — a car's
  // gallery is what the car's page says it is. The featured image is one
  // photograph, not a declaration, so it joins the ordinary list below rather
  // than narrowing the gallery down to itself.
  const declared = [...lhdDeclaredPhotos(source, { baseUrl: url })];
  const ogImage = (source.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || [])[1];
  // The sweep below reads the gallery block, not the whole document: the
  // header carousel, the brand plate and the "you may also like" rail are not
  // this car's photographs (2026-12-13, owner: "3-4 unnecessary images of other
  // cars are always there"). With no gallery wrapper the sweep reads the page
  // minus those rails; the declared set still wins in pickLhdGallery().
  const galleryBlock = lhdGalleryRegion(source);
  // No wrapper class anywhere on the page (bymotorcar's current theme): read the
  // run of photographs that sits beside the featured image instead of giving up
  // on the gallery (2026-12-18, see lhdGalleryRun).
  const galleryRun = galleryBlock ? '' : lhdGalleryRun(source, { anchor: ogImage || declared[0] || '', baseUrl: url });
  const region = galleryBlock || galleryRun;
  const swept = region || stripRelatedBlocks(source);
  const urls = [];
  if (ogImage) { try { urls.push(new URL(ogImage, url || 'https://example.invalid/').toString()); } catch { /* skip */ } }
  for (const tag of swept.match(/<img\b[^>]*>/gi) || []) {
    const raw = imgTagPhoto(tag);
    if (!raw) continue;
    try { urls.push(new URL(raw, url || 'https://example.invalid/').toString()); } catch { /* skip */ }
  }
  // A gallery anchor wrapped around a thumbnail points at the original too.
  for (const m of swept.matchAll(/<a\b[^>]*\bhref=["']([^"']+\.(?:jpe?g|png|webp|avif))["'][^>]*>/gi)) {
    try { urls.push(new URL(m[1], url || 'https://example.invalid/').toString()); } catch { /* skip */ }
  }
  // `gallerySweep`: the sweep above read the product's own gallery block, so
  // its images are this car's and may widen a thin declared gallery; with no
  // wrapper the sweep is the whole page and may not (2026-12-18).
  const photoSet = pickLhdGallery(urls, { slug: lhdProductSlug(url), declared, gallerySweep: !!region });
  // The report covers every address the page offered — the declared gallery
  // included, so a logo inside the JSON-LD is still counted and explained
  // rather than silently ignored.
  const { rejected: rejectedPhotos, dropped } = splitLhdPhotos([...declared, ...urls]);

  const facts = parseProductFacts(text.slice(0, 6000), title);
  const priceUsd = parseUsd(text);
  const km = parseKm(text);
  const { brand, model } = splitBrandModel(title);

  return {
    source: key,
    url,
    title: title || [brand, model].filter(Boolean).join(' '),
    brand,
    model,
    year: facts.year,
    km,
    price_usd: priceUsd,
    fuel: facts.fuel,
    body: facts.body,
    steering: facts.steering,
    transmission: facts.transmission,
    engine: facts.engine,
    images: photoSet,
    // Where the gallery came from: the page's own gallery block, the run of
    // photographs beside the featured image, or nowhere (so the desk can say
    // "no gallery could be read" instead of claiming the page shows one).
    gallery_source: galleryBlock ? 'block' : (galleryRun ? 'run' : 'none'),
    photos_rejected: rejectedPhotos.length,
    // What was left out and why, so the desk can say "the site logo" instead of
    // "watermarked" when that is what it was.
    photos_dropped: dropped.slice(0, 12),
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
 *   • NO publishable photograph — skip (a card is a photograph; there is
 *     nothing to show);
 *   • the optional USD ceiling from the desk.
 *
 * 2026-12-13 (owner report: "all cars are without watermark yet the china car
 * scrapper is assuming them as water marked"). A gallery thinner than the desk
 * would like used to be SKIPPED, with the same "clean photo" wording the
 * watermark rule uses — so a source whose pages now expose one photograph per
 * car looked exactly like a source full of watermarks. It is not a watermark
 * and it is not a refusal: the car is kept, flagged `photoShort`, and the
 * operator decides. Refusing stock over the count of its pictures is not the
 * owner's rule; refusing a MARKED picture is.
 *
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
    if (!photos.length) {
      const dropped = Array.isArray(row?.photos_dropped) ? row.photos_dropped : [];
      const why = [...new Set(dropped.map(d => d?.reason).filter(Boolean))].slice(0, 2).join('; ');
      filteredOut.push({
        row,
        reason: `no publishable photograph${why ? ` (${why})` : ' — the page carried none'}`
      });
      continue;
    }
    if (maxUsd && Number(row.price_usd) > maxUsd) {
      filteredOut.push({ row, reason: `US$${Number(row.price_usd).toLocaleString()} exceeds the US$${maxUsd.toLocaleString()} ceiling` });
      continue;
    }
    // Kept either way; a thin gallery is a note for the operator, not a refusal.
    kept.push(photos.length < min ? { ...row, photoShort: true, photosPreferred: min } : row);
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
    summary: sanitiseLhdText(row.summary || '', { max: 400 }),
    // 2026-12-12 (owner: the China cars catalogue should show "newly listed
    // cars first", as the all-inventory page does): the catalogue can only
    // order by listing date if it is TOLD the date. `created_at` is the row's
    // own arrival stamp — it says nothing about the source, and the desk's
    // scrape timestamps stay out of the public payload.
    listed_at: listedStampOf(row)
  };
}

/** The row's own listing date as an ISO string, or null when it has none. */
function listedStampOf(row) {
  for (const value of [row.created_at, row.listed_at, row.first_seen_at]) {
    if (value == null || value === '') continue;
    const ms = typeof value === 'number' ? value : Date.parse(String(value));
    if (Number.isFinite(ms) && ms > 0) return new Date(ms).toISOString();
  }
  return null;
}

/** Everything the app must never publish, for the test that proves it cannot. */
export const LHD_FORBIDDEN_PUBLIC_KEYS = Object.freeze([
  'source', 'source_url', 'source_last_seen_at', 'url', 'supplier', 'supplier_name',
  'supplier_sku', 'company', 'company_name', 'dealer', 'dealer_name', 'vendor',
  'contact', 'contact_name', 'phone', 'email', 'whatsapp', 'adapter', 'rights_basis',
  'cost_price', 'buy_price', 'markup', 'serial'
]);
