const site = 'https://bigpictureschool.com';
const website = 'dc6a8a8e-a19f-4cf8-b5c5-d92566f8617b';
// Fail closed if the upstream changes. Review new releases before changing this digest.
const digest = '8c5e17520ac5466715840b532e861f07813f2eda6273ad1a3aaedbfde68eefa3';

function reply(status, body = null, type = 'text/plain') {
  return new Response(body, { status, headers: {
    'Content-Type': type,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'same-origin',
  }});
}

export default {
  async fetch(request, env) {
    try {
      const url = new URL(request.url);
      const script = url.pathname === '/analytics/script.js' && request.method === 'GET';
      const event = url.pathname === '/analytics/api/send' && request.method === 'POST';
      if (url.origin !== site || url.search || !(script || event)) return reply(404);
      if (request.headers.get('DNT') === '1') return reply(204);

      const upstream = new URL(env.UMAMI_ORIGIN);
      if (upstream.protocol !== 'https:' || upstream.origin === site ||
          upstream.href !== upstream.origin + '/') return reply(503);
      const options = { redirect: 'manual', signal: AbortSignal.timeout(8000) };
      if (script) {
        const res = await fetch(new URL('/script.js', upstream), options);
        if (res.status !== 200) return reply(502);
        const bytes = await res.arrayBuffer();
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
        if (Array.from(hash, b => b.toString(16).padStart(2, '0')).join('') !== digest)
          return reply(502);
        return reply(200, bytes, 'application/javascript');
      }

      if (request.headers.get('Origin') !== site ||
          !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || ''))
        return reply(403);
      const reader = request.body?.getReader();
      if (!reader) return reply(400);
      const bytes = new Uint8Array(16384);
      let size = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (size + value.length > bytes.length) {
          reader.cancel();
          return reply(413);
        }
        bytes.set(value, size);
        size += value.length;
      }
      let data;
      try {
        data = JSON.parse(new TextDecoder().decode(bytes.subarray(0, size)));
      } catch {
        return reply(400);
      }
      const p = data?.payload;
      if (data?.type !== 'event' || p?.website !== website || p.hostname !== url.hostname ||
          typeof p.url !== 'string' || !p.url.startsWith(site + '/')) return reply(400);
      const page = new URL(p.url);
      const payload = { website, hostname: url.hostname, url: site + page.pathname };
      for (const field of ['title', 'screen', 'language']) {
        if (typeof p[field] === 'string') payload[field] = p[field];
      }
      if (p.referrer) {
        const ref = new URL(p.referrer, site);
        if (['http:', 'https:'].includes(ref.protocol))
          payload.referrer = (ref.origin === site ? '' : ref.origin) + ref.pathname;
      }

      // Use only the edge-provided IP. Never append a client forwarding chain.
      const ip = request.headers.get('CF-Connecting-IP');
      if (!ip) return reply(503);
      // Umami 3.5.1 uses payload.ip for GeoIP instead of cross-zone CDN headers.
      // Set this only on the upstream request, never from the browser JSON.
      payload.ip = ip;
      const res = await fetch(new URL('/api/send', upstream), {
        ...options, method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'User-Agent': request.headers.get('User-Agent') || '',
          'X-Forwarded-For': ip, 'X-Real-IP': ip,
          'X-Umami-Website-Id': website, 'X-Umami-Hostname': url.hostname,
        },
        body: JSON.stringify({ type: 'event', payload }),
      });
      if (!res.ok) return reply(502);
      const result = await res.json();
      if (!result || result.error || result.disabled) return reply(502);
      // Static pages send one event per document. Keep all session tokens private.
      return reply(200, '{}', 'application/json');
    } catch {
      return reply(502);
    }
  },
};
