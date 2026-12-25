// ---------------------------------------------------------------------------
// Google Gemini — the shared, server-only AI client.
// ---------------------------------------------------------------------------
// NOT a Serverless Function: files named api/_*.js are shared modules and do
// not count against the Vercel Hobby cap of 12 (scripts/function-count.test.mjs).
// This is the single place that talks to Gemini, so the SEO desk, the car
// importer and the growth agents all share one set of rules:
//
//   • server only — GEMINI_API_KEY is never read in the browser, never in a
//     VITE_* variable and never returned in a response;
//   • free tier only — no billing is enabled by this code, and a 429/quota
//     error is reported as "free quota reached", never retried into a storm;
//   • bounded — a request timeout, a bounded number of retries with backoff
//     and a hard output-token ceiling;
//   • honest — every failure mode (missing key, invalid key, model not
//     available, quota, timeout, truncated output, safety refusal, provider
//     outage) becomes a distinct, actionable error, and NOTHING is silently
//     substituted with a paid provider.
//
// MODELS (verified against the official docs on 2026-10-11 —
// https://ai.google.dev/gemini-api/docs/models and …/docs/pricing):
//   • gemini-3.8-flash  — stable, "Free of charge" on the Free tier for input
//     and output tokens; 1,048,576-token input limit, 65,536-token output
//     limit. This is the default.
//   • gemini-3.6-flash  — the previous-generation stable Flash model, also
//     "Free of charge" on the Free tier. Kept as a fallback id.
//   • gemini-2.5-flash / gemini-2.5-flash-lite — previous models, still listed
//     on the pricing page.
// A model id is NOT hard-coded into the callers: SEO_GEMINI_MODEL (editorial)
// and GOONET_GEMINI_MODEL (car importer) are read from site_settings or the
// server environment, so tuning editorial generation cannot change what the
// car importer uses.
//
// PRIVACY WARNING (Free tier): Google states that on the free tier content is
// "used to improve our products". Do not send customer names, contact details,
// supplier pricing or any confidential document to a free-tier model. The
// callers in this repo send editorial notes and public catalogue facts only.

import { GoogleGeminiError, classifyGeminiFailure } from './_gemini-errors.js';

export { GoogleGeminiError, classifyGeminiFailure };

/** The default model: stable, free-tier eligible, verified 2026-10-11. */
export const GEMINI_DEFAULT_MODEL = 'gemini-3.8-flash';

/** Fallbacks tried only when the configured model itself is unavailable.
 *  2026-11-11: gemini-3.5-flash-lite added — it is the id Google's own docs
 *  tell NEW projects to use, and a Topic Scout run on 2026-11-10 found a key
 *  for which every member of the old chain 404'd. The chain is still only a
 *  guess; the real safety net is geminiListModels() discovery below. */
export const GEMINI_FALLBACK_MODELS = ['gemini-3.6-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'];

/** Token ceiling per request. Bounded output is a cost and latency control. */
export const GEMINI_MAX_OUTPUT_TOKENS = 2400;

/** 2026-11-10: the hard clamp callers can raise maxOutputTokens to. Gemini
 *  2.5+/3.x are THINKING models — their internal reasoning tokens are billed
 *  against maxOutputTokens, so a 600-word JSON draft can burn through 8,192
 *  tokens of "output" before the visible answer finishes. That is exactly how
 *  Topic Scout died with "output limit was reached" on 2026-11-10. The models
 *  support 65,536 output tokens; we allow callers up to 32,768. */
export const GEMINI_MAX_OUTPUT_CEILING = 32768;

/** Per-request timeout. A hung provider must not hold a serverless function. */
export const GEMINI_TIMEOUT_MS = 30000;

/**
 * Thinking budget for FAST, interactive work (2026-11-25).
 *
 * Gemini 3.x models are thinking models: unless told otherwise they reason
 * before writing. That reasoning is billed against maxOutputTokens and, more
 * importantly here, it is TIME. With nothing set, a Topic Scout draft spent
 * longer than the per-model window and came back as "The Gemini request timed
 * out" — twice, on two models, three attempts in a row (owner screenshot,
 * named reason on the card). Nothing was ever published.
 *
 * A buyer guide written from six supplied catalogue facts does not need the
 * model to think for half a minute. Callers that want speed pass
 * `thinkingBudget` (0 disables thinking on Flash models); the request also
 * carries `generationConfig.thinkingConfig`, so a model that does NOT accept
 * the field answers 400 and this client retries the same request without it
 * and remembers that for the life of the process — one fast 400 instead of a
 * broken feature, and never a silently dropped setting.
 */
export const GEMINI_NO_THINKING = 0;

/**
 * Models that just answered 503 / 429, and until when.
 *
 * 2026-12-24 (owner: "Live provider test failed (provider-unavailable): Gemini
 * returned HTTP 503"): when a model is having a bad minute, every single draft
 * paid for that discovery again — the chain always began with the overloaded
 * default and only then reached a model that worked. A 45-second memory means
 * the retry the operator presses lands straight on a model that answered, while
 * the cooldown is short enough that a recovered model is picked back up almost
 * immediately.
 */
const DOWN_UNTIL = new Map();
const DOWN_COOLDOWN_MS = 45000;

/** Test seam. */
export function resetModelCooldowns() {
  DOWN_UNTIL.clear();
}

const markDown = (model, now = Date.now()) => { if (model) DOWN_UNTIL.set(model, now + DOWN_COOLDOWN_MS); };
const isDown = (model, now = Date.now()) => (DOWN_UNTIL.get(model) || 0) > now;

/** What each model accepted for thinkingConfig, learned once per process.
 *  value: 0 = thinkingBudget, 1 = thinkingLevel, -1 = the model takes neither. */
const THINKING_SUPPORT = new Map();

/** Test seam: forget what was learned about thinkingConfig support. */
export function resetThinkingSupport() {
  THINKING_SUPPORT.clear();
}

/**
 * The variants to try, best first.
 *
 * Gemini 2.5 speaks `thinkingConfig.thinkingBudget`; Gemini 3 replaced it with
 * `thinkingConfig.thinkingLevel`, and which one a given id accepts is not
 * something this repo can know for a model it has never called. Rather than
 * pin a guess, both are tried and the answer is remembered. An unknown field is
 * a 400 that arrives in milliseconds — cheap; a silently ignored field would be
 * expensive, because the request then thinks for its whole window and times out.
 */
function thinkingVariants(budget, model) {
  const wantsZero = !(budget > 0);
  const level = wantsZero ? 'low' : 'high';
  const byBudget = { thinkingBudget: budget };
  const byLevel = { thinkingLevel: level };
  // 3.x ids are assumed to speak thinkingLevel, older ids thinkingBudget.
  const order = /^gemini-([3-9]|[1-9]\d)/i.test(String(model || '')) ? [byLevel, byBudget] : [byBudget, byLevel];
  return [...order, null]; // null = send no thinkingConfig at all
}

/** Does this provider answer mean "I do not know that field"?
 *  A 400 is ambiguous, so it is read generously: either the message names the
 *  thinking field, or it is a bare INVALID_ARGUMENT (which is what a model that
 *  does not know the field typically answers). Dropping the field and retrying
 *  the same model once is cheap; leaving a rejected field in place would break
 *  every draft. */
const rejectsThinking = (status, message, providerStatus = '') =>
  status === 400 && (/thinking|thought|budget/i.test(String(message || ''))
    || /INVALID_ARGUMENT/i.test(String(providerStatus || '')));

/** Retry policy: transient failures only, bounded, with backoff. */
export const GEMINI_MAX_ATTEMPTS = 3;
export const GEMINI_BACKOFF_MS = [600, 1800];

/** The API version and host. Official endpoint, no third-party proxy. */
export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';

/** Is there a key at all? The no-key path keeps working everywhere. */
export function geminiConfigured(env = process.env) {
  return !!String(env.GEMINI_API_KEY || '').trim();
}

/** Which model this feature should use; never inferred from another feature. */
export function geminiModelFor(feature, { env = process.env, settings = {} } = {}) {
  const key = feature === 'goonet' ? 'GOONET_GEMINI_MODEL' : 'SEO_GEMINI_MODEL';
  const fromSettings = feature === 'goonet' ? settings.goonet_gemini_model : settings.seo_gemini_model;
  return String(env[key] || fromSettings || settings.gemini_model || '').trim() || GEMINI_DEFAULT_MODEL;
}

/** Never log or return the key. This is the only safe way to describe it. */
export function geminiKeyHint(env = process.env) {
  const key = String(env.GEMINI_API_KEY || '').trim();
  if (!key) return { configured: false, hint: null };
  return { configured: true, hint: `${key.slice(0, 4)}…${key.slice(-4)} (${key.length} chars)` };
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/**
 * One Gemini call, with the retry policy applied.
 *
 * Returns { text, model, usage } on success. Throws GoogleGeminiError with a
 * `state` from classifyGeminiFailure() on failure — the caller decides what to
 * tell the operator, and nothing is retried that could not succeed.
 */
export async function geminiGenerate(prompt, {
  env = process.env,
  fetch: fetchImpl = globalThis.fetch,
  model = null,
  system = null,
  maxOutputTokens = GEMINI_MAX_OUTPUT_TOKENS,
  timeoutMs = GEMINI_TIMEOUT_MS,
  json = false,
  maxAttempts = GEMINI_MAX_ATTEMPTS,
  sleep: sleepImpl = sleep,
  feature = 'seo',
  /** null = send nothing (provider default); 0 = do not think (fast). */
  thinkingBudget = null
} = {}) {
  const key = String(env.GEMINI_API_KEY || '').trim();
  if (!key) {
    throw new GoogleGeminiError(
      'GEMINI_API_KEY is not set in the server environment. The no-key factual formatter still works; add the key in Vercel → Settings → Environment Variables (never a VITE_* variable).',
      { state: 'no-key', status: 503 }
    );
  }
  if (typeof fetchImpl !== 'function') {
    throw new GoogleGeminiError('This runtime has no fetch available for the Gemini call.', { state: 'provider-unavailable', status: 500 });
  }

  const configured = model || geminiModelFor(feature, { env });
  const budget = thinkingBudget == null ? null : Math.max(0, Number(thinkingBudget) || 0);
  const variants = budget == null ? [null] : thinkingVariants(budget, configured);
  const learned = THINKING_SUPPORT.get(configured);
  let variantIndex = learned === undefined ? 0
    : learned === -1 ? variants.length - 1
      : Math.max(0, variants.findIndex(v => v && Object.keys(v)[0] === learned));
  const currentVariant = () => variants[Math.min(variantIndex, variants.length - 1)];
  const buildBody = () => {
    const cfg = currentVariant();
    return {
      contents: [{ role: 'user', parts: [{ text: String(prompt || '') }] }],
      generationConfig: {
        temperature: 0.2,
        maxOutputTokens: Math.max(64, Math.min(GEMINI_MAX_OUTPUT_CEILING, Number(maxOutputTokens) || GEMINI_MAX_OUTPUT_TOKENS)),
        ...(json ? { responseMimeType: 'application/json' } : {}),
        ...(cfg ? { thinkingConfig: cfg } : {})
      },
      // The free tier has no safety-filter override; the defaults are kept.
      ...(system ? { systemInstruction: { parts: [{ text: String(system) }] } } : {})
    };
  };
  let body = buildBody();

  let lastError = null;
  for (let attempt = 0; attempt < Math.max(1, maxAttempts); attempt++) {
    if (attempt > 0) await sleepImpl(GEMINI_BACKOFF_MS[Math.min(attempt - 1, GEMINI_BACKOFF_MS.length - 1)]);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(`${GEMINI_API_BASE}/models/${encodeURIComponent(configured)}:generateContent`, {
        method: 'POST',
        redirect: 'error',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body)
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        // A model that does not accept this thinkingConfig answers 400. Move to
        // the next variant, remember it for this process and retry the SAME
        // model at once — this must never cost the operator a failed run.
        if (variantIndex < variants.length - 1
          && rejectsThinking(response.status, payload?.error?.message, payload?.error?.status)) {
          variantIndex++;
          const next = currentVariant();
          THINKING_SUPPORT.set(configured, next ? Object.keys(next)[0] : -1);
          body = buildBody();
          attempt--; // this attempt did not count: it never reached the model
          continue;
        }
        const error = classifyGeminiFailure({ status: response.status, payload, model: configured, env });
        error.attempt = attempt + 1;
        // Only transient states are retried; a bad key or a quota block is not.
        if (error.retryable && attempt + 1 < maxAttempts) { lastError = error; continue; }
        throw error;
      }
      const candidate = payload?.candidates?.[0];
      const text = (candidate?.content?.parts || []).map(p => p?.text || '').join('').trim();
      const blocked = candidate?.finishReason === 'SAFETY' || candidate?.finishReason === 'PROHIBITED_CONTENT'
        || candidate?.promptFeedback?.blockReason;
      if (blocked) {
        throw new GoogleGeminiError(
          `Gemini refused to answer (${candidate?.finishReason || payload?.promptFeedback?.blockReason}). Nothing was saved — reword the request or supply more neutral facts.`,
          { state: 'safety-refusal', status: 502, model: configured }
        );
      }
      if (!text) {
        throw new GoogleGeminiError('Gemini returned an empty response; nothing was saved.', { state: 'empty-output', status: 502, model: configured });
      }
      if (candidate?.finishReason === 'MAX_TOKENS') {
        throw new GoogleGeminiError(
          'Gemini stopped because the output limit was reached — the response is truncated, so nothing was saved. Shorten the request and retry.',
          { state: 'truncated', status: 502, model: configured, text }
        );
      }
      return {
        text,
        model: configured,
        usage: payload?.usageMetadata ? {
          promptTokens: payload.usageMetadata.promptTokenCount ?? null,
          outputTokens: payload.usageMetadata.candidatesTokenCount ?? null,
          totalTokens: payload.usageMetadata.totalTokenCount ?? null
        } : null,
        finishReason: candidate?.finishReason || null
      };
    } catch (e) {
      const error = e instanceof GoogleGeminiError ? e : classifyGeminiFailure({ error: e, model: configured, env });
      if (error.retryable && attempt + 1 < maxAttempts) { lastError = error; continue; }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError || new GoogleGeminiError('Gemini request failed', { state: 'unknown', status: 502 });
}

// ---------------------------------------------------------------------------
// The drafting chain — the fix for "the agents never produce anything"
// ---------------------------------------------------------------------------
// 2026-12-18 (owner screenshot: four research briefs reading
// "failed · no provider used"). The chain below already existed, but only
// inside _seo-content.js's generateWithGemini(), i.e. only for the SEO desk's
// one-shot generator and Topic Scout. The GROWTH AGENTS called the bare
// client, so for them the primary model was the ONLY model: production shows
// 29 of 39 social drafts failing with "Gemini returned HTTP 503" on
// gemini-3.8-flash between 2026-11-07 and 2026-12-17, and the SEO agent never
// reached a provider at all. One transient model outage should never be
// permanent.
//
// Rules, unchanged from the pinned behaviour the SEO desk already had:
//   • ONE attempt per model — moving to the next model IS the retry, because
//     re-asking an overloaded model three times is what blew the 60s function
//     limit;
//   • the whole chain must finish inside a 40s budget, and a model is not
//     started with less than 6s left;
//   • only states that can differ per model are retried on another model — a
//     bad key or an exhausted daily quota fails identically everywhere;
//   • when every static id is unavailable, ask ListModels which ids THIS key
//     can call, and use the best text model it names.

export const GEMINI_CHAIN_BUDGET_MS = 40000;
export const GEMINI_PER_MODEL_TIMEOUT_MS = 18000;
export const GEMINI_MIN_MODEL_WINDOW_MS = 6000;

/** States where a DIFFERENT model can genuinely succeed. */
export const GEMINI_FALLBACK_STATES = new Set([
  'provider-unavailable', 'timeout', 'model-unavailable', 'rate-limited', 'empty-output', 'truncated'
]);

/**
 * Generate with the model chain, discovery and a hard time budget.
 *
 * Same contract as geminiGenerate — returns { text, model, usage, finishReason }
 * and throws GoogleGeminiError — plus `tried`, `fallbackUsed` and `discovered`
 * so a caller can record which model actually answered.
 */
export async function geminiDraft(prompt, {
  env = process.env,
  fetch: fetchImpl = globalThis.fetch,
  system = null,
  json = false,
  feature = 'seo',
  model = null,
  maxOutputTokens = GEMINI_MAX_OUTPUT_TOKENS,
  now = Date.now,
  budgetMs = GEMINI_CHAIN_BUDGET_MS,
  perModelTimeoutMs = GEMINI_PER_MODEL_TIMEOUT_MS,
  sleep: sleepImpl = sleep,
  thinkingBudget = null
} = {}) {
  const primary = model || geminiModelFor(feature, { env });
  const ordered = [...new Set([primary, ...GEMINI_FALLBACK_MODELS].filter(Boolean))];
  // Recently-503 models are not dropped, only demoted: they are still tried if
  // nothing healthy answers, so a stale cooldown can never block a draft.
  const chain = [...ordered.filter(m => !isDown(m, now())), ...ordered.filter(m => isDown(m, now()))];
  const deadline = now() + Math.max(GEMINI_MIN_MODEL_WINDOW_MS, Number(budgetMs) || GEMINI_CHAIN_BUDGET_MS);
  const tried = [];
  let lastError = null;

  const attempt = candidate => geminiGenerate(prompt, {
    env, fetch: fetchImpl, system, json, feature, model: candidate, maxOutputTokens,
    maxAttempts: 1, sleep: sleepImpl, thinkingBudget,
    timeoutMs: Math.max(1000, Math.min(perModelTimeoutMs, deadline - now()))
  });

  for (const candidate of chain) {
    const remaining = deadline - now();
    if (remaining < GEMINI_MIN_MODEL_WINDOW_MS) break;
    tried.push(candidate);
    try {
      const out = await attempt(candidate);
      return { ...out, tried, fallbackUsed: candidate === chain[0] ? null : candidate, discovered: false };
    } catch (e) {
      lastError = e;
      if (e?.state === 'provider-unavailable' || e?.state === 'rate-limited') markDown(candidate, now());
      if (!GEMINI_FALLBACK_STATES.has(e?.state)) throw e;
    }
  }

  // Plan C: ask the key what it can actually call.
  let listed = null;
  if (lastError?.state === 'model-unavailable') {
    listed = await geminiListModels({ env, fetch: fetchImpl, timeoutMs: 6000 });
    const discovered = listed.ok ? pickGeminiModel(listed.models, { exclude: tried }) : null;
    if (discovered && deadline - now() >= GEMINI_MIN_MODEL_WINDOW_MS) {
      tried.push(discovered);
      try {
        const out = await attempt(discovered);
        return { ...out, tried, fallbackUsed: discovered, discovered: true };
      } catch (e) {
        if (!GEMINI_FALLBACK_STATES.has(e?.state)) throw e;
        lastError = e;
      }
    }
  }

  if (lastError) {
    lastError.message = `${lastError.message} Tried ${tried.length} model(s): ${tried.join(', ')}.`;
    if (lastError.state === 'model-unavailable' && listed) {
      const usable = listed.ok
        ? listed.models.filter(m => m.methods.includes('generateContent')).map(m => m.id).slice(0, 10)
        : [];
      lastError.message += usable.length
        ? ` Models this key CAN use: ${usable.join(', ')} — set SEO_GEMINI_MODEL in Vercel to one of them, or just retry (the desk picks from this list automatically).`
        : listed.ok
          ? ' The key lists NO text-generation models at all — create a fresh key in Google AI Studio (aistudio.google.com/apikey) and replace GEMINI_API_KEY in Vercel.'
          : ` The model list could not be read either (${listed.detail || listed.state}) — the key or project itself is the problem, not the model id.`;
    }
    lastError.tried = tried;
    throw lastError;
  }
  throw new GoogleGeminiError('No Gemini model could be tried; nothing was saved.', { state: 'provider-unavailable', status: 502 });
}

/** Parse a JSON object out of a model response, tolerating code fences. */
export function parseJsonLoose(text) {
  const raw = String(text || '').trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  try { return JSON.parse(raw); } catch { /* fall through */ }
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(raw.slice(start, end + 1)); } catch { /* fall through */ }
  }
  return null;
}

/**
 * Is Gemini actually reachable and is this key allowed to use this model?
 * Used by the CRM's "Test connection" button and by the growth dashboard's
 * provider panel. It sends the smallest possible request and reports the model
 * and latency — never the key.
 */
export async function geminiConnectionTest({
  env = process.env, fetch: fetchImpl = globalThis.fetch, model = null, feature = 'seo', timeoutMs = 8000,
  /**
   * 2026-12-24 (owner pressed "Test AI provider" and read
   * "Live provider test failed (provider-unavailable): Gemini returned HTTP
   * 503"): that answer was TRUE and useless. It reported the FIRST model's
   * overload, when the editorial chain owns four models and the next one may be
   * perfectly healthy — which is exactly what the operator needed to know
   * before pressing publish. The test now walks the same chain the drafting
   * chain walks, one word each model, and reports every result.
   */
  chain = true, budgetMs = 24000
} = {}) {
  const hint = geminiKeyHint(env);
  const chosen = model || geminiModelFor(feature, { env });
  if (!hint.configured) {
    return {
      ok: false, state: 'no-key', model: chosen, keyHint: null, latencyMs: null,
      ownerAction: 'Create a key in Google AI Studio (aistudio.google.com/apikey) and add it in Vercel → Settings → Environment Variables as GEMINI_API_KEY. Do not prefix it with VITE_ and do not put it in Git.'
    };
  }
  const started = Date.now();
  if (chain) {
    const models = [chosen, ...GEMINI_FALLBACK_MODELS].filter((m, i, all) => m && all.indexOf(m) === i);
    const results = [];
    for (const candidate of models) {
      if (Date.now() - started > budgetMs) {
        results.push({ model: candidate, ok: false, state: 'skipped', latencyMs: null, message: 'not tried: the test budget was spent on the models above' });
        continue;
      }
      // 2026-12-25 (owner screenshot: the probe said "all 2 model(s) … failed"
      // while two more were never asked). A one-word reply takes ~3s, so 8s per
      // model inside a 24s budget asks all four in the worst case instead of
      // running out after two — and anything genuinely untried is reported as
      // untried, never folded into "everything failed".
      const perModel = Math.max(3000, Math.min(timeoutMs, budgetMs - (Date.now() - started)));
      const at = Date.now();
      try {
        const out = await geminiGenerate('Reply with the single word: ok', {
          env, fetch: fetchImpl, model: candidate, feature, timeoutMs: perModel,
          maxOutputTokens: 16, maxAttempts: 1, json: false, thinkingBudget: GEMINI_NO_THINKING
        });
        results.push({ model: out.model || candidate, ok: true, state: 'connected', latencyMs: Date.now() - at });
      } catch (e) {
        results.push({
          model: candidate, ok: false, state: e.state || 'unknown', latencyMs: Date.now() - at,
          message: e.message, ownerAction: e.ownerAction || null
        });
      }
      if (results[results.length - 1].ok) break; // one working model answers the question
    }
    const working = results.find(r => r.ok);
    const failed = results.filter(r => !r.ok);
    return {
      ok: !!working,
      state: working ? 'connected' : (failed[0]?.state || 'unknown'),
      model: working ? working.model : chosen,
      latencyMs: working ? working.latencyMs : (failed[0]?.latencyMs ?? null),
      keyHint: hint.hint,
      models: results,
      triedModels: results.length,
      availableModels: results.filter(r => r.ok).map(r => r.model),
      ...(working ? {} : { message: failed[0]?.message, ownerAction: failed[0]?.ownerAction || 'Check the Vercel function log for the provider response.' }),
      tier: 'free (billing not required by this code — no paid fallback exists)',
      note: 'Every model this deployment could use was asked one question with reasoning switched off; nothing was generated, saved or published.'
    };
  }
  try {
    const out = await geminiGenerate('Reply with the single word: ok', {
      env, fetch: fetchImpl, model: chosen, feature, timeoutMs,
      maxOutputTokens: 16, maxAttempts: 1, json: false,
      // A one-word reply needs no reasoning: without this the "Test provider"
      // button sat for the whole timeout on a thinking model and reported a
      // timeout for a key that works (2026-11-25).
      thinkingBudget: GEMINI_NO_THINKING
    });
    return {
      ok: true, state: 'connected', model: out.model, keyHint: hint.hint,
      latencyMs: Date.now() - started, usage: out.usage,
      tier: 'free (billing not required by this code — no paid fallback exists)',
      note: 'Free-tier content may be used by Google to improve their products; send editorial notes and public catalogue facts only.'
    };
  } catch (e) {
    const failure = {
      ok: false, state: e.state || 'unknown', model: chosen, keyHint: hint.hint,
      latencyMs: Date.now() - started, message: e.message,
      ownerAction: e.ownerAction || 'Check the Vercel function log for the provider response.'
    };
    // 2026-11-11: when the configured model 404s, the test now reports what
    // this key CAN call — and proves one of them works — instead of leaving
    // the operator to guess model ids.
    if (failure.state === 'model-unavailable') {
      const listed = await geminiListModels({ env, fetch: fetchImpl, timeoutMs: 6000 });
      failure.availableModels = listed.ok
        ? listed.models.filter(m => m.methods.includes('generateContent')).map(m => m.id).slice(0, 12)
        : [];
      if (!listed.ok) failure.listError = listed.detail || listed.state;
      const discovered = listed.ok ? pickGeminiModel(listed.models, { exclude: [chosen] }) : null;
      if (discovered) {
        try {
          const retry = await geminiGenerate('Reply with the single word: ok', {
            env, fetch: fetchImpl, model: discovered, feature, timeoutMs,
            maxOutputTokens: 16, maxAttempts: 1, json: false,
            thinkingBudget: GEMINI_NO_THINKING
          });
          return {
            ok: true, state: 'connected', model: retry.model, keyHint: hint.hint,
            latencyMs: Date.now() - started, usage: retry.usage,
            discovered: true, availableModels: failure.availableModels,
            tier: 'free (billing not required by this code — no paid fallback exists)',
            note: `The configured model (${chosen}) is not available to this key — ${discovered} was discovered from the key's own model list and works. Drafting uses discovery automatically; set SEO_GEMINI_MODEL=${discovered} in Vercel to silence this notice.`
          };
        } catch { /* fall through to the honest failure */ }
      }
    }
    return failure;
  }
}

// ---------------------------------------------------------------------------
// Model discovery (2026-11-11).
// ---------------------------------------------------------------------------
// Owner report: Topic Scout failed with "Gemini has no usable model at that
// id" for EVERY id in the static chain — the ids were valid on Google's
// pricing page, but not for this key's project (Google limits some model
// families per project, e.g. 2.5 access is restricted to projects that used
// it before). A hard-coded id list can never be right for every key, so when
// the whole chain 404s the code now asks the authoritative source — the
// ListModels endpoint — what THIS key can actually call, and uses that.

/** Ask Google which models this key can use. Never throws; returns
 *  { ok, models:[{id, methods}], state?, status?, detail? }. */
export async function geminiListModels({ env = process.env, fetch: fetchImpl = globalThis.fetch, timeoutMs = 8000 } = {}) {
  const key = String(env.GEMINI_API_KEY || '').trim();
  if (!key) return { ok: false, state: 'no-key', models: [] };
  if (typeof fetchImpl !== 'function') return { ok: false, state: 'provider-unavailable', models: [] };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetchImpl(`${GEMINI_API_BASE}/models?pageSize=1000`, {
      redirect: 'error', signal: controller.signal,
      headers: { 'x-goog-api-key': key, Accept: 'application/json' }
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      return {
        ok: false, models: [], status: response.status,
        state: (response.status === 401 || response.status === 403) ? 'invalid-key' : 'provider-unavailable',
        detail: String(payload?.error?.message || `HTTP ${response.status}`).slice(0, 300)
      };
    }
    const models = (Array.isArray(payload?.models) ? payload.models : [])
      .map(m => ({
        id: String(m?.name || '').replace(/^models\//, ''),
        methods: Array.isArray(m?.supportedGenerationMethods) ? m.supportedGenerationMethods : []
      }))
      .filter(m => m.id);
    return { ok: true, models };
  } catch (e) {
    return { ok: false, state: 'provider-unavailable', detail: String(e?.message || 'network error').slice(0, 300), models: [] };
  } finally {
    clearTimeout(timer);
  }
}

/** Non-text models must never be picked for editorial generation. */
const NON_TEXT_MODEL = /tts|live|image|imagen|veo|audio|embed|aqa|robotics|computer-use/i;

/** Pick the best text-generation model from a ListModels result: newest
 *  Flash first, stable over preview, full over lite, gemini over gemma.
 *  Returns a model id string or null. Pure — tested without a network. */
export function pickGeminiModel(models, { exclude = [] } = {}) {
  const skip = new Set((exclude || []).map(value => String(value).toLowerCase()));
  const score = id => {
    const version = Number((id.match(/(\d+(?:\.\d+)?)/) || [])[1]) || 0;
    let points = version * 100;
    if (/^gemini-/i.test(id)) points += 10000;      // gemini before gemma/others
    if (/flash/i.test(id)) points += 40;            // flash family first
    if (/lite/i.test(id)) points -= 10;             // full flash over lite
    if (/preview|exp/i.test(id)) points -= 30;      // stable over preview
    if (/latest/i.test(id)) points -= 5;            // pinned id over moving alias
    if (/-\d{2}-\d{4}$|-\d{3,}$/.test(id)) points -= 3; // bare id over dated snapshot
    return points;
  };
  const usable = (Array.isArray(models) ? models : [])
    .filter(m => m && m.id && Array.isArray(m.methods) && m.methods.includes('generateContent'))
    .filter(m => !NON_TEXT_MODEL.test(m.id))
    .filter(m => !skip.has(m.id.toLowerCase()));
  usable.sort((a, b) => score(b.id) - score(a.id) || a.id.localeCompare(b.id));
  return usable[0]?.id || null;
}
