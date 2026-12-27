// node --test test/voice/   — js/voice.js (NBVoice) fallback + server paths with a mocked fetch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

globalThis.NBCore = require('../../js/core.js');
const ls = new Map();
globalThis.localStorage = { getItem: k => ls.has(k) ? ls.get(k) : null, setItem: (k, v) => ls.set(k, String(v)) };
let onLine = true;
Object.defineProperty(globalThis, 'navigator', { value: { get onLine() { return onLine; } }, configurable: true });
const V = require('../../js/voice.js');
const reset = () => Object.assign(V._state, { ok: null, at: 0, remaining: null, limitedUntil: 0, lastError: null, probing: null });

let calls = [];
const respond = (fn) => { calls = []; globalThis.fetch = async (url, init) => { calls.push({ url, init }); return fn(url, init); }; };
const J = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

test('deviceId: stable, valid, stored in prefs (localStorage fallback)', () => {
  const a = V.deviceId(), b = V.deviceId();
  assert.equal(a, b); assert.match(a, /^[A-Za-z0-9_-]{6,64}$/);
  assert.equal(JSON.parse(ls.get('nb.device')), a);
});

test('deviceId uses NBStore when present', () => {
  const p = {}; globalThis.NBStore = { pref: (k, f) => (k in p ? p[k] : f), setPref: (k, v) => { p[k] = v; } };
  p.device = 'devFromStore1';
  assert.equal(V.deviceId(), 'devFromStore1');
  delete globalThis.NBStore;
});

test('server unreachable → local parse mapped to actions + raw transcript note', async () => {
  reset(); respond(() => { throw new TypeError('Failed to fetch'); });
  const r = await V.interpret('bogey, two putts', { hole: 4, par: 4 });
  assert.equal(r.source, 'local');
  assert.deepEqual(r.actions, [{ type: 'score', score: 5 }, { type: 'putts', n: 2 }, { type: 'note', target: 'last', ctx: { transcript: 'bogey, two putts' } }]);
  assert.equal(calls[0].url, '/api/voice');
  const body = JSON.parse(calls[0].init.body);
  assert.equal(body.transcript, 'bogey, two putts'); assert.equal(body.context.hole, 4); assert.match(body.context.deviceId, /^[A-Za-z0-9_-]+$/);
  assert.equal(V.available(), false);
  // known-down server is skipped for a minute (no 6 s wait each time)
  const r2 = await V.interpret('next hole', { par: 4 });
  assert.equal(calls.length, 1); assert.deepEqual(r2.actions, [{ type: 'nav', delta: 1 }]);
});

test('local mapping covers every parseCommand field', () => {
  const m = (t, par = 4) => V.fromParse(NBCore.parseCommand(t, par), t);
  assert.deepEqual(m('undo'), [{ type: 'undo' }]);
  assert.deepEqual(m('previous hole'), [{ type: 'nav', delta: -1 }]);
  assert.deepEqual(m('go to hole seven'), [{ type: 'nav', hole: 7 }]);
  assert.deepEqual(m('7 iron'), [{ type: 'shot', club: '7 iron' }, { type: 'note', target: 'current', ctx: { transcript: '7 iron' } }]);
  assert.deepEqual(m('one penalty'), [{ type: 'penalty', n: 1, kind: null }, { type: 'note', target: 'last', ctx: { transcript: 'one penalty' } }]);
  assert.deepEqual(m('missed left').slice(0, 1), [{ type: 'fairway', value: 'left' }]);
  assert.deepEqual(m('I hit it in the water and took a drop')[0], { type: 'penalty', n: 1, kind: 'hazard' });
  assert.deepEqual(m('out of bounds, re-teeing')[0], { type: 'penalty', n: 1, kind: 'ob' });
  assert.deepEqual(m('unplayable, taking a drop')[0], { type: 'penalty', n: 1, kind: 'unplayable' });
  assert.deepEqual(m('lost ball, re-hitting')[0], { type: 'penalty', n: 1, kind: 'lost' });
  assert.deepEqual(m('two penalty strokes')[0], { type: 'penalty', n: 2, kind: null });
  assert.equal(m('lob wedge').some(a => a.type === 'penalty'), false);
  assert.deepEqual(m("don't count this, a tree was in the way"), [{ type: 'note', target: 'last', ctx: { transcript: "don't count this, a tree was in the way" } }]);
});

test('offline → local without fetching', async () => {
  reset(); onLine = false; respond(() => J(200, { actions: [] }));
  const r = await V.interpret('par', { par: 3 });
  assert.equal(calls.length, 0); assert.equal(r.source, 'local'); assert.deepEqual(r.actions[0], { type: 'score', score: 3 });
  assert.equal(V.available(), false);
  onLine = true;
});

test('503 not configured / 502 → local', async () => {
  for (const s of [503, 502, 400]) {
    reset(); respond(() => J(s, { error: 'voice AI not configured' }));
    const r = await V.interpret('birdie', { par: 5 });
    assert.equal(r.source, 'local'); assert.deepEqual(r.actions[0], { type: 'score', score: 4 });
  }
});

test('429 → local with notice, server skipped until retryAfter', async () => {
  reset(); respond(() => J(429, { error: 'Voice limit reached for today', retryAfter: 3600 }));
  const r = await V.interpret('double', { par: 4 });
  assert.equal(r.source, 'local'); assert.equal(r.notice, 'Voice limit reached for today'); assert.deepEqual(r.actions[0], { type: 'score', score: 6 });
  await V.interpret('par', { par: 4 });
  assert.equal(calls.length, 1, 'no second request while limited');
  assert.ok(V.status().limitedUntil > Date.now());
});

test('timeout (6 s) → local', async () => {
  reset();
  const realSet = globalThis.setTimeout; globalThis.setTimeout = (fn) => realSet(fn, 5); // fast-forward the 6 s timer
  respond((url, init) => new Promise((_, rej) => init.signal.addEventListener('abort', () => rej(Object.assign(new Error('aborted'), { name: 'AbortError' })))));
  const r = await V.interpret('8 iron', { par: 4 });
  globalThis.setTimeout = realSet;
  assert.equal(r.source, 'local'); assert.equal(V.status().lastError, 'timeout');
});

test('AI success: actions passed through, transcript attached to notes, remaining kept', async () => {
  reset();
  respond(() => J(200, { actions: [{ type: 'note', target: 'last', ctx: { exclude: true, obstruction: true, reason: 'tree blocked angle' } }], model: 'm', remaining: 87 }));
  const t = "don't count this because my angle was completely blocked by a tree";
  const r = await V.interpret(t, { hole: 2, par: 4, lastShot: { club: '7 iron', ctx: { transcript: 'old words' } } });
  assert.equal(r.source, 'ai'); assert.equal(r.remaining, 87);
  assert.deepEqual(r.actions, [{ type: 'note', target: 'last', ctx: { exclude: true, weight: 0, obstruction: true, reason: 'tree blocked angle', transcript: t } }]);
  const sent = JSON.parse(calls[0].init.body).context;
  assert.equal(sent.lastShot.ctx.transcript, undefined, 'old transcripts not re-sent');
  assert.equal(V.available(), true);
  respond(() => J(200, { actions: [{ type: 'shot', club: '7 iron' }], remaining: 86 }));
  const r2 = await V.interpret('7 iron', { par: 4 });
  assert.deepEqual(r2.actions, [{ type: 'shot', club: '7 iron' }, { type: 'note', target: 'current', ctx: { transcript: '7 iron' } }]);
});

test('probe uses OPTIONS and the readiness header', async () => {
  reset(); respond((url, init) => new Response(null, { status: 204, headers: { 'x-nobogeys-voice': 'ready' } }));
  assert.equal(await V.probe(), true); assert.equal(calls[0].init.method, 'OPTIONS');
  reset(); respond(() => new Response(null, { status: 204, headers: { 'x-nobogeys-voice': 'off' } }));
  assert.equal(await V.probe(), false);
});

test('client whitelist: hostile server actions are dropped/clamped, never passed through', async () => {
  reset();
  respond(() => J(200, { actions: [
    { type: 'score', score: '<img src=x onerror=alert(1)>' }, { type: 'putts', n: '2<b>' }, { type: 'penalty', n: 1.5 },
    { type: 'fairway', value: '"><img src=x>' }, { type: 'nav', hole: '5x' }, { type: 'nav', delta: 3 }, { type: 'shot', club: '<script>' },
    { type: 'note', ctx: { lie: 'moon', reason: '<b>' + 'r'.repeat(200), weight: 7, evil: 'x' } }, { type: 'exec', cmd: 'x' }, { type: 'score', score: 99 },
    { type: 'aim', where: 'left-edge' }, { type: 'undo' }, { type: 'undo' }, { type: 'undo' }, { type: 'undo' }, { type: 'undo' }, { type: 'undo' }, { type: 'undo' } ] }));
  const r = await V.interpret('whatever', { par: 4 });
  assert.equal(r.source, 'ai');
  const s = JSON.stringify(r.actions);
  assert.ok(!/[<>]/.test(s), s);
  assert.ok(r.actions.length <= 8 + 1);
  assert.deepEqual(r.actions[0].type, 'note');
  assert.equal(r.actions[0].ctx.weight, 1); assert.ok(r.actions[0].ctx.reason.length <= 60); assert.equal(r.actions[0].ctx.evil, undefined); assert.equal(r.actions[0].ctx.lie, undefined);
  assert.deepEqual(r.actions[1], { type: 'score', score: 15 });
  assert.deepEqual(r.actions[2], { type: 'aim', where: 'left-edge' });
  for (const a of r.actions) for (const v of Object.values(a)) if (typeof v === 'number') assert.ok(Number.isInteger(v));
  // all-garbage response → local fallback
  reset(); respond(() => J(200, { actions: [{ type: 'score', score: 'NaN' }, { type: 'hack' }] }));
  const r2 = await V.interpret('bogey', { par: 4 });
  assert.equal(r2.source, 'local'); assert.deepEqual(r2.actions[0], { type: 'score', score: 5 });
  assert.deepEqual(V.sanitizeActions([{ type: 'shot', club: '7i' }, { type: 'shot', club: 'sand wedge' }]), [{ type: 'shot', club: '7 iron' }, { type: 'shot', club: 'SW' }]);
});

test('v5: client whitelist for penalty kind and ctx.shape', () => {
  assert.deepEqual(V.sanitizeActions([{ type: 'penalty', n: 5, kind: 'ob' }, { type: 'penalty', kind: 'lava' }, { type: 'note', ctx: { shape: 'slice' } }, { type: 'note', ctx: { shape: 'banana' } }]),
    [{ type: 'penalty', n: 2, kind: 'ob' }, { type: 'penalty', n: 1, kind: null }, { type: 'note', target: 'last', ctx: { shape: 'slice' } }]);
});
