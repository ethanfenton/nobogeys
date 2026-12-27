/* NoBogeys voice client — window.NBVoice (plain script, no DOM; the design team wires the UI).
 *
 *   NBVoice.deviceId()                 -> string, random, kept in prefs ('device')
 *   NBVoice.interpret(transcript, ctx) -> Promise<{actions, source:'ai'|'local', transcript, remaining?, notice?, model?}>
 *        ctx: {hole, par, club?, lastShot?:{club, ctx}, clubs?:[names]}
 *        Calls POST /api/voice (6 s timeout) when online; on offline / timeout / 4xx / 5xx / 429 falls back to
 *        NBCore.parseCommand mapped into the same action shape. Every result carries the raw words:
 *        AI note actions get ctx.transcript, and the local path always adds {type:'note', ctx:{transcript}}
 *        so the shot can be re-interpreted later.
 *   NBVoice.available()                -> bool (sync, cached): did the server answer recently / is it configured.
 *                                         Triggers a free background probe (OPTIONS, no quota) when stale.
 *   NBVoice.probe()                    -> Promise<bool>
 *   NBVoice.status()                   -> {available, remaining, limitedUntil, lastError}
 *   NBVoice.fromParse(parsed, transcript) -> actions   (exposed for tests)
 *   NBVoice.sanitizeActions(raw, bag) -> actions      client-side whitelist; server actions ALWAYS pass through it
 *
 * Actions (whitelist, same as the server):
 *   {type:'shot', club} {type:'score', score} {type:'putts', n} {type:'penalty', n:1|2, kind:'hazard'|'ob'|'unplayable'|'lost'|null} {type:'fairway', value}
 *   {type:'nav', delta|hole} {type:'undo'} {type:'note', target:'last'|'current', ctx} {type:'aim', where}
 *   {type:'unknown', say}
 */
(function (root) {
  'use strict';
  const ENDPOINT = '/api/voice';
  const TIMEOUT_MS = 6000;
  const FRESH_MS = 10 * 60 * 1000;
  const st = { ok: null, at: 0, remaining: null, limitedUntil: 0, lastError: null, probing: null };

  function store() { return root.NBStore && typeof root.NBStore.pref === 'function' ? root.NBStore : null; }
  function readPref(k) {
    const s = store(); if (s) return s.pref(k, null);
    try { const v = root.localStorage && root.localStorage.getItem('nb.' + k); return v ? JSON.parse(v) : null; } catch (e) { return null; }
  }
  function writePref(k, v) {
    const s = store(); if (s) return s.setPref(k, v);
    try { root.localStorage && root.localStorage.setItem('nb.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ }
  }
  let memId = null;
  function deviceId() {
    let id = readPref('device');
    if (typeof id === 'string' && /^[A-Za-z0-9_-]{6,64}$/.test(id)) return id;
    if (memId) return memId;
    const b = new Uint8Array(12);
    if (root.crypto && root.crypto.getRandomValues) root.crypto.getRandomValues(b); else for (let i = 0; i < b.length; i++) b[i] = Math.random() * 256 | 0;
    id = 'd' + Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
    memId = id; writePref('device', id);
    return id;
  }

  /* ---- whitelist (mirrors netlify/functions/voice.mjs): never trust server output ---- */
  const ENUMS = {
    lie: ['tee', 'fairway', 'first-cut', 'rough', 'deep-rough', 'fescue', 'sand', 'hardpan', 'divot', 'pine-straw', 'other'],
    slope: ['flat', 'uphill', 'downhill', 'ball-above', 'ball-below'],
    shotType: ['full', 'partial', 'punch', 'chip', 'layup', 'recovery'],
    wind: ['none', 'into', 'down', 'left-to-right', 'right-to-left'],
    mishit: ['thin', 'fat', 'top', 'shank', 'toe', 'heel'],
    intended: ['draw', 'fade', 'straight'],
    shape: ['slice', 'hook', 'push', 'pull', 'straight'],
  };
  const PENALTY_KINDS = ['hazard', 'ob', 'unplayable', 'lost'];
  const AIM_WHERE = ['left-edge', 'right-edge', 'pin', 'center', 'left', 'right', 'front', 'back', 'short', 'long'];
  const FAIRWAY = ['hit', 'left', 'right', 'short', 'long'];
  const BASE_CLUBS = ['Driver', '3 wood', '5 wood', '7 wood', 'Hybrid', '2 hybrid', '3 hybrid', '4 hybrid', '5 hybrid',
    '2 iron', '3 iron', '4 iron', '5 iron', '6 iron', '7 iron', '8 iron', '9 iron', 'PW', 'GW', 'SW', 'LW', 'Wedge',
    '46°', '48°', '50°', '52°', '54°', '56°', '58°', '60°', '62°', '64°', 'Putter'];
  const MAX_ACTIONS = 8;
  const sstr = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f<>]/g, ' ').trim().slice(0, max) : '');
  // strict integers only: numbers or digit strings; anything else (e.g. '<img…>', '2<b>') is rejected, not coerced
  const sint = (v, lo, hi) => {
    const n = typeof v === 'number' ? v : (typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : NaN);
    return Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : null;
  };
  function canonClub(name, bag) {
    const s = sstr(name, 24); if (!s) return null;
    const key = s.toLowerCase().replace(/\s+/g, ' ').replace(/ ?degrees?$/, '°');
    const all = (Array.isArray(bag) ? bag.filter(b => typeof b === 'string') : []).concat(BASE_CLUBS);
    for (const c of all) if (c.toLowerCase() === key) return BASE_CLUBS.includes(c) ? c : sstr(c, 24);
    const m = key.match(/^(\d)\s*-?\s*(i|iron|w|wood|h|hybrid)$/);
    if (m) { const kind = { i: 'iron', iron: 'iron', w: 'wood', wood: 'wood', h: 'hybrid', hybrid: 'hybrid' }[m[2]]; const c = m[1] + ' ' + kind; if (BASE_CLUBS.includes(c)) return c; }
    const d = key.match(/^(\d\d)\s*°?$/); if (d && BASE_CLUBS.includes(d[1] + '°')) return d[1] + '°';
    return { 'pitching wedge': 'PW', 'gap wedge': 'GW', 'sand wedge': 'SW', 'lob wedge': 'LW', 'approach wedge': 'GW' }[key] || null;
  }
  function sanitizeCtx(c) {
    const o = {};
    if (!c || typeof c !== 'object') return o;
    if (typeof c.exclude === 'boolean') o.exclude = c.exclude;
    if (typeof c.weight === 'number' && isFinite(c.weight)) o.weight = Math.min(1, Math.max(0, c.weight));
    if (o.exclude === true) o.weight = 0;
    for (const k in ENUMS) if (ENUMS[k].indexOf(c[k]) >= 0) o[k] = c[k];
    if (typeof c.obstruction === 'boolean') o.obstruction = c.obstruction;
    const reason = sstr(c.reason, 60), note = sstr(c.note, 120), transcript = sstr(c.transcript, 400);
    if (reason) o.reason = reason; if (note) o.note = note; if (transcript) o.transcript = transcript;
    return o;
  }
  function sanitizeActions(raw, bag) {
    const out = [];
    if (!Array.isArray(raw)) return out;
    for (const a of raw.slice(0, 32)) {
      if (out.length >= MAX_ACTIONS) break;
      if (!a || typeof a !== 'object') continue;
      let r = null, n;
      switch (a.type) {
        case 'shot': { const club = canonClub(a.club, bag); if (club) r = { type: 'shot', club }; break; }
        case 'score': if ((n = sint(a.score, 1, 15)) != null) r = { type: 'score', score: n }; break;
        case 'putts': if ((n = sint(a.n, 0, 9)) != null) r = { type: 'putts', n }; break;
        case 'penalty': if ((n = sint(a.n == null ? 1 : a.n, 1, 2)) != null) r = { type: 'penalty', n, kind: PENALTY_KINDS.indexOf(a.kind) >= 0 ? a.kind : null }; break;
        case 'fairway': if (FAIRWAY.indexOf(a.value) >= 0) r = { type: 'fairway', value: a.value }; break;
        case 'nav':
          if (a.hole != null) { if ((n = sint(a.hole, 1, 18)) != null) r = { type: 'nav', hole: n }; }
          else if (a.delta === 1 || a.delta === -1) r = { type: 'nav', delta: a.delta };
          break;
        case 'undo': r = { type: 'undo' }; break;
        case 'note': { const ctx = sanitizeCtx(a.ctx); if (Object.keys(ctx).length) r = { type: 'note', target: a.target === 'current' ? 'current' : 'last', ctx }; break; }
        case 'aim': if (AIM_WHERE.indexOf(a.where) >= 0) r = { type: 'aim', where: a.where }; break;
        case 'unknown': r = { type: 'unknown', say: sstr(a.say, 80) || "Sorry, I didn't catch that." }; break;
      }
      if (r) out.push(r);
    }
    const real = out.filter(x => x.type !== 'unknown');
    return real.length ? real : out.slice(0, 1);
  }

  /* ---- local fallback: NBCore.parseCommand -> actions ---- */
  function fromParse(p, transcript) {
    const a = [];
    p = p || {};
    if (p.undo) a.push({ type: 'undo' });
    if (p.nav === 1 || p.nav === -1) a.push({ type: 'nav', delta: p.nav });
    if (p.goto) a.push({ type: 'nav', hole: p.goto });
    if (p.club) a.push({ type: 'shot', club: p.club });
    if (p.score != null) a.push({ type: 'score', score: p.score });
    if (p.putts != null) a.push({ type: 'putts', n: p.putts });
    // penalty / drop (v5): parseCommand only spots "N penalty", "in the water", "out of bounds"; also catch drops/unplayable/lost here
    const low = String(transcript || '').toLowerCase();
    const kind = /\b(out of bounds|o\.? ?b\.?|re-?tee(ing)?)\b/.test(low) ? 'ob' : /\bunplayable\b/.test(low) ? 'unplayable'
      : /\blost (ball|it)\b|\bcouldn'?t find it\b/.test(low) ? 'lost' : /\b(water|hazard|penalty area|creek|pond|lake)\b/.test(low) ? 'hazard' : null;
    const pen = p.pen != null ? p.pen : (kind || /\b(took|taking|take) a drop\b/.test(low) ? 1 : null);
    if (pen != null) a.push({ type: 'penalty', n: Math.min(2, Math.max(1, pen || 1)), kind });
    if (p.fw) a.push({ type: 'fairway', value: p.fw });
    const t = String(transcript || '').trim().slice(0, 400);
    const navOnly = a.length > 0 && a.every(x => x.type === 'nav');
    if (t && !p.undo && !navOnly) a.push({ type: 'note', target: p.club ? 'current' : 'last', ctx: { transcript: t } });
    return a;
  }
  function local(transcript, ctx, notice) {
    const core = root.NBCore;
    const parsed = core && core.parseCommand ? core.parseCommand(transcript, (ctx && ctx.par) || 4) : {};
    const r = { actions: fromParse(parsed, transcript), source: 'local', transcript: String(transcript || '') };
    if (st.remaining != null) r.remaining = st.remaining;
    if (notice) r.notice = notice;
    return r;
  }

  function cleanCtx(ctx) {
    ctx = ctx || {};
    const o = { deviceId: deviceId() };
    if (ctx.hole != null) o.hole = ctx.hole;
    if (ctx.par != null) o.par = ctx.par;
    if (ctx.club) o.club = String(ctx.club);
    if (ctx.lastShot) {
      const ls = { club: ctx.lastShot.club || null };
      if (ctx.lastShot.ctx) { const c = Object.assign({}, ctx.lastShot.ctx); delete c.transcript; ls.ctx = c; }
      o.lastShot = ls;
    }
    if (Array.isArray(ctx.clubs)) o.clubs = ctx.clubs.slice(0, 30).map(String);
    return o;
  }

  function online() { return !(root.navigator && root.navigator.onLine === false); }

  async function interpret(transcript, ctx) {
    const t = String(transcript || '').trim().slice(0, 400);
    if (!t) return { actions: [], source: 'local', transcript: '' };
    if (!online()) return local(t, ctx);
    if (Date.now() < st.limitedUntil) return local(t, ctx, st.lastError);
    if (st.ok === false && Date.now() - st.at < 60 * 1000) return local(t, ctx); // server known down: don't wait 6 s each time
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = setTimeout(() => ctl && ctl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(ENDPOINT, {
        method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin',
        body: JSON.stringify({ transcript: t, context: cleanCtx(ctx) }), signal: ctl ? ctl.signal : undefined,
      });
      let data = null; try { data = await res.json(); } catch (e) { /* not JSON */ }
      if (data && typeof data.remaining === 'number') st.remaining = data.remaining;
      if (res.status === 429) {
        const ra = data && Number(data.retryAfter) > 0 ? Number(data.retryAfter) : 600;
        st.limitedUntil = Date.now() + ra * 1000; st.lastError = (data && data.error) || 'Voice limit reached';
        st.ok = true; st.at = Date.now();
        return local(t, ctx, st.lastError);
      }
      if (!res.ok || !data || !Array.isArray(data.actions)) {
        st.ok = false; st.at = Date.now(); st.lastError = (data && data.error) || ('HTTP ' + res.status);
        return local(t, ctx);
      }
      st.ok = true; st.at = Date.now(); st.lastError = null;
      const actions = sanitizeActions(data.actions, ctx && ctx.clubs)
        .map(a => a.type === 'note' ? { type: 'note', target: a.target, ctx: Object.assign({}, a.ctx, { transcript: t }) } : a);
      if (!actions.length) return local(t, ctx); // nothing usable survived the whitelist
      // a new shot keeps the raw words even when the AI produced no note (e.g. "7 iron"), for later re-interpretation
      if (actions.some(a => a.type === 'shot') && !actions.some(a => a.type === 'note')) {
        actions.push({ type: 'note', target: 'current', ctx: { transcript: t } });
      }
      const r = { actions, source: 'ai', transcript: t, model: data.model };
      if (typeof data.remaining === 'number') r.remaining = data.remaining;
      return r;
    } catch (e) {
      st.ok = false; st.at = Date.now(); st.lastError = e && e.name === 'AbortError' ? 'timeout' : 'network';
      return local(t, ctx);
    } finally { clearTimeout(timer); }
  }

  function probe() {
    if (st.probing) return st.probing;
    if (!online()) { st.ok = false; st.at = Date.now(); return Promise.resolve(false); }
    st.probing = fetch(ENDPOINT, { method: 'OPTIONS', credentials: 'same-origin' })
      .then(r => { st.ok = r.status === 204 && r.headers.get('x-nobogeys-voice') === 'ready'; })
      .catch(() => { st.ok = false; })
      .then(() => { st.at = Date.now(); st.probing = null; return st.ok; });
    return st.probing;
  }
  function available() {
    if (!online()) return false;
    if (Date.now() - st.at > FRESH_MS || st.ok == null) probe();
    return st.ok === true && Date.now() >= st.limitedUntil;
  }
  function status() { return { available: st.ok === true && Date.now() >= st.limitedUntil, remaining: st.remaining, limitedUntil: st.limitedUntil, lastError: st.lastError }; }

  const NBVoice = { deviceId, interpret, available, probe, status, fromParse, sanitizeActions, _state: st };
  if (typeof module !== 'undefined' && module.exports) module.exports = NBVoice;
  root.NBVoice = NBVoice;
})(typeof window !== 'undefined' ? window : globalThis);
