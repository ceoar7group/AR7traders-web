// Which of a listing's photographs show what — decided by looking at them.
//
// 2026-11-29 (owner, on the first attempt: "its very bad, its not combining all
// images to build a complete car 3d walkaround"). The reconstruction service
// takes at most four photographs, so which four matter enormously: front, rear
// and both sides give it a car; four shots of the front bumper give it a bumper.
// The listing has 25 photographs and nobody at the desk is going to sort them by
// hand for every car that arrives from Japan.
//
// Gemini reads the photographs and answers with indices. The key is already in
// the project (it runs the article desk), the free tier covers this easily, and
// a car costs one short call. Nothing here is guessed from a file name: the
// listing photographs are named "0707521A30260814W00201.jpg", which says nothing.
//
// Used for two things, both of which the public site needs:
//   • the four views handed to the 3D reconstruction (the whole car);
//   • which photographs are the cabin, so "Sit inside" appears on its own.
//
// `fetch` and the environment are injected, so the suite drives every branch
// without a network (scripts/vision.test.mjs).

export const VISION_MODEL = 'gemini-2.5-flash';
export const VISION_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
/** Photographs sent in one call. More than this and the request gets expensive
 *  for no gain: the four views and the cabin are found in the first handful. */
export const VISION_MAX_PHOTOS = 10;
export const MODEL_VIEW_LIMIT = 4;

export function visionConfig(env = process.env) {
  const key = String(env.GEMINI_API_KEY || '').trim();
  if (!key) return null;
  return { key, model: String(env.GEMINI_VISION_MODEL || VISION_MODEL) };
}

const INSTRUCTION = `You are sorting the photographs of ONE used car for a 3D reconstruction service.
Each image is introduced by its index, starting at 0.

Return STRICT JSON only, no prose, in this shape:
{
  "front": <index or null>,        // straight-on front of the whole car
  "rear": <index or null>,         // straight-on rear of the whole car
  "left": <index or null>,         // the car's left side, whole car in frame
  "right": <index or null>,        // the car's right side, whole car in frame
  "frontQuarter": <index or null>, // three-quarter front view
  "rearQuarter": <index or null>,  // three-quarter rear view
  "cabin": [<indices>],            // photographs taken INSIDE the car
  "cabinPanorama": <index or null>,// a 360-degree interior panorama, if one exists
  "interiorDetail": [<indices>]    // close-ups of dash, wheel, odometer, seats
}

Rules:
- Only use indices that appear in the request. Never invent one.
- "left"/"right" mean the side of the CAR as its driver would say it.
- Exclude engine bays, documents, auction sheets, people, and duplicates.
- Use null (or [] ) when no photograph fits.
`;

/** Read the bytes of a photograph server-side. The browser proxy is for the
 *  browser; the vision call is server to server. */
async function fetchInline(fetchImpl, url, max = 4 * 1024 * 1024) {
  try {
    const response = await fetchImpl(url, { headers: { Accept: 'image/*' } });
    if (!response.ok) return null;
    const buffer = Buffer.from(await response.arrayBuffer());
    if (!buffer.length || buffer.length > max) return null;
    const type = String(response.headers?.get?.('content-type') || 'image/jpeg').split(';')[0].trim();
    if (!/^image\//i.test(type)) return null;
    return { mimeType: type, data: buffer.toString('base64') };
  } catch { return null; }
}

export function parseVisionAnswer(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  // Models sometimes wrap JSON in a fence, however firmly they are asked not to.
  const json = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try {
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    const start = json.indexOf('{');
    const end = json.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try { return JSON.parse(json.slice(start, end + 1)); } catch { return null; }
  }
}

/** Indices the model said, cleaned: in range, integers, no repeats. */
export function cleanIndices(value, count, limit = Infinity) {
  const list = Array.isArray(value) ? value : (value == null ? [] : [value]);
  const out = [];
  for (const item of list) {
    const n = Number(item);
    if (!Number.isInteger(n) || n < 0 || n >= count) continue;
    if (out.includes(n)) continue;
    out.push(n);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * The four views for the reconstruction, in the order the service reads best:
 * front, rear, left, right — falling back to the three-quarters when a straight
 * side or end was never photographed.
 */
function pickViews(answer, photos) {
  const count = photos.length;
  if (!answer) return [];
  const order = ['front', 'rear', 'left', 'right', 'frontQuarter', 'rearQuarter'];
  const picked = [];
  for (const key of order) {
    const [index] = cleanIndices(answer[key], count);
    if (index != null && !picked.some(p => p.index === index)) picked.push({ index, slot: key });
    if (picked.length >= MODEL_VIEW_LIMIT) break;
  }
  // Fewer than four angles: add whatever else is not a cabin shot, so the
  // service always gets the most it can of the car.
  if (picked.length < MODEL_VIEW_LIMIT) {
    const cabin = new Set([
      ...cleanIndices(answer.cabin, count),
      ...cleanIndices(answer.interiorDetail, count),
      ...cleanIndices(answer.cabinPanorama, count)
    ]);
    for (let i = 0; i < count && picked.length < MODEL_VIEW_LIMIT; i++) {
      if (!picked.some(p => p.index === i) && !cabin.has(i)) picked.push({ index: i, slot: 'photo' });
    }
  }
  return picked;
}

export function modelViews(answer, photos) {
  return pickViews(answer, photos).map(p => photos[p.index]).filter(Boolean);
}

/**
 * The same four photographs, but each labelled with what it shows. A provider
 * that wants named views (Tripo reads front/left/back/right and will not guess
 * which is which) can then be fed them properly instead of by position.
 */
export function modelSlots(answer, photos) {
  return pickViews(answer, photos)
    .map(p => ({ slot: p.slot, url: photos[p.index] }))
    .filter(view => view.url);
}

/** The cabin set from the same answer. Photographs, and a panorama if there is one. */
export function cabinSet(answer, photos) {
  const count = photos.length;
  if (!answer) return { photos: [], panorama: null };
  const panoramaIndex = cleanIndices(answer.cabinPanorama, count)[0];
  const photosPicked = [
    ...cleanIndices(answer.cabin, count),
    ...cleanIndices(answer.interiorDetail, count),
    ...(panoramaIndex != null ? [panoramaIndex] : [])
  ].filter((value, index, all) => all.indexOf(value) === index);
  return {
    photos: photosPicked.map(i => photos[i]).filter(Boolean),
    panorama: panoramaIndex != null ? photos[panoramaIndex] || null : null
  };
}

/**
 * One call: hand the model up to ten photographs of one car, get back which is
 * which. Returns a result object; it never throws, because a listing must not
 * break because a photograph could not be classified.
 */
export async function classifyCarPhotos({ photos = [], env = process.env, fetch: fetchImpl = globalThis.fetch } = {}) {
  const config = visionConfig(env);
  if (!config) return { ok: false, code: 'NO_KEY', error: 'GEMINI_API_KEY is not set, so photographs cannot be sorted for the 3D build.' };
  const list = (Array.isArray(photos) ? photos : [])
    .map(src => String(src || '').trim())
    .filter(src => /^https?:\/\//i.test(src))
    .slice(0, VISION_MAX_PHOTOS);
  if (!list.length) return { ok: false, code: 'NO_IMAGES', error: 'No photographs on a public URL to classify.' };

  const parts = [{ text: INSTRUCTION }];
  const used = [];
  for (let i = 0; i < list.length; i++) {
    const inline = await fetchInline(fetchImpl, list[i]);
    if (!inline) continue;
    parts.push({ text: `Image ${used.length}:` });
    parts.push({ inline_data: inline });
    used.push(list[i]);
  }
  if (!used.length) return { ok: false, code: 'NO_IMAGES', error: 'None of the photographs could be downloaded for classification.' };

  const url = `${VISION_ENDPOINT}/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.key)}`;
  let response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json' }
      })
    });
  } catch (error) {
    return { ok: false, code: 'NETWORK', error: `The photograph reader could not be reached (${error?.message || 'network error'}).` };
  }
  const status = Number(response?.status) || 0;
  if (!response?.ok) {
    const honest = status === 429
      ? 'The photograph reader is rate-limited right now. Try again in a minute.'
      : status === 401 || status === 403
        ? 'GEMINI_API_KEY was rejected — check it in Vercel → Settings → Environment Variables.'
        : `The photograph reader returned ${status || 'no status'}.`;
    return { ok: false, code: `HTTP_${status}`, error: honest };
  }
  let body = null;
  try { body = await response.json(); } catch { body = null; }
  const text = (body?.candidates?.[0]?.content?.parts || []).map(part => part?.text || '').join('');
  const answer = parseVisionAnswer(text);
  if (!answer) return { ok: false, code: 'PARSE', error: 'The photograph reader did not return usable JSON.' };

  return {
    ok: true,
    engine: 'gemini',
    model: config.model,
    photos: used,
    views: modelViews(answer, used),
    slots: modelSlots(answer, used),
    cabin: cabinSet(answer, used),
    answer
  };
}
