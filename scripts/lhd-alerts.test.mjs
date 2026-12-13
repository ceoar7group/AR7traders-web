#!/usr/bin/env node
// China cars stock alerts — the third and last lane.
//
// 2026-12-12: machinery got alerts, China cars was the only catalogue left where
// a buyer could set filters, find nothing, and have no way to be told when
// something matched. A saved search there would have been matched against
// site_listings (Japan) and mailed an /inventory/<ref> link — a car the buyer
// cannot buy, at a URL that is a different catalogue.
//
// What this pins:
//   • a China car becomes a row the SHARED matcher understands;
//   • its link is the China catalogue's own address for it (?ref=…), never
//     /inventory;
//   • the digest speaks China cars (FOB, "was listed"), not "landed in Japan";
//   • the desk gets a copy at the address the site already publishes;
//   • the three lanes never read each other's catalogue;
//   • saving keeps the lane marker — normalizeCriteria drops unknown keys, so
//     without re-attaching it the alert would quietly become a Japan search.
//
// Run: npm run test:lhd-alerts
import { lhdSearchRow, lhdCriteria, isLhdSearch, lhdCarHref, LHD_LANE } from '../src/lhd-search.js';
import { loadPublicLhdCars, alertEmail, runAlertSweep, laneOf } from '../api/_stock-alerts.js';
import accountHandler from '../api/my-account.js';

let passed = 0, failed = 0;
const ok = (cond, label) => {
  if (cond) { passed++; console.log('  \u2713 ' + label); }
  else { failed++; console.error('  \u2717 ' + label); }
};

function fakeDb({ searches = [], lhd = [], machinery = [], cars = [], settings = {} } = {}, { failTable = null } = {}) {
  const calls = { updates: [], inserts: [] };
  const tables = {
    saved_searches: searches,
    lhd_cars: lhd,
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
        in() { return q; }, is() { return q; }, ilike() { return q; }, like() { return q; },
        limit() { return q; }, order() { return q; }, range() { return q; },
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
          const rows = (tables[table] || []).filter(r => Object.entries(q._filters).every(([k, v]) => r[k] === v));
          if (q._single) return resolve(rows[0] ? { data: rows[0], error: null } : { data: null, error: { message: 'not found' } });
          return resolve({ data: rows, error: null });
        }
      };
      return q;
    }
  };
  return db;
}

/* Two published cars and one the desk has not published. Prices are USD FOB. */
const LHD = [
  { id: 1, ref: 'AR7-LHD-0001', brand: 'Wuling', model: 'Hongguang mini EV', name: 'Wuling Hongguang mini EV',
    year: 2024, km: 27000, fuel: 'Electric', body: 'Hatchback', price_usd: 5550, published: true,
    created_at: '2026-11-02T09:00:00Z', images: ['https://cdn.example.com/lhd-photos/lhd-1-01.webp'] },
  { id: 2, ref: 'AR7-LHD-0002', brand: 'Chery', model: 'Tiggo 9', name: 'Chery Tiggo 9',
    year: 2024, km: 22000, fuel: 'Petrol', body: 'SUV', price_usd: 14300, published: true,
    created_at: '2026-12-10T09:00:00Z', images: ['https://cdn.example.com/lhd-photos/lhd-2-01.webp'] },
  { id: 3, ref: 'AR7-LHD-0003', brand: 'BYD', model: 'Seal', name: 'BYD Seal',
    year: 2023, km: 15000, fuel: 'Electric', body: 'Sedan', price_usd: 21000, published: false,
    created_at: '2026-12-11T09:00:00Z', images: ['https://cdn.example.com/lhd-photos/lhd-3-01.webp'] }
];

console.log('\n-- a China car becomes a row the shared matcher reads --');
{
  const row = lhdSearchRow({
    ref: 'AR7-LHD-0002', brand: 'Chery', model: 'Tiggo 9', body: 'SUV', fuel: 'Petrol',
    year: 2024, km: 22000, price_usd: 14300, images: ['https://cdn.example.com/lhd-photos/lhd-2-01.webp']
  });
  ok(row.make === 'Chery' && row.body === 'SUV' && row.fuel === 'Petrol',
    'make, body and fuel are in the vocabulary the shared matcher already knows');
  ok(row.href === '/left-hand-drive?ref=AR7-LHD-0002', `the link is the China catalogue's own address (${row.href})`);
  ok(!/inventory/.test(row.href), 'and never /inventory, which is the Japan catalogue');
  ok(row.price === '$14300' && row.km === '22000', 'price as a dollar figure, mileage as the car states it');
  ok(row.lane === LHD_LANE, 'the row carries its lane');
  ok(lhdCarHref('') === '/left-hand-drive', 'a car without a reference links to the catalogue itself');
  ok(lhdCarHref('AR7-LHD- 1') === '/left-hand-drive?ref=AR7-LHD-%201', 'references are URL-encoded');
}

console.log('\n-- the catalogue filters become criteria --');
{
  const c = lhdCriteria({ body: 'SUV', fuel: 'Petrol', priceMin: 5000, priceMax: 20000, yearMin: 2022 });
  ok(c.lane === 'lhd' && c.body === 'SUV' && c.fuel === 'Petrol', 'lane marker + body + fuel');
  ok(c.price_min === 5000 && c.price_max === 20000 && c.year_min === 2022, 'and the numeric bands');
  const empty = lhdCriteria({ body: 'all', fuel: 'all', yearMin: 'all' });
  ok(empty.body === null && empty.fuel === null && empty.year_min === null,
    '"all"/"Any" placeholders are not constraints');
  ok(empty.price_min === null && empty.price_max === null,
    'no budget band emits no band at all (Number(null) is 0, which would match nothing)');
  ok(lhdCriteria({ priceMin: 0 }).price_min === 0, 'but a real $0 floor is kept');
  ok(isLhdSearch({ criteria: c }) && !isLhdSearch({ criteria: { make: 'Toyota' } }),
    'a search without the marker stays a car search');
  ok(laneOf({ criteria: c }) === 'lhd' && laneOf({ criteria: { lane: 'machinery' } }) === 'machinery'
    && laneOf({ criteria: {} }) === 'cars', 'and the sweep routes all three lanes, defaulting to cars');
}

console.log('\n-- the sweep reads only what the catalogue is serving --');
{
  const rows = await loadPublicLhdCars(fakeDb({ lhd: LHD }));
  ok(rows.length === 2, `unpublished cars are excluded (${rows.map(r => r.stock_no).join(', ')})`);
  ok(rows.every(r => r.href.startsWith('/left-hand-drive')), 'and every row points at the China catalogue');
  let threw = false;
  try { await loadPublicLhdCars(fakeDb({ lhd: LHD }, { failTable: 'lhd_cars' })); }
  catch { threw = true; }
  ok(threw, 'an unreadable lhd_cars table throws — it must never look like "no stock"');
}

console.log('\n-- the digest speaks China cars --');
{
  const search = { name: 'SUV · petrol', criteria: lhdCriteria({ body: 'SUV', fuel: 'Petrol' }) };
  const mail = alertEmail(search, [
    { make: 'Chery', model: 'Tiggo 9', year: 2024, km: '22,000', price: '$14300',
      href: '/left-hand-drive?ref=AR7-LHD-0002' }
  ], { lane: 'lhd' });
  ok(/New China car/.test(mail.subject), `the subject names a China car (${mail.subject})`);
  ok(/left-hand-drive\?ref=AR7-LHD-0002/.test(mail.text), 'the link is the China catalogue address');
  ok(!/inventory\//.test(mail.text), 'and no /inventory link appears');
  ok(/FOB/.test(mail.text), 'the price basis is stated: FOB');
  ok(!/landed in Japan|stock in Japan/.test(mail.text), 'it does not claim the car is in Japan');
  ok(/22,?000 km/.test(mail.text), 'mileage is kilometres, as a China car states it');
  const desk = alertEmail(search, [{ make: 'Chery', model: 'Tiggo 9', href: '/left-hand-drive?ref=AR7-LHD-0002' }],
    { lane: 'lhd', deskName: 'China cars desk' });
  ok(/China cars desk/.test(desk.subject), 'the desk copy is labelled in the subject');
  ok(/buyer has been e-mailed too/.test(desk.text), 'and says why it arrived');
  const japan = alertEmail({ name: 'Toyota', criteria: { make: 'Toyota' } },
    [{ make: 'Toyota', model: 'Prius', year: 2017, km: '81,000', price: '$10,600', stock_no: 'PRIUS17' }]);
  ok(/New in stock/.test(japan.subject) && /\/inventory\/PRIUS17/.test(japan.text),
    'the Japan lane is unchanged');
}

console.log('\n-- end to end: three lanes, three catalogues --');
{
  const searches = [
    { id: 'l', auth_user_id: 'u1', email: 'china@example.com', email_alerts: true,
      name: 'Electric China cars', criteria: lhdCriteria({ fuel: 'Electric' }), seen_refs: [] },
    { id: 'm', auth_user_id: 'u2', email: 'machine@example.com', email_alerts: true,
      name: 'Excavators', criteria: { lane: 'machinery', body: 'Excavators' }, seen_refs: [] },
    { id: 'c', auth_user_id: 'u3', email: 'japan@example.com', email_alerts: true,
      name: 'Toyota SUVs', criteria: { make: 'Toyota', body: 'SUV' }, seen_refs: [] }
  ];
  const db = fakeDb({
    searches,
    lhd: LHD,
    machinery: [{ id: 'm1', ref: 'AR7-MC-001', brand: 'Doosan', model: 'DX300LC', type: 'Excavators',
      year: 2019, hours: 6800, price_usd: 50000, status: 'Available', published: true,
      images: ['/assets/machinery/doosan-dx300lc-1.webp'] }],
    cars: [{ stock_no: 'X1', make: 'Toyota', model: 'Harrier', body: 'SUV', year: 2021, price: '$22,000', published: true }],
    settings: { enquiry_inbox: 'desk@ar7traders.com', contact_email: 'ar7tradersinfo@gmail.com' }
  });
  const sent = [];
  const result = await runAlertSweep(db, {
    emailFn: async (to, msg) => { sent.push({ to, subject: msg.subject, text: msg.text }); return 'sent'; },
    now: new Date('2026-12-12T00:00:00Z')
  });
  const buyer = sent.find(s => s.to === 'china@example.com');
  ok(!!buyer, 'the China-cars buyer gets a digest');
  ok(/left-hand-drive\?ref=/.test(buyer?.text || ''), 'with China catalogue links');
  ok(!/inventory\//.test(buyer?.text || ''), 'and no Japan links');
  ok(/New China car/.test(buyer?.subject || ''), `the subject is a China car (${buyer?.subject})`);
  ok(sent.some(s => s.to === 'machine@example.com'), 'the machinery buyer still gets theirs');
  ok(sent.some(s => s.to === 'japan@example.com'), 'and so does the Japan buyer');
  const desk = sent.filter(s => /China cars desk/.test(s.subject));
  ok(desk.length === 2, `the desk copy reaches both published addresses (${desk.map(s => s.to).join(', ')})`);
  const patch = db.calls.updates.find(u => u.id === 'l')?.patch;
  ok(patch?.seen_refs?.includes('AR7-LHD-0001') && patch?.last_notified_at,
    'the China search records what it has alerted');
  ok(result.china === 2 && result.stock === 1 && result.machines === 1,
    `each lane reports its own catalogue (${JSON.stringify(result)})`);
}

console.log('\n-- saving a China search keeps its lane --');
{
  const db = fakeDb({ lhd: LHD });
  const call = (body) => new Promise(resolve => {
    const req = { method: 'POST', query: { searches: '1' }, body, headers: {} };
    const res = {
      status(c) { this._s = c; return this; },
      setHeader() { return this; },
      end(payload) { resolve({ status: this._s || 200, json: JSON.parse(payload || '{}') }); }
    };
    accountHandler(req, res, { user: { id: 'u1', email: 'china@example.com' }, db });
  });
  const saved = await call({ criteria: lhdCriteria({ body: 'SUV' }), email_alerts: true });
  ok(saved.status === 200 || saved.status === 201, `the China search is accepted (${saved.status})`);
  const row = (db.calls.inserts[0] || {}).payload || {};
  ok(row.criteria?.lane === 'lhd', 'the stored criteria carry lane: "lhd"');
  ok(Array.isArray(row.seen_refs) && row.seen_refs.includes('AR7-LHD-0002'),
    `stock on the catalogue today is seeded as seen (${(row.seen_refs || []).join(', ')})`);
  ok(!(row.seen_refs || []).includes('AR7-LHD-0001'),
    'and only what matches the filters — an SUV alert does not swallow the hatchback');
  const rejected = await call({ criteria: lhdCriteria({}) });
  ok(rejected.status === 400 && /every China car/.test(rejected.json.error || ''),
    'an alert with no filters is refused, in China-cars wording');
}

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
