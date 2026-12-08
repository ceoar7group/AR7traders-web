// "Newest listed first" — one definition, shared by the car inventory and the
// machinery catalogue.
//
// 2026-11-29 (owner: "in inventory there should be an option or filter or
// sorting where newly listed cars should appear first. even by default the
// newly listed cars should show first in inventory and same goes for
// machines").
//
// Two different things were being confused before this file existed:
//
//   • "Year: newest first" sorts by the MODEL year — a 2024 car listed last
//     year came above a 2019 car added this morning. That is not "newly listed".
//   • Featuring/grouping (showroom first, then Japan stock by id) is a curated
//     order, and it put the OLDEST showroom cars at the top.
//
// "When was it listed?" is answerable from what the site actually carries:
//
//   1. a timestamp column — site_listings.created_at, machinery created_at /
//      imported_at. Best evidence, used when present;
//   2. the Goo-net stock number, which embeds the listing date as YYMMDD
//      (`0561037A30260717W002` → 2026-07-17). Imported dealer cars have no
//      timestamp of their own, so this is what puts them in order;
//   3. the reference/id sequence (AR7-MC-012 → 12, numeric ids, sort_order) as
//      the last resort, so the order is at least deterministic.
//
// Everything here is pure: no DOM, no fetch, so it can be tested directly and
// used during prerender.

const DAY = 24 * 60 * 60 * 1000;

/** A timestamp value → milliseconds, or null when it is not a date. */
export function stampOf(value) {
  if (value == null || value === '') return null;
  if (value instanceof Date) {
    const t = value.getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return null;
    // Seconds are still common in hand-written SQL; anything below 1e12 in
    // years-since-epoch terms is seconds, not milliseconds.
    return value < 1e12 ? Math.round(value * 1000) : Math.round(value);
  }
  const text = String(value).trim();
  if (!text) return null;
  if (/^\d+$/.test(text)) return stampOf(Number(text));
  // `YYYY-MM-DD`, optionally with a time — the shape Supabase returns.
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(text);
  if (iso) {
    const [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    const t = Date.UTC(y, m - 1, d);
    const back = new Date(t);
    // 2026-02-31 is not a date; Date would silently roll it into March.
    if (back.getUTCFullYear() !== y || back.getUTCMonth() !== m - 1 || back.getUTCDate() !== d) return null;
    return plausible(t) ? t : null;
  }
  const parsed = Date.parse(text);
  return Number.isFinite(parsed) && plausible(parsed) ? parsed : null;
}

function plausible(ms) {
  // A listing cannot have been created before AR7 existed, and a date in the
  // future is a data-entry slip rather than a fact.
  const earliest = Date.UTC(2000, 0, 1);
  const latest = Date.now() + 2 * DAY;
  return ms >= earliest && ms <= latest;
}

/**
 * The listing date embedded in a Goo-net stock number, or null.
 *
 * Real examples from the live stock:
 *   0561037A30260717W002 → 2026-07-17
 *   1001974A30260726W001 → 2026-07-26
 *   0208264A20260802D002 → 2026-08-02
 * The eight-digit run after the dealer code is [one digit][YY][MM][DD], so the
 * last six digits of that run are the date.
 */
export function stampFromStockNo(stockNo) {
  const text = String(stockNo || '').trim();
  if (!text) return null;
  const run = /(\d{8})/.exec(text);
  if (!run) return null;
  const ymd = run[1].slice(-6);
  const yy = Number(ymd.slice(0, 2));
  const mm = Number(ymd.slice(2, 4));
  const dd = Number(ymd.slice(4, 6));
  if (!(mm >= 1 && mm <= 12) || !(dd >= 1 && dd <= 31)) return null;
  const year = 2000 + yy;
  const ms = Date.UTC(year, mm - 1, dd);
  const check = new Date(ms);
  if (check.getUTCDate() !== dd || check.getUTCMonth() !== mm - 1) return null;
  return plausible(ms) ? ms : null;
}

/**
 * When this car / machine was listed, in milliseconds, or null if nothing on
 * the record says. Deliberately does NOT use updated_at: editing a price must
 * not push an old car back to the top of "newest".
 */
export function listedAt(item) {
  if (!item || typeof item !== 'object') return null;
  const explicit = stampOf(item.created_at)
    ?? stampOf(item.listed_at)
    ?? stampOf(item.added_at)
    ?? stampOf(item.imported_at)
    ?? stampOf(item.first_seen_at);
  if (explicit != null) return explicit;
  return stampFromStockNo(item.stock_no) ?? stampFromStockNo(item.ref);
}

/** A stable sequence for tie-breaks: numeric id, AR7-MC-012 → 12, sort_order. */
export function sequenceOf(item) {
  if (!item || typeof item !== 'object') return 0;
  const id = item.id;
  if (typeof id === 'number' && Number.isFinite(id)) return id;
  const fromRef = /(\d+)\s*$/.exec(String(item.ref || item.stock_no || ''));
  if (fromRef) return Number(fromRef[1]) || 0;
  const numericId = Number(id);
  if (String(id ?? '').trim() !== '' && Number.isFinite(numericId)) return numericId;
  const sortOrder = Number(item.sort_order);
  return Number.isFinite(sortOrder) ? sortOrder : 0;
}

/**
 * Newest listed first. Records with a known date come before records without
 * one, and everything ends in a deterministic tie-break so two renders of the
 * same stock never disagree.
 */
export function compareNewestListed(a, b) {
  const sa = listedAt(a);
  const sb = listedAt(b);
  if (sa != null && sb != null && sa !== sb) return sb - sa;
  if (sa != null && sb == null) return -1;
  if (sa == null && sb != null) return 1;
  return sequenceOf(b) - sequenceOf(a);
}

/** Oldest listed first — the same order read backwards, dates unknown last. */
export function compareOldestListed(a, b) {
  const sa = listedAt(a);
  const sb = listedAt(b);
  if (sa != null && sb != null && sa !== sb) return sa - sb;
  if (sa != null && sb == null) return -1;
  if (sa == null && sb != null) return 1;
  return sequenceOf(a) - sequenceOf(b);
}

/** Convenience: a new array, newest listed first. */
export function newestListedFirst(list) {
  return [...(Array.isArray(list) ? list : [])].sort(compareNewestListed);
}

/** True when at least one record carries a real listing date — used to keep
 *  the UI honest about what the order means. */
export function hasListingDates(list) {
  return (Array.isArray(list) ? list : []).some(item => listedAt(item) != null);
}
