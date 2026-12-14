// Dynamic crawler / OG rendering for SPA detail & landing routes that are
// NOT already prerendered to static HTML at build time:
//   • /cars/:make and /cars/:make/:model
//   • /machinery/:type/:ref (DB / scraped units beyond built-in AR7-MC-001..012)
//   • /news/:slug (CRM / AI Growth articles beyond the 6 built-in guides)
//
// Dispatched from api/site-content.js (query params ?carsmake, ?machhead,
// ?newshead) so it costs ZERO extra Vercel Serverless Functions against the
// 12-function Hobby cap.

import { adminClient } from './_supabase.js';
import { listMachines, builtinCatalogueMachines, resolveType } from './_machinery.js';
import { MACHINES } from '../src/machinery-data.js';
import { listPriceUSD, machineYearText, machineHours } from '../src/machinery-data.js';
import { carRef, hrefFor, carLandingPath, slugify, machinePath, machineTypePath, topVehicleModels, publishedUsdPrice } from '../src/sitemap-helpers.js';
import { marketBySlug, topMarkets, modelMarketCopy, modelMarketPage, siblingMarkets, MODEL_MARKET_MIN_CARS } from '../src/model-markets.js';
import { mapDealerRows } from '../src/japan-stock-map.js';
import {readAllDealerPages} from './_dealer-pages.js';
import { NEWS, articleSlug, articleSeo } from '../src/news-data.js';
import { CATALOGUE_LINKS } from '../src/catalogue-links.js';
import { SHARE_CARD, machineCardUrl } from '../src/share-card.js';

export const BASE_URL = 'https://ar7traders.com';
const HEAD_CACHE = 'public, max-age=300, s-maxage=1800';
const FALLBACK_CAR_IMAGE = BASE_URL + '/assets/japanese-car-auction-inspection-shipping-3.webp';
const FALLBACK_MCH_IMAGE = BASE_URL + '/assets/machinery/doosan-dx300lc-1.webp';
const FALLBACK_NEWS_IMAGE = BASE_URL + '/assets/japanese-car-auction-inspection-shipping-1.webp';
const UNAVAILABLE_STATUS = /^(sold|archived)$/i;

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sendHtml(res, status, html, cache = HEAD_CACHE) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', cache);
  res.end(html);
}

function sendPlain(res, status, text) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(text);
}

function absUrl(src, fallback = FALLBACK_CAR_IMAGE) {
  const s = String(src || '').trim();
  if (!s) return fallback;
  if (/^https?:\/\//i.test(s)) return s;
  return BASE_URL + (s.startsWith('/') ? s : '/' + s);
}

function firstPhoto(row) {
  if (row?.image && String(row.image).trim()) return String(row.image).trim();
  let imgs = row?.images;
  if (typeof imgs === 'string') {
    try { imgs = JSON.parse(imgs); } catch { imgs = imgs.split(','); }
  }
  if (Array.isArray(imgs)) {
    const hit = imgs.find(x => typeof x === 'string' && x.trim());
    if (hit) return hit.trim();
  }
  return null;
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

function breadcrumbJsonLd(items) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map(([name, url], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      name,
      item: url
    }))
  };
}

function renderDocument({
  title, description, url, image, alt, ogType = 'website',
  full = false, indexable = true, jsonLd = [], bodyHtml = '',
  // Both optional and both only emitted when the caller knows the real values:
  // `imageMeta` when og:image is a generated card of known size and encoding,
  // `price` when the page itself states one.
  imageMeta = null, price = null
}) {
  const robots = full ? (indexable ? 'index,follow' : 'noindex,follow') : null;
  return '<!doctype html>\n<html lang="en"><head>\n' +
    '<meta charset="utf-8"/>\n' +
    `<title>${esc(title)}</title>\n` +
    `<meta name="description" content="${esc(description)}"/>\n` +
    (robots ? `<meta name="robots" content="${robots}"/>\n` : '') +
    `<link rel="canonical" href="${esc(url)}"/>\n` +
    `<meta property="og:type" content="${esc(ogType)}"/>\n` +
    '<meta property="og:site_name" content="AR7 Traders"/>\n' +
    `<meta property="og:title" content="${esc(title)}"/>\n` +
    `<meta property="og:description" content="${esc(description)}"/>\n` +
    `<meta property="og:url" content="${esc(url)}"/>\n` +
    `<meta property="og:image" content="${esc(image)}"/>\n` +
    `<meta property="og:image:alt" content="${esc(alt)}"/>\n` +
    (imageMeta ? `<meta property="og:image:type" content="${esc(imageMeta.type)}"/>\n` +
      `<meta property="og:image:width" content="${imageMeta.width}"/>\n` +
      `<meta property="og:image:height" content="${imageMeta.height}"/>\n` +
      `<meta property="og:image:secure_url" content="${esc(image)}"/>\n` : '') +
    (price && Number(price.amount) > 0 ? `<meta property="product:price:amount" content="${Number(price.amount)}"/>\n` +
      `<meta property="product:price:currency" content="${esc(price.currency || 'USD')}"/>\n` : '') +
    '<meta name="twitter:card" content="summary_large_image"/>\n' +
    `<meta name="twitter:title" content="${esc(title)}"/>\n` +
    `<meta name="twitter:description" content="${esc(description)}"/>\n` +
    `<meta name="twitter:image" content="${esc(image)}"/>\n` +
    (full ? '' : `<meta http-equiv="refresh" content="0;url=${esc(url)}"/>\n`) +
    (full ? jsonLd.filter(Boolean).map(obj => `<script type="application/ld+json">${safeJsonLd(obj)}</script>\n`).join('') : '') +
    '</head><body>\n' +
    (full ? bodyHtml + `<nav aria-label="Browse the catalogue"><h2>Browse the catalogue</h2><ul>${CATALOGUE_LINKS.filter(([href]) => BASE_URL + href !== url).map(([href, label]) => `<li><a href="${esc(href)}">${esc(label)}</a></li>`).join('')}</ul></nav>\n` : `<p><a href="${esc(url)}">${esc(title)}</a></p>\n`) +
    '</body></html>\n';
}

function titleFromSlug(slug) {
  return String(slug || '')
    .split('-')
    .filter(Boolean)
    .map(w => w.length <= 3 && /^[a-z0-9]+$/i.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))
    .join(' ');
}

// ---------------------------------------------------------------------------
// 1. /machinery/:type/:ref — DB / scraped machinery + built-in fallback
// ---------------------------------------------------------------------------
export function buildMachineryHeadHtml(machine, opts = {}) {
  const full = !!opts.full;
  const reqType = resolveType(opts.type) || machine?.type || 'Excavators';
  const reqRef = String(opts.ref || machine?.ref || '').trim();
  const canonicalPath = machine
    ? machinePath(machine.type || reqType, machine.ref || reqRef)
    : (reqType ? machineTypePath(reqType) : '/machinery');
  const url = BASE_URL + canonicalPath;

  if (!machine) {
    const title = 'Construction & Heavy Machinery Export from China | AR7 Traders';
    const description = 'Excavators, wheel loaders, tipper trucks and cranes sourced to order from China and shipped to your port by AR7 Traders.';
    return renderDocument({
      title, description, url, image: FALLBACK_MCH_IMAGE,
      alt: 'Construction machinery sourced from China by AR7 Traders',
      full, indexable: false,
      jsonLd: [breadcrumbJsonLd([['Home', `${BASE_URL}/`], ['Machinery', `${BASE_URL}/machinery`]])],
      bodyHtml:
        `<h1>${esc(title)}</h1>\n` +
        '<p>This machine listing is unavailable or no longer active. Browse current machinery categories available to source from China.</p>\n' +
        `<p><a href="${esc(BASE_URL + machineTypePath(reqType))}">Browse ${esc(reqType)}</a> · <a href="${esc(BASE_URL + '/machinery')}">All machinery</a> · <a href="${esc(BASE_URL + '/')}">AR7 Traders</a></p>\n`
    });
  }

  const label = String(machine.type || 'Machinery').replace(/s$/i, '');
  const priceUsd = listPriceUSD(machine);
  const yearText = machineYearText(machine);
  const hrs = machineHours(machine);
  const usageText = hrs == null
    ? (machine.type === 'Trucks' ? 'km on request' : 'hours on request')
    : (machine.type === 'Trucks' ? `${hrs.toLocaleString('en-US')} km` : `${hrs.toLocaleString('en-US')} h`);
  const title = `${machine.name} (${machine.ref}) — ${label} from China | AR7 Traders`;
  const parts = [
    yearText,
    usageText,
    priceUsd > 0 ? `Indicative FOB US$${priceUsd.toLocaleString('en-US')}` : null,
    machine.origin ? `Sourced from ${machine.origin}` : null
  ].filter(Boolean);
  const description = `${parts.join(' · ')}. ${machine.summary || 'Inspected, photographed and shipped to your port by AR7 Traders.'}`;
  const photos = Array.isArray(machine.images) && machine.images.length
    ? machine.images.map(s => absUrl(s, FALLBACK_MCH_IMAGE))
    : (machine.image ? [absUrl(machine.image, FALLBACK_MCH_IMAGE)] : [FALLBACK_MCH_IMAGE]);
  // The body and the Product JSON-LD keep the real machine photos; the share
  // image is the generated 1200×630 card (see api/_og-card.js) — a supplier
  // photo hot-linked from a Chinese marketplace is exactly the kind of URL a
  // messenger refuses to render, and it never carried the machine's name,
  // category, hours or indicative price.
  const image = machineCardUrl(BASE_URL, machine.ref || reqRef);
  const photo = photos[0];
  const alt = `${machine.name} ${label.toLowerCase()} for export — ${machine.ref}`;
  const specs = Array.isArray(machine.specs) ? machine.specs : [];
  const typeUrl = BASE_URL + machineTypePath(machine.type || reqType);

  const productLd = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: machine.name,
    sku: machine.ref,
    image: photos,
    description,
    brand: machine.brand ? { '@type': 'Brand', name: String(machine.brand) } : undefined,
    offers: priceUsd > 0 ? {
      '@type': 'Offer',
      url,
      priceCurrency: 'USD',
      price: priceUsd,
      availability: 'https://schema.org/PreOrder',
      seller: { '@type': 'Organization', name: 'AR7 Traders' }
    } : undefined
  };

  const bodyHtml =
    `<h1>${esc(machine.name)} — ${esc(label)} for export</h1>\n` +
    `<img src="${esc(photo)}" alt="${esc(alt)}" width="820" height="560"/>\n` +
    '<ul>' + [
      `<li>Reference: ${esc(machine.ref)}</li>`,
      `<li>Category: ${esc(machine.type)}</li>`,
      machine.brand ? `<li>Brand: ${esc(machine.brand)}</li>` : '',
      `<li>Year: ${esc(yearText)}</li>`,
      `<li>Usage: ${esc(usageText)}</li>`,
      priceUsd > 0 ? `<li>Indicative FOB price: US$${priceUsd.toLocaleString('en-US')}</li>` : '',
      `<li>Sourcing origin: ${esc([machine.location, machine.origin].filter(Boolean).join(', ') || 'China')}</li>`,
      ...specs.map(([k, v]) => `<li>${esc(k)}: ${esc(v)}</li>`)
    ].filter(Boolean).join('') + '</ul>\n' +
    `<p>${esc(machine.summary || description)} Sourced to order from vetted Chinese suppliers with walkaround photos and export documentation handled.</p>\n` +
    `<p><a href="${esc(url)}">Open ${esc(machine.ref)} specification</a> · <a href="${esc(typeUrl)}">More ${esc(machine.type)}</a> · <a href="${esc(BASE_URL + '/machinery')}">Machinery desk</a> · <a href="${esc(BASE_URL + '/inventory')}">Cars from Japan</a></p>\n`;

  return renderDocument({
    title, description, url, image, alt, full, indexable: true,
    imageMeta: { width: SHARE_CARD.width, height: SHARE_CARD.height, type: SHARE_CARD.type },
    price: priceUsd > 0 ? { amount: priceUsd, currency: 'USD' } : null,
    jsonLd: [
      productLd,
      breadcrumbJsonLd([
        ['Home', `${BASE_URL}/`],
        ['Machinery', `${BASE_URL}/machinery`],
        [machine.type, typeUrl],
        [machine.ref, url]
      ])
    ],
    bodyHtml
  });
}

/** The public machine behind a ref, or null when it is not listed (or the
 *  route's category disagrees with the record's).
 *
 *  Shared by the crawler head and the share card so the preview image can never
 *  describe a machine the page does not show. Throws only when the catalogue
 *  itself is unreadable, which each caller decides how to handle. */
export async function loadMachineForCard(ref, type, injected = {}) {
  if (!ref) return null;
  const db = injected.db || adminClient();
  const rows = await listMachines(db, { publishedOnly: true });
  const catalogue = rows.length ? rows : builtinCatalogueMachines();
  let machine = catalogue.find(m => String(m.ref || '').toUpperCase() === String(ref).toUpperCase()) || null;
  if (machine && type) {
    const wantType = resolveType(type);
    if (wantType && String(machine.type || '').toLowerCase() !== wantType.toLowerCase()) machine = null;
  }
  // A thin catalogue row (ref/type/status only) cannot caption a card; use the
  // bundled record for the copy when the database has nothing richer.
  if (machine && !machine.name) {
    const bundled = (MACHINES || []).find(m => String(m.ref || '').toUpperCase() === String(machine.ref).toUpperCase());
    if (bundled) machine = { ...bundled, ...Object.fromEntries(Object.entries(machine).filter(([, v]) => v !== null && v !== undefined && v !== '')) };
  }
  return machine;
}

export async function machineryHead(req, res, injected = {}) {
  if ((req.method || 'GET') !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendPlain(res, 405, 'Method not allowed');
  }
  const ref = String(req.query.machhead || '').trim().slice(0, 80);
  const type = String(req.query.machtype || '').trim().slice(0, 60);
  const full = String(req.query.render || '') === 'full';
  if (!ref) return sendHtml(res, 200, buildMachineryHeadHtml(null, { ref, type, full }));

  let machine = null;
  try {
    machine = await loadMachineForCard(ref, type, injected);
  } catch (e) {
    console.error('machinery-head:', e?.message || e);
    return sendPlain(res, 503, 'Machinery catalogue temporarily unavailable');
  }
  return sendHtml(res, 200, buildMachineryHeadHtml(machine, { ref, type, full }));
}

// ---------------------------------------------------------------------------
// 2. /news/:slug — CRM / AI Growth articles + built-in fallback
// ---------------------------------------------------------------------------
export function buildNewsHeadHtml(article, opts = {}) {
  const full = !!opts.full;
  const slug = article ? (article.slug || articleSlug(article.title)) : String(opts.slug || '').trim();
  const url = article ? `${BASE_URL}/news/${encodeURIComponent(slug)}` : `${BASE_URL}/news`;

  if (!article) {
    const title = 'Export Guides & Market Notes | AR7 Traders';
    const description = 'Practical guides on Japanese car auction sheets, FOB vs CIF quotations, export certificates and global vehicle shipping from Japan & China.';
    return renderDocument({
      title, description, url, image: FALLBACK_NEWS_IMAGE,
      alt: 'AR7 Traders vehicle export insights and buying guides',
      full, indexable: false,
      jsonLd: [breadcrumbJsonLd([['Home', `${BASE_URL}/`], ['News & Guides', `${BASE_URL}/news`]])],
      bodyHtml:
        `<h1>${esc(title)}</h1>\n` +
        '<p>This article could not be found or is no longer published. Browse our latest export guides and market notes.</p>\n' +
        `<p><a href="${esc(BASE_URL + '/news')}">Browse all guides</a> · <a href="${esc(BASE_URL + '/inventory')}">Browse inventory</a> · <a href="${esc(BASE_URL + '/machinery')}">China machinery</a></p>\n`
    });
  }

  const { title, description } = articleSeo(article);
  const image = absUrl(article.image || article.img, FALLBACK_NEWS_IMAGE);
  const alt = `${article.title} — AR7 Traders guide`;
  const category = article.category || article.cat || 'EXPORT GUIDE';
  const dateText = article.date || '';
  const readMin = Number(article.read_min || article.min) || 3;
  const paragraphs = String(article.body || '')
    .split(/\n{2,}/)
    .map(p => p.trim())
    .filter(Boolean);

  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description,
    image: [image],
    articleSection: category,
    mainEntityOfPage: url,
    author: { '@type': 'Organization', name: 'AR7 Traders' },
    publisher: { '@type': 'Organization', name: 'AR7 Traders', url: `${BASE_URL}/` }
  };

  const bodyHtml =
    `<article>\n` +
    `<p>${esc(category)}${dateText ? ` · ${esc(dateText)}` : ''} · ${readMin} min read</p>\n` +
    `<h1>${esc(article.title)}</h1>\n` +
    `<img src="${esc(image)}" alt="${esc(alt)}" width="960" height="540"/>\n` +
    (article.excerpt || article.ex ? `<p><strong>${esc(article.excerpt || article.ex)}</strong></p>\n` : '') +
    paragraphs.map(p => `<p>${esc(p)}</p>\n`).join('') +
    `</article>\n` +
    `<p><a href="${esc(BASE_URL + '/news')}">All guides</a> · <a href="${esc(BASE_URL + '/inventory')}">Browse Japan inventory</a> · <a href="${esc(BASE_URL + '/machinery')}">Machinery export desk</a> · <a href="${esc(BASE_URL + '/contact')}">Contact AR7 Traders</a></p>\n`;

  return renderDocument({
    title, description, url, image, alt, ogType: 'article', full, indexable: true,
    jsonLd: [
      articleLd,
      breadcrumbJsonLd([
        ['Home', `${BASE_URL}/`],
        ['News & Guides', `${BASE_URL}/news`],
        [article.title, url]
      ])
    ],
    bodyHtml
  });
}

export async function newsHead(req, res, injected = {}) {
  if ((req.method || 'GET') !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendPlain(res, 405, 'Method not allowed');
  }
  const slug = String(req.query.newshead || '').trim().slice(0, 120);
  const full = String(req.query.render || '') === 'full';
  if (!slug) return sendHtml(res, 200, buildNewsHeadHtml(null, { slug, full }));

  let article = null;
  try {
    const db = injected.db || adminClient();
    const { data, error } = await db.from('site_articles')
      .select('id,title,category,date,read_min,image,excerpt,body,published')
      .eq('published', true).limit(500);
    if (error || !Array.isArray(data)) throw error || new Error('Invalid article response');
    article = data.find(r => articleSlug(r.title) === slug) || null;
  } catch (e) {
    console.error('news-head:', e?.message || e);
    return sendPlain(res, 503, 'Articles temporarily unavailable');
  }
  if (!article) {
    article = NEWS.find(a => (a.slug || articleSlug(a.title)) === slug) || null;
  }
  return sendHtml(res, 200, buildNewsHeadHtml(article, { slug, full }));
}

// ---------------------------------------------------------------------------
// 3. /cars/:make and /cars/:make/:model — Dynamic brand/model landing pages
// ---------------------------------------------------------------------------
export function buildCarsLandingHeadHtml(cars = [], opts = {}) {
  // opts.market: the country slug of a /cars/<make>/<model>/<country> page.
  const full = !!opts.full;
  const makeSlug = slugify(opts.make || '');
  const modelSlug = slugify(opts.model || '');
  const matches = (cars || []).filter(c => {
    if (!c || c.published === false) return false;
    if (c.status && UNAVAILABLE_STATUS.test(String(c.status))) return false;
    if (!makeSlug || slugify(c.make) !== makeSlug) return false;
    if (modelSlug && !(slugify(c.model) === modelSlug || slugify(c.model).startsWith(modelSlug + '-'))) return false;
    return true;
  });

  const makeName = matches[0]?.make || titleFromSlug(makeSlug) || 'Japanese Cars';
  const modelName = modelSlug ? (matches.find(c => slugify(c.model) === modelSlug)?.model || titleFromSlug(modelSlug)) : '';
  const headingSubject = modelName ? `${makeName} ${modelName}` : makeName;

  // ---- model in a market (§4.3 item 9) ------------------------------------
  // /cars/toyota/harrier/kenya — "Toyota Harrier for sale in Kenya". The same
  // stock, the route's own port and transit, and ONE gate: the page exists
  // (indexable, canonical, 200) only when the model has
  // MODEL_MARKET_MIN_CARS cars. Under the gate the URL still resolves — a
  // bookmark must not dead-end — but it canonicalises to the model page and
  // tells crawlers not to index it.
  const marketSlug = slugify(opts.market || '');
  const market = marketSlug ? marketBySlug(marketSlug) : null;
  const marketPage = market && modelName
    ? modelMarketPage({ cars, make: makeName, model: modelName, country: market.country, min: MODEL_MARKET_MIN_CARS })
    : null;
  // Only a page that passes the gate speaks as a market page. Under the gate
  // the URL still answers (a bookmark must not dead-end) but it wears the
  // model page's title, description and canonical, and it is noindex — the same
  // treatment a missing vehicle page gets.
  const marketLive = !!(marketPage && marketPage.eligible);
  const marketCopy = marketLive
    ? modelMarketCopy({ make: makeName, model: modelName, country: market.country, count: marketPage.count, port: market.port, transit: market.transit })
    : null;
  const canonicalPath = marketLive
    ? carLandingPath(makeName, modelName, market.country)
    : (carLandingPath(makeName, modelName) || '/inventory');
  const url = BASE_URL + canonicalPath;

  const prices = matches.map(c => publishedUsdPrice(c.price)).filter(n => n != null);
  const years = matches.map(c => Number(c.year)).filter(n => Number.isFinite(n) && n > 1970);
  const minP = prices.length ? Math.min(...prices) : null;
  const maxP = prices.length ? Math.max(...prices) : null;
  const minY = years.length ? Math.min(...years) : null;
  const maxY = years.length ? Math.max(...years) : null;

  const title = marketCopy
    ? marketCopy.title
    : matches.length
      ? (modelName ? `${headingSubject} for Sale from Japan | AR7 Traders` : `${headingSubject} from Japan (${matches.length} available) — FOB prices & export | AR7 Traders`)
      : `${headingSubject} export sourcing from Japan | AR7 Traders`;
  const pricePhrase = minP != null
    ? (minP === maxP ? `list price from US$${minP.toLocaleString('en-US')}` : `list prices US$${minP.toLocaleString('en-US')}–US$${maxP.toLocaleString('en-US')}`)
    : 'transparent FOB & CIF quotes';
  const yearPhrase = minY != null ? (minY === maxY ? `${minY}` : `${minY}–${maxY}`) : 'verified auction & dealer';
  const description = marketCopy
    ? marketCopy.description
    : matches.length
      ? `Browse ${matches.length} ${headingSubject} ${matches.length === 1 ? 'unit' : 'units'} (${yearPhrase}) ready for export from Japan — ${pricePhrase}. View available specifications and request a shipping quote from AR7 Traders.`
      : `Request Japanese auction and showroom sourcing for ${headingSubject}. Inspected, documented and shipped to your port by AR7 Traders.`;

  const leadPhoto = matches.map(firstPhoto).find(Boolean);
  const image = absUrl(leadPhoto, FALLBACK_CAR_IMAGE);
  const alt = `${headingSubject} vehicles available for export from Japan — AR7 Traders`;

  const models = modelName ? [] : topVehicleModels(matches, 16);
  const itemListLd = matches.length ? {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${headingSubject} Export Stock`,
    url,
    description,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: matches.length,
      itemListElement: matches.slice(0, 15).map((c, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: BASE_URL + hrefFor('inventory', carRef(c)),
        name: [c.year, c.make, c.model].filter(Boolean).join(' ')
      }))
    }
  } : null;

  const crumbs = [
    ['Home', `${BASE_URL}/`],
    ['Inventory', `${BASE_URL}/inventory`],
    [makeName, BASE_URL + carLandingPath(makeName)]
  ];
  if (modelName) crumbs.push([modelName, BASE_URL + carLandingPath(makeName, modelName)]);
  if (marketCopy) crumbs.push([market.country, url]);

  const bodyHtml =
    (marketCopy
      ? `<h1>${esc(marketCopy.h1)}</h1>\n` +
        `<p>${esc(marketCopy.description)}</p>\n` +
        `<dl>${marketCopy.facts.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>\n`
      : `<h1>${esc(headingSubject)} from Japan — export stock &amp; pricing</h1>\n` +
        `<p>${esc(description)}</p>\n`) +
    (matches.length
      ? `<img src="${esc(image)}" alt="${esc(alt)}" width="820" height="550"/>\n<ul>` +
        matches.slice(0, 24).map(c => {
          const ref = carRef(c);
          const carUrl = BASE_URL + hrefFor('inventory', ref);
          const label = [c.year, c.make, c.model].filter(Boolean).join(' ');
          const meta = [
            c.km ? `${c.km} km` : null,
            c.fuel || null,
            c.tr || null,
            publishedUsdPrice(c.price) ? `List price US$${publishedUsdPrice(c.price).toLocaleString('en-US')}` : null
          ].filter(Boolean).join(' · ');
          return `<li><a href="${esc(carUrl)}">${esc(label)}</a>${meta ? ` — ${esc(meta)}` : ''}</li>`;
        }).join('') + '</ul>\n'
      : '<p>No units of this exact model are currently on the live feed. Submit a custom sourcing request or browse all makes in stock.</p>\n') +
    (models.length
      ? '<p>Models: ' + models.map(m => `<a href="${esc(BASE_URL + carLandingPath(makeName, m))}">${esc(makeName)} ${esc(m)}</a>`).join(' · ') + '</p>\n'
      : '') +
    (marketPage
      ? `<p>${marketLive
        ? `Ships to ${esc(market.country)} through ${esc(market.port)} — planning transit ${esc(market.transit)} (estimate). Duty and taxes are assessed by ${esc(market.country)}'s customs authority, never quoted by us.`
        : `This model is being sourced now: fewer than ${MODEL_MARKET_MIN_CARS} are in stock, so there is no ${esc(market.country)} page to show yet. The model page lists every unit available.`}</p>\n` +
        `<p>${esc(market.country)} import guide: <a href="${esc(BASE_URL + '/destinations/' + market.slug)}">Japan to ${esc(market.country)}</a>. Same model to: ` +
        siblingMarkets(cars, { make: makeName, model: modelName, country: market.country })
          .map(m => `<a href="${esc(BASE_URL + carLandingPath(makeName, modelName, m.country))}">${esc(m.country)}</a>`).join(' · ') + '</p>\n'
      : '') +
    `<p><a href="${esc(BASE_URL + '/inventory')}">Full Japan inventory</a> · <a href="${esc(BASE_URL + '/brands')}">Explore brands</a> · <a href="${esc(BASE_URL + '/howbuy')}">How buying works</a> · <a href="${esc(BASE_URL + '/machinery')}">China machinery</a></p>\n`;

  return renderDocument({
    title, description, url, image, alt, full,
    // A market page under its gate is a real page; under the gate it is a
    // convenience URL that must not compete with the model page.
    indexable: matches.length > 0 && !(market && modelName && !marketLive),
    jsonLd: [itemListLd, breadcrumbJsonLd(crumbs)],
    bodyHtml
  });
}

export async function carsLandingHead(req, res, injected = {}) {
  if ((req.method || 'GET') !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendPlain(res, 405, 'Method not allowed');
  }
  const make = String(req.query.carsmake || '').trim().slice(0, 60);
  const model = String(req.query.carsmodel || '').trim().slice(0, 80);
  const market = String(req.query.carsmarket || '').trim().slice(0, 60);
  const full = String(req.query.render || '') === 'full';
  if (!make) return sendHtml(res, 200, buildCarsLandingHeadHtml([], { make, model, market, full }));

  const cars = [];
  try {
    const db = injected.db || adminClient();
    const { data: listings, error: listingError } = await db.from('site_listings')
      .select('id,stock_no,make,model,year,km,fuel,tr,grade,price,image,images,status,published,sort_order')
      .eq('published', true).order('sort_order', { ascending: true }).limit(400);
    if (listingError) throw new Error(listingError.message || 'site listings unavailable');
    if (Array.isArray(listings)) cars.push(...listings);
    try {
      const dealerRows = await readAllDealerPages(db);
      cars.push(...mapDealerRows(dealerRows));
    } catch (e) {
      if (!/relation .*japan_dealer_stock.* does not exist/i.test(e?.message || '')) throw e;
    }
  } catch (e) {
    console.error('cars-landing-head:', e?.message || e);
    return sendPlain(res, 503, 'Vehicle stock temporarily unavailable');
  }
  return sendHtml(res, 200, buildCarsLandingHeadHtml(cars, { make, model, market, full }));
}
