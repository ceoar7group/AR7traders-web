// The cabin helpers behind "sit inside the car" (src/vehicle-cockpit.jsx).
//
// 2026-11-28. The owner asked for the whole experience, not a slideshow:
// "he can rotate tilt or even sit inside the car and view like he is sitting
// himself in real like a realistic car experience on web".
//
// The rule that makes that honest: a cabin is shown only from THAT car's own
// interior photographs. Nothing here invents a dashboard, and a listing with no
// interior photographs is told so plainly (and the CRM is asked for them)
// instead of being given a generic cabin.
//
// Pure functions only — no DOM, no three.js — so the sampling rule, the panel
// layout and the wording can be unit-tested (scripts/cockpit.test.mjs).

/** How many cabin photographs a single car may publish. Nine curved panels
 *  already wrap a full circle at a comfortable width; more is download weight. */
export const MAX_CABIN_PHOTOS = 9;

/** Photographs that are, by their own file name or alt text, the cabin.
 *  Deliberately literal: a false positive puts an exterior shot inside the
 *  car, which looks broken, so only unambiguous words count. */
const INTERIOR_WORDS = [
  'interior', 'cabin', 'cockpit', 'dashboard', 'dash', 'instrument',
  'steering', 'steeringwheel', 'odometer', 'speedometer', 'console',
  'seat', 'seats', 'upholstery', 'headliner', 'doorcard', 'doortrim',
  'rear-seat', 'backseat', 'shiftknob', 'gear-lever', 'gearlever'
];

/** These words mean the photograph was taken OUTSIDE, whatever else the name
 *  says — "rear-seats-exterior" is not evidence of a cabin. Weak position words
 *  ("front", "side") are deliberately absent: "front seats" is the cabin. */
const EXTERIOR_WORDS = [
  'exterior', 'rear-view', 'rearview', 'wheel-arch', 'grille', 'headlight',
  'taillight', 'tail-light', 'bumper', 'engine-bay', 'undercarriage'
];

const text = value => (typeof value === 'string' ? value : '');

/** Everything we know about a photo as one lower-cased haystack. */
function haystack(src, alt = '') {
  const clean = text(src).split('?')[0];
  const file = clean.slice(clean.lastIndexOf('/') + 1);
  return `${file} ${text(alt)}`.toLowerCase().replace(/[_+]/g, '-');
}

/**
 * Does this photograph show the cabin? Judged from the file name and the alt
 * text only — never from the order of the gallery, because "photo 4" is not a
 * fact about what is in the picture.
 */
export function looksInterior(src, alt = '') {
  const hay = haystack(src, alt);
  if (!hay.trim()) return false;
  const hitsInterior = INTERIOR_WORDS.some(word => hay.includes(word));
  if (!hitsInterior) return false;
  // "front seats" is the cabin; "front bumper" is not, and a name that says
  // "…-rear-seats-exterior" is not evidence of anything — skip it.
  if (EXTERIOR_WORDS.some(word => hay.includes(word))) return false;
  return true;
}

/**
 * Is this image a 360°/equirectangular cabin panorama — the one thing that
 * gives a genuine "I am sitting in it and looking around" view?
 *
 * Judged by any of: the name says so, or the pixel size is a 2:1
 * equirectangular frame (with a tolerance for phone panoramas that are not
 * exactly 2:1).
 */
export function isPanorama({ src, alt = '', width = 0, height = 0 } = {}) {
  const hay = haystack(src, alt);
  if (/panorama|equirect|photo-sphere|photosphere|360x180|pano-/.test(hay)) return true;
  const w = Number(width) || 0;
  const h = Number(height) || 0;
  if (w > 0 && h > 0) {
    const ratio = w / h;
    // A phone panorama is wide but rarely the full 2:1 sphere; a stitched
    // sphere is 2:1. Anything from 1.85 up is a panorama worth trusting.
    if (ratio >= 1.85 && w >= 1500) return true;
  }
  return false;
}

/** Keep only URLs a browser can actually load from our own delivery. */
export function usablePhoto(value) {
  if (typeof value !== 'string') return '';
  const src = value.trim();
  if (!src) return '';
  // data: URLs are megabytes inside a settings row; blob: URLs die with a tab.
  if (/^(data|blob):/i.test(src)) return '';
  if (/^https?:\/\//i.test(src)) return src;
  if (src.startsWith('/')) return src;
  return '';
}

/**
 * The cabin photograph set for one listing, from the CRM's explicit tags first
 * and the photographs' own names second. Tags always win: a human looked.
 *
 * @param {object} opts
 * @param {string[]} opts.images   every photograph on the listing, in order
 * @param {object}   [opts.tagged] what the CRM stored (?model3d=interior)
 * @returns {{photos: string[], panorama: string|null, tagged: boolean}}
 */
export function cabinFor({ images = [], tagged = null } = {}) {
  const all = (Array.isArray(images) ? images : [])
    .map(entry => usablePhoto(typeof entry === 'object' && entry ? entry.src : entry))
    .filter(Boolean);

  const taggedPhotos = (tagged && Array.isArray(tagged.photos) ? tagged.photos : [])
    .map(usablePhoto)
    .filter(Boolean);
  const taggedPanorama = tagged ? usablePhoto(tagged.panorama) : '';

  if (taggedPanorama) {
    return { photos: dedupe([taggedPanorama, ...taggedPhotos]).slice(0, MAX_CABIN_PHOTOS), panorama: taggedPanorama, tagged: true };
  }
  if (taggedPhotos.length) {
    return { photos: dedupe(taggedPhotos).slice(0, MAX_CABIN_PHOTOS), panorama: null, tagged: true };
  }
  // No tags: fall back to the photographs' own names. This is how the listings
  // that already carry "…-interior-02.webp" get a cabin without any CRM work.
  const found = all.filter(src => looksInterior(src));
  return { photos: dedupe(found).slice(0, MAX_CABIN_PHOTOS), panorama: null, tagged: false };
}

function dedupe(list) {
  return [...new Set(list)];
}

/**
 * Where each cabin photograph sits around the seated viewer.
 * yaw 0 = straight ahead (the windscreen). Positive yaw turns right.
 * The first photograph is the dash/centre console — the one every listing
 * shoots first — so it goes ahead; the rest are spread evenly around.
 */
export function panelLayout(count) {
  const n = Math.max(0, Math.min(MAX_CABIN_PHOTOS, Number(count) || 0));
  if (!n) return [];
  const span = 360 / n;
  const width = Math.max(48, Math.min(140, span * 1.15));
  return Array.from({ length: n }, (_, i) => ({
    index: i,
    yaw: (i * 360) / n,
    width,
    height: Math.min(112, Math.max(58, width * 0.8)),
    label: compassLabel((i * 360) / n)
  }));
}

/** A plain word for a yaw, so the "look at…" buttons say something real. */
export function compassLabel(yaw) {
  const a = ((Number(yaw) || 0) % 360 + 360) % 360;
  if (a < 30 || a >= 330) return 'Ahead — dash and wheel';
  if (a < 75) return 'Front right';
  if (a < 120) return 'Passenger side' /* right in RHD, left in LHD — see seatFor */;
  if (a < 160) return 'Rear right';
  if (a < 200) return 'Behind — rear seats';
  if (a < 240) return 'Rear left';
  if (a < 285) return 'Driver side';
  return 'Front left';
}

/**
 * Which side the wheel is on. Japan, the UK, Australia and much of the import
 * trade are right-hand drive; getting this wrong under a listing is the sort of
 * detail a buyer notices, so it is read from the listing and never guessed.
 */
export function seatFor(steering) {
  const s = String(steering || '').toUpperCase();
  if (s.startsWith('R')) return { side: 'right', label: 'Right-hand drive' };
  if (s.startsWith('L')) return { side: 'left', label: 'Left-hand drive' };
  return { side: null, label: 'Steering side not recorded' };
}

/** Looking up and down stops short of straight up/down: past that the view
 *  and the horizon both go strange, and the photographs have no ceiling. */
export const PITCH_LIMIT = Math.PI * 0.46; // ~83°

export function clampPitch(rad) {
  const value = Number(rad);
  if (!Number.isFinite(value)) return 0;
  return Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, value));
}

export function wrapYaw(rad) {
  const value = Number(rad);
  if (!Number.isFinite(value)) return 0;
  const tau = Math.PI * 2;
  return ((value % tau) + tau) % tau;
}

/** Field of view for the seated view: 72° looks like a person in a car seat;
 *  zooming in to 38° is "lean forward and read the odometer". */
export const FOV_SEATED = 72;
export const FOV_MIN = 38;
export const FOV_MAX = 88;

export function clampFov(deg) {
  const value = Number(deg);
  if (!Number.isFinite(value)) return FOV_SEATED;
  return Math.max(FOV_MIN, Math.min(FOV_MAX, value));
}

/**
 * The one sentence under the cabin view. It must never imply a panorama when
 * the buyer is looking at nine separate photographs arranged in a circle.
 */
export function cabinLabel({ panorama = null, count = 0, tagged = false } = {}) {
  if (panorama) {
    return 'Full 360° cabin panorama photographed inside this car — drag, or tilt your phone, to look around.';
  }
  if (!count) {
    return 'No cabin photographs on file for this car yet — ask our team and we will photograph the interior.';
  }
  const basis = tagged ? 'the cabin photographs on file' : 'this car’s photographs';
  return count === 1
    ? `One cabin photograph from ${basis} — ask us for a full 360° interior set before you bid.`
    : `Seated view assembled from ${count} cabin photographs of ${basis}, placed around the driver’s seat. The photographs are the record.`;
}

/** Short chip wording for a panel: "Ahead", "Right", "Behind"… */
export function shortLabel(yaw) {
  const a = ((Number(yaw) || 0) % 360 + 360) % 360;
  if (a < 30 || a >= 330) return 'Ahead';
  if (a < 75) return 'Front right';
  if (a < 120) return 'Right';
  if (a < 160) return 'Rear right';
  if (a < 200) return 'Behind';
  if (a < 240) return 'Rear left';
  if (a < 285) return 'Left';
  return 'Front left';
}
