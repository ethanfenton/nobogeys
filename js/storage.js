/* NoBogeys storage: window.NBStore
 *
 * Public API (all async/Promise unless marked SYNC). Nothing here throws except
 * importCourse/importAll on invalid input; storage failures degrade to defaults.
 *
 *   NBStore.ready                 Promise<void>: opens IndexedDB 'nobogeys', migrates old rt.* keys once,
 *                                 requests persistent storage. Never rejects. Await before first render.
 *   NBStore.migrationReport       SYNC object, final after ready:
 *                                 {migrated, from:[old keys read], courseIds:[], rounds:n, backend:'idb'|'memory'}
 *   NBStore.backend               SYNC 'idb' | 'memory' (memory = IndexedDB unavailable; mirrored to localStorage)
 *   NBStore.pref(key, fallback)   SYNC. JSON in localStorage 'nb.'+key; falls back to old 'rt.'+key.
 *   NBStore.setPref(key, value)   SYNC. keys: key, base, tee, me, theme, hole, activeCourse, units, ...
 *   NBStore.listCourses()         -> [{id, name, holes:<count>, savedAt, tee}] newest first
 *   NBStore.getCourse(id)         -> course | null
 *   NBStore.saveCourse(course)    -> void; sets pref activeCourse. Assigns an id if missing.
 *   NBStore.deleteCourse(id)
 *   NBStore.activeCourse()        -> course | null (pref activeCourse, else newest saved course)
 *   NBStore.getRound() / saveRound(round|null)          in-progress round (also mirrored to localStorage 'nb.round')
 *   NBStore.listRounds()          -> [round] newest first (by date, then savedAt)
 *   NBStore.saveFinishedRound(round) / deleteRound(id)
 *   NBStore.gk(tool, body, fetcher, {fresh}?) -> data. {fresh:true} refetches and overwrites. Cached per (tool, stable JSON body) for 365 days, null cached too.
 *                                 fetcher errors propagate and are not cached. Concurrent identical calls share one fetch.
 *   NBStore.tileURL(url)          SYNC -> blob: URL if in the in-memory index, else url (and looks it up in the background)
 *   NBStore.cacheTile(url)        -> Promise<string> blob: URL, or url on any failure (never rejects)
 *   NBStore.prefetchTiles(urls, onProgress(done,total)) -> {ok, failed}   (stores into Cache API only)
 *   NBStore.tileStats()           -> {count, bytes} (bytes approximate)    NBStore.clearTiles()
 *   NBStore.exportCourse(id)      -> JSON text {format:'nobogeys-course', version:1, course}
 *   NBStore.importCourse(text)    -> course (accepts that, a bare course, {course}, or an old localStorage dump)
 *   NBStore.exportAll()           -> JSON text {format:'nobogeys-backup', version:1, courses, rounds, round, prefs}
 *                                 (the GolfKit key is never exported)
 *   NBStore.importAll(text)       -> {courses:n, rounds:n}; also accepts the old app's {rounds, round} export
 *   NBStore.estimate()            -> {usage, quota, persisted}
 */
(function () {
  'use strict';
  const DB_NAME = 'nobogeys', DB_VER = 1, STORES = ['courses', 'rounds', 'kv', 'gk'];
  const TILE_CACHE = 'nb-tiles-v1', GK_MAX_AGE = 365 * 864e5;
  const OLD_PREFS = ['key', 'base', 'tee', 'me', 'theme', 'hole'];
  const warn = (...a) => { try { console.warn('[NBStore]', ...a); } catch (_) {} };

  /* ---------- small utils ---------- */
  const parse = (s) => { try { return JSON.parse(s); } catch (_) { return undefined; } };
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (_) { return false; } };
  const lsDel = (k) => { try { localStorage.removeItem(k); } catch (_) {} };
  const lsJSON = (k) => { const s = lsGet(k); if (s == null) return undefined; const v = parse(s); return v === undefined ? s : v; };
  const clone = (o) => (o == null ? o : JSON.parse(JSON.stringify(o)));
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  function stable(v) {
    if (v === undefined) return 'null';
    if (v === null || typeof v !== 'object') return JSON.stringify(v);
    if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
    return '{' + Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  }
  function hash(s) { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
  const slug = (s) => String(s || 'course').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'course';

  /* ---------- prefs (sync) ---------- */
  function pref(key, fallback) {
    const v = lsJSON('nb.' + key);
    if (v !== undefined) return v === null ? fallback : v;
    if (OLD_PREFS.includes(key)) { const o = lsJSON('rt.' + key); if (o !== undefined && o !== null && o !== '') return o; }
    return fallback;
  }
  function setPref(key, value) { lsSet('nb.' + key, JSON.stringify(value === undefined ? null : value)); }

  /* ---------- backends ---------- */
  const reqP = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  function idbBackend() {
    let db = null;
    function open() {
      return new Promise((res, rej) => {
        let done = false;
        const t = setTimeout(() => { if (!done) { done = true; rej(new Error('IndexedDB open timed out')); } }, 5000);
        let r;
        try { r = indexedDB.open(DB_NAME, DB_VER); } catch (e) { clearTimeout(t); rej(e); return; }
        r.onupgradeneeded = () => {
          const d = r.result;
          for (const s of STORES) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s);
        };
        r.onsuccess = () => {
          clearTimeout(t);
          if (done) { try { r.result.close(); } catch (_) {} return; }
          done = true; db = r.result;
          db.onversionchange = () => { try { db.close(); } catch (_) {} db = null; };
          db.onclose = () => { db = null; };
          res();
        };
        r.onerror = () => { clearTimeout(t); if (!done) { done = true; rej(r.error || new Error('IndexedDB open failed')); } };
        r.onblocked = () => warn('IndexedDB open blocked by another tab');
      });
    }
    // Run fn(objectStore) in a transaction; reopen once if Safari closed the connection.
    async function run(store, mode, fn) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          if (!db) await open();
          const tx = db.transaction(store, mode), os = tx.objectStore(store);
          const out = fn(os);
          const result = out && typeof out.onsuccess !== 'undefined' ? reqP(out) : Promise.resolve(out);
          const done = new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error('aborted')); });
          const [v] = await Promise.all([result, done]);
          return v;
        } catch (e) {
          if (attempt === 0 && e && (e.name === 'InvalidStateError' || /closing|closed/i.test(e.message || ''))) { db = null; continue; }
          throw e;
        }
      }
    }
    return {
      kind: 'idb', open,
      get: (s, k) => run(s, 'readonly', (os) => os.get(k)).then((v) => (v === undefined ? null : v)),
      put: (s, k, v) => run(s, 'readwrite', (os) => os.put(v, k)).then(() => {}),
      del: (s, k) => run(s, 'readwrite', (os) => os.delete(k)).then(() => {}),
      all: (s) => run(s, 'readonly', (os) => os.getAll()),
      count: (s) => run(s, 'readonly', (os) => os.count()),
    };
  }
  // In-memory store, each store mirrored to localStorage 'nb.fb.<store>' (best effort; quota errors ignored).
  function memBackend() {
    const m = {};
    for (const s of STORES) { const o = lsJSON('nb.fb.' + s); m[s] = new Map(o && typeof o === 'object' ? Object.entries(o) : []); }
    const flush = (s) => { if (!lsSet('nb.fb.' + s, JSON.stringify(Object.fromEntries(m[s])))) warn('localStorage full; ' + s + ' kept in memory only'); };
    return {
      kind: 'memory', open: async () => {},
      get: async (s, k) => (m[s].has(k) ? clone(m[s].get(k)) : null),
      put: async (s, k, v) => { m[s].set(k, clone(v)); flush(s); },
      del: async (s, k) => { m[s].delete(k); flush(s); },
      all: async (s) => [...m[s].values()].map(clone),
      count: async (s) => m[s].size,
    };
  }
  let B = null;
  async function safe(p, dflt) { try { return await p(); } catch (e) { warn(e && e.message ? e.message : e); return dflt; } }

  /* ---------- normalize ---------- */
  function validCourse(c) { return !!(c && typeof c === 'object' && Array.isArray(c.holes) && c.holes.length && c.holes.every((h) => h && typeof h === 'object')); }
  function normRound(r, meName, idSeed) {
    if (!r || typeof r !== 'object') return null;
    const out = clone(r);
    if (!out.scores || typeof out.scores !== 'object') {
      if (!out.holes || typeof out.holes !== 'object') return null;
      out.scores = { me: out.holes };
    }
    delete out.holes;
    if (!Array.isArray(out.players) || !out.players.length) {
      const ids = Object.keys(out.scores); if (!ids.length) ids.push('me');
      out.players = ids.map((id) => ({ id, name: id === 'me' ? meName || 'Me' : id }));
    }
    if (!out.id) out.id = 'r' + hash(idSeed + '|' + stable(r));
    if (!out.date) out.date = today();
    return out;
  }

  /* ---------- courses ---------- */
  async function listCourses() {
    const all = await safe(() => B.all('courses'), []);
    return all.filter((r) => r && r.course).map((r) => ({ id: r.id, name: r.course.name || r.id, holes: (r.course.holes || []).length, savedAt: r.savedAt || 0, tee: r.course.tee || '' }))
      .sort((a, b) => b.savedAt - a.savedAt);
  }
  async function getCourse(id) { if (id == null) return null; const r = await safe(() => B.get('courses', String(id)), null); return r && r.course ? r.course : null; }
  async function putCourse(c, savedAt) { await safe(() => B.put('courses', String(c.id), { id: String(c.id), savedAt: savedAt || Date.now(), course: c }), null); }
  async function saveCourse(course) {
    if (!validCourse(course)) throw new Error('saveCourse: course needs a holes array');
    if (course.id == null || course.id === '') course.id = slug(course.name) + '-' + hash(stable(course.holes.map((h) => h.tee)));
    await putCourse(course, Date.now());
    setPref('activeCourse', String(course.id));
  }
  async function deleteCourse(id) {
    id = String(id);
    await safe(() => B.del('courses', id), null);
    if (pref('activeCourse', null) === id) setPref('activeCourse', null);
    const old = lsJSON('rt.course'); if (old && String(old.id) === id) setPref('oldCourseDeleted', id); // don't resurrect it
  }
  async function activeCourse() {
    const c = await getCourse(pref('activeCourse', null)); if (c) return c;
    const l = await listCourses(); return l.length ? getCourse(l[0].id) : null;
  }

  /* ---------- rounds ---------- */
  async function getRound() {
    const r = await safe(() => B.get('kv', 'round'), null);
    if (r) return r;
    const m = lsJSON('nb.round'); return m && typeof m === 'object' ? m : null;
  }
  async function saveRound(round) {
    if (round == null) { await safe(() => B.del('kv', 'round'), null); lsDel('nb.round'); return; }
    const r = clone(round);
    lsSet('nb.round', JSON.stringify(r)); // small crash-safe mirror
    await safe(() => B.put('kv', 'round', r), null);
  }
  async function listRounds() {
    const all = await safe(() => B.all('rounds'), []);
    return all.filter(Boolean).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')) || (b.savedAt || 0) - (a.savedAt || 0));
  }
  async function saveFinishedRound(round) {
    const r = normRound(round, (pref('me', {}) || {}).name, 'f'); if (!r) throw new Error('saveFinishedRound: not a round');
    r.savedAt = Date.now();
    await safe(() => B.put('rounds', String(r.id), r), null);
    return r;
  }
  async function deleteRound(id) { await safe(() => B.del('rounds', String(id)), null); }

  /* ---------- GolfKit response cache ---------- */
  const inflight = new Map();
  async function gk(tool, body, fetcher, opts) {
    const key = String(tool) + '|' + stable(body || {});
    const fresh = !!(opts && opts.fresh);  // {fresh:true}: skip the cache, refetch, overwrite
    const hit = fresh ? null : await safe(() => B.get('gk', key), null);
    if (hit && Date.now() - (hit.savedAt || 0) < GK_MAX_AGE) return clone(hit.data === undefined ? null : hit.data);
    if (inflight.has(key)) return clone(await inflight.get(key));
    const p = (async () => {
      const data = await fetcher(); // errors propagate, not cached
      const v = data === undefined ? null : data;
      await safe(() => B.put('gk', key, { tool: String(tool), savedAt: Date.now(), data: v }), null);
      return v;
    })();
    inflight.set(key, p);
    try { return clone(await p); } finally { inflight.delete(key); }
  }

  /* ---------- tiles ---------- */
  const tileMap = new Map(), tileLookups = new Set(), tilePending = new Map();
  const hasCaches = () => { try { return typeof caches !== 'undefined' && !!caches.open; } catch (_) { return false; } };
  let tileCacheP = null;
  const tileCache = () => { if (!hasCaches()) return Promise.resolve(null); if (!tileCacheP) tileCacheP = caches.open(TILE_CACHE).catch(() => (tileCacheP = null)); return tileCacheP; };
  /* at most TILE_URLS blob URLs live in memory (LRU); dropped ones are revoked, the bytes stay in the Cache API */
  const TILE_URLS = 300;
  function remember(url, blob) {
    const u = URL.createObjectURL(blob); tileMap.set(url, u);
    while (tileMap.size > TILE_URLS) { const [k, v] = tileMap.entries().next().value; tileMap.delete(k); try { URL.revokeObjectURL(v); } catch (_) {} }
    return u;
  }
  function tileURL(url) {
    const b = tileMap.get(url); if (b) { tileMap.delete(url); tileMap.set(url, b); return b; }   // touch: most recently used
    if (!tileLookups.has(url) && !tilePending.has(url)) {
      tileLookups.add(url);
      tileCache().then((c) => (c ? c.match(url) : null)).then((r) => (r ? r.blob() : null))
        .then((bl) => { if (bl && bl.size && !tileMap.has(url)) remember(url, bl); }).catch(() => {}).finally(() => tileLookups.delete(url));
    }
    return url;
  }
  function cacheTile(url) {
    if (tileMap.has(url)) return Promise.resolve(tileMap.get(url));
    if (tilePending.has(url)) return tilePending.get(url);
    const p = (async () => {
      try {
        const c = await tileCache();
        let res = c ? await c.match(url).catch(() => null) : null;
        if (!res) {
          const net = await fetch(url, { mode: 'cors', credentials: 'omit' });
          if (!net.ok || net.type === 'opaque') return url;
          if (c) await c.put(url, net.clone()).catch((e) => warn('tile cache put failed', e && e.name));
          res = net;
        }
        const bl = await res.blob();
        if (!bl || !bl.size) return url;
        return tileMap.get(url) || remember(url, bl);
      } catch (_) { return url; }
    })();
    tilePending.set(url, p);
    p.finally(() => tilePending.delete(url));
    return p;
  }
  async function prefetchTiles(urls, onProgress) {
    const list = [...new Set((urls || []).filter(Boolean))], total = list.length;
    let ok = 0, failed = 0, done = 0, i = 0;
    const c = await tileCache();
    const tick = () => { done++; try { onProgress && onProgress(done, total); } catch (_) {} };
    async function one(url) {
      try {
        if (tileMap.has(url) || (c && (await c.match(url)))) return true;
        const r = await fetch(url, { mode: 'cors', credentials: 'omit' });
        if (!r.ok || r.type === 'opaque') return false;
        if (c) { await c.put(url, r); return true; }
        remember(url, await r.blob()); return true; // no Cache API: memory only
      } catch (_) { return false; }
    }
    async function worker() { while (i < list.length) { const u = list[i++]; (await one(u)) ? ok++ : failed++; tick(); } }
    await Promise.all(Array.from({ length: Math.min(6, total) }, worker));
    return { ok, failed };
  }
  async function tileStats() {
    try {
      const c = await tileCache(); if (!c) return { count: tileMap.size, bytes: 0 };
      const keys = await c.keys(); if (!keys.length) return { count: 0, bytes: 0 };
      const step = Math.max(1, Math.floor(keys.length / 20)); let sum = 0, n = 0;
      for (let k = 0; k < keys.length; k += step) {
        const r = await c.match(keys[k]); if (!r) continue;
        const len = +r.headers.get('content-length');
        sum += len > 0 ? len : (await r.blob()).size; n++;
      }
      return { count: keys.length, bytes: n ? Math.round((sum / n) * keys.length) : 0 };
    } catch (_) { return { count: 0, bytes: 0 }; }
  }
  async function clearTiles() {
    for (const u of tileMap.values()) { try { URL.revokeObjectURL(u); } catch (_) {} }
    tileMap.clear();
    try { if (hasCaches()) await caches.delete(TILE_CACHE); } catch (_) {}
    tileCacheP = null;
  }

  /* ---------- export / import ---------- */
  async function exportCourse(id) {
    const c = await getCourse(id); if (!c) throw new Error('No saved course with id ' + id);
    return JSON.stringify({ format: 'nobogeys-course', version: 1, exportedAt: new Date().toISOString(), course: c });
  }
  function findCourse(o) {
    if (!o || typeof o !== 'object') return null;
    if (o.format === 'nobogeys-course') return o.course;
    if (validCourse(o)) return o;
    if (validCourse(o.course)) return o.course;
    const rc = typeof o['rt.course'] === 'string' ? parse(o['rt.course']) : o['rt.course'];
    if (validCourse(rc)) return rc;
    if (Array.isArray(o.courses) && o.courses.length === 1) return findCourse(o.courses[0]);
    return null;
  }
  async function importCourse(text) {
    const o = typeof text === 'string' ? parse(text) : text;
    if (o === undefined) throw new Error('That file is not valid JSON.');
    const c = findCourse(o);
    if (!validCourse(c)) throw new Error('No course with holes found in that file.');
    await saveCourse(c);
    return c;
  }
  async function exportAll() {
    const ids = (await listCourses()).map((c) => c.id), courses = [];
    for (const id of ids) { const c = await getCourse(id); if (c) courses.push(c); }
    const prefs = {};
    try { for (let k = 0; k < localStorage.length; k++) { const n = localStorage.key(k); if (/^nb\./.test(n) && !/^nb\.(key|fb\.|round$|migrated)/.test(n)) prefs[n.slice(3)] = lsJSON(n); } } catch (_) {}
    return JSON.stringify({ format: 'nobogeys-backup', version: 1, exportedAt: new Date().toISOString(), courses, rounds: await listRounds(), round: await getRound(), prefs });
  }
  async function importAll(text) {
    const o = typeof text === 'string' ? parse(text) : text;
    if (!o || typeof o !== 'object') throw new Error('That file is not a NoBogeys backup.');
    const meName = (pref('me', {}) || {}).name; let nc = 0, nr = 0;
    const courses = Array.isArray(o.courses) ? o.courses : o.course ? [o.course] : [];
    const hadActive = !!pref('activeCourse', null);
    for (const c of courses) if (validCourse(c)) { if (c.id == null) c.id = slug(c.name) + '-' + hash(stable(c.holes.map((h) => h.tee))); await putCourse(c, Date.now()); nc++; }
    if (!hadActive && nc) setPref('activeCourse', String(courses.find(validCourse).id));
    for (const [k, r0] of (Array.isArray(o.rounds) ? o.rounds : []).entries()) {
      const r = normRound(r0, meName, 'i' + k); if (!r) continue;
      await safe(() => B.put('rounds', String(r.id), r), null); nr++;
    }
    if (o.round && !(await getRound())) { const r = normRound(o.round, meName, 'cur'); if (r) await saveRound(r); }
    if (o.prefs && typeof o.prefs === 'object') for (const k of Object.keys(o.prefs)) if (k !== 'key' && !/^fb\./.test(k)) setPref(k, o.prefs[k]);
    if (!nc && !nr && !o.round) throw new Error('Nothing to import in that file.');
    return { courses: nc, rounds: nr };
  }

  /* ---------- estimate ---------- */
  async function estimate() {
    const out = { usage: null, quota: null, persisted: false };
    try { if (navigator.storage && navigator.storage.estimate) { const e = await navigator.storage.estimate(); out.usage = e.usage; out.quota = e.quota; } } catch (_) {}
    try { if (navigator.storage && navigator.storage.persisted) out.persisted = await navigator.storage.persisted(); } catch (_) {}
    return out;
  }

  /* ---------- migration ---------- */
  async function migrate() {
    const rep = { migrated: false, from: [], courseIds: [], rounds: 0, backend: B.kind };
    const oldCourse = lsJSON('rt.course');
    const flag = lsGet('nb.migrated') === '1';
    const nCourses = await safe(() => B.count('courses'), 0);
    if (flag && !(validCourse(oldCourse) && nCourses === 0 && pref('oldCourseDeleted', null) !== String(oldCourse.id))) return rep;
    const me = lsJSON('rt.me'), meName = me && me.name;
    // course
    if (validCourse(oldCourse) && pref('oldCourseDeleted', null) !== String(oldCourse.id)) {
      rep.from.push('rt.course');
      const c = clone(oldCourse);
      if (c.id == null || c.id === '') c.id = slug(c.name) + '-' + hash(stable(c.holes.map((h) => h.tee)));
      if (!(await safe(() => B.get('courses', String(c.id)), null))) await putCourse(c, +c.loaded || Date.now());
      rep.courseIds.push(String(c.id));
      if (!pref('activeCourse', null)) setPref('activeCourse', String(c.id));
    }
    // current round
    const r2 = lsJSON('rt.round2'), r1 = lsJSON('rt.round');
    const cur = r2 && typeof r2 === 'object' ? (rep.from.push('rt.round2'), normRound(r2, meName, 'r2'))
      : r1 && typeof r1 === 'object' ? (rep.from.push('rt.round'), normRound(r1, meName, 'r1')) : null;
    if (cur && !(await getRound())) await saveRound(cur);
    // saved rounds
    const rs = lsJSON('rt.rounds');
    if (Array.isArray(rs)) {
      rep.from.push('rt.rounds');
      for (const [k, x] of rs.entries()) {
        const r = normRound(x, meName, 'rs' + k); if (!r) continue;
        if (!(await safe(() => B.get('rounds', String(r.id)), null))) { await safe(() => B.put('rounds', String(r.id), r), null); rep.rounds++; }
      }
    }
    // prefs
    for (const k of OLD_PREFS) {
      const v = lsJSON('rt.' + k);
      if (v !== undefined) { rep.from.push('rt.' + k); if (lsGet('nb.' + k) == null && v !== null && v !== '') setPref(k, v); }
    }
    lsSet('nb.migrated', '1');
    rep.migrated = rep.from.length > 0;
    return rep;
  }

  async function init() {
    try {
      if (typeof indexedDB === 'undefined' || !indexedDB) throw new Error('no IndexedDB');
      B = idbBackend(); await B.open();
    } catch (e) { warn('IndexedDB unavailable, using memory + localStorage:', e && e.message); B = memBackend(); }
    NBStore.backend = B.kind;
    try { NBStore.migrationReport = await migrate(); } catch (e) { warn('migration failed', e); NBStore.migrationReport = { migrated: false, from: [], courseIds: [], rounds: 0, backend: B.kind, error: String(e && e.message || e) }; }
    try { if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) await navigator.storage.persist(); } catch (_) {}
  }

  const NBStore = {
    migrationReport: { migrated: false, from: [], courseIds: [], rounds: 0 }, backend: null,
    pref, setPref, listCourses, getCourse, saveCourse, deleteCourse, activeCourse,
    getRound, saveRound, listRounds, saveFinishedRound, deleteRound, gk,
    tileURL, cacheTile, prefetchTiles, tileStats, clearTiles,
    exportCourse, importCourse, exportAll, importAll, estimate,
  };
  NBStore.ready = init().catch((e) => warn('init failed', e));
  window.NBStore = NBStore;
})();
