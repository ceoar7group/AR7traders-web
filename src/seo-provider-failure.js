// ---------------------------------------------------------------------------
// What the desk says when the AI provider will not answer.
// ---------------------------------------------------------------------------
// 2026-11-25 (owner screenshot: "Google's AI was busy for a moment (it happens at
// peak times)… just press Approve & publish again"). Three things were wrong
// with that, and all three are fixed here:
//
//   1. It threw the provider's own answer away. The server already classifies
//      every failure (rate-limited, quota-exhausted, provider-unavailable,
//      timeout, model-unavailable, invalid-key, truncated, safety-refusal…) and
//      names the models it tried — and the desk replaced all of it with "busy".
//      A desk that cannot say why is a desk the operator cannot act on.
//   2. It made the operator do the retrying. "Just press the button again" is a
//      to-do, not a behaviour; the free tier is shared with the nightly agent
//      run, so a burst of 429s is NORMAL, not exceptional.
//   3. It said "peak times" even for a spent daily quota, a bad key or an
//      unavailable model — cases where pressing again can never work.
//
// The rules this module keeps:
//   • retry ONLY states that a later attempt can genuinely fix;
//   • never retry a spent quota, a rejected key or an unknown model id;
//   • always state the reason in the provider's own words, and what to do next;
//   • always say that nothing was saved or published, because that is true.
//
// Pure and dependency-free so the desk, the tests and (if needed) the server can
// share one vocabulary.

/** States where trying again a moment later can genuinely succeed. */
export const TRANSIENT_PROVIDER_STATES = new Set([
  'provider-unavailable', 'timeout', 'rate-limited', 'empty-output'
]);

/** States where the operator (not the clock) has to fix something. */
export const ACTION_REQUIRED_STATES = new Set([
  'no-key', 'invalid-key', 'quota-exhausted', 'model-unavailable', 'truncated', 'safety-refusal'
]);

const STATE_COPY = {
  'rate-limited': {
    headline: 'The AI provider rate-limited the request',
    why: 'the free tier has a per-minute limit and the nightly AI Growth run draws from the same pool'
  },
  'quota-exhausted': {
    headline: 'The free-tier AI quota for today is spent',
    why: 'the daily allowance resets at midnight Pacific'
  },
  'provider-unavailable': {
    headline: 'Google’s AI service returned a server error',
    why: 'that is Google’s side, not this desk — no draft was written'
  },
  timeout: {
    headline: 'The AI provider did not answer in time',
    why: 'the request was cut off at the time budget rather than saved half-written'
  },
  'model-unavailable': {
    headline: 'This key cannot call the model the desk asked for',
    why: 'the desk also asks Google which models this key may use'
  },
  'invalid-key': {
    headline: 'Google rejected the API key',
    why: 'a rejected key fails on every model, so retrying cannot help'
  },
  'no-key': {
    headline: 'No AI key is configured on the server',
    why: 'GEMINI_API_KEY is missing from the deployment environment'
  },
  truncated: {
    headline: 'The draft hit the output limit and was discarded',
    why: 'a half-written article is never saved'
  },
  'safety-refusal': {
    headline: 'The model declined to write this one',
    why: 'the supplied notes were flagged on safety grounds'
  },
  malformed: {
    headline: 'The provider answered in an unusable format',
    why: 'the response was not the JSON the desk requires'
  }
};

const NO_WRITE = 'Nothing was saved or published.';

/**
 * Turn a thrown workflow error into something an operator can act on.
 *
 * Accepts the Error that `seoWorkflow()` throws (it carries `.state`,
 * `.ownerAction`, `.provider` and the server's message) and never hides the
 * provider's own words: `detail` is exactly what the server sent.
 */
export function describeProviderFailure(error, { attemptsTried = 1 } = {}) {
  const message = String(error?.message || '').trim();
  const state = String(error?.state || '').trim() || null;
  const copy = STATE_COPY[state] || null;
  const transient = TRANSIENT_PROVIDER_STATES.has(state);
  // A message that names a 5xx/timeout without a state still deserves the
  // transient treatment (older deployments answer without the state field).
  const looksTransient = !state && /50[234]|overload|unavailable|gateway|timed? ?out|rate.?limit/i.test(message);
  const retryable = transient || looksTransient;
  const attempts = Math.max(1, Number(attemptsTried) || 1);

  const headline = copy
    ? copy.headline
    : looksTransient
      ? 'The AI provider did not answer'
      : 'The draft was not generated';
  const why = copy?.why || (retryable ? 'the provider was briefly unavailable' : null);

  const parts = [headline + (why ? ` — ${why}.` : '.')];
  if (retryable && attempts > 1) parts.push(`The desk retried automatically ${attempts} times.`);
  if (message) parts.push(`Provider said: ${message}`);
  const action = String(error?.ownerAction || '').trim();
  if (action) parts.push(action);
  if (retryable) parts.push('Press “Approve & publish” again in a minute.');
  parts.push(NO_WRITE);

  return {
    state,
    retryable,
    attempts,
    headline,
    detail: message,
    action,
    needsOwner: ACTION_REQUIRED_STATES.has(state),
    text: parts.join(' ')
  };
}

/**
 * Run `fn` again when (and only when) the failure is transient.
 *
 * `delays` is deliberately short: the operator is watching a spinner, the free
 * tier resets per minute, and the whole retry must fit inside a normal click.
 * `onRetry(attempt, total, failure)` lets the desk show "retrying 2 of 3".
 */
export async function withProviderRetry(fn, {
  attempts = 3,
  delays = [1500, 4000],
  sleep = ms => new Promise(resolve => setTimeout(resolve, ms)),
  onRetry = null
} = {}) {
  const total = Math.max(1, Number(attempts) || 1);
  let lastError = null;
  for (let attempt = 1; attempt <= total; attempt++) {
    try {
      return { ok: true, value: await fn(attempt), attempts: attempt };
    } catch (error) {
      lastError = error;
      const verdict = describeProviderFailure(error, { attemptsTried: attempt });
      // Articles the desk refuses (409 duplicate, validation) are decisions, not
      // outages: retrying them would be a lie about what went wrong.
      const status = Number(error?.status);
      const refusal = status === 409 || status === 400 || status === 403 || status === 401;
      if (!verdict.retryable || refusal || attempt >= total) {
        return { ok: false, error, failure: verdict, attempts: attempt };
      }
      if (typeof onRetry === 'function') onRetry(attempt + 1, total, verdict);
      const wait = Number(delays[Math.min(attempt - 1, delays.length - 1)]) || 0;
      if (wait > 0) await sleep(wait);
    }
  }
  return { ok: false, error: lastError, failure: describeProviderFailure(lastError, { attemptsTried: total }), attempts: total };
}

/**
 * Turn a live provider probe (the server's `?seo=ai-status&test=1`) into one
 * sentence the card can show.
 *
 * 2026-11-25 ("still nothing published", card said "timed out on two models"):
 * a timeout tells the operator nothing on its own — it can be a slow model, a
 * slow request, or a server that cannot reach Google at all. The probe is the
 * smallest possible request with thinking switched off, so its answer splits
 * those cases apart: if the probe answers in 900 ms, the provider is fine and
 * the draft was too big/slow; if the probe times out too, the provider is not
 * answering this server and pressing the button again cannot help.
 */
const PROBE_STATE_WORDS = {
  'provider-unavailable': 'HTTP 503 / overloaded',
  'rate-limited': 'rate-limited',
  timeout: 'timed out',
  'model-unavailable': 'model not available',
  'empty-output': 'answered with nothing',
  unknown: 'refused the request'
};

const stateWords = state => PROBE_STATE_WORDS[String(state || '')] || String(state || 'failed');

export function describeProviderProbe(probe) {
  if (!probe || typeof probe !== 'object') return '';
  // The server now walks the WHOLE model chain, one word each, because
  // "the first model returned 503" is not an answer to "can I publish now?".
  const list = Array.isArray(probe.models) ? probe.models.filter(m => m && typeof m === 'object') : null;
  if (list && list.length) {
    const working = list.filter(m => m.ok);
    const broken = list.filter(m => !m.ok && m.state !== 'skipped');
    const fastest = working.slice().sort((a, b) => (Number(a.latencyMs) || 1e9) - (Number(b.latencyMs) || 1e9))[0];
    const primary = list[0];
    if (working.length) {
      if (primary.ok) {
        return `Live provider test: ${fastest.model} answered in ${Math.max(0, Math.round(Number(fastest.latencyMs) || 0))} ms — the provider is reachable and publishing can go ahead.`;
      }
      return `Live provider test: the default model ${primary.model} is ${stateWords(primary.state)} right now, but ${fastest.model} answered in ${Math.max(0, Math.round(Number(fastest.latencyMs) || 0))} ms — publishing will use that one, so press Approve & publish.`;
    }
    const states = [...new Set(broken.map(m => stateWords(m.state)))].join(', ');
    const untried = list.length - broken.length;
    // "All 2 model(s) failed" was technically about the two it asked, but the
    // operator read it as a verdict on every model the site has. Say how many
    // were tried, and that the rest were never asked.
    const scope = untried > 0
      ? `the ${broken.length} model(s) the test reached failed (${states}) and the test budget ran out before the other ${untried} could be asked`
      : `all ${broken.length} model(s) this deployment can use failed (${states})`;
    return `Live provider test: ${scope}. That is Google's side refusing requests, not your key and not the draft — nothing was saved, and it cannot succeed again until they recover.`;
  }
  const model = String(probe.model || 'the configured model');
  const ms = Number(probe.latencyMs);
  const took = Number.isFinite(ms) ? ` in ${Math.max(0, Math.round(ms))} ms` : '';
  if (probe.ok === true) {
    if (Number.isFinite(ms) && ms > 3000) {
      return `Live provider test: ${model} answered${took} — reachable, but slow. The draft was cut off before it finished.`;
    }
    return `Live provider test: ${model} answered${took} — the provider is reachable, so the draft request itself is what ran long.`;
  }
  const state = String(probe.state || '');
  if (state === 'timeout') {
    return `Live provider test: ${model} also timed out${took} on a one-word request. That is the provider not answering this server, not the size of the draft — pressing the button again will not fix it.`;
  }
  if (state === 'no-key' || state === 'invalid-key') {
    return `Live provider test: ${state === 'no-key' ? 'no key is configured' : 'the key was rejected'}. ${String(probe.ownerAction || '').trim()}`.trim();
  }
  if (state === 'quota-exhausted' || state === 'rate-limited') {
    return `Live provider test: the provider is limiting requests (${state}). ${String(probe.ownerAction || '').trim()}`.trim();
  }
  const detail = String(probe.message || probe.detail || '').trim();
  return `Live provider test failed${state ? ` (${state})` : ''}${detail ? `: ${detail}` : '.'}`;
}
