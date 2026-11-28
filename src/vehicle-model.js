// Which listings have a real 3D model, read the same way in the browser.
//
// 2026-11-28. api/_model3d.js writes `site_settings.stock_models` — a map of
// "car:<stock ref>" to {status, glb, …}. Only a finished model is ever shown,
// and only that model's public URL leaves the server: task ids, provider keys
// and failures stay in the CRM.

/** Parse the setting whether it arrives as JSON text or as an object. */
export function parseStockModels(value) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value || '{}') : value;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

/** The public model for one stock reference, or null. */
export function publicModelFor(settings, ref, kind = 'car') {
  if (!ref) return null;
  const models = parseStockModels(settings?.stock_models);
  const entry = models[`${kind}:${ref}`];
  if (!entry || entry.status !== 'ready' || !entry.glb) return null;
  return { glb: entry.glb, at: entry.at || null };
}

/** Parse `site_settings.stock_interiors` the same way on both sides. */
export function parseStockInteriors(value) {
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value || '{}') : value;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

/**
 * The cabin photographs the CRM recorded for one car, or null.
 * 2026-11-28: the exterior reconstruction has no dashboard, so "sit inside the
 * car" is built from the car's own interior photographs. Only real URLs leave
 * this function — a data: blob would be megabytes of base64 per page load.
 */
export function publicInteriorFor(settings, ref, kind = 'car') {
  if (!ref) return null;
  const interiors = parseStockInteriors(settings?.stock_interiors);
  const entry = interiors[`${kind}:${ref}`];
  if (!entry) return null;
  const good = value => {
    const src = typeof value === 'string' ? value.trim() : '';
    if (!src || /^(data|blob):/i.test(src)) return '';
    return /^https?:\/\//i.test(src) || src.startsWith('/') ? src : '';
  };
  const photos = (Array.isArray(entry.photos) ? entry.photos : []).map(good).filter(Boolean).slice(0, 9);
  const panorama = good(entry.panorama) || null;
  if (!photos.length && !panorama) return null;
  return { photos: [...new Set(panorama ? [panorama, ...photos] : photos)], panorama, at: entry.at || null };
}
