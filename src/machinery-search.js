// Saved searches and stock alerts for the MACHINERY catalogue.
//
// WHY THIS FILE EXISTS
// 2026-12-12 (owner: "proceed further with what's deliberately not done about
// machines"). The stock-alert system was built for cars and only for cars: it
// read site_listings + japan_dealer_stock, matched against the car criteria
// language, and mailed links to /inventory/<ref>. A machine buyer could not be
// told when a machine like theirs appeared, and a machinery search saved anyway
// would have matched nothing, silently, forever.
//
// The matcher itself is shared, not re-implemented: a machine is handed to
// src/saved-search.js in the CAR row shape (brand → make, type → body), so
// "Excavators, Sany, under $80k, 2018+" means exactly one thing in both the
// browser and the nightly sweep. What differs per lane is only:
//   • which catalogue is read (the `lane` marker on the criteria)
//   • where a match links to (the machine's own page, not /inventory)
//
// Pure module: no DOM, no network. Unit-tested by scripts/saved-searches.test.mjs.

export const MACHINERY_LANE = 'machinery';

/** Machine (public shape) → the row shape src/saved-search.js matches on. */
export function machineSearchRow(machine = {}) {
  const ref = String(machine.ref || '').trim();
  const brand = String(machine.brand || '').trim();
  const name = String(machine.name || [brand, machine.model].filter(Boolean).join(' ')).trim();
  const price = Number(machine.price_usd ?? machine.price ?? 0);
  return {
    lane: MACHINERY_LANE,
    stock_no: ref,
    // The matcher's own vocabulary, filled from the machine's:
    make: brand,
    model: name,
    body: String(machine.type || '').trim(),
    year: machine.year ?? null,
    price: Number.isFinite(price) && price > 0 ? `$${Math.round(price)}` : '',
    km: '',                       // a machine's usage is hours, never km
    hours: machine.hours ?? null,
    location: String(machine.location || machine.origin || '').trim(),
    status: String(machine.status || '').trim(),
    image: Array.isArray(machine.images) && machine.images[0] ? machine.images[0] : (machine.image || ''),
    // The one thing the car lane does not need: its own public URL. The digest
    // e-mail links a machine to /machinery/<type>/<REF>, never /inventory.
    href: ref
      ? `/machinery/${String(machine.type || 'machinery').toLowerCase()}/${encodeURIComponent(ref)}`
      : '/machinery'
  };
}

/**
 * The catalogue filters on /machinery → a saved-search criteria object.
 * `lane` travels inside the criteria JSONB, so no schema change is needed and
 * an older database without it keeps working (anything without the marker is a
 * car search, exactly as before).
 *
 * Only constraints the buyer actually set are emitted: "All" and "Any" mean no
 * constraint, and a criteria object with no constraints is not offered.
 */
export function machineryCriteria({ make = 'All', type = 'All', priceMin = null, priceMax = null, yearMin = null } = {}) {
  const clean = value => {
    const s = String(value ?? '').trim();
    return !s || /^(all|any)$/i.test(s) ? null : s;
  };
  const num = v => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : null;
  };
  return {
    lane: MACHINERY_LANE,
    make: clean(make),
    body: clean(type),
    price_min: num(priceMin),
    price_max: num(priceMax),
    year_min: num(yearMin)
  };
}

/** Is this saved search a machinery one? Tolerates rows written before the lane existed. */
export function isMachinerySearch(search) {
  return String(search?.criteria?.lane || '').toLowerCase() === MACHINERY_LANE;
}
