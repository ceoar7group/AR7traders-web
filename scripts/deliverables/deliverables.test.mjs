#!/usr/bin/env node
// The three downloadable deliverables must actually run.
//
//   node scripts/deliverables/deliverables.test.mjs
//
// These are the files the owner downloads and runs on his own machine, so they
// are tested as FILES — spawned the way he would spawn them — not as source
// modules. Every run here is offline (saved fixtures, sample stock), so the
// test never depends on a live site or a credential.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const CAR = path.join(ROOT, 'downloads/car-scraper.mjs');
const MACHINERY = path.join(ROOT, 'downloads/machinery-scraper.mjs');
const SOCIAL = path.join(ROOT, 'downloads/social-media-agents.mjs');
const FIXTURES = path.join(ROOT, 'scripts/fixtures');

let pass = 0;
let fail = 0;
const check = (name, fn) => {
  try {
    fn();
    pass++;
    console.log(`  ✓ ${name}`);
  } catch (e) {
    fail++;
    console.log(`  ✗ ${name}\n      ${e.message}`);
  }
};

const run = (file, args, {env = {}, cwd = ROOT} = {}) =>
  spawnSync(process.execPath, [file, ...args], {
    cwd, encoding: 'utf8', env: {...process.env, ...env}, timeout: 120_000
  });

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ar7-deliverables-'));

console.log('\ndeliverables — the three downloadable files\n');

check('all three files exist and carry their guides', () => {
  for (const [file, marker] of [
    [CAR, 'PORTING THIS SCRAPER TO ANOTHER WEBSITE'],
    [MACHINERY, 'PORTING THIS SCRAPER TO ANOTHER WEBSITE'],
    [SOCIAL, 'EXTENDING IT — NEW CHANNEL, NEW AI, NEW STOCK SOURCE']
  ]) {
    assert.ok(fs.existsSync(file), `${path.basename(file)} is missing`);
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.length > 20_000, `${path.basename(file)} is suspiciously small`);
    assert.ok(text.includes(marker), `${path.basename(file)} is missing its guide (${marker})`);
    assert.ok(text.startsWith('#!/usr/bin/env node'), `${path.basename(file)} does not start with a shebang`);
  }
});

// ---- car scraper -----------------------------------------------------------
check('car scraper: --help', () => {
  const r = run(CAR, ['--help']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /--from-html/);
});

check('car scraper: parses a saved listing page (no network)', () => {
  const out = tmp();
  const r = run(CAR, [
    '--from-html', path.join(FIXTURES, 'goonet-listing.html'),
    '--detail-html', path.join(FIXTURES, 'goonet-detail.html'),
    '--min-photos', '2', '--out', out
  ]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /parsed 3 card\(s\)/);
  const report = JSON.parse(fs.readFileSync(path.join(out, 'cars-latest.json'), 'utf8'));
  assert.equal(report.counts.parsed, 3);
  assert.equal(report.cars.length, 3);
  const car = report.cars[0];
  for (const field of ['stock_no', 'make', 'model', 'year', 'price_jpy', 'images', 'url']) {
    assert.ok(field in car, `car record is missing ${field}`);
  }
  assert.ok(car.images.length > 0, 'no photographs on the merged car');
  const csv = fs.readFileSync(path.join(out, `cars-${new Date().toISOString().slice(0, 10)}.csv`), 'utf8');
  assert.match(csv.split('\n')[0], /^stock_no,make,model,/);
});

check('car scraper: the quality gate reports why a car was skipped', () => {
  const r = run(CAR, ['--from-html', path.join(FIXTURES, 'goonet-listing.html'), '--dry-run']);
  assert.match(r.stdout, /skipped by the quality gate/);
  assert.match(r.stdout, /photos 3\/6/);
});

check('car scraper: an unknown adapter is refused with a clear reason', () => {
  const r = run(CAR, ['--adapter', '/nonexistent/adapter.mjs']);
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /Adapter not found/);
});

// ---- machinery scraper -----------------------------------------------------
check('machinery scraper: --help', () => {
  const r = run(MACHINERY, ['--help']);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /--links/);
});

check('machinery scraper: category → product → row, offline', () => {
  const dir = tmp();
  const category = path.join(dir, 'category.html');
  fs.writeFileSync(category, `<html><body>
    <a href="https://www.made-in-china.com/product/AbCdEf/CAT-320D.html">CAT 320D</a>
    <span>US $28,000</span>
  </body></html>`);
  const out = path.join(dir, 'export');
  const r = run(MACHINERY, [
    '--from-html', category,
    '--from-product-html', path.join(FIXTURES, 'made-in-china-cat320d.html'),
    '--out', out
  ]);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /INDICATIVE FOB/i);
  const report = JSON.parse(fs.readFileSync(path.join(out, 'machines-latest.json'), 'utf8'));
  assert.equal(report.machines.length, 1);
  const machine = report.machines[0];
  assert.equal(machine.ref, 'AR7-MC-001');
  assert.match(report.price_basis, /Indicative FOB/);
  for (const field of ['type', 'brand', 'model', 'price_usd', 'images', 'source_url', 'rights_basis']) {
    assert.ok(field in machine, `machine row is missing ${field}`);
  }
  assert.ok(machine.images.length > 0, 'no photographs imported');
  assert.ok(fs.existsSync(path.join(out, `machines-${new Date().toISOString().slice(0, 10)}.csv`)));
});

// ---- social agents ---------------------------------------------------------
check('social agents: sample stock → drafts covering a car AND a machine', () => {
  const dir = tmp();
  assert.equal(run(SOCIAL, ['write-sample'], {cwd: dir}).status, 0);
  const gen = run(SOCIAL, ['generate', '2', '--stock', 'ar7-stock-sample.json'], {cwd: dir});
  assert.equal(gen.status, 0, gen.stderr);
  const queue = JSON.parse(fs.readFileSync(path.join(dir, 'social-queue.json'), 'utf8'));
  assert.equal(queue.drafts.length, 2);
  const kinds = queue.drafts.map(d => d.item.kind).sort();
  assert.deepEqual(kinds, ['machine', 'vehicle'], 'a run must cover both catalogues');
  for (const draft of queue.drafts) {
    assert.equal(draft.status, 'awaiting_review');
    assert.ok(Object.keys(draft.captions).length >= 6, 'every channel needs a caption');
    assert.match(draft.captions.instagram, /Indicative FOB USD /);
    assert.ok(draft.media.length > 0, 'a post needs the stock record’s own photograph');
  }
});

check('social agents: publishing an unapproved draft is refused', () => {
  const dir = tmp();
  run(SOCIAL, ['write-sample'], {cwd: dir});
  run(SOCIAL, ['generate', '1', '--stock', 'ar7-stock-sample.json'], {cwd: dir});
  const queue = JSON.parse(fs.readFileSync(path.join(dir, 'social-queue.json'), 'utf8'));
  const id = queue.drafts[0].id;
  const r = run(SOCIAL, ['publish', id, '--confirm'], {cwd: dir, env: {SOCIAL_AUTOPUBLISH: '1'}});
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /not approved/);
});

check('social agents: approval is not a post, and export carries every channel', () => {
  const dir = tmp();
  run(SOCIAL, ['write-sample'], {cwd: dir});
  run(SOCIAL, ['generate', '1', '--stock', 'ar7-stock-sample.json'], {cwd: dir});
  const id = JSON.parse(fs.readFileSync(path.join(dir, 'social-queue.json'), 'utf8')).drafts[0].id;
  const approve = run(SOCIAL, ['approve', id, '--by', 'Owner'], {cwd: dir});
  assert.equal(approve.status, 0, approve.stderr);
  assert.match(approve.stdout, /Approval is a decision, not a post/);

  // The autopublish switch alone must not be enough without --confirm, and
  // without credentials nothing may claim to have been posted.
  const noConfirm = run(SOCIAL, ['publish', id, '--confirm'], {cwd: dir, env: {SOCIAL_AUTOPUBLISH: ''}});
  assert.notEqual(noConfirm.status, 0);
  assert.match(noConfirm.stderr, /Autopublish is switched off/);

  const exp = run(SOCIAL, ['export', 'captions.csv'], {cwd: dir});
  assert.equal(exp.status, 0, exp.stderr);
  const header = fs.readFileSync(path.join(dir, 'captions.csv'), 'utf8').split('\n')[0];
  for (const channel of ['facebook', 'instagram', 'tiktok', 'linkedin', 'youtube', 'whatsapp']) {
    assert.ok(header.includes(`caption_${channel}`), `export is missing caption_${channel}`);
  }
});

const total = pass + fail;
console.log(`\n${pass}/${total} deliverables checks passed${fail ? ` — ${fail} FAILED` : ''}\n`);
process.exit(fail ? 1 : 0);
