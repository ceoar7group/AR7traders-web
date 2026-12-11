#!/usr/bin/env node
// Builds the three downloadable deliverables in /downloads from the code that
// actually runs on the site, so a delivered file can never drift from the
// production importer without this build being re-run.
//
//   node scripts/deliverables/build.mjs
//
// Each target is bundled with esbuild (platform node, ESM, no externals) and
// prefixed with its guide, so the shipped file is ONE readable, runnable file:
// a shebang, the owner-facing guide, then the complete code.
import {build} from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '../..');
const OUT_DIR = path.join(ROOT, 'downloads');

const TARGETS = [
  {
    name: 'car scraper',
    entry: 'scripts/deliverables/car-scraper.entry.mjs',
    guide: 'scripts/deliverables/guides/car-scraper.txt',
    out: 'car-scraper.mjs'
  },
  {
    name: 'machinery scraper',
    entry: 'scripts/deliverables/machinery-scraper.entry.mjs',
    guide: 'scripts/deliverables/guides/machinery-scraper.txt',
    out: 'machinery-scraper.mjs'
  },
  {
    name: 'social media agents',
    entry: 'scripts/deliverables/social-agents.entry.mjs',
    guide: 'scripts/deliverables/guides/social-agents.txt',
    out: 'social-media-agents.mjs'
  }
];

const stripShebang = code => code.replace(/^#![^\n]*\n/, '');

fs.mkdirSync(OUT_DIR, {recursive: true});

for (const target of TARGETS) {
  const result = await build({
    entryPoints: [path.join(ROOT, target.entry)],
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
    legalComments: 'none',
    logLevel: 'error',
    write: false,
    // Keep the source readable: no minification, no comment stripping of the
    // code we wrote (esbuild keeps our comments when minify is off).
    minify: false,
    banner: {}
  });
  const code = stripShebang(result.outputFiles[0].text);
  const guide = fs.readFileSync(path.join(ROOT, target.guide), 'utf8');
  const file = path.join(OUT_DIR, target.out);
  fs.writeFileSync(file, '#!/usr/bin/env node\n' + guide.replace(/\s+$/, '') + '\n\n' + code);
  fs.chmodSync(file, 0o755);
  const kb = (fs.statSync(file).size / 1024).toFixed(1);
  console.log(`built downloads/${target.out} (${target.name}, ${kb} KB)`);
}
