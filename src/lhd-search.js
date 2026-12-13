// Saved searches and stock alerts for the CHINA CARS (left-hand-drive) catalogue.
//
// 2026-12-12: machinery got its alerts; China cars was the last lane without
// them. Same shape as src/machinery-search.js and for the same reason — the
// matcher is shared, the lane is data:
//
//   • the catalogue's filters become a criteria object carrying `lane: 'lhd'`;
//   • a car is handed to src/saved-search.js in the row shape it already
//     understands (make/model/body/fuel/price), so "SUV, electric, under $20k,
//     2022+" means one thing in the browser and in the nightly sweep;
//   • a match links to the car's own page — `/left-hand-drive?ref=…`, because
//     that is how the China catalogue addresses an open car (no second URL
//     shape to keep in sync).
//
// A saved search written before this file existed has no `lane`, and is read as
// a car search exactly as before: no migration, no backfill.
//
// Pure module: no DOM, no network. Unit-tested by scripts/lhd-alerts.test.mjs.

export const LHD_LANE = 'lhd';

/** The public URL of one China car — the same shape src/lhd.jsx pushes. */
export function lhdCarHref(ref) {
  const value = String(ref || '').trim();
  return value ? `/left-hand-drive?ref=${encodeURIComponent(value)}` : '/left-hand-drive';
}

/** China car (public shape from toPublicLhd) → the row shape the matcher reads. */
export function lhdSearchRow(car = {}) {
  const ref = String(car.ref || '').trim();
  const price = Number(car.price_usd ?? car.price ?? 0);
  return {
    lane: LHD_LANE,
    stock_no: ref,
    make: String(car.brand || '').trim(),
    model: String(car.model || car.name || '').trim(),
    body: String(car.body || '').trim(),
    fuel: String(car.fuel || '').trim(),
    year: car.year ?? null,
    km: Number.isFinite(Number(car.km)) && Number(car.km) > 0 ? String(car.km) : '',
    price: Number.isFinite(price) && price > 0 ? `$${Math.round(price)}` : '',
    location: 'China',
    status: String(car.availability || 'Available'),
    image: Array.isArray(car.images) && car.images[0] ? car.images[0] : (car.image || ''),
    // The lane's own public URL — the digest must never link a China car to
    // /inventory/<ref>, which is a different catalogue's address space.
    href: lhdCarHref(ref)
  };
}

/**
 * The /left-hand-drive filters → a saved-search criteria object.
 *
 * Only constraints the buyer actually set are emitted: `all` / `Any` are not
 * constraints, and the budget band is a pair of numbers (the page builds its
 * bands from live stock, so the band is only ever a range the buyer picked).
 */
export function lhdCriteria({ make = 'all', body = 'all', fuel = 'all', priceMin = null, priceMax = null, yearMin = null } = {}) {
  const clean = value => {
    const s = String(value ?? '').trim();
    return !s || /^(all|any)$/i.test(s) ? null : s;
  };
  // `null` must stay null: Number(null) is 0, and a search saved with
  // `price_max: 0` would match nothing at all, silently, forever.
  const num = v => {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) && n >= 0 ? n : null;
  };
  return {
    lane: LHD_LANE,
    make: clean(make),
    body: clean(body),
    fuel: clean(fuel),
    price_min: num(priceMin),
    price_max: num(priceMax),
    year_min: num(yearMin)
  };
}

/** Is this saved search a China-cars one? Rows without the marker are car searches. */
export function isLhdSearch(search) {
  return String(search?.criteria?.lane || '').toLowerCase() === LHD_LANE;
}
