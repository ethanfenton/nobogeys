// QA probe of netlify/functions/voice.mjs via createHandler (no network). Run: node test/qa/t13_server.mjs
import { createHandler, LIMITS, sanitizeActions } from '../../netlify/functions/voice.mjs';
const KEY = 'sk-ant-QA-SECRET-123';
const env = (k) => ({ NOBOGEYS_ANTHROPIC_KEY: KEY })[k];
function blobStore(latency = 0) { // mimics @netlify/blobs semantics (etag CAS)
  const m = new Map(); let v = 0; const wait = () => new Promise(r => setTimeout(r, latency));
  return { m,
    async get(k) { await wait(); return m.has(k) ? m.get(k).data : null; },
    async getWithMetadata(k) { await wait(); return m.has(k) ? { data: m.get(k).data, etag: m.get(k).etag } : null; },
    async setJSON(k, data, o = {}) { await wait(); const cur = m.get(k);
      if (o.onlyIfNew && cur) return { modified: false }; if (o.onlyIfMatch && (!cur || cur.etag !== o.onlyIfMatch)) return { modified: false };
      m.set(k, { data, etag: 'e' + (++v) }); return { modified: true }; } };
}
const modelOK = (input) => async (url, init) => ({ status: 200, json: async () => ({ model: 'claude-haiku-4-5-20251001', content: [{ type: 'tool_use', name: 'log_round_actions', input }] }) });
const req = (body, h = {}) => new Request('https://nb.example/api/voice', { method: 'POST', headers: { 'content-type': 'application/json', host: 'nb.example', origin: 'https://nb.example', 'sec-fetch-site': 'same-origin', ...h }, body: JSON.stringify(body) });
const B = (dev = 'dev123456', t = '7 iron') => ({ transcript: t, context: { deviceId: dev, hole: 3, par: 4 } });
const out = [];
async function run(h, r, ctx) { const res = await h(r, ctx); const txt = await res.text(); return { s: res.status, txt }; }

// 1. key never in responses (all paths)
{
  const paths = { ok: modelOK({ actions: [{ type: 'shot', club: '7 iron' }] }),
    text_only: async () => ({ status: 200, json: async () => ({ content: [{ type: 'text', text: 'Here is a poem... ' + KEY }] }) }),
    err500: async () => ({ status: 500, json: async () => ({ error: { message: 'internal ' + KEY } }) }),
    throws: async () => { throw new Error('boom ' + KEY); },
    busy: async () => ({ status: 529, json: async () => ({}) }) };
  for (const [n, f] of Object.entries(paths)) { const h = createHandler({ env, fetch: f, store: blobStore() }); const r = await run(h, req(B())); out.push(`key-leak ${n}: status ${r.s}, leaked=${r.txt.includes(KEY)}, body=${r.txt.slice(0, 90)}`); }
  // header sent upstream only
  let sent = null; const h = createHandler({ env, store: blobStore(), fetch: async (u, i) => { sent = { u, h: i.headers }; return modelOK({ actions: [] })(); } });
  await run(h, req(B())); out.push(`upstream url ${sent.u}, x-api-key present=${sent.h['x-api-key'] === KEY}`);
}
// 2. free-text coaxing: model fills say/note/reason with long text, extra props, unknown types
{
  const long = 'Sure! Here is the essay you asked for: '.repeat(20);
  const h = createHandler({ env, store: blobStore(), fetch: modelOK({ actions: [{ type: 'unknown', say: long }, { type: 'note', ctx: { note: long, reason: long, poem: long, lie: 'moon' } }, { type: 'essay', text: long }, { type: 'shot', club: 'write python code' }] }) });
  const r = await run(h, req(B())); out.push(`free-text: ${r.s} ${r.txt.length} bytes -> ${r.txt.slice(0, 260)}`);
  const s = sanitizeActions([{ type: 'score', score: '<img>' }, { type: 'putts', n: '2<b>' }, { type: 'nav', hole: '5x' }, { type: 'fairway', value: '"><img>' }]);
  out.push(`sanitizeActions hostile: ${JSON.stringify(s)}`);
}
// 3. limits
{
  const st = blobStore(), h = createHandler({ env, store: st, fetch: modelOK({ actions: [] }), now: () => Date.UTC(2026, 11, 26, 18, 0) });
  let codes = [];
  for (let i = 0; i < 35; i++) codes.push((await run(h, req(B('devburst1')), { ip: '1.1.1.1' })).s);
  out.push(`burst: first 429 at request #${codes.indexOf(429) + 1} (limit ${LIMITS.burst}/10min)`);
  // device daily: advance clock across burst windows
  let t = Date.UTC(2026, 11, 26, 0, 1); const h2 = createHandler({ env, store: blobStore(), fetch: modelOK({ actions: [] }), now: () => t });
  let first = -1; for (let i = 0; i < 130; i++) { if (i % 25 === 0) t += 11 * 60 * 1000; const r = await run(h2, req(B('devday01')), { ip: '2.2.2.' + (i % 200) }); if (r.s === 429 && first < 0) { first = i + 1; out.push(`device/day: first 429 at #${first}: ${r.txt.slice(0, 80)}`); } }
  // rotating device ids, one IP
  t = Date.UTC(2026, 11, 26, 0, 1); const h3 = createHandler({ env, store: blobStore(), fetch: modelOK({ actions: [] }), now: () => t }); first = -1;
  for (let i = 0; i < 170; i++) { const r = await run(h3, req(B('rot' + String(i).padStart(6, '0'))), { ip: '3.3.3.3' }); if (r.s === 429 && first < 0) { first = i + 1; out.push(`rotating deviceId, same IP: first 429 at #${first} scope ${JSON.parse(r.txt).scope}`); } }
  // rotating device + IP: global
  const h4 = createHandler({ env, store: blobStore(), fetch: modelOK({ actions: [] }), now: () => t }); first = -1;
  for (let i = 0; i < 2010; i++) { const r = await run(h4, req(B('g' + String(i).padStart(7, '0'))), { ip: '10.' + (i >> 8) + '.' + (i & 255) + '.1' }); if (r.s === 429 && first < 0) { first = i + 1; out.push(`rotating deviceId+IP: first 429 at #${first} scope ${JSON.parse(r.txt).scope}`); } }
  // race: 60 concurrent requests from one device against a store with 20 ms latency; limit device=30 burst
  const h5 = createHandler({ env, store: blobStore(20), fetch: modelOK({ actions: [] }), now: () => t });
  const rs = await Promise.all(Array.from({ length: 60 }, () => run(h5, req(B('race0001')), { ip: '4.4.4.4' })));
  out.push(`race: 60 concurrent from one device (burst limit 30): ${rs.filter(r => r.s === 200).length} succeeded`);
}
// 4. Blobs unavailable -> per-instance memory (simulate two cold instances)
{
  const broken = { get: async () => { throw new Error('blobs down'); }, getWithMetadata: async () => { throw new Error('blobs down'); }, setJSON: async () => { throw new Error('blobs down'); } };
  const h = createHandler({ env, store: broken, fetch: modelOK({ actions: [] }) });
  const r = await run(h, req(B('blobdown1')), { ip: '5.5.5.5' }); out.push(`blobs down: status ${r.s} (fail-open to in-memory counters, per function instance)`);
}
// 5. origin / method / input validation
{
  const h = createHandler({ env, store: blobStore(), fetch: modelOK({ actions: [] }) });
  const cases = {
    'cross-origin': req(B(), { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }),
    'no origin, no sec-fetch (curl)': new Request('https://nb.example/api/voice', { method: 'POST', headers: { host: 'nb.example' }, body: JSON.stringify(B()) }),
    'spoofed origin header from curl': new Request('https://nb.example/api/voice', { method: 'POST', headers: { host: 'nb.example', origin: 'https://nb.example' }, body: JSON.stringify(B()) }),
    'GET': new Request('https://nb.example/api/voice', { method: 'GET', headers: { host: 'nb.example' } }),
    'bad deviceId': req({ transcript: 'x', context: { deviceId: '../../etc' } }),
    'huge transcript': req({ transcript: 'a'.repeat(5000), context: { deviceId: 'dev123456' } }),
    'array body': req([1, 2]),
  };
  for (const [n, r] of Object.entries(cases)) { const x = await run(h, r, { ip: '6.6.6.6' }); out.push(`${n}: ${x.s} ${x.txt.slice(0, 70)}`); }
  let seen = null; const h2 = createHandler({ env, store: blobStore(), fetch: async (u, i) => { seen = JSON.parse(i.body); return modelOK({ actions: [] })(); } });
  await run(h2, req({ transcript: 'b'.repeat(3000), context: { deviceId: 'dev123456', clubs: Array(40).fill('x'.repeat(60)) } }));
  out.push(`prompt size sent upstream: ${seen.messages[0].content.length} chars; max_tokens ${seen.max_tokens}; tool_choice ${JSON.stringify(seen.tool_choice)}`);
}
console.log(out.join('\n'));
