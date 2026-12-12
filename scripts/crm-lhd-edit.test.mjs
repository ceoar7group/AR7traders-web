#!/usr/bin/env node
// Editing a car that is already on the Chinese cars desk.
//
//   node scripts/crm-lhd-edit.test.mjs
//
// Owner (2026-12-12): "the chinese car desk doesnt have editing option".
// Until now the desk could import, hide, publish and delete — a wrong mileage
// or a mistyped price meant deleting the car and importing it again, which lost
// its AR7 reference and its gallery. This suite pins the three things that make
// an Edit button safe to hand an operator:
//
//   • the rules (api/_lhd.js → lhdEditorChanges): website-safe text, a real
//     model year, a positive price on the same US$50 step as every quote, at
//     least one photograph, and photographs only from AR7's own bucket;
//   • the endpoint (?lhd=update): it authenticates, refuses bad input without
//     writing, and CANNOT rewrite provenance (source_url / source_price_usd /
//     ref) even when the browser sends those keys;
//   • the desk (src/crm-lhd.jsx): every stock row has an Edit control that
//     opens the form, sends the typed values, and shows the server's refusal
//     instead of silently dropping it.
import { readFileSync } from 'node:fs';
import handler from '../api/site-content.js';
import { DEFAULTS } from '../api/_perm.js';
import {
  lhdEditorChanges, isOwnLhdPhoto, LHD_EDITABLE_FIELDS
} from '../api/_lhd.js';

let pass = 0, fail = 0;
const say = m => console.log(m);
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.error('FAIL: ' + msg); } };
const eq = (a, b, msg) => ok(a === b, `${msg} (got ${JSON.stringify(a)}, want ${JSON.stringify(b)})`);
const read = path => readFileSync(path, 'utf8');

// ---------------------------------------------------------------------------
// A Supabase stand-in with the same chain shape as the real client (mirrors
// scripts/activity-log.test.mjs): select/eq/order/limit/single/maybeSingle and
// insert/update/upsert/delete.
// ---------------------------------------------------------------------------
const clone = v => (v == null ? v : JSON.parse(JSON.stringify(v)));
function fakeDb(seed = {}) {
  const tables = { lhd_cars: [], site_settings: [], automation_log: [], ...clone(seed) };
  let seq = 0;
  // `self` (not a captured local) so a case can bolt on e.g. `failUpdate`
  // after construction without the factory closing over an undefined name.
  const self = {
    tables,
    from(table) {
      const rows = tables[table] || (tables[table] = []);
      const q = { _method: 'select', _payload: null, _filters: [], _limit: null, _single: false };
      q.select = () => q;
      q.eq = (k, v) => { q._filters.push([k, v]); return q; };
      q.like = () => q;
      q.order = () => q;
      q.limit = n => { q._limit = n; return q; };
      q.single = () => { q._single = 'strict'; return q; };
      q.maybeSingle = () => { q._single = 'maybe'; return q; };
      q.insert = p => { q._method = 'insert'; q._payload = p; return q; };
      q.update = p => { q._method = 'update'; q._payload = p; return q; };
      q.upsert = (p, o) => { q._method = 'upsert'; q._payload = p; q._onConflict = o?.onConflict || 'id'; return q; };
      q.delete = () => { q._method = 'delete'; return q; };
      q.then = (resolve, reject) => {
        try {
          const match = () => rows.filter(r => q._filters.every(([k, v]) => String(r[k]) === String(v)));
          if (q._method === 'insert' || q._method === 'upsert') {
            const list = (Array.isArray(q._payload) ? q._payload : [q._payload]).map(raw => {
              const row = clone(raw);
              const added = { id: `${table}-${++seq}`, created_at: new Date().toISOString(), ...row };
              rows.push(added); return clone(added);
            });
            return resolve({ data: q._single ? list[0] || null : list, error: null });
          }
          if (q._method === 'update' && self.failUpdate) {
            return resolve({ data: null, error: self.failUpdate });
          }
          if (q._method === 'update') {
            const hit = match();
            hit.forEach(r => Object.assign(r, clone(q._payload)));
            if (q._single) return resolve(hit[0] ? { data: clone(hit[0]), error: null } : { data: null, error: { message: 'no row' } });
            return resolve({ data: hit.map(clone), error: null });
          }
          if (q._method === 'delete') {
            for (const r of match()) rows.splice(rows.indexOf(r), 1);
            return resolve({ data: null, error: null });
          }
          const out = match();
          if (q._single === 'strict') return resolve(out.length ? { data: clone(out[0]), error: null } : { data: null, error: { message: 'no row' } });
          if (q._single === 'maybe') return resolve({ data: out[0] ? clone(out[0]) : null, error: null });
          return resolve({ data: out.map(clone), error: null });
        } catch (e) { return reject(e); }
      };
      return q;
    }
  };
  return self;
}

function fakeRes() {
  const r = { statusCode: 0, body: null, headers: {} };
  r.status = c => { r.statusCode = c; return r; };
  r.setHeader = () => {};
  r.end = p => { try { r.body = JSON.parse(p); } catch { r.body = p; } };
  return r;
}

const permsFor = async role => DEFAULTS[role] || {};
const userFor = (id, role) => async () => ({
  user: { id, email: `${role}@ar7.test` },
  profile: { id, role, active: true, email: `${role}@ar7.test`, full_name: role }
});
const H = { authorization: 'Bearer ok', 'content-type': 'application/json' };

async function run(req, injected) {
  const res = fakeRes();
  const realError = console.error;
  console.error = () => {};
  try { await handler(req, res, injected); } finally { console.error = realError; }
  return res;
}

// The stored row an operator would be editing. Provenance is real: a supplier
// URL and the supplier's price are on the row and must survive every edit.
const OWN = 'https://xyz.supabase.co/storage/v1/object/public/lhd-photos/lhd/ar7-a.webp';
const OWN2 = 'https://xyz.supabase.co/storage/v1/object/public/lhd-photos/lhd/ar7-b.webp';
const SUPPLIER = 'https://cdn.supplier.example/photos/secret.jpg';
const row = () => ({
  id: 'car-1',
  ref: 'AR7-LHD-0007',
  brand: 'Chery',
  model: 'Tiggo 9',
  title: 'Chery Tiggo 9',
  year: 2024,
  km: 22000,
  fuel: 'Petrol',
  body: 'SUV',
  transmission: 'Automatic',
  engine: '2.0T',
  price_usd: 14300,
  summary: 'One owner, full service history.',
  published: true,
  images: [OWN, OWN2],
  source_url: SUPPLIER,
  source_price_usd: 11900,
  source: 'cn-scraper',
  created_at: '2026-12-01T00:00:00Z'
});

// ---------------------------------------------------------------------------
say('\n1) the rules — pure, api/_lhd.js');
{
  ok(LHD_EDITABLE_FIELDS.includes('price_usd') && LHD_EDITABLE_FIELDS.includes('images'),
    'price and photographs are editable');
  for (const locked of ['source_url', 'source_price_usd', 'ref', 'source', 'added_by']) {
    ok(!LHD_EDITABLE_FIELDS.includes(locked), `${locked} is not an editable field`);
  }

  ok(isOwnLhdPhoto(OWN) && !isOwnLhdPhoto(SUPPLIER) && !isOwnLhdPhoto(''),
    'only AR7 bucket URLs count as our own photographs');

  // A normal correction: everything the operator sees changes, nothing else.
  let out = lhdEditorChanges(row(), { km: 18400, price_usd: 14120, fuel: 'Petrol' });
  ok(out.problems.length === 0, 'a valid correction has no problems');
  eq(out.changes.km, 18400, 'mileage is taken as typed');
  eq(out.changes.price_usd, 14100, 'price rounds to the nearest US$50');
  ok(!('year' in out.changes), 'an untouched field is not written');
  ok(!('source_url' in out.changes) && !('source_price_usd' in out.changes), 'provenance is never in the change set');

  // Even if the browser posts provenance, it is ignored (not an error, just not
  // writable) — a forged payload cannot rewrite where a car came from.
  out = lhdEditorChanges(row(), { price_usd: 15000, source_url: 'https://evil.example/x', source_price_usd: 1, ref: 'AR7-LHD-9999' });
  ok(out.problems.length === 0 && !('source_url' in out.changes) && !('ref' in out.changes) && !('source_price_usd' in out.changes),
    'a forged provenance key is silently ignored');

  // Text is sanitised the same way the import path sanitises it.
  out = lhdEditorChanges(row(), { brand: '  Chery  ', summary: 'Line one\n\n\nLine two' });
  eq(out.changes.brand, 'Chery', 'text is trimmed');
  ok(!/\n{2,}/.test(out.changes.summary), 'no blank-line runs in the summary');

  // Refusals, each with a sentence an operator can act on.
  const bad = {
    year: 1800,
    km: -5,
    price_usd: 0,
    images: []
  };
  out = lhdEditorChanges(row(), bad);
  ok(out.problems.length === 4, 'four unusable values produce four problems');
  ok(out.problems.some(p => /model year/i.test(p)), 'a year outside 1950..next year is refused by name');
  ok(out.problems.some(p => /mileage/i.test(p)), 'a negative mileage is refused by name');
  ok(out.problems.some(p => /price/i.test(p)), 'a zero price is refused by name');
  ok(out.problems.some(p => /photograph/i.test(p)), 'removing every photograph is refused by name');
  ok(!('images' in out.changes) && !('year' in out.changes) && !('price_usd' in out.changes),
    'a refused value never lands in the change set');

  // Photographs: a supplier URL is dropped (and reported), a duplicate collapses.
  out = lhdEditorChanges(row(), { images: [OWN, SUPPLIER, OWN, OWN2] });
  ok(out.problems.length === 0, 'a gallery with one odd URL still saves');
  eq(out.changes.images.length, 2, 'the supplier URL and the duplicate are dropped');
  ok(out.dropped.length === 1 && out.dropped[0] === SUPPLIER, 'the refused photograph is reported, not silently lost');

  out = lhdEditorChanges(row(), { images: [SUPPLIER] });
  ok(out.problems.length === 1 && !('images' in out.changes), 'a gallery of only supplier URLs cannot be saved');

  // A published car cannot be left photoless; a hidden one can be parked with
  // an empty gallery instead of being stuck uneditable.
  out = lhdEditorChanges(row(), { images: [], published: true });
  ok(out.problems.some(p => /needs at least one photograph/i.test(p)), 'a published car with no photographs is refused');
  out = lhdEditorChanges({ ...row(), published: false }, { images: [] });
  ok(out.problems.length === 0 && Array.isArray(out.changes.images) && out.changes.images.length === 0,
    'a hidden car may keep an empty gallery (so it is never uneditable)');
  out = lhdEditorChanges(row(), { images: [], published: false });
  ok(out.problems.length === 0, 'and unpublishing and clearing the gallery in one save is allowed');

  // A car with no name cannot render, so it cannot be saved nameless.
  out = lhdEditorChanges(row(), { brand: '', model: '', title: '' });
  ok(out.problems.some(p => /brand and a model/i.test(p)), 'clearing both brand and model is refused');

  // Empty boxes clear a value instead of keeping the old one.
  out = lhdEditorChanges(row(), { fuel: '', summary: '' });
  eq(out.changes.fuel, null, 'an emptied fuel box clears the field');
  eq(out.changes.summary, null, 'an emptied summary clears the field');
  out = lhdEditorChanges(row(), { km: '' });
  eq(out.changes.km, null, 'an emptied mileage clears the field');

  // Hide/show from the editor is the same switch as the publish button.
  out = lhdEditorChanges(row(), { published: false });
  eq(out.changes.published, false, 'the published tick is editable');
}

// ---------------------------------------------------------------------------
say('\n2) ?lhd=update — authentication, refusals and provenance');
{
  const seedRow = row();
  const db = fakeDb({ lhd_cars: [clone(seedRow)] });
  const injected = { db, getUser: userFor('ad1', 'admin'), permsFor };

  // Signed out: nothing happens.
  let r = await run({ method: 'POST', query: { lhd: 'update' }, headers: H, body: { id: 'car-1', patch: { km: 1000 } } },
    { db, getUser: async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }); }, permsFor });
  eq(r.statusCode, 401, 'signed-out update is rejected');
  eq(db.tables.lhd_cars[0].km, 22000, 'and writes nothing');

  // A role without site.write: refused by the same gate as every other write.
  r = await run({ method: 'POST', query: { lhd: 'update' }, headers: H, body: { id: 'car-1', patch: { km: 1000 } } },
    { db, getUser: userFor('v1', 'viewer'), permsFor });
  eq(r.statusCode, 403, 'a reader cannot edit a car');
  eq(db.tables.lhd_cars[0].km, 22000, 'still nothing written');

  // Missing pieces.
  r = await run({ method: 'POST', query: { lhd: 'update' }, headers: H, body: { patch: { km: 1000 } } }, injected);
  eq(r.statusCode, 400, 'no id is a 400');
  r = await run({ method: 'POST', query: { lhd: 'update' }, headers: H, body: { id: 'car-1' } }, injected);
  eq(r.statusCode, 400, 'no patch is a 400');
  r = await run({ method: 'POST', query: { lhd: 'update' }, headers: H, body: { id: 'car-1', patch: {} } }, injected);
  eq(r.statusCode, 400, 'an empty patch is a 400');
  r = await run({ method: 'POST', query: { lhd: 'update' }, headers: H, body: { id: 'gone', patch: { km: 1 } } }, injected);
  eq(r.statusCode, 404, 'a deleted car is a 404 that tells the operator to reload');

  // A refused value is refused whole: no partial write.
  r = await run({ method: 'POST', query: { lhd: 'update' }, headers: H, body: { id: 'car-1', patch: { km: 18400, year: 1800 } } }, injected);
  eq(r.statusCode, 400, 'a bad year is a 400');
  ok(Array.isArray(r.body.problems) && r.body.problems.length === 1, 'the refusal lists its problems for the desk');
  eq(db.tables.lhd_cars[0].km, 22000, 'the good half of a refused patch is NOT written');

  // The real edit.
  r = await run({
    method: 'POST', query: { lhd: 'update' }, headers: H,
    body: {
      id: 'car-1',
      patch: {
        brand: 'Chery', model: 'Tiggo 9 Pro', year: 2025, km: 18400, fuel: 'Petrol',
        body: 'SUV', transmission: 'Automatic', engine: '2.0T',
        price_usd: 15820, summary: 'Updated spec.',
        images: [OWN, SUPPLIER], published: true,
        // Forged extras: must not reach the row.
        source_url: 'https://evil.example/x', source_price_usd: 1, ref: 'AR7-LHD-9999'
      }
    }
  }, injected);
  eq(r.statusCode, 200, 'a valid edit saves');
  const saved = db.tables.lhd_cars[0];
  eq(saved.model, 'Tiggo 9 Pro', 'the model is stored');
  eq(saved.year, 2025, 'the year is stored');
  eq(saved.km, 18400, 'the mileage is stored');
  eq(saved.price_usd, 15800, 'the price is stored on the US$50 step');
  eq(saved.summary, 'Updated spec.', 'the summary is stored');
  eq(saved.images.length, 1, 'the supplier photograph was not stored');
  eq(saved.source_url, SUPPLIER, 'the source URL is untouched');
  eq(saved.source_price_usd, 11900, 'the supplier price is untouched');
  eq(saved.ref, 'AR7-LHD-0007', 'the reference is untouched');
  ok(typeof saved.updated_at === 'string' && saved.updated_at.length > 10, 'the row records when it was edited');
  ok(r.body.car && r.body.car.name === 'Chery Tiggo 9 Pro', 'the response returns the car as the website will show it');
  ok(r.body.dropped.length === 1, 'the response says one photograph was refused');

  // Hiding a car from the editor is the same switch as the row button.
  r = await run({ method: 'POST', query: { lhd: 'update' }, headers: H, body: { id: 'car-1', patch: { published: false } } }, injected);
  eq(r.statusCode, 200, 'the published tick saves');
  eq(db.tables.lhd_cars[0].published, false, 'and the car is hidden');

  // Renaming a car onto another car's identity (unique index on
  // brand/model/year) is a 409 with a sentence, not a Postgres stack.
  const clashDb = fakeDb({ lhd_cars: [clone(row())] });
  clashDb.failUpdate = { code: '23505', message: 'duplicate key value violates unique constraint "lhd_cars_brand_model_year_uidx"' };
  const clashInjected = { db: clashDb, getUser: userFor('ad1', 'admin'), permsFor };
  r = await run({ method: 'POST', query: { lhd: 'update' }, headers: H, body: { id: 'car-1', patch: { model: 'Tiggo 7' } } }, clashInjected);
  eq(r.statusCode, 409, 'a make/model/year clash is a 409');
  ok(/already has that make, model and year/i.test(r.body.error), 'and says which clash it is, in words');
  ok(!/23505|constraint/i.test(r.body.error), 'no Postgres jargon reaches the operator');

  // The action table advertises the new verb (so a stale client gets a real
  // answer, not a mystery).
  r = await run({ method: 'POST', query: { lhd: 'teleport' }, headers: H, body: {} }, injected);
  eq(r.statusCode, 400, 'an unknown action is still a 400');
  ok(/update/.test(r.body.error), 'and the message names update among the actions');
}

// ---------------------------------------------------------------------------
say('\n3) the desk — src/crm-lhd.jsx');
{
  const desk = read('src/crm-lhd.jsx');
  const api = read('api/site-content.js');

  ok(/const \[editor, setEditor\] = useState\(null\)/.test(desk), 'the desk holds the car being edited');
  ok(desk.includes('const openEditor = (car)'), 'a row can open the editor');
  ok(/lhd=update/.test(desk), 'the desk calls the update action');
  ok(/aria-label=\{`Edit \$\{carName\(car\)\}`\}/.test(desk), 'the form is announced as an edit of that car');
  ok(/<Pencil size=\{13\} \/> Edit/.test(desk), 'every stock row carries an Edit control');
  ok(desk.includes("aria-expanded={editor?.id === car.id}"), 'the Edit control says whether its panel is open');
  ok(/type="submit" className="primary"/.test(desk), 'the panel has a save button');
  ok(desk.includes('editor.problems.map'), 'the server\'s refusal is shown in the panel');
  ok(/setDesk\(prev => \(\{\s*\.\.\.prev,\s*cars: prev\.cars\.map\(c => \(c\.id === editor\.id \? \{ \.\.\.c, \.\.\.saved, id: c\.id \} : c\)\)/.test(desk.replace(/\n\s*/g, ' ')),
    'a saved car replaces its row without a full reload');
  ok(/err\.problems/.test(desk), 'the api helper carries the problem list through');
  for (const field of ['brand', 'model', 'year', 'km', 'fuel', 'body', 'transmission', 'engine', 'price_usd', 'summary']) {
    ok(desk.includes(`patchDraft('${field}'`), `the panel edits ${field}`);
  }
  ok(desk.includes('toggleDraftPhoto'), 'the panel can untick photographs');
  ok(desk.includes('lhd-photo-cover'), 'the panel marks which photograph is the card cover');

  ok(api.includes("if (action === 'update' && req.method === 'POST')"), 'the endpoint takes POST ?lhd=update');
  ok(api.includes('lhdEditorChanges(current, patch)'), 'and applies the shared rules, not its own copy');
  ok(/await assertSiteWrite\(/.test(api), 'the update path sits behind the same write permission');
}

say(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
