// The LHD scraper: crawl a China LHD source, preview only.
//
// Rules it inherits from the machinery scraper (same origin, same walls):
//   • robots.txt is read first and honoured, fail-closed;
//   • one honest user agent, one second between fetches, a hard time budget;
//   • the relay ladder in fetchWithRetry() is the only rescue for a
//     datacenter-IP wall (that is where the relay key comes in);
//   • it WRITES NOTHING. The desk shows the previews, the owner unticks what
//     they do not want, and only the confirm click imports.
//
// Rules that are LHD-specific (owner decisions, 2026-11-25):
//   • a listing whose photographs carry a marketplace watermark is REJECTED,
//     not imported with the photos hidden ("option a");
//   • cheapest first — the price walk is ascending unless the desk asks
//     otherwise;
//   • nothing about the source ever reaches the public payload: the scraper
//     keeps the link internally for dedupe, toPublicLhd() drops it.
import {
  LHD_SOURCES, DEFAULT_LHD_SOURCE, normalizeLhdSource, normalizeLhdSort,
  parseLhdListing, parseLhdProduct, filterAndSortLhd, lhdListingUrl
} from '../src/lhd-source.js';
import {
  SCRAPER_UA, MAX_SCRAPER_MACHINES, SCRAPER_DELAY_MS, SCRAPER_FETCH_TIMEOUT_MS,
  ROBOTS_BLOCKED, parseRobotsTxt, robotsAllowed, fetchWithRetry, describeFetchFailure
} from './_machinery-scraper.js';
import { readLhdSettings, readLhdRows, MAX_LHD_PER_RUN, lhdNumber } from './_lhd.js';

export const LHD_PAGE_DELAY_MS = SCRAPER_DELAY_MS;
export const LHD_FETCH_TIMEOUT_MS = SCRAPER_FETCH_TIMEOUT_MS;

const normUrl = u => String(u || '').trim().toLowerCase().replace(/[?#].*$/, '');

/**
 * Crawl one source and return previews. `fetch` and `sleep` are test hooks;
 * production uses the network and the real pause.
 */
export async function runLhdScraper(db, {
  source = null,
  pages = null,
  limit = null,
  sort = null,
  maxPrice = null,
  minPhotos = null,
  markup = null,
  refresh = false,
  fetch: fetchImpl = null,
  sleep: sleepImpl = null,
  now = Date.now,
  budgetMs = 50000
} = {}) {
  const deadline = now() + Math.min(50000, Math.max(1000, budgetMs));
  let timedOut = false;
  const exhausted = () => (timedOut ||= now() >= deadline);
  const sleep = sleepImpl || (ms => new Promise(r => setTimeout(r, ms)));
  const warnings = [];
  const skipped = [];
  const previews = [];
  const stats = {
    pages: 0, links: 0, fetched: 0, watermarkRejected: 0, deduped: 0,
    priceFiltered: 0, capped: 0, robotsBlocked: 0, refreshable: 0
  };

  let settings = {};
  try { settings = await readLhdSettings(db); } catch { /* defaults */ }

  const sourceKey = normalizeLhdSource(source || settings.lhd_scraper_source);
  const spec = LHD_SOURCES[sourceKey];
  const sortOrder = normalizeLhdSort(sort || settings.lhd_scraper_sort);
  const wanted = Math.max(1, Math.min(
    MAX_LHD_PER_RUN,
    Math.floor(lhdNumber(limit ?? settings.lhd_scraper_batch, { min: 1, max: MAX_LHD_PER_RUN }) || 8)
  ));
  const minPhotoCount = Math.max(1, Math.floor(lhdNumber(minPhotos ?? settings.lhd_min_photos, { min: 1, max: 20 }) || 3));
  const maxPriceUsd = lhdNumber(maxPrice ?? settings.lhd_scraper_max_price, { min: 1, max: 10_000_000 });
  const markupPct = (() => {
    const raw = markup ?? settings.lhd_scraper_markup;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 && n <= 1 ? n : 0.12;
  })();
  const pageCount = spec.paged === false
    ? 1
    : Math.max(1, Math.min(5, Math.floor(lhdNumber(pages ?? settings.lhd_max_pages, { min: 1, max: 5 }) || 2)));
  stats.source = sourceKey;
  stats.sort = sortOrder;

  // ---- dedupe seed ---------------------------------------------------------
  let existing = [];
  try { existing = await readLhdRows(db); } catch { /* an unreadable desk must not stop a crawl */ }
  const seenUrls = new Set(existing.map(r => normUrl(r.source_url)).filter(Boolean));

  // ---- paced fetch ---------------------------------------------------------
  let fetchCount = 0;
  const doFetch = fetchImpl || ((url, opts) => fetchWithRetry(url, opts));
  async function pacedFetch(url) {
    if (exhausted() || deadline - now() <= LHD_PAGE_DELAY_MS) {
      timedOut = true;
      return { ok: false, status: 0, networkError: true, text: '', error: 'Run time budget exhausted' };
    }
    if (fetchCount > 0) await sleep(LHD_PAGE_DELAY_MS);
    fetchCount++;
    const res = await doFetch(url, { timeoutMs: Math.max(1, Math.min(LHD_FETCH_TIMEOUT_MS, deadline - now())), deadline, now });
    // Body access is normalised once, here: a transport that hands back a
    // string, a promise or a reader all become a plain string before any parser
    // sees it. (Two test transports and one relay path differ on this.)
    let text = res?.text;
    if (typeof text === 'function') text = await text().catch?.(() => '') ?? '';
    else if (text && typeof text.then === 'function') text = await text;
    return { ...res, text: typeof text === 'string' ? text : '' };
  }

  // ---- robots.txt, cached, fail-closed ------------------------------------
  const robotsCache = new Map();
  async function pathAllowed(url) {
    let u;
    try { u = new URL(url); } catch { return false; }
    if (!robotsCache.has(u.host)) {
      const res = await pacedFetch(`https://${u.host}/robots.txt`);
      robotsCache.set(u.host, res.networkError || res.status >= 500
        ? ROBOTS_BLOCKED
        : (!res.ok ? [] : parseRobotsTxt(res.text, SCRAPER_UA)));
    }
    const rules = robotsCache.get(u.host);
    if (rules === ROBOTS_BLOCKED) return false;
    return robotsAllowed(rules, u.pathname + u.search);
  }

  // ---- 1. listing pages → candidate rows ----------------------------------
  const candidates = [];
  const seenCandidate = new Set();
  for (let page = 1; page <= pageCount; page++) {
    if (exhausted()) break;
    const url = lhdListingUrl(sourceKey, page);
    if (!(await pathAllowed(url))) {
      stats.robotsBlocked++;
      warnings.push(`robots.txt disallows ${new URL(url).pathname} (or could not be read) — crawl stopped.`);
      break;
    }
    const res = await pacedFetch(url);
    if (!res.ok) {
      warnings.push(`Listing page ${page} could not be read (${describeFetchFailure(res)}).`);
      break;
    }
    stats.pages++;
    const rows = parseLhdListing(res.text, { sourceKey, baseUrl: url });
    if (!rows.length) { warnings.push(`Listing page ${page} had no product cards — markup may have changed.`); }
    for (const row of rows) {
      const key = normUrl(row.url);
      if (seenCandidate.has(key)) continue;
      seenCandidate.add(key);
      if (seenUrls.has(key)) {
        // 2026-12-11: a known car was skipped outright, which meant a bad
        // gallery could never be repaired — the crawl that would fix it never
        // looked at the car again. With `refresh` the car is re-read and comes
        // back as a preview flagged `refresh`, which the import updates in
        // place (same row, same published state, new photographs).
        if (!refresh) { stats.deduped++; skipped.push({ url: row.url, reason: 'already in the desk' }); continue; }
        stats.refreshable++;
      }
      if (maxPriceUsd && row.price_usd && row.price_usd > maxPriceUsd) {
        stats.priceFiltered++;
        skipped.push({ url: row.url, reason: `US$${row.price_usd.toLocaleString()} exceeds the ceiling` });
        continue;
      }
      candidates.push(row);
    }
  }
  stats.links = candidates.length;

  // Cheapest first is the desk's default: fetch the detail pages in price order
  // so a capped run spends its budget on the cheapest cars in the catalogue.
  const ordered = sortOrder === 'price_desc'
    ? candidates.slice().sort((a, b) => (b.price_usd ?? 0) - (a.price_usd ?? 0))
    : sortOrder === 'source'
      ? candidates
      : candidates.slice().sort((a, b) => (a.price_usd ?? Infinity) - (b.price_usd ?? Infinity));

  // ---- 2. detail pages → full previews (gallery + specs + watermark gate) --
  for (const cand of ordered) {
    if (previews.length >= wanted) { stats.capped++; continue; }
    if (exhausted()) break;
    if (!(await pathAllowed(cand.url))) { stats.robotsBlocked++; skipped.push({ url: cand.url, reason: 'robots.txt disallows this page' }); continue; }
    const res = await pacedFetch(cand.url);
    if (!res.ok) { warnings.push(`Could not read ${cand.url} (${describeFetchFailure(res)}).`); continue; }
    stats.fetched++;
    const detail = parseLhdProduct(res.text, { url: cand.url, sourceKey });
    const merged = {
      ...cand, ...detail,
      // A card's own photo is kept only if it is clean; the detail gallery
      // already has the clean set, so the card photo is a fallback for sources
      // whose detail page carries no gallery.
      images: detail.images.length ? detail.images : (cand.image ? [cand.image] : []),
      price_usd: detail.price_usd ?? cand.price_usd,
      year: detail.year ?? cand.year,
      km: detail.km ?? cand.km,
      title: detail.title || cand.title
    };
    merged.photos_rejected = (detail.photos_rejected || 0) + (cand.photos_rejected || 0);
    if (merged.photos_rejected > 0 && merged.images.length === 0) {
      stats.watermarkRejected++;
      skipped.push({ url: cand.url, reason: `photographs are watermarked (${merged.photos_rejected}) — not imported` });
      continue;
    }
    const plan = filterAndSortLhd([merged], { sort: sortOrder, maxPriceUsd, minPhotos: minPhotoCount });
    if (!plan.kept.length) {
      const reason = plan.filteredOut[0]?.reason || 'failed the desk rules';
      if (/watermark|clean photo/i.test(reason)) stats.watermarkRejected++;
      else if (/ceiling/i.test(reason)) stats.priceFiltered++;
      skipped.push({ url: cand.url, reason });
      continue;
    }
    const kept = plan.kept[0];
    previews.push({
      ...kept,
      markupPct,
      // `refresh` tells the import this car is already in the desk: update that
      // row instead of inserting a second copy.
      refresh: !!refresh && seenUrls.has(normUrl(kept.url)),
      // The desk's own ordering key; the row builder applies the markup.
      price_usd: kept.price_usd
    });
  }

  const finalPlan = filterAndSortLhd(previews, { sort: sortOrder, maxPriceUsd, minPhotos: minPhotoCount });
  const keptFinal = finalPlan.kept;
  for (const out of finalPlan.filteredOut) skipped.push({ url: out.row?.url || null, reason: out.reason });

  if (timedOut) warnings.push(refresh
    ? 'Time limit reached. The previews collected so far are complete; run again for the next batch.'
    : 'Time limit reached. The previews collected so far are complete; run again for the next batch — links already in the desk are skipped.');
  if (!keptFinal.length && !warnings.length) {
    warnings.push('No car passed the rules this run. If the source is Made-in-China, its photographs are watermarked and every listing is rejected by the owner’s rule — switch the source or paste a clean listing link.');
  }

  return {
    ok: true,
    partial: timedOut,
    source: { key: sourceKey, label: spec.label },
    previews: keptFinal,
    skipped,
    warnings,
    stats: { ...stats, previews: keptFinal.length, delays: Math.max(0, fetchCount - 1) },
    note: 'Previews only — nothing was written. Untick anything you do not want, then import the rest.'
  };
}

export default runLhdScraper;
