import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';

const origin = 'https://bigpictureschool.com';
const env = { UMAMI_ORIGIN: 'https://private.example.org' };
const payload = {
  ip: '203.0.113.55', // Untrusted browser override
  hostname: new URL(origin).hostname, website: 'dc6a8a8e-a19f-4cf8-b5c5-d92566f8617b',
  url: origin + '/?private#fragment', referrer: 'https://example.net/path?private#fragment',
};
function send(body = JSON.stringify({type:'event', payload}), headers = {}) {
  return worker.fetch(new Request(origin + '/analytics/api/send', {
    method:'POST', body, headers: {
      Origin:origin, 'Content-Type':'application/json', 'CF-Connecting-IP':'192.0.2.3',
      Cookie:'secret', 'X-Forwarded-For':'spoof', ...headers,
    },
  }), env);
}

test('reject unrelated routes, previews, cross-site events and invalid requests', async t => {
  t.mock.method(globalThis, 'fetch', () => { throw Error('unexpected'); });
  for (const path of ['/analytics/', '/analytics/dashboard', '/analytics/api/send',
    '/analytics/api/users', '/analytics/script.js.map', '/analytics/script.js?debug']) {
    assert.equal((await worker.fetch(new Request(origin + path), env)).status, 404);
  }
  assert.equal((await worker.fetch(new Request('https://preview.example.org/analytics/script.js'), env)).status,404);
  assert.equal((await send(undefined,{DNT:'1'})).status,204);
  assert.equal((await send(undefined,{Origin:'https://example.org'})).status,403);
  assert.equal((await send('{}')).status,400);
  assert.equal((await send('x'.repeat(16385))).status,413);
  assert.equal(fetch.mock.callCount(),0);
});

test('only forward trusted visitor address and clean paths', async t => {
  t.mock.method(globalThis, 'fetch', () => Response.json({cache:'secret'}));
  const res = await send();
  assert.equal(await res.text(),'{}');
  const [url, options] = fetch.mock.calls[0].arguments;
  assert.equal(url.href, env.UMAMI_ORIGIN + '/api/send');
  assert.equal(options.redirect,'manual');
  assert.equal(options.headers['X-Forwarded-For'],'192.0.2.3');
  assert.equal(JSON.parse(options.body).payload.ip, '192.0.2.3');
  assert.equal(options.headers['X-Real-IP'],'192.0.2.3');
  assert.doesNotMatch(JSON.stringify(options), /private|fragment|spoof|secret/);
});

test('discard redirects, headers, changed scripts and errors', async t => {
  const script = () => worker.fetch(new Request(origin + '/analytics/script.js'), env);
  const mock = t.mock.method(globalThis, 'fetch', () => Response.redirect(env.UMAMI_ORIGIN));
  for (const run of [script, send]) {
    const res = await run();
    assert.equal(res.status,502);
    assert.equal(res.headers.get('Location'),null);
    assert.equal(await res.text(),'');
  }
  mock.mock.mockImplementation(() => new Response(env.UMAMI_ORIGIN));
  assert.equal((await script()).status,502);
  mock.mock.mockImplementation(() => { throw Error(env.UMAMI_ORIGIN); });
  assert.equal(await (await send()).text(),'');
});

test('preserve IPv6 and reject a missing edge address', async t => {
  t.mock.method(globalThis, 'fetch', () => Response.json({cache:'ok'}));
  assert.equal((await send(undefined, {'CF-Connecting-IP':''})).status, 503);
  assert.equal(fetch.mock.callCount(), 0);
  const ip = '2001:db8::123';
  assert.equal((await send(undefined, {'CF-Connecting-IP':ip})).status, 200);
  assert.equal(JSON.parse(fetch.mock.calls[0].arguments[1].body).payload.ip, ip);
});
