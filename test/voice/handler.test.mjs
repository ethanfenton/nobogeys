// node --test test/voice/   — unit tests for netlify/functions/voice.mjs with mocked fetch + Blobs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, sanitizeActions, validateBody, LIMITS, MEM_LIMITS, DEFAULT_MODEL, FALLBACK_MODEL, config } from '../../netlify/functions/voice.mjs';

/* ---- mock Blobs store with etag / onlyIfMatch / onlyIfNew semantics ---- */
function mockStore() {
  const m = new Map(); let v = 0;
  return {
    m,
    async get(k) { return m.has(k) ? structuredClone(m.get(k).data) : null; },
    async getWithMetadata(k) { return m.has(k) ? { data: structuredClone(m.get(k).data), etag: m.get(k).etag, metadata: {} } : null; },
    async setJSON(k, data, o = {}) {
      if (o.onlyIfNew && m.has(k)) return { modified: false };
      if (o.onlyIfMatch && (!m.has(k) || m.get(k).etag !== o.onlyIfMatch)) return { modified: false };
      const etag = 'e' + (++v); m.set(k, { data, etag }); return { modified: true, etag };
    },
  };
}
const toolReply = (actions, model = DEFAULT_MODEL) => ({ status: 200, body: { id: 'msg', model, type: 'message', role: 'assistant', stop_reason: 'tool_use',
  content: [{ type: 'tool_use', id: 'tu1', name: 'log_round_actions', input: { actions } }] } });
function mockFetch(replies) {
  const calls = [];
  const fn = async (url, init) => {
    const body = JSON.parse(init.body); calls.push({ url, headers: init.headers, body });
    const r = typeof replies === 'function' ? replies(body, calls.length) : replies[Math.min(calls.length - 1, replies.length - 1)];
    if (r.throw) throw new Error('net');
    return new Response(typeof r.body === 'string' ? r.body : JSON.stringify(r.body), { status: r.status, headers: { 'content-type': 'application/json' } });
  };
  fn.calls = calls; return fn;
}
const env = (o = {}) => (k) => ({ NOBOGEYS_ANTHROPIC_KEY: 'sk-test-SECRET', ...o })[k];
let ipN = 0;
function req(body, { headers = {}, method = 'POST' } = {}) {
  return new Request('https://nobogeys.example/api/voice', { method, headers: { 'content-type': 'application/json', host: 'nobogeys.example', ...headers },
    body: method === 'POST' ? (typeof body === 'string' ? body : JSON.stringify(body)) : undefined });
}
const good = (t = '7 iron', extra = {}) => ({ transcript: t, context: { hole: 3, par: 4, deviceId: 'devABCDEF12', clubs: ['Driver', '7 iron', '56°'], ...extra } });
const ctx = () => ({ ip: '203.0.113.' + (++ipN) });

test('config: path, methods, rate limit', () => {
  assert.equal(config.path, '/api/voice');
  assert.deepEqual(config.method, ['POST', 'OPTIONS']);
  assert.deepEqual(config.rateLimit, { windowLimit: 30, windowSize: 60, aggregateBy: ['ip', 'domain'] });
});

test('happy path: tool_use parsed, sanitized, request shape correct, key only in header', async () => {
  const f = mockFetch([toolReply([{ type: 'score', score: 5 }, { type: 'putts', n: 2 }])]);
  const h = createHandler({ env: env(), fetch: f, store: mockStore() });
  const res = await h(req(good('I made a five, two putts')), ctx());
  assert.equal(res.status, 200);
  const j = await res.json();
  assert.deepEqual(j.actions, [{ type: 'score', score: 5 }, { type: 'putts', n: 2 }]);
  assert.equal(j.remaining, LIMITS.device - 1);
  assert.ok(!JSON.stringify(j).includes('SECRET'));
  const c = f.calls[0];
  assert.equal(c.url, 'https://api.anthropic.com/v1/messages');
  assert.equal(c.headers['x-api-key'], 'sk-test-SECRET');
  assert.equal(c.headers['anthropic-version'], '2023-06-01');
  assert.equal(c.body.model, DEFAULT_MODEL);
  assert.equal(c.body.temperature, 0);
  assert.equal(c.body.max_tokens, 400);
  assert.deepEqual(c.body.tool_choice, { type: 'tool', name: 'log_round_actions' });
  assert.equal(c.body.tools.length, 1);
  assert.match(c.body.messages[0].content, /Hole 3, par 4/);
  assert.match(c.body.messages[0].content, /I made a five, two putts/);
});

test('NOBOGEYS_MODEL env overrides model', async () => {
  const f = mockFetch([toolReply([{ type: 'undo' }])]);
  const h = createHandler({ env: env({ NOBOGEYS_MODEL: 'claude-x' }), fetch: f, store: mockStore() });
  await h(req(good('undo')), ctx());
  assert.equal(f.calls[0].body.model, 'claude-x');
});

test('model not found (404) → retries once with fallback model', async () => {
  const f = mockFetch([{ status: 404, body: { type: 'error', error: { type: 'not_found_error', message: 'model: claude-haiku-4-5-20251001' } } },
    toolReply([{ type: 'nav', delta: 1 }], FALLBACK_MODEL)]);
  const h = createHandler({ env: env(), fetch: f, store: mockStore() });
  const res = await h(req(good('next hole')), ctx());
  assert.equal(res.status, 200);
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[1].body.model, FALLBACK_MODEL);
  const j = await res.json();
  assert.deepEqual(j.actions, [{ type: 'nav', delta: 1 }]);
  assert.equal(j.model, FALLBACK_MODEL);
});

test('garbage / non-tool / error responses → 502, never crash', async () => {
  for (const r of [{ status: 200, body: '<<<not json' }, { status: 200, body: { content: [{ type: 'text', text: 'Sure! here is an essay' }] } },
    { status: 200, body: { content: [{ type: 'tool_use', name: 'log_round_actions', input: null }] } }, { status: 500, body: { error: {} } }, { throw: true }]) {
    const h = createHandler({ env: env(), fetch: mockFetch([r]), store: mockStore() });
    const res = await h(req(good()), ctx());
    assert.equal(res.status, 502, JSON.stringify(r));
    const j = await res.json(); assert.ok(j.error);
  }
  const h = createHandler({ env: env(), fetch: mockFetch([{ status: 529, body: { error: { type: 'overloaded_error' } } }]), store: mockStore() });
  assert.equal((await h(req(good()), ctx())).status, 503);
});

test('missing key → 503 voice AI not configured; OPTIONS probe reports it', async () => {
  const h = createHandler({ env: () => undefined, fetch: mockFetch([]), store: mockStore() });
  const res = await h(req(good()), ctx());
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: 'voice AI not configured' });
  const o = await h(req(null, { method: 'OPTIONS' }), ctx());
  assert.equal(o.status, 204); assert.equal(o.headers.get('x-nobogeys-voice'), 'off');
  assert.equal(o.headers.get('access-control-allow-origin'), null);
  const o2 = await createHandler({ env: env(), store: mockStore() })(req(null, { method: 'OPTIONS' }), ctx());
  assert.equal(o2.headers.get('x-nobogeys-voice'), 'ready');
});

test('input validation', async () => {
  const f = mockFetch([toolReply([{ type: 'undo' }])]);
  const h = createHandler({ env: env(), fetch: f, store: mockStore() });
  const bad = ['not json', JSON.stringify([1]), JSON.stringify({ transcript: '', context: { deviceId: 'devABCDEF12' } }),
    JSON.stringify({ transcript: 5, context: { deviceId: 'devABCDEF12' } }), JSON.stringify({ transcript: 'hi', context: {} }),
    JSON.stringify({ transcript: 'hi', context: { deviceId: 'x'.repeat(65) } }), JSON.stringify({ transcript: 'hi', context: { deviceId: 'bad id!' } })];
  for (const b of bad) assert.equal((await h(req(b), ctx())).status, 400, b);
  assert.equal((await h(req(JSON.stringify({ transcript: 'x'.repeat(9000), context: { deviceId: 'devABCDEF12' } })), ctx())).status, 413);
  assert.equal(f.calls.length, 0, 'invalid requests never reach the model');
  // long transcript is truncated to 400 chars; bad context types dropped/clamped
  const v = validateBody({ transcript: 'a'.repeat(1000), context: { deviceId: 'devABCDEF12', hole: '99', par: 'x', club: { a: 1 }, clubs: 'Driver', lastShot: { club: '7 iron', ctx: { lie: 'moon', exclude: true } } } });
  assert.equal(v.transcript.length, 400);
  assert.equal(v.context.hole, 18); assert.equal(v.context.par, undefined); assert.equal(v.context.club, undefined); assert.equal(v.context.clubs, undefined);
  assert.deepEqual(v.context.lastShot, { club: '7 iron', ctx: { exclude: true, weight: 0 } });
  assert.equal((await h(req(good(), { method: 'GET' }), ctx())).status, 405);
});

test('same-origin only', async () => {
  const h = createHandler({ env: env(), fetch: mockFetch([toolReply([{ type: 'undo' }])]), store: mockStore() });
  assert.equal((await h(req(good(), { headers: { origin: 'https://evil.example' } }), ctx())).status, 403);
  assert.equal((await h(req(good(), { headers: { 'sec-fetch-site': 'cross-site' } }), ctx())).status, 403);
  const ok = await h(req(good(), { headers: { origin: 'https://nobogeys.example', 'sec-fetch-site': 'same-origin' } }), ctx());
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('access-control-allow-origin'), null);
});

test('whitelist: drops unexpected actions/fields, clamps numbers, canonical clubs', () => {
  const out = sanitizeActions([
    { type: 'shot', club: '7i' }, { type: 'shot', club: 'banana' }, { type: 'shot', club: 'sand wedge' }, { type: 'shot', club: '56 degree' },
    { type: 'score', score: 99 }, { type: 'putts', n: -3 }, { type: 'penalty' }, { type: 'fairway', value: 'moon' },
    { type: 'nav', delta: 5 }, { type: 'nav', hole: 40 }, { type: 'note', ctx: { exclude: true, reason: 'tree '.repeat(40), lie: 'lava', evil: '<script>' } },
    { type: 'aim', where: 'left-edge' }, { type: 'run_shell', cmd: 'rm -rf' }, { type: 'unknown', say: 'x' }, 'junk', null,
  ], ['Driver', '7 iron']);
  assert.deepEqual(out[0], { type: 'shot', club: '7 iron' });
  assert.deepEqual(out[1], { type: 'shot', club: 'SW' });
  assert.deepEqual(out[2], { type: 'shot', club: '56°' });
  assert.deepEqual(out[3], { type: 'score', score: 15 });
  assert.deepEqual(out[4], { type: 'putts', n: 0 });
  assert.deepEqual(out[5], { type: 'penalty', n: 1, kind: null });
  assert.deepEqual(out[6], { type: 'nav', hole: 18 });
  assert.equal(out[7].type, 'note'); assert.equal(out[7].target, 'last');
  assert.deepEqual(Object.keys(out[7].ctx).sort(), ['exclude', 'reason', 'weight']);
  assert.equal(out[7].ctx.weight, 0); assert.ok(out[7].ctx.reason.length <= 60);
  assert.equal(out.length, 8, 'output capped at 8 actions');
  assert.deepEqual(sanitizeActions([{ type: 'aim', where: 'left-edge' }, { type: 'aim', where: 'the moon' }, { type: 'run_shell', cmd: 'rm -rf' }, { type: 'unknown', say: 'x' }, 'junk', null]),
    [{ type: 'aim', where: 'left-edge' }], 'unknown dropped when real actions exist; run_shell/junk dropped');
  assert.deepEqual(sanitizeActions([{ type: 'unknown', say: 'I can only log golf.' }]), [{ type: 'unknown', say: 'I can only log golf.' }]);
  assert.equal(sanitizeActions('nope')[0].type, 'unknown');
  assert.equal(sanitizeActions(new Array(50).fill({ type: 'undo' })).length, 8);
});

test('limit: per device 120/day → 429 with retryAfter; resets next UTC day', async () => {
  const store = mockStore(); let now = Date.UTC(2026, 11, 26, 18, 0, 0);
  const h = createHandler({ env: env(), fetch: mockFetch([toolReply([{ type: 'undo' }])]), store, now: () => now,
    limits: { ...LIMITS, burst: 1e9 } });
  let last;
  for (let i = 0; i < LIMITS.device; i++) { last = await h(req(good()), ctx()); assert.equal(last.status, 200, 'call ' + i); }
  assert.equal((await last.json()).remaining, 0);
  const r = await h(req(good()), ctx());
  assert.equal(r.status, 429);
  const j = await r.json(); assert.equal(j.scope, 'device'); assert.equal(j.retryAfter, 6 * 3600); assert.ok(j.error);
  assert.equal(r.headers.get('retry-after'), String(6 * 3600));
  now += 7 * 3600 * 1000;
  assert.equal((await h(req(good()), ctx())).status, 200);
});

test('limit: per IP 150/day across many devices', async () => {
  const store = mockStore();
  const h = createHandler({ env: env(), fetch: mockFetch([toolReply([{ type: 'undo' }])]), store, limits: { ...LIMITS, burst: 1e9 } });
  for (let i = 0; i < LIMITS.ip; i++) assert.equal((await h(req(good('undo', { deviceId: 'dev' + String(i).padStart(6, '0') })), { ip: '198.51.100.7' })).status, 200);
  const r = await h(req(good('undo', { deviceId: 'devFRESH999' })), { ip: '198.51.100.7' });
  assert.equal(r.status, 429); assert.equal((await r.json()).scope, 'ip');
  assert.equal((await h(req(good('undo', { deviceId: 'devFRESH999' })), { ip: '198.51.100.8' })).status, 200);
  assert.ok(![...store.m.keys()].some(k => k.includes('198.51.100')), 'IPs stored only as hashes');
});

test('limit: global 2000/day (small limits injected)', async () => {
  const store = mockStore();
  const h = createHandler({ env: env(), fetch: mockFetch([toolReply([{ type: 'undo' }])]), store, limits: { ...LIMITS, global: 5 } });
  for (let i = 0; i < 5; i++) assert.equal((await h(req(good('undo', { deviceId: 'devGLOB0' + i })), ctx())).status, 200);
  const r = await h(req(good('undo', { deviceId: 'devGLOBzz' })), ctx());
  assert.equal(r.status, 429); assert.equal((await r.json()).scope, 'global');
  assert.equal(LIMITS.global, 2000); assert.equal(LIMITS.device, 120); assert.equal(LIMITS.ip, 150);
});

test('limit: burst 30 per 10 min per device', async () => {
  let now = Date.UTC(2026, 11, 26, 18, 0, 0);
  const h = createHandler({ env: env(), fetch: mockFetch([toolReply([{ type: 'undo' }])]), store: mockStore(), now: () => now });
  for (let i = 0; i < LIMITS.burst; i++) assert.equal((await h(req(good()), ctx())).status, 200);
  const r = await h(req(good()), ctx());
  assert.equal(r.status, 429); const j = await r.json(); assert.equal(j.scope, 'burst'); assert.equal(j.retryAfter, 600);
  now += 600 * 1000;
  assert.equal((await h(req(good()), ctx())).status, 200);
});

test('concurrent requests are counted exactly (etag retries)', async () => {
  const store = mockStore();
  const h = createHandler({ env: env(), fetch: mockFetch([toolReply([{ type: 'undo' }])]), store });
  await Promise.all(Array.from({ length: 10 }, () => h(req(good()), ctx())));
  const k = [...store.m.keys()].find(k => k.endsWith('/dev/devABCDEF12') && k.startsWith('day/'));
  assert.equal(store.m.get(k).data.n, 10);
});

test('Blobs failure falls back to in-memory counters (still 200)', async () => {
  const broken = { get: async () => { throw new Error('blobs down'); }, getWithMetadata: async () => { throw new Error('x'); }, setJSON: async () => { throw new Error('x'); } };
  const h = createHandler({ env: env(), fetch: mockFetch([toolReply([{ type: 'undo' }])]), store: broken });
  assert.equal((await h(req(good('undo', { deviceId: 'devMEMORY1' })), ctx())).status, 200);
});

test('race: 60 concurrent requests from one device never exceed the burst limit (CAS)', async () => {
  const base = mockStore(); const slow = { ...base, m: base.m,
    get: async (k) => { await new Promise(r => setTimeout(r, 10)); return base.get(k); },
    getWithMetadata: async (k) => { await new Promise(r => setTimeout(r, 10)); return base.getWithMetadata(k); },
    setJSON: async (k, d, o) => { await new Promise(r => setTimeout(r, 10)); return base.setJSON(k, d, o); } };
  const h = createHandler({ env: env(), fetch: mockFetch([toolReply([{ type: 'undo' }])]), store: slow });
  const rs = await Promise.all(Array.from({ length: 60 }, () => h(req(good('undo', { deviceId: 'devRACE001' })), { ip: '192.0.2.9' })));
  const ok = rs.filter(r => r.status === 200).length;
  assert.ok(ok <= LIMITS.burst, ok + ' succeeded'); assert.ok(ok > 0);
});

test('Blobs down: memory fallback uses conservative caps', async () => {
  assert.equal(MEM_LIMITS.global, 300);
  const broken = { get: async () => { throw new Error('down'); }, getWithMetadata: async () => { throw new Error('down'); }, setJSON: async () => { throw new Error('down'); } };
  const h = createHandler({ env: env(), fetch: mockFetch([toolReply([{ type: 'undo' }])]), store: broken, memLimits: { ...MEM_LIMITS, global: 3, burst: 99, device: 99, ip: 99 } });
  const codes = [];
  for (let i = 0; i < 5; i++) codes.push((await h(req(good('undo', { deviceId: 'devMEMCAP' + i })), ctx())).status);
  assert.deepEqual(codes.slice(-2), [429, 429]);
});

test('v5: server whitelist for penalty kind/strokes and ctx.shape; prompt + schema mention them', async () => {
  assert.deepEqual(sanitizeActions([{ type: 'penalty', n: 1, kind: 'hazard' }, { type: 'penalty', n: 9, kind: 'ob' }, { type: 'penalty', kind: 'moon' }]),
    [{ type: 'penalty', n: 1, kind: 'hazard' }, { type: 'penalty', n: 2, kind: 'ob' }, { type: 'penalty', n: 1, kind: null }]);
  assert.deepEqual(sanitizeActions([{ type: 'note', ctx: { shape: 'pull', intended: 'draw' } }, { type: 'note', ctx: { shape: 'wobble' } }]),
    [{ type: 'note', target: 'last', ctx: { shape: 'pull', intended: 'draw' } }]);
  const f = mockFetch([toolReply([{ type: 'penalty', n: 1, kind: 'unplayable' }])]);
  const h = createHandler({ env: env(), fetch: f, store: mockStore() });
  const j = await (await h(req(good('unplayable, taking a drop')), ctx())).json();
  assert.deepEqual(j.actions, [{ type: 'penalty', n: 1, kind: 'unplayable' }]);
  const b = f.calls[0].body, item = b.tools[0].input_schema.properties.actions.items.properties;
  assert.deepEqual(item.kind.enum, ['hazard', 'ob', 'unplayable', 'lost']);
  assert.deepEqual(item.ctx.properties.shape.enum, ['slice', 'hook', 'push', 'pull', 'straight']);
  assert.match(b.system, /out of bounds = 1 stroke plus distance/);
});
