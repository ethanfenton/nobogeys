/* NoBogeys: satellite hole map (window.NBMap).
   Esri World Imagery tiles in a rotated Web-Mercator layer (tee→green points up), with a
   screen-space overlay (SVG lines/rings + HTML distance pills) so text never rotates.
   One finger always measures; two fingers pinch/pan. Plain ES2020, no globals besides NBMap. */
(function () {
  'use strict';
  const TILE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const EARTH = 40075016.686, MAXZ = 19, MINZ = 12, UNDER = 3;  // underlay = detail z-3 (fills instantly, blurry)
  const BASE = 19;          // world-pixel units of the layer/transform; tiles of any zoom are scaled into it
  // tile sharpness targets. Hole overview: >= 1.1 tile px per CSS px (z18 on most full holes, z19 on par 3s);
  // green view / zoomed in: >= 0.85 tile px per device px (z19 on phones). Never more than the screen can show.
  const Q_HOLE_CSS = 1.1, Q_DETAIL = 1.0;
  // HD only near the hole (+25 yds edge margin so the sharp/soft seam stays well off the playing area); 2 zooms lower elsewhere
  const CORRIDOR_YDS = 70 + 25, TEE_YDS = 45 + 25, GREEN_YDS = 60 + 25, OUTSIDE_DROP = 2, UNDER_DROP = 4;
  const HIZ = 21;            // zoomed in (pinch / green view): go past 19 where Esri has it (z20-21 in many US areas)
  const HOLD_ME = 300;
  const PLAYER_RANGE = 650, HIT = 28, TOUCH_LIFT = 40;
  const D = { padTop: 110, padBottom: 40, padSide: 18 };
  const NS = 'http://www.w3.org/2000/svg';

  /* ---------- projection helpers ---------- */
  const ok = p => p && typeof p.lat === 'number' && typeof p.lon === 'number' && isFinite(p.lat) && isFinite(p.lon);
  function wpx(p, z) {
    const n = 256 * 2 ** z, s = Math.sin(p.lat * Math.PI / 180);
    return { x: (p.lon + 180) / 360 * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
  }
  function unwpx(x, y, z) {
    const n = 256 * 2 ** z;
    return { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) * 180 / Math.PI, lon: x / n * 360 - 180 };
  }
  const pxPerMeter = (z, lat) => 256 * 2 ** z / (EARTH * Math.cos(lat * Math.PI / 180));
  function chooseZ(cssPerM, dpr, lat, detail, maxZ, hi) {
    const cap = Math.min(hi ? HIZ : MAXZ, maxZ || (hi ? HIZ : MAXZ)), per = detail ? dpr * Q_DETAIL : Math.min(dpr * Q_DETAIL, Q_HOLE_CSS);
    for (let k = MINZ; k <= cap; k++) if (pxPerMeter(k, lat) >= cssPerM * per) return k;
    return cap;
  }
  // above z19, ask for a 404 instead of Esri's grey "Map data not yet available" tile (ArcGIS REST blankTile=false)
  const tileUrl = (z, x, y) => TILE.replace('{z}', z).replace('{y}', y).replace('{x}', x) + (z > 19 ? '?blankTile=false' : '');
  /* where Esri has no imagery above some zoom: remember the max per z19 tile (memory + localStorage) so we don't retry */
  const AREA_KEY = 'nb.maxz';
  let areaMax = null;
  function areaMaxMap() {
    if (areaMax) return areaMax;
    try { areaMax = JSON.parse(localStorage.getItem(AREA_KEY) || '{}') || {}; } catch (_) { areaMax = {}; }
    return areaMax;
  }
  const areaOf = (z, x, y) => { const f = 2 ** (z - 19); return Math.floor(x / f) + '/' + Math.floor(y / f); };
  function maxZoomAt(z, x, y) { const m = areaMaxMap()[areaOf(z, x, y)]; return m == null ? HIZ : m; }
  let areaSaveT = 0;
  function noteMissing(z, x, y) {
    const M = areaMaxMap(), k = areaOf(z, x, y), cur = M[k] == null ? HIZ : M[k];
    if (z - 1 < cur) { M[k] = Math.max(19, z - 1); clearTimeout(areaSaveT); areaSaveT = setTimeout(() => {
      try { const keys = Object.keys(M); if (keys.length > 6000) keys.slice(0, keys.length - 6000).forEach(q => delete M[q]); localStorage.setItem(AREA_KEY, JSON.stringify(M)); } catch (_) { } }, 800); }
  }
  /* grey placeholder check (in case blankTile=false is ignored): near-uniform light grey image */
  let probe = null;
  function isPlaceholder(img) {
    try {
      probe = probe || Object.assign(document.createElement('canvas'), { width: 12, height: 12 });
      const c = probe.getContext('2d', { willReadFrequently: true }); c.drawImage(img, 0, 0, 12, 12);
      const d = c.getImageData(0, 0, 12, 12).data; let n = 0, sum = 0, sq = 0, chroma = 0;
      for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; sum += v; sq += v * v; chroma += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]); n++; }
      const mean = sum / n, sd = Math.sqrt(Math.max(0, sq / n - mean * mean));
      return mean > 185 && chroma / n < 10 && sd < 22;
    } catch (_) { return false; }   // cross-origin (tainted) image: can't tell, assume real
  }
  const yd = (a, b) => (ok(a) && ok(b) && window.NBCore) ? Math.round(window.NBCore.yards(a, b)) : null;
  const flat = rs => (Array.isArray(rs) ? rs : []).flatMap(r => Array.isArray(r) ? r : []).filter(ok);
  function centroid(pts) { if (!pts.length) return null; return { lat: pts.reduce((s, p) => s + p.lat, 0) / pts.length, lon: pts.reduce((s, p) => s + p.lon, 0) / pts.length }; }
  function circlePts(c, yards, n = 12) {
    const m = yards * 0.9144, ky = 110540, kx = 111320 * Math.cos(c.lat * Math.PI / 180), out = [];
    for (let i = 0; i < n; i++) { const a = i / n * 2 * Math.PI; out.push({ lat: c.lat + Math.sin(a) * m / ky, lon: c.lon + Math.cos(a) * m / kx }); }
    return out;
  }

  /* ---------- hole geometry ---------- */
  function geom(h) {
    h = h || {};
    const line = (Array.isArray(h.line) ? h.line : []).filter(ok);
    const green = flat(h.green);
    const pin = [h.center, centroid(green), h.front, h.back, line[line.length - 1]].find(ok) || null;
    const tee = [h.tee, line[0], centroid(flat(h.teeBoxes))].find(ok) || null;
    const all = [tee, h.front, h.center, h.back, ...line, ...green, ...flat(h.fairway), ...flat(h.bunkers), ...flat(h.water), ...flat(h.teeBoxes)].filter(ok);
    return { tee, pin, green, all, line };
  }

  /* Pure view computation (shared by showHole and tileURLsForCourse).
     Returns {z, theta, s (css px per world px at z), cx, cy (world px center), sx, sy (screen anchor)} */
  function computeView(h, mode, w, ht, dpr, pads, theta0) {
    const g = geom(h);
    if (!g.all.length) return null;
    const ref = g.all[0], lat = (g.pin || ref).lat;
    let pts = g.all;
    if (mode === 'green' && g.pin) pts = [...g.green, ...circlePts(g.pin, 24), g.pin];
    const z0 = 20, P = pts.map(p => wpx(p, z0));
    let theta = theta0;
    if (theta == null) {
      if (g.tee && g.pin && yd(g.tee, g.pin) > 10) {
        const a = wpx(g.tee, z0), b = wpx(g.pin, z0);
        theta = -Math.PI / 2 - Math.atan2(b.y - a.y, b.x - a.x);
      } else theta = 0;
    }
    const c = Math.cos(theta), s = Math.sin(theta);
    let minx = Infinity, maxx = -Infinity, miny = Infinity, maxy = -Infinity;
    for (const p of P) { const x = c * p.x - s * p.y, y = s * p.x + c * p.y; minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); }
    const ppm0 = pxPerMeter(z0, lat), minSpan = (mode === 'green' ? 40 : 90) * ppm0;
    const bw = Math.max(maxx - minx, minSpan * 0.5), bh = Math.max(maxy - miny, minSpan);
    const aw = Math.max(40, w - 2 * pads.padSide), ah = Math.max(40, ht - pads.padTop - pads.padBottom);
    let sc = Math.min(aw / bw, ah / bh);                                    // css px per z0 px
    const maxCssPerM = mode === 'green' ? 16 : 7;
    sc = Math.min(sc, maxCssPerM / ppm0);
    const mx = (minx + maxx) / 2, my = (miny + maxy) / 2;                     // rotated-space center → world
    const wx = c * mx + s * my, wy = -s * mx + c * my;
    const cssPerM = sc * ppm0;
    const tz = chooseZ(cssPerM, dpr, lat, true);   // HD: >= 1 tile px per device px (capped at 19)
    const z = BASE, f = 2 ** (z - z0);
    return { z, tz, theta, s: sc / f, cx: wx * f, cy: wy * f, sx: pads.padSide + aw / 2, sy: pads.padTop + ah / 2, cssPerM, lat };
  }

  function makeT(v) {
    const c = Math.cos(v.theta), s = Math.sin(v.theta);
    return {
      fwd(x, y) { const dx = x - v.cx, dy = y - v.cy; return { x: v.sx + v.s * (c * dx - s * dy), y: v.sy + v.s * (s * dx + c * dy) }; },
      inv(X, Y) { const u = (X - v.sx) / v.s, w = (Y - v.sy) / v.s; return { x: v.cx + c * u + s * w, y: v.cy - s * u + c * w }; }
    };
  }
  /* tiles (zoom z) covering the screen rect [-m, w+m] x [-m, h+m] for view v */
  function tilesFor(v, w, h, m, z) {
    const T = makeT(v), f = 2 ** (z - v.z);
    const cs = [T.inv(-m, -m), T.inv(w + m, -m), T.inv(-m, h + m), T.inv(w + m, h + m)];
    const xs = cs.map(p => p.x * f / 256), ys = cs.map(p => p.y * f / 256), n = 2 ** z, out = [];
    const x0 = Math.max(0, Math.floor(Math.min(...xs))), x1 = Math.min(n - 1, Math.floor(Math.max(...xs)));
    const y0 = Math.max(0, Math.floor(Math.min(...ys))), y1 = Math.min(n - 1, Math.floor(Math.max(...ys)));
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 2500) return out;  // safety
    // keep only tiles that intersect the rotated viewport quad (separating-axis test on the quad's two edge normals)
    const Q = [0, 1, 3, 2].map(i => [xs[i], ys[i]]), axes = [];
    for (let i = 0; i < 2; i++) { const a = Q[i], b = Q[i + 1]; axes.push([-(b[1] - a[1]), b[0] - a[0]]); }
    const proj = (ax, pts) => { let lo = Infinity, hi = -Infinity; for (const p of pts) { const d = ax[0] * p[0] + ax[1] * p[1]; if (d < lo) lo = d; if (d > hi) hi = d; } return [lo, hi]; };
    const qp = axes.map(ax => proj(ax, Q));
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const sq = [[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]];
      if (axes.every((ax, i) => { const [lo, hi] = proj(ax, sq); return hi >= qp[i][0] && lo <= qp[i][1]; })) out.push([z, x, y]);
    }
    return out;
  }

  /* ---------- styles ---------- */
  const CSS = `
.nbm{position:absolute;inset:0;overflow:hidden;touch-action:none;overscroll-behavior:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
  background:#141a14 radial-gradient(120% 80% at 50% 40%,#1d261c 0%,#121712 70%);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Inter",system-ui,sans-serif;cursor:grab}
.nbm-pickb{position:absolute;left:50%;transform:translateX(-50%);padding:7px 14px;border-radius:999px;background:rgba(12,16,14,.82);color:#fff;font-size:13.5px;font-weight:650;
  box-shadow:0 3px 12px rgba(0,0,0,.35),inset 0 0 0 1px rgba(212,248,74,.5);pointer-events:none;white-space:nowrap;z-index:2}
.nbm.nbm-picking{cursor:crosshair}
.nbm-canvas{position:absolute;left:0;top:0;display:block;pointer-events:none}
.nbm-shade{position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,rgba(0,0,0,.38) 0,rgba(0,0,0,0) 150px,rgba(0,0,0,0) calc(100% - 90px),rgba(0,0,0,.30) 100%)}
.nbm-svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.nbm-pill{position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap;display:flex;align-items:baseline;gap:1px;
  padding:5px 11px 6px 12px;border-radius:999px;background:rgba(12,16,14,.74);-webkit-backdrop-filter:blur(10px) saturate(1.3);backdrop-filter:blur(10px) saturate(1.3);
  color:#fff;font-weight:700;font-size:22px;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums;
  box-shadow:0 3px 12px rgba(0,0,0,.38),inset 0 0 0 1px rgba(255,255,255,.14);will-change:transform}
.nbm-pill small{font-size:13px;font-weight:600;opacity:.72;margin-left:1px;letter-spacing:0}
.nbm-pill.sm{font-size:18px;padding:4px 9px 5px 10px}
.nbm-pill.hide{display:none}
.nbm-pill .nbm-flag{display:none;width:11px;height:14px;margin-right:5px;align-self:center;flex:none}
.nbm-pill.topin .nbm-flag{display:block}
.nbm-attr{position:absolute;left:8px;bottom:6px;font-size:9px;line-height:1.2;color:rgba(255,255,255,.72);text-shadow:0 1px 2px rgba(0,0,0,.8);pointer-events:none;max-width:75%}
.nbm-msg{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;text-align:center;color:rgba(255,255,255,.88);padding:32px;pointer-events:none}
.nbm-msg b{font-size:17px;font-weight:650;margin-bottom:6px}.nbm-msg span{font-size:13px;opacity:.6;max-width:260px;line-height:1.4}
.nbm-msg i{width:44px;height:44px;border-radius:50%;border:2px solid rgba(255,255,255,.25);margin-bottom:14px;display:block;position:relative}
.nbm-msg i:after{content:"";position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:rgba(255,255,255,.5)}
`;
  function injectCSS() {
    if (document.getElementById('nbm-css')) return;
    const st = document.createElement('style'); st.id = 'nbm-css'; st.textContent = CSS; document.head.appendChild(st);
  }
  const el = (tag, cls, parent) => { const e = document.createElement(tag); if (cls) e.className = cls; if (parent) parent.appendChild(e); return e; };

  /* ---------- state ---------- */
  let pickBanner, root, canvas, ctx, cdpr = 1, svg, pills = [], attr, msg, opts = {}, ro;
  let hole = null, G = null, V = null, fitV = null, greenV = null, mode = 'hole', T = null;
  let holeToken = 0;
  let player = null, shots = [];
  let origin = null /* {lat,lon,kind} custom only */, target = null, pinPos = null;
  let raf = 0, dirty = false, lastSig = '', tween = null, tilesTimer = 0;
  const ptrs = new Map(); let gesture = null, lastTap = null;

  const W = () => root ? root.clientWidth : 0, H = () => root ? root.clientHeight : 0;
  const pads = () => ({ padTop: opts.padTop ?? D.padTop, padBottom: opts.padBottom ?? D.padBottom, padSide: opts.padSide ?? D.padSide });
  const dpr = () => Math.min(3, window.devicePixelRatio || 1);

  function scr(p) { if (!ok(p) || !T) return null; const q = wpx(p, V.z); return T.fwd(q.x, q.y); }
  function geo(X, Y) { const q = T.inv(X, Y); return unwpx(q.x, q.y, V.z); }
  const pin = () => pinPos || (G && G.pin);
  /* the player is the origin when plausibly playing this hole: within ~650 yds of the green, no farther from the pin
     than the hole is long (+100), and within ~120 yds of the tee→pin line (so standing on a neighbouring hole doesn't count) */
  function playerOnHole() {
    if (!ok(player) || !G || !G.pin) return false;
    const dp = yd(player, G.pin); if (dp > PLAYER_RANGE) return false;
    if (!G.tee) return true;
    const L = yd(G.tee, G.pin); if (dp > L + 100) return false;
    const ky = 110540, kx = 111320 * Math.cos(G.pin.lat * Math.PI / 180);
    const ax = (G.pin.lon - G.tee.lon) * kx, ay = (G.pin.lat - G.tee.lat) * ky, px = (player.lon - G.tee.lon) * kx, py = (player.lat - G.tee.lat) * ky;
    const t = Math.max(0, Math.min(1, (px * ax + py * ay) / ((ax * ax + ay * ay) || 1)));
    return Math.hypot(px - ax * t, py - ay * t) * 1.09361 <= 120;
  }
  function curOrigin() {
    if (origin) return origin;
    if (playerOnHole()) return { lat: player.lat, lon: player.lon, kind: 'me' };
    if (G && G.tee) return { lat: G.tee.lat, lon: G.tee.lon, kind: 'tee' };
    return null;
  }

  /* ---------- mount ---------- */
  function mount(container, o) {
    injectCSS(); opts = o || {};
    if (root && root.parentNode) root.parentNode.removeChild(root);
    if (ro) ro.disconnect();
    if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
    root = el('div', 'nbm', container);
    root.setAttribute('role', 'application'); root.setAttribute('aria-label', 'Satellite hole map. Drag to measure.');
    canvas = el('canvas', 'nbm-canvas', root); ctx = canvas.getContext('2d'); sizeCanvas();
    el('div', 'nbm-shade', root);
    svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'nbm-svg'); root.appendChild(svg);
    pills = [0, 1, 2].map(() => { const p = el('div', 'nbm-pill hide', root); p.innerHTML = '<svg class="nbm-flag" viewBox="0 0 11 14" aria-hidden="true"><path d="M1.5 13.5V1" stroke="#fff" stroke-width="1.6" stroke-linecap="round"/><path d="M2 1.2c2.6-1 4.6.9 7.6 0v5.2c-3 .9-5-1-7.6 0z" fill="#ff3b30"/></svg><span></span><small>y</small>'; return p; });
    attr = el('div', 'nbm-attr', root); attr.textContent = 'Imagery © Esri, Maxar, Earthstar Geographics · © OpenStreetMap contributors';
    msg = el('div', 'nbm-msg', root); msg.style.display = 'none';
    pickBanner = el('div', 'nbm-pickb', root); pickBanner.style.display = 'none';
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
    root.addEventListener('contextmenu', e => e.preventDefault());
    root.addEventListener('wheel', onWheel, { passive: false });
    ['touchstart', 'touchmove', 'gesturestart', 'gesturechange', 'gestureend', 'dblclick'].forEach(t => root.addEventListener(t, e => e.preventDefault(), { passive: false }));
    if (window.ResizeObserver) { let lw = 0, lh = 0; ro = new ResizeObserver(() => { if (W() !== lw || H() !== lh) { lw = W(); lh = H(); if (hole) redraw(); } }); ro.observe(root); }
    if (hole) showHole(hole);
  }

  /* ---------- tiles: one screen-sized <canvas>, LRU image cache ----------
     (A DOM layer of <img> tiles with a CSS transform made iOS back a huge composited layer and get the tab killed.) */
  const TILE_CAP = 160;      // max HD corridor tiles for one view (step down a zoom above this)
  const CACHE_CAP = 260;     // max decoded tile images held (~68 MB at 256x256x4)
  const QMAX = 8;            // concurrent downloads
  const cache = new Map();   // 'z/x/y' -> {z,x,y,img,state:'queued'|'loading'|'ok'}, Map order = LRU (oldest first)
  let queue = [], inflight = 0, wanted = new Set(), want = { dz: 0, uz: 0 }, tilesDirty = false, reqTimer = 0;

  function sizeCanvas() {
    if (!canvas) return;
    const w = W(), h = H(); let d = dpr();
    if (w * h * d * d > 5e6) d = Math.sqrt(5e6 / Math.max(1, w * h));   // full device resolution, capped at ~5M px
    cdpr = d;
    const bw = Math.max(1, Math.round(w * d)), bh = Math.max(1, Math.round(h * d));
    if (canvas.width !== bw || canvas.height !== bh) { canvas.width = bw; canvas.height = bh; }
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    tilesDirty = true;
  }
  const tkey = (z, x, y) => z + '/' + x + '/' + y;
  function statTiles() { if (root) root.dataset.tiles = [...cache.values()].filter(e => e.img).length; }
  function resetTiles() { holeToken++; queue = []; wanted = new Set(); for (const [k, e] of cache) if (e.state === 'queued') cache.delete(k); }
  function detailZ(v) {
    const cssPerM = v.s * pxPerMeter(v.z, v.lat), zoomed = fitV && v.s > fitV.s * 1.15;
    return chooseZ(cssPerM, dpr(), v.lat, true, opts.maxZoom, zoomed || mode === 'green');
  }
  /* hole corridor: tiles (at zoom z) within ~35 yds of the tee, hole line, fairway, green, bunkers and water */
  const corrMemo = new WeakMap();
  function corridor(h, z) {
    if (!h) return null;
    let byZ = corrMemo.get(h); if (!byZ) { byZ = {}; corrMemo.set(h, byZ); }
    if (byZ[z]) return byZ[z];
    const g = geom(h), lat = (g.pin || g.tee || g.all[0] || { lat: 0 }).lat, set = new Set();
    const ypx = 0.9144 * pxPerMeter(z, lat), buf0 = CORRIDOR_YDS * ypx, step = Math.max(8, Math.min(buf0, 128));
    const mark = (x, y, buf = buf0) => { for (let i = Math.floor((x - buf) / 256); i <= Math.floor((x + buf) / 256); i++) for (let j = Math.floor((y - buf) / 256); j <= Math.floor((y + buf) / 256); j++) set.add(i + '/' + j); };
    const path = (pts, closed) => {
      const P = pts.filter(ok).map(p => wpx(p, z)); if (!P.length) return;
      if (closed) P.push(P[0]);
      mark(P[0].x, P[0].y);
      for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step); for (let k = 1; k <= n; k++) mark(a.x + (b.x - a.x) * k / n, a.y + (b.y - a.y) * k / n); }
    };
    const polys = ['green', 'fairway', 'bunkers', 'water', 'teeBoxes'].flatMap(k => Array.isArray(h[k]) ? h[k] : []).filter(r => Array.isArray(r) && r.filter(ok).length > 2);
    polys.forEach(r => path(r, true));
    path(g.tee && g.pin ? [g.tee, ...g.line, g.pin] : g.line, false);
    [g.tee, g.pin, h.front, h.back].filter(ok).forEach(p => { const q = wpx(p, z); mark(q.x, q.y); });
    if (g.tee) { const q = wpx(g.tee, z); mark(q.x, q.y, Math.max(buf0, TEE_YDS * ypx)); }
    if (g.pin) { const q = wpx(g.pin, z); mark(q.x, q.y, Math.max(buf0, GREEN_YDS * ypx)); }
    for (const r of polys) {   // interiors (big ponds / fairways)
      const P = r.filter(ok).map(p => wpx(p, z)), xs = P.map(p => p.x), ys = P.map(p => p.y);
      for (let i = Math.floor(Math.min(...xs) / 256); i <= Math.floor(Math.max(...xs) / 256); i++) for (let j = Math.floor(Math.min(...ys) / 256); j <= Math.floor(Math.max(...ys) / 256); j++) {
        const cx = (i + .5) * 256, cy = (j + .5) * 256; let inside = false;
        for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a].y > cy) !== (P[b].y > cy) && cx < (P[b].x - P[a].x) * (cy - P[a].y) / (P[b].y - P[a].y) + P[a].x) inside = !inside;
        if (inside) set.add(i + '/' + j);
      }
    }
    return (byZ[z] = set.size ? set : null);
  }
  const inCorr = (h, z, x, y) => { const c = corridor(h, z); return !c || c.has(x + '/' + y); };
  /* HD corridor tiles for view v at zoom z, stepping down a zoom while the view would need more than TILE_CAP tiles */
  function capped(v, w, h, m, z, hl) {
    hl = hl === undefined ? hole : hl;
    const get = zz => tilesFor(v, w, h, m, zz).filter(t => inCorr(hl, zz, t[1], t[2]));
    let list = get(z);
    while (list.length > TILE_CAP && z > MINZ) { z--; list = get(z); }
    return { z, list };
  }
  /* request what view v needs: one detail zoom (+ small margin) and the coarse underlay; drop stale queued requests */
  function ensureTiles(_underToo, v) {
    v = v || V; if (!v) return;
    const w = W(), h = H(), m = Math.max(w, h) * 0.08, { z: dz, list: det } = capped(v, w, h, m, detailZ(v));
    const oz = Math.max(MINZ, dz - OUTSIDE_DROP), uz = Math.max(MINZ - 2, dz - UNDER_DROP);
    const und = tilesFor(v, w, h, Math.max(w, h) * 0.25, uz), out = tilesFor(v, w, h, m, oz);
    want = { dz, oz, uz }; wanted = new Set();
    const detA = [];   // above z19, swap in the best zoom Esri actually has for that area
    for (const [z, x, y] of det) { const mz = z > 19 ? Math.min(z, maxZoomAt(z, x, y)) : z, f = 2 ** (z - mz); detA.push([mz, Math.floor(x / f), Math.floor(y / f)]); }
    const seen = new Set();
    for (const [z, x, y] of und.concat(out, detA)) {
      if (seen.has(tkey(z, x, y))) continue; seen.add(tkey(z, x, y));
      const k = tkey(z, x, y); wanted.add(k);
      if (!cache.has(k)) { cache.set(k, { z, x, y, img: null, state: 'queued' }); queue.push(k); }
    }
    // cancel queued requests that this view no longer needs
    queue = queue.filter(k => { if (wanted.has(k)) return true; const e = cache.get(k); if (e && e.state === 'queued') cache.delete(k); return false; });
    const cx = v.cx, cy = v.cy;   // coarse first, then nearest the view centre (popped from the end)
    const score = k => { const e = cache.get(k), f = 2 ** (BASE - e.z); return (e.z === uz ? 0 : e.z === oz ? 1e15 : 2e15) + ((e.x + .5) * 256 * f - cx) ** 2 + ((e.y + .5) * 256 * f - cy) ** 2; };
    queue.sort((a, b) => score(b) - score(a));
    pump(); evict(); tilesDirty = true; kick();
  }
  function scheduleTiles() { clearTimeout(reqTimer); reqTimer = setTimeout(() => { if (!gesture) ensureTiles(false); }, 160); }
  function pump() {
    while (inflight < QMAX && queue.length) {
      const k = queue.pop(), e = cache.get(k); if (!e || e.state !== 'queued') continue;
      e.state = 'loading'; inflight++;
      const url = tileUrl(e.z, e.x, e.y), img = new Image(); img.decoding = 'async'; e.img = img;
      let fin = false;
      const end = okay => {
        if (fin) return; fin = true; inflight--;
        if (cache.get(k) !== e) { img.src = ''; }                    // evicted meanwhile
        else if (okay && !(e.z > 19 && isPlaceholder(img))) { e.state = 'ok'; tilesDirty = true; kick(); }
        else {                                                      // failed / no imagery at this zoom
          cache.delete(k); img.src = '';
          if (e.z > 19 && navigator.onLine !== false) { noteMissing(e.z, e.x, e.y); scheduleTiles(); }   // fall back to z-1 there
        }
        statTiles(); pump();
      };
      img.onload = () => end(true); img.onerror = () => end(false);
      let src = url;
      try { src = opts.tileURL ? opts.tileURL(url) || url : url; } catch (_) { src = url; }
      if (src !== url || !opts.cacheTile) img.src = src;            // cached locally (blob) or no cache layer
      else Promise.resolve().then(() => opts.cacheTile(url)).catch(() => url).then(b => { if (!fin) img.src = b || url; });  // single fetch
    }
  }
  function evict() {
    if (cache.size <= CACHE_CAP) { statTiles(); return; }
    for (const [k, e] of cache) {            // oldest first; never evict what the current view wants or what is downloading
      if (cache.size <= CACHE_CAP) break;
      if (wanted.has(k) || e.state === 'loading') continue;
      if (e.img) { e.img.onload = e.img.onerror = null; e.img.src = ''; }
      cache.delete(k);
    }
    statTiles();
  }
  function useTile(k, e) { cache.delete(k); cache.set(k, e); }   // LRU bump
  /* best loaded image for tile (z,x,y): itself, else a sub-rect of a loaded ancestor (no holes while loading) */
  function tileSrc(z, x, y) {
    for (let k = 0; k <= 7 && z - k >= MINZ - 3; k++) {
      const n = 2 ** k, key = tkey(z - k, Math.floor(x / n), Math.floor(y / n)), e = cache.get(key);
      if (e && e.state === 'ok') { useTile(key, e); const sz = 256 / n; return [e.img, (x % n) * sz, (y % n) * sz, sz]; }
    }
    return null;
  }
  function drawTiles() {
    tilesDirty = false;
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (!V) return;
    const c = Math.cos(V.theta), sn = Math.sin(V.theta), k = V.s, d = cdpr;
    const OX = Math.floor(V.cx / 256) * 256, OY = Math.floor(V.cy / 256) * 256, ax = V.cx - OX, ay = V.cy - OY;
    // local origin keeps canvas matrix numbers small (canvas uses float32 internally)
    ctx.setTransform(d * k * c, d * k * sn, -d * k * sn, d * k * c, d * (V.sx - k * (c * ax - sn * ay)), d * (V.sy - k * (sn * ax + c * ay)));
    ctx.imageSmoothingEnabled = true; try { ctx.imageSmoothingQuality = 'high'; } catch (_) { }
    const w = W(), h = H(), ov = 0.6 / k;   // ~0.6 css px overlap hides seams under rotation
    for (const z of [want.uz, want.oz, want.dz]) {
      if (!z) continue;
      const list = tilesFor(V, w, h, 8, z); if (list.length > 600) continue;
      const size = 256 * 2 ** (BASE - z), hd = z === want.dz && z !== want.oz;
      for (const [, x, y] of list) {
        if (hd && !inCorr(hole, z, x, y)) continue;   // outside the hole corridor: the lower-zoom layer is enough
        const src = tileSrc(z, x, y); if (!src) continue;
        try { ctx.drawImage(src[0], src[1], src[2], src[3], src[3], x * size - OX, y * size - OY, size + ov, size + ov); } catch (_) { }
      }
    }
  }
  function applyTransform() { T = makeT(V); tilesDirty = true; kick(); }
  function kick() { if (!raf) raf = requestAnimationFrame(frame); }

  /* ---------- public: showHole / view ---------- */
  function showHole(h) {
    if (pick) endPick(null);
    hole = h || null; origin = null; target = null; pinPos = null; mode = 'hole'; tween = null;
    G = geom(hole); lastSig = '';
    if (!root) return;
    sizeCanvas();
    const w = W(), ht = H();
    fitV = (w && ht) ? computeView(hole, 'hole', w, ht, dpr(), pads()) : null;
    if (!fitV) {
      V = null; T = null; tilesDirty = true; kick(); svg.innerHTML = ''; pills.forEach(p => p.classList.add('hide'));
      msg.style.display = (w && ht) ? 'flex' : 'none'; msg.style.paddingTop = (pads().padTop + 40) + 'px';
      msg.innerHTML = '<i></i><b>No map for this hole</b><span>The course data has no tee, green or outline for this hole, so there is nothing to draw yet.</span>';
      attr.style.display = 'none';
      fire(); return;
    }
    msg.style.display = 'none'; attr.style.display = '';
    greenV = computeView(hole, 'green', w, ht, dpr(), pads(), fitV.theta);
    avoidShift(fitV);
    V = { ...fitV }; lastSize = w + 'x' + ht;
    resetTiles(); applyTransform(); ensureTiles(true);
    invalidate();
  }
  /* opts.avoid: DOMRects (viewport coords) or a function returning them, e.g. a floating card. Shift the hole sideways
     (or shrink it a little) so the tee, pin and green stay out from under them. */
  function avoidRects() {
    let r = opts.avoid; try { if (typeof r === 'function') r = r(); } catch (e) { r = null; }
    if (!r) return [];
    const b = root.getBoundingClientRect();
    return (Array.isArray(r) ? r : [r]).filter(q => q && q.width > 0 && q.height > 0)
      .map(q => ({ l: q.left - b.left - 18, r: q.right - b.left + 18, t: q.top - b.top - 18, b: q.bottom - b.top + 18 }));
  }
  /* opts.labelAvoid: like opts.avoid, but only keeps map labels (e.g. the dispersion pill) out from under buttons */
  function labelAvoidRects() {
    let r = opts.labelAvoid; try { if (typeof r === 'function') r = r(); } catch (e) { r = null; }
    if (!r) return [];
    const b = root.getBoundingClientRect();
    return (Array.isArray(r) ? r : [r]).filter(q => q && q.width > 0 && q.height > 0)
      .map(q => ({ l: q.left - b.left - 6, r: q.right - b.left + 6, t: q.top - b.top - 6, b: q.bottom - b.top + 6 }));
  }
  function avoidShift(v) {
    const R = avoidRects(); if (!R.length) return;
    const key = [G.tee, G.pin, ...G.green.filter((_, i) => i % 3 === 0)].filter(ok).map(p => wpx(p, v.z));
    if (!key.length) return;
    const w = W(), P = pads();
    for (let iter = 0; iter < 4; iter++) {
      const t = makeT(v), pts = key.map(q => t.fwd(q.x, q.y));
      const hits = pts.filter(q => R.some(r => q.x > r.l && q.x < r.r && q.y > r.t && q.y < r.b));
      if (!hits.length) return;
      const minX = Math.min(...pts.map(q => q.x)), maxX = Math.max(...pts.map(q => q.x));
      const cands = [];
      for (const r of R) for (const q of hits) if (q.y > r.t && q.y < r.b) { cands.push(r.r - q.x); cands.push(r.l - q.x); }
      const okShift = cands.filter(d => minX + d >= P.padSide && maxX + d <= w - P.padSide && !pts.some(q => R.some(r => q.x + d > r.l && q.x + d < r.r && q.y > r.t && q.y < r.b)));
      if (okShift.length) { okShift.sort((a, b) => Math.abs(a) - Math.abs(b)); v.sx += okShift[0]; return; }
      v.s *= 0.9;   // no clean sideways shift: zoom out a touch and retry
    }
  }
  function view(m) {
    if (!V || !fitV) { mode = m === 'green' ? 'green' : 'hole'; return; }
    mode = m === 'green' && greenV ? 'green' : 'hole';
    animateTo(mode === 'green' ? greenV : fitV);
  }
  function animateTo(to) {
    const from = { ...V }, t0 = performance.now(), dur = 320;
    tween = { to };
    const step = now => {
      if (!tween || tween.to !== to) return;
      const k = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      const ls = Math.log(from.s) + (Math.log(to.s) - Math.log(from.s)) * e;
      V = { ...V, s: Math.exp(ls), cx: from.cx + (to.cx - from.cx) * e, cy: from.cy + (to.cy - from.cy) * e, sx: from.sx + (to.sx - from.sx) * e, sy: from.sy + (to.sy - from.sy) * e };
      applyTransform(); invalidate();
      if (k < 1) requestAnimationFrame(step); else { tween = null; ensureTiles(false); }
    };
    ensureTiles(false, to);
    requestAnimationFrame(step);
  }

  /* ---------- public: misc ---------- */
  function setPlayer(p) { player = p && ok(p) ? { lat: p.lat, lon: p.lon, acc: +p.acc || null } : null; invalidate(); }
  let disp = null, shotDots = [];
  function setDispersion(d) {
    disp = d && ok(d.center) && +d.long95 > 0 && +d.lat95 > 0 ? d : null; invalidate();
  }
  function setShotDots(list) { shotDots = (Array.isArray(list) ? list : []).filter(ok); invalidate(); }
  function setShots(list) { shots = (Array.isArray(list) ? list : []).filter(s => s && ok(s.pos)); invalidate(); }
  function resetMeasure() { origin = null; target = null; pinPos = null; invalidate(); }
  let lastSize = '';
  function redraw() {
    if (!root) return;
    const size = W() + 'x' + H();
    if (V && size === lastSize) { applyTransform(); ensureTiles(false); invalidate(); return; }  // same size & hole: just repaint
    sizeCanvas();
    const keepMode = mode, keep = { origin, target, pinPos };
    showHole(hole); origin = keep.origin; target = keep.target; pinPos = keep.pinPos;
    if (keepMode === 'green' && greenV) { mode = 'green'; V = { ...greenV }; applyTransform(); ensureTiles(false); }
    invalidate();
  }
  function tileURLsForCourse(course, o) {
    const maxZ = Math.min(MAXZ, (o && o.maxZoom) || MAXZ), out = new Set(), d = 3, P = { ...D, ...(opts.padTop != null ? { padTop: opts.padTop } : {}), ...(opts.padBottom != null ? { padBottom: opts.padBottom } : {}) };
    // the two common iPhone portrait sizes (6.1" and 6.7"), map filling the screen
    for (const [w, h] of [[390, 844], [430, 932]]) for (const hl of (course && course.holes) || []) {
      const hv = computeView(hl, 'hole', w, h, d, P); if (!hv) continue;
      const gv = computeView(hl, 'green', w, h, d, P, hv.theta);
      const m = Math.max(w, h) * 0.08, { z: dz, list: det } = capped(hv, w, h, m, Math.min(hv.tz, maxZ), hl);
      const oz = Math.max(MINZ, dz - OUTSIDE_DROP), uz = Math.max(MINZ - 2, dz - UNDER_DROP);
      for (const t of det) out.add(tileUrl(...t));
      for (const t of tilesFor(hv, w, h, m, oz)) out.add(tileUrl(...t));
      for (const t of tilesFor(hv, w, h, Math.max(w, h) * 0.25, uz)) out.add(tileUrl(...t));
      if (gv) { const gz = capped(gv, w, h, m, Math.min(gv.tz, maxZ), hl); for (const t of gz.list) out.add(tileUrl(...t)); for (const t of tilesFor(gv, w, h, m, Math.max(MINZ, gz.z - OUTSIDE_DROP))) out.add(tileUrl(...t)); }
    }
    return [...out];
  }

  /* ---------- measuring object ---------- */
  function measure() {
    const o = curOrigin(), p = pin();
    return {
      mode: target ? 'target' : 'none',
      origin: o ? { lat: o.lat, lon: o.lon, kind: o.kind } : null,
      target: target ? { lat: target.lat, lon: target.lon } : null,
      pin: p ? { lat: p.lat, lon: p.lon } : null,
      d1: target ? yd(o, target) : null,
      d2: target ? yd(target, p) : null,
      d0: yd(o, p),
      aim: target ? { lat: target.lat, lon: target.lon } : null,   // aim for a new shot (null: app infers pin / line)
      onHole: playerOnHole(),                       // single source of truth for "is the player on this hole"
      gpsYdsToPin: ok(player) ? yd(player, p) : null // straight-line GPS yards to the pin (even when not on the hole)
    };
  }
  function fire() {
    if (!opts.onMeasure) return;
    const m = measure();
    const sig = JSON.stringify([m.mode, m.origin && m.origin.kind, m.d0, m.d1, m.d2, m.target && m.target.lat.toFixed(7), m.target && m.target.lon.toFixed(7), m.pin && m.pin.lat.toFixed(7), m.origin && m.origin.lat.toFixed(7), m.onHole, m.gpsYdsToPin]);
    if (sig === lastSig) return; lastSig = sig;
    try { opts.onMeasure(m); } catch (e) { setTimeout(() => { throw e; }); }
  }

  /* ---------- overlay render (rAF) ---------- */
  function invalidate() { dirty = true; if (!raf) raf = requestAnimationFrame(frame); }
  function frame() { raf = 0; if (tilesDirty) drawTiles(); if (!dirty) return; dirty = false; render(); fire(); }

  const f1 = n => n.toFixed(1);
  function seg(a, b, r0, r1) {   // line from a to b, trimmed by r0 at a and r1 at b
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy); if (L < r0 + r1 + 2) return '';
    const ux = dx / L, uy = dy / L, x1 = a.x + ux * r0, y1 = a.y + uy * r0, x2 = b.x - ux * r1, y2 = b.y - uy * r1;
    const d = `M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}`;
    return `<path d="${d}" stroke="rgba(0,0,0,.32)" stroke-width="5.5" stroke-linecap="round" fill="none"/><path d="${d}" stroke="#fff" stroke-width="2.75" stroke-linecap="round" fill="none"/>`;
  }
  function placePill(i, d, at, small, toPin) {
    const p = pills[i];
    if (d == null || !at) { p.classList.add('hide'); p._at = null; p._rect = null; return; }
    p._at = at;
    p.classList.remove('hide'); p.classList.toggle('sm', !!small); p.classList.toggle('topin', !!toPin);
    const t = String(d) + (small ? 's' : '') + (toPin ? 'p' : '');
    if (p._t !== t) { p.children[1].textContent = String(d); p._t = t; p._w = p.offsetWidth || 60; p._h = p.offsetHeight || 32; }  // measure only when text changes
    const w = p._w, h = p._h;
    const P = pads();
    let x = Math.max(4, Math.min(W() - w - 4, at.x - w / 2)), y = Math.max(P.padTop - 24, Math.min(H() - h - 4, at.y - h / 2));
    // keep clear of the flag, origin, target ring and pills already placed
    const obs = pillObstacles(i), hit = (X, Y) => obs.some(r => X < r.r && X + w > r.l && Y < r.b && Y + h > r.t);
    if (hit(x, y)) {
      let best = null;
      for (let k = 1; k <= 8 && !best; k++) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
        const X = Math.max(4, Math.min(W() - w - 4, x + dx * k * 14)), Y = Math.max(P.padTop - 24, Math.min(H() - h - 4, y + dy * k * 12));
        if (!hit(X, Y)) { best = [X, Y]; break; }
      }
      if (best) [x, y] = best;
    }
    p._rect = { l: x - 4, r: x + w + 4, t: y - 4, b: y + h + 4 };
    p.style.transform = `translate3d(${f1(x)}px,${f1(y)}px,0)`;
  }
  let obsBase = [];
  function pillObstacles(i) { return obsBase.concat(pills.slice(0, i).map(q => q._rect).filter(Boolean)); }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  function render() {
    if (!V || !T) return;
    const o = curOrigin(), p = pin(), O = scr(o), Pp = scr(p), Tg = scr(target);
    const ppm = V.s * pxPerMeter(V.z, V.lat);   // css px per meter
    let s = '';
    const m = measure();
    obsBase = [];
    if (Pp) obsBase.push({ l: Pp.x - 6, r: Pp.x + 22, t: Pp.y - 40, b: Pp.y + 6 });
    if (O) obsBase.push({ l: O.x - 14, r: O.x + 14, t: O.y - 14, b: O.y + 14 });
    if (Tg) obsBase.push({ l: Tg.x - 22, r: Tg.x + 22, t: Tg.y - 22, b: Tg.y + 22 });
    if (Tg) {
      placePill(0, O ? m.d1 : null, O ? pillAt(O, Tg) : null);
      placePill(1, Pp ? m.d2 : null, Pp ? pillAt(Tg, Pp) : null, false, true);
    } else {
      placePill(0, O && Pp ? m.d0 : null, O && Pp ? pillAt(O, Pp) : null);
      placePill(1, null);
    }
    placePill(2, null);
    hzRects = [];
    const hz = (O && Pp && opts.hazardLabels !== false) ? hazardLabels(o, p, O) : '';
    dispLabel = '';
    s += dispersionSVG(ppm);
    s += hz;
    // shots
    const sp = shots.map(x => scr(x.pos)).filter(Boolean);
    if (sp.length > 1) s += `<path d="M${sp.map(q => f1(q.x) + ' ' + f1(q.y)).join('L')}" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="1.75" stroke-dasharray="4 5" stroke-linecap="round"/>`;
    sp.forEach((q, i) => { s += `<circle cx="${f1(q.x)}" cy="${f1(q.y)}" r="9.5" fill="#fff" stroke="rgba(0,0,0,.35)" stroke-width="1"/><text x="${f1(q.x)}" y="${f1(q.y)}" dy="4" text-anchor="middle" font-size="11" font-weight="800" fill="#0f1a14">${i + 1}</text>`; });
    // tee marker (when origin isn't the tee)
    const Te = scr(G.tee);
    if (Te && (!o || o.kind !== 'tee')) s += `<g data-role="tee"><circle cx="${f1(Te.x)}" cy="${f1(Te.y)}" r="5" fill="rgba(255,255,255,.85)" stroke="rgba(0,0,0,.4)" stroke-width="1.5"/></g>`;
    // lines
    const ringR = 17;
    if (O && Tg) s += seg(O, Tg, o.kind === 'me' ? 10 : 8, ringR + 1);
    if (Tg && Pp) s += seg(Tg, Pp, ringR + 1, 3);
    if (O && Pp && !Tg) s += seg(O, Pp, o.kind === 'me' ? 10 : 8, 3);
    // player
    const Me = scr(player);
    if (Me) {
      const hr = Math.max(16, Math.min(70, (player.acc || 5) * ppm));
      s += `<g data-role="player"><circle cx="${f1(Me.x)}" cy="${f1(Me.y)}" r="${f1(hr)}" fill="rgba(10,132,255,.16)" stroke="rgba(10,132,255,.4)" stroke-width="1"/>` +
        `<circle cx="${f1(Me.x)}" cy="${f1(Me.y + 1)}" r="9.5" fill="rgba(0,0,0,.28)"/><circle cx="${f1(Me.x)}" cy="${f1(Me.y)}" r="8" fill="#0a84ff" stroke="#fff" stroke-width="3"/></g>`;
    }
    // origin handle (tee or custom)
    if (O && o.kind !== 'me') {
      const grab = gesture && gesture.kind === 'origin';
      s += `<g data-role="origin" data-x="${f1(O.x)}" data-y="${f1(O.y)}"><circle cx="${f1(O.x)}" cy="${f1(O.y)}" r="${grab ? 14 : 11}" fill="rgba(0,0,0,.28)" stroke="#fff" stroke-width="2"/><circle cx="${f1(O.x)}" cy="${f1(O.y)}" r="4.5" fill="#fff"/>`;
      if (o.kind === 'custom') {   // small START tag below the handle
        const ty = O.y + 30 > H() - 8 ? O.y - 30 : O.y + 22;
        s += `<rect x="${f1(O.x - 21)}" y="${f1(ty)}" width="42" height="15" rx="7.5" fill="rgba(12,16,14,.78)" stroke="rgba(255,255,255,.2)" stroke-width="1"/>` +
          `<text x="${f1(O.x)}" y="${f1(ty + 10.6)}" text-anchor="middle" font-size="9" font-weight="800" letter-spacing=".08em" fill="#fff">START</text>`;
      }
      s += '</g>';
    }
    else if (O) s += `<g data-role="origin" data-x="${f1(O.x)}" data-y="${f1(O.y)}"></g>`;
    // flag
    if (Pp) {
      const x = Pp.x, y = Pp.y;
      s += `<g data-role="pin" data-x="${f1(x)}" data-y="${f1(y)}">` +
        `<ellipse cx="${f1(x)}" cy="${f1(y + 1)}" rx="6" ry="2.6" fill="rgba(0,0,0,.4)"/>` +
        `<path d="M${f1(x)} ${f1(y)}V${f1(y - 34)}" stroke="rgba(0,0,0,.35)" stroke-width="4" stroke-linecap="round"/>` +
        `<path d="M${f1(x)} ${f1(y)}V${f1(y - 34)}" stroke="#fff" stroke-width="2" stroke-linecap="round"/>` +
        `<path d="M${f1(x + 1)} ${f1(y - 34)}c6 -2 11 2 17 0v11c-6 2 -11 -2 -17 0z" fill="#ff3b30" stroke="rgba(0,0,0,.25)" stroke-width=".75"/>` +
        `<circle cx="${f1(x)}" cy="${f1(y)}" r="3" fill="#fff" stroke="rgba(0,0,0,.45)" stroke-width="1"/></g>`;
    }
    // target ring
    if (Tg) {
      const act = gesture && gesture.kind === 'target', r = act ? 20 : ringR;
      s += `<g data-role="target" data-x="${f1(Tg.x)}" data-y="${f1(Tg.y)}"><circle cx="${f1(Tg.x)}" cy="${f1(Tg.y)}" r="${r + 1.5}" fill="none" stroke="rgba(0,0,0,.3)" stroke-width="2.5"/>` +
        `<circle cx="${f1(Tg.x)}" cy="${f1(Tg.y)}" r="${r}" fill="rgba(255,255,255,.14)" stroke="#fff" stroke-width="2.5"/>` +
        `<circle cx="${f1(Tg.x)}" cy="${f1(Tg.y)}" r="2.5" fill="#fff"/></g>`;
    }
    const PM = scr(pickMark);
    if (PM) s += `<g data-role="pick"><circle cx="${f1(PM.x)}" cy="${f1(PM.y)}" r="12" fill="none" stroke="rgba(0,0,0,.4)" stroke-width="4"/><circle cx="${f1(PM.x)}" cy="${f1(PM.y)}" r="12" fill="rgba(212,248,74,.18)" stroke="#D4F84A" stroke-width="2"/>` +
      `<path d="M${f1(PM.x - 18)} ${f1(PM.y)}h10M${f1(PM.x + 8)} ${f1(PM.y)}h10M${f1(PM.x)} ${f1(PM.y - 18)}v10M${f1(PM.x)} ${f1(PM.y + 8)}v10" stroke="#D4F84A" stroke-width="2" stroke-linecap="round"/></g>`;
    svg.innerHTML = s + dispLabel;
  }
  /* reach / carry numbers on bunkers and water between the origin and the pin (max 4, nearest first).
     Small number at the near edge (reach), bolder one at the far edge (carry), in sand / water colour. */
  /* dispersion ellipse: 95% soft fill + thin edge, 68% brighter core, label pill beyond the far edge */
  const LIME = '#D4F84A'; let dispLabel = '';   // label is drawn last, above the measuring lines
  function dispersionSVG(ppm) {
    let out = '';
    for (const q of shotDots) {   // tracked landings on this hole
      const S = scr(q); if (!S) continue;
      out += q.excluded
        ? `<circle cx="${f1(S.x)}" cy="${f1(S.y)}" r="4" fill="rgba(0,0,0,.25)" stroke="#fff" stroke-opacity=".85" stroke-width="1.5"/>`
        : `<circle cx="${f1(S.x)}" cy="${f1(S.y)}" r="4.5" fill="#fff" stroke="rgba(0,0,0,.55)" stroke-width="1.25"/>`;
    }
    if (!disp) return out ? `<g data-role="shotdots">${out}</g>` : '';
    const d = disp, C = scr(d.center); if (!C) return out;
    // aim direction on screen: from the bearing (compass degrees) or from→aim / from→center
    let br = +d.bearing;
    if (!isFinite(br)) { const a = [d.from, d.aim].every(ok) ? [d.from, d.aim] : ok(d.from) ? [d.from, d.center] : null;
      if (a) { const ky = 110540, kx = 111320 * Math.cos(a[0].lat * Math.PI / 180); br = Math.atan2((a[1].lon - a[0].lon) * kx, (a[1].lat - a[0].lat) * ky) * 180 / Math.PI; } else br = 0; }
    const rad = br * Math.PI / 180, m = 20 / 1.09361;
    const ahead = { lat: d.center.lat + Math.cos(rad) * m / 110540, lon: d.center.lon + Math.sin(rad) * m / (111320 * Math.cos(d.center.lat * Math.PI / 180)) };
    const A = scr(ahead), ux = (A.x - C.x), uy = (A.y - C.y), ul = Math.hypot(ux, uy) || 1, dx = ux / ul, dy = uy / ul;
    const ang = Math.atan2(dy, dx) * 180 / Math.PI, k = 0.9144 * ppm;
    const L95 = Math.max(6, d.long95 * k), W95 = Math.max(4, d.lat95 * k);
    const L68 = Math.max(3, (+d.long68 || d.long95 * 0.6) * k), W68 = Math.max(2, (+d.lat68 || d.lat95 * 0.6) * k);
    const prior = d.source === 'prior', tr = `rotate(${f1(ang)} ${f1(C.x)} ${f1(C.y)})`;
    out += `<g data-role="dispersion" transform="${tr}">` +
      `<ellipse cx="${f1(C.x)}" cy="${f1(C.y)}" rx="${f1(L95)}" ry="${f1(W95)}" fill="${LIME}" fill-opacity=".13" stroke="rgba(0,0,0,.35)" stroke-width="3"/>` +
      `<ellipse cx="${f1(C.x)}" cy="${f1(C.y)}" rx="${f1(L95)}" ry="${f1(W95)}" fill="none" stroke="${LIME}" stroke-opacity=".85" stroke-width="1.4"${prior ? ' stroke-dasharray="5 4"' : ''}/>` +
      `<ellipse cx="${f1(C.x)}" cy="${f1(C.y)}" rx="${f1(L68)}" ry="${f1(W68)}" fill="${LIME}" fill-opacity=".22" stroke="${LIME}" stroke-opacity=".55" stroke-width="1"/>` +
      `<circle cx="${f1(C.x)}" cy="${f1(C.y)}" r="2" fill="${LIME}"/></g>`;
    if (d.label) {
      const txt = String(d.label).slice(0, 28).replace(/[<&>"]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' })[c]);
      const w = Math.round(String(d.label).slice(0, 28).length * 6.7 + 24), h = 20;
      const ext = L95 + 6 + Math.abs(dx) * w / 2 + Math.abs(dy) * h / 2;   // just beyond the far edge
      let P = { x: C.x + dx * ext, y: C.y + dy * ext };
      const taken = pills.map(q => q._rect).filter(Boolean).concat(obsBase, labelAvoidRects());   // also keep clear of floating buttons
      const clash = Q => taken.some(t => Q.x - w / 2 < t.r && Q.x + w / 2 > t.l && Q.y - h / 2 < t.b && Q.y + h / 2 > t.t);
      if (clash(P)) { const nx = -dy, ny = dx; for (const sgn of [1, -1]) { const Q = { x: C.x + nx * sgn * (W95 + w / 2 + 6), y: C.y + ny * sgn * (W95 + h / 2 + 6) }; if (!clash(Q)) { P = Q; break; } } }
      let x = Math.max(4, Math.min(W() - w - 4, P.x - w / 2)), y = Math.max(pads().padTop - 24, Math.min(H() - h - 4, P.y - h / 2));
      for (const t of labelAvoidRects()) if (x < t.r && x + w > t.l && y < t.b && y + h > t.t) x = Math.max(4, t.l - w - 2);
      dispLabel = `<g data-role="disp-label"><rect x="${f1(x)}" y="${f1(y)}" width="${w}" height="${h}" rx="10" fill="rgba(12,16,14,.78)" stroke="rgba(212,248,74,.45)" stroke-width="1"/>` +
        `<circle cx="${f1(x + 10)}" cy="${f1(y + h / 2)}" r="3" fill="${LIME}"${prior ? ' fill-opacity=".6"' : ''}/>` +
        `<text x="${f1(x + 17)}" y="${f1(y + 14)}" font-size="11.5" font-weight="700" fill="#fff" style="font-variant-numeric:tabular-nums">${txt}</text></g>`;
    }
    return out;
  }
  let hzRects = [];
  function hazardLabels(o, p, O) {
    if (!hole) return '';
    const ky = 110540, kx = 111320 * Math.cos(o.lat * Math.PI / 180);
    const vx = (p.lon - o.lon) * kx, vy = (p.lat - o.lat) * ky, L = Math.hypot(vx, vy) || 1, d0 = L * 1.09361;
    const list = [];
    for (const [key, col] of [['bunkers', '#F6E3A8'], ['water', '#8ED4FF']]) {
      for (const poly of (Array.isArray(hole[key]) ? hole[key] : [])) {
        const pts = (Array.isArray(poly) ? poly : []).filter(ok); if (pts.length < 3) continue;
        let near = null, far = null, nd = Infinity, fd = -Infinity, al = 0, lt = 0;
        for (const q of pts) {
          const x = (q.lon - o.lon) * kx, y = (q.lat - o.lat) * ky, d = Math.hypot(x, y) * 1.09361;
          if (d < nd) { nd = d; near = q; } if (d > fd) { fd = d; far = q; }
          al += (x * vx + y * vy) / L; lt += (vx * y - vy * x) / L;
        }
        al = al / pts.length * 1.09361; lt = Math.abs(lt / pts.length) * 1.09361;
        if (al < 15 || nd > d0 - 5 || lt > 60 || nd < 8) continue;   // ahead of you, short of the pin, near the line
        list.push({ near, far, nd: Math.round(nd), fd: Math.round(fd), col, c: centroid(pts) });
      }
    }
    list.sort((a, b) => a.nd - b.nd);
    const taken = pills.map(q => q._rect).filter(Boolean).concat(obsBase);
    let out = '';
    const label = (q, c, txt, col, big) => {
      const S = scr(q), C = scr(c); if (!S || !C) return;
      let dx = S.x - C.x, dy = S.y - C.y; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      const x = S.x + dx * 11, y = S.y + dy * 11, w = big ? 24 : 20, h = big ? 15 : 13;
      const r = { l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 };
      if (r.t < pads().padTop - 10 || r.b > H() - 14 || r.l < 2 || r.r > W() - 2) return;
      if (taken.some(t => r.l < t.r && r.r > t.l && r.t < t.b && r.b > t.t)) return;
      taken.push(r); hzRects.push(r);
      out += `<text x="${f1(x)}" y="${f1(y)}" dy="${big ? 4.5 : 4}" text-anchor="middle" font-size="${big ? 12.5 : 10.5}" font-weight="${big ? 800 : 650}" fill="${col}" fill-opacity="${big ? 1 : .85}" stroke="rgba(0,0,0,.7)" stroke-width="3" paint-order="stroke" style="font-variant-numeric:tabular-nums">${txt}</text>`;
    };
    for (const hz of list.slice(0, 4)) { label(hz.far, hz.c, hz.fd, hz.col, true); if (hz.fd - hz.nd >= 6) label(hz.near, hz.c, hz.nd, hz.col, false); }
    return out ? `<g data-role="hazards">${out}</g>` : '';
  }
  function clipSeg(a, b) {   // Liang-Barsky against the unobstructed screen area
    const P = pads(), x0 = 8, x1 = W() - 8, y0 = Math.max(8, P.padTop - 24), y1 = H() - Math.max(8, P.padBottom - 4);
    let t0 = 0, t1 = 1; const dx = b.x - a.x, dy = b.y - a.y;
    for (const [p, q] of [[-dx, a.x - x0], [dx, x1 - a.x], [-dy, a.y - y0], [dy, y1 - a.y]]) {
      if (p === 0) { if (q < 0) return null; continue; }
      const r = q / p; if (p < 0) { if (r > t1) return null; if (r > t0) t0 = r; } else { if (r < t0) return null; if (r < t1) t1 = r; }
    }
    return [{ x: a.x + dx * t0, y: a.y + dy * t0 }, { x: a.x + dx * t1, y: a.y + dy * t1 }];
  }
  function pillAt(a0, b0) {
    const c = clipSeg(a0, b0); if (!c) return null;
    const [a, b] = c, L = Math.hypot(b.x - a.x, b.y - a.y), m = mid(a, b);
    if (L > 90) return m;
    // short segment: put the pill beside the line instead of on top of the markers
    const nx = -(b.y - a.y) / (L || 1), ny = (b.x - a.x) / (L || 1), side = nx >= 0 ? 1 : -1;
    return { x: m.x + nx * 34 * side, y: m.y + ny * 34 * side };
  }

  /* ---------- input ----------
     one finger: drag = pan, tap = place/move the target; drag that starts on the target ring, the origin handle or
     (green / zoomed view) the pin moves that handle; hold the blue dot ~300ms to pick it up.
     two fingers: pinch zoom + pan. double-tap: reset the view and the measurement. */
  const TAP_MOVE = 10, TAP_MS = 300;
  const near = (a, x, y, r = HIT) => a && Math.hypot(a.x - x, a.y - y) <= r;
  function local(e) { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  const zoomedIn = () => mode === 'green' || (fitV && V && V.s > fitV.s * 1.25);
  function onDown(e) {
    if (!V) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try { root.setPointerCapture(e.pointerId); } catch (_) { }
    const q = local(e); ptrs.set(e.pointerId, q);
    tween = null;
    if (ptrs.size === 2) {   // pinch: undo whatever the first finger just did to a handle
      if (gesture && gesture.timer) clearTimeout(gesture.timer);
      if (gesture && gesture.before) { ({ origin, target, pinPos } = gesture.before); }
      const [a, b] = [...ptrs.values()], m = mid(a, b), wq = T.inv(m.x, m.y);
      gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: V.s, wx: wq.x, wy: wq.y };
      invalidate(); return;
    }
    if (ptrs.size > 2) return;
    const before = { origin, target, pinPos }, o = curOrigin();
    const O = scr(o), P = scr(pin()), Tg = pick ? null : scr(target);
    let g;
    if (!pick && O && o.kind === 'me' && near(O, q.x, q.y)) g = { kind: 'pan', pendingMe: { dx: O.x - q.x, dy: O.y - q.y } };
    else if (!pick && O && near(O, q.x, q.y)) g = { kind: 'origin', dx: O.x - q.x, dy: O.y - q.y };
    else if (!pick && zoomedIn() && P && (near(P, q.x, q.y) || near({ x: P.x + 6, y: P.y - 24 }, q.x, q.y, 20))) g = { kind: 'pin', dx: P.x - q.x, dy: P.y - q.y };
    else if (Tg && near(Tg, q.x, q.y, 30)) g = { kind: 'target', dx: Tg.x - q.x, dy: Tg.y - q.y };
    else g = { kind: 'pan' };
    const wq = T.inv(q.x, q.y);
    Object.assign(g, { before, x0: q.x, y0: q.y, wx: wq.x, wy: wq.y, t0: performance.now(), moved: false, id: e.pointerId });
    gesture = g;
    if (g.pendingMe) {   // your own blue dot: hold ~300ms to pick it up; otherwise it's a pan or a tap
      g.timer = setTimeout(() => { if (gesture === g && !g.moved) { g.kind = 'origin'; g.dx = g.pendingMe.dx; g.dy = g.pendingMe.dy; g.pendingMe = null; g.held = true; invalidate(); } }, HOLD_ME);
    }
    if (g.kind !== 'pan') invalidate();
  }
  function apply(q) {
    const g = gesture, p = geo(q.x + g.dx, q.y + g.dy);
    if (g.kind === 'target') target = p;
    else if (g.kind === 'origin') origin = { lat: p.lat, lon: p.lon, kind: 'custom' };
    else if (g.kind === 'pin') pinPos = p;
    invalidate();
  }
  const maxScale = () => Math.max(greenV ? greenV.s * 3 : 0, fitV.s * 10);
  function clampView() {   // don't let the hole be dragged away entirely
    if (!fitV) return;
    // lenient and zoom-independent: anywhere within the hole (+ a screen of margin at the fit zoom). Never re-centres.
    const lim = Math.max(W(), H()) * 1.0 / fitV.s;
    V.cx = Math.max(fitV.cx - lim, Math.min(fitV.cx + lim, V.cx)); V.cy = Math.max(fitV.cy - lim, Math.min(fitV.cy + lim, V.cy));
  }
  function anchor(wx, wy, X, Y) {   // move the view so world point (wx,wy) sits under screen point (X,Y)
    const c = Math.cos(V.theta), s = Math.sin(V.theta), u = (X - V.sx) / V.s, w = (Y - V.sy) / V.s;
    V.cx = wx - (c * u + s * w); V.cy = wy - (-s * u + c * w);
  }
  let panReq = 0;
  function onMove(e) {
    if (!ptrs.has(e.pointerId) || !gesture) return;
    e.preventDefault();
    const q = local(e); ptrs.set(e.pointerId, q);
    if (gesture.kind === 'pinch') {
      if (ptrs.size < 2) return;
      const [a, b] = [...ptrs.values()], m = mid(a, b), d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      V = { ...V, s: Math.max(fitV.s * 0.6, Math.min(maxScale(), gesture.s0 * d / gesture.d0)) };
      anchor(gesture.wx, gesture.wy, m.x, m.y); clampView();
      applyTransform(); invalidate(); return;   // no tile requests mid-pinch; requested on gesture end
    }
    if (e.pointerId !== gesture.id || gesture.kind === 'idle') return;
    if (!gesture.moved && Math.hypot(q.x - gesture.x0, q.y - gesture.y0) > TAP_MOVE) {
      gesture.moved = true; if (gesture.pendingMe) { clearTimeout(gesture.timer); gesture.pendingMe = null; }
    }
    if (!gesture.moved) return;
    if (gesture.kind === 'pan') {
      V = { ...V }; anchor(gesture.wx, gesture.wy, q.x, q.y); clampView(); applyTransform(); invalidate();
      const now = performance.now(); if (now - panReq > 350) { panReq = now; ensureTiles(false); }
      return;
    }
    apply(q);
  }
  function onUp(e) {
    if (!ptrs.has(e.pointerId)) return;
    const q = local(e); ptrs.delete(e.pointerId);
    try { root.releasePointerCapture(e.pointerId); } catch (_) { }
    const g = gesture;
    if (!g) return;
    if (g.timer) clearTimeout(g.timer);
    if (g.kind === 'pinch') { gesture = ptrs.size === 0 ? null : { kind: 'idle' }; if (!gesture) scheduleTiles(); invalidate(); return; }
    if (g.kind === 'idle') { if (ptrs.size === 0) { gesture = null; scheduleTiles(); } return; }
    gesture = null;
    if (e.type === 'pointercancel') { ({ origin, target, pinPos } = g.before); invalidate(); return; }
    if (g.held && !g.moved) { invalidate(); return; }   // picked up the blue dot but didn't move it: origin stays 'me'
    if (g.kind === 'pan' && g.moved) { scheduleTiles(); return; }
    const now = performance.now(), tap = !g.moved && now - g.t0 < TAP_MS;
    if (tap) {
      const p = geo(q.x, q.y);
      if (pick) { finishPick(p, q); lastTap = null; return; }
      if (lastTap && now - lastTap.t < 330 && Math.hypot(q.x - lastTap.x, q.y - lastTap.y) < 40) { lastTap = null; resetAll(); return; }
      lastTap = { t: now, x: q.x, y: q.y };
      if (g.kind !== 'origin' && g.kind !== 'pin') target = p;   // a tap puts the target right where you tapped
    } else lastTap = null;
    invalidate();
  }
  function resetAll() { resetMeasure(); if (fitV && V) { mode = 'hole'; animateTo(fitV); } }
  function onWheel(e) {   // desktop zoom (testing convenience)
    if (!V) return; e.preventDefault();
    const q = local(e), wq = T.inv(q.x, q.y), k = Math.exp(-e.deltaY * 0.0015);
    V = { ...V, s: Math.max(fitV.s * 0.6, Math.min(maxScale(), V.s * k)) };
    anchor(wq.x, wq.y, q.x, q.y); clampView();
    applyTransform(); invalidate(); scheduleTiles();
  }

  /* ---------- pickPoint: the next tap resolves with that spot (pan / pinch still work) ---------- */
  let pick = null, pickMark = null, pickMarkTimer = 0;
  function pickPoint(o) {
    if (pick) pick.resolve(null);
    return new Promise(res => {
      pick = { resolve: res, prompt: o && o.prompt ? String(o.prompt) : '' };
      if (root) { root.classList.add('nbm-picking'); pickBanner.textContent = pick.prompt; pickBanner.style.display = pick.prompt ? '' : 'none'; pickBanner.style.top = Math.max(8, pads().padTop - 26) + 'px'; }
      invalidate();
    });
  }
  function endPick(v) {
    const p = pick; pick = null;
    if (root) { root.classList.remove('nbm-picking'); pickBanner.style.display = 'none'; }
    if (p) p.resolve(v);
    invalidate();
  }
  function cancelPick() { endPick(null); }
  function finishPick(p) {
    pickMark = p; clearTimeout(pickMarkTimer); pickMarkTimer = setTimeout(() => { pickMark = null; invalidate(); }, 900);
    endPick({ lat: p.lat, lon: p.lon });
  }

  window.NBMap = { mount, showHole, setPlayer, setShots, resetMeasure, view, tileURLsForCourse, redraw, measure, setDispersion, setShotDots, pickPoint, cancelPick };
})();
