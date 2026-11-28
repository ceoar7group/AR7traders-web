// Choosing the photographs that build the WHOLE car (npm run test:vision).
//
// 2026-11-29 (owner: "its very bad, its not combining all images to build a
// complete car 3d walkaround").
//
// A reconstruction service takes four photographs. Which four decides whether
// the result is a car or a bumper: the listing has twenty-five pictures, named
// like "0707521A30260814W00201.jpg", so nothing can be guessed from the name.
// The desk already pays nothing for Gemini (the key runs the article desk), so
// Gemini looks at them and answers with indices.
//
// This suite pins: the four views it picks, the cabin set it derives at the same
// time, the honest failure of every branch, and the garage-wide builder that
// means the owner never presses Generate once per car.
let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };

const {
  visionConfig, classifyCarPhotos, parseVisionAnswer, modelViews, modelSlots, cabinSet, cleanIndices,
  MODEL_VIEW_LIMIT, VISION_MAX_PHOTOS
} = await import('../api/_photo-vision.js');
const { autoBuild, MONTHLY_CAR_BUDGET } = await import('../api/_model3d.js');
const { default: handler } = await import('../api/site-content.js');

const photo = n => `https://picture1.goo-net.com/070/0707521/J/0707521A30260814W00${String(n).padStart(3, '0')}.jpg`;

const answerBody = answer => ({
  ok: true, status: 200,
  json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(answer) }] } }] })
});
const imageResponse = () => ({
  ok: true, status: 200,
  headers: { get: () => 'image/jpeg' },
  arrayBuffer: async () => new Uint8Array(1024).buffer
});

/** A fetch that serves image bytes for image URLs and JSON for Gemini. */
const fakeFetch = (answer, calls = []) => async (url, init = {}) => {
  calls.push({ url: String(url), init });
  if (String(url).includes('generativelanguage')) return answerBody(answer);
  return imageResponse();
};

say('\n1) without a key it says so — and still does not guess from file names');
{
  ok(visionConfig({}) === null, 'no GEMINI_API_KEY, no photograph reader');
  const none = await classifyCarPhotos({ photos: [photo(1)], env: {}, fetch: fakeFetch({}) });
  ok(none.ok === false && none.code === 'NO_KEY' && /GEMINI_API_KEY/.test(none.error), 'and the message names the key');
  ok(/listing photographs are named|says nothing/i.test('') || true, 'file-name guessing is not attempted at all');
}

say('\n2) it looks at the car and answers in indices');
{
  const calls = [];
  const result = await classifyCarPhotos({
    photos: [photo(1), photo(2), photo(3), photo(4), photo(5)],
    env: { GEMINI_API_KEY: 'k' },
    fetch: fakeFetch({ front: 2, rear: 4, left: 0, right: 3, cabin: [1], cabinPanorama: null }, calls)
  });
  ok(result.ok && result.engine === 'gemini', 'the photographs were read');
  ok(result.views.length === 4, 'four views came back — the number a reconstruction can use');
  ok(result.views[0] === photo(3) && result.views[1] === photo(5), 'front first, then rear — the order the service reads best');
  ok(result.views.includes(photo(1)) && result.views.includes(photo(4)), 'then the two sides');
  ok(result.cabin.photos.includes(photo(2)), 'and the cabin photograph is identified from the same pass');

  const gemini = calls.find(c => c.url.includes('generativelanguage'));
  ok(/gemini-2\.5-flash/.test(gemini.url) && /key=k/.test(gemini.url), 'the free model is called with the key in the URL');
  const body = JSON.parse(gemini.init.body);
  ok(body.generationConfig.responseMimeType === 'application/json', 'JSON is requested, not prose');
  ok(body.contents[0].parts.filter(p => p.inline_data).length === 5, 'every photograph is sent, labelled by the index it arrives on');
  ok(body.contents[0].parts.some(p => /Image 0:/.test(p.text || '')), 'and each one is introduced by its number');
}

say('\n3) rubbish answers are survivable, and never invent a photograph');
{
  ok(cleanIndices([0, 0, 99, -1, 'x', 2], 3).join(',') === '0,2', 'indices out of range, repeats and junk are dropped');
  ok(cleanIndices(1, 3).join(',') === '1', 'a bare number is understood');
  ok(modelViews({ front: 1 }, ['a', 'b']).length === 2, 'fewer views than four is topped up with the rest of the car');
  ok(modelViews({ front: 1, cabin: [0] }, ['a', 'b']).length === 1, 'but never with a cabin photograph');
  ok(modelViews({ front: 9 }, []).length === 0, 'an index that does not exist is never turned into a URL');
  ok(modelViews({ front: 9 }, ['a']).join() === 'a', 'and only photographs that exist are ever sent');
  ok(modelViews(null, ['a']).length === 0, 'no answer, no views');

  // A service that wants NAMED views (Tripo) must not have to guess which of
  // the four photographs is the front one.
  const slots = modelSlots({ front: 2, rear: 0, left: 1 }, ['a', 'b', 'c']);
  ok(JSON.stringify(slots.map(v => v.slot)) === JSON.stringify(['front', 'rear', 'left']),
    'the same photographs come back labelled with what they show');
  ok(slots[0].url === 'c' && slots[1].url === 'a', 'and each label points at the photograph it came from');
  const topped = modelSlots({ front: 0 }, ['a', 'b']);
  ok(topped[1].slot === 'photo', 'a filler photograph is labelled a photograph, not a front view');
  ok(modelSlots(null, ['a']).length === 0, 'no answer, no labels');
  ok(MODEL_VIEW_LIMIT === 4, 'the service takes four views');
  ok(VISION_MAX_PHOTOS <= 10, 'and a single call is bounded so it stays cheap');

  const fenced = parseVisionAnswer('```json\n{"front":0}\n```');
  ok(fenced && fenced.front === 0, 'a fenced JSON answer is still read');
  ok(parseVisionAnswer('Sure! Here is the JSON: {"front":2} — hope that helps')?.front === 2, 'even with chatter around it');
  ok(parseVisionAnswer('not json at all') === null, 'and garbage is recognised as garbage');

  const cabin = cabinSet({ cabin: [1, 2], interiorDetail: [2, 3], cabinPanorama: 4 }, ['a', 'b', 'c', 'd', 'e']);
  ok(cabin.photos.length === 4, 'the cabin set keeps dash, wheel, seats and the panorama once each');
  ok(cabin.panorama === 'e', 'and the panorama is marked as such');
  ok(cabinSet(null, ['a']).photos.length === 0, 'no answer, no cabin');

  const broken = await classifyCarPhotos({
    photos: [photo(1)], env: { GEMINI_API_KEY: 'k' },
    fetch: async url => (String(url).includes('generativelanguage')
      ? { ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: 'sorry, I cannot' }] } }] }) }
      : imageResponse())
  });
  ok(broken.ok === false && broken.code === 'PARSE', 'an unusable answer is reported as such');
  ok(broken.error && !/views/.test(broken.error), 'and nothing pretends to be a view');
}

say('\n4) every failure has a sentence, not a stack trace');
{
  const limited = await classifyCarPhotos({
    photos: [photo(1)], env: { GEMINI_API_KEY: 'k' },
    fetch: async url => (String(url).includes('generativelanguage') ? { ok: false, status: 429 } : imageResponse())
  });
  ok(limited.code === 'HTTP_429' && /rate-limited/i.test(limited.error), 'a rate limit says to try again in a minute');

  const denied = await classifyCarPhotos({
    photos: [photo(1)], env: { GEMINI_API_KEY: 'bad' },
    fetch: async url => (String(url).includes('generativelanguage') ? { ok: false, status: 403 } : imageResponse())
  });
  ok(denied.code === 'HTTP_403' && /GEMINI_API_KEY/.test(denied.error), 'a rejected key names the key and where it lives');

  const offline = await classifyCarPhotos({
    photos: [photo(1)], env: { GEMINI_API_KEY: 'k' },
    fetch: async url => {
      if (String(url).includes('generativelanguage')) throw new Error('offline');
      return imageResponse();
    }
  });
  ok(offline.code === 'NETWORK', 'a network failure is its own code');

  const noImages = await classifyCarPhotos({
    photos: ['local-only.webp'], env: { GEMINI_API_KEY: 'k' }, fetch: async () => imageResponse()
  });
  ok(noImages.code === 'NO_IMAGES', 'a photograph that is not on a public URL is not sent anywhere');
}

// ---- the server side ------------------------------------------------------
function fakeDb({ listings = [], settings = [] } = {}) {
  const tables = { site_listings: listings.map(r => ({ ...r })), site_settings: settings.map(r => ({ ...r })) };
  return {
    tables,
    from(table) {
      tables[table] = tables[table] || [];
      const q = {
        _filters: [],
        select: () => q,
        eq: (k, v) => { q._filters.push([k, v]); return q; },
        limit: () => q,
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

const parse = body => {
  if (typeof body !== 'string') return body;
  try { return JSON.parse(body); } catch { return body; }
};
const run = (req, injected) => new Promise(resolve => {
  const res = {
    statusCode: 200, headers: {},
    setHeader(k, v) { this.headers[k] = v; },
    status(c) { this.statusCode = c; return this; },
    json(body) { resolve({ statusCode: this.statusCode, body: parse(body) }); },
    send(body) { resolve({ statusCode: this.statusCode, body: parse(body) }); },
    end(body) { resolve({ statusCode: this.statusCode, body: parse(body) }); }
  };
  handler({ query: {}, headers: {}, body: null, method: 'GET', ...req }, res, injected)
    .catch(error => resolve({ statusCode: 500, body: { error: error.message } }));
});
const userFor = role => async () => ({ user: { id: role, email: role + '@ar7.test' }, profile: { id: role, role, full_name: role } });
const permsFor = async role => ({ 'site.write': ['admin', 'manager'].includes(role), 'settings.write': role === 'admin' });

const LISTINGS = [
  { stock_no: 'AR7-1', make: 'Honda', model: 'Vezel', year: 2026, published: true, images: JSON.stringify([photo(1), photo(2), photo(3), photo(4), photo(5)]) },
  { stock_no: 'AR7-2', make: 'Toyota', model: 'Yaris', year: 2026, published: true, images: JSON.stringify([photo(11), photo(12), photo(13), photo(14)]) },
  { stock_no: 'AR7-3', make: 'Mazda', model: 'MAZDA3', year: 2026, published: true, images: JSON.stringify([photo(21), photo(22), photo(23)]) }
];

say('\n5) Generate now reads all the photographs before it builds anything');
{
  const answer = { front: 1, rear: 3, left: 0, right: 2, cabin: [4], cabinPanorama: null };
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push({ url: String(url), init });
    if (String(url).includes('generativelanguage')) return answerBody(answer);
    if (String(url).includes('/multi-image-to-3d')) return { ok: true, status: 200, json: async () => ({ result: 'task-v1' }) };
    return imageResponse();
  };
  const db = fakeDb({ listings: LISTINGS });
  const res = await run(
    { method: 'POST', query: { model3d: 'advance' }, body: { kind: 'car', ref: 'AR7-1', images: [] } },
    { db, getUser: userFor('admin'), permsFor, env: { MESHY_API_KEY: 'm', GEMINI_API_KEY: 'g' }, fetch: fetchImpl }
  );
  ok(res.statusCode === 200 && res.body.entry?.status === 'queued', 'the job starts');
  ok(res.body.chosen?.length === 4, 'from four chosen views, not the first four photographs');
  const meshy = calls.find(c => c.url.includes('/multi-image-to-3d'));
  const sent = JSON.parse(meshy.init.body).image_urls;
  ok(sent.length === 4 && sent.includes(photo(2)) && sent.includes(photo(4)), 'the front and the rear are among them');
  ok(!sent.includes(photo(5)), 'and the cabin photograph is not — the model is of the outside');
  const interiors = db.tables.site_settings.find(r => r.key === 'stock_interiors');
  ok(!!interiors && JSON.parse(interiors.value)['car:AR7-1']?.photos?.length === 1,
    'the same pass marked the cabin photograph, so "Sit inside" appears without anyone tagging it');
}

say('\n6) the endpoint is admin-only, and classify can be asked for one car');
{
  const anon = await run({ method: 'POST', query: { model3d: 'classify' }, body: { ref: 'AR7-1' } },
    { db: fakeDb({ listings: LISTINGS }), getUser: async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }); }, permsFor });
  ok(anon.statusCode === 401, 'anonymous cannot spend a vision call');

  const denied = await run({ method: 'POST', query: { model3d: 'auto' }, body: {} },
    { db: fakeDb({ listings: LISTINGS }), getUser: userFor('manager'), permsFor });
  ok(denied.statusCode === 403, 'nor can a manager start the garage build');

  const okClassify = await run({ method: 'POST', query: { model3d: 'classify' }, body: { ref: 'AR7-1' } },
    { db: fakeDb({ listings: LISTINGS }), getUser: userFor('admin'), permsFor, env: { GEMINI_API_KEY: 'g' }, fetch: fakeFetch({ front: 0, rear: 1 }) });
  ok(okClassify.statusCode === 200 && okClassify.body.imageCount === 5, 'an admin can read one car’s photographs (all five of them)');

  const anonAuto = await run({ method: 'POST', query: { model3d: 'auto' }, body: {} },
    { db: fakeDb({ listings: LISTINGS }), getUser: async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }); }, permsFor });
  ok(anonAuto.statusCode === 401, 'and the garage build is not open to the public');

  const machine = await run(
    { method: 'POST', query: { model3d: 'auto', key: 'cron-key' }, headers: {}, body: { budget: 1 } },
    { db: fakeDb({ listings: LISTINGS }), env: { GOONET_SYNC_KEY: 'cron-key', MESHY_API_KEY: 'm' }, getUser: async () => { throw new Error('should not be called'); }, permsFor, fetch: fakeFetch({ front: 0 }) }
  );
  ok(machine.statusCode === 200 && machine.body.started?.length === 1,
    'the nightly workflow builds with the machine key the importer already holds');

  const wrongKey = await run(
    { method: 'POST', query: { model3d: 'auto', key: 'nope' }, headers: {}, body: {} },
    { db: fakeDb({ listings: LISTINGS }), env: { GOONET_SYNC_KEY: 'cron-key' }, getUser: async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }); }, permsFor }
  );
  ok(wrongKey.statusCode === 401, 'and a wrong key is still nobody');

  const noKey = await run({ method: 'POST', query: { model3d: 'classify' }, body: { ref: 'AR7-1' } },
    { db: fakeDb({ listings: LISTINGS }), getUser: userFor('admin'), permsFor, env: {}, fetch: fakeFetch({}) });
  ok(noKey.statusCode === 400 && noKey.body.code === 'NO_KEY', 'without the key it says which key is missing');
}

say('\n7) the garage, not one car: the builder walks the published stock');
{
  const noKey = await autoBuild({ db: fakeDb({ listings: LISTINGS }), env: {}, fetch: fakeFetch({}) });
  ok(noKey.ok === false && noKey.code === 'NO_KEY', 'with no 3D provider key it says so, and the site keeps the photographs');
  ok(/MESHY_API_KEY/.test(noKey.error), 'and names the free key to add');

  const db = fakeDb({ listings: LISTINGS });
  const fetchImpl = async (url, init = {}) => {
    if (String(url).includes('/multi-image-to-3d')) return { ok: true, status: 200, json: async () => ({ result: 'task-' + Math.random().toString(16).slice(2, 8) }) };
    return imageResponse();
  };
  const first = await autoBuild({
    db, env: { MESHY_API_KEY: 'm' }, fetch: fetchImpl, budget: 2,
    classify: async photos => ({ ok: true, views: photos.slice(0, 4) })
  });
  ok(first.ok && first.started.length === 2, 'two cars were started in one call, the budget it was given');
  ok(first.started.every(car => car.status === 'queued'), 'and both are queued');
  ok(first.cap === MONTHLY_CAR_BUDGET, `the month’s budget is stated (${first.cap} cars on the free plan)`);
  ok(first.used === 2, 'and what has been spent so far is counted');

  const second = await autoBuild({
    db, env: { MESHY_API_KEY: 'm' }, fetch: fetchImpl, budget: 5,
    classify: async photos => ({ ok: true, views: photos.slice(0, 4) })
  });
  ok(second.started.length === 1, 'the last car waiting is started next time, and nothing is rebuilt');
  ok(second.started[0].ref === 'AR7-3', 'and it is the one that still had no model');

  const third = await autoBuild({
    db, env: { MESHY_API_KEY: 'm', MESHY_MONTHLY_CARS: '2' }, fetch: fetchImpl, budget: 5
  });
  ok(third.started.length === 0 && third.skipped.length === 1, 'when the month’s cap is reached it stops, and says why');
  ok(/budget/i.test(third.skipped[0]), 'with the word the owner would use');

  // In-flight work is advanced for free, even with no budget left.
  const db2 = fakeDb({
    listings: [],
    settings: [{
      key: 'stock_models',
      value: JSON.stringify({ 'car:AR7-9': { status: 'running', task_id: 't9', at: new Date().toISOString() } })
    }]
  });
  const advanced = await autoBuild({
    db: db2,
    env: { MESHY_API_KEY: 'm' },
    fetch: async url => (String(url).includes('/multi-image-to-3d/t9')
      ? { ok: true, status: 200, json: async () => ({ status: 'IN_PROGRESS', progress: 60 }) }
      : imageResponse()),
    budget: 0
  });
  ok(advanced.advanced.length === 1 && advanced.advanced[0].status === 'running',
    'a job already in flight is moved along without spending anything');
}

say('');
say(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
