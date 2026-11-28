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
