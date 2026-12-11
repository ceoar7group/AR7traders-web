// Would this car's photographs put someone else's web address on our website?
//
// The owner's rule, stated twice and applied to the Chinese LHD source first:
// a listing whose photographs carry a watermark, a marketplace logo or a web
// address is NOT imported. 2026-11-25 extended it to the Japan stock desk after
// SBT Japan photographs turned out to have "www.sbtjapan.com" burned into the
// picture itself: the URL of an image says nothing about what is drawn inside
// it, so the old URL-shape check cannot see this.
//
// Two rungs, deliberately in this order:
//
//   1. KNOWN_MARKED_HOSTS — hosts that are known to burn their own address into
//      every photograph. Deterministic, free, and it runs even with no AI key.
//      A car on one of these hosts is rejected without a single byte downloaded.
//
//   2. The vision check — for every other host, ask the model that already reads
//      this catalogue's photographs (api/_photo-vision.js) whether any of the
//      first few pictures contains a watermark, logo or web address. Costs one
//      short call per car and is only spent when a key is configured; without a
//      key the verdict is "unchecked" and the caller decides.
//
// Nothing here guesses from a filename: "f.jpg" is the same on a clean car and a
// marked one.

export const WATERMARK_MODEL = 'gemini-2.5-flash';
export const WATERMARK_ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/models';
/** How many photographs of one car are inspected. A mark, if there is one, is
 *  on every frame — three is enough and keeps the call cheap. */
export const WATERMARK_MAX_PHOTOS = 3;

/** Hosts that stamp their own address onto every photograph they serve. */
export const KNOWN_MARKED_HOSTS = {
  'img.sbtjapan.com': 'SBT Japan prints "www.sbtjapan.com" across its photographs',
  'sbtjapan.com': 'SBT Japan prints "www.sbtjapan.com" across its photographs'
};

export function watermarkConfig(env = process.env) {
  const key = String(env.GEMINI_API_KEY || '').trim();
  if (!key) return null;
  return { key, model: String(env.GEMINI_WATERMARK_MODEL || WATERMARK_MODEL) };
}

/** The known-marked host a photo URL belongs to, or null. */
export function knownMarkedHost(url) {
  let host = '';
  try { host = new URL(String(url)).hostname.toLowerCase(); } catch { return null; }
  if (KNOWN_MARKED_HOSTS[host]) return { host, reason: KNOWN_MARKED_HOSTS[host] };
  // Subdomains of a marked host are marked too.
  for (const key of Object.keys(KNOWN_MARKED_HOSTS)) {
    if (host === key || host.endsWith('.' + key)) return { host: key, reason: KNOWN_MARKED_HOSTS[key] };
  }
  return null;
}

/** True when ANY of the photographs comes from a host known to mark them. */
export function markedPhotos(photos) {
  const hits = [];
  for (const url of photos || []) {
    const hit = knownMarkedHost(url);
    if (hit) hits.push({ url, ...hit });
  }
  return hits;
}

const INSTRUCTION = `You are checking used-vehicle listing photographs for AR7 Traders before they are published.
Look at each image and answer ONE question: does it contain any watermark, stamp, logo, website address, phone number or social handle burned into the picture itself?
Small dealer stickers on the number plate do not count. A translucent or solid web address across the image, an auction-house stamp, or a marketplace logo DOES count.

Return STRICT JSON only, no prose, in this shape:
{"watermarked": true|false, "evidence": "<the text you can read, or a short description; empty string when false>"}`;

function inlineFrom(fetchImpl, url, max = 3 * 1024 * 1024) {
  return Promise.resolve()
    .then(() => fetchImpl(url, { headers: { Accept: 'image/*' } }))
    .then(async response => {
      if (!response || !response.ok) return null;
      const buffer = Buffer.from(await response.arrayBuffer());
      if (!buffer.length || buffer.length > max) return null;
      const type = String(response.headers?.get?.('content-type') || 'image/jpeg').split(';')[0].trim();
      if (!/^image\//i.test(type)) return null;
      return { mime_type: type, data: buffer.toString('base64') };
    })
    .catch(() => null);
}

export function parseWatermarkAnswer(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const json = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const start = json.indexOf('{');
  const end = json.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(json.slice(start, end + 1));
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      watermarked: parsed.watermarked === true || String(parsed.watermarked).toLowerCase() === 'true',
      evidence: String(parsed.evidence || '').slice(0, 160)
    };
  } catch { return null; }
}

/**
 * Decide whether a car's photographs may be published.
 *
 * Returns `{ verdict, reason, marked, checked, host }` where verdict is one of
 *   'clean'       — every photograph passed
 *   'watermarked' — do not publish (known host, or the model saw a mark)
 *   'unchecked'   — nothing could be inspected (no key, images unreachable)
 * and `blocked` is the single flag callers should branch on when their policy is
 * "no marked photograph may ever be published".
 */
export async function checkPhotoWatermark({ photos = [], fetchImpl = globalThis.fetch, env = process.env, max = WATERMARK_MAX_PHOTOS } = {}) {
  const list = (photos || []).filter(u => typeof u === 'string' && /^https?:\/\//i.test(u));
  if (!list.length) {
    return { verdict: 'unchecked', blocked: false, reason: 'no photographs to inspect', marked: [], checked: 0, host: null };
  }

  // Rung 1 — known marked host, no download, no key, no doubt.
  const known = markedPhotos(list);
  if (known.length) {
    return {
      verdict: 'watermarked',
      blocked: true,
      reason: known[0].reason,
      evidence: known[0].reason,
      marked: known.map(k => k.url),
      checked: 0,
      host: known[0].host
    };
  }

  // Rung 2 — look at the pixels.
  const config = watermarkConfig(env);
  if (!config) {
    return {
      verdict: 'unchecked', blocked: false,
      reason: 'no vision key configured — photographs were not inspected for watermarks',
      marked: [], checked: 0, host: null
    };
  }

  const sample = list.slice(0, Math.max(1, Math.min(Number(max) || WATERMARK_MAX_PHOTOS, 6)));
  const parts = [{ text: INSTRUCTION }];
  const used = [];
  for (const url of sample) {
    const inline = await inlineFrom(fetchImpl, url);
    if (!inline) continue;
    parts.push({ inline_data: inline });
    used.push(url);
  }
  if (!used.length) {
    return {
      verdict: 'unchecked', blocked: false,
      reason: 'photographs could not be downloaded for inspection',
      marked: [], checked: 0, host: null
    };
  }

  const url = `${WATERMARK_ENDPOINT}/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.key)}`;
  let answer = null;
  try {
    const response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { temperature: 0, maxOutputTokens: 200, responseMimeType: 'application/json' }
      })
    });
    if (response?.ok) {
      const data = await response.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).map(p => p?.text || '').join('');
      answer = parseWatermarkAnswer(text);
    }
  } catch { answer = null; }

  if (!answer) {
    return {
      verdict: 'unchecked', blocked: false,
      reason: 'the watermark check could not be completed',
      marked: [], checked: used.length, host: null
    };
  }
  if (answer.watermarked) {
    return {
      verdict: 'watermarked', blocked: true,
      reason: 'a photograph carries a watermark or web address' + (answer.evidence ? ` ("${answer.evidence}")` : ''),
      evidence: answer.evidence,
      marked: used,
      checked: used.length,
      host: null
    };
  }
  return { verdict: 'clean', blocked: false, reason: 'photographs inspected — no watermark found', marked: [], checked: used.length, host: null };
}

export default { checkPhotoWatermark, knownMarkedHost, markedPhotos, watermarkConfig, KNOWN_MARKED_HOSTS };
