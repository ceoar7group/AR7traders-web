#!/usr/bin/env node
// Machinery stock alerts — the lane that did not exist.
//
// 2026-12-12 (owner: "proceed further with what's deliberately not done about
// machines ... for the email use the already attached email on web for machinery
// as well"). The alert sweep was car-only: it read site_listings and
// japan_dealer_stock, matched against the car criteria language and mailed
// /inventory/<ref>. A machinery search would have matched nothing, silently,
// forever — the worst kind of promise.
//
// What this pins:
//   • a machine becomes a row the SHARED matcher understands (no second matcher)
//   • its link is its own public page, never /inventory
//   • the digest speaks machinery ("new machine we can quote", hours not km)
//   • the desk gets a copy, at the address the site ALREADY publishes for
//     machinery enquiries — not a mailbox invented for alerts
//   • a car search never matches machines, and vice versa
//   • an unreadable machinery table is an error, not "no stock"
//
// Run: npm run test:machinery-alerts
import {
  machineSearchRow, machineryCriteria, isMachinerySearch, MACHINERY_LANE
} from '../src/machinery-search.js';
import {
  loadPublicMachines, alertEmail, runAlertSweep
} from '../api/_stock-alerts.js';
import accountHandler from '../api/my-account.js';

let passed = 0, failed = 0;
const ok = (cond, label) => {
  if (cond) { passed++; console.log('  \u2713 ' + label); }
  else { failed++; console.error('  \u2717 ' + label); }
};

/* ---------- a database with all four tables the sweep can touch ------------ */
function fakeDb({ searches = [], machinery = [], settings = {}, cars = [] } = {}, { failTable = null } = {}) {
  const calls = { updates: [], inserts: [] };
  const tables = {
    saved_searches: searches,
    machinery,
    site_listings: cars,
    japan_dealer_stock: [],
    site_settings: Object.entries(settings).map(([key, value]) => ({ key, value }))
  };
  const db = {
    calls,
    from(table) {
      const q = {
        _filters: {},
        select() { return q; },
        eq(k, v) { q._filters[k] = v; return q; },
        like() { return q; },
        in() { return q; },
        is() { return q; }, ilike() { return q; }, limit() { return q; }, order() { return q; },
        update(payload) { q._update = payload; return q; },
        insert(payload) { q._inserted = payload; calls.inserts.push({ table, payload }); return q; },
        single() { q._single = true; return q; },
        then(resolve) {
          if (failTable === table) return resolve({ data: null, error: { message: 'relation does not exist' } });
          if (q._inserted) return resolve({ data: { id: 'new-id', created_at: 'now', ...q._inserted }, error: null });
          if (q._update) {
            calls.updates.push({ table, id: q._filters.id, patch: q._update });
            return resolve({ data: null, error: null });
          }
          let rows = tables[table] || [];
          rows = rows.filter(r => Object.entries(q._filters).every(([k, v]) => r[k] === v));
          return resolve({ data: rows, error: null });
        }
      };
      return q;
    }
  };
  return db;
}

const MACHINES = [
  { id: 'm1', ref: 'AR7-MC-001', brand: 'Doosan', model: 'DX300LC-9C', type: 'Excavators', year: 2019,
    hours: 6800, price_usd: 50000, location: 'Shandong', origin: 'China', status: 'Available',
    published: true, images: ['/assets/machinery/doosan-dx300lc-1.webp'] },
  { id: 'm2', ref: 'AR7-MC-002', brand: 'Sany', model: 'SY215C', type: 'Excavators', year: 2021,
    hours: 3100, price_usd: 78000, location: 'Hunan', origin: 'China', status: 'Available',
    published: true, images: ['/assets/machinery/doosan-dx250lca-1.webp'] },
  { id: 'm3', ref: 'AR7-MC-003', brand: 'XCMG', model: 'ZL50GN', type: 'Loaders', year: 2018,
    hours: 9000, price_usd: 32000, location: 'Jiangsu', origin: 'China', status: 'Sold',
    published: true, images: ['/assets/machinery/doosan-dx250lca-1.webp'] },
  { id: 'm4', ref: 'AR7-MC-004', brand: 'LiuGong', model: 'CLG856H', type: 'Loaders', year: 2020,
    hours: 5200, price_usd: 41000, location: 'Guangxi', origin: 'China', status: 'Available',
    published: false, images: ['/assets/machinery/doosan-dx250lca-1.webp'] }
];

console.log('\n-- a machine becomes a row the shared matcher reads --');
{
  const row = machineSearchRow({
    ref: 'AR7-MC-001', brand: 'Doosan', name: 'Doosan DX300LC-9C', type: 'Excavators',
    year: 2019, hours: 6800, price_usd: 50000, location: 'Shandong', status: 'Available',
    images: ['/assets/machinery/doosan-dx300lc-1.webp']
  });
  ok(row.make === 'Doosan' && row.body === 'Excavators', 'brand → make and type → body, so one matcher serves both lanes');
  ok(row.href === '/machinery/excavators/AR7-MC-001',
    `a hit links to the machine's own page (${row.href})`);
  ok(!/inventory/.test(row.href), 'and never to /inventory');
  ok(row.price === '$50000' && row.hours === 6800 && row.km === '',
    'price, hours and an explicitly empty mileage (a machine has no odometer)');
  ok(row.lane === MACHINERY_LANE, 'the row carries its lane');
}

console.log('\n-- the catalogue filters become criteria --');
{
  const c = machineryCriteria({ make: 'Sany', type: 'Excavators', priceMin: 50000, priceMax: 80000, yearMin: 2018 });
  ok(c.lane === 'machinery' && c.make === 'Sany' && c.body === 'Excavators',
    'lane marker + make + body');
  ok(c.price_min === 50000 && c.price_max === 80000 && c.year_min === 2018, 'and the numeric bands');
  const empty = machineryCriteria({ make: 'All', type: 'All' });
  ok(empty.make === null && empty.body === null && empty.price_min === null,
    '"All"/"Any" placeholders are not constraints');
  ok(isMachinerySearch({ criteria: c }) && !isMachinerySearch({ criteria: { make: 'Toyota' } }),
    'isMachinerySearch separates the two lanes, and a search without the marker stays a car search');
}

console.log('\n-- the sweep reads only the machinery rows a buyer could be quoted --');
{
  const db = fakeDb({ machinery: MACHINES });
  const rows = await loadPublicMachines(db);
  ok(rows.length === 2, `sold and unpublished units are excluded (${rows.map(r => r.stock_no).join(', ')})`);
  ok(rows.every(r => r.stock_no && r.href.startsWith('/machinery/')), 'every row is a real machine with a real page');
  let threw = false;
  try { await loadPublicMachines(fakeDb({ machinery: MACHINES }, { failTable: 'machinery' })); }
  catch { threw = true; }
  ok(threw, 'an unreadable machinery table throws — it must never look like "no stock"');
}

console.log('\n-- the digest speaks machinery --');
{
  const search = { name: 'Excavators · Sany', criteria: machineryCriteria({ type: 'Excavators' }) };
  const mail = alertEmail(search, [
    { make: 'Sany', model: 'SY215C', body: 'Excavators', year: 2021, hours: 3100, price: '$78000',
      href: '/machinery/excavators/AR7-MC-002' }
  ], { lane: 'machinery' });
  ok(/New machine we can quote/.test(mail.subject), `the subject is a machine, not "New in stock" (${mail.subject})`);
  ok(/machinery\/excavators\/AR7-MC-002/.test(mail.text) && !/inventory\//.test(mail.text),
    'the link is the machine page');
  ok(/3,100 h/.test(mail.text) && !/\bkm\b/.test(mail.text), 'usage is hours, never km');
  const desk = alertEmail(search, [{ make: 'Sany', model: 'SY215C', href: '/machinery/excavators/AR7-MC-002' }],
    { lane: 'machinery', deskName: 'Machinery desk' });
  ok(/Machinery desk/.test(desk.text) && /buyer has been e-mailed too/.test(desk.text),
    'the desk copy says why it arrived');
  const carMail = alertEmail({ name: 'Toyota', criteria: { make: 'Toyota' } },
    [{ make: 'Toyota', model: 'Prius', year: 2017, km: '81,000', price: '$10,600', stock_no: 'PRIUS17' }]);
  ok(/New in stock/.test(carMail.subject) && /\/inventory\/PRIUS17/.test(carMail.text),
    'the car lane is unchanged (subject and /inventory link)');
}

console.log('\n-- end to end: a machinery search, a buyer and the desk --');
{
  const searches = [
    { id: 'm', auth_user_id: 'u1', email: 'buyer@example.com', email_alerts: true,
      name: 'Sany excavators', criteria: machineryCriteria({ make: 'Sany', type: 'Excavators' }), seen_refs: [] },
    { id: 'c', auth_user_id: 'u2', email: 'car@example.com', email_alerts: true,
      name: 'Toyota SUVs', criteria: { make: 'Toyota', body: 'SUV' }, seen_refs: [] }
  ];
  const db = fakeDb({
    searches,
    machinery: MACHINES,
    cars: [{ stock_no: 'X1', make: 'Toyota', model: 'Harrier', body: 'SUV', year: 2021, price: '$22,000', published: true }],
    settings: { contact_email: 'ar7tradersinfo@gmail.com', enquiry_inbox: 'desk@ar7traders.com' }
  });
  const sent = [];
  const result = await runAlertSweep(db, {
    emailFn: async (to, msg) => { sent.push({ to, subject: msg.subject }); return 'sent'; },
    now: new Date('2026-12-12T00:00:00Z')
  });
  const toBuyer = sent.filter(s => s.to === 'buyer@example.com');
  const toDesk = sent.filter(s => /ar7tradersinfo@gmail\.com|desk@ar7traders\.com/.test(s.to));
  ok(toBuyer.length === 1, 'the machinery buyer gets one digest');
  ok(toDesk.length === 2, `the desk gets a copy at the addresses the site already uses (${toDesk.map(s => s.to).join(', ')})`);
  ok(toDesk.every(s => /Machinery desk/.test(s.subject)), 'and the desk copy is labelled');
  ok(!sent.some(s => s.to === 'car@example.com' && /machine/i.test(s.subject)),
    'car searches are evaluated against cars only');
  const mPatch = db.calls.updates.find(u => u.id === 'm')?.patch;
  ok(mPatch?.seen_refs?.includes('AR7-MC-002') && mPatch?.last_notified_at,
    'the machinery search records what it has already alerted');
  ok(result.matched === 2 && result.emailed === 2,
    `both lanes matched their own catalogue (${JSON.stringify(result)})`);
  ok(result.deskCopies === 1, 'and exactly one desk copy round was counted');
}

console.log('\n-- saving a machinery search keeps its lane --');
{
  // POST /api/my-account?searches=1 must store the lane marker: normalizeCriteria
  // drops unknown keys, so without re-attaching it the search would quietly
  // become a car search and never match a machine again.
  const db = fakeDb({ machinery: MACHINES });
  const call = (body) => new Promise(resolve => {
    const req = { method: 'POST', query: { searches: '1' }, body, headers: {} };
    const res = {
      status(c) { this._s = c; return this; },
      setHeader() { return this; },
      end(payload) { resolve({ status: this._s || 200, json: JSON.parse(payload || '{}') }); }
    };
    accountHandler(req, res, { user: { id: 'u1', email: 'buyer@example.com' }, db });
  });

  const saved = await call({ criteria: machineryCriteria({ make: 'Sany', type: 'Excavators' }), email_alerts: true });
  ok(saved.status === 200 || saved.status === 201, `the machinery search is accepted (${saved.status})`);
  const row = (db.calls.inserts[0] || {}).payload || {};
  ok(row.criteria?.lane === 'machinery', 'the stored criteria carry lane: "machinery"');
  ok(row.criteria?.make === 'Sany' && row.criteria?.body === 'Excavators', 'and the real filters alongside it');
  ok(Array.isArray(row.seen_refs) && row.seen_refs.includes('AR7-MC-002'),
    `stock already on the desk is seeded as seen, so saving does not immediately alert (${(row.seen_refs || []).join(', ')})`);
  ok(!(row.seen_refs || []).includes('AR7-MC-001'),
    'and only what actually matches the filters is seeded — a Sany alert does not swallow the Doosan');

  const rejected = await call({ criteria: machineryCriteria({}) });
  ok(rejected.status === 400 && /every machine/.test(rejected.json.error || ''),
    'an alert with no filters is refused, in machinery wording');
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
