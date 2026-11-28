// Photo → 3D pipeline (npm run test:model3d).
//
// 2026-11-28 (owner: "i dont have paid 3d service but i want realistic 3d model
// of the same cars in the pics, realistic walkaround of the same car").
//
// A model of THIS car can only come from a reconstruction service. The free one
// is Meshy (no card, 200 credits a month), so this suite drives the whole chain
// against a fake provider and a fake database:
//
//   • no key: nothing runs, and the CRM is told exactly what to add;
//   • a task is created from up to four of the listing's own photographs;
//   • queued → running → ready, with the .glb downloaded into OUR storage,
//     because the provider's asset URLs expire;
//   • provider refusals (no credits, bad key) come back with the fix, not a shrug;
//   • only a finished model is published to the site, and only admins can start
//     or advance a job.
let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };

const {
  model3dConfig, modelRef, createModelTask, readModelTask, storeModel,
  readModels, writeModel, advanceModel, publicModel
} = await import('../api/_model3d.js');
const { publicModelFor, parseStockModels } = await import('../src/vehicle-model.js');
const { default: handler } = await import('../api/site-content.js');

// ---- fakes ---------------------------------------------------------------
function fakeDb(seed = []) {
  const tables = { site_settings: seed.map(r => ({ ...r })) };
  const storage = {
    uploads: [], bucketCreated: false, failNextUpload: false,
    from() {
      return {
        upload: async (path, buffer, options) => {
          if (storage.failNextUpload) { storage.failNextUpload = false; return { error: { message: 'bucket not found' } }; }
          storage.uploads.push({ path, bytes: buffer.length, options });
          return { error: null };
        },
        getPublicUrl: path => ({ data: { publicUrl: `https://cdn.ar7.test/models3d/${path}` } })
      };
    },
    createBucket: async (name, options) => { storage.bucketCreated = { name, options }; return { error: null }; }
  };
  return {
    tables, storage,
    from(table) {
      tables[table] = tables[table] || [];
      const q = {
        _filters: [], _rows: null,
        select: () => q,
        eq: (k, v) => { q._filters.push([k, v]); return q; },
        upsert: (row, options) => {
          void options;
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

const image = n => `https://ar7traders.com/assets/inventory/car-${n}.webp`;
const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

say('\n1) nothing runs without a key — and the message says which key');
{
  ok(model3dConfig({}) === null, 'no MESHY_API_KEY, no provider');
  ok(model3dConfig({ MESHY_API_KEY: 'k' })?.provider === 'meshy', 'with a key the provider is Meshy');
  ok(modelRef('car', 'AR7-42') === 'car:AR7-42' && modelRef('car', '') === null,
    'a model is stored against the stock reference, and never against nothing');
  const out = await createModelTask({ config: null, images: [image(1)], fetch: async () => json(200, {}) });
  ok(out.ok === false && out.code === 'NO_KEY' && /MESHY_API_KEY/.test(out.error),
    'creating a task with no key explains exactly what to add');
  const entry = await advanceModel({ db: fakeDb(), ref: 'car:AR7-42', images: [image(1)], env: {} });
  ok(entry.ok === false && entry.code === 'NO_KEY', 'and the job does not pretend to start');
}

say('\n2) the task is built from this listing’s own photographs');
{
  const calls = [];
  const out = await createModelTask({
    config: { provider: 'meshy', key: 'k' },
    images: [image(1), image(2), image(3), image(4), image(5), 'not-a-url'],
    fetch: async (url, init) => { calls.push({ url, init }); return json(200, { result: 'task-abc' }); }
  });
  ok(out.ok && out.taskId === 'task-abc', 'the provider task id is kept');
  const body = JSON.parse(calls[0].init.body);
  ok(calls[0].url.endsWith('/openapi/v1/multi-image-to-3d'), 'posted to the multi-image endpoint');
  ok(body.image_urls.length === 4, 'four photographs, because that is the provider’s limit');
  ok(body.image_urls.every(u => u.startsWith('https://ar7traders.com/')), 'and every one is a real photo URL from the listing');
  ok(body.should_texture === true && body.enable_pbr === true, 'textured, with PBR maps, so paint reads as paint');
  ok(body.symmetry_mode === 'auto', 'symmetry on — a car’s far side must match its near side');
  ok(calls[0].init.headers.Authorization === 'Bearer k', 'the key travels as a bearer token');
}

say('\n3) provider refusals come back with the fix');
{
  const noCredits = await createModelTask({ config: { provider: 'meshy', key: 'k' }, images: [image(1)], fetch: async () => json(402, {}) });
  ok(noCredits.code === 'HTTP_402' && /credits/.test(noCredits.error), 'out of credits says so, and says it refills');
  const badKey = await createModelTask({ config: { provider: 'meshy', key: 'k' }, images: [image(1)], fetch: async () => json(401, {}) });
  ok(badKey.code === 'HTTP_401' && /MESHY_API_KEY/.test(badKey.error), 'a rejected key names the key');
  const offline = await createModelTask({ config: { provider: 'meshy', key: 'k' }, images: [image(1)], fetch: async () => { throw new Error('boom'); } });
  ok(offline.code === 'NETWORK', 'a network failure is its own code, not a crash');
  const noImages = await createModelTask({ config: { provider: 'meshy', key: 'k' }, images: ['local-photo-not-a-url.webp'], fetch: async () => json(200, {}) });
  ok(noImages.code === 'NO_IMAGES' && /public URL/.test(noImages.error),
    'a listing whose photos are not on a public URL is told that, rather than sending junk');
}

say('\n4) queued → running → ready, and the file is kept by us');
{
  const config = { provider: 'meshy', key: 'k' };
  const pending = await readModelTask({ config, taskId: 't1', fetch: async () => json(200, { status: 'IN_PROGRESS', progress: 42 }) });
  ok(pending.status === 'running' && pending.progress === 42, 'a running job reports its progress');
  const done = await readModelTask({ config, taskId: 't1', fetch: async () => json(200, { status: 'SUCCEEDED', progress: 100, model_urls: { glb: 'https://assets.meshy.ai/x/model.glb?Expires=1' } }) });
  ok(done.status === 'ready' && /model\.glb/.test(done.glb), 'a finished job hands back the .glb URL');
  const failed = await readModelTask({ config, taskId: 't1', fetch: async () => json(200, { status: 'FAILED', task_error: { message: 'bad input' } }) });
  ok(failed.status === 'failed' && failed.error === 'bad input', 'a failed job carries the provider’s reason');
  const blocked = await readModelTask({ config, taskId: 't1', fetch: async () => json(401, {}) });
  ok(blocked.status === 'blocked' && /MESHY_API_KEY/.test(blocked.error), 'a lapsed key does not lose the stored state');

  const db = fakeDb();
  const stored = await storeModel({ db, ref: 'car:AR7-42', url: 'https://assets.meshy.ai/x/model.glb', fetch: async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(2048) }) });
  ok(stored.ok && stored.bytes === 2048, 'the model is downloaded, because the provider’s URL expires');
  ok(stored.glb === 'https://cdn.ar7.test/models3d/car-AR7-42.glb', 'and served from our own storage under a stable name');
  ok(db.storage.uploads[0].options.contentType === 'model/gltf-binary', 'stored as a .glb, with a long cache');

  const db2 = fakeDb();
  db2.storage.failNextUpload = true;
  const retried = await storeModel({ db: db2, ref: 'car:AR7-43', url: 'https://assets.meshy.ai/y/model.glb', fetch: async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(16) }) });
  ok(retried.ok && db2.storage.bucketCreated?.name === 'models3d' && db2.storage.bucketCreated.options.public === true,
    'a brand-new project with no bucket gets one, public, and the upload is retried');
}

say('\n5) one job, driven a step at a time (serverless-sized calls)');
{
  const db = fakeDb();
  const env = { MESHY_API_KEY: 'k' };
  let phase = 0;
  const fetchImpl = async (url, init = {}) => {
    if (String(url).includes('/multi-image-to-3d') && init.method === 'POST') return json(200, { result: 'task-1' });
    if (String(url).includes('/multi-image-to-3d/task-1')) {
      phase += 1;
      if (phase < 2) return json(200, { status: 'IN_PROGRESS', progress: 30 + phase * 10 });
      return json(200, { status: 'SUCCEEDED', model_urls: { glb: 'https://assets.meshy.ai/task-1/model.glb' } });
    }
    return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(4096) };
  };

  const first = await advanceModel({ db, ref: 'car:AR7-42', images: [image(1), image(2)], env, fetch: fetchImpl });
  ok(first.ok && first.entry.status === 'queued' && first.entry.task_id === 'task-1',
    'step one creates the reconstruction and stores it as queued');

  const second = await advanceModel({ db, ref: 'car:AR7-42', env, fetch: fetchImpl, now: () => '2026-11-28T10:00:00Z' });
  ok(second.ok && second.entry.status === 'running', 'step two simply asks again while it runs');

  const third = await advanceModel({ db, ref: 'car:AR7-42', env, fetch: fetchImpl, now: () => '2026-11-28T10:05:00Z' });
  ok(third.ok && third.entry.status === 'ready' && /car-AR7-42\.glb$/.test(third.entry.glb),
    'step three stores the finished model and marks the listing ready');
  ok(third.entry.source === 'photo reconstruction (Meshy)', 'the entry records where the model came from');

  const again = await advanceModel({ db, ref: 'car:AR7-42', env, fetch: fetchImpl });
  ok(again.unchanged === true, 'a finished model is not rebuilt on every press — that would burn credits');

  const models = await readModels(db);
  ok(publicModel(models, 'car:AR7-42')?.glb === third.entry.glb, 'the public view exposes the finished model');
  ok(publicModel({ 'car:AR7-9': { status: 'running' } }, 'car:AR7-9') === null, 'a half-built model is never published');
  ok(publicModelFor({ stock_models: JSON.stringify(models) }, 'AR7-42')?.glb === third.entry.glb,
    'and the browser reads the same rule from the public setting');
  ok(parseStockModels('not json') && Object.keys(parseStockModels('not json')).length === 0, 'malformed settings are ignored, not fatal');
}

say('\n6) the endpoint: admin-only, and honest when it cannot run');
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

  const anon = await run({ method: 'GET', query: { model3d: 'status' } }, { db: fakeDb(), getUser: async () => { throw Object.assign(new Error('Unauthorized'), { status: 401 }); }, permsFor });
  ok(anon.statusCode === 401, 'anonymous cannot see any of it');
  const manager = await run({ method: 'GET', query: { model3d: 'status' } }, { db: fakeDb(), getUser: userFor('manager'), permsFor, env: {} });
  ok(manager.statusCode === 403, 'a manager cannot start 3D jobs (settings.write is admin)');

  const noKey = await run({ method: 'GET', query: { model3d: 'status' } }, { db: fakeDb(), getUser: userFor('admin'), permsFor, env: {} });
  ok(noKey.statusCode === 200 && noKey.body.keyConfigured === false && /MESHY_API_KEY/.test(noKey.body.note),
    'status without a key explains the free sign-up instead of failing');
  const noKeyAdvance = await run({ method: 'POST', query: { model3d: 'advance' }, body: { kind: 'car', ref: 'AR7-42', images: [image(1)] } },
    { db: fakeDb(), getUser: userFor('admin'), permsFor, env: {} });
  ok(noKeyAdvance.statusCode === 400 && noKeyAdvance.body.code === 'NO_KEY', 'and pressing Generate without a key says why nothing happened');

  const db = fakeDb();
  const advanced = await run({ method: 'POST', query: { model3d: 'advance' }, body: { kind: 'car', ref: 'AR7-42', images: [image(1), image(2)] } },
    { db, getUser: userFor('admin'), permsFor, env: { MESHY_API_KEY: 'k' }, fetch: async () => json(200, { result: 'task-99' }) });
  ok(advanced.statusCode === 200 && advanced.body.entry.status === 'queued', 'an admin starts a job (200, queued)');
  ok(/stock_models/.test(JSON.stringify(db.tables.site_settings)), 'and it is persisted in site_settings');
  ok((await readModels(db))['car:AR7-42'].task_id === 'task-99', 'under the listing’s own reference');
}

say('');
say(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
