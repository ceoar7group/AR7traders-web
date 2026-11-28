// Real depth from a photograph — the "walkaround" that needs no service, no key
// and no CRM work.
//
// 2026-11-28, third pass. The owner, after the cabin work: "i want the customers
// to have a realistic experience of the car like they can take tour of the
// realistically or a walkaround like in virtual reality style. not just the 360
// pics rotation and i want you to do it from available pics, is till cant see
// that".
//
// The honest answer to "3D from the pictures we already have": every photograph
// carries depth, and a monocular depth model can read it. That model runs **in
// the visitor's browser** (transformers.js + Depth Anything, both free and open),
// so there is nothing to buy, no key to add, no upload, and no per-car cost. The
// photograph becomes a displaced 3D surface, and moving the camera around it
// gives real parallax — the car stands out of the picture instead of being a
// flat card you spin.
//
// Pure helpers; the three.js side lives in src/depth-view.jsx, and the numbers
// here are pinned by scripts/depth.test.mjs.
//
// The limits are deliberate and stated to the buyer: a photograph only holds one
// viewpoint's worth of truth, so the camera may move a little, not all the way
// around. What is behind the car was never photographed and is never invented.

/** The free, open engine. Loaded from a CDN at runtime, only when a buyer asks
 *  for the depth view: it is ~1 MB of JavaScript plus a model, and nothing else
 *  on the site should pay for it. */
export const DEPTH_ENGINE_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.5/dist/transformers.min.js';

/** Depth Anything v2 (small) first — it is the best small model for cars — and
 *  the older v1 small as the fallback, because a model id can move. */
export const DEPTH_MODELS = [
  'onnx-community/depth-anything-v2-small',
  'Xenova/depth-anything-small-hf'
];

/** How far the camera may travel around one photograph. A single photograph
 *  supports about ±22° of yaw and ±14° of pitch before the missing sides show. */
export const YAW_LIMIT = 0.38;
export const PITCH_LIMIT = 0.24;

export const ZOOM_MIN = 1.15;
export const ZOOM_MAX = 2.8;

const clamp = (value, min, max) => Math.max(min, Math.min(max, Number.isFinite(Number(value)) ? Number(value) : min));

/**
 * Keep the camera inside what the photograph can actually support.
 * `zoom` is distance from the car: 1 is the whole frame, 2.8 is close enough to
 * read a headlight.
 */
export function clampView({ yaw = 0, pitch = 0.06, zoom = 1.5 } = {}) {
  const safeZoom = clamp(zoom, ZOOM_MIN, ZOOM_MAX);
  // The closer you are, the less you may swing: at 2.8× the edges of the
  // photograph are already at the edge of the frame.
  const shrink = 1 - (safeZoom - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN) * 0.45;
  return {
    yaw: clamp(yaw, -YAW_LIMIT * shrink, YAW_LIMIT * shrink),
    pitch: clamp(pitch, -PITCH_LIMIT * shrink, PITCH_LIMIT * shrink),
    zoom: safeZoom
  };
}

/** How much of the estimated depth becomes real geometry, in plane widths. */
export function displacementFor(zoom) {
  const z = clamp(zoom, ZOOM_MIN, ZOOM_MAX);
  // Flatter as you move closer, so a headlight does not become a mountain.
  return 0.42 - ((z - ZOOM_MIN) / (ZOOM_MAX - ZOOM_MIN)) * 0.18;
}

/** The photograph the depth view opens on: the listing's own cover shot. */
export function depthPhoto(images = []) {
  const list = (Array.isArray(images) ? images : [])
    .map(entry => (typeof entry === 'string' ? entry.trim() : (entry && typeof entry === 'object' ? entry.src : '')))
    .filter(Boolean);
  return list[0] || '';
}

/** What the buyer is told, in one line, before anything loads. */
export function depthIntro() {
  return 'Turn this photograph into a 3D scene in your browser — real depth, no service, nothing uploaded.';
}

/** The caption under the scene. It must not claim a photograph is a model. */
export function depthLabel({ engines = 'wasm' } = {}) {
  const how = engines === 'webgpu' ? 'on this device' : 'on this device’s CPU';
  return `Depth reconstructed ${how} from this car’s own photograph. Move to look around it — what was never photographed is never invented.`;
}

/** A rough download size for the first use, because it is the buyer's data. */
export function depthCostNote() {
  return 'First use downloads about 30 MB of free, open-source model — once, then it is cached on this device.';
}

/** Transformer.js's RawImage → a canvas we can hand to three.js, defensively:
 *  older versions expose toCanvas(), newer ones hold the data directly. */
export function depthCanvas(raw, width = 518, height = 518) {
  if (!raw) return null;
  if (typeof raw.toCanvas === 'function') return raw.toCanvas();
  const data = raw.data || raw;
  if (!data || typeof data.length !== 'number') return null;
  if (typeof document === 'undefined') return null;
  const channels = raw.channels || 1;
  const w = raw.width || width;
  const h = raw.height || height;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const image = ctx.createImageData(w, h);
  for (let i = 0; i < w * h; i++) {
    const value = data[i * channels] ?? 0;
    image.data[i * 4] = value;
    image.data[i * 4 + 1] = value;
    image.data[i * 4 + 2] = value;
    image.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
