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
  parseLhdListing, parseLhdProduct, filterAndSortLhd, lhdListingUrl,
  lhdSearchUrl, lhdMatchesQuery, lhdSitemapCandidates, parseLhdSitemap,
  lhdGalleryApiUrl, lhdApiGalleryPhotos, lhdProductSlug, pickLhdGallery, splitLhdPhotos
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
  // 2026-12-13 (owner): "like the japan car scraper this china car scraper
  // should have option to search and scrap cars via mentioning the car's name".
  // A query crawls the SOURCE's own product search instead of its catalogue,
  // and only cards that actually mention the name are read.
  query = null,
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
    priceFiltered: 0, capped: 0, robotsBlocked: 0, refreshable: 0,
    queryFiltered: 0, noPhoto: 0, photoShort: 0,
    // 2026-12-14: what the catalogue-walk fallback did, so the desk can show it.
    stalled: 0, sitemap: 0, sitemapUrls: 0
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
  // 2026-12-14: the walk used to ask the source for `/page/2/`, take whatever
  // came back and stop. On bymotorcar that page answers with page 1's sixteen
  // cars again (the catalogue is one script-driven page with a "Load More
  // Vehicles" button and 287 vehicles behind it), so the crawl deduped them,
  // found nothing new, and every run ended "16 listings skipped — 16× already in
  // the desk". Two changes:
  //   • a page that adds no card the run has not already seen is a STALL — the
  //     source is not paging — and the walk stops instead of pretending;
  //   • when a run still has fewer new cars than it was asked for, it reads the
  //     source's product sitemap and takes the addresses from there (see
  //     lhdSitemapCandidates in src/lhd-source.js). Price and gallery are read
  //     from each product page exactly as before, so every desk rule still
  //     applies.
  const candidates = [];
  const seenCandidate = new Set();
  const nameQuery = String(query || '').trim();
  if (nameQuery && !lhdSearchUrl(sourceKey, nameQuery, 1)) {
    warnings.push(`${spec.label} has no product search the desk can use — the name search needs the bymotorcar source, or clear the box to crawl the catalogue.`);
  }
  const searchMode = !!nameQuery && !!lhdSearchUrl(sourceKey, nameQuery, 1);
  // A name search reads the first page of the source's results and stops: the
  // operator asked for one car, not for a catalogue walk.
  const pagesToWalk = searchMode ? 1 : pageCount;
  // Beyond the operator's page count the walk may continue while it has not yet
  // seen a single car that is outside the desk — that is the case where stopping
  // early is what "imports nothing".
  const walkCap = Math.min(9, pageCount + 4);
  let cardsOutsideDesk = 0;

  function consider(row) {
    const key = normUrl(row.url);
    if (!key || seenCandidate.has(key)) return false;
    seenCandidate.add(key);
    // A search result page can also carry "related" products. Only the cards
    // that mention the name the operator typed are this search's answers.
    if (searchMode && !lhdMatchesQuery(row, nameQuery)) {
      stats.queryFiltered++;
      skipped.push({ url: row.url, reason: `does not mention "${nameQuery}"` });
      return false;
    }
    if (seenUrls.has(key)) {
      // 2026-12-11: a known car was skipped outright, which meant a bad gallery
      // could never be repaired — the crawl that would fix it never looked at
      // the car again. With `refresh` the car is re-read and comes back as a
      // preview flagged `refresh`, which the import updates in place (same row,
      // same published state, new photographs).
      if (!refresh) { stats.deduped++; skipped.push({ url: row.url, reason: 'already in the desk' }); return false; }
      stats.refreshable++;
    }
    if (maxPriceUsd && row.price_usd && row.price_usd > maxPriceUsd) {
      stats.priceFiltered++;
      skipped.push({ url: row.url, reason: `US$${row.price_usd.toLocaleString()} exceeds the ceiling` });
      return false;
    }
    candidates.push(row);
    cardsOutsideDesk++;
    return true;
  }

  const walked = new Set();
  for (let page = 1; page <= (searchMode ? 1 : walkCap); page++) {
    if (exhausted()) break;
    // Past the requested page count, only keep walking while nothing new has
    // turned up: that is the "the source is not paging" case, and the sitemap
    // below is the better lever.
    if (page > pagesToWalk && cardsOutsideDesk > 0) break;
    const url = searchMode ? lhdSearchUrl(sourceKey, nameQuery, page) : lhdListingUrl(sourceKey, page);
    if (walked.has(normUrl(url))) { stats.stalled++; break; }
    walked.add(normUrl(url));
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
    let fresh = 0;
    for (const row of rows) if (consider(row)) fresh++;
    // Page 1 with every car already in the desk is normal (it is the everyday
    // state of a full desk). A LATER page that adds nothing at all means the
    // source served the same list again — it is not paging.
    if (!fresh && page > 1) { stats.stalled++; break; }
  }

  // ---- 1b. the product sitemap, when the pages will not advance -----------
  let sitemapNote = null;
  if (!searchMode && candidates.length < wanted && !exhausted()) {
    const MAX_SITEMAP_URLS = 120;
    const sitemapErrors = [];
    const productUrls = [];
    for (const seed of lhdSitemapCandidates(sourceKey)) {
      if (exhausted() || productUrls.length >= MAX_SITEMAP_URLS) break;
      if (!(await pathAllowed(seed))) { stats.robotsBlocked++; sitemapErrors.push(`${new URL(seed).pathname} is disallowed by robots.txt`); continue; }
      const res = await pacedFetch(seed);
      if (!res.ok) { sitemapErrors.push(`${new URL(seed).pathname} (${describeFetchFailure(res)})`); continue; }
      stats.sitemap++;
      const parsed = parseLhdSitemap(res.text, { baseUrl: seed, sourceKey });
      productUrls.push(...parsed.products);
      for (const child of parsed.children) {
        if (productUrls.length >= MAX_SITEMAP_URLS || exhausted()) break;
        if (!(await pathAllowed(child))) continue;
        const childRes = await pacedFetch(child);
        if (!childRes.ok) continue;
        stats.sitemap++;
        productUrls.push(...parseLhdSitemap(childRes.text, { baseUrl: child, sourceKey }).products);
      }
    }
    const unique = [...new Set(productUrls)].slice(0, MAX_SITEMAP_URLS);
    stats.sitemapUrls = unique.length;
    for (const url of unique) {
      // The address is all a sitemap knows; the product page supplies the title,
      // price, photographs and specs — and the same watermark and desk rules.
      consider({ source: sourceKey, url, title: '', brand: '', model: '', image: null, photos_rejected: 0 });
    }
    if (unique.length) {
      sitemapNote = stats.stalled
        ? `The catalogue's own pages stop at page 1 — page 2 returned the same cars — so the crawl continued from the ${spec.label} product sitemap (${unique.length} addresses).`
        : `The crawl continued from the source's product sitemap (${unique.length} addresses) because the catalogue pages did not yield enough new cars.`;
      warnings.push(sitemapNote);
    } else if (sitemapErrors.length && !candidates.length) {
      warnings.push(`The product sitemap could not be read either: ${sitemapErrors.join('; ')}.`);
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
    // ---- 2b. a page that carries only its featured photograph ---------------
    // 2026-12-18 (owner, third report of the same fault): the source's theme now
    // draws a car's photographs with JavaScript. The served product page holds
    // the featured image and nothing else, so the page read honestly returns one
    // photograph — and the desk showed "1 of 1 photograph(s) kept" for every car
    // while the site itself showed six. The addresses are read from the source's
    // own product data (the store API the page draws from: public, no key, and
    // allowed by its robots.txt), then handled like any other set — watermark
    // rule, originals, de-duplication, same order. Only a thin page is re-read,
    // so a normal catalogue costs exactly one request per car as before.
    if (detail.images.length < 2) {
      const apiUrl = lhdGalleryApiUrl(sourceKey, cand.url);
      if (apiUrl && (await pathAllowed(apiUrl))) {
        const apiRes = await pacedFetch(apiUrl);
        if (apiRes.ok) {
          const apiPhotos = lhdApiGalleryPhotos(apiRes.text);
          const fromApi = pickLhdGallery(apiPhotos, { slug: lhdProductSlug(cand.url), max: 12 });
          if (fromApi.length > detail.images.length) {
            const { rejected: apiRejected, dropped: apiDropped } = splitLhdPhotos(apiPhotos);
            detail.images = fromApi;
            detail.gallery_source = 'api';
            detail.photos_rejected = (detail.photos_rejected || 0) + apiRejected.length;
            detail.photos_dropped = [...(Array.isArray(detail.photos_dropped) ? detail.photos_dropped : []), ...apiDropped].slice(0, 12);
          }
        }
      }
    }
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
    merged.photos_dropped = Array.isArray(detail.photos_dropped) ? detail.photos_dropped : [];
    if (!merged.images.length) {
      // Say what was actually there. "Watermarked" is a verdict; this is a
      // report — a page with no photographs at all is a different fault from a
      // page whose photographs are all marked, and the desk must not confuse
      // the two (owner report, 2026-12-13).
      const why = [...new Set(merged.photos_dropped.map(d => d.reason).filter(Boolean))].slice(0, 2).join('; ');
      if (merged.photos_rejected > 0) stats.watermarkRejected++;
      stats.noPhoto++;
      skipped.push({
        url: cand.url,
        reason: merged.photos_rejected > 0
          ? `no publishable photograph — ${merged.photos_rejected} left out (${why || 'marked copy'})`
          : 'no photograph on the page — the gallery may be rendered by a script this crawl cannot run'
      });
      continue;
    }
    const plan = filterAndSortLhd([merged], { sort: sortOrder, maxPriceUsd, minPhotos: minPhotoCount });
    if (!plan.kept.length) {
      const reason = plan.filteredOut[0]?.reason || 'failed the desk rules';
      if (/no publishable photograph/i.test(reason)) stats.noPhoto++;
      else if (/ceiling/i.test(reason)) stats.priceFiltered++;
      skipped.push({ url: cand.url, reason });
      continue;
    }
    const kept = plan.kept[0];
    if (kept.photoShort) stats.photoShort++;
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
  // ---- why nothing came back (2026-12-13) --------------------------------
  // The old text here asserted a cause ("its photographs are watermarked") no
  // matter what had actually happened, which is how a gallery the crawl could
  // not see was reported to the owner as a watermark. The notes are now built
  // from the skip list itself: a count per reason, most common first.
  const reasonCounts = new Map();
  for (const item of skipped) {
    const reason = String(item?.reason || '').replace(/US\$[\d,]+/g, 'US$…').replace(/\d+/g, 'N');
    reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1);
  }
  const diagnosis = [...reasonCounts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);
  if (!keptFinal.length) {
    const where = searchMode ? `“${nameQuery}”` : 'this run';
    if (diagnosis.length) {
      const top = diagnosis[0];
      // The most common cause deserves the action that fixes it: if every
      // car was already here, "skipped" alone looks like a broken crawl.
      const remedy = /already in the desk/i.test(top.reason)
        ? ' Tick "Refresh cars already in the desk" to re-read them and repair their galleries.'
        : '';
      warnings.push(`Nothing came back for ${where}: ${skipped.length} listing${skipped.length === 1 ? '' : 's'} skipped — ${top.count} × ${top.reason}${diagnosis.length > 1 ? `, and ${skipped.length - top.count} more for other reasons` : ''}.${remedy}`);
    } else if (!warnings.length) {
      warnings.push(`The crawl reached ${stats.pages} listing page${stats.pages === 1 ? '' : 's'} and found no car to preview — the source may have changed its markup.`);
    }
  } else if (stats.photoShort) {
    warnings.push(`${stats.photoShort} car${stats.photoShort === 1 ? '' : 's'} came back with fewer photographs than the desk prefers. They are previewed anyway — untick any you would rather not list.`);
  }

  return {
    ok: true,
    partial: timedOut,
    source: { key: sourceKey, label: spec.label },
    query: searchMode ? nameQuery : null,
    previews: keptFinal,
    skipped,
    warnings,
    // The skip ledger, most common reason first: the desk renders it, so "0 cars
    // ready" always comes with its own explanation.
    diagnosis,
    stats: { ...stats, previews: keptFinal.length, delays: Math.max(0, fetchCount - 1) },
    note: searchMode
      ? `Preview only, for the name “${nameQuery}” — nothing was written. Untick anything you do not want, then import the rest.`
      : 'Previews only — nothing was written. Untick anything you do not want, then import the rest.'
  };
}

export default runLhdScraper;
