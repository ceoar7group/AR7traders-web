// The LHD desk's data layer: table name, settings, row shaping, dedupe,
// import and the public read. Kept separate from the scraper so the public
// page never pays for crawl code and the scraper never writes anything (only
// the operator's confirm does, exactly like the machinery desk).
import {
  LHD_SOURCES, DEFAULT_LHD_SOURCE, normalizeLhdSource, normalizeLhdSort,
  filterAndSortLhd, toPublicLhd, lhdRef, splitLhdPhotos, sanitiseLhdText, lhdPhotoAttempts,
  LHD_FORBIDDEN_PUBLIC_KEYS
} from '../src/lhd-source.js';

export const LHD_TABLE = 'lhd_cars';

/**
 * Where imported LHD photographs are mirrored. Supplier-hosted URLs are NEVER
 * published: a public card that pointed at the supplier's CDN would name the
 * source in plain sight, which is exactly what the owner asked us not to do.
 * Every photograph is copied into this bucket at import time and the public
 * payload carries only our own URLs.
 */
export const LHD_BUCKET = 'lhd-photos';
export const LHD_PHOTO_MAX_BYTES = 6 * 1024 * 1024;

/** How many previews one crawl may return to the desk. */
export const MAX_LHD_PER_RUN = 16;

/** Defaults; every one is overridable from CRM → LHD desk → Importer rules. */
export const LHD_DEFAULTS = {
  lhd_scraper_source: DEFAULT_LHD_SOURCE,
  lhd_scraper_sort: 'price_asc',
  lhd_scraper_max_price: '',
  lhd_scraper_batch: '8',
  lhd_min_photos: '3',
  lhd_scraper_markup: '0.12',
  lhd_max_pages: '2'
};

const SETTING_KEYS = Object.keys(LHD_DEFAULTS);

/**
 * Settings with defaults applied. A settings table that cannot be read must
 * not stop a crawl or a page render — the defaults are the safe answer.
 */
export async function readLhdSettings(db) {
  const out = { ...LHD_DEFAULTS };
  try {
    const { data } = await db.from('site_settings').select('key,value').in('key', SETTING_KEYS);
    for (const row of Array.isArray(data) ? data : []) {
      if (row && row.key && row.value !== null && row.value !== undefined) out[row.key] = String(row.value);
    }
  } catch { /* defaults stand */ }
  return out;
}

/** Numeric setting with a floor/ceiling, or null when blank. */
export function lhdNumber(value, { min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, n));
}

/** Published (marked-up) price. Round to the nearest US$50 so it reads as a quote. */
export function lhdListPriceUsd(sourcePriceUsd, markupPct = 0) {
  const base = Number(sourcePriceUsd);
  if (!Number.isFinite(base) || base <= 0) return null;
  const m = Number(markupPct);
  const withMarkup = base * (1 + (Number.isFinite(m) && m > 0 ? m : 0));
  return Math.max(50, Math.round(withMarkup / 50) * 50);
}

/**
 * Copy supplier photographs into our bucket. Returns the URLs we own plus the
 * ones that could not be copied. A non-image, an oversize file or a failed
 * download is reported, never guessed at — and a car whose photographs cannot
 * be copied is not imported (owner's watermark rule: no clean, owned photo →
 * no public card).
 */
export async function mirrorLhdPhotos(db, images, { ref = 'lhd', fetchImpl = null, max = 12 } = {}) {
  const doFetch = fetchImpl || ((u, o) => globalThis.fetch(u, o));
  const copied = [];
  const failed = [];
  const list = (Array.isArray(images) ? images : []).slice(0, max);
  for (let i = 0; i < list.length; i++) {
    const src = String(list[i] || '');
    if (!src) continue;
    // The original upload first; the derivative the product page actually
    // displayed as the fallback. A 404 on the untouched file used to cost the
    // whole photograph, which is how the gallery ended up thin.
    let lastReason = '';
    for (const attempt of lhdPhotoAttempts(src)) {
      try {
        const res = await doFetch(attempt, { signal: AbortSignal.timeout(12000), headers: { accept: 'image/*' } });
        if (!res || res.ok === false) { lastReason = `HTTP ${res?.status || 0}`; continue; }
        const type = String(res.headers?.get?.('content-type') || 'image/jpeg').split(';')[0].trim().toLowerCase();
        if (!/^image\/(jpeg|jpg|png|webp|avif)$/.test(type)) { lastReason = `not an image tube: ${type}`; continue; }
        const buf = new Uint8Array(await res.arrayBuffer());
        if (!buf.byteLength) { lastReason = 'empty body'; continue; }
        if (buf.byteLength > LHD_PHOTO_MAX_BYTES) { lastReason = 'too large'; continue; }
        const ext = type.includes('png') ? 'png' : type.includes('webp') ? 'webp' : type.includes('avif') ? 'avif' : 'jpg';
        const path = `${LHD_BUCKET}/${ref}-${String(i + 1).padStart(2, '0')}.${ext}`;
        const up = await db.storage.from(LHD_BUCKET).upload(path, buf, { contentType: type, upsert: true });
        if (up?.error) { lastReason = up.error.message || 'upload failed'; continue; }
        const { data } = db.storage.from(LHD_BUCKET).getPublicUrl(path);
        if (!data?.publicUrl) { lastReason = 'no public url'; continue; }
        copied.push(data.publicUrl);
        lastReason = '';
        break;
      } catch (err) {
        lastReason = err?.message || String(err);
      }
    }
    if (lastReason) failed.push({ src, reason: lastReason });
  }
  return { copied, failed };
}

/** A stable, human reference: the table's serial, zero-padded. */
export function lhdRowRef(serial) {
  const n = Number(serial);
  return Number.isFinite(n) ? `AR7-LHD-${String(Math.round(n)).padStart(4, '0')}` : 'AR7-LHD';
}

/**
 * Preview record → row. The row keeps `source_url` and `source_price_usd` for
 * the desk (dedupe, audit); toPublicLhd() never emits either of them.
 */
export function lhdPreviewToRow(preview, { markupPct = 0, addedBy = null } = {}) {
  const photos = splitLhdPhotos(preview?.images || (preview?.image ? [preview.image] : []));
  const list = lhdListPriceUsd(preview?.price_usd, markupPct);
  return {
    ref: null,
    title: sanitiseLhdText(preview?.title || '', { max: 140 }),
    brand: sanitiseLhdText(preview?.brand || '', { max: 40 }),
    model: sanitiseLhdText(preview?.model || '', { max: 80 }),
    year: Number(preview?.year) || null,
    km: Number.isFinite(Number(preview?.km)) ? Number(preview.km) : null,
    fuel: sanitiseLhdText(preview?.fuel || '', { max: 30 }) || null,
    body: sanitiseLhdText(preview?.body || '', { max: 30 }) || null,
    transmission: sanitiseLhdText(preview?.transmission || '', { max: 30 }) || null,
    engine: sanitiseLhdText(preview?.engine || '', { max: 24 }) || null,
    steering: 'LHD',
    price_usd: list,
    source_price_usd: Number.isFinite(Number(preview?.price_usd)) ? Number(preview.price_usd) : null,
    images: photos.clean,
    photos_rejected: photos.rejected.length,
    summary: sanitiseLhdText(preview?.summary || '', { max: 400 }),
    location: 'China',
    published: true,
    status: 'Available',
    // Internal provenance. Never part of the public payload.
    source: normalizeLhdSource(preview?.source),
    source_url: String(preview?.url || '').trim() || null,
    added_by: addedBy
  };
}

/**
 * Operator edits made in the preview, applied to the row BEFORE validation.
 *
 * The desk shows every photograph a preview carries and lets the operator
 * untick any of them, and it lets them set the public price before the car is
 * written. Both are the operator's decision, so they land here — but the
 * watermark rule is not negotiable: an unticked photo disappears, and a photo
 * that is still marked is still dropped, whatever the desk sent back.
 */
export function applyLhdPreviewEdits(row, preview) {
  if (!row || !preview) return row;
  const kept = Array.isArray(preview.keep_images) ? preview.keep_images.filter(u => typeof u === 'string' && u.trim()) : null;
  if (kept) {
    const split = splitLhdPhotos(kept);
    row.images = split.clean;
    row.photos_rejected = split.rejected.length;
  }
  const price = Number(preview.list_price_usd);
  if (Number.isFinite(price) && price > 0) {
    // Rounded to the same US$50 step as every other LHD quote, so an edited
    // price does not look like a different kind of number on the page.
    row.price_usd = Math.max(50, Math.round(price / 50) * 50);
  }
  return row;
}

/**
 * The fields a person may change on a car already on the desk.
 *
 * 2026-12-12 (owner: "the chinese car desk doesnt have editing option"). Until
 * now the desk could import, hide, publish and delete — fixing a wrong mileage
 * or a mistyped price meant deleting the car and re-importing it, which also
 * threw away its reference and its gallery. Manual editing is deliberately
 * narrower than the row: provenance (`source_url`, `source_price_usd`, `ref`,
 * `source`, `added_by`) is never writable from the desk, so an edit cannot
 * rewrite where a car came from or what the supplier asked for it.
 */
export const LHD_EDITABLE_FIELDS = [
  'title', 'brand', 'model', 'year', 'km', 'fuel', 'body', 'transmission',
  'engine', 'price_usd', 'summary', 'published', 'images'
];

/** A photograph may only ever be one of OUR bucket's files. */
export function isOwnLhdPhoto(src) {
  const url = String(src || '').trim();
  if (!url) return false;
  return url.includes(`/public/${LHD_BUCKET}/`) || url.includes(`/${LHD_BUCKET}/`);
}

/**
 * Patch → column changes, with the desk's rules applied.
 *
 * Returns { changes, problems, dropped }. `problems` non-empty means the save
 * must be refused with those messages shown verbatim. `dropped` lists
 * photographs that were refused (a supplier URL, a watermarked file), so the
 * desk can say what happened instead of silently losing them.
 */
export function lhdEditorChanges(current, patch) {
  const row = current && typeof current === 'object' ? current : {};
  const input = patch && typeof patch === 'object' ? patch : {};
  const changes = {};
  const problems = [];
  const dropped = [];

  const text = (value, max) => sanitiseLhdText(String(value || ''), { max });
  const has = key => Object.prototype.hasOwnProperty.call(input, key);

  for (const [key, max] of [['brand', 40], ['model', 80], ['fuel', 30], ['body', 30], ['transmission', 30], ['engine', 24], ['summary', 400]]) {
    if (has(key)) changes[key] = text(input[key], max) || null;
  }
  if (has('title')) changes.title = text(input.title, 140) || null;

  if (has('year')) {
    const year = Number(input.year);
    const ceiling = new Date().getFullYear() + 1;
    if (!Number.isFinite(year) || year < 1950 || year > ceiling) {
      problems.push(`Model year must be between 1950 and ${ceiling}.`);
    } else changes.year = Math.round(year);
  }

  if (has('km')) {
    const km = Number(input.km);
    if (input.km === '' || input.km === null) changes.km = null;
    else if (!Number.isFinite(km) || km < 0 || km > 2_000_000) problems.push('Mileage must be a whole number of kilometres.');
    else changes.km = Math.round(km);
  }

  if (has('price_usd')) {
    const price = Number(input.price_usd);
    // Same US$50 step as every other LHD quote, so an edited price is not a
    // different kind of number from an imported one.
    if (!Number.isFinite(price) || price <= 0) problems.push('The price must be a positive amount in US dollars.');
    else changes.price_usd = Math.max(50, Math.round(price / 50) * 50);
  }

  if (has('published')) changes.published = input.published !== false;

  if (has('images')) {
    const listed = Array.isArray(input.images) ? input.images : [];
    const kept = [];
    for (const raw of listed) {
      const src = String(raw || '').trim();
      if (!src) continue;
      // Our own storage only: a supplier URL here would publish the source's
      // host on the card, which the owner's anonymity rule forbids.
      if (!isOwnLhdPhoto(src)) { dropped.push(src); continue; }
      const split = splitLhdPhotos([src]);
      if (!split.clean.length) { dropped.push(src); continue; }
      if (!kept.includes(src)) kept.push(src);
    }
    // A published card IS a photograph (toPublicLhd refuses a photoless row),
    // so a live car may never be left with an empty gallery. A hidden car may:
    // that is how an operator parks a car whose photos all had to go.
    const wantPublished = changes.published !== undefined ? changes.published : row.published !== false;
    if (!kept.length && wantPublished) problems.push('A published car needs at least one photograph — keep one, or untick Published first.');
    else changes.images = kept.slice(0, 20);
  }

  // A nameless car cannot render: fall back to brand + model, or refuse.
  if (has('brand') || has('model') || has('title')) {
    const brand = changes.brand !== undefined ? changes.brand : row.brand;
    const model = changes.model !== undefined ? changes.model : row.model;
    const title = changes.title !== undefined ? changes.title : row.title;
    if (!title && !(brand && model)) problems.push('Give the car a brand and a model (or a title) before saving.');
  }

  return { changes, problems, dropped };
}

/**
 * Reasons a preview cannot be imported (empty array = importable).
 *
 * 2026-12-13 (owner report): the desk refused a car that had ONE clean
 * photograph, saying it "needs 3 watermark-free photo(s)" — which reads as a
 * watermark verdict and was not one. A car is importable when it has at least
 * one publishable photograph. `minPhotos` is still accepted, but it is a
 * PREFERENCE now: lhdThinGallery() reports the shortfall so the desk can say
 * "1 photo — the source page shows one" and let the operator decide.
 */
export function validateLhdRow(row, { minPhotos = 3 } = {}) {
  const errors = [];
  if (!row || typeof row !== 'object') return ['not a row'];
  if (!row.title && !(row.brand && row.model)) errors.push('no name');
  if (!(Number(row.price_usd) > 0)) errors.push('no price');
  if (!Number(row.year)) errors.push('no model year');
  const photos = Array.isArray(row.images) ? row.images : [];
  if (!photos.length) {
    errors.push('no publishable photograph — every photograph on the page was a logo, a banner or a marked copy');
  }
  return errors;
}

/** The note a thin gallery earns — a sentence for the desk, or null. */
export function lhdThinGallery(row, { minPhotos = 3 } = {}) {
  const photos = Array.isArray(row?.images) ? row.images : [];
  const wanted = Math.max(1, Math.floor(Number(minPhotos) || 1));
  if (photos.length >= wanted) return null;
  return `only ${photos.length} publishable photograph${photos.length === 1 ? '' : 's'} (the desk prefers ${wanted})`;
}

const normUrl = u => String(u || '').trim().toLowerCase().replace(/[?#].*$/, '');

/** Rows already in the desk, for dedupe. */
export async function readLhdRows(db, { publishedOnly = false } = {}) {
  let q = db.from(LHD_TABLE).select('*');
  if (publishedOnly) q = q.eq('published', true);
  const { data, error } = await q;
  if (error) throw error;
  return Array.isArray(data) ? data : [];
}

/**
 * Write the previews the operator kept. Dedupes by source link and by
 * brand+model+year, so a second run of the same crawl cannot double-list a car.
 * Nothing is deleted here; the desk's Unpublish is the only way off the page.
 */
export async function importLhdPreviews(db, previews, {
  markupPct = 0, minPhotos = 3, addedBy = null, fetchImpl = null, mirror = true, refresh = false
} = {}) {
  const existing = await readLhdRows(db);
  const seenUrls = new Set(existing.map(r => normUrl(r.source_url)).filter(Boolean));
  const seenKeys = new Set(existing.map(r => dedupeKey(r)).filter(Boolean));
  const byUrl = new Map(existing.map(r => [normUrl(r.source_url), r]).filter(([u]) => u));
  const created = [];
  const refreshed = [];
  const skipped = [];
  const invalid = [];
  // Imported, but with fewer pictures than the desk would like. Reported, never
  // refused: the car is real and its photographs are clean.
  const thin = [];

  for (const preview of Array.isArray(previews) ? previews : []) {
    const row = applyLhdPreviewEdits(lhdPreviewToRow(preview, { markupPct, addedBy }), preview);
    const problems = validateLhdRow(row, { minPhotos });
    if (problems.length) { invalid.push({ preview, problems }); continue; }
    const galleryNote = lhdThinGallery(row, { minPhotos });
    if (galleryNote) thin.push({ url: preview?.url || null, note: galleryNote });
    const key = dedupeKey(row);
    const url = normUrl(row.source_url);
    const known = url ? byUrl.get(url) : null;
    // 2026-12-11: a car that is already in the desk can now be repaired in
    // place — same row, same reference, same published state — when the desk
    // asked for a refresh. Without the flag the old skip stands.
    if (known && (refresh || preview?.refresh)) {
      const photos = await (async () => {
        if (!mirror) return { copied: row.images, failed: [] };
        // A stable storage prefix per row means a refresh overwrites the old
        // photographs instead of leaving orphans behind.
        return mirrorLhdPhotos(db, row.images, { ref: `lhd-${known.id}`, fetchImpl });
      })();
      if (!photos.copied.length) { invalid.push({ preview, problems: ['photographs could not be copied — the existing row was left alone'] }); continue; }
      const patch = {
        title: row.title, brand: row.brand, model: row.model, year: row.year, km: row.km,
        fuel: row.fuel, body: row.body, transmission: row.transmission, engine: row.engine,
        steering: row.steering,
        price_usd: row.price_usd, source_price_usd: row.source_price_usd,
        images: photos.copied, photos_rejected: row.photos_rejected,
        photos_mirrored: photos.copied.length, photos_failed: photos.failed.length,
        summary: row.summary, source: row.source, source_url: row.source_url || known.source_url,
        source_last_seen_at: new Date().toISOString(), updated_at: new Date().toISOString()
      };
      const { data, error } = await db.from(LHD_TABLE).update(patch).eq('id', known.id).select('*').single();
      if (error) { invalid.push({ preview, problems: [error.message] }); continue; }
      if (key) seenKeys.add(key);
      refreshed.push(data);
      continue;
    }
    if ((url && seenUrls.has(url)) || (key && seenKeys.has(key))) {
      skipped.push({ preview, reason: 'already in the desk' });
      continue;
    }
    // Photographs are copied into our own bucket first: after this line the row
    // has no supplier URL anywhere in it, so nothing downstream can publish one.
    if (mirror) {
      const mirrored = await mirrorLhdPhotos(db, row.images, { ref: `lhd-${Date.now()}-${created.length}`, fetchImpl });
      if (!mirrored.copied.length) {
        invalid.push({ preview, problems: ['photographs could not be copied — nothing to publish'] });
        continue;
      }
      row.images = mirrored.copied;
      row.photos_mirrored = mirrored.copied.length;
      row.photos_failed = mirrored.failed.length;
    }
    const { data, error } = await db.from(LHD_TABLE).insert(row).select('*').single();
    if (error) { invalid.push({ preview, problems: [error.message] }); continue; }
    if (url) seenUrls.add(url);
    if (key) seenKeys.add(key);
    created.push(data);
  }
  return { created, refreshed, skipped, invalid, thin };
}

/**
 * Storage hygiene (owner, 2026-12-12: "clear extra storage by removing cache or
 * other unnecessary things and make sure any function or anything on web must
 * not get affected").
 *
 * Every photograph this desk imports is a COPY in our own bucket, and a copy
 * stops being referenced the moment a car's gallery is rebuilt, a car is
 * deleted, or a junk photo is dropped. Nothing ever cleaned those up before, so
 * the bucket slowly filled with files no row points at.
 *
 * The rule is deliberately one-sided: a file is only removed when NO row —
 * published or hidden — references it. The objects the site actually serves are
 * never touched, and the report says how many it found and how much they weigh,
 * so an operator can dry-run it first.
 */
export async function pruneLhdPhotos(db, { dryRun = true, limit = 1000 } = {}) {
  const rows = await readLhdRows(db);
  const keep = new Set();
  for (const row of rows) {
    const images = Array.isArray(row?.images) ? row.images : [];
    for (const url of images) {
      const marker = `/public/${LHD_BUCKET}/`;
      const at = String(url || '').indexOf(marker);
      if (at >= 0) keep.add(String(url).slice(at + marker.length));
    }
  }

  // Objects live one folder down inside the bucket (lhd-photos/<file>).
  const listed = await db.storage.from(LHD_BUCKET).list(LHD_BUCKET, { limit });
  if (listed?.error) throw new Error(listed.error.message || 'could not list the photo bucket');
  const objects = Array.isArray(listed?.data) ? listed.data : [];
  const orphans = objects
    .map(o => ({
      name: `${LHD_BUCKET}/${o.name}`,
      size: Number(o?.metadata?.size) || 0
    }))
    .filter(o => !keep.has(o.name));

  const bytes = orphans.reduce((sum, o) => sum + o.size, 0);
  if (dryRun || !orphans.length) {
    return { dryRun, kept: keep.size, scanned: objects.length, removed: [], removedBytes: 0, orphanBytes: bytes, orphanCount: orphans.length };
  }

  const removed = [];
  // Batched so one bad path cannot take the whole sweep down.
  for (let i = 0; i < orphans.length; i += 50) {
    const batch = orphans.slice(i, i + 50).map(o => o.name);
    const out = await db.storage.from(LHD_BUCKET).remove(batch);
    if (out?.error) continue;
    removed.push(...batch);
  }
  return {
    dryRun: false, kept: keep.size, scanned: objects.length,
    removed, removedBytes: orphans.filter(o => removed.includes(o.name)).reduce((sum, o) => sum + o.size, 0),
    orphanCount: orphans.length, orphanBytes: bytes
  };
}

function dedupeKey(row) {
  const brand = String(row?.brand || '').trim().toLowerCase();
  const model = String(row?.model || '').trim().toLowerCase();
  const year = Number(row?.year) || null;
  if (!brand || !model || !year) return null;
  return `${brand}|${model}|${year}`;
}

/** The public catalogue: published rows, watermark-free photos only, cheap first. */
export function lhdPublicList(rows, { sort = 'price_asc' } = {}) {
  const shaped = [];
  for (const row of Array.isArray(rows) ? rows : []) {
    const pub = toPublicLhd(row);
    if (pub) shaped.push(pub);
  }
  return filterAndSortLhd(shaped, { sort, minPhotos: 1 }).kept
    .map(p => ({ ...p, price_usd: Number(p.price_usd) }))
    .sort((a, b) => (normalizeLhdSort(sort) === 'price_desc' ? b.price_usd - a.price_usd : a.price_usd - b.price_usd));
}

export {
  LHD_SOURCES, normalizeLhdSource, filterAndSortLhd, toPublicLhd, lhdRef,
  LHD_FORBIDDEN_PUBLIC_KEYS
};
export default {
  LHD_TABLE, LHD_BUCKET, readLhdSettings, lhdPreviewToRow, validateLhdRow, readLhdRows,
  importLhdPreviews, lhdPublicList, toPublicLhd, lhdListPriceUsd, mirrorLhdPhotos,
  pruneLhdPhotos, applyLhdPreviewEdits
};
