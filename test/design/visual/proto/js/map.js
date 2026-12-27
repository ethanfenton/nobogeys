/* NoBogeys: satellite hole map (window.NBMap).
   Esri World Imagery tiles in a rotated Web-Mercator layer (tee→green points up), with a
   screen-space overlay (SVG lines/rings + HTML distance pills) so text never rotates.
   One finger always measures; two fingers pinch/pan. Plain ES2020, no globals besides NBMap. */
(function () {
  'use strict';
  const TILE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}';
  const EARTH = 40075016.686, MAXZ = 19, MINZ = 12, UNDER = 3;  // underlay = z-3 (fills instantly, blurry)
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
  const tileUrl = (z, x, y) => TILE.replace('{z}', z).replace('{y}', y).replace('{x}', x);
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
    // tile zoom: tile px density >= ~85% of device px density, capped at 19
    let z = MAXZ;
    for (let k = MINZ; k <= MAXZ; k++) if (pxPerMeter(k, lat) >= cssPerM * dpr * 0.85) { z = k; break; }
    const f = 2 ** (z - z0);
    return { z, theta, s: sc / f, cx: wx * f, cy: wy * f, sx: pads.padSide + aw / 2, sy: pads.padTop + ah / 2, cssPerM, lat };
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
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > 600) return out;  // safety
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push([z, x, y]);
    return out;
  }

  /* ---------- styles ---------- */
  const CSS = `
.nbm{position:absolute;inset:0;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;
  background:#141a14 radial-gradient(120% 80% at 50% 40%,#1d261c 0%,#121712 70%);font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","Inter",system-ui,sans-serif;cursor:crosshair}
.nbm-tiles{position:absolute;left:0;top:0;transform-origin:0 0;will-change:transform}
.nbm-tiles img{position:absolute;display:block;opacity:0;transition:opacity .25s ease;pointer-events:none;-webkit-user-drag:none;max-width:none}
.nbm-tiles img.on{opacity:1}
.nbm-shade{position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,rgba(0,0,0,.38) 0,rgba(0,0,0,0) 150px,rgba(0,0,0,0) calc(100% - 90px),rgba(0,0,0,.30) 100%)}
.nbm-svg{position:absolute;left:0;top:0;width:100%;height:100%;overflow:visible;pointer-events:none}
.nbm-pill{position:absolute;left:0;top:0;pointer-events:none;white-space:nowrap;display:flex;align-items:baseline;gap:1px;
  padding:5px 11px 6px 12px;border-radius:999px;background:rgba(12,16,14,.74);-webkit-backdrop-filter:blur(10px) saturate(1.3);backdrop-filter:blur(10px) saturate(1.3);
  color:#fff;font-weight:700;font-size:22px;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums;
  box-shadow:0 3px 12px rgba(0,0,0,.38),inset 0 0 0 1px rgba(255,255,255,.14);will-change:transform}
.nbm-pill small{font-size:13px;font-weight:600;opacity:.72;margin-left:1px;letter-spacing:0}
.nbm-pill.sm{font-size:18px;padding:4px 9px 5px 10px}
.nbm-pill.hide{display:none}
.nbm-attr{position:absolute;left:8px;bottom:6px;font-size:9px;line-height:1.2;color:rgba(255,255,255,.72);text-shadow:0 1px 2px rgba(0,0,0,.8);pointer-events:none;max-width:75%}
.nbm-msg{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:rgba(255,255,255,.88);padding:32px;pointer-events:none}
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
  let root, wrap, tileLayer, svg, pills = [], attr, msg, opts = {}, ro;
  let hole = null, G = null, V = null, fitV = null, greenV = null, mode = 'hole', T = null, OX = 0, OY = 0;
  let loaded = new Set(), holeToken = 0;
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
    wrap = el('div', '', root); tileLayer = el('div', 'nbm-tiles', wrap);
    el('div', 'nbm-shade', root);
    svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'nbm-svg'); root.appendChild(svg);
    pills = [0, 1, 2].map(() => { const p = el('div', 'nbm-pill hide', root); p.innerHTML = '<span></span><small>y</small>'; return p; });
    attr = el('div', 'nbm-attr', root); attr.textContent = 'Imagery © Esri, Maxar, Earthstar Geographics · © OpenStreetMap contributors';
    msg = el('div', 'nbm-msg', root); msg.style.display = 'none';
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerup', onUp);
    root.addEventListener('pointercancel', onUp);
    root.addEventListener('contextmenu', e => e.preventDefault());
    root.addEventListener('wheel', onWheel, { passive: false });
    ['touchstart', 'touchmove', 'gesturestart', 'gesturechange'].forEach(t => root.addEventListener(t, e => e.preventDefault(), { passive: false }));
    if (window.ResizeObserver) { let lw = 0, lh = 0; ro = new ResizeObserver(() => { if (W() !== lw || H() !== lh) { lw = W(); lh = H(); if (hole) redraw(); } }); ro.observe(root); }
    if (hole) showHole(hole);
  }

  /* ---------- tiles ---------- */
  function resetTiles() {
    tileLayer.textContent = ''; loaded = new Set(); holeToken++;
    OX = Math.floor(V.cx / 256) * 256; OY = Math.floor(V.cy / 256) * 256;
  }
  function addTile(z, x, y, under) {
    const k = z + '/' + x + '/' + y; if (loaded.has(k)) return; loaded.add(k);
    const f = 2 ** (V.z - z), size = 256 * f, img = new Image();
    img.decoding = 'async'; img.alt = ''; img.draggable = false;
    img.style.left = (x * size - OX) + 'px'; img.style.top = (y * size - OY) + 'px';
    img.style.width = img.style.height = (size + (under ? 2 : 0.75)) + 'px';  // tiny overlap hides seams when rotated
    if (under) img.style.zIndex = 0; else img.style.zIndex = 1;
    img.onload = () => img.classList.add('on');
    img.onerror = () => { img.remove(); loaded.delete(k); };
    const url = tileUrl(z, x, y), tok = holeToken;
    let src = url;
    try { src = opts.tileURL ? opts.tileURL(url) || url : url; } catch (e) { src = url; }
    img.src = src;
    if (src === url && opts.cacheTile) {
      Promise.resolve().then(() => opts.cacheTile(url)).then(b => { if (b && b !== url && tok === holeToken && img.isConnected) img.src = b; }).catch(() => { });
    }
    tileLayer.appendChild(img);
  }
  function ensureTiles(underToo) {
    if (!V) return;
    const w = W(), h = H(), m = Math.max(w, h) * 0.15;
    if (underToo) for (const t of tilesFor(V, w, h, Math.max(w, h) * 0.6, Math.max(MINZ, V.z - UNDER))) addTile(...t, true);
    for (const t of tilesFor(V, w, h, m, V.z)) addTile(...t, false);
  }
  function applyTransform() {
    const c = Math.cos(V.theta), s = Math.sin(V.theta), k = V.s;
    const ax = V.cx - OX, ay = V.cy - OY;
    tileLayer.style.transform = `matrix(${k * c},${k * s},${-k * s},${k * c},${V.sx - k * (c * ax - s * ay)},${V.sy - k * (s * ax + c * ay)})`;
    T = makeT(V);
  }
  function scheduleTiles() { if (tilesTimer) return; tilesTimer = setTimeout(() => { tilesTimer = 0; ensureTiles(false); }, 120); }

  /* ---------- public: showHole / view ---------- */
  function showHole(h) {
    hole = h || null; origin = null; target = null; pinPos = null; mode = 'hole'; tween = null;
    G = geom(hole); lastSig = '';
    if (!root) return;
    const w = W(), ht = H();
    fitV = (w && ht) ? computeView(hole, 'hole', w, ht, dpr(), pads()) : null;
    if (!fitV) {
      tileLayer.textContent = ''; V = null; T = null; svg.innerHTML = ''; pills.forEach(p => p.classList.add('hide'));
      msg.style.display = (w && ht) ? 'flex' : 'none';
      msg.innerHTML = '<i></i><b>No map for this hole</b><span>The course data has no tee, green or outline for this hole, so there is nothing to draw yet.</span>';
      attr.style.display = 'none';
      fire(); return;
    }
    msg.style.display = 'none'; attr.style.display = '';
    greenV = computeView(hole, 'green', w, ht, dpr(), pads(), fitV.theta);
    const z = Math.max(fitV.z, greenV ? greenV.z : 0);
    V = rezoom(fitV, z); fitV = V; if (greenV) greenV = rezoom(greenV, z);
    resetTiles(); applyTransform(); ensureTiles(true);
    invalidate();
  }
  function rezoom(v, z) { if (v.z === z) return { ...v }; const f = 2 ** (z - v.z); return { ...v, z, s: v.s / f, cx: v.cx * f, cy: v.cy * f }; }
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
    ensureTilesFor(to);
    requestAnimationFrame(step);
  }
  function ensureTilesFor(v) { const keep = V; V = v; ensureTiles(false); V = keep; }

  /* ---------- public: misc ---------- */
  function setPlayer(p) { player = p && ok(p) ? { lat: p.lat, lon: p.lon, acc: +p.acc || null } : null; invalidate(); }
  function setShots(list) { shots = (Array.isArray(list) ? list : []).filter(s => s && ok(s.pos)); invalidate(); }
  function resetMeasure() { origin = null; target = null; pinPos = null; invalidate(); }
  function redraw() {
    if (!root) return;
    const keepMode = mode, keep = { origin, target, pinPos };
    showHole(hole); origin = keep.origin; target = keep.target; pinPos = keep.pinPos;
    if (keepMode === 'green' && greenV) { mode = 'green'; V = { ...greenV }; applyTransform(); ensureTiles(false); }
    invalidate();
  }
  function tileURLsForCourse(course) {
    const out = new Set(), w = 390, h = 700, d = 3, P = { ...D, ...(opts.padTop != null ? { padTop: opts.padTop } : {}), ...(opts.padBottom != null ? { padBottom: opts.padBottom } : {}) };
    for (const hl of (course && course.holes) || []) {
      const hv = computeView(hl, 'hole', w, h, d, P); if (!hv) continue;
      const gv = computeView(hl, 'green', w, h, d, P, hv.theta);
      const z = Math.max(hv.z, gv ? gv.z : 0), a = rezoom(hv, z);
      for (const t of tilesFor(a, w, h, Math.max(w, h) * 0.15, z)) out.add(tileUrl(...t));
      for (const t of tilesFor(a, w, h, Math.max(w, h) * 0.6, Math.max(MINZ, z - UNDER))) out.add(tileUrl(...t));
      if (gv) for (const t of tilesFor(rezoom(gv, z), w, h, Math.max(w, h) * 0.15, z)) out.add(tileUrl(...t));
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
      d0: yd(o, p)
    };
  }
  function fire() {
    if (!opts.onMeasure) return;
    const m = measure();
    const sig = JSON.stringify([m.mode, m.origin && m.origin.kind, m.d0, m.d1, m.d2, m.target && m.target.lat.toFixed(7), m.target && m.target.lon.toFixed(7), m.pin && m.pin.lat.toFixed(7), m.origin && m.origin.lat.toFixed(7)]);
    if (sig === lastSig) return; lastSig = sig;
    try { opts.onMeasure(m); } catch (e) { setTimeout(() => { throw e; }); }
  }

  /* ---------- overlay render (rAF) ---------- */
  function invalidate() { dirty = true; if (!raf) raf = requestAnimationFrame(frame); }
  function frame() { raf = 0; if (!dirty) return; dirty = false; render(); fire(); }

  const f1 = n => n.toFixed(1);
  function seg(a, b, r0, r1) {   // line from a to b, trimmed by r0 at a and r1 at b
    const dx = b.x - a.x, dy = b.y - a.y, L = Math.hypot(dx, dy); if (L < r0 + r1 + 2) return '';
    const ux = dx / L, uy = dy / L, x1 = a.x + ux * r0, y1 = a.y + uy * r0, x2 = b.x - ux * r1, y2 = b.y - uy * r1;
    const d = `M${f1(x1)} ${f1(y1)}L${f1(x2)} ${f1(y2)}`;
    return `<path d="${d}" stroke="rgba(0,0,0,.32)" stroke-width="5.5" stroke-linecap="round" fill="none"/><path d="${d}" stroke="#fff" stroke-width="2.75" stroke-linecap="round" fill="none"/>`;
  }
  function placePill(i, d, at, small) {
    const p = pills[i];
    if (d == null || !at) { p.classList.add('hide'); p._at = null; return; }
    p._at = at;
    p.classList.remove('hide'); p.classList.toggle('sm', !!small);
    const t = String(d) + (small ? 's' : '');
    if (p._t !== t) { p.firstChild.textContent = String(d); p._t = t; p._w = p.offsetWidth || 60; p._h = p.offsetHeight || 32; }  // measure only when text changes
    const w = p._w, h = p._h;
    const x = Math.max(4, Math.min(W() - w - 4, at.x - w / 2)), y = Math.max(4, Math.min(H() - h - 4, at.y - h / 2));
    p.style.transform = `translate3d(${f1(x)}px,${f1(y)}px,0)`;
  }
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

  function render() {
    if (!V || !T) return;
    const o = curOrigin(), p = pin(), O = scr(o), Pp = scr(p), Tg = scr(target);
    const ppm = V.s * pxPerMeter(V.z, V.lat);   // css px per meter
    let s = '';
    const m = measure();
    if (Tg) {
      placePill(0, O ? m.d1 : null, O ? pillAt(O, Tg) : null);
      placePill(1, Pp ? m.d2 : null, Pp ? pillAt(Tg, Pp) : null);
    } else {
      placePill(0, O && Pp ? m.d0 : null, O && Pp ? pillAt(O, Pp) : null);
      placePill(1, null);
    }
    placePill(2, null);
    const avoid = pills.map(q => q._at).filter(Boolean).concat(Tg ? [Tg] : []);
    // distance arcs from origin toward pin
    if (O && Pp) {
      const d0 = yd(o, p) || 0, ang = Math.atan2(Pp.y - O.y, Pp.x - O.x), span = 0.42;
      const start = d0 > 260 ? 100 : 50, op = target ? 0.28 : 0.5;
      for (let d = start; d < d0 - 25; d += 50) {
        const r = d * 0.9144 * ppm; if (r < 40) continue;
        const a0 = ang - span, a1 = ang + span;
        const x0 = O.x + r * Math.cos(a0), y0 = O.y + r * Math.sin(a0), x1 = O.x + r * Math.cos(a1), y1 = O.y + r * Math.sin(a1);
        s += `<path d="M${f1(x0)} ${f1(y0)}A${f1(r)} ${f1(r)} 0 0 1 ${f1(x1)} ${f1(y1)}" fill="none" stroke="#fff" stroke-opacity="${op}" stroke-width="1.25" stroke-dasharray="1 0"/>`;
        // label at the arc's right end, pulled back along the arc so it stays on screen
        let la = a1; const xm = W() - 34;
        if (x1 > xm) { const cs = (xm - O.x) / r; if (cs > -1 && cs < 1) { const cand = [Math.acos(cs), -Math.acos(cs)].map(v => { let k = v; while (k < a0) k += 2 * Math.PI; while (k > a0 + 2 * Math.PI) k -= 2 * Math.PI; return k; }).filter(k => k <= a1); if (cand.length) la = Math.max(...cand); } }
        const lx = O.x + r * Math.cos(la), ly = O.y + r * Math.sin(la);
        if (ly < pads().padTop - 10 || ly > H() - 20 || lx < 4 || lx > W() - 20 || avoid.some(q => Math.abs(q.x - lx - 12) < 52 && Math.abs(q.y - ly) < 26)) continue;
        s += `<text x="${f1(lx)}" y="${f1(ly)}" dx="5" dy="4" font-size="11.5" font-weight="700" fill="#fff" fill-opacity="${Math.min(1, op + 0.4)}" stroke="rgba(0,0,0,.55)" stroke-width="3" paint-order="stroke" style="font-variant-numeric:tabular-nums">${d}</text>`;
      }
    }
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
    if (O && o.kind !== 'me') s += `<g data-role="origin" data-x="${f1(O.x)}" data-y="${f1(O.y)}"><circle cx="${f1(O.x)}" cy="${f1(O.y)}" r="11" fill="rgba(0,0,0,.28)" stroke="#fff" stroke-width="2"/><circle cx="${f1(O.x)}" cy="${f1(O.y)}" r="4.5" fill="#fff"/></g>`;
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
    svg.innerHTML = s;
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

  /* ---------- input ---------- */
  const near = (a, x, y, r = HIT) => a && Math.hypot(a.x - x, a.y - y) <= r;
  function local(e) { const r = root.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; }
  function onDown(e) {
    if (!V) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try { root.setPointerCapture(e.pointerId); } catch (_) { }
    const q = local(e); ptrs.set(e.pointerId, q);
    tween = null;
    if (ptrs.size === 2) {   // pinch: undo whatever the first finger just did to the measurement
      if (gesture && gesture.before) { ({ origin, target, pinPos } = gesture.before); }
      const [a, b] = [...ptrs.values()], m = mid(a, b), wq = T.inv(m.x, m.y);
      gesture = { kind: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, s0: V.s, wx: wq.x, wy: wq.y };
      invalidate(); return;
    }
    if (ptrs.size > 2) return;
    const touch = e.pointerType !== 'mouse', lift = touch ? TOUCH_LIFT : 0;
    const before = { origin, target, pinPos }, o = curOrigin();
    const O = scr(o), P = scr(pin()), Tg = scr(target);
    let g;
    if (O && near(O, q.x, q.y)) g = { kind: 'origin', dx: O.x - q.x, dy: O.y - q.y };
    else if (P && (near(P, q.x, q.y) || near({ x: P.x + 6, y: P.y - 24 }, q.x, q.y, 20))) g = { kind: 'pin', dx: P.x - q.x, dy: P.y - q.y };
    else if (Tg && near(Tg, q.x, q.y - lift / 2, 34)) g = { kind: 'target', dx: Tg.x - q.x, dy: Tg.y - q.y };
    else g = { kind: 'target', dx: 0, dy: -lift };
    Object.assign(g, { before, x0: q.x, y0: q.y, t0: performance.now(), moved: false, touch, id: e.pointerId });
    gesture = g; apply(q);
  }
  function apply(q) {
    const g = gesture, p = geo(q.x + g.dx, q.y + g.dy);
    if (g.kind === 'target') target = p;
    else if (g.kind === 'origin') origin = { lat: p.lat, lon: p.lon, kind: 'custom' };
    else if (g.kind === 'pin') pinPos = p;
    invalidate();
  }
  function onMove(e) {
    if (!ptrs.has(e.pointerId) || !gesture) return;
    e.preventDefault();
    const q = local(e); ptrs.set(e.pointerId, q);
    if (gesture.kind === 'pinch') {
      if (ptrs.size < 2) return;
      const [a, b] = [...ptrs.values()], m = mid(a, b), d = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const base = (mode === 'green' && greenV ? greenV : fitV).s;
      const sNew = Math.max(fitV.s * 0.6, Math.min(greenV ? greenV.s * 2.2 : fitV.s * 8, gesture.s0 * d / gesture.d0));
      V = { ...V, s: sNew }; void base;
      // keep the world point that was under the fingers' midpoint under the new midpoint
      const c = Math.cos(V.theta), s = Math.sin(V.theta), u = (m.x - V.sx) / V.s, w = (m.y - V.sy) / V.s;
      V.cx = gesture.wx - (c * u + s * w); V.cy = gesture.wy - (-s * u + c * w);
      applyTransform(); invalidate(); scheduleTiles(); return;
    }
    if (e.pointerId !== gesture.id) return;
    if (Math.hypot(q.x - gesture.x0, q.y - gesture.y0) > 6) gesture.moved = true;
    apply(q);
  }
  function onUp(e) {
    if (!ptrs.has(e.pointerId)) return;
    const q = local(e); ptrs.delete(e.pointerId);
    try { root.releasePointerCapture(e.pointerId); } catch (_) { }
    const g = gesture;
    if (!g) return;
    if (g.kind === 'pinch') { if (ptrs.size === 0) { gesture = null; ensureTiles(false); invalidate(); } else gesture = { kind: 'idle' }; return; }
    if (g.kind === 'idle') { if (ptrs.size === 0) gesture = null; return; }
    gesture = null;
    if (e.type === 'pointercancel') { ({ origin, target, pinPos } = g.before); invalidate(); return; }
    const now = performance.now(), tap = !g.moved && now - g.t0 < 300;
    if (tap) {
      if (lastTap && now - lastTap.t < 330 && Math.hypot(q.x - lastTap.x, q.y - lastTap.y) < 40) { lastTap = null; resetMeasure(); return; }
      lastTap = { t: now, x: q.x, y: q.y };
      if (g.kind === 'target' && g.touch && g.dy === -TOUCH_LIFT) target = geo(q.x, q.y);  // a tap puts the target right where you tapped
    } else lastTap = null;
    invalidate();
  }
  function onWheel(e) {   // desktop zoom (testing convenience)
    if (!V) return; e.preventDefault();
    const q = local(e), wq = T.inv(q.x, q.y), k = Math.exp(-e.deltaY * 0.0015);
    V = { ...V, s: Math.max(fitV.s * 0.6, Math.min(greenV ? greenV.s * 2.2 : fitV.s * 8, V.s * k)) };
    const c = Math.cos(V.theta), s = Math.sin(V.theta), u = (q.x - V.sx) / V.s, w = (q.y - V.sy) / V.s;
    V.cx = wq.x - (c * u + s * w); V.cy = wq.y - (-s * u + c * w);
    applyTransform(); invalidate(); scheduleTiles();
  }

  window.NBMap = { mount, showHole, setPlayer, setShots, resetMeasure, view, tileURLsForCourse, redraw };
})();
