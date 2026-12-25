// The desk's provider-failure vocabulary (npm run test:seo-provider-failure).
//
// 2026-11-25 owner screenshot: pressing "Approve & publish" answered
//   "Google's AI was busy for a moment (it happens at peak times). Nothing was
//    saved or published. Just press 'Approve & publish' again…"
// which is exactly the failure mode the house rules forbid: the real reason was
// thrown away, and the retrying was handed to the operator.
//
// These assertions pin the three properties that replaced it:
//   1. the provider's own words and the server's state always survive;
//   2. transient failures are retried automatically — deterministic ones are not;
//   3. every message says nothing was saved or published, because that is true.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  describeProviderFailure, withProviderRetry, describeProviderProbe,
  TRANSIENT_PROVIDER_STATES, ACTION_REQUIRED_STATES
} from '../src/seo-provider-failure.js';

let pass = 0, fail = 0;
const ok = (cond, label) => {
  if (cond) { pass++; console.log('  ✓ ' + label); }
  else { fail++; console.error('  ✗ ' + label); }
};

const err = (message, extra = {}) => Object.assign(new Error(message), extra);

console.log('\n-- describeProviderFailure: the reason is the product --');
{
  const e = err('Gemini returned HTTP 503; nothing was saved. Tried 4 model(s): gemini-3.8-flash, gemini-3.6-flash, gemini-3.5-flash-lite, gemini-2.5-flash.',
    { state: 'provider-unavailable', ownerAction: 'Google’s API was unreachable or returned a server error. Nothing was saved; retry later.' });
  const d = describeProviderFailure(e, { attemptsTried: 3 });
  ok(d.retryable === true, 'a 503 on every model is retryable');
  ok(d.state === 'provider-unavailable', 'the state is carried through, not flattened');
  ok(d.text.includes('Tried 4 model(s)'), 'the provider’s own words survive');
  ok(d.text.includes('gemini-3.5-flash-lite'), 'the models actually tried are named');
  ok(d.text.includes('retried automatically 3 times'), 'the operator is told the desk already retried');
  ok(d.text.includes('Nothing was saved or published.'), 'and that nothing was written');
  ok(d.needsOwner === false, 'a transient outage is not the operator’s fault to fix');
  ok(/^The AI provider/.test(d.headline) || /server error/.test(d.headline), 'the headline names the failure, not "busy"');
}

console.log('\n-- deterministic failures are never dressed up as "busy" --');
{
  const quota = describeProviderFailure(err('The Gemini free-tier quota for today is exhausted; nothing was saved.',
    { state: 'quota-exhausted', ownerAction: 'Try again after the quota resets (midnight Pacific).' }));
  ok(quota.retryable === false, 'a spent daily quota is not retryable');
  ok(quota.needsOwner === true, 'and it IS the operator’s to act on');
  ok(/quota/i.test(quota.headline) && quota.text.includes('midnight Pacific'), 'it says quota, and when it resets');
  ok(!/peak times/i.test(quota.text), 'it never claims "peak times"');

  const key = describeProviderFailure(err('Gemini rejected the API key; nothing was saved.', { state: 'invalid-key' }));
  ok(key.retryable === false && key.needsOwner === true, 'a rejected key is not retried');
  ok(/rejected the API key/.test(key.headline), 'and is named for what it is');

  const model = describeProviderFailure(err('Gemini has no usable model at that id (gemini-3.8-flash).', { state: 'model-unavailable' }));
  ok(model.retryable === false, 'an unknown model id is not retried');

  const truncated = describeProviderFailure(err('Gemini stopped because the output limit was reached.', { state: 'truncated' }));
  ok(truncated.retryable === false, 'a truncated draft is not retried (it would truncate again)');
  ok(/output limit/.test(truncated.headline), 'and the headline says so');

  const rate = describeProviderFailure(err('Gemini rate-limited this request; nothing was saved.', { state: 'rate-limited' }));
  ok(rate.retryable === true, 'a per-minute rate limit IS retryable');
  ok(/rate-limited/.test(rate.headline), 'named as a rate limit');
  ok(rate.text.includes('free tier'), 'with the real cause: the shared free tier');
  ok(!/peak times/i.test(rate.text), 'not as vague "peak times"');
}

console.log('\n-- an old deployment that sends no state is still understood --');
{
  const legacy = describeProviderFailure(err('AI provider returned HTTP 504; no draft was saved.'));
  ok(legacy.retryable === true, 'a bare 504 is treated as transient');
  ok(legacy.state === null, 'and no state is invented');
  const plain = describeProviderFailure(err('The generated draft failed validation: title too long.'));
  ok(plain.retryable === false, 'a validation failure is not transient');
  ok(plain.text.includes('title too long'), 'and its reason is not hidden');
  const empty = describeProviderFailure(null);
  ok(empty.text.endsWith('Nothing was saved or published.'), 'even an empty error still tells the truth about the write');
}

console.log('\n-- describeProviderProbe: "timed out" is not a diagnosis --');
{
  const fast = describeProviderProbe({ ok: true, model: 'gemini-2.5-flash-lite', latencyMs: 840 });
  ok(/answered in 840 ms/.test(fast), 'a working provider reports the model and its latency');
  ok(/reachable/.test(fast), 'and says the provider IS reachable');

  const slow = describeProviderProbe({ ok: true, model: 'gemini-3.8-flash', latencyMs: 9100 });
  ok(/slow/.test(slow), 'a reachable-but-slow provider is named as slow, not as busy');

  const dead = describeProviderProbe({ ok: false, state: 'timeout', model: 'gemini-3.8-flash', latencyMs: 15000 });
  ok(/also timed out/.test(dead), 'a probe that times out too says so');
  ok(/one-word request/.test(dead), 'and points out it was the smallest possible request');
  ok(/will not fix it/.test(dead), 'so the operator is not told to press the button again');

  const nokey = describeProviderProbe({ ok: false, state: 'no-key', ownerAction: 'Add GEMINI_API_KEY in Vercel.' });
  ok(/no key is configured/.test(nokey) && /Add GEMINI_API_KEY/.test(nokey), 'a missing key is reported with its fix');
  const quota = describeProviderProbe({ ok: false, state: 'quota-exhausted', ownerAction: 'Resets at midnight Pacific.' });
  ok(/limiting requests/.test(quota) && /midnight Pacific/.test(quota), 'a quota block is reported with when it lifts');
  ok(describeProviderProbe(null) === '', 'no probe result prints nothing rather than a guess');

  // 2026-12-24: the probe now walks the whole chain, so its verdict has to use
  // every result — "the default model 503s" and "nothing this key can use
  // answers" are completely different instructions to the operator.
  const chainPartial = describeProviderProbe({
    ok: true, model: 'gemini-3.6-flash', latencyMs: 820,
    models: [
      { model: 'gemini-3.8-flash', ok: false, state: 'provider-unavailable', latencyMs: 340 },
      { model: 'gemini-3.6-flash', ok: true, state: 'connected', latencyMs: 820 },
      { model: 'gemini-3.5-flash-lite', ok: false, state: 'skipped' }
    ]
  });
  ok(/gemini-3\.8-flash is HTTP 503/.test(chainPartial), 'a narrowed outage names the model that is down');
  ok(/gemini-3\.6-flash answered in 820 ms/.test(chainPartial), 'and the model that answered');
  ok(/press Approve & publish/.test(chainPartial), 'and tells the operator to go ahead — the draft can work');

  const chainDead = describeProviderProbe({
    ok: false, state: 'provider-unavailable',
    models: [
      { model: 'gemini-3.8-flash', ok: false, state: 'provider-unavailable', latencyMs: 300 },
      { model: 'gemini-3.6-flash', ok: false, state: 'provider-unavailable', latencyMs: 280 },
      { model: 'gemini-3.5-flash-lite', ok: false, state: 'timeout', latencyMs: 8000 }
    ]
  });
  // 2026-12-25: the copy used to say "all 2 model(s) … failed" when two more
  // had never been asked. It now separates "reached and failed" from "never
  // asked", because an operator reads the first as a verdict on every model.
  ok(/all 3 model\(s\) this deployment can use failed/.test(chainDead),
    'a total outage counts only the models that were actually asked');
  ok(/not your key and not the draft/.test(chainDead) && /HTTP 503 \/ overloaded, timed out/.test(chainDead),
    'and still lists the distinct reasons it saw');
  const partial = describeProviderProbe({
    ok: false, state: 'timeout',
    models: [
      { model: 'gemini-3.8-flash', ok: false, state: 'timeout', latencyMs: 8000 },
      { model: 'gemini-3.6-flash', ok: false, state: 'timeout', latencyMs: 8000 },
      { model: 'gemini-3.5-flash-lite', ok: false, state: 'skipped' },
      { model: 'gemini-2.5-flash', ok: false, state: 'skipped' }
    ]
  });
  ok(/the 2 model\(s\) the test reached failed/.test(partial), 'a probe that ran out of budget says how many it reached');
  ok(/other 2 could be asked/.test(partial), 'and that the rest were never asked — not that they failed');
  ok(/not your key and not the draft/.test(chainDead), 'and says plainly it is not the key or the draft');
  ok(/HTTP 503 \/ overloaded, timed out/.test(chainDead), 'listing each distinct reason it saw');
  ok(!/press/i.test(chainDead), 'never tells the operator to press a button that cannot work');
}

console.log('\n-- withProviderRetry: the desk does the waiting, not the owner --');
{
  const slept = [];
  let calls = 0;
  const flaky = await withProviderRetry(async () => {
    calls++;
    if (calls < 3) throw err('Gemini returned HTTP 503; nothing was saved.', { state: 'provider-unavailable' });
    return { title: 'ok' };
  }, { attempts: 3, delays: [10, 20], sleep: async ms => slept.push(ms) });
  ok(flaky.ok === true && flaky.value.title === 'ok', 'two transient failures then success returns the draft');
  ok(calls === 3, 'it called the provider exactly three times');
  ok(slept.join(',') === '10,20', 'and waited between attempts, in order');

  const retried = [];
  const dead = await withProviderRetry(async () => {
    throw err('Gemini returned HTTP 502; nothing was saved.', { state: 'provider-unavailable' });
  }, { attempts: 3, delays: [1], sleep: async () => {}, onRetry: (n, total) => retried.push(`${n}/${total}`) });
  ok(dead.ok === false && dead.attempts === 3, 'a real outage gives up after the third attempt');
  ok(retried.join(',') === '2/3,3/3', 'the desk is told each retry so it can say so on the card');

  let quotaCalls = 0;
  const quota = await withProviderRetry(async () => {
    quotaCalls++;
    throw err('quota exhausted', { state: 'quota-exhausted' });
  }, { attempts: 3, sleep: async () => {} });
  ok(quota.ok === false && quotaCalls === 1, 'a spent quota is tried ONCE — retrying it is a lie');
  ok(quota.failure.needsOwner === true, 'and is reported as the operator’s to fix');

  let conflictCalls = 0;
  const conflict = await withProviderRetry(async () => {
    conflictCalls++;
    throw err('Not saved: this is the same article as “Used Nissan Note…” — same headline (100% subject overlap…).', { status: 409 });
  }, { attempts: 3, sleep: async () => {} });
  ok(conflict.ok === false && conflictCalls === 1, 'a duplicate refusal (409) is a decision, never retried');
  ok(conflict.failure.text.includes('Used Nissan Note'), 'and the twin it names is shown to the operator');

  const immediate = await withProviderRetry(async () => ({ title: 'first' }), { attempts: 3 });
  ok(immediate.ok === true && immediate.attempts === 1, 'a healthy provider is called once');
}

console.log('\n-- the desk source itself --');
{
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  const desk = readFileSync(join(root, 'src', 'seo-desk.jsx'), 'utf8');
  ok(!/peak times/i.test(desk), 'the "busy at peak times" copy is gone');
  ok(/withProviderRetry\(/.test(desk), 'the autopilot wraps its provider call in the retry helper');
  ok(/describeProviderFailure\(/.test(desk), 'and every failure path goes through one vocabulary');
  ok((desk.match(/describeProviderFailure\(/g) || []).length >= 2, 'Topic Scout and the manual generator both use it');
  ok(/runProviderProbe/.test(desk) && /describeProviderProbe\(/.test(desk),
    'a failed run also asks the provider whether it can answer at all');
  ok(/ai-status&test=1/.test(desk), 'the probe is the server\'s own live connection test, not a client guess');
  ok(/Test AI provider/.test(desk), 'and the operator can run that probe any time from the card');
  const helper = readFileSync(join(root, 'src', 'seo-provider-failure.js'), 'utf8');
  ok(!/sleep\(/.test(helper.replace(/sleep: async|await sleep\(wait\)/g, '')), 'the helper only sleeps between attempts, never on the happy path');
  ok([...TRANSIENT_PROVIDER_STATES].every(s => !ACTION_REQUIRED_STATES.has(s)), 'no state is both "retry" and "owner must fix"');
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
