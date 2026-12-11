// Watermark gate tests — the owner's rule that no photograph carrying someone
// else's address may reach the website, applied to the Japan stock desk.
//
// Why it exists: SBT Japan burns "www.sbtjapan.com" into every photograph it
// serves. The image URL looks exactly like a clean one, so no URL-shape check
// could ever catch it — the mark is inside the pixels. Two rungs are tested:
// the deterministic known-host rule (works with no key at all) and the vision
// check for everything else (injected fetch, no network).
import {
  KNOWN_MARKED_HOSTS, WATERMARK_MAX_PHOTOS, watermarkConfig, knownMarkedHost,
  markedPhotos, parseWatermarkAnswer, checkPhotoWatermark
} from '../api/_photo-watermark.js';

let pass = 0, fail = 0;
function ok(cond, name) {
  if (cond) { pass++; return; }
  fail++;
  console.error('FAIL: ' + name);
}

// ---- 1. known marked hosts ------------------------------------------------
ok(knownMarkedHost('https://img.sbtjapan.com/img/carphoto/AY5871/normal/f.jpg')?.host === 'img.sbtjapan.com',
  'an SBT photograph is recognised as coming from a marked host');
ok(knownMarkedHost('https://www.sbtjapan.com/used-cars/toyota/vitz/AY5871')?.host === 'sbtjapan.com',
  'the site host itself is marked too');
ok(knownMarkedHost('https://cdn.ar7traders.com/lhd/a.webp') === null, 'an AR7 photo is not flagged');
ok(knownMarkedHost('not a url') === null, 'garbage is not a marked host');
ok(/www\.sbtjapan\.com/.test(KNOWN_MARKED_HOSTS['img.sbtjapan.com']),
  'the reason names the address the owner saw on the photograph');

const marked = markedPhotos([
  'https://cdn.ar7traders.com/lhd/clean.jpg',
  'https://img.sbtjapan.com/img/carphoto/AY5871/normal/f.jpg'
]);
ok(marked.length === 1 && marked[0].host === 'img.sbtjapan.com', 'only the marked photo is reported');

// ---- 2. the decision, with no key at all ---------------------------------
const calls = [];
const fakeFetch = (body = '', status = 200) => async (url) => {
  calls.push(String(url));
  return { ok: status < 400, status, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => Buffer.from(body || 'img') };
};

{
  calls.length = 0;
  const out = await checkPhotoWatermark({
    photos: ['https://img.sbtjapan.com/img/carphoto/AY5871/normal/f.jpg'],
    fetchImpl: fakeFetch(),
    env: {}
  });
  ok(out.verdict === 'watermarked' && out.blocked === true, 'an SBT car is blocked before any download');
  ok(calls.length === 0, 'nothing is downloaded to decide a known-marked host (no cost, no key)');
}

{
  const out = await checkPhotoWatermark({
    photos: ['https://cdn.example.com/car.jpg'],
    fetchImpl: fakeFetch(),
    env: {}
  });
  ok(out.verdict === 'unchecked' && out.blocked === false, 'without a key an unknown host is unchecked, not silently passed');
  ok(/no vision key/.test(out.reason), 'and says why it was not inspected');
}

{
  const out = await checkPhotoWatermark({ photos: [], fetchImpl: fakeFetch(), env: {} });
  ok(out.verdict === 'unchecked' && out.blocked === false, 'no photographs means nothing to block on');
}

// ---- 3. the vision rung, with a key -------------------------------------
const answer = obj => JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });

ok(watermarkConfig({ GEMINI_API_KEY: 'k' })?.key === 'k', 'a key configures the vision rung');
ok(watermarkConfig({}) === null, 'no key disables it');

ok(parseWatermarkAnswer('```json\n{"watermarked":true,"evidence":"WWW.SBTJAPAN.COM"}\n```')?.watermarked === true,
  'a fenced JSON answer is still understood');
ok(parseWatermarkAnswer('{"watermarked":false,"evidence":""}')?.watermarked === false, 'a clean answer parses');
ok(parseWatermarkAnswer('I think it looks fine') === null, 'prose is not an answer');

{
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes('generativelanguage')) {
      return { ok: true, status: 200, json: async () => JSON.parse(answer({ watermarked: true, evidence: 'WWW.DEALER.EXAMPLE' })) };
    }
    return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => Buffer.from('img') };
  };
  const out = await checkPhotoWatermark({
    photos: ['https://photos.example.com/a.jpg', 'https://photos.example.com/b.jpg'],
    fetchImpl, env: { GEMINI_API_KEY: 'k' }
  });
  ok(out.verdict === 'watermarked' && out.blocked === true, 'a mark seen by the model blocks the car');
  ok(/WWW\.DEALER\.EXAMPLE/.test(out.reason), 'the evidence reaches the desk report');
  ok(out.checked === 2, 'both photographs were inspected (got ' + out.checked + ')');
}

{
  const fetchImpl = async (url) => {
    if (String(url).includes('generativelanguage')) {
      return { ok: true, status: 200, json: async () => JSON.parse(answer({ watermarked: false, evidence: '' })) };
    }
    return { ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => Buffer.from('img') };
  };
  const photos = Array.from({ length: 9 }, (_, i) => `https://photos.example.com/${i}.jpg`);
  const out = await checkPhotoWatermark({ photos, fetchImpl, env: { GEMINI_API_KEY: 'k' } });
  ok(out.verdict === 'clean' && out.blocked === false, 'a clean car passes');
  ok(out.checked === WATERMARK_MAX_PHOTOS, 'only a sample is inspected, so a 40-photo car stays cheap (got ' + out.checked + ')');
}

{
  const out = await checkPhotoWatermark({
    photos: ['https://photos.example.com/a.jpg'],
    fetchImpl: async () => ({ ok: false, status: 500, headers: { get: () => 'image/jpeg' } }),
    env: { GEMINI_API_KEY: 'k' }
  });
  ok(out.verdict === 'unchecked' && out.blocked === false, 'an unreachable photograph is unchecked, never a false "clean"');
}

{
  const out = await checkPhotoWatermark({
    photos: ['https://photos.example.com/a.jpg'],
    fetchImpl: async () => ({ ok: true, status: 200, headers: { get: () => 'image/jpeg' }, arrayBuffer: async () => Buffer.from('i') }),
    env: { GEMINI_API_KEY: 'k' }
  });
  ok(out.verdict === 'unchecked', 'a model answer that is not JSON leaves the car unchecked');
}

console.log(`\nphoto-watermark: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
