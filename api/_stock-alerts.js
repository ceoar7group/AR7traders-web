// Saved-search stock alerts — the server half.
//
// Reads live stock the same way the website does (published site_listings +
// imported japan_dealer_stock through mapDealerRows), runs the shared matcher
// from src/saved-search.js over every saved search, and e-mails each buyer a
// digest of the cars that are NEW since their search last looked.
//
// "New" is a set difference, not a date guess: every search carries seen_refs,
// the stock references it has already been shown (seeded at save time). A car
// alerts once, ever, per search — a price edit or re-import can't re-ping.
//
// This is NOT a Vercel function (underscore prefix): it is dispatched through
// api/my-account.js (?alerts=run), because the project sits at the Hobby
// plan's 12-function limit (scripts/function-count.test.mjs guards it).
//
// Unit-tested by scripts/saved-searches.test.mjs via the injected hooks.

import { mapDealerRows } from '../src/japan-stock-map.js';
import { normalizeCriteria, matchesCriteria, describeCriteria } from '../src/saved-search.js';
import { machineSearchRow, isMachinerySearch } from '../src/machinery-search.js';
// 2026-12-12: China cars was the last lane without alerts. Same shared matcher,
// its own reader and its own URL shape (src/lhd-search.js).
import { lhdSearchRow, isLhdSearch } from '../src/lhd-search.js';
import { readLhdRows, lhdPublicList } from './_lhd.js';
import { leadRecipients } from './leads.js';

const SITE = 'https://ar7traders.com';
export const MAX_SEEN_REFS = 800;   // per search — oldest trimmed first
export const MAX_EMAIL_CARS = 6;    // a digest, not a catalogue

/** Stable public reference for a car (the /inventory/<ref> URL segment). */
export function stockRef(car) {
  const ref = String(car?.stock_no ?? car?.id ?? '').trim();
  return ref || null;
}

/** Current public stock in the site's car shape. Never throws on a missing
 *  dealer table — an older database degrades to site_listings alone. */
export async function loadPublicStock(db) {
  const { data: listings, error } = await db.from('site_listings')
    .select('*').eq('published', true);
  if (error) throw new Error('site_listings read failed: ' + error.message);
  const cars = (listings || []).slice();
  try {
    const { data: dealer, error: dealerErr } = await db.from('japan_dealer_stock')
      .select('*').eq('available', true);
    if (dealerErr) throw new Error(dealerErr.message);
    cars.push(...mapDealerRows(dealer || []));
  } catch (e) {
    console.error('stock-alerts: dealer stock unavailable:', e.message);
  }
  return cars;
}

/**
 * Current public MACHINERY stock, in the shape the shared matcher reads.
 *
 * 2026-12-12: machinery was the lane with no alerts at all. It is read from the
 * `machinery` table the CRM publishes (never the built-in seed catalogue — an
 * alert must be about a unit that can actually be quoted). An unreadable table
 * throws: a lane that cannot be read must not look like a lane with no stock,
 * because the sweep would then record the search as checked and stay silent.
 */
export async function loadPublicMachines(db) {
  const { data, error } = await db.from('machinery').select('*').eq('published', true);
  if (error) throw new Error('machinery read failed: ' + error.message);
  return (Array.isArray(data) ? data : [])
    // Same rule the catalogue uses: a sold or held unit is not offered, and a
    // machine with no photograph is not mailed to a buyer.
    .filter(row => !/^(sold|archived|draft)$/i.test(String(row.status || '').trim()))
    .map(row => {
      const images = Array.isArray(row.images) ? row.images.filter(Boolean) : [];
      const name = [row.brand, row.model].filter(Boolean).join(' ').trim() || row.model || row.ref;
      return machineSearchRow({ ...row, name, images, image: images[0] || '' });
    })
    .filter(row => row.stock_no);
}

/**
 * Current public CHINA CARS stock, in the shape the shared matcher reads.
 *
 * Read through the same functions the public page uses (readLhdRows +
 * lhdPublicList), so an alert is only ever about a car the catalogue is serving
 * — published, watermark-free, with a photograph. An unreadable table throws,
 * for the same reason the machinery lane does: a lane that cannot be read must
 * not look like a lane with no stock.
 */
export async function loadPublicLhdCars(db) {
  const rows = await readLhdRows(db, { publishedOnly: true });
  return lhdPublicList(rows)
    .map(car => lhdSearchRow(car))
    .filter(row => row.stock_no);
}

/** Which catalogue a saved search belongs to. Anything unmarked is a car search. */
export function laneOf(search) {
  if (isLhdSearch(search)) return 'lhd';
  if (isMachinerySearch(search)) return 'machinery';
  return 'cars';
}

/** One search against the stock → { matchRefs, newRefs, newCars }. */
export function evaluateSearch(search, stock) {
  const criteria = normalizeCriteria(search?.criteria);
  const seen = new Set(Array.isArray(search?.seen_refs) ? search.seen_refs.map(String) : []);
  const matchRefs = [], newRefs = [], newCars = [];
  for (const car of Array.isArray(stock) ? stock : []) {
    const ref = stockRef(car);
    if (!ref || !matchesCriteria(car, criteria)) continue;
    matchRefs.push(ref);
    if (!seen.has(ref)) { newRefs.push(ref); newCars.push(car); }
  }
  return { matchRefs, newRefs, newCars };
}

/** seen_refs after a sweep/ack: everything previously seen plus the current
 *  matches, trimmed from the front so the set cannot grow without bound. */
export function nextSeenRefs(search, matchRefs) {
  const seen = Array.isArray(search?.seen_refs) ? search.seen_refs.map(String) : [];
  const merged = [...new Set([...seen, ...matchRefs.map(String)])];
  return merged.slice(Math.max(0, merged.length - MAX_SEEN_REFS));
}

const esc = s => String(s ?? '').replace(/[&<>"]/g,
  ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));

/** The digest e-mail for one search. Exported for tests. */
export function alertEmail(search, newCars, { lane = 'cars', deskName = '' } = {}) {
  const machines = lane === 'machinery';
  const china = lane === 'lhd';
  const chips = describeCriteria(search?.criteria).join(' · ');
  const name = String(search?.name || '').trim() || chips;
  const shown = newCars.slice(0, MAX_EMAIL_CARS);
  const more = newCars.length - shown.length;
  // A machine's usage is hours, not kilometres, and its page is its own URL —
  // both come off the row (src/machinery-search.js) rather than being guessed
  // from the car shape.
  const line = c => {
    const title = machines
      ? [c.make, c.model].filter(Boolean).join(' ') || 'Machine'
      : [c.year, c.make, c.model].filter(Boolean).join(' ');
    const usage = machines
      ? (c.hours ? Number(c.hours).toLocaleString('en-US') + ' h' : null)
      : (c.km ? String(c.km).replace(/\s*km$/i, '') + ' km' : null);
    const bits = [machines ? c.body : null, c.year, c.price, usage].filter(Boolean).join(' · ');
    return {
      title,
      bits,
      // China cars and machines carry their own public URL off the row; only the
      // Japan/inventory lane is addressed as /inventory/<ref>.
      url: c.href ? SITE + c.href : SITE + '/inventory/' + encodeURIComponent(stockRef(c))
    };
  };
  const rows = shown.map(line);
  const baseSubject = newCars.length === 1
    ? (machines ? 'New machine we can quote: ' : china ? 'New China car, FOB: ' : 'New in stock: ') + rows[0].title
    : newCars.length + (machines ? ' new machines match your search “'
      : china ? ' new China cars match your search “'
      : ' new cars match your search “') + name + '”';
  // The desk copy is prefixed so it can be filtered in the inbox the site
  // already uses, without changing where it is delivered.
  const subject = deskName ? deskName + ' · ' + baseSubject : baseSubject;
  const lead = (deskName ? deskName + ' — ' : '') + 'new '
    + (machines ? 'machinery stock' : china ? 'China-car stock, quoted FOB' : 'stock in Japan')
    + ' matches your saved search “' + name + '” (' + chips + '):';
  const deskLane = machines ? 'machinery' : china ? 'China-cars' : 'inventory';
  const text = [
    (deskName ? 'A saved ' + deskLane + ' search gained new matches. The buyer has been e-mailed too.' : ''),
    lead,
    '',
    ...rows.map(r => '• ' + r.title + (r.bits ? ' — ' + r.bits : '') + '\n  ' + r.url),
    more > 0 ? '…and ' + more + ' more.' : null,
    '',
    'See every match and manage your alerts in your AR7 account:',
    SITE + '/account',
    '',
    'You get this because you saved a stock alert on ar7traders.com. Turn it off any time from your account.'
  ].filter(v => v !== null).join('\n');
  const html =
    '<div style="font-family:Arial,sans-serif;max-width:560px">' +
    (deskName ? '<p style="background:#f6f2e6;border-left:3px solid #e09a26;padding:8px 10px">A saved <b>' + esc(deskLane) + '</b> search gained new matches. The buyer has been e-mailed too.</p>' : '') +
    '<p>' + (deskName ? 'New ' + esc(deskLane.toLowerCase()) + ' stock' : china ? 'Good news — new China-car stock' : 'Good news — new stock in Japan') +
      ' matches your saved search <b>“' + esc(name) + '”</b> <span style="color:#777">(' + esc(chips) + ')</span>:</p>' +
    rows.map(r =>
      '<p style="margin:10px 0"><a href="' + esc(r.url) + '" style="font-weight:bold;color:#0b5c3e">' + esc(r.title) + '</a>' +
      (r.bits ? '<br><span style="color:#555">' + esc(r.bits) + '</span>' : '') + '</p>').join('') +
    (more > 0 ? '<p>…and ' + more + ' more.</p>' : '') +
    '<p><a href="' + SITE + '/account" style="color:#0b5c3e">See every match and manage your alerts →</a></p>' +
    '<p style="color:#999;font-size:12px">You get this because you saved a stock alert on ar7traders.com. Turn it off any time from your account.</p>' +
    '</div>';
  return { subject, text, html };
}

/** Send one e-mail through Resend (same pattern as api/leads.js). */
export async function sendAlertEmail(to, { subject, text, html }) {
  const key = String(process.env.RESEND_API_KEY || '').trim();
  if (!key || !to) return 'not-configured';
  const from = String(process.env.LEAD_FROM || '').trim() || 'AR7 Traders <onboarding@resend.dev>';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
      body: JSON.stringify({ from, to, subject, text, html }),
      signal: controller.signal
    });
    if (!response.ok) { console.error('stock alert e-mail failed', { code: 'HTTP_' + response.status }); return 'failed'; }
    return 'sent';
  } catch (error) {
    console.error('stock alert e-mail failed', { code: error?.name === 'AbortError' ? 'TIMEOUT' : 'NETWORK' });
    return 'failed';
  } finally { clearTimeout(timer); }
}

/**
 * The nightly sweep: evaluate every saved search, e-mail the owners whose
 * searches gained new matches, and persist the updated seen_refs so each car
 * alerts once. Hooks (`stock`, `emailFn`, `now`) are test seams.
 */
export async function runAlertSweep(db, { stock, machines, lhd, emailFn, now, env = process.env, settings = null } = {}) {
  const at = (now || new Date()).toISOString();
  const { data: searches, error } = await db.from('saved_searches').select('*');
  if (error) throw new Error('saved_searches read failed: ' + error.message);
  const rows = Array.isArray(searches) ? searches : [];

  // Each catalogue is loaded only when a search of that lane needs it: the
  // sweep must not depend on a lane nobody uses, and must not fail because a
  // table it did not need was missing.
  const lanes = new Set(rows.map(laneOf));
  const cars = stock || (lanes.has('cars') ? await loadPublicStock(db) : []);
  const machineRows = machines || (lanes.has('machinery') ? await loadPublicMachines(db) : []);
  const chinaRows = lhd || (lanes.has('lhd') ? await loadPublicLhdCars(db) : []);
  const catalogueFor = lane => (lane === 'machinery' ? machineRows : lane === 'lhd' ? chinaRows : cars);

  const sendFn = emailFn || sendAlertEmail;
  // The desk copy goes to the addresses the site ALREADY uses for machinery
  // enquiries (settings.enquiry_inbox + settings.contact_email — see
  // leadRecipients), never to a new mailbox invented for alerts.
  let deskToList = [];
  if (lanes.has('machinery') || lanes.has('lhd')) {
    try {
      let flat = settings;
      if (!flat) {
        const { data } = await db.from('site_settings').select('key,value');
        flat = Object.fromEntries((data || []).map(r => [r.key, r.value]));
      }
      deskToList = leadRecipients(flat || {}, env);
    } catch { deskToList = []; }
  }

  let emailed = 0, matchedSearches = 0, deskCopies = 0;
  for (const row of rows) {
    const lane = laneOf(row);
    const { matchRefs, newRefs, newCars } = evaluateSearch(row, catalogueFor(lane));
    const patch = { last_checked_at: at, updated_at: at };
    if (newRefs.length) {
      matchedSearches++;
      patch.seen_refs = nextSeenRefs(row, matchRefs);
      if (row.email_alerts && row.email) {
        const outcome = await sendFn(row.email, alertEmail(row, newCars, { lane }));
        if (outcome === 'sent') { emailed++; patch.last_notified_at = at; }
      }
      // The Chinese lanes also tell the desk: a buyer hunting a unit that is not
      // in the catalogue is the best sales signal these catalogues produce, and
      // it used to be invisible. Both go to the addresses the site already
      // publishes (leadRecipients), with the lane named in the subject.
      if ((lane === 'machinery' || lane === 'lhd') && deskToList.length) {
        const deskName = lane === 'machinery' ? 'Machinery desk' : 'China cars desk';
        let sent = false;
        for (const address of deskToList) {
          const outcome = await sendFn(address, alertEmail(row, newCars, { lane, deskName }));
          if (outcome === 'sent') sent = true;
        }
        if (sent) deskCopies++;
      }
    }
    const { error: upErr } = await db.from('saved_searches').update(patch).eq('id', row.id);
    if (upErr) console.error('stock-alerts: update failed for', row.id, upErr.message);
  }
  return {
    checked: rows.length,
    stock: cars.length,
    machines: machineRows.length,
    china: chinaRows.length,
    matched: matchedSearches,
    emailed,
    deskCopies
  };
}
