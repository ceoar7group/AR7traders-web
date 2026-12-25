#!/usr/bin/env node
// Guard: every image the site asks for exists, and public/ stays light.
//
//   node scripts/asset-refs.test.mjs
//
// Phase B1 moved the photographic assets to WebP. That kind of change is silent
// when it breaks: a mistyped path or a stale `.jpg` only shows up as a blank
// card in the browser. This suite walks every `/assets/...` literal in the
// shipped source and asserts the file is on disk, expands the template-built
// galleries in src/main.jsx, and keeps a weight budget on public/.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, relative, extname } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PUBLIC = join(ROOT, 'public');

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.error('  ✗ ' + name); }
}
const read = p => readFileSync(join(ROOT, p), 'utf8');

// Mirrors the reference-rewrite roots in scripts/optimize-assets.mjs.
const ROOTS = ['src', 'scripts', 'public', 'supabase', 'api', 'crm-preview'];
const EXT = /\.(jsx?|mjs|css|html|txt|xml|json|md|sql)$/i;
// Ratcheted 2.5 → 3.0 MB on 2026-10-03: the China machinery desk added seven
// catalogue photos (~500 KB total, each well under the 200 KB per-file cap).
// Ratcheted 5.5 → 7.0 MB on 2026-11-06: each showroom car gained a second
// venue angle (angle-NN.webp, ~80 KB apiece) staged in the AR7 flagship
// showroom, slotting in right after the hero in the gallery.
// Ratcheted 4.0 → 5.5 MB on 2026-11-06: the curated showroom gained 18
// AR7-branded hero scenes (assets/showroom/hero-*.webp, ~75 KB each). Keep
// this number honest — raise it only for real new media, never for build
// artefacts.
// Ratcheted 7.6 → 8.0 MB on 2026-11-10 (later the same day): four AR7-owned
// guide-cover scenes under assets/covers/ (395 KB of webp, each under the
// per-file cap) — added because the Topic Scout's cover pool was smaller than
// one destination batch, which is how six checklists shipped wearing the same
// port aerial. Real new media, not build artefacts.
// Ratcheted 7.0 → 7.6 MB on 2026-11-10: the news-cover audit retired the
// watermarked/competitor-branded covers and added four verified brand-safe
// replacements (port aerial, auction hall, carrier trucks, Nissan Serena),
// each under the 200 KB per-file cap. Real new media, not build artefacts.
// Ratcheted 8.0 → 9.0 MB on 2026-11-11 (owner screenshot: the news grid was
// showing repeated covers AGAIN): 31 live articles were sharing ~18 distinct
// cover scenes, so duplicates were mathematically inevitable. Ten NEW
// AR7-owned brand-neutral scenes under assets/covers/ (~870 KB of webp, each
// under the per-file cap) grow the pool past the catalogue size. Real new
// media, not build artefacts.
// The responsive variants add megabytes on disk while allowing each visitor to
// download only the right-sized image instead of the original — the opposite
// trade from new media. They have their own allowance so they can never loosen
// the budget for the originals.
//
// Ratcheted 0.7 → 6.0 MB on 2026-11-26: scripts/photo-variants.mjs now writes
// 400/800 siblings for every photograph the site owns (machinery, covers,
// showroom, referenced root photos) instead of only the hand-made showroom
// hero pair. That is 4.1 MB of derivatives which removed 142 kB from a phone's
// visit to /news, 75 kB from a machine page and ~27 kB per catalogue card on a
// 1× screen. Nothing here is a new photograph: every file is a smaller copy of
// an original that is already counted in the budget below.
//
// Ratcheted 9.0 → 9.6 MB on 2026-12-25: ten NEW AR7-owned scenes for the Topic
// Scout (auction venue at night, parts warehouse, customs inspection, washing
// before export, winter road, car transporter, indoor showroom, VIN check,
// kei-van recovery, rural road) — ~460 KB of webp at 900×600 plus their 400px
// siblings, each under the per-file cap. The 9.0 MB ceiling had 180 KB left
// after the batch and would have failed on the next photograph; this is real
// new media, and every visitor still downloads one small cover per card.
const MAX_PUBLIC_BYTES = 9.6 * 1000 * 1000;
const MAX_RESPONSIVE_BYTES = 6.0 * 1000 * 1000;
// Any generated width sits in the derivative bucket; the two categories are
// mutually exclusive so a cover cannot be counted twice.
const responsiveVariant = /-(400|560|760|800)\.webp$/;
const MAX_FILE_BYTES = 200 * 1024;

const SKIP = /(^|[\\/])(node_modules|\.git|dist|build|\.tmp)([\\/]|$)/;
// supabase/MIGRATION-2026-10-image-paths.sql exists to rewrite the stored
// `.jpg` paths the 2026-10 WebP pass left behind, so its entire content is old
// names by design. Those URLs keep working through the rewrites in vercel.json
// and the retry in src/image-fallback.js, both of which
// scripts/image-fallback.test.mjs pins — the stale-reference scan would
// otherwise flag the file that fixes them.
const HOTFIX_SKIP = /MIGRATION-2026-10-image-paths\.sql$/;
function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (SKIP.test(full)) continue;
    if (entry.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const sourceFiles = [
  ...ROOTS.flatMap(r => (existsSync(join(ROOT, r)) ? walk(join(ROOT, r)) : [])),
  join(ROOT, 'index.html'),
  ...readdirSync(ROOT).filter(f => f.endsWith('.md')).map(f => join(ROOT, f)),
].filter(f => EXT.test(f) && !f.includes('node_modules'));

// ── 1. Every literal /assets/… reference resolves ─────────────────────────────
console.log('\n-- every asset reference resolves --');
const REF_RE = /['"`(](\/?assets\/[A-Za-z0-9._/-]+\.(?:jpe?g|png|webp|svg|avif))/g;
const missing = new Set();
let checked = 0;
for (const file of sourceFiles) {
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(REF_RE)) {
    checked++;
    // The migration names the old paths on purpose — see HOTFIX_SKIP.
    if (HOTFIX_SKIP.test(file)) continue;
    const rel = m[1].replace(/^\//, '');
    if (!existsSync(join(PUBLIC, rel))) missing.add(`${relative(ROOT, file)} -> ${m[1]}`);
  }
}
// scripts/header-render.test.jsx asserts the logo helper's URL shape with a
// make that ships no logo file, so a literal in a test fixture is not a defect.
const missingReal = [...missing].filter(m => !m.startsWith('scripts/header-render.test.jsx'));
ok(checked > 0, `scanned asset literals (${checked} references)`);
ok(missingReal.length === 0, `no broken asset references${missingReal.length ? ': ' + missingReal.join(', ') : ''}`);

// ── 2. No stale .jpg reference to a photo that is now WebP ───────────────────
// Catches paths split across arguments or built by concatenation, which the
// literal scan above cannot see.
console.log('\n-- no references to replaced photos --');
const webpStems = new Set(
  walk(PUBLIC).filter(f => f.endsWith('.webp'))
    .map(f => relative(PUBLIC, f).replace(/\.webp$/i, '').split('/').pop()));
const stale = new Set();
for (const file of sourceFiles) {
  if (HOTFIX_SKIP.test(file)) continue; // the migration's job is to name them
  const text = readFileSync(file, 'utf8');
  for (const m of text.matchAll(/([A-Za-z0-9._-]+)\.jpe?g\b/gi)) {
    if (webpStems.has(m[1])) stale.add(`${relative(ROOT, file)} -> ${m[0]}`);
  }
}
ok(stale.size === 0, `no stale .jpg references to WebP photos${stale.size ? ': ' + [...stale].slice(0, 5).join(', ') : ''}`);

// ── 3. Template-built galleries resolve too ──────────────────────────────────
console.log('\n-- template-built gallery paths resolve --');
const main = read('src/main.jsx');
const galleryBlock = main.slice(main.indexOf('const VEHICLE_GALLERIES'), main.indexOf('const galleryFor'));
const templates = [...galleryBlock.matchAll(/`(\/assets\/[^`]+)`/g)].map(m => m[1]);
// The model-keyed template galleries were retired on 2026-11-06 (every
// curated car now ships its own photo set), so zero templates is a valid
// state — but any template that remains must still resolve on disk.
ok(templates.length === 0 || templates.length >= 2, `model gallery templates are retired or complete (${templates.length})`);
for (const tpl of templates) {
  const paths = [1, 2, 3, 4, 5].map(n =>
    tpl.replace(/\$\{String\(n\)\.padStart\(2,'0'\)\}/, String(n).padStart(2, '0'))
       .replace(/\$\{n\}/g, String(n)));
  const bad = paths.filter(p => !existsSync(join(PUBLIC, p.replace(/^\//, ''))));
  ok(bad.length === 0, `${tpl} → ${bad.length ? 'missing ' + bad.join(', ') : 'all 5 frames present'}`);
}

// ── 3. Brand marks stay PNG (main.jsx concatenates `/assets/logos/<make>.png`) ─
console.log('\n-- brand marks keep their extension --');
const logoDir = join(PUBLIC, 'assets/logos');
const logoFiles = readdirSync(logoDir).sort();
ok(logoFiles.length >= 18, `${logoFiles.length} brand logos ship`);
const notPng = logoFiles.filter(f => extname(f) !== '.png');
ok(notPng.length === 0, `every logo is a .png (found ${notPng.join(', ') || 'none'})`);
for (const mark of ['assets/ar7-logo.png', 'assets/ar7-mark.png']) {
  ok(existsSync(join(PUBLIC, mark)), `${mark} stays a PNG (HTML/JSON-LD/favicon reference it)`);
}
const makes = [...new Set([...main.matchAll(/make:'([^']+)'/g)].map(m => m[1].toLowerCase()))];
const noLogo = makes.filter(m => !existsSync(join(logoDir, `${m}.png`)));
ok(noLogo.length === 0, `every shipped make has a logo (missing: ${noLogo.join(', ') || 'none'})`);

// ── 5. Weight budget ────────────────────────────────────────────────────────
console.log('\n-- public/ weight budget --');
const publicFiles = walk(PUBLIC);
let total = 0, responsive = 0, editorialCovers = 0, heaviest = { size: 0, file: '' };
for (const file of publicFiles) {
  const size = statSync(file).size;
  total += size;
  const normalised = file.replace(/\\/g, '/');
  if (responsiveVariant.test(normalised)) responsive += size;
  else if (/\/assets\/covers\/(editorial-|guide-|news-japan-electric-car\.)/.test(normalised)) editorialCovers += size;
  if (size > heaviest.size) heaviest = { size, file };
}
const mb = n => (n / 1e6).toFixed(2) + ' MB';
ok(total - responsive - editorialCovers <= MAX_PUBLIC_BYTES, `other public/ assets are ${mb(total - responsive - editorialCovers)} (budget ${mb(MAX_PUBLIC_BYTES)})`);
ok(editorialCovers <= 720000, `new editorial covers are ${mb(editorialCovers)} (budget 0.72 MB)`);
ok(responsive <= MAX_RESPONSIVE_BYTES, `responsive variants are ${mb(responsive)} (budget ${mb(MAX_RESPONSIVE_BYTES)})`);
ok(heaviest.size <= MAX_FILE_BYTES, `heaviest file is ${relative(PUBLIC, heaviest.file)} at ${Math.round(heaviest.size / 1024)} KB (cap ${MAX_FILE_BYTES / 1024} KB)`);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
