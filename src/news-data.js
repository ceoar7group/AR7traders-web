// Public buyer guides & market notes (/news and /news/<slug>).
//
// The built-in articles are a resilient static fallback. Published site_articles
// rows are hydrated from /api/site-content and merged at runtime so the CRM's
// SEO desk can publish a guide without a deployment.

export const MAX_SLUG_LENGTH = 90;

import { articleCoverPath, isCoverPath } from './article-cover.js';
import { coverSceneOf } from './seo-topic-scout.js';

export function articleSlug(input) {
  const raw = typeof input === 'object' && input !== null
    ? (input.title || input.slug || '')
    : String(input || '');
  const words = String(raw)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .split('-')
    .filter(Boolean);
  if (!words.length) return '';
  let out = '';
  for (const w of words) {
    const next = out ? `${out}-${w}` : w;
    if (next.length > MAX_SLUG_LENGTH) {
      if (!out) return w.slice(0, MAX_SLUG_LENGTH);
      break;
    }
    out = next;
  }
  return out;
}

const RAW_NEWS = [
  {
    cat: 'BUYING GUIDE', date: 'Oct 09, 2026', min: 3,
    img: '/assets/covers/guide-export-documents.webp',
    title: 'Checking your Japanese vehicle export documents',
    ex: 'Check the chassis reference, consignee and destination before your car leaves Japan.',
    body: 'Start with the exact vehicle reference. Compare the chassis number on the commercial invoice, Japanese Export Certificate and available vehicle photographs. Ask for any discrepancy to be resolved in writing before payment or shipment. A model name alone is not enough to identify a particular car.\n\nConfirm the consignee name, contact details, discharge port and document delivery address with your clearing agent. The Bill of Lading records the shipment; ask whether originals or an agreed release procedure will be used. Do not assume a scan alone will release your vehicle.\n\nRequirements differ by destination. Your broker should confirm translation, pre-shipment inspection and import-approval requirements before purchase. The destination guides on this site describe the planning document pack, but they are not a substitute for current instructions from the relevant authority.\n\nKeep the quotation, payment receipts, inspection material and shipping correspondence together. Ask the export desk when each document will be available and who is responsible for each outstanding step. Destination duties, taxes, storage and registration are separate from Japan export preparation; confirm those costs with your broker.'
  },
  {
    cat: 'LOGISTICS', date: 'Oct 09, 2026', min: 3,
    img: '/assets/covers/guide-fob-cif.webp',
    title: 'Comparing FOB and CIF vehicle quotations',
    ex: 'Compare the same car, port and included costs instead of choosing the lowest headline number.',
    body: 'A useful comparison starts with the same vehicle: chassis reference, year, mileage, condition and included accessories. Two similar model names can hide very different condition or specification. Ask which inspection material supports the quoted car.\n\nAn FOB quotation covers the vehicle and agreed export preparation up to loading in Japan. A CIF quotation adds the agreed sea freight and marine insurance to the named destination port. Ask for the actual inclusions in writing rather than treating a website calculator as a binding offer.\n\nCompare the loading and discharge ports, shipping method, currency, quotation validity and payment terms. Ask whether inland transport and documentation charges are included. For insurance, confirm the cover, exclusions, excess and claims procedure; an insurance line on an invoice does not explain all of these.\n\nNeither headline figure is a complete promise of your final local cost. Your clearing agent must confirm destination handling, customs duties, local taxes, compliance work and registration. Allow for schedule changes and ask how any revised freight charge would be approved before booking. Keep the agreed quotation with your vehicle documents so every later charge can be checked against it.'
  },
  {
    cat: 'MARKET WATCH', date: 'Aug 18, 2026', min: 4,
    img: '/assets/japanese-car-auction-inspection-shipping-3.webp',
    title: 'Why Land Cruiser demand keeps climbing in Pakistan',
    ex: 'Auction prices, popular grades and what a realistic budget looks like this quarter.',
    body: 'KARACHI — Demand for the Land Cruiser family continues to outpace supply at Japanese auction houses. Grade 4.5 and above units attract strong bidding at USS Tokyo sessions, and clean 2020–2022 examples have been holding value well.\n\nFor buyers, our advice: set your maximum bid before the session, avoid pre-bid locking on high-demand lots, and ask our team to pull the auction sheet translation before you commit. Dealer-stock vehicles are reviewed from the dealer inspection notes and yard photographs.\n\nIf you are targeting the Land Cruiser family for Pakistan, ask our team for a current budget view before you set your maximum bid.'
  },
  {
    cat: 'BUYING GUIDE', date: 'Aug 11, 2026', min: 5,
    img: '/assets/covers/guide-auction-sheet.webp',
    title: 'Auction sheet decoded: what R, A and 4.5 really mean',
    ex: 'Every mark on a Japanese auction sheet explained simply — so you bid with confidence.',
    body: 'A Japanese auction sheet is a condition report written in a shorthand of its own. Grades run from S (near-new) down through 4.5, 4.0, 3.5. Subjective marks like A (minor wear), B (scratches) and the dreaded R (repair history) appear next to each panel.\n\nFor auction-sourced lots, AR7 translates the inspector sheet into plain English and flags anything our inspection team wants verified by photo before you bid. Dealer-stock vehicles are reviewed from the dealer inspection notes and yard photographs.\n\nRule of thumb: for export, aim for grade 4.0+, no R marks on structure, and always ask for underbody photos on diesel 4WD models.'
  },
  {
    cat: 'LOGISTICS', date: 'Aug 04, 2026', min: 3,
    img: '/assets/japan-vehicle-export-port-aerial-1.jpg',
    title: 'RoRo vs container: which shipping method fits your car?',
    ex: 'Costs, protection and loading windows for both methods — with sample numbers.',
    body: 'RoRo (roll-on, roll-off) is the most economical way to move a drivable car between continents, with your vehicle secured on an enclosed car-carrier deck. Container shipping adds an estimated $1,800–$2,500 on Japan–Karachi routes (a planning estimate that varies by carrier and schedule) and gives you a sealed hold.\n\nWe generally recommend RoRo for standard stock under $45,000 and containers for high-value, low-ground-clearance or multi-car orders.\n\nEvery AR7 shipment includes marine transit insurance at an estimated 1.6% of vehicle value, whether RoRo or container.'
  },
  {
    cat: 'AUCTION', date: 'Jul 28, 2026', min: 4,
    img: '/assets/covers/guide-online-auction.webp',
    title: 'How online bidding works with AR7',
    ex: 'Deposits, bid limits, translations and the exact flow from your screen to the auction floor.',
    body: '1) Place a refundable bidding deposit (for example, $500 as a typical starting estimate). 2) Browse lots with our team, pick your target and set a hard maximum. 3) We bid live at the auction house on your behalf — you watch status in the portal. 4) Win or lose, you see the result after the lot closes.\n\nAfter a win, we issue an itemized proforma invoice, arrange payment, inspect and photograph the vehicle at the Japan export yard, then book your vessel.\n\nAuction hammer prices are in Japanese yen excluding freight; our calculator estimates your CIF cost to your port before you confirm.'
  }
];

export const NEWS = RAW_NEWS.map(a => ({ ...a, slug: articleSlug(a.title) }));
export const NEWS_CATEGORIES = [...new Set(NEWS.map(a => a.cat))];

let hydratedArticles = [];
let hydrated = false;
const listeners = new Set();

function fromSiteArticle(row) {
  if (!row || typeof row !== 'object' || row.published === false) return null;
  const title = String(row.title || '').trim();
  // The canonical URL is title-derived. Ignore a stale/manual slug column so
  // editing the stored title updates public links, metadata and the sitemap in
  // one predictable way.
  const slug = articleSlug(title);
  if (!title || !slug) return null;
  return {
    id: row.id,
    cat: String(row.category || row.cat || 'BUYING GUIDE').trim(),
    date: String(row.date || row.published_at || '').trim(),
    min: Math.max(1, Number(row.read_min || row.min) || 2),
    img: String(row.image || row.img || '/assets/og/auction.jpg').trim(),
    // 2026-11-25 (owner: "a separate image for each article"): articles written
    // through the desk got a GENERATED cover composed server-side from the slug
    // (api/_article-image.js) — free, deterministic, always distinct.
    //
    // 2026-12-25 (owner screenshot of the guides index: "many recent articles
    // don't have any pictures"): that solved duplication by throwing away the
    // photograph. A generated cover is a placeholder, and a wall of placeholders
    // reads as a broken site. The rule is now: draw the real photograph when the
    // article HAS one and no other article is using it (setPublishedNews()
    // enforces the second half), and fall back to the generated cover only for
    // an article with no photo or a repeated one.
    cover: row.image || row.img ? (isCoverPath(row.image || row.img) ? String(row.image || row.img).trim() : String(row.image || row.img).trim()) : articleCoverPath(slug),
    title,
    ex: String(row.excerpt || row.ex || '').trim(),
    body: String(row.body || '').trim(),
    slug,
    sort_order: Number(row.sort_order) || 0
  };
}

/** Accept rows returned by GET /api/site-content?entity=articles. */
export function setPublishedNews(rows) {
  if (!Array.isArray(rows)) return false;
  const mapped = rows.map(fromSiteArticle).filter(Boolean);
  // One distinct picture per article (2026-12-25). Two guides shipped wearing
  // the same auction-hall photograph because the desk never re-read the article
  // list after publishing; the first article to claim a scene keeps it and
  // every later one falls back to its own generated cover, so the index can
  // never show the same picture twice and never shows a gap.
  const claimedScenes = new Set();
  for (const article of mapped) {
    const scene = coverSceneOf(article.cover);
    if (!scene) continue;
    if (claimedScenes.has(scene)) article.cover = articleCoverPath(article.slug);
    else claimedScenes.add(scene);
  }
  hydratedArticles = mapped;
  hydrated = true;
  listeners.forEach(fn => { try { fn(); } catch { /* a view may have unmounted */ } });
  return true;
}

export function subscribePublishedNews(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getPublishedNews() {
  const fallback = new Map(NEWS.map(article => [article.slug, article]));
  if (hydrated) {
    const liveSlugs = new Set(hydratedArticles.map(article => article.slug));
    // DB content wins when the title/slug already exists, so the CRM can edit a
    // seeded guide; new guides appear first, in the editorial sort order.
    const ordered = [...hydratedArticles].sort((a, b) => a.sort_order - b.sort_order || a.title.localeCompare(b.title));
    return [...ordered, ...NEWS.filter(article => !liveSlugs.has(article.slug))].map(article => ({...fallback.get(article.slug), ...article}));
  }
  return NEWS;
}

export function getNewsCategories() {
  return [...new Set(getPublishedNews().map(article => article.cat).filter(Boolean))];
}

export function articleBySlug(slug, list = getPublishedNews()) {
  if (slug == null || slug === '') return null;
  let decoded = String(slug).trim();
  try { decoded = decodeURIComponent(decoded); } catch { /* keep raw */ }
  const norm = articleSlug(decoded);
  if (!norm) return null;
  return (list || []).find(a => a && articleSlug(a.title) === norm) || null;
}

export function articleSeo(article) {
  if (!article || !article.title) return null;
  const slug = articleSlug(article.title);
  const rawDesc = String(article.excerpt || article.ex || article.body || '').trim();
  const description = rawDesc.length > 160 ? rawDesc.slice(0, 157).trimEnd() + '…' : rawDesc;
  // The brand suffix is a nicety, not a requirement: when it would push the
  // <title> past Google's ~60-character display cutoff (2026-11-07 crawl
  // flagged two long guide titles), the article title stands alone. The slug
  // derives from article.title, so this never changes a URL.
  const withBrand = `${article.title} | AR7 Traders`;
  return {
    title: withBrand.length > 60 ? article.title : withBrand,
    description,
    canonicalPath: `/news/${encodeURIComponent(slug)}`,
    ogImage: article.img || article.image || '/assets/og/auction.jpg',
    ogType: 'article'
  };
}
