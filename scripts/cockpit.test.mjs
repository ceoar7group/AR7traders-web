// "Sit inside the car" — the seated cabin view (npm run test:cockpit).
//
// 2026-11-28. The owner was explicit about what the 360° button was supposed to
// be: "complete experience of the car like he can rotate tilt or even sit inside
// the car and view like he is sitting himself in real like a realistic car
// experience on web, from 360 all i want was that, not some random 360 views".
//
// What that costs nothing to build honestly: the buyer is placed at seat height
// INSIDE this car's own cabin photographs (or a real 360° panorama), and the
// exterior became a first-person walkaround. What must never happen:
//   • a generic cabin, or an exterior shot moved inside a customer's car;
//   • a "360°" claim over nine separate photographs;
//   • a tab for a cabin that does not exist.
// This suite pins all of it, plus the admin-only tag path and the free route to
// a true panorama (a phone's own Pano mode).
let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };
import { createRequire } from 'node:module';
const nodeRequire = createRequire(import.meta.url);
const read = p => nodeRequire('node:fs').readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const {
  looksInterior, isPanorama, cabinFor, panelLayout, compassLabel, shortLabel,
  seatFor, clampPitch, wrapYaw, clampFov, cabinLabel,
  MAX_CABIN_PHOTOS, PITCH_LIMIT, FOV_SEATED
} = await import('../src/cockpit.js');
const { publicInteriorFor, parseStockInteriors } = await import('../src/vehicle-model.js');
const { sanitiseInterior, publicInterior, writeInterior, readInteriors } = await import('../api/_model3d.js');
const { default: handler } = await import('../api/site-content.js');

const interior = n => `https://cdn.ar7.test/inventory/ar7-${n}-interior.webp`;
const exterior = n => `https://cdn.ar7.test/inventory/ar7-${n}-front-quarter.webp`;

say('\n1) which photographs are the cabin — from their own names, never from order');
{
  ok(looksInterior(interior(1)), '“…-interior.webp” is a cabin photograph');
  ok(looksInterior('https://cdn.ar7.test/gallery/lexus-lc-500-dashboard.webp'), 'a dashboard shot is one too');
  ok(looksInterior('https://x/steering-wheel-02.webp'), 'and a steering wheel shot');
  ok(!looksInterior(exterior(1)), 'a front-quarter shot is not');
  ok(!looksInterior('https://cdn.ar7.test/gallery/toyota-vitz-rear-seats-exterior.webp'), 'nor anything that also names the exterior');
  ok(!looksInterior(''), 'and an empty source is never a photograph');
  ok(!looksInterior('https://cdn.ar7.test/gallery/ar7-260184-04.webp'), 'a photo numbered 04 is not evidence of a cabin');
  // "front seats" is the cabin; "front bumper" is not.
  ok(looksInterior('/x/front-seats.webp'), '"front seats" is inside the car');
  ok(!looksInterior('/x/front-bumper.webp'), '"front bumper" is not');
}

say('\n2) a real 360° panorama is recognised, and nothing else is called one');
{
  ok(isPanorama({ src: '/x/cabin-panorama.webp' }), 'the name says panorama');
  ok(isPanorama({ src: '/x/ar7-cabin.webp', width: 8000, height: 4000 }), 'a 2:1 8000×4000 frame is an equirectangular panorama');
  ok(isPanorama({ src: '/x/cabin.webp', width: 5760, height: 2880 }), 'and so is a phone’s 5760×2880 pano');
  ok(!isPanorama({ src: '/x/cabin.webp', width: 1600, height: 1200 }), 'a 4:3 dashboard photograph is not a panorama');
  ok(!isPanorama({ src: '/x/cabin.webp' }), 'nor is one with no size and no name to go on');
  ok(!isPanorama({}), 'and an empty input is not a panorama');
}

say('\n3) the cabin set: CRM tags first, file names only as a fallback');
{
  const images = [exterior(1), exterior(2), interior(1), interior(2), '/x/front-bumper.webp'];
  const guessed = cabinFor({ images });
  ok(guessed.photos.length === 2 && guessed.tagged === false, 'two cabin photographs found by name, and flagged as a guess');
  ok(guessed.photos.every(src => looksInterior(src)), 'every one of them really is an interior shot');
  const tagged = cabinFor({ images, tagged: { photos: [exterior(3)] } });
  ok(tagged.photos.length === 1 && tagged.photos[0] === exterior(3) && tagged.tagged === true,
    'an explicit tag wins, even when the name says nothing (a human looked)');
  const pano = cabinFor({ images, tagged: { photos: [interior(1)], panorama: '/x/pano.webp' } });
  ok(pano.panorama === '/x/pano.webp' && pano.photos[0] === '/x/pano.webp', 'a tagged panorama leads the set');
  const many = cabinFor({ images: Array.from({ length: 30 }, (_, i) => `https://x/cabin-${i}-interior.webp`) });
  ok(many.photos.length === MAX_CABIN_PHOTOS, `no more than ${MAX_CABIN_PHOTOS} cabin photographs are published`);
  ok(cabinFor({ images: [] }).photos.length === 0, 'a listing with no photographs has no cabin');
  ok(cabinFor({ images: ['data:image/png;base64,AAAA'] }).photos.length === 0, 'and a base64 blob is never a cabin photograph');
}

say('\n4) the panels: first photograph ahead, the rest around the seat');
{
  const one = panelLayout(1);
  ok(one.length === 1 && one[0].yaw === 0, 'one photograph sits straight ahead');
  const four = panelLayout(4);
  ok(four.map(p => p.yaw).join(',') === '0,90,180,270', 'four photographs ring the seat at 90° intervals');
  ok(four.every(p => p.width >= 48 && p.width <= 140), 'each panel is wide enough to read, never a full wrap each');
  ok(four.every(p => p.height >= 58), 'and tall enough to include the roofline when you look up');
  ok(panelLayout(0).length === 0 && panelLayout(40).length === MAX_CABIN_PHOTOS, 'the layout is bounded like everything else');
  ok(shortLabel(0) === 'Ahead' && shortLabel(180) === 'Behind' && shortLabel(90) === 'Right',
    'the look-at buttons say where they point');
  ok(/dash/i.test(compassLabel(0)) && /rear seats/i.test(compassLabel(180)), 'and the tooltips name what is there');
}

say('\n5) the wheel is on the side the listing records — never guessed');
{
  ok(seatFor('RHD').side === 'right' && seatFor('RHD').label === 'Right-hand drive', 'RHD stock is right-hand drive');
  ok(seatFor('LHD').side === 'left', 'LHD stock is left-hand drive');
  ok(seatFor('').side === null && /not recorded/i.test(seatFor('').label), 'an unrecorded steering side is said out loud, not assumed');
  ok(seatFor(undefined).side === null, 'and a missing field does not become Japan');
}

say('\n6) looking around is bounded, so the view never tumbles');
{
  ok(clampPitch(9) === PITCH_LIMIT && clampPitch(-9) === -PITCH_LIMIT, 'up and down stop short of straight up');
  ok(clampPitch(0.4) === 0.4 && clampPitch('nonsense') === 0, 'a real angle passes through; nonsense becomes level');
  const tau = Math.PI * 2;
  ok(Math.abs(wrapYaw(-0.1) - (tau - 0.1)) < 1e-9, 'turning left past the nose wraps to the far side');
  ok(Math.abs(wrapYaw(tau * 3 + 0.5) - 0.5) < 1e-9, 'and keeps wrapping however long you spin');
  ok(clampFov(5) === 38 && clampFov(500) === 88, 'leaning in and out is bounded');
  ok(clampFov('x') === FOV_SEATED, 'and a bad number returns the seated field of view');
}

say('\n7) the wording never overstates what the buyer is looking at');
{
  ok(/panorama/i.test(cabinLabel({ panorama: '/x/pano.webp', count: 1 })), 'a panorama is called a 360° panorama');
  ok(/assembled from 4 cabin photographs/i.test(cabinLabel({ count: 4 })), 'separate photographs are called an assembly of photographs');
  ok(!/360/i.test(cabinLabel({ count: 4 })), 'and are NOT called a 360° view');
  ok(/ask our team/i.test(cabinLabel({ count: 0 })), 'no cabin photographs is said plainly, with what to do about it');
  ok(/One cabin photograph/i.test(cabinLabel({ count: 1 })), 'one photograph is not dressed up as a set');
}

say('\n8) the server keeps the cabin set safe');
{
  const clean = sanitiseInterior({ photos: [interior(1), 'data:image/png;base64,AAA', 'javascript:alert(1)', interior(1)], panorama: '/x/pano.webp' });
  ok(clean.photos.length === 2, 'base64 and script URLs are dropped, duplicates collapse');
  ok(clean.panorama === '/x/pano.webp', 'the panorama is kept');
  ok(sanitiseInterior({ photos: Array.from({ length: 40 }, (_, i) => `https://x/${i}.webp`) }).photos.length === MAX_CABIN_PHOTOS,
    'a long list is capped');
  ok(publicInterior({ 'car:A': { photos: [] } }, 'car:A') === null, 'a car with nothing tagged publishes nothing');
  ok(publicInterior({}, 'car:B') === null, 'and an unknown car publishes nothing');
  const pub = publicInterior({ 'car:A': { photos: [interior(1)], panorama: '/x/pano.webp', note: 'internal' } }, 'car:A');
  ok(pub && pub.photos.length === 1 && !('note' in pub), 'only photographs reach the public page — no staff notes');
}

function fakeDb(seed = []) {
  const tables = { site_settings: seed.map(r => ({ ...r })) };
  return {
    tables,
    from(table) {
      tables[table] = tables[table] || [];
      const q = {
        _filters: [],
        select: () => q,
        eq: (k, v) => { q._filters.push([k, v]); return q; },
        upsert: row => {
          const rows = Array.isArray(row) ? row : [row];
          for (const r of rows) {
            const at = tables[table].findIndex(x => x.key === r.key);
            if (at >= 0) tables[table][at] = { ...tables[table][at], ...r };
            else tables[table].push({ ...r });
          }
          return Promise.resolve({ error: null });
        },
        then: resolve => {
          let rows = tables[table];
          for (const [k, v] of q._filters) rows = rows.filter(r => r[k] === v);
          return Promise.resolve({ data: rows, error: null }).then(resolve);
        }
      };
      return q;
    }
  };
}

say('\n9) the CRM tags a cabin, and the same rule holds on both sides of the wire');
{
  const db = fakeDb();
  await writeInterior(db, 'car:AR7-42', { photos: [interior(1), interior(2)], panorama: null });
  const stored = await readInteriors(db);
  ok(stored['car:AR7-42'].photos.length === 2, 'the cabin set is stored under the car’s own reference');
  await writeInterior(db, 'car:AR7-77', { photos: [interior(3)] });
  ok(Object.keys(await readInteriors(db)).length === 2, 'and saving one car leaves the others alone');
  await writeInterior(db, 'car:AR7-42', { photos: [] });
  ok(!(await readInteriors(db))['car:AR7-42'], 'clearing a car removes its entry rather than leaving an empty shell');

  const settings = { stock_interiors: JSON.stringify({ 'car:AR7-42': { photos: [interior(1)], panorama: null } }) };
  const browser = publicInteriorFor(settings, 'AR7-42');
  ok(browser && browser.photos[0] === interior(1), 'the browser reads the same cabin set the server wrote');
  ok(publicInteriorFor({ stock_interiors: 'not json' }, 'AR7-42') === null, 'malformed settings do not break a page');
  ok(parseStockInteriors(null) && Object.keys(parseStockInteriors(null)).length === 0, 'and neither does a missing one');
  ok(publicInteriorFor({ stock_interiors: JSON.stringify({ 'car:A': { photos: ['data:image/png;base64,AA'] } }) }, 'A') === null,
    'a base64 blob is refused on the way out too');
}

say('\n10) the endpoint: admin-only, and it says what the site will do');
{
  const parseBody = body => { if (typeof body !== 'string') return body; try { return JSON.parse(body); } catch { return body; } };
  const run = (req, injected) => new Promise(resolve => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(body) { resolve({ statusCode: this.statusCode, body: parseBody(body) }); },
      end(body) { resolve({ statusCode: this.statusCode, body: parseBody(body) }); }
    };
    handler({ query: {}, headers: {}, body: null, method: 'GET', ...req }, res, injected)
      .catch(e => resolve({ statusCode: 500, body: { error: e.message } }));
  });
  const userFor = role => async () => ({ user: { id: role, email: role + '@ar7.test' }, profile: { id: role, role, full_name: role } });
  const permsFor = async role => ({ 'site.write': ['admin', 'manager'].includes(role), 'settings.write': role === 'admin' });

  const anon = await run({ method: 'POST', query: { model3d: 'interior' }, body: { ref: 'AR7-42', photos: [interior(1)] } },
    { db: fakeDb(), getUser: async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }); }, permsFor });
  ok(anon.statusCode === 401, 'anonymous cannot tag a cabin');
  const manager = await run({ method: 'POST', query: { model3d: 'interior' }, body: { ref: 'AR7-42', photos: [interior(1)] } },
    { db: fakeDb(), getUser: userFor('manager'), permsFor });
  ok(manager.statusCode === 403, 'nor can a manager (it publishes to the website)');

  const db = fakeDb();
  const saved = await run({ method: 'POST', query: { model3d: 'interior' }, body: { ref: 'AR7-42', photos: [interior(1)], panorama: '/x/pano.webp' } },
    { db, getUser: userFor('admin'), permsFor });
  ok(saved.statusCode === 200 && saved.body.interior.panorama === '/x/pano.webp',
    'an admin saves the cabin set, panorama and all');
  ok(/Sit inside/.test(saved.body.note), 'and the answer says what the public page will now offer');

  const readBack = await run({ method: 'GET', query: { model3d: 'interior', ref: 'AR7-42' } },
    { db, getUser: userFor('admin'), permsFor });
  ok(readBack.statusCode === 200 && readBack.body.interior.panorama === '/x/pano.webp',
    'and it reads back with the panorama intact');
  const noRef = await run({ method: 'POST', query: { model3d: 'interior' }, body: { photos: [interior(1)] } },
    { db, getUser: userFor('admin'), permsFor });
  ok(noRef.statusCode === 400 && /stock reference/.test(noRef.body.error), 'without a stock reference nothing is written');
}

say('\n11) the code that ships: this car only, free only, no tab without a cabin');
{
  const view = read('src/spin-view.jsx');
  const cockpit = read('src/vehicle-cockpit.jsx');
  const walk = read('src/vehicle-3d.jsx');
  const page = read('src/inner-page.jsx');

  ok(/hasCabin\s*&&/.test(view), 'the Sit inside tab only exists when this car has a cabin');
  ok(/cabinFor\(\{ images, tagged: interior \}\)/.test(view), 'and that cabin comes from this listing’s own photographs plus its CRM tags');
  ok(/cabin\.panorama/.test(view) && /steering=\{steering\}/.test(view), 'the panorama and the recorded steering side both reach the viewer');
  ok(/createPortal\(overlay, document\.body\)/.test(view), 'the overlay is still portalled, so it cannot collapse into a corner');

  ok(/await import\('three'\)/.test(cockpit) && !/^import .*from 'three'/m.test(cockpit),
    'the cabin engine loads dynamically — a buyer who never sits inside downloads none of it');
  ok(/SphereGeometry/.test(cockpit) && /EquirectangularReflectionMapping/.test(cockpit),
    'a true panorama is mapped on the inside of a sphere');
  ok(/PlaneGeometry/.test(cockpit) && /alphaMap/.test(cockpit), 'and separate photographs are wrapped on soft-edged panels');
  ok(/DeviceOrientationEvent/.test(cockpit) && /requestPermission/.test(cockpit), 'tilt to look works, and asks iOS first');
  ok(/Get out/.test(cockpit), 'there is a way back out of the car');
  ok(!/https?:\/\//.test(cockpit) && !/\bfetch\(/.test(cockpit),
    'no third-party service is called from the cabin viewer');

  ok(/MODE_WALK/.test(walk) && /state\.eye/.test(walk), 'the exterior is walked at eye height, first person');
  ok(/onSitInside/.test(walk) && /Sit inside/.test(walk), 'and the walk ends at the door with "Sit inside"');
  ok(/Math\.hypot\(state\.x, state\.z\)/.test(walk), 'you cannot walk through the car');

  ok(/publicInteriorFor\(settings, stockNo\(selected\)\)/.test(page), 'the detail page passes this car’s cabin set to the viewer');
  ok(/MESHY_API_KEY/.test(read('src/crm-model3d.jsx')), 'the 3D card still names the one free key the owner must add');
  ok(/Pano/.test(read('src/crm-cabin.jsx')) && /phone/i.test(read('src/crm-cabin.jsx')),
    'the CRM explains the free phone-panorama route to a real 360° cabin');
}

say('\n12) nothing is rendered without being imported (the bug that shipped once)');
{
  for (const file of ['src/crm.jsx', 'src/inner-page.jsx', 'src/spin-view.jsx', 'src/vehicle-3d.jsx']) {
    const source = read(file);
    const used = new Set([...source.matchAll(/<([A-Z][A-Za-z0-9]*)[\s/>]/g)].map(m => m[1]));
    // Named imports span several lines in these files, so collect every
    // identifier inside every import clause, plus everything defined locally.
    const declared = new Set([
      ...[...source.matchAll(/import\s+([\s\S]*?)\s+from\s+['"][^'"]+['"]/g)]
        .flatMap(m => [...m[1].matchAll(/[A-Za-z0-9_$]+/g)].map(x => x[0])),
      ...[...source.matchAll(/^(?:export\s+)?(?:default\s+)?(?:function|const|let|class)\s+([A-Za-z0-9_$]+)/gm)].map(m => m[1])
    ]);
    // Short names (I, X) are destructured locals inside loops, not components.
    const missing = [...used].filter(name => name.length > 2 && !declared.has(name) && name !== 'Fragment');
    ok(missing.length === 0, `${file}: every component it renders is imported or defined (${missing.join(', ') || 'none missing'})`);
  }
}

say('');
say(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
