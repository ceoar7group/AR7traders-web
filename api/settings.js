import {requireUser,adminClient,send} from './_supabase.js';
import {requirePerm,log} from './_perm.js';
import {validateStockDiscounts} from '../src/stock-discounts.js';

// Site settings API.
//
// GET  (no auth)    → PUBLIC allowlist only: the contact fields the website
//                     renders and the exchange-rate block the currency picker
//                     reads. Nothing else — operational settings (importer
//                     tuning, run timestamps, internal defaults) must never be
//                     readable anonymously.
// GET  (Bearer)     → full settings, for signed-in staff (the CRM forms).
//                     Authenticated responses are private and never cached.
// PATCH (Bearer)    → admin-checked settings.write + key/value validation.
//
// `injected` ({db, getUser}) is a test hook; Vercel always calls (req, res).

// Exactly what an anonymous visitor may read. Keep in sync with the CRM's
// public "Website settings" fields and src/site-settings.js FALLBACK.
const PUBLIC_KEYS = [
  'contact_email', 'contact_phone', 'contact_address',
  'whatsapp_number', 'whatsapp_message', 'enquiry_inbox',
  // 2026-11-28: the public site needs to know which listings have a real 3D
  // model (a .glb URL in our own storage). Only finished models are published
  // by api/_model3d.js — status and task ids never reach this payload.
  'stock_models',
  // 2026-11-28: which photographs of each car are the CABIN ("sit inside the
  // car"). Public because the detail page needs them; written only by
  // api/_model3d.js → writeInterior, so an exterior shot can never be moved
  // inside a customer's cabin by a settings PATCH.
  'stock_interiors',
  'exchange_rates', 'exchange_rates_updated',
  // The live campaign, as a JSON string published from the staff-only SEO desk
  // (or by the existing campaign automation). Public on purpose:
  // it is the banner every visitor sees. Shape and bounds are validated below,
  // so this key can only ever hold a promotion — never arbitrary content.
  'promo',
  // Individual, public stock prices. Each entry is keyed by car:REF or
  // machine:REF; there is deliberately no catalogue-wide price discount.
  'stock_discounts'
];

// Every key the CRM or the importer may write. Unknown keys are rejected so
// the table cannot be used as an arbitrary storage channel.
const WRITABLE_KEYS = new Set([
  // stock_models is public-readable but NOT hand-writable: every entry is
  // written by api/_model3d.js after the provider returned a real .glb, so a
  // PATCH cannot point the site at a model that does not exist.
  ...PUBLIC_KEYS.filter(k => k !== 'exchange_rates_updated' && k !== 'stock_models' && k !== 'stock_interiors'),
  'base_currency', 'default_customer_currency', 'exchange_rates_updated',
  'promo', 'stock_discounts',
  'goonet_search_url', 'goonet_min_photos', 'goonet_min_year',
  'goonet_max_new_per_run', 'goonet_max_delist_per_run',
  'goonet_weekly_delist_limit', 'goonet_weekly_promote_limit',
  'goonet_jpy_usd_rate', 'goonet_bookmark_page', 'goonet_auto_promote',
  'goonet_sort_order', 'goonet_max_price_jpy', 'goonet_min_price_jpy',
  // Search band + value pass (2026-11-25): the band chooses WHICH price shelf
  // is crawled (so low → high really is cheap cars), the value pass decides
  // which of those cheap cars are good buys. Both are owner-tunable.
<<<<<<< HEAD
  'goonet_search_band', 'goonet_deal_scout', 'goonet_source', 'goonet_watermark_gate',
=======
  'goonet_search_band', 'goonet_deal_scout',
>>>>>>> origin/main
  // Per-run promotion (2026-11-03): where a passing import is copied the
  // moment it lands ('listings' | 'vehicles' | 'both') and how many fresh
  // rows one run may promote. The stuck-bookmark auto-reset stays opt-in.
  'goonet_auto_promote_target', 'goonet_max_promote_per_run',
  'goonet_auto_reset_bookmark',
  'goonet_last_run_at', 'goonet_last_weekly_delist', 'goonet_last_weekly_promote',
  // The machinery importer's rules (2026-10-08). They were already readable
  // through machinerySettings() but not WRITABLE here, so the CRM's "Make
  // default" for the per-run batch had nowhere legal to land. Bounds below
  // mirror api/_machinery.js: the batch may lower the hard ceiling of 24
  // (MAX_SCRAPER_MACHINES) and never raise it.
  'machinery_autopublish', 'machinery_scraper_batch', 'machinery_min_photos',
  'machinery_scraper_sort', 'machinery_scraper_max_price',
  'machinery_max_reprice_per_run', 'machinery_stale_after_days',
  'machinery_allow_placeholder_photo',
  // WhatsApp desk (2026-11-03): whether the AI agent answers inbound
  // WhatsApp messages on its own ('on') or only drafts for staff ('off',
  // the default). An explicit owner switch — never on by default.
  'wa_auto_reply'
]);

// Bounded integer machinery rules: [min, max]. The scraper batch is the one a
// person tunes per desk; 1–24 keeps it inside the politeness ceiling.
const MACHINERY_INTS = {
  machinery_scraper_batch: [1, 24],
  machinery_min_photos: [0, 20],
  machinery_max_reprice_per_run: [1, 200],
  machinery_stale_after_days: [1, 365]
};
// The two flags are booleans stored as 'true'/'false', like the goonet flags.
const MACHINERY_BOOLS = new Set(['machinery_autopublish', 'machinery_allow_placeholder_photo']);

// Per-key value caps. exchange_rates is a JSON blob; everything else is short.
const MAX_VALUE = { exchange_rates: 8000, goonet_search_url: 500, promo: 1200, stock_discounts: 32000 };

// Campaign copy is public, and an optional owner-confirmed margin promotion
// must be honored in quotations. Itemized reductions shown on stock prices are
// separately keyed by car:REF or machine:REF in stock_discounts.
function validPromo(raw) {
  let promo;
  try { promo = JSON.parse(raw); } catch { return 'promo must be valid JSON'; }
  if (!promo || typeof promo !== 'object' || Array.isArray(promo)) return 'promo must be an object';
  if (typeof promo.active !== 'boolean') return 'promo.active must be true or false';
  if (!promo.active) return null;                       // an inactive promo needs nothing else
  for (const field of ['headline', 'cta', 'href']) {
    if (!promo[field] || typeof promo[field] !== 'string') return `promo.${field} is required`;
  }
  if (promo.headline.length > 90) return 'promo.headline is too long (max 90 characters)';
  if (promo.sub && String(promo.sub).length > 220) return 'promo.sub is too long (max 220 characters)';
  if (!/^\//.test(promo.href) || /\/\//.test(promo.href)) return 'promo.href must be an internal path (start with /)';
  if (promo.discount != null) {
    const d = Number(promo.discount);
    if (!Number.isFinite(d) || d <= 0 || d > 40) return 'promo.discount must be between 1 and 40';
  }
  if (promo.until != null) {
    const until = String(promo.until);
    const date = /^\d{4}-\d{2}-\d{2}$/.test(until) ? new Date(`${until}T00:00:00.000Z`) : null;
    if (!date || !Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== until)
      return 'promo.until must be a real YYYY-MM-DD date';
  }
  return null;
}

function validate(key, value) {
  if (!WRITABLE_KEYS.has(key)) return `Unknown setting key "${key}"`;
  if (value !== null && typeof value === 'object') return `Value for "${key}" must be a string`;
  const s = String(value ?? '');
  const max = MAX_VALUE[key] || 300;
  if (s.length > max) return `Value for "${key}" is too long (max ${max} characters)`;
  // 2026-11-25: the enquiry inbox is where LEAD EMAILS go, and the owner asked
  // for two of them. A comma-separated list of valid addresses is allowed; a
  // single address is validated exactly as before.
  const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (key === 'enquiry_inbox' && s) {
    const list = s.split(/[,;]+/).map(part => part.trim()).filter(Boolean);
    if (!list.length || list.length > 5 || list.some(part => !EMAIL.test(part))) {
      return `"${key}" must be one email address, or up to five separated by commas`;
    }
  } else if (key === 'contact_email' && s && !EMAIL.test(s)) {
    return `"${key}" must be a valid email address`;
  }
  if (MACHINERY_BOOLS.has(key)) {
    if (s && s !== 'true' && s !== 'false') return `"${key}" must be true or false`;
    return null;
  }
  if (MACHINERY_INTS[key]) {
    const [lo, hi] = MACHINERY_INTS[key];
    const n = Number(s);
    if (!s || !Number.isInteger(n) || n < lo || n > hi)
      return `"${key}" must be a whole number between ${lo} and ${hi}`;
    return null;
  }
  if (key === 'goonet_search_band') {
    if (!['cheap', 'value', 'mid', 'custom'].includes(s))
      return '"goonet_search_band" must be cheap, value, mid, or custom';
    return null;
  }
  if (key === 'goonet_deal_scout') {
    if (s && !['true', 'false'].includes(s)) return '"goonet_deal_scout" must be true or false';
    return null;
  }
  if (key === 'goonet_sort_order' || key === 'machinery_scraper_sort') {
    if (s && !['price_asc', 'price_desc', 'source'].includes(s))
      return `"${key}" must be price_asc, price_desc, or source`;
    return null;
  }
  if (key === 'goonet_max_price_jpy' || key === 'goonet_min_price_jpy' || key === 'machinery_scraper_max_price') {
    if (s) {
      const n = Number(s);
      if (!Number.isFinite(n) || n <= 0 || n > 100000000)
        return `"${key}" must be a positive number (or blank)`;
    }
    return null;
  }
  if (key === 'wa_auto_reply') {
    if (s && s !== 'on' && s !== 'off') return '"wa_auto_reply" must be on or off';
    return null;
  }
  if (key === 'promo' && s) return validPromo(s);
  if (key === 'stock_discounts') {
    const checked = validateStockDiscounts(s);
    return checked.ok ? null : checked.error;
  }
  return null; // valid
}

export default async function handler(req,res,injected={}){
 try{
  if(req.method==='GET'){
   const db=injected.db||adminClient();
   const {data,error}=await db.from('site_settings').select('key,value,label').order('key');
   if(error)throw error;
   const rows=data||[];
   const all=Object.fromEntries(rows.map(r=>[r.key,r.value]));
   const authHeader=req.headers.authorization||'';
   if(authHeader.startsWith('Bearer ')){
    // Authenticated read (CRM settings + importer forms). A bad token is a
    // real 401 so the CRM can re-auth, never a silent downgrade to public.
    const getUser=injected.getUser||requireUser;
    const {profile}=await getUser(req);
    res.setHeader('Cache-Control','private, no-store');
    // WhatsApp direct-connect secrets (written only by the admin-gated
    // connect action in api/_wa.js) are never echoed back — staff see THAT
    // they are saved, never the values. PUBLIC_KEYS excludes them, and
    // WRITABLE_KEYS keeps the generic PATCH from touching them.
    for(const k of ['wa_cloud_token','wa_cloud_verify_token'])
      if(all[k]!=null&&all[k]!=='')all[k]='•••saved';
    return send(res,200,all);
   }
   const pub={};
   for(const k of PUBLIC_KEYS) if(all[k]!=null&&all[k]!=='') pub[k]=all[k];
   res.setHeader('Cache-Control','public, max-age=60, s-maxage=300');
   return send(res,200,pub);
  }
  if(req.method==='PATCH'){
   // Tests inject {db, getUser}; production uses requireUser, which returns
   // the profile and an admin-scoped database client.
   const useInjected=!!(injected.db&&injected.getUser);
   const {profile,db}=useInjected
     ?{profile:(await injected.getUser(req)).profile,db:injected.db}
     :await (injected.getUser||requireUser)(req);
   if(injected.permsFor){
    // Test hook: same rule as requirePerm, resolved against an injected
    // permission table instead of the live role_permissions rows.
    const allowed=profile?.role==='admin'||!!(await injected.permsFor(profile?.role))['settings.write'];
    if(!allowed)return send(res,403,{error:`Your role (${profile?.role}) is not allowed to do this`});
   }else{
    await requirePerm(profile,'settings.write');
   }
   const updates=req.body||{};
   const keys=Object.keys(updates);
   if(!keys.length)return send(res,400,{error:'Nothing to update'});
   // Validate every key and value BEFORE touching the database.
   const problems=keys.map(k=>validate(k,updates[k])).filter(Boolean);
   if(problems.length)return send(res,400,{error:'Invalid settings: '+problems.join('; ')});
   for(const k of keys){
    // Upsert so newly introduced operational settings (for example the
    // customer default currency) also work on databases provisioned before
    // that key was added to the seed script.
    const {error}=await db.from('site_settings').upsert({
      key:k,value:String(updates[k]??''),updated_at:new Date().toISOString()
    },{onConflict:'key'});
    if(error)throw error;
   }
   await log(db,profile,`Updated website contact settings (${keys.join(', ')})`,'site_settings',null);
   return send(res,200,{ok:true});
  }
  return send(res,405,{error:'Method not allowed'});
 }catch(e){console.error(e);return send(res,e.status||500,{error:e.message||'Settings request failed'})}
}
