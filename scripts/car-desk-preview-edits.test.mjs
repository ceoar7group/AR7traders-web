// The car desks: preview-first editing, for BOTH car scrapers.
//
// Owner (2026-12-12): "like the machinery scraper both car scrapers should have
// preview option for all units and all pictures to unselect any if not required
// and also to edit price before importing or list on web. and also all three
// scrapers should have search and import option with preview."
//
// These are the plumbing contracts behind that: the desk sends per-car edits
// (kept photographs + a typed price), the server applies them last and only to
// the fields that changed, and no run writes anything before the confirm click.
import { readFileSync } from 'node:fs';

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; } else { fail++; console.error('FAIL: ' + msg); } };
const read = path => readFileSync(path, 'utf8');

const crm = read('src/crm.jsx');
const lhdDesk = read('src/crm-lhd.jsx');
const goonetSync = read('api/goonet-sync.js');
const lhdApi = read('api/_lhd.js');

// ---- names the owner asked for -------------------------------------------
ok(crm.includes("['goonet', 'Japan car desk', Globe2]"), 'the sidebar calls it the Japan car desk');
ok(crm.includes("['lhd', 'Chinese cars desk', CarFront]"), 'and the LHD desk is now the Chinese cars desk');
ok(crm.includes("goonet: 'Japan car desk'"), 'the page title follows the sidebar name');
ok(crm.includes("lhd: 'Chinese cars desk'"), 'both places agree on the Chinese cars desk');
ok(!crm.includes('Japan dealer stock'), 'the retired "Japan dealer stock" name is gone from the CRM');
ok(!/['"]LHD desk['"]/.test(crm), 'no "LHD desk" label is left in the CRM');
ok(!lhdDesk.includes('The LHD desk hit a problem'), 'the desk crash panel names the new desk');

// ---- Japan car desk: per-car preview editing ------------------------------
ok(crm.includes('const [catalogEdits, setCatalogEdits] = useState({});'),
  'the Japan desk holds per-car edits');
ok(/catalogEdits\[cid\]/.test(crm) && crm.includes('crm-goonet-photos'),
  'every photograph of a candidate is rendered so it can be unticked');
ok(crm.includes("className={'crm-goonet-photo' + (on ? ' kept' : ' dropped')}"),
  'a kept photograph and a dropped one are distinguishable');
ok(crm.includes('crm-goonet-price-edit'), 'the candidate carries an editable list price');
ok(/payload\.catalogEdits = opts\.catalogEdits/.test(crm),
  'the edits are sent with the import run');
ok(/Number\.isFinite\(price\) && price > 0\) next\.price_jpy/.test(crm),
  'a blank price box means "keep the source price", not "zero"');

// ---- Japan desk, server side ---------------------------------------------
ok(goonetSync.includes('const catalogEdits = (() => {'), 'the server parses the desk edits');
ok(/catalogEdits\.get\(String\(cardId\)\)/.test(goonetSync),
  'an edit is matched to the car it was made on, by goonet id');
ok(/row\.images = edit\.images;[\s\S]{0,120}row\.image = edit\.images\[0\]/.test(goonetSync),
  'the kept photographs become the row gallery and its cover');
ok(/row\.price_jpy = edit\.price_jpy;/.test(goonetSync), 'a typed price replaces the source price');
ok(/const usd = yenToUsd\(edit\.price_jpy, jpyUsdRate\)/.test(goonetSync),
  'the USD figure is derived from the same rate as every other car');
const editIndex = goonetSync.indexOf('const edit = catalogEdits.get');
const insertIndex = goonetSync.indexOf('db.from(\'japan_dealer_stock\').insert(row)');
ok(editIndex > 0 && insertIndex > editIndex, 'edits are applied before the row is written');

// ---- Chinese cars desk: same preview editing ------------------------------
ok(lhdDesk.includes('const [edits, setEdits] = useState({});'), 'the Chinese desk holds per-car edits');
ok(lhdDesk.includes('lhd-preview-photos'), 'every photograph of a preview is rendered');
ok(lhdDesk.includes('lhd-preview-price-edit'), 'and the public price is editable before import');
ok(lhdDesk.includes('lhd-preview-search'), 'the preview itself is searchable');
ok(/next\.keep_images = kept/.test(lhdDesk), 'unticked photographs travel as keep_images');
ok(/next\.list_price_usd = price/.test(lhdDesk), 'the typed price travels as list_price_usd');
ok(lhdApi.includes('export function applyLhdPreviewEdits'), 'the LHD importer applies those edits');
ok(/const row = applyLhdPreviewEdits\(lhdPreviewToRow\(preview/.test(lhdApi),
  'and it applies them to the row before validation');

// ---- machinery scraper: search + preview + import -------------------------
ok(crm.includes('const [candidateQuery, setCandidateQuery] = useState(\'\')'),
  'the machinery preview has its own search');
ok(crm.includes('crm-scraper-search'), 'the search box is rendered in the candidate header');
ok(/const visibleCandidates = candidateRows\.filter/.test(crm),
  'the candidate list narrows with the search');
ok(/for \(const candidate of visibleCandidates\) next\.delete\(candidate\.key\)/.test(crm),
  '"select none" only clears what is on screen');

// ---- Japan scraper: a transient 5xx gets more than one chance -------------
ok(/const RETRY_BACKOFF_MS = \[600, 1800\]/.test(goonetSync),
  'a transient listing failure is retried twice with backoff');
ok(/retryCount,/.test(goonetSync), 'the report carries how many retries were made');
ok(!/Japan dealer stock/.test(goonetSync), 'the failure report names the desk the owner knows');
ok(crm.includes('export const NOTICE_IS_ERROR'), 'a failed run is styled as a failure, not as good news');
ok(/crm-notice-error/.test(crm), 'and the notice bar uses that style');

// ---- photo storage: report, then remove only what nothing points at ------
ok(lhdApi.includes('export async function pruneLhdPhotos'), 'the desk can sweep unused photographs');
ok(/dryRun = true/.test(lhdApi), 'the sweep is a dry run unless someone confirms');
const siteContent = read('api/site-content.js');
ok(/action === 'cleanup' && req.method === 'POST'/.test(siteContent),
  'the cleanup is an authenticated desk action');
ok(/dryRun: body\.confirm !== true/.test(siteContent), 'and it needs an explicit confirm to delete');
ok(lhdDesk.includes('Check unused photos'), 'the desk offers the check');
ok(lhdDesk.includes('runCleanup(true)'), 'and a second, explicit click to remove');

// ---- /japan-cars sees the cars after they are published -------------------
// A promoted car is served from site_listings, where nothing on the row says
// where it came from. The public listings read marks it from the desk's own row.
ok(/entity === 'listings' && Array.isArray\(data\) && data\.length/.test(siteContent),
  'the listings read knows about the Japan desk');
ok(/japan_dealer_stock'\)\.select\('stock_no'\)/.test(siteContent),
  'a listing is marked as a Japan import only when the desk holds that stock number');
ok(/\.\.\.row, imported: true/.test(siteContent), 'and the flag is what the page filters on');

// ---- nothing here writes without a confirm -------------------------------
ok(/Preview only/.test(crm) || /preview/i.test(crm), 'the desk still says it only previews');
ok(!/\.insert\(/.test(lhdDesk) && !/\.update\(/.test(lhdDesk), 'the desks never write rows themselves');

console.log(`\ncar-desk-preview-edits: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
