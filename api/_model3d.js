// Photo → 3D: turn a listing's own photographs into a real .glb model.
//
// 2026-11-28 (owner: "i dont have paid 3d service but i want realistic 3d model
// of the same cars in the pics, realistic walkaround of the same car").
//
// A hand-built car shape was tried and rejected, correctly: it was not the car
// in the photographs. The only free way to get a model OF THE CAR is to have a
// 3D-generation service reconstruct it from the photographs, and Meshy's free
// plan does exactly that — 200 credits a month, no card, ~20–30 credits per
// vehicle, so roughly six to ten cars a month for nothing. This module is the
// whole pipeline, provider-shaped so a different one can be added later:
//
//   POST /openapi/v1/multi-image-to-3d   (1–4 photos of the same car)
//   GET  /openapi/v1/multi-image-to-3d/:id  → status + model_urls.glb
//   our storage                         → the .glb is downloaded and kept, because
//                                         Meshy's asset URLs expire
//
// Nothing here runs without a key, and nothing pretends to: with no
// MESHY_API_KEY the CRM says so and the site shows the photographs.
//
// `fetch`, `db` and the clock are injected so the suite can drive the whole
// flow (queued → running → ready → stored, and every failure) without a network.

export const MODEL_SETTING = 'stock_models';
export const BUCKET = 'models3d';
export const MAX_GLB_BYTES = 40 * 1024 * 1024;

// ---------------------------------------------------------------------------
// Two free providers, because one free tier is a trickle
// (2026-11-29, owner: "can we have a better free tool than meshy with more
// limits"). Checked against each vendor's own pages on 2026-11-29, not against
// a blog: there is no free hosted image-to-3D API that is dramatically bigger
// than Meshy, so the honest way to get more cars a month for nothing is to
// support the two that are actually free and let whichever key exists do the
// work. What the numbers really are is in PROVIDERS, and the CRM shows them.
//
//   Meshy  POST /openapi/v1/multi-image-to-3d  (1–4 photos, one job)
//   Tripo  POST /v3/generation/multiview-to-model  (named front/left/back/right)
//
// Deliberately NOT here: Tripo's free plan is fine as an API but its OUTPUT is
// public and non-commercial, so it is only used when the desk sets
// MODEL3D_ALLOW_NONCOMMERCIAL=1. A car dealership selling with a non-commercial
// licence is a problem we are not going to hide inside a build script.
// ---------------------------------------------------------------------------
export const MESHY_BASE = 'https://api.meshy.ai/openapi/v1';
export const TRIPO_BASE = 'https://openapi.tripo3d.ai/v3';
// Geometry pinned to H2.5: Tripo's free plan can only EXPORT H2.5, and a model
// that cannot be downloaded is not a model.
export const TRIPO_MODEL = 'v2.5-20250123';
export const TRIPO_SLOTS = ['front', 'left', 'back', 'right'];

export const PROVIDERS = {
  meshy: {
    label: 'Meshy',
    keyVar: 'MESHY_API_KEY',
    signup: 'meshy.ai',
    freeCredits: 100,
    creditsPerCar: 30,
    monthlyCars: 3,
    freeCommercial: true,
    licence: 'Free plan output is CC BY 4.0 — sell with it, crediting Meshy.',
    reads: 'four of the car’s photographs in one multi-image job'
  },
  tripo: {
    label: 'Tripo',
    keyVar: 'TRIPO_API_KEY',
    signup: 'tripo3d.ai',
    freeCredits: 200,
    creditsPerCar: 30,
    monthlyCars: 6,
    freeCommercial: false,
    licence: 'Free plan output is public and non-commercial — Tripo Pro before selling with it.',
    reads: 'four named views (front/left/back/right) in one multiview job'
  }
};

export function providerOrder(env = process.env) {
  const wanted = String(env.MODEL3D_PROVIDER || '').trim().toLowerCase();
  if (wanted && PROVIDERS[wanted]) return [wanted];
  // Meshy first: it is the only free tier whose output a business may sell with.
  return ['meshy', 'tripo'].filter(name => !wanted);
}

/** Which provider is configured, or null. The licence gate lives here. */
export function model3dConfig(env = process.env) {
  const allowNonCommercial = String(env.MODEL3D_ALLOW_NONCOMMERCIAL || '').trim() === '1';
  for (const name of providerOrder(env)) {
    const spec = PROVIDERS[name];
    const key = String(env[spec.keyVar] || '').trim();
    if (!key) continue;
    if (!spec.freeCommercial && !allowNonCommercial) continue;
    return { provider: name, key, ...spec, licenceAccepted: !spec.freeCommercial };
  }
  return null;
}

/** Every provider, what it costs, and whether this deployment can use it.
 *  The CRM renders this, so the owner reads the vendor's own numbers. */
export function model3dOptions(env = process.env) {
  const allowNonCommercial = String(env.MODEL3D_ALLOW_NONCOMMERCIAL || '').trim() === '1';
  return Object.entries(PROVIDERS).map(([provider, spec]) => ({
    provider,
    label: spec.label,
    keyVar: spec.keyVar,
    signup: spec.signup,
    freeCredits: spec.freeCredits,
    creditsPerCar: spec.creditsPerCar,
    carsPerMonth: spec.monthlyCars,
    freeCommercial: spec.freeCommercial,
    licence: spec.licence,
    reads: spec.reads,
    keyPresent: !!String(env[spec.keyVar] || '').trim(),
    usable: !!String(env[spec.keyVar] || '').trim() && (spec.freeCommercial || allowNonCommercial),
    blocked: !spec.freeCommercial && !allowNonCommercial
      ? 'Free output is non-commercial: set MODEL3D_ALLOW_NONCOMMERCIAL=1 to use it anyway.'
      : null
  }));
}

export const NO_KEY_MESSAGE = 'No 3D provider key is set. Add MESHY_API_KEY in Vercel — free, no card, and the only free output a business may sell with (CC BY 4.0).';

/** The key a listing's model is stored under: stable, and readable in a URL. */
export function modelRef(kind, stock) {
  const clean = String(stock || '').trim();
  if (!clean) return null;
  return `${String(kind || 'car')}:${clean}`;
}

export function parseModels(value) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value || '{}') : value;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

/** Where the browser fetches the model from, or null. Only a finished model. */
export function publicModel(models, ref) {
  const entry = models?.[ref];
  if (!entry || entry.status !== 'ready' || !entry.glb) return null;
  return { glb: entry.glb, at: entry.at || null, source: entry.source || null };
}

const FAILURE = {
  meshy: {
    401: 'MESHY_API_KEY was rejected — copy the key again from meshy.ai → Settings → API keys.',
    402: 'The Meshy account is out of credits. The free plan gives 100 credits a month and refills monthly; a vehicle costs about 20–30.',
    403: 'Meshy refused the request — check the key belongs to an active account.',
    429: 'Meshy is rate-limiting this account. Try again in a minute.'
  },
  tripo: {
    401: 'TRIPO_API_KEY was rejected — copy the key again from tripo3d.ai → API keys.',
    402: 'The Tripo account is out of credits. The free plan gives 200 credits a month; a multiview vehicle costs about 30.',
    403: 'Tripo refused the request — check the key belongs to an active account.',
    429: 'Tripo is rate-limiting this account (the free plan runs one task at a time). Try again in a minute.'
  }
};

const reason = (provider, status) => FAILURE[provider]?.[status]
  || (status ? `${PROVIDERS[provider]?.label || 'The provider'} returned ${status}.` : `${PROVIDERS[provider]?.label || 'The provider'} could not be reached from the server.`);

async function providerJson(fetchImpl, url, init = {}) {
  const response = await fetchImpl(url, init);
  const status = Number(response.status) || 0;
  let body = null;
  try { body = await response.json(); } catch { body = null; }
  return { ok: !!response.ok, status, body };
}

function cleanImageUrls(images) {
  return (Array.isArray(images) ? images : [])
    .map(src => String(src || '').trim())
    .filter(src => /^https?:\/\//i.test(src) || /^data:image\//i.test(src))
    .slice(0, 4);
}

// ---- Meshy ----------------------------------------------------------------
async function meshyCreate({ config, urls, fetchImpl, prompt = null }) {
  const out = await providerJson(fetchImpl, `${MESHY_BASE}/multi-image-to-3d`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      image_urls: urls,
      should_texture: true,
      enable_pbr: true,
      ai_model: 'latest',
      // Cars are symmetric by nature; telling the provider so is what keeps
      // the far side of the model consistent with the near side.
      symmetry_mode: 'auto',
      ...(prompt ? { text_style_prompt: prompt } : {})
    })
  });
  if (!out.ok) return { ok: false, code: `HTTP_${out.status}`, error: reason('meshy', out.status) };
  const taskId = out.body?.result || out.body?.id || out.body?.task_id || null;
  if (!taskId) return { ok: false, code: 'NO_TASK', error: 'Meshy accepted the request but returned no task id.' };
  return { ok: true, taskId: String(taskId) };
}

const READY = new Set(['SUCCEEDED', 'SUCCESS', 'COMPLETED', 'DONE']);
const DEAD = new Set(['FAILED', 'CANCELED', 'CANCELLED', 'ERROR', 'EXPIRED', 'BANNED']);

async function meshyRead({ config, taskId, fetchImpl }) {
  const out = await providerJson(fetchImpl, `${MESHY_BASE}/multi-image-to-3d/${encodeURIComponent(taskId)}`, {
    headers: { Authorization: `Bearer ${config.key}` }
  });
  if (!out.ok) return { status: 'blocked', error: reason('meshy', out.status) };
  const body = out.body || {};
  const state = String(body.status || '').toUpperCase();
  const progress = Number(body.progress);
  const glb = body.model_urls?.glb || body.model_urls?.GLB || null;
  if (READY.has(state) || (glb && !DEAD.has(state))) {
    return {
      status: glb ? 'ready' : 'failed', progress: 100, glb, thumbnail: body.thumbnail_url || null,
      error: glb ? null : 'Meshy finished without a .glb model.'
    };
  }
  if (DEAD.has(state)) {
    return {
      status: 'failed', progress: Number.isFinite(progress) ? progress : null,
      error: body.task_error?.message || body.error || 'Meshy could not reconstruct this vehicle from the photographs.'
    };
  }
  return { status: 'running', progress: Number.isFinite(progress) ? progress : null };
}

// ---- Tripo ----------------------------------------------------------------
// v3 takes named views and public URLs directly (no upload step), which is
// exactly what api/_photo-vision.js now hands over.
export function tripoInputs(views, urls = []) {
  const named = [];
  const seen = new Set();
  for (const view of Array.isArray(views) ? views : []) {
    const slot = view?.slot === 'rear' ? 'back' : view?.slot;
    const url = String(view?.url || '').trim();
    if (!TRIPO_SLOTS.includes(slot) || !/^https?:\/\//i.test(url) || seen.has(slot)) continue;
    seen.add(slot);
    named.push({ [slot]: url });
  }
  if (named.length) return named.slice(0, TRIPO_SLOTS.length);
  // No labels: use the order this desk's photograph sort produces.
  const order = ['front', 'back', 'left', 'right'];
  return urls.slice(0, order.length).map((url, index) => ({ [order[index]]: url }));
}

async function tripoCreate({ config, urls, views, fetchImpl }) {
  const inputs = tripoInputs(views, urls);
  if (!inputs.length) return { ok: false, code: 'NO_IMAGES', error: 'Nothing to reconstruct: no public photographs were chosen.' };
  const out = await providerJson(fetchImpl, `${TRIPO_BASE}/generation/multiview-to-model`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${config.key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ inputs, model: TRIPO_MODEL, texture: true, pbr: true })
  });
  if (!out.ok) return { ok: false, code: `HTTP_${out.status}`, error: reason('tripo', out.status) };
  const code = out.body?.code;
  const taskId = out.body?.data?.task_id || null;
  if (code !== undefined && code !== 0) {
    return { ok: false, code: `TRIPO_${code}`, error: out.body?.message || 'Tripo refused the request.' };
  }
  if (!taskId) return { ok: false, code: 'NO_TASK', error: 'Tripo accepted the request but returned no task id.' };
  return { ok: true, taskId: String(taskId) };
}

async function tripoRead({ config, taskId, fetchImpl }) {
  const out = await providerJson(fetchImpl, `${TRIPO_BASE}/tasks/${encodeURIComponent(taskId)}`, {
    headers: { Authorization: `Bearer ${config.key}` }
  });
  if (!out.ok) return { status: 'blocked', error: reason('tripo', out.status) };
  const data = out.body?.data || {};
  const state = String(data.status || '').toLowerCase();
  const progress = Number(data.progress);
  const output = data.output || {};
  const glb = output.pbr_model || output.model_url || output.model || null;
  if (state === 'success') {
    return {
      status: glb ? 'ready' : 'failed', progress: 100, glb,
      thumbnail: output.rendered_image_url || null,
      error: glb ? null : 'Tripo finished without a downloadable model.'
    };
  }
  if (DEAD.has(state.toUpperCase())) {
    return {
      status: 'failed', progress: Number.isFinite(progress) ? progress : null,
      error: data.error?.message || data.error_msg || 'Tripo could not reconstruct this vehicle from the photographs.'
    };
  }
  return { status: 'running', progress: Number.isFinite(progress) ? progress : null };
}

// ---- the provider-shaped entry points -------------------------------------

/** Create the reconstruction task. `views` are labelled photographs when the
 *  caller has them; `images` are bare URLs otherwise. */
export async function createModelTask({ config, images = [], views = null, fetch: fetchImpl = globalThis.fetch, prompt = null } = {}) {
  if (!config) {
    return { ok: false, code: 'NO_KEY', error: NO_KEY_MESSAGE };
  }
  const urls = cleanImageUrls(images);
  if (!urls.length) {
    return { ok: false, code: 'NO_IMAGES', error: 'This listing has no photographs on a public URL, so there is nothing to reconstruct from.' };
  }
  if (typeof fetchImpl !== 'function') return { ok: false, code: 'NO_FETCH', error: 'This runtime cannot make outbound requests.' };
  try {
    const made = config.provider === 'tripo'
      ? await tripoCreate({ config, urls, views, fetchImpl })
      : await meshyCreate({ config, urls, fetchImpl, prompt });
    if (!made.ok) return made;
    return { ok: true, taskId: made.taskId, images: urls.length, provider: config.provider };
  } catch (error) {
    const label = PROVIDERS[config.provider]?.label || 'The provider';
    return { ok: false, code: 'NETWORK', error: `${label} could not be reached (${error?.message || 'network error'}).` };
  }
}

/** Ask how the reconstruction is doing. */
export async function readModelTask({ config, taskId, fetch: fetchImpl = globalThis.fetch } = {}) {
  if (!config) return { status: 'blocked', error: 'No 3D provider key is set.' };
  if (!taskId) return { status: 'blocked', error: 'There is no task to check.' };
  try {
    const reading = config.provider === 'tripo'
      ? await tripoRead({ config, taskId, fetchImpl })
      : await meshyRead({ config, taskId, fetchImpl });
    return reading;
  } catch (error) {
    return { status: 'running', error: null, note: `Checking again shortly (${error?.message || 'network error'}).` };
  }
}

/**
 * Download a finished model and keep it. Meshy's URLs expire, and a listing
 * outlives any signed URL, so the file is copied into our own public storage.
 */
export async function storeModel({ db, ref, url, fetch: fetchImpl = globalThis.fetch } = {}) {
  if (!db?.storage) return { ok: false, error: 'Storage is not configured.' };
  try {
    const response = await fetchImpl(url);
    if (!response.ok) return { ok: false, error: `The model download failed (${response.status}).` };
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length) return { ok: false, error: 'The model download was empty.' };
    if (buffer.length > MAX_GLB_BYTES) return { ok: false, error: 'That model is too large to store (over 40 MB).' };
    const path = `${String(ref).replace(/[^a-zA-Z0-9:_-]/g, '-').replace(':', '-')}.glb`;
    const upload = async () => db.storage.from(BUCKET).upload(path, buffer, {
      contentType: 'model/gltf-binary', upsert: true, cacheControl: '31536000'
    });
    let written = await upload();
    // A brand-new project has no bucket yet: create it public and retry once.
    if (written?.error) {
      const created = await db.storage.createBucket?.(BUCKET, { public: true });
      void created;
      written = await upload();
    }
    if (written?.error) return { ok: false, error: written.error.message || 'The model could not be saved.' };
    const { data } = db.storage.from(BUCKET).getPublicUrl(path);
    const publicUrl = data?.publicUrl || null;
    if (!publicUrl) return { ok: false, error: 'The model was saved but has no public URL.' };
    return { ok: true, glb: publicUrl, bytes: buffer.length };
  } catch (error) {
    return { ok: false, error: `The model could not be stored (${error?.message || 'error'}).` };
  }
}

/** Read the whole map of models out of site_settings. */
export async function readModels(db) {
  const { data } = await db.from('site_settings').select('key,value').eq('key', MODEL_SETTING);
  const row = Array.isArray(data) ? data[0] : data;
  return parseModels(row?.value);
}

/** Write one entry back, leaving every other vehicle's entry alone. */
export async function writeModel(db, ref, entry) {
  const models = await readModels(db);
  models[ref] = entry;
  // Keep the map small: the public settings payload carries this, and a
  // thousand finished cars would bloat every page load.
  const refs = Object.keys(models);
  if (refs.length > 400) {
    const sorted = refs.sort((a, b) => String(models[a]?.at || '').localeCompare(String(models[b]?.at || '')));
    for (const old of sorted.slice(0, refs.length - 400)) delete models[old];
  }
  const { error } = await db.from('site_settings').upsert(
    { key: MODEL_SETTING, value: JSON.stringify(models), updated_at: new Date().toISOString() },
    { onConflict: 'key' }
  );
  if (error) throw Object.assign(new Error(error.message), { status: 500 });
  return models[ref];
}

/**
 * One step of the job, the way the CRM drives it: create a task if there is
 * none, otherwise ask the provider, and store the file when it is ready.
 * Every call is short enough for a serverless timeout.
 */
export async function advanceModel({ db, ref, images, views = null, env = process.env, fetch: fetchImpl = globalThis.fetch, force = false, now = () => new Date().toISOString() } = {}) {
  const config = model3dConfig(env);
  if (!config) return { ok: false, code: 'NO_KEY', error: NO_KEY_MESSAGE };
  const existing = (await readModels(db))[ref] || null;
  if (existing?.status === 'ready' && !force) return { ok: true, entry: existing, unchanged: true };

  if (!existing?.task_id || force) {
    const created = await createModelTask({ config, images, views, fetch: fetchImpl });
    if (!created.ok) return { ok: false, code: created.code, error: created.error, entry: existing };
    const entry = {
      status: 'queued', provider: created.provider, task_id: created.taskId,
      images: created.images, progress: 0, error: null, at: now(), glb: null
    };
    await writeModel(db, ref, entry);
    return { ok: true, entry };
  }

  const reading = await readModelTask({ config, taskId: existing.task_id, fetch: fetchImpl });
  if (reading.status === 'ready') {
    const stored = await storeModel({ db, ref, url: reading.glb, fetch: fetchImpl });
    if (!stored.ok) {
      const entry = { ...existing, status: 'storing', progress: 100, error: stored.error, at: now() };
      await writeModel(db, ref, entry);
      return { ok: false, code: 'STORE_FAILED', error: stored.error, entry };
    }
    const label = PROVIDERS[existing.provider]?.label || 'a 3D service';
    const entry = {
      status: 'ready', provider: existing.provider || config.provider, task_id: existing.task_id,
      images: existing.images, progress: 100, error: null, at: now(),
      glb: stored.glb, bytes: stored.bytes, thumbnail: reading.thumbnail || null,
      source: `photo reconstruction (${label})`
    };
    await writeModel(db, ref, entry);
    return { ok: true, entry, done: true };
  }
  if (reading.status === 'failed') {
    const entry = { ...existing, status: 'failed', progress: reading.progress ?? existing.progress ?? null, error: reading.error, at: now() };
    await writeModel(db, ref, entry);
    return { ok: false, code: 'PROVIDER_FAILED', error: reading.error, entry };
  }
  if (reading.status === 'blocked') {
    return { ok: false, code: 'BLOCKED', error: reading.error, entry: existing };
  }
  const entry = { ...existing, status: 'running', progress: reading.progress ?? existing.progress ?? null, error: null, at: now() };
  await writeModel(db, ref, entry);
  return { ok: true, entry, pending: true };
}

// ---------------------------------------------------------------------------
// Cabin photographs — "sit inside the car" (owner, 2026-11-28: "even sit inside
// the car and view like he is sitting himself in real like a realistic car
// experience on web").
//
// The exterior .glb above is a reconstruction of the OUTSIDE. It has no
// dashboard, and a photogrammetry shell has nothing to sit in — so the cabin is
// shown from the car's own interior photographs (or, best of all, a 360°
// panorama the owner shoots on a phone for nothing).
//
// Which photographs are cabin photographs is a fact about this car, not a guess
// the browser can make reliably. The CRM records it here:
//
//   site_settings.stock_interiors = { "car:<stock ref>": {photos:[url], panorama, at} }
//
// Public-readable (the page needs it), and like stock_models it is NOT in the
// settings API's writable keys: only this module writes it, so a stray PATCH
// cannot put an exterior shot inside a customer's cabin.
export const INTERIOR_SETTING = 'stock_interiors';
export const MAX_CABIN_PHOTOS = 9;

const usableUrl = value => {
  const src = String(value ?? '').trim();
  if (!src) return null;
  // Millions of base64 characters inside a settings row is not a photograph.
  if (/^(data|blob):/i.test(src)) return null;
  if (/^https?:\/\//i.test(src) || src.startsWith('/')) return src;
  return null;
};

export function parseInteriors(value) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value || '{}') : value;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

/** What the CRM sent, made safe: real URLs only, bounded, de-duplicated. */
export function sanitiseInterior({ photos = [], panorama = null, at = null } = {}) {
  const list = (Array.isArray(photos) ? photos : [])
    .map(usableUrl)
    .filter(Boolean);
  const pano = usableUrl(panorama);
  const unique = [...new Set(pano ? [pano, ...list] : list)].slice(0, MAX_CABIN_PHOTOS);
  return {
    photos: unique,
    panorama: pano && unique.includes(pano) ? pano : null,
    at: at || new Date().toISOString()
  };
}

/** Only what the public page may see: photographs, and whether one is a pano.
 *  No staff notes, and never an entry for a car with nothing tagged. */
export function publicInterior(interiors, ref) {
  const entry = interiors?.[ref];
  if (!entry) return null;
  const photos = (Array.isArray(entry.photos) ? entry.photos : []).map(usableUrl).filter(Boolean);
  const panorama = usableUrl(entry.panorama);
  if (!photos.length && !panorama) return null;
  return { photos, panorama: panorama || null, at: entry.at || null };
}

export async function readInteriors(db) {
  const { data } = await db.from('site_settings').select('key,value').eq('key', INTERIOR_SETTING);
  const row = Array.isArray(data) ? data[0] : data;
  return parseInteriors(row?.value);
}

/** Save one car's cabin photographs, leaving every other car alone. */
export async function writeInterior(db, ref, interior) {
  if (!ref) throw Object.assign(new Error('A stock reference is required.'), { status: 400 });
  const interiors = await readInteriors(db);
  const clean = sanitiseInterior({ ...interior, ref });
  if (!clean.photos.length) delete interiors[ref];
  else interiors[ref] = clean;
  const refs = Object.keys(interiors);
  if (refs.length > 400) {
    const sorted = refs.sort((a, b) => String(interiors[a]?.at || '').localeCompare(String(interiors[b]?.at || '')));
    for (const old of sorted.slice(0, refs.length - 400)) delete interiors[old];
  }
  const { error } = await db.from('site_settings').upsert(
    { key: INTERIOR_SETTING, value: JSON.stringify(interiors), updated_at: new Date().toISOString() },
    { onConflict: 'key' }
  );
  if (error) throw Object.assign(new Error(error.message), { status: 500 });
  return publicInterior(interiors, ref);
}

// ---------------------------------------------------------------------------
// Building the whole garage, not one car at a time.
//
// 2026-11-29 (owner: "i wanted a complete 3d walk around around of the whole
// car"). A 3D model is useless if it only exists on the one car somebody
// remembered to press Generate on. `autoBuild` walks the published stock:
//
//   • first it advances the jobs already in flight (queued → running → ready),
//     because that is free — the credits were spent when the task was created;
//   • then it starts new reconstructions for published cars that have none,
//     never more than `budget` in one call;
//   • and never past the monthly car budget, which now comes from whichever
//     provider is configured (Meshy 100 credits ≈ 3 cars, Tripo 200 ≈ 6), or
//     from MODEL3D_MONTHLY_CARS when the desk decides differently.
//
// `fetch`, `db` and the clock are injected, so the suite drives it.
export const MONTHLY_CAR_BUDGET = 3;

export async function publishedCars(db, limit = 300) {
  try {
    const { data } = await db.from('site_listings')
      .select('stock_no,make,model,year,images,image,published')
      .eq('published', true)
      .limit(limit);
    const rows = Array.isArray(data) ? data : [];
    return rows
      .map(row => {
        const ref = String(row?.stock_no || '').trim();
        let images = row?.images;
        if (typeof images === 'string') {
          try { images = JSON.parse(images); } catch { images = images.split(',').map(s => s.trim()); }
        }
        const list = (Array.isArray(images) ? images : []).map(src => String(src || '').trim()).filter(Boolean);
        if (!list.length && row?.image) list.push(String(row.image).trim());
        return { ref, label: [row?.year, row?.make, row?.model].filter(Boolean).join(' '), images: list };
      })
      .filter(row => row.ref && row.images.length);
  } catch {
    return [];
  }
}

/** Cars that still need a model, oldest-scanned first by whatever order the
 *  database returns — the desk does not care, as long as it is deterministic. */
export async function carsNeedingModels(db, models = null) {
  const map = models || await readModels(db);
  const cars = await publishedCars(db);
  return cars.filter(car => {
    const entry = map[`car:${car.ref}`];
    return !entry || (entry.status !== 'ready' && entry.status !== 'running' && entry.status !== 'queued');
  });
}

export async function autoBuild({
  db, env = process.env, fetch: fetchImpl = globalThis.fetch, budget = 3,
  classify = null, now = () => new Date().toISOString()
} = {}) {
  const config = model3dConfig(env);
  if (!config) {
    return {
      ok: false, code: 'NO_KEY', error: NO_KEY_MESSAGE,
      note: 'Until then the website shows the photographs and says the 3D walkaround is not ready.',
      options: model3dOptions(env)
    };
  }
  const models = await readModels(db);
  const month = String(now()).slice(0, 7);

  // 1) Everything already in flight gets one free step.
  const inFlight = Object.entries(models).filter(([, entry]) => entry?.status === 'queued' || entry?.status === 'running');
  const advanced = [];
  for (const [ref, entry] of inFlight.slice(0, 4)) {
    const step = await advanceModel({ db, ref, env, fetch: fetchImpl, now });
    advanced.push({ ref, status: step.entry?.status || (step.ok ? 'unknown' : 'failed'), error: step.error || null });
  }

  // 2) New reconstructions, within the month's budget.
  const used = Object.entries(models).filter(([, entry]) => {
    if (!entry) return false;
    if (entry.status === 'failed') return false;
    return String(entry.created_at || entry.at || '').startsWith(month);
  }).length;
  const cap = Math.max(0, Number(
    env.MODEL3D_MONTHLY_CARS || env.MESHY_MONTHLY_CARS || config.monthlyCars || MONTHLY_CAR_BUDGET
  ));
  const remaining = Math.max(0, Math.min(Number(budget) || 0, cap - used));
  const started = [];
  const skipped = [];
  if (remaining > 0) {
    const waiting = await carsNeedingModels(db, models);
    for (const car of waiting.slice(0, remaining)) {
      let images = car.images.slice(0, 4);
      let views = null;
      if (classify) {
        // The four views that show the WHOLE car, chosen by looking at all of
        // them, not the first four the importer happened to list.
        const guessed = await classify(car.images).catch(() => null);
        if (guessed?.ok && guessed.views?.length) { images = guessed.views.slice(0, 4); views = guessed.slots || null; }
      }
      const step = await advanceModel({ db, ref: `car:${car.ref}`, images, views, env, fetch: fetchImpl, now });
      started.push({ ref: car.ref, label: car.label, ok: step.ok, status: step.entry?.status || null, error: step.error || null });
    }
  } else {
    skipped.push(`Monthly budget reached (${used}/${cap} cars) — it refills next month, or set MODEL3D_MONTHLY_CARS.`);
  }

  return {
    ok: true, provider: config.provider, month, used: used + started.length, cap,
    advanced, started, skipped,
    providerLabel: config.label, licence: config.licence,
    note: started.length
      ? `Started ${started.length} reconstruction${started.length === 1 ? '' : 's'} from the photographs of the whole car (${config.label}).`
      : (advanced.length
        ? 'Advanced the models already being built.'
        : (skipped[0] || 'Every published car already has a model.'))
  };
}
