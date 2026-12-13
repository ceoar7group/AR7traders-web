// CRM render test (npm run test:crm).
//
// Mounts the real <CrmApp/> in demo mode inside jsdom and walks the sidebar.
// The API-side authorization contract is pinned by crm-authz.test.mjs; this
// covers the half a server test cannot see: that the permission grid shows
// every permission the API enforces, and that each tab the sidebar offers
// actually renders instead of throwing.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
  url: 'https://ar7traders.com/crm',
  pretendToBeVisual: true
});

const g = globalThis;
const setGlobal = (k, v) => {
  try { g[k] = v; }
  catch { Object.defineProperty(g, k, { value: v, writable: true, configurable: true }); }
};
for (const k of ['window', 'document', 'navigator', 'location', 'history', 'HTMLElement', 'Element',
  'Node', 'Event', 'MouseEvent', 'CustomEvent', 'KeyboardEvent', 'PopStateEvent',
  'getComputedStyle', 'localStorage', 'sessionStorage']) setGlobal(k, dom.window[k === 'window' ? 'window' : k]);
setGlobal('window', dom.window);
setGlobal('requestAnimationFrame', cb => setTimeout(() => cb(Date.now()), 0));
setGlobal('cancelAnimationFrame', id => clearTimeout(id));
setGlobal('IS_REACT_ACT_ENVIRONMENT', true);
setGlobal('scrollTo', () => {});
setGlobal('matchMedia', dom.window.matchMedia || (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })));
setGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} takeRecords() { return []; } });
setGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
setGlobal('addEventListener', dom.window.addEventListener.bind(dom.window));
setGlobal('removeEventListener', dom.window.removeEventListener.bind(dom.window));
setGlobal('dispatchEvent', dom.window.dispatchEvent.bind(dom.window));
dom.window.scrollTo = () => {};
dom.window.HTMLElement.prototype.scrollIntoView = function () {};
const scraperRequests = [];
const scraperCandidates = Array.from({length: 8}, (_, index) => ({
  name: `Candidate machine ${index + 1}`, brand: 'AR7 Test', model: `D${index + 1}`, type: 'Excavators',
  year: 2021, hours: 1800 + index, supplierPrice: 25000 + index * 1000, listPrice: 31500 + index * 1250,
  images: [`/assets/machinery/test-${index + 1}.webp`],
  specs: [['Operating weight', `${20 + index} t`], ['Condition', 'Used']],
  source: {url: `https://supplier.example/machine-${index + 1}`, rights: 'supplier-listing', adapter: 'product-page'}
}));
setGlobal('fetch', (url, options = {}) => {
  const value = String(url);
  // The WhatsApp desk, for the stock-link block at the end of this file. A
  // configured desk with one open thread is the only state in which the
  // composer (and therefore the picker) exists.
  // The member table, for the phone-cards block at the end: the demo desk has
  // no team API, so the rows are stubbed here rather than the assertion being
  // skipped.
  if (value.includes('/api/team?action=members')) {
    return Promise.resolve({ok: true, status: 200, json: async () => ([
      {id: 'm1', full_name: 'Ahmed Khan', email: 'ahmed@ar7traders.com', role: 'sales', active: true},
      {id: 'm2', full_name: 'Daniel Mwangi', email: 'daniel@ar7traders.com', role: 'viewer', active: false}
    ])});
  }
  if (value.includes('entity=wa')) {
    if (value.includes('&with=')) return Promise.resolve({ok: true, status: 200, json: async () => ({
      messages: [{id: 1, direction: 'in', body: 'Do you have a Toyota Harrier?', created_at: '2026-11-26T10:00:00Z'}]
    })});
    if ((options.method || 'GET').toUpperCase() === 'POST') return Promise.resolve({ok: true, status: 200, json: async () => ({ok: true})});
    return Promise.resolve({ok: true, status: 200, json: async () => ({
      configured: true, number_id: '1099887766', source: 'env',
      conversations: [{wa_id: '254711223344', name: 'Ahmed Khan', last: 'Do you have a Toyota Harrier?', last_at: '2026-11-26T10:00:00Z', count: 1}]
    })});
  }
  if (value.includes('/api/site-content?import=machinery&step=scraper')) {
    scraperRequests.push({url: value, options});
    return Promise.resolve({ok: true, status: 200, json: async () => ({
      ok: true, machines: scraperCandidates, previews: scraperCandidates.map((_, index) => ({warnings: index === 0 ? ['Verify supplier hours before publication.'] : [], review: {pass: true}})),
      warnings: [], skipped: [], stats: {previews: 8}, note: 'Previews only — nothing was written.'
    })});
  }
  return Promise.resolve({ok: false, status: 404, json: async () => ({}), text: async () => ''});
});

const React = (await import('react')).default;
const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { default: CrmApp, MachineryImportPanel, uniqueCarCount, WaDeskView, VehicleGalleryModal } = await import('../src/crm.jsx');
const { vehicleShareMessage } = await import('../src/vehicle-actions.jsx');
const { machineShareMessage, machineUsdLabel } = await import('../src/machinery-data.js');

let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };
const eq = (a, b, msg) => ok(a === b, a === b ? msg : `${msg} (expected ${JSON.stringify(b)}, got ${JSON.stringify(a)})`);

const errors = [];
const realError = console.error, realWarn = console.warn;
console.error = (...a) => { errors.push(a.map(String).join(' ')); };
console.warn = () => {};

const container = document.getElementById('root');
const root = createRoot(container);
await act(async () => { root.render(React.createElement(CrmApp)); });

// Tabs that show a count render it inside the button, so the button's own
// textContent is "Leads29" — match the label span instead.
const clickText = async (selector, text) => {
  const el = [...document.querySelectorAll(selector)].find(e =>
    (e.querySelector(':scope > span')?.textContent || e.textContent || '').trim() === text);
  if (!el) return null;
  await act(async () => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  return el;
};

say('\nCRM boots');
ok(!!document.querySelector('.crm-shell'), 'the CRM shell mounts in demo mode');
ok(document.querySelector('.crm-side nav button'), 'the sidebar renders its tabs');

// ---- the Cars badge counts cars, not table rows ------------------------------
// Live incident 2026-11-04: after every imported car was promoted to BOTH the
// CRM inventory and the website, the sidebar added the two tables (141 + 167)
// and told the owner he had 308 cars. A car on both surfaces shares its
// stock_no and must count once.
say('\nThe Cars badge counts cars, not table rows');
{
  const vehicles = [{ stock_no: 'A1' }, { stock_no: 'B2' }, { stock_no: '' }];
  const listings = [{ stock_no: 'A1' }, { stock_no: 'C3' }, {}];
  eq(uniqueCarCount(vehicles, listings), 5, 'a car on both surfaces is counted once');
  eq(uniqueCarCount([], listings), 3, 'website-only listings all count');
  eq(uniqueCarCount(vehicles, []), 3, 'inventory-only vehicles all count');
  eq(uniqueCarCount(null, null), 0, 'missing tables count zero, not crash');
  eq(uniqueCarCount([{ stock_no: ' a1 ' }], [{ stock_no: 'A1' }]), 1, 'stock numbers match case- and space-insensitively');
  eq(uniqueCarCount([{}, {}], [{}, {}]), 4, 'rows with no stock number cannot be matched and count as their own car');
}

// ---- every sidebar tab renders ---------------------------------------------
say('\nEvery sidebar tab renders');
// Inventory and Website cars merged into one "Cars" tab (2026-10): the two
// record sets are sub-tabs inside the panel, pinned further down.
// 2026-11-07: 'SEO desk' + the separate 'AI Growth' tab merged into ONE
// 'Growth studio' tab (owner's request — two tabs confused operation).
const TABS = ['Overview', 'Leads', 'Customers', 'Customer accounts', 'Cars', 'Profit & sourcing',
  'Japan car desk', 'Quotes', 'Shipments', 'Tasks', 'Shipping routes',
  'News & guides', 'Machinery desk', 'Approvals', 'Team & permissions', 'People & payroll', 'Website settings',
  'Price offers', 'Growth studio', 'Site guardian', 'Activity log'];
for (const label of TABS) {
  const btn = await clickText('.crm-side nav button', label);
  if (!btn) { ok(false, `"${label}" tab is missing from the sidebar`); continue; }
  const heading = document.querySelector('.crm-top-title h1')?.textContent || '';
  const main = document.querySelector('.crm-main');
  ok(!!main && main.children.length > 0 && !/failed to load/i.test(document.body.textContent),
    `"${label}" renders (heading: ${heading.trim()})`);
  if (label === 'Customer accounts') {
    // These four KPIs read NaN straight onto the screen when sum() was called
    // without an accumulator, and "Lifetime revenue" quietly showed $0.
    const kpis = [...document.querySelectorAll('.acc-kpis article')]
      .map(a => [a.querySelector('span')?.textContent, a.querySelector('b')?.textContent || '']);
    for (const [name, value] of kpis)
      ok(!/NaN|undefined|null/.test(value), `the "${name}" KPI renders a real figure ("${value}")`);
    const revenue = kpis.find(([n]) => /revenue/i.test(n))?.[1] || '';
    ok(/\$[\d,]+/.test(revenue) && revenue !== '$0', `lifetime revenue is summed, not collapsed to zero (${revenue})`);
  }
}

say('\nGrowth navigation remains singular and staff-only');
{
  // 2026-11-07: label renamed 'SEO desk' → 'Growth studio' when the SEO desk
  // and AI Growth merged into one tab. Still exactly one sidebar entry.
  const seoSidebar = [...document.querySelectorAll('.crm-side nav button')].filter(button =>
    (button.querySelector(':scope > span')?.textContent || '').trim() === 'Growth studio');
  ok(seoSidebar.length === 1, 'the single Growth studio tab remains in the CRM sidebar');
  ok(![...document.querySelectorAll('.crm-side nav button')].some(button =>
    /^(SEO desk|AI Growth)$/.test((button.querySelector(':scope > span')?.textContent || '').trim())),
    'the old separate SEO desk / AI Growth tabs are gone — merged, not duplicated');
  ok(!!document.querySelector('.crm-staff-tools small') && /STAFF TOOLS/.test(document.querySelector('.crm-staff-tools small').textContent),
    'the Staff Tools divider remains');
  ok(!document.querySelector('.crm-staff-tools a[href="/seo"]'), 'the duplicate shortcut below the divider is removed');
}

// ---- the merged cars panel ---------------------------------------------------
// Inventory and Website cars are one sidebar tab with two sub-tabs. Both
// record sets stay separate underneath (different API endpoints), so the test
// pins the view-level merge: the toggle exists, both sides render their own
// rows, and the switch flips the heading and the table.
say('\nMerged cars panel');
await clickText('.crm-side nav button', 'Cars');
{
  const subtabs = () => [...document.querySelectorAll('.crm-subtabs button')];
  ok(subtabs().length === 2, 'the cars panel offers exactly two sub-tabs');
  const invTab = subtabs().find(b => /CRM inventory/i.test(b.textContent));
  const webTab = subtabs().find(b => /Website cars/i.test(b.textContent));
  ok(!!invTab && invTab.getAttribute('aria-selected') === 'true', 'CRM inventory is the default sub-tab');
  ok(!!webTab && webTab.getAttribute('aria-selected') === 'false', 'Website cars starts unselected');
  ok(/\d+/.test(invTab?.textContent || '') && /\d+/.test(webTab?.textContent || ''),
    'both sub-tabs carry their record counts');

  const headingOf = () => document.querySelector('.crm-top-title h1')?.textContent || '';
  ok(/vehicle inventory/i.test(headingOf()), `the inventory sub-tab shows the inventory heading ("${headingOf()}")`);
  const invRows = document.querySelectorAll('.crm-table-wrap table tbody tr').length;
  ok(invRows > 0, `the inventory sub-tab lists vehicles (${invRows} rows)`);

  await act(async () => { webTab.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  ok(subtabs().find(b => /Website cars/i.test(b.textContent))?.getAttribute('aria-selected') === 'true',
    'clicking Website cars selects it');
  ok(/website cars/i.test(headingOf()), `the showroom sub-tab shows its own heading ("${headingOf()}")`);
  const webRows = document.querySelectorAll('.crm-table-wrap table tbody tr').length;
  ok(webRows > 0, `the showroom sub-tab lists website cars (${webRows} rows)`);
  const syncBtn = [...document.querySelectorAll('.crm-tools .crm-sync')].find(b => /sync website stock/i.test(b.textContent));
  ok(!!syncBtn, 'the showroom sub-tab keeps the website stock sync action');

  await act(async () => { invTab.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  ok(document.querySelectorAll('.crm-table-wrap table tbody tr').length === invRows,
    'switching back restores the inventory rows');

  // Nothing in the sidebar still opens the old standalone Website cars tab.
  ok(![...document.querySelectorAll('.crm-side nav button')].some(b =>
    (b.querySelector(':scope > span')?.textContent || '').trim() === 'Website cars'),
    'the old Website cars sidebar entry is gone');
}

// ---- the Goo-net import assistant -------------------------------------------
// The assistant writes nothing until an explicit Import, so its render-level
// contract is: it exists for staff who can write stock, it stays closed until
// opened, and Import is dead until a server preview has been produced.
say('\nGoo-net import assistant');
await clickText('.crm-side nav button', 'Japan car desk');
const importToggle = document.querySelector('.crm-goonet .crm-import-toggle');
ok(!!importToggle, 'the Japan car desk tab offers "Import from Goo-net URLs"');
ok(!document.querySelector('.crm-goonet .crm-import-body'), 'the assistant is closed until it is opened');
if (importToggle) {
  await act(async () => { importToggle.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  const body = document.querySelector('.crm-goonet .crm-import-body');
  ok(!!body, 'opening it reveals the paste box');
  const area = body?.querySelector('textarea');
  ok(!!area, 'there is a textarea for the URLs');
  const buttons = [...(body?.querySelectorAll('.crm-import-actions button') || [])];
  ok(buttons.length === 3, `it offers Preview, Import and Clear (${buttons.map(b => b.textContent.trim()).join(' / ')})`);
  const importBtn = buttons.find(b => /Import/.test(b.textContent));
  ok(importBtn && importBtn.disabled, 'Import is disabled before anything has been previewed');
  const previewBtn = buttons.find(b => /Preview/.test(b.textContent));
  ok(previewBtn && previewBtn.disabled, 'Preview is disabled while the box is empty');
  if (area) {
    // React tracks the textarea value, so set it through the native setter.
    const setValue = Object.getOwnPropertyDescriptor(dom.window.HTMLTextAreaElement.prototype, 'value').set;
    await act(async () => {
      setValue.call(area, 'https://www.goo-net.com/usedcar/spread/goo/15/988026092600206860001.html');
      area.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    });
    const after = [...body.querySelectorAll('.crm-import-actions button')];
    ok(!after.find(b => /Preview/.test(b.textContent))?.disabled, 'Preview wakes up once a URL is pasted');
    ok(after.find(b => /Import/.test(b.textContent))?.disabled, 'Import stays disabled until the server has previewed the list');
    if (previewBtn) {
      await act(async () => { after.find(b => /Preview/.test(b.textContent)).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
      const notice = document.querySelector('.crm-notice span')?.textContent || '';
      ok(/demo mode/i.test(notice), `in demo mode Preview explains itself instead of faking a fetch ("${notice}")`);
    }
  }
}

// ---- "already added" is visible on the Japan car desk row ---------------
// The owner's ask: once an imported car has been added to the inventory, the
// CRM must say so on the row instead of offering to add it again. The demo
// seed has one car promoted to the website (g2) and one to the inventory (g4),
// and two unpromoted ones (g1, g3) — exactly the four states to pin.
say('\nJapan car desk: "already added" state');
await clickText('.crm-side nav button', 'Japan car desk');
{
  const rowsOf = () => [...document.querySelectorAll('.crm-goonet tbody tr')];
  const rowFor = model => rowsOf().find(tr => (tr.textContent || '').includes(model));
  // 2026-10-11: the row's actions moved from six inline pills into Edit + a
  // labelled overflow menu (the pills were clipped at the scroller's right
  // edge). The wrapper keeps its .goonet-actions marker, and the menu labels
  // are matched case-insensitively below because they are now written as
  // sentences ("Copy to inventory") rather than single words.
  const actionsOf = model => [...(rowFor(model)?.querySelectorAll('.goonet-actions button') || [])];
  const labelOf = model => rowFor(model)?.querySelector('td:nth-child(10) em')?.textContent?.trim() || '';

  const g2 = rowFor('Harrier Z Leather Package');
  const g4 = rowFor('Vezel Hybrid Z Honda Sensing');
  ok(!!g2 && !!g4, 'the imported rows render');
  // The demo seed mirrors the live database: those cars are also in the website
  // listings, so "on the website" is read from the Website cars records, not
  // only from the row's flag.
  eq(labelOf('Harrier Z Leather Package'), 'On website', 'a car on the website shows as "On website"');
  eq(labelOf('Vezel Hybrid Z Honda Sensing'), 'Website + inventory',
    'a car in both places shows both, read from the records themselves');
  const g2Website = actionsOf('Harrier Z Leather Package').find(b => /On website/.test(b.textContent));
  const g4Inventory = actionsOf('Vezel Hybrid Z Honda Sensing').find(b => /In inventory/.test(b.textContent));
  ok(g2Website && g2Website.disabled, 'the Website button is replaced by a disabled "On website" confirmation');
  ok(g4Inventory && g4Inventory.disabled, 'the Inventory button is replaced by a disabled "In inventory" confirmation');
  ok(/already/i.test(g4Inventory?.getAttribute('title') || ''), 'the title says it is already there, and where to find it');

  // Pressing Inventory on a car that is not in the inventory adds it and flips
  // the row to the "already added" state right away.
  const realConfirm = dom.window.confirm;
  dom.window.confirm = () => true;
  const before = actionsOf('Harrier S').find(b => /inventory/i.test(b.textContent));
  ok(!!before && !before.disabled, 'a car that is not in the inventory still offers the Inventory action');
  await act(async () => { before.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  let notice = document.querySelector('.crm-notice span')?.textContent || '';
  ok(/inventory/i.test(notice) && !/already/i.test(notice), `the notice reports the add ("${notice}")`);
  eq(labelOf('Harrier S'), 'Website + inventory', 'the row shows the added state immediately');
  const after = actionsOf('Harrier S').find(b => /In inventory/.test(b.textContent));
  ok(after && after.disabled, 'and the action is replaced by the confirmation, so it cannot be added twice');
  ok([...document.querySelectorAll('.crm-goonet tbody tr')].filter(tr => (tr.textContent || '').includes('Harrier S')).length === 1,
    'no duplicate row appears for the same car');

  // A car in NEITHER place shows no promoted state and offers both actions —
  // built by adding a row to the demo list and asking the CRM to refresh, which
  // is the same code path the Refresh button uses.
  const stored = JSON.parse(dom.window.localStorage.getItem('ar7-crm-goonet') || '[]');
  dom.window.localStorage.setItem('ar7-crm-goonet', JSON.stringify([...stored, {
    id: 'g9', goonet_id: 'TEST-STOCK-9', stock_no: 'TEST-STOCK-9', make: 'Subaru', model: 'Forester Test',
    year: 2021, km: '30,000', fuel: 'Petrol', body: 'SUV', price: '$19,000', price_usd: 19000,
    status: 'New Arrival', location: 'Saitama', available: true, promoted: 'none',
    imported_at: '2026-10-01T09:00:00Z', photo_count: 6, quality_score: 80,
    images: ['/assets/ar7-mark.png']
  }]));
  const refresh = [...document.querySelectorAll('.crm-goonet .crm-tools button')]
    .find(b => (b.getAttribute('title') || '').includes('Refresh records'));
  await act(async () => { refresh?.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  ok(!!rowFor('Forester Test'), 'the refreshed list shows the new car');
  eq(labelOf('Forester Test'), '—', 'a car in neither place shows no promoted state');
  const freshActions = actionsOf('Forester Test').map(b => b.textContent.trim());
  ok(freshActions.some(t => /website/i.test(t)) && freshActions.some(t => /inventory/i.test(t)),
    `both actions are offered for a car that has not been copied yet (${freshActions.join(' / ')})`);

  const subaru = actionsOf('Forester Test').find(b => /inventory/i.test(b.textContent));
  await act(async () => { subaru.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  notice = document.querySelector('.crm-notice span')?.textContent || '';
  ok(/inventory/i.test(notice), `the add is confirmed in words ("${notice}")`);
  eq(labelOf('Forester Test'), 'In inventory', 'and the row is now marked as added');
  ok(!!actionsOf('Forester Test').find(b => /In inventory/.test(b.textContent))?.disabled,
    'pressing it again is not possible — the CRM cannot copy the same car twice');
  dom.window.confirm = realConfirm;
}

// ---- the permission grid matches what the API enforces ----------------------
say('\nTeam & permissions grid');
await clickText('.crm-side nav button', 'Team & permissions');
const gridRows = [...document.querySelectorAll('.perm-table tbody tr')];
const rowLabels = gridRows.map(r => r.querySelector('td')?.textContent?.trim());
const colsPerRow = gridRows.map(r => r.querySelectorAll('.perm-cell').length);

// The permissions the API actually checks. If a permission is enforced by an
// endpoint but missing from the grid, an admin cannot grant or revoke it.
const ENFORCED = [
  'Add / edit leads', 'Add / edit customers', 'Add / edit inventory', 'Add / edit orders',
  'Record & apply payments', 'Add / edit quotes', 'Add / edit shipments', 'Add / edit tasks',
  'Edit the public website', 'Manage team members', 'Approve or reject requests',
  'Delete without approval', 'Open a customer account', 'Change website settings',
  'View staff & performance', 'Add / edit staff records', 'View salaries & payslips',
  'Run payroll & mark paid'
];
for (const label of ENFORCED) ok(rowLabels.includes(label), `the grid has a row for "${label}"`);
ok(gridRows.length === ENFORCED.length,
  `the grid has exactly the enforced permissions (${gridRows.length} rows / ${ENFORCED.length} enforced)`);
ok(colsPerRow.every(n => n === 5), 'every permission row has a box for each of the 5 roles');
const adminBoxes = gridRows.map(r => r.querySelectorAll('.perm-cell input')[0]);
ok(adminBoxes.every(b => b.checked && b.disabled), 'the admin column is ticked and locked on every row');

// ---- tables that carry row actions become labelled cards on a phone --------
// The permission matrix stays a matrix (it is a grid of role × permission by
// nature), but the member table does not: below 820px each row is a card and
// every cell prints the header it lost, so "which column is this?" never
// depends on scrolling a 900px table sideways.
const memberTable = document.querySelector('.crm-team .crm-table-wrap.crm-cards-sm');
ok(!!memberTable, 'the member table carries crm-cards-sm, so it cards below 820px');
{
  const cells = [...(memberTable?.querySelectorAll('tbody td') || [])];
  ok(cells.length > 0, `the member table renders rows (${cells.length} cells)`);
  ok(cells.every(td => td.hasAttribute('data-label') || td.classList.contains('crm-row-actions')),
    'every member cell carries its header as a label (or is the action row, which needs none)');
  ok(cells.some(td => td.classList.contains('crm-cell-title')), 'and the name is the card title, not a labelled field');
}

// ---- Price offers: the same card treatment --------------------------------
say('\nPrice offers on a phone');
await clickText('.crm-side nav button', 'Price offers');
{
  const wrap = document.querySelector('.stock-discount-current .crm-table-wrap');
  ok(!!wrap && wrap.classList.contains('crm-cards-sm'),
    'the published-discounts table cards below 820px instead of scrolling sideways');
  const cells = [...(wrap?.querySelectorAll('tbody td') || [])].filter(td => !td.hasAttribute('colspan'));
  ok(cells.length === 0 || cells.every(td => td.hasAttribute('data-label') || td.classList.contains('crm-row-actions')),
    'every discount cell prints its header (or is the action row)');
}
await clickText('.crm-side nav button', 'Team & permissions');

// ---- the machinery desk ---------------------------------------------------
// The owner's acceptance criteria, at the level only a render test can see:
// every machine is listed, and the table says who added it and who (or what)
// published it.
say('\nMachinery desk');
await clickText('.crm-side nav button', 'Machinery desk');
{
  const heads = [...document.querySelectorAll('.crm-table-wrap table thead th')]
    .map(th => (th.textContent || '').trim());
  ok(heads.some(h => /added\s*by/i.test(h)), `the table has an "Added by" column (${heads.join(' | ')})`);
  ok(heads.some(h => /published\s*by/i.test(h)), 'the table has a "Published by" column');
  ok(heads.some(h => /ref/i.test(h)), 'the table has a Reference column');

  if (!document.querySelector('.crm-table-wrap')) {
    const main = document.querySelector('.crm-main');
  }
  const bodyRows = [...document.querySelectorAll('.crm-table-wrap table tbody tr')];
  ok(bodyRows.length > 0, `the desk lists machines in demo mode (${bodyRows.length} rows)`);

  // Every row must be able to answer "who added it" and "who published it".
  const blankAttribution = bodyRows.filter(tr => {
    const cells = [...tr.querySelectorAll('td')].map(td => (td.textContent || '').trim());
    return cells.some(c => c === 'undefined' || c === 'null');
  });
  ok(blankAttribution.length === 0,
    `no row prints "undefined" or "null" for who added or published it${blankAttribution.length ? ` (${blankAttribution.length} bad)` : ''}`);

  // Every machine in the database is listed — that is the policy. So a row
  // must offer Unpublish (the deliberate act) rather than Publish (approval).
  const unpublish = [...document.querySelectorAll('.crm-row-actions button')]
    .filter(b => /unpublish/i.test(b.textContent || ''));
  ok(unpublish.length > 0, `published machines offer Unpublish (${unpublish.length} buttons)`);
  const publish = [...document.querySelectorAll('.crm-row-actions button')]
    .filter(b => /^\s*publish\s*$/i.test(b.textContent || ''));
  ok(publish.length === 0, 'no machine is waiting behind a Publish approval step');

  ok([...document.querySelectorAll('.crm-row-actions button')].some(b => /photos/i.test(b.textContent || '')),
    'each row can open the photo editor');
}

// ---- machinery photos record their basis -----------------------------------
// 2026-10-07: a photograph is never withheld for want of an agreement — it
// publishes with the machine, exactly like a car listing's photo. The editor
// keeps the basis beside every photo and flags the ones that still have none,
// so the provenance is visible in the desk.
say('\nMachinery photo basis');
{
  const photosBtn = [...document.querySelectorAll('.crm-row-actions button')]
    .find(b => /photos/i.test(b.textContent || ''));
  ok(!!photosBtn, 'the photo editor button is present');
  if (photosBtn) {
    await act(async () => { photosBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
    const modal = document.querySelector('.crm-photo-modal');
    ok(!!modal, 'the photo editor opens');

    const selects = [...(modal?.querySelectorAll('figcaption select') || [])];
    ok(selects.length > 0, `each photo carries a basis dropdown (${selects.length} photos)`);
    // Every accepted basis, plus the "no basis yet" option.
    const emptyOption = selects[0] && [...selects[0].options].some(o => o.value === '');
    ok(!!emptyOption, 'a photo can be added with no basis recorded yet');
    const known = selects[0] ? [...selects[0].options].map(o => o.value).filter(Boolean) : [];
    for (const basis of ['supplier-listing', 'own-photo', 'supplier-permission', 'dropship-authorized'])
      ok(known.includes(basis), `the editor offers "${basis}" as a photo basis`);
    const addSelect = modal?.querySelector('.photo-add-row select');
    ok(addSelect?.value === 'supplier-listing',
      `a newly added photo starts on the supplier-listing basis (${addSelect?.value})`);

    // Choose "no basis" on the first photo: it is flagged for provenance — the
    // photograph itself is not withheld.
    if (selects[0]) {
      await act(async () => {
        selects[0].value = '';
        selects[0].dispatchEvent(new dom.window.Event('change', { bubbles: true }));
      });
      const flagged = document.querySelectorAll('.crm-photo-modal figure.is-unlabelled').length;
      ok(flagged > 0, `a photo with no basis recorded is flagged (${flagged} flagged)`);
      ok(document.querySelectorAll('.crm-photo-modal figure.is-held').length === 0,
        'and nothing is marked as withheld — the photo still publishes');
      ok(/without a basis/i.test(document.querySelector('.crm-photo-modal footer')?.textContent || ''),
        'the save button says how many photos still need a basis');
    }

    const closeBtn = document.querySelector('.crm-photo-modal footer .crm-ghost-btn');
    if (closeBtn) await act(async () => { closeBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
  }
}


// ---- machinery review queue ------------------------------------------------
// The queue exists so a machine that is listed but not finished cannot hide.
// Only chips backed by real machines are shown, so a clean desk looks clean.
say('\nMachinery review queue');
await clickText('.crm-side nav button', 'Machinery desk');
{
  const chips = [...document.querySelectorAll('.crm-chips .crm-chip')].map(c => ({
    label: (c.textContent || '').replace(/\d+$/, '').trim(),
    count: Number((c.textContent || '').match(/(\d+)$/)?.[1] || 0)
  }));
  ok(chips.length > 0, `the desk offers review chips (${chips.map(c => c.label).join(', ') || 'none'})`);
  ok(chips[0]?.label === 'All', 'the first chip is "All"');
  // Only chips with something behind them are rendered.
  ok(chips.slice(1).every(c => c.count > 0),
    `no chip is shown for a problem no machine has (${chips.slice(1).map(c => `${c.label}=${c.count}`).join(', ') || 'none shown'})`);

  // Filtering by a chip narrows the table to exactly those machines.
  const target = chips.slice(1)[0];
  if (target) {
    const chipBtn = [...document.querySelectorAll('.crm-chips .crm-chip')]
      .find(c => (c.textContent || '').startsWith(target.label));
    await act(async () => { chipBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
    const rows = document.querySelectorAll('.crm-table-wrap table tbody tr').length;
    ok(rows === target.count, `"${target.label}" filters to its own count (${rows} rows, chip says ${target.count})`);
    ok(rows > 0, 'and is not an empty table');
    ok(rows < Number(chips[0].count) || target.count === chips[0].count,
      'the filter narrowed the list');

    // Back to All restores everything.
    const all = [...document.querySelectorAll('.crm-chips .crm-chip')].find(c => (c.textContent || '').startsWith('All'));
    await act(async () => { all.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
    ok(document.querySelectorAll('.crm-table-wrap table tbody tr').length === chips[0].count, '"All" restores the full list');
  }
}

// ---- machinery import: paste a supplier link -------------------------------
// Nothing is written until the operator has read the machine and pressed
// Import. That is enforced by the server, but the UI has to make it obvious:
// Preview is dead until a link is pasted, and Import does not exist until a
// preview has come back.
say('\nMachinery import panel');
await clickText('.crm-side nav button', 'Machinery desk');
{
  const panel = document.querySelector('.crm-import-panel');
  ok(!!panel, 'the machinery desk offers an import panel');
  const toggle = panel?.querySelector('.crm-import-toggle');
  ok(!!toggle, 'it has a toggle');
  ok(!panel?.querySelector('.crm-import-body'), 'it is closed until opened');

  if (toggle) {
    await act(async () => { toggle.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true })); });
    const body = document.querySelector('.crm-import-body');
    ok(!!body, 'opening it reveals the link box');

    const input = body?.querySelector('input[type="url"]');
    ok(!!input, 'there is a box for the supplier link');
    const rightsSelect = body?.querySelector('select');
    ok(!!rightsSelect, 'there is a rights-basis dropdown');
    // 2026-10-07: the importer carries the supplier-listing basis by default and
    // needs no drop-shipping / written-agreement step.
    ok(rightsSelect?.value === 'supplier-listing',
      `the default photo basis is supplier-listing (${rightsSelect?.value})`);
    for (const basis of ['supplier-listing', 'own-photo', 'supplier-permission', 'dropship-authorized'])
      ok(!!rightsSelect && [...rightsSelect.options].some(o => o.value === basis),
        `it offers "${basis}" as a rights basis`);

    // The scraper: a category picker plus the Run scraper button, both beside
    // the paste-a-link toggle (the backend they call is pinned by
    // scripts/machinery-scraper.test.mjs).
    const scraperBtn = document.querySelector('.crm-scraper-toggle');
    ok(!!scraperBtn && /run scraper/i.test(scraperBtn.textContent), 'the desk offers "Run scraper"');
    const catSelect = document.querySelector('.crm-scraper-cat');
    ok(!!catSelect, 'the scraper has a category picker');
    const cats = catSelect ? [...catSelect.options].map(o => o.value) : [];
    ok(['excavators', 'loaders', 'trucks', 'cranes'].every(c => cats.includes(c)),
      `it crawls the four machine types (${cats.join(', ')})`);

    const buttons = () => [...document.querySelectorAll('.crm-import-body button')].map(b => (b.textContent || '').trim());
    const previewBtn = () => [...document.querySelectorAll('.crm-import-body button')].find(b => /preview/i.test(b.textContent || ''));
    ok(!!previewBtn(), `Preview is offered (${buttons().join(' / ')})`);
    ok(previewBtn()?.disabled === true, 'Preview is disabled until a link is pasted');
    ok(!buttons().some(b => /^import machine$/i.test(b)), 'Import does not exist before a preview');

    // Type a link: Preview wakes up, Import still does not exist.
    if (input) {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set;
        setter.call(input, 'https://supplier.example/product/doosan-dx300lc');
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
      });
      ok(previewBtn()?.disabled === false, 'Preview wakes up once a link is pasted');
      ok(![...document.querySelectorAll('.crm-import-body button')].some(b => /^import machine$/i.test(b.textContent || '')),
        'Import still does not exist — the machine has not been read yet');
    }
  }
}

// ---- scraper cap, candidate selection and write confirmation ----------------
say('\\nMachinery scraper review and explicit confirmation');
{
  const host = document.createElement('div');
  document.body.appendChild(host);
  const panelRoot = createRoot(host);
  const notices = [];
  let imported = 0;
  let confirmAnswer = false;
  const confirmations = [];
  dom.window.confirm = message => { confirmations.push(String(message)); return confirmAnswer; };
  await act(async () => {
    panelRoot.render(React.createElement(MachineryImportPanel, {
      token: 'machinery-test-token', canWrite: true,
      notify: message => notices.push(message), onImported: () => { imported++; }
    }));
  });
  const runScraper = host.querySelector('.crm-scraper-toggle');
  ok(!!runScraper, 'the scraper action is mounted in the import panel');
  if (runScraper) {
    await act(async () => { runScraper.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 0)); });
  }
  const request = scraperRequests.at(-1);
  ok(!!request, 'the scraper sends a same-origin preview request');
  // 2026-10-08: the per-run count is the operator's, defaulting to the server's
  // machinery_scraper_batch (8). The ceiling is still 24 and is asserted in
  // scripts/machinery-receipt.test.jsx, which also drives the input itself.
  ok(JSON.parse(request?.options.body || '{}').limit === 8,
    `the UI asks the API for the operator's per-run count, 8 by default (got ${JSON.parse(request?.options.body || '{}').limit})`);
  const candidateRows = [...host.querySelectorAll('.crm-scraper-list > li')];
  ok(candidateRows.length === scraperCandidates.length,
    `the UI shows every candidate the run returned (${candidateRows.length})`);
  ok(host.querySelector('.crm-scraper-selection b')?.textContent.trim() === `${scraperCandidates.length} of ${scraperCandidates.length} selected`,
    'the selected count is explicit');
  ok(host.querySelectorAll('.crm-scraper-check input[type="checkbox"]').length === scraperCandidates.length,
    'each candidate has its own checkbox');
  ok(host.querySelector('.crm-import-body select[aria-label="Photo rights basis"]')?.value === 'supplier-listing',
    'the supplier-photo basis defaults to supplier-listing');
  ok(candidateRows[0]?.textContent.includes('supplier $25,000') && candidateRows[0]?.textContent.includes('usable photo'),
    'each candidate shows readable price and photo details');
  ok(candidateRows[0]?.querySelector('details') && candidateRows[0]?.querySelector('a[href^="https://supplier.example/"]'),
    'candidate rows expose supplier specs and the source link');
  ok(/Preview only: nothing has been written/.test(host.textContent), 'the scraper result is clearly marked preview-only');
  ok(scraperRequests.every(call => !call.url.includes('step=confirm')), 'preview did not make a write request');

  const selectionButtons = [...host.querySelectorAll('.crm-scraper-selection button')];
  const selectNone = selectionButtons.find(button => /select none/i.test(button.textContent));
  const selectAll = selectionButtons.find(button => /select all/i.test(button.textContent));
  ok(!!selectNone && !!selectAll, 'select-all and select-none controls are both present');
  if (selectNone) await act(async () => { selectNone.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  const total = scraperCandidates.length;
  ok(host.querySelector('.crm-scraper-selection b')?.textContent.trim() === `0 of ${total} selected`, 'select-none clears the batch');
  let confirmButton = [...host.querySelectorAll('.crm-import-actions button')].find(button => /confirm import/i.test(button.textContent));
  ok(confirmButton?.disabled === true, 'the write action is disabled with no candidates selected');
  if (selectAll) await act(async () => { selectAll.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  confirmButton = [...host.querySelectorAll('.crm-import-actions button')].find(button => /confirm import/i.test(button.textContent));
  ok(host.querySelector('.crm-scraper-selection b')?.textContent.trim() === `${total} of ${total} selected` && !confirmButton?.disabled,
    'select-all restores every candidate and enables the write action');

  if (confirmButton) await act(async () => { confirmButton.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  ok(confirmations.length === 1 && new RegExp(`${total} selected machine`).test(confirmations[0]) && /published to the public machinery catalogue immediately/i.test(confirmations[0]),
    'a write requires confirmation that names the selected count and publication state');
  ok(host.querySelectorAll('.crm-scraper-list > li').length === total && imported === 0,
    'declining confirmation keeps the preview and performs no write');
  ok(scraperRequests.every(call => !call.url.includes('step=confirm')), 'cancelling never invokes the confirm endpoint');

  confirmAnswer = true;
  confirmButton = [...host.querySelectorAll('.crm-import-actions button')].find(button => /confirm import/i.test(button.textContent));
  if (confirmButton) await act(async () => { confirmButton.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  ok(confirmations.length === 2 && imported === 1, 'accepting the confirmation proceeds through the demo-mode confirmation path');
  // 2026-11-08: the owner asked for the word "demo" to disappear from the UI;
  // the offline-mode notice now says "offline mode" instead.
  ok(notices.some(message => /published.*offline mode/i.test(message)), 'the UI reports the offline publication state explicitly');
  await act(async () => { panelRoot.unmount(); });
  host.remove();
}

// ---- Round 12 (2026-11): vessel tracking, calls-by-agent, template languages
say('\nVessel tracking is free deep links, not an API');
{
  await clickText('.crm-side nav button', 'Overview');
  // Dashboard logistics card: the vessel name itself is the tracking link.
  const dashLinks = [...document.querySelectorAll('.crm-vessel-link')];
  ok(dashLinks.length >= 3, `every in-transit vessel on the dashboard links to live AIS (${dashLinks.length} links)`);
  ok(dashLinks.every(a => a.href.startsWith('https://www.vesselfinder.com/vessels?name=')),
    'dashboard vessel links point at VesselFinder — no API key, no cost');
  ok(dashLinks.some(a => a.href.includes(encodeURIComponent('AR7 Valiant'))),
    'the vessel name is URL-encoded into the search');

  // Shipments table: the vessel cell carries a Track link that does not
  // hijack the row's edit click.
  await clickText('.crm-side nav button', 'Shipments');
  const cells = [...document.querySelectorAll('.crm-vessel-cell a')];
  ok(cells.length >= 3, `every shipment row grows a Track link (${cells.length})`);
  ok(cells.every(a => a.target === '_blank' && a.rel.includes('noreferrer')),
    'tracking opens in a new tab with noreferrer');
}

say('\nDashboard shows calls by agent against the daily target');
{
  await clickText('.crm-side nav button', 'Overview');
  const panel = [...document.querySelectorAll('.crm-panel')].find(p => /Calls by agent/.test(p.textContent));
  ok(!!panel, 'the "Calls by agent" panel is on the overview');
  const rowsEls = [...(panel?.querySelectorAll('.crm-agent-call-row') || [])];
  ok(rowsEls.length >= 2, `both demo agents appear (${rowsEls.length} agents)`);
  ok(rowsEls.every(r => / \/ 10 today$/.test(r.querySelector('small')?.textContent || '')),
    'each agent is measured against the 10-calls-a-day target');
  const omar = rowsEls.find(r => /Omar Ali/.test(r.textContent));
  ok(!!omar && /2 this week/.test(omar.textContent), 'week counts include days before today');
  ok(/Target is 10 logged calls/.test(panel?.textContent || ''), 'the target is stated, not implied');
}

say('\nWhatsApp templates speak the lead\u2019s language');
{
  await clickText('.crm-side nav button', 'Call desk');
  const rowsEls = [...document.querySelectorAll('.crm-call-row')];
  ok(rowsEls.length >= 3, `the call queue renders (${rowsEls.length} rows)`);
  const langSelects = [...document.querySelectorAll('.crm-call-lang')];
  ok(langSelects.length === rowsEls.length, 'every row gets a language picker');
  ok(langSelects.every(s => s.options.length === 6), 'six languages: EN, FR, SW, UR (Roman), AR, PT');

  const rowFor = name => rowsEls.find(r => r.textContent.includes(name));
  const waOf = row => decodeURIComponent((row?.querySelector('.crm-call-act.is-wa')?.href || '').split('text=')[1] || '');

  // Ahmed Khan (Pakistan) defaults to Roman Urdu — the WhatsApp norm there.
  const ahmed = rowFor('Ahmed Khan');
  ok(ahmed?.querySelector('.crm-call-lang')?.value === 'ur', 'a Pakistan lead defaults to Urdu (Roman)');
  ok(/Assalam o alaikum Ahmed/.test(waOf(ahmed)), `the pre-filled message opens in Roman Urdu ("${waOf(ahmed).slice(0, 40)}…")`);

  // Kenya stays English by design — business runs in English and the agent
  // can switch to Kiswahili per row.
  const daniel = rowFor('Daniel Mwangi');
  ok(daniel?.querySelector('.crm-call-lang')?.value === 'en', 'a Kenya lead conservatively defaults to English');
  const sel = daniel?.querySelector('.crm-call-lang');
  await act(async () => {
    sel.value = 'sw';
    sel.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
  });
  ok(/Habari Daniel/.test(waOf(rowFor('Daniel Mwangi'))), 'switching the row to Kiswahili re-fills the message');

  // No template in any language may claim a price or stock position.
  const texts = [];
  for (const lang of ['en', 'fr', 'sw', 'ur', 'ar', 'pt']) {
    for (const row of rowsEls) {
      const s = row.querySelector('.crm-call-lang');
      await act(async () => { s.value = lang; s.dispatchEvent(new dom.window.Event('change', { bubbles: true })); });
    }
    [...document.querySelectorAll('.crm-call-row')].forEach(r => texts.push(waOf(r)));
  }
  ok(texts.length > 0 && texts.every(t => !/\$\s?\d|USD|JPY|KES|PKR|in stock|available now/i.test(t)),
    'no template in any language claims a price or stock — that stays in verified quotations');
}

// ---- WhatsApp desk: the stock-link picker ----------------------------------
// A staff member answering "do you have a Toyota Harrier?" used to leave the
// CRM, copy a listing URL and paste it. Now the desk offers the published stock
// and inserts the page's own forward text plus the link, which WhatsApp renders
// as the listing card. This mounts the real <WaDeskView/> against a configured
// desk: the demo shell shows the setup path instead, so the composer — and this
// picker — only exists once a number is connected.
say('\nWhatsApp desk stock link');
{
  const STOCK = [
    {id: 7, stock_no: 'AR7-0007', make: 'Toyota', model: 'Harrier S', year: 2019, price: '$12,500', status: 'In Stock', published: true},
    {id: 8, stock_no: 'AR7-0008', make: 'Nissan', model: 'Note', year: 2017, price: '$6,000', status: 'In Stock', published: true},
    {id: 9, stock_no: 'AR7-0009', make: 'Honda', model: 'Fit', year: 2018, published: false}
  ];
  // React installs its own value tracker on each input; assigning `.value`
  // directly updates the tracker too, so React sees "no change" and never fires
  // onChange. Type through the prototype setter, as a real keystroke would.
  const type = async (el, value) => {
    const proto = el.tagName === 'TEXTAREA' ? dom.window.HTMLTextAreaElement.prototype : dom.window.HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, value);
    await act(async () => { el.dispatchEvent(new dom.window.Event('input', {bubbles: true})); });
  };
  const MACHINERY = [
    {id: 1, ref: 'AR7-MC-001', type: 'Excavators', brand: 'Doosan', model: 'DX300LC-9C', name: 'Doosan DX300LC-9C',
      year: 2019, hours: 6800, price_usd: 62500, status: 'Available', published: true},
    {id: 2, ref: 'AR7-MC-009', type: 'Loaders', brand: 'XCMG', model: 'ZL50GN', name: 'XCMG ZL50GN',
      year: 2020, hours: 3200, price_usd: 38000, status: 'Available', published: false}
  ];
  const notes = [];
  const host = document.createElement('div');
  document.body.appendChild(host);
  const desk = createRoot(host);
  await act(async () => {
    desk.render(React.createElement(WaDeskView, {
      token: 'test-token', canWrite: true, canToggleAuto: false,
      notify: m => notes.push(String(m)), stock: STOCK, machinery: MACHINERY
    }));
  });

  const convo = [...host.querySelectorAll('button')].find(b => /Ahmed Khan/.test(b.textContent));
  ok(!!convo, 'a configured desk lists the customer who wrote in');
  await act(async () => { convo.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  const box = host.querySelector('textarea[aria-label="WhatsApp reply"]');
  ok(!!box, 'opening the thread shows the composer');

  // ---- Layout contract the phone breakpoint depends on -------------------
  {
    const grid = host.querySelector('.crm-wa-grid');
    ok(!!grid && !/grid-template-columns/.test(grid.getAttribute('style') || ''),
      'the desk grid carries no inline columns — crm.css stacks it below 820px');
    ok(grid.classList.contains('is-thread'), 'and it says a thread is open, so the stylesheet can act on it');
    ok(!!host.querySelector('.crm-wa-compose'), 'the composer is the wrapping one from crm.css (Send never falls off a phone)');
    ok(!!host.querySelector('.crm-wa-msgs'), 'the thread scrolls inside .crm-wa-msgs rather than dragging the page with it');
    ok(!!host.querySelector('.crm-wa-convos'), 'the conversation list is its own capped scroller too');
  }

  const stockBtn = [...host.querySelectorAll('button')].find(b => /Stock link/.test(b.textContent));
  ok(!!stockBtn, 'the composer offers Stock link beside AI draft and Send');
  ok(stockBtn.getAttribute('aria-expanded') === 'false', 'the picker announces itself as closed');
  await act(async () => { stockBtn.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  const panel = host.querySelector('.crm-wa-stock');
  ok(!!panel, 'clicking it opens the picker');
  ok(stockBtn.getAttribute('aria-expanded') === 'true', 'and aria-expanded follows');
  const listed = [...host.querySelectorAll('.crm-wa-stock li button')];
  eq(listed.length, 3, 'the picker lists the published stock — two cars and one machine');
  eq(listed.filter(b => /AR7-0007|AR7-0008/.test(b.textContent)).length, 2, 'both published cars appear');
  eq([...host.querySelectorAll('.crm-wa-stock-head')].map(h => h.textContent.trim()).join('/'), 'Cars/Machinery',
    'grouped by catalogue, so a car and a machine can never be confused for one another');
  ok(!/Honda/.test(panel.textContent), 'an unpublished draft is never offered — a link to a car the site hides is an apology waiting to happen');
  ok(/Harrier/.test(panel.textContent) && /AR7-0007/.test(panel.textContent) && /\$12,500/.test(panel.textContent),
    'each row names the car, its reference and the price the listing publishes');

  const search = host.querySelector('.crm-wa-stock input[aria-label="Search stock"]');
  // Escape closes the panel: it is a popover in the middle of typing, so the
  // keyboard must be able to dismiss it without reaching for the mouse.
  await act(async () => {
    search.dispatchEvent(new dom.window.KeyboardEvent('keydown', {key: 'Escape', bubbles: true, cancelable: true}));
  });
  ok(!host.querySelector('.crm-wa-stock') && stockBtn.getAttribute('aria-expanded') === 'false',
    'Escape closes the picker');
  await act(async () => { stockBtn.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  const searchAgain = host.querySelector('.crm-wa-stock input[aria-label="Search stock"]');
  await type(searchAgain, 'nissan');
  eq(host.querySelectorAll('.crm-wa-stock li button').length, 1, 'typing a make narrows the list');
  await type(searchAgain, 'toyota 2021');
  eq(host.querySelectorAll('.crm-wa-stock li button').length, 0, 'a query that matches nothing returns nothing rather than a random car');
  ok(/No published car or machine matches that/.test(host.querySelector('.crm-wa-stock').textContent),
    'and the empty result explains why, instead of offering the nearest thing');
  await type(searchAgain, 'harrier');

  // Put a sentence in the draft first: attaching must not eat what was typed.
  await type(box, 'Yes — one is available.');
  const pick = host.querySelector('.crm-wa-stock li button');
  await act(async () => { pick.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  const after = host.querySelector('textarea[aria-label="WhatsApp reply"]');
  ok(!host.querySelector('.crm-wa-stock'), 'choosing a car closes the picker');
  ok(after.value.startsWith('Yes — one is available.\n'), 'the staff member\'s own wording is kept');
  ok(after.value.includes(vehicleShareMessage(STOCK[0], 'AR7-0007')),
    'the inserted text is exactly what the public page forwards — same name, reference, price, trader');
  ok(after.value.includes('https://ar7traders.com/inventory/AR7-0007'),
    'and it ends with the absolute listing URL, which is what makes WhatsApp draw the card');
  ok(!/\b(verified|guaranteed|best price|in stock now)\b/i.test(after.value),
    'the reply claims nothing the listing does not publish');

  // ---- Machinery: the second catalogue, same rules -----------------------
  // Machines live at /machinery/<type>/<ref> with the card at /api/og/m/<ref>,
  // and the house rule is that their price is INDICATIVE FOB. A reply about a
  // machine has to say so, and must never link an unpublished row.
  await act(async () => { stockBtn.dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  const search2 = host.querySelector('.crm-wa-stock input[aria-label="Search stock"]');
  await type(search2, 'excavator');
  const heads = [...host.querySelectorAll('.crm-wa-stock-head')].map(h => h.textContent.trim());
  ok(heads.includes('Machinery'), `the picker groups the two catalogues (heads: ${heads.join(', ') || 'none'})`);
  const machineRows = [...host.querySelectorAll('.crm-wa-stock li button')];
  eq(machineRows.length, 1, 'searching a machine type returns the one published machine');
  ok(/Doosan/.test(machineRows[0].textContent) && /AR7-MC-001/.test(machineRows[0].textContent),
    'the machine row names the machine and its reference');
  ok(!/Doosan[^·]*Doosan/.test(machineRows[0].textContent) && /2019 Doosan DX300LC-9C/.test(machineRows[0].textContent),
    'its name already carries the brand, so the row does not repeat it');
  ok(/indicative FOB/.test(machineRows[0].textContent), 'and labels its price indicative FOB on the row the staff member reads');
  ok(!/XCMG/.test(host.querySelector('.crm-wa-stock').textContent),
    'an unpublished machine is never offered — the same rule as cars');

  const beforeMachine = host.querySelector('textarea[aria-label="WhatsApp reply"]').value;
  await act(async () => { machineRows[0].dispatchEvent(new dom.window.MouseEvent('click', {bubbles: true, cancelable: true})); });
  const withMachine = host.querySelector('textarea[aria-label="WhatsApp reply"]').value;
  ok(withMachine.startsWith(beforeMachine + '\n'), 'the car text already in the draft survives adding a machine');
  const machineText = machineShareMessage(
    {ref: 'AR7-MC-001', name: 'Doosan DX300LC-9C', year: 2019, hours: 6800, type: 'Excavators', price_usd: 62500},
    machineUsdLabel({price_usd: 62500})
  );
  ok(withMachine.includes(machineText), `the inserted text is the machine page's own forward text ("${machineText}")`);
  ok(/indicative FOB/.test(withMachine), 'including the indicative-FOB wording the machinery catalogue always carries');
  ok(withMachine.includes('https://ar7traders.com/machinery/excavators/AR7-MC-001'),
    'and the machine listing URL, which draws the machinery card rather than the car one');
  ok(!/\b(in stock now|guaranteed|best price)\b/i.test(withMachine), 'the reply still claims nothing extra');

  await act(async () => { desk.unmount(); });
  host.remove();
}

// ---- the photo gallery is a dialog, and it survives object-shaped photos -----
// 2026-12-12: machinery rows store {src, rights}. The gallery used to hand those
// objects to <img src>, so a machine's photographs came out broken; and the
// modal was a decorated <div> with no dialog semantics. Both are pinned here.
{
  const galleryHost = document.createElement('div');
  document.body.appendChild(galleryHost);
  const gRoot = createRoot(galleryHost);
  let closed = 0;
  await act(async () => {
    gRoot.render(React.createElement(VehicleGalleryModal, {
      row: {
        stock_no: 'AR7-MC-001', make: 'Doosan', model: 'DX300LC-9C', year: 2019,
        images: [{ src: '/assets/machinery/doosan-dx300lc-1.webp', rights: 'owned' },
                 { src: '/assets/machinery/doosan-dx300lc-2.webp', rights: 'owned' }]
      },
      onClose: () => { closed++; }
    }));
  });
  const dialog = galleryHost.querySelector('.crm-lightbox');
  ok(dialog?.getAttribute('role') === 'dialog', 'the CRM photo gallery is a dialog');
  ok(dialog?.getAttribute('aria-modal') === 'true', 'and modal, so the page behind it is inert to a screen reader');
  ok(/photo gallery/i.test(dialog?.getAttribute('aria-label') || ''), 'its accessible name says what it is');
  const srcs = [...galleryHost.querySelectorAll('.lightbox-main img, .lb-thumb img')].map(i => i.getAttribute('src'));
  ok(srcs.length > 0 && srcs.every(src => src && !/object Object/.test(src)),
    `machinery photo objects render as URLs, not "[object Object]" (${srcs[0]})`);
  const thumb = galleryHost.querySelector('.lb-thumb');
  ok(!!thumb?.getAttribute('aria-label'), 'each thumbnail names the shot it opens');
  ok(thumb?.getAttribute('aria-current') === 'true', 'and the active one is marked current');
  await act(async () => {
    window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  });
  ok(closed === 1, 'Escape closes it, exactly once');
  await act(async () => { gRoot.unmount(); });
  galleryHost.remove();
  ok(document.documentElement.style.overflow === '', 'and the page scroll lock is released');
}

// ---- React logged nothing ---------------------------------------------------
console.error = realError; console.warn = realWarn;
const real = errors.filter(e => !/not wrapped in act|Not implemented|jsdom/i.test(e));
ok(real.length === 0, `nothing was logged as an error${real.length ? ': ' + real.slice(0, 3).join(' || ').slice(0, 900) : ''}`);

await act(async () => { root.unmount(); });

say(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
