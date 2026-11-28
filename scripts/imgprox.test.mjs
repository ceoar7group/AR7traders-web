// The photograph proxy (npm run test:imgprox) — and the guard on what the 3D
// walkaround is allowed to be.
//
// 2026-11-29. The proxy exists for one reason: the listing photographs come from
// picture1.goo-net.com, which sends no CORS headers, so a WebGL texture cannot
// read the pixels. It is public (an <img> and a texture have no session), which
// makes it exactly the kind of endpoint that must be small and paranoid.
//
// The second half of this file pins the owner's 2026-11-29 correction: "its very
// bad, its not combining all images to build a complete car 3d walkaround, also
// i dont need photgraphs section in 3d walkaround". The single-photograph depth
// experiment is gone and must not come back, and the overlay must never contain
// a photograph slideshow again.
let pass = 0, fail = 0;
const say = s => process.stdout.write(s + '\n');
const bad = s => process.stderr.write(s + '\n');
const ok = (cond, msg) => { if (cond) { pass++; say('  ✓ ' + msg); } else { fail++; bad('  ✗ ' + msg); } };
import { createRequire } from 'node:module';
const nodeRequire = createRequire(import.meta.url);
const read = p => nodeRequire('node:fs').readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const exists = p => nodeRequire('node:fs').existsSync(new URL(`../${p}`, import.meta.url));

const { proxyHostAllowed, imageProxy, default: handler } = await import('../api/site-content.js');

say('\n1) only the listed hosts, and only pictures');
{
  ok(proxyHostAllowed('https://picture1.goo-net.com/7000707521/30260814/J/x.jpg'), 'the listing CDN is allowed');
  ok(proxyHostAllowed('https://xzwegezqfmfxrlxrzawl.supabase.co/storage/v1/object/public/a.webp'), 'our own storage is allowed');
  ok(proxyHostAllowed('https://ar7traders.com/assets/a.webp'), 'and our own site');
  ok(!proxyHostAllowed('https://evil.example/x.jpg'), 'anything else is refused');
  ok(!proxyHostAllowed('http://127.0.0.1:8080/x.jpg'), 'and localhost is refused');
  ok(!proxyHostAllowed('https://169.254.169.254/latest/meta-data/'), 'and the cloud metadata address');
  ok(!proxyHostAllowed('file:///etc/passwd') && !proxyHostAllowed('javascript:alert(1)'), 'no other schemes');
  ok(!proxyHostAllowed('not a url'), 'and no junk');
}

const parse = body => {
  if (typeof body !== 'string') return body;
  try { return JSON.parse(body); } catch { return body; }
};
const call = (query, injected = {}) => new Promise(resolve => {
  const res = {
    statusCode: 200, headers: {},
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(c) { this.statusCode = c; return this; },
    json(body) { resolve({ statusCode: this.statusCode, headers: this.headers, body: parse(body) }); },
    send(body) { resolve({ statusCode: this.statusCode, headers: this.headers, body: parse(body) }); },
    end(body) { resolve({ statusCode: this.statusCode, headers: this.headers, body: parse(body) }); }
  };
  imageProxy({ query, method: 'GET' }, res, injected);
});

say('\n2) the bytes come back with what a texture needs');
{
  const upstream = bytes => ({
    ok: true, status: 200, url: 'https://picture1.goo-net.com/x.jpg',
    headers: { get: k => (k.toLowerCase() === 'content-type' ? 'image/jpeg' : null) },
    arrayBuffer: async () => new Uint8Array(bytes).buffer
  });
  const good = await call({ imgprox: 'https://picture1.goo-net.com/x.jpg' }, { fetch: async () => upstream(1024) });
  ok(good.statusCode === 200, 'a listing photograph comes back through the proxy');
  ok(good.headers['access-control-allow-origin'] === '*', 'with CORS open, so a WebGL texture may read it');
  ok(/max-age=\d+/.test(good.headers['cache-control'] || ''), 'and a cache header, so it is fetched once');
  ok(good.headers['content-type'] === 'image/jpeg', 'the type is passed through');

  const refused = await call({ imgprox: 'https://evil.example/x.jpg' }, { fetch: async () => upstream(10) });
  ok(refused.statusCode === 403, 'a host off the list is refused before any fetch');

  const notImage = await call({ imgprox: 'https://picture1.goo-net.com/x.jpg' }, {
    fetch: async () => ({ ...upstream(10), headers: { get: () => 'text/html' } })
  });
  ok(notImage.statusCode === 415, 'a non-image is refused');

  const escaped = await call({ imgprox: 'https://picture1.goo-net.com/x.jpg' }, {
    fetch: async () => ({ ...upstream(10), url: 'https://evil.example/x.jpg' })
  });
  ok(escaped.statusCode === 403, 'a redirect off the allow-list is refused rather than followed');

  const huge = await call({ imgprox: 'https://picture1.goo-net.com/x.jpg' }, {
    fetch: async () => ({ ...upstream(0), arrayBuffer: async () => new Uint8Array(9 * 1024 * 1024).buffer })
  });
  ok(huge.statusCode === 413, 'an oversized file is refused, not buffered forever');

  const down = await call({ imgprox: 'https://picture1.goo-net.com/x.jpg' }, { fetch: async () => { throw new Error('offline'); } });
  ok(down.statusCode === 502 && /could not be fetched/i.test(down.body.error), 'a network failure is reported, not thrown');

  const viaHandler = await new Promise(resolve => {
    const res = {
      statusCode: 200, headers: {},
      setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
      status(c) { this.statusCode = c; return this; },
      json(body) { resolve({ statusCode: this.statusCode, body: parse(body) }); },
      send(body) { resolve({ statusCode: this.statusCode, body }); },
      end(body) { resolve({ statusCode: this.statusCode, body: parse(body) }); }
    };
    handler({ method: 'GET', query: { imgprox: 'https://picture1.goo-net.com/x.jpg' }, headers: {}, body: null }, res, { fetch: async () => upstream(64) })
      .catch(error => resolve({ statusCode: 500, body: { error: error.message } }));
  });
  ok(viaHandler.statusCode === 200, 'and the handler dispatches it without requiring a signed-in user');
}

say('\n3) the single-photograph depth experiment is gone, and stays gone');
{
  ok(!exists('src/depth-view.jsx'), 'the depth viewer file is deleted, not merely unhooked');
  ok(!exists('src/depth-photo.js'), 'and so is its helper');
  ok(!exists('src/spin-frames.js'), 'and the frame-by-frame slideshow engine with it');
  const spin = read('src/spin-view.jsx');
  const page = read('src/inner-page.jsx');
  ok(!/DepthView|depth-view|depth-photo/.test(spin), 'the overlay no longer imports or mounts it');
  ok(/depth experiment/i.test(spin), 'and the file says why, so nobody resurrects it by accident');
  ok(!/<img/.test(spin) && !/spin-scrub/.test(spin) && !/spin-badge/.test(spin),
    'and the overlay contains no photograph slideshow at all — "i dont need slide show of the cars pics"');
  ok(/3D walkaround/.test(page) && /<Rotate3d\/> 3D walkaround/.test(page),
    'the page button says 3D walkaround, because that is what it opens');
  ok(/all \{count \|\| 'the'\} photographs/.test(spin),
    'the waiting panel says the model is built from all of this car’s photographs');
  ok(/onViewPhotos/.test(spin) && /setZoomOpen\(true\)/.test(page),
    'and the photographs stay reachable — on the page, behind the overlay, where they belong');
}

say('');
say(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
