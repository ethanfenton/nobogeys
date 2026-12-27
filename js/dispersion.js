/* NoBogeys — js/dispersion.js — window.NBDisp (pure, no DOM; node: module.exports)
 *
 * WHAT THIS DOES
 *   Per-club shot dispersion: start from EXPECTED numbers for the golfer's handicap (and his own
 *   optional per-club distances), then LEARN from tracked shots. Deliberately simple and transparent.
 *
 * MODEL (per club)
 *   Errors of a full shot are bivariate normal in (along, lateral), plus a small rate of "clunkers"
 *   (tops, shanks, chunks) that sit outside the normal core and are tracked only as a rate.
 *     along   = actual distance - intended distance          (yards, + = long)
 *     lateral = signed perpendicular offset from the from→aim line (yards, + = RIGHT, - = left)
 *   Lateral spread is ANGULAR: sdLat = dist · θ(hcp) · clubMult (driver/woods wider).
 *   Depth spread is proportional to distance: sdLong = dist · depthFrac(hcp) · clubMult, floor 4 yds.
 *
 * PRIOR (from handicap data, see sources next to the constants)
 *   HackMotion's dispersion table (7-iron) gives "width" and "depth" ranges by handicap. We read each
 *   range as a ~90% range of the normal core, i.e. range = 2 · 1.645 · σ  →  σ = range / 3.29.
 *   Midpoints are almost exactly linear:  width90 = 17.5 + hcp,  depth90 = 12.5 + hcp  (yards, 7-iron).
 *   Turned into an angle / a fraction using the Shot Scope 7-iron distance for that handicap, so a golfer
 *   who hits it farther than typical gets proportionally wider yardage spreads.
 *   Check vs Shot Scope driver fairway-hit (~47% at every handicap, fairways ~30-35 yds wide): hcp 15
 *   driver sdLat ≈ 24 yds → P(|x|<16) ≈ 50%. Consistent.
 *
 * LEARNING (conjugate-style shrinkage; prior acts like k pseudo-shots; w = shot weight)
 *   distance bias  b      = Σw·along / (K_MEAN + Σw)                       K_MEAN = 5   (shrinks to the bag distance)
 *   meanDist              = bagDist + b
 *   sdLong²               = (K_SD·sdLongPrior² + Σw·(along-b)²) / (K_SD + Σw)   K_SD = 8
 *   biasLat               = Σw·latN / (K_BIAS + Σw)                         K_BIAS = 8  (shrinks to 0 = no pull/push)
 *   sdLat²                = (K_SD·sdLatPrior² + Σw·(latN-biasLat)²) / (K_SD + Σw)
 *   Robust: once nEff ≥ 5, a shot with |residual| > 3σ on either axis is a CLUNKER: excluded from b/σ,
 *   counted in clunkerRate = (K_CLUNK·r0 + Σw·clunker) / (K_CLUNK + Σw), r0 = prior rate by handicap,
 *   K_CLUNK = 20. Classification is iterated 4× (σ re-estimated from inliers each pass).
 *   lateral is the ACTUAL perpendicular offset of the end point from the from→aim line (never rescaled
 *   for full shots, so a stale/short aim point cannot inflate it). For PARTIAL shots only, latN is rescaled
 *   to full-club distance by ACTUAL distance (latN = lateral · bagDist / dist, i.e. same angle), so partial
 *   shots can teach the angle. Distance learning uses only full shots (see extractShots).
 *   source: 'prior' (nEff < 1), 'learned' (nEff ≥ 3·K_SD = 24), else 'blend'.
 *
 * SHOT WEIGHTS (from shot.ctx; every ctx field is kept untouched on the extracted shot for future models)
 *   ctx.exclude → 0;  ctx.obstruction or shotType 'recovery' → 0;  else ctx.weight if given (0..1);
 *   else lie deep-rough / fescue / sand → 0.5;  else 1.  GPS pos.acc > 20 m → ×0.5.
 *   shotType partial/layup → no distance learning (lateral still counts); chip/punch → neither.
 *   Intended < 85% of the club's distance (aiming at a closer pin/target) → partial (as above), unless the
 *   ball went > 1.3× that aim AND ≥ 85% of the club distance (stale target) → treated as a full shot to the club's distance.
 *   ctx.endApprox (end set to green centre, no usable GPS) → no distance learning, lateral weight ≤ 0.3.
 *   Each extracted shot carries wDist / wLat (the weights the model actually uses).
 *   PENALTIES (v5): shots[] may hold markers {type:'penalty', strokes, kind, pos (drop spot)}; they are skipped,
 *   and their pos is never used as the previous shot's end. A shot with ctx.penalty ('hazard'|'ob'|...) is
 *   excluded from distance; its lateral counts only if the user gave an explicit end. ctx.shape is kept (no math yet).
 *   ctx.mishit counts normally (it may well be classified a clunker).
 *   Not yet used by the math but stored: lie (other values), slope, wind, intended shape, note, transcript.
 *
 * NUMBERS FOR THE UI: headline the joint 68% ellipse ("2 of 3 shots"), 95% secondary; for "95% of shots
 *   within ±X yds left-right" use the 1-D marginal lr95 = 1.96σ (model, ellipse and mapDispersion all expose
 *   lr68/lr95/depth68/depth95 alongside long68/lat68/long95/lat95).
 * ELLIPSE: centre = from + meanDist along the from→aim bearing, shifted biasLat to the right;
 *   semi-axes = k·σ with k = sqrt(-2·ln(1-p)) (chi-square, 2 dof): p .68 → 1.51σ, p .95 → 2.45σ.
 *   Covers the normal core only (clunkers are outside by definition).
 */
(function () {
  'use strict';
  const Core = (typeof NBCore !== 'undefined') ? NBCore
    : (typeof require === 'function' ? require('./core.js') : null);
  const yards = Core && Core.yards ? Core.yards : function (a, b) {
    if (!a || !b) return null; const R = 6371008.8, r = Math.PI / 180;
    const h = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h)) * 1.09361;
  };

  /* ---------- clubs ---------- */
  const CLUBS = ['Driver', '3 wood', '5 wood', '7 wood', 'Hybrid', '3 iron', '4 iron', '5 iron', '6 iron', '7 iron',
    '8 iron', '9 iron', 'PW', 'GW', 'SW', 'LW', 'Putter'];
  const ALIAS = {
    '3 hybrid': 'Hybrid', '4 hybrid': 'Hybrid', '5 hybrid': 'Hybrid', 'hybrid': 'Hybrid', 'rescue': 'Hybrid',
    'wedge': 'PW', 'pitching wedge': 'PW', 'gap wedge': 'GW', 'aw': 'GW', 'approach wedge': 'GW',
    'sand wedge': 'SW', 'lob wedge': 'LW', 'driver': 'Driver', 'putter': 'Putter',
    '3w': '3 wood', '5w': '5 wood', '7w': '7 wood'
  };
  function canon(club) {
    if (club == null) return null;
    const s = String(club).trim(); if (!s) return null;
    if (CLUBS.includes(s)) return s;
    const l = s.toLowerCase();
    const hit = CLUBS.find(c => c.toLowerCase() === l); if (hit) return hit;
    if (ALIAS[l]) return ALIAS[l];
    const deg = l.match(/^(\d{2})\s*(°|deg|degree)?/);           // '50°'..'60°' (also 44-49 → PW)
    if (deg) { const d = +deg[1]; if (d >= 44 && d <= 49) return 'PW'; if (d >= 50 && d <= 53) return 'GW'; if (d >= 54 && d <= 57) return 'SW'; if (d >= 58 && d <= 64) return 'LW'; }
    const m = l.match(/^(\d)\s*-?\s*(i|iron|w|wood)$/);
    if (m) { const c = m[1] + (m[2][0] === 'i' ? ' iron' : ' wood'); if (CLUBS.includes(c)) return c; }
    return null;
  }

  /* ---------- distances by handicap (TOTAL yards) ----------
   * Shot Scope "P-avg" distances (mishits filtered), male golfers, via MyGolfSpy:
   *   irons  https://mygolfspy.com/news-opinion/instruction/how-far-should-you-hit-each-iron-complete-iron-distance-chart-for-every-handicap/ (Oct 2025)
   *   8i/9i/PW https://mygolfspy.com/news-opinion/instruction/short-iron-distance-chart-what-is-average-for-your-handicap/ (Jul 2025)
   *   driver https://mygolfspy.com/news-opinion/driver-distance-chart-2026-update-how-far-golfers-hit-it-by-handicap/ (Apr 2026)
   * The raw table is a bit bumpy (5 hcp ≈ 10 hcp), so we use a least-squares line per club over hcp 0..25.
   * Clubs not in the table are derived by typical gap ratios (GolfBit mid-hitter chart,
   * https://golfbit.com/golf-club-distances-averages-chart : 3W/D .89, 5W/D .835, 3i/4i 1.03,
   * GW/PW .905, SW/PW .79, LW/PW .686; 7W/D .80 interpolated; Hybrid = midway 7W..3i). */
  const HCPS = [0, 5, 10, 15, 20, 25];
  const SHOTSCOPE = {
    'Driver': [285, 261, 259, 236, 225, 204],
    '4 iron': [223, 201, 199, 186, 169, 151],
    '5 iron': [200, 183, 187, 169, 162, 143],
    '6 iron': [185, 172, 171, 162, 151, 137],
    '7 iron': [178, 164, 161, 154, 146, 132],
    '8 iron': [166, 153, 150, 146, 138, 122],
    '9 iron': [155, 139, 140, 136, 129, 108],
    'PW': [141, 126, 127, 121, 108, 90]
  };
  const FIT = {};
  for (const [c, ys] of Object.entries(SHOTSCOPE)) {
    const mx = HCPS.reduce((a, b) => a + b, 0) / HCPS.length, my = ys.reduce((a, b) => a + b, 0) / ys.length;
    let sxy = 0, sxx = 0; HCPS.forEach((x, i) => { sxy += (x - mx) * (ys[i] - my); sxx += (x - mx) ** 2; });
    const slope = sxy / sxx; FIT[c] = { a: my - slope * mx, b: slope };
  }
  const clampH = h => { h = (h == null || h === '' || !isFinite(+h)) ? 18 : +h; return Math.max(-5, Math.min(40, h)); };
  const fitAt = (c, h) => FIT[c].a + FIT[c].b * h;
  function defaultBag(hcp) {
    const h = clampH(hcp), D = fitAt('Driver', h), i4 = fitAt('4 iron', h), pw = fitAt('PW', h);
    const d = {
      'Driver': D, '3 wood': D * 0.89, '5 wood': D * 0.835, '7 wood': D * 0.80, 'Hybrid': (D * 0.80 + i4 * 1.03) / 2,
      '3 iron': i4 * 1.03, '4 iron': i4, '5 iron': fitAt('5 iron', h), '6 iron': fitAt('6 iron', h),
      '7 iron': fitAt('7 iron', h), '8 iron': fitAt('8 iron', h), '9 iron': fitAt('9 iron', h),
      'PW': pw, 'GW': pw * 0.905, 'SW': pw * 0.79, 'LW': pw * 0.686
    };
    // derived long clubs must stay above the next club down (min 4 yd gap), e.g. low hcp 3i vs 4i data
    const up = ['3 iron', 'Hybrid', '7 wood', '5 wood', '3 wood', 'Driver'];
    let below = d['4 iron']; for (const c of up) { d[c] = Math.max(d[c], below + 4); below = d[c]; }
    return CLUBS.filter(c => c !== 'Putter').map(c => ({ club: c, dist: Math.round(d[c]) }));
  }
  /* merge a user bag (possibly partial, dist may be null/'') over the default bag */
  function fullBag(bag, hcp) {
    const def = defaultBag(hcp), user = {};
    (bag || []).forEach(b => { const c = canon(b && b.club); if (c && b.dist != null && b.dist !== '' && isFinite(+b.dist) && +b.dist > 0) user[c] = +b.dist; });
    return def.map(b => ({ club: b.club, dist: user[b.club] != null ? user[b.club] : b.dist, mine: user[b.club] != null }));
  }
  function bagDist(bag, club, hcp) { const b = fullBag(bag, hcp).find(x => x.club === club); return b ? b.dist : null; }

  /* ---------- dispersion prior ----------
   * HackMotion, https://hackmotion.com/shot-dispersion-in-golf/ (7-iron context):
   *   hcp 0: width 15-20 / depth 10-15;  5: 20-25 / 15-20;  10: 25-30 / 20-25;  15: 30-35 / 25-30;
   *   20: 35-40 / 30-35;  25: 40-45 / 35-40  →  midpoints width90 = 17.5 + h, depth90 = 12.5 + h.
   *   Interpreted as ~90% ranges (± 1.645 σ).  Cross-check GolfTec 7-iron (worst 30% removed):
   *   depth 13 hcp ≈ 30 yds, 8 hcp ≈ 19, scratch ≈ 12 (golf.com/instruction/approach-shots/key-lowering-handicap-stats-golftec/).
   * Club multipliers (driver/woods wider, Shot Scope driver fairway-hit ~47% at every handicap,
   *   https://mygolfspy.com/news-opinion/left-versus-right-miss-off-the-tee-what-the-data-tells-us-and-how-to-fix-it/).
   * Clunker rate prior: ~3-5% for mid handicaps (Arccos / Lou Stagner commentary), rising with hcp:
   *   r0 = clamp(0.02 + 0.002·hcp, 1%, 12%)  → hcp 5: 3%, 18: 5.6%, 28: 7.6%. */
  const Z90 = 1.645;
  const LAT_MULT = { 'Driver': 1.6, '3 wood': 1.45, '5 wood': 1.35, '7 wood': 1.3, 'Hybrid': 1.2, '3 iron': 1.15, '4 iron': 1.1, '5 iron': 1.05 };
  const LONG_MULT = { 'Driver': 1.0, '3 wood': 1.05, '5 wood': 1.05, '7 wood': 1.05, 'Hybrid': 1.0, 'PW': 1.05, 'GW': 1.1, 'SW': 1.15, 'LW': 1.2 };
  const SD_FLOOR = 3;   // yards, lateral
  const SDL_FLOOR = 4;  // yards, depth
  function clunkerPrior(h) { return Math.max(0.01, Math.min(0.12, 0.02 + 0.002 * clampH(h))); }
  function prior(club, dist, hcp) {
    const h = clampH(hcp), c = canon(club) || club;
    if (dist == null || !(dist > 0)) dist = bagDist(null, c, h) || fitAt('7 iron', h);
    const d7 = fitAt('7 iron', h);
    const theta = (17.5 + h) / (2 * Z90) / d7;           // radians, lateral σ per yard of distance
    const depthFrac = (12.5 + h) / (2 * Z90) / d7;       // depth σ per yard of distance
    const sdLat = Math.max(SD_FLOOR, dist * theta * (LAT_MULT[c] || 1));
    const sdLong = Math.max(SDL_FLOOR, dist * depthFrac * (LONG_MULT[c] || 1));
    return { meanDist: dist, sdLong, sdLat, clunkerRate: clunkerPrior(h) };
  }

  /* ---------- geometry (local flat-earth, fine for < 1 km) ---------- */
  const YPM = 1.09361;
  function toXY(o, p) { const k = Math.cos(o.lat * Math.PI / 180); return { x: (p.lon - o.lon) * 111320 * k * YPM, y: (p.lat - o.lat) * 110540 * YPM }; }
  function fromXY(o, x, y) { const k = Math.cos(o.lat * Math.PI / 180); return { lat: o.lat + y / YPM / 110540, lon: o.lon + x / YPM / (111320 * k) }; }
  function bearing(a, b) { const v = toXY(a, b); return (Math.atan2(v.x, v.y) * 180 / Math.PI + 360) % 360; }
  /* signed offsets of p relative to the line a→b: {along (yds along the line), lateral (+ right)} */
  function offsets(a, b, p) {
    const u = toXY(a, b), v = toXY(a, p), L = Math.hypot(u.x, u.y) || 1;
    return { along: (u.x * v.x + u.y * v.y) / L, lateral: (u.x * v.y - u.y * v.x) / L * -1 };
  }
  const isPt = p => p && typeof p.lat === 'number' && typeof p.lon === 'number';

  /* ---------- shot extraction ---------- */
  const NO_DIST = ['partial', 'layup', 'chip', 'punch', 'recovery'];
  const NO_LAT = ['chip', 'punch', 'recovery'];
  const BAD_LIE = ['deep-rough', 'fescue', 'sand'];
  const isMarker = s => s && s.type === 'penalty';
  function shotWeight(ctx, pos) {
    ctx = ctx || {};
    if (ctx.exclude) return 0;
    if (ctx.obstruction || ctx.shotType === 'recovery') return 0;
    let w = 1;
    if (typeof ctx.weight === 'number' && isFinite(ctx.weight)) w = Math.max(0, Math.min(1, ctx.weight));
    else if (BAD_LIE.includes(ctx.lie)) w = 0.5;
    if (pos && typeof pos.acc === 'number' && pos.acc > 20) w *= 0.5;
    return w;
  }
  function greenCenter(round, course, hole) {
    const c = round && round.centers && round.centers[hole];
    if (isPt(c)) return c;
    const h = course && course.holes && (course.holes.find(x => x && +x.n === +hole) || course.holes[hole - 1]);
    return h && isPt(h.center) ? h.center : null;
  }
  /* extractShots(rounds, course?, bag?, hcp?) — bag/hcp give the club's expected distance (default: defaultBag(18)) */
  function extractShots(rounds, course, bag, hcp) {
    if (!rounds) return [];
    if (!Array.isArray(rounds)) rounds = [rounds];
    const fb = fullBag(bag, hcp), BD = {}; fb.forEach(b => { BD[b.club] = b.dist; });
    const out = [];
    for (const r of rounds) {
      const me = r && r.scores && r.scores.me; if (!me) continue;
      for (const hk of Object.keys(me)) {
        const hs = me[hk], shots = (hs && hs.shots) || [], hole = +hk;
        for (let i = 0; i < shots.length; i++) {
          const s = shots[i]; if (!s || isMarker(s)) continue;     // penalty markers are not shots
          const club = canon(s.club); if (!club || club === 'Putter') continue;
          const from = isPt(s.pos) ? s.pos : null; if (!from) continue;
          const nx = shots[i + 1];
          const ctx = s.ctx || {};
          // implied end = next shot's pos, but NEVER across a penalty marker (that pos is the drop spot) and never for a
          // shot flagged ctx.penalty (it ended in a hazard/OB): those need an explicit end (user tap) or are skipped.
          const implied = !ctx.penalty && nx && !isMarker(nx) && isPt(nx.pos) ? nx.pos : null;
          const end = isPt(s.end) ? s.end : implied; if (!end) continue;
          const dist = yards(from, end);
          if (!(dist >= 5)) continue;                       // re-tee / double tap / no movement → no usable end
          const expected = BD[club];
          let aim = isPt(s.aim) ? s.aim : null, aimKind = aim ? (s.aimKind || 'target') : null;
          if (!aim) { const gc = greenCenter(r, course, hole); if (gc) { aim = gc; aimKind = 'green'; } }
          let intended = expected, partial = false;
          const aimD = aim ? yards(from, aim) : null;
          // aim closer than the club → intended = aim distance, UNLESS the ball flew well past it (> 1.3× and ≥ 85% of club):
          // then the aim was a leftover rangefinder target, not the landing spot → full shot at club distance.
          if (aim && aimKind !== 'line' && aimD != null && aimD < expected && !(dist > 1.3 * aimD && dist >= 0.85 * expected)) {
            intended = aimD; if (aimD < 0.85 * expected) partial = true;
          }
          if (ctx.shotType === 'partial' || ctx.shotType === 'layup') partial = true;
          const weight = shotWeight(ctx, s.pos);
          let lateral = null, latN = null;
          if (aim && aimD > 1) {
            lateral = offsets(from, aim, end).lateral;
            if (!partial) latN = lateral;
            else if (dist >= 0.4 * expected) latN = lateral * expected / dist;
          }
          const approx = !!ctx.endApprox;
          const forDist = !partial && !approx && !ctx.penalty && !NO_DIST.includes(ctx.shotType);
          const forLat = latN != null && !NO_LAT.includes(ctx.shotType);
          out.push({
            id: s.id || null, club, clubRaw: s.club, from, end, aim, aimKind, dist, expected, intended,
            along: dist - intended, lateral, latN, weight, excluded: weight === 0,
            partial, forDist, forLat, endApprox: approx, penalty: ctx.penalty || null,
            wDist: forDist ? weight : 0, wLat: forLat ? (approx ? Math.min(weight, 0.3) : weight) : 0,
            ctx, t: s.t || null, roundId: r.id || null, date: r.date || null, hole
          });
        }
      }
    }
    return out;
  }

  /* fairwayResult(teeShot, hole) → 'hit'|'left'|'right'|null.
   * hit = shot.end inside any mapped fairway polygon; otherwise left/right of the hole line (nearest segment of
   * hole.line, else tee→green centre). null when the shot has no end or the hole has no fairway mapped. */
  function inPoly(o, poly, p) {
    const q = toXY(o, p); let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = toXY(o, poly[i]), b = toXY(o, poly[j]);
      if ((a.y > q.y) !== (b.y > q.y) && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }
  function fairwayResult(shot, hole) {
    const end = shot && isPt(shot.end) ? shot.end : null; if (!end || !hole) return null;
    const polys = (hole.fairway || []).map(r => (r || []).filter(isPt)).filter(r => r.length > 2);
    if (!polys.length) return null;
    if (polys.some(r => inPoly(end, r, end))) return 'hit';
    let line = (hole.line || []).filter(isPt);
    if (line.length < 2) { const a = isPt(hole.tee) ? hole.tee : (shot && isPt(shot.pos) ? shot.pos : null); line = a && isPt(hole.center) ? [a, hole.center] : []; }
    if (line.length < 2) return null;
    let best = null;
    for (let i = 0; i < line.length - 1; i++) {
      const a = toXY(end, line[i]), b = toXY(end, line[i + 1]), dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1;
      const t = Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / L2)), d = Math.hypot(a.x + t * dx, a.y + t * dy);
      if (!best || d < best.d) best = { d, i };
    }
    const lat = offsets(line[best.i], line[best.i + 1], end).lateral;
    return lat >= 0 ? 'right' : 'left';
  }

  /* ---------- learning ---------- */
  const Z68 = 0.9945, Z95 = 1.95996;   // 1-D two-sided normal quantiles
  const K_SD = 8, K_MEAN = 5, K_BIAS = 8, K_CLUNK = 20, WARMUP = 5, CLUNK_Z = 3, ITER = 4;
  function model(club, shots, bag, hcp) {
    const c = canon(club) || club, h = clampH(hcp);
    const bd = bagDist(bag, c, h);
    const p = prior(c, bd, h);
    const wD = s => s.wDist != null ? s.wDist : (s.forDist ? s.weight : 0);
    const wL = s => s.wLat != null ? s.wLat : (s.forLat ? s.weight : 0);
    const mine = (shots || []).filter(s => s && canon(s.club) === c && (wD(s) > 0 || wL(s) > 0));
    const W = s => Math.max(wD(s), wL(s));
    const nEff = mine.reduce((a, s) => a + W(s), 0);
    let b = 0, sdL = p.sdLong, bias = 0, sdT = p.sdLat, clW = 0;
    const flags = new Array(mine.length).fill(false);
    for (let it = 0; it < ITER; it++) {
      if (nEff >= WARMUP) mine.forEach((s, i) => {
        flags[i] = (wD(s) > 0 && Math.abs(s.along - b) > CLUNK_Z * sdL) || (wL(s) > 0 && Math.abs(s.latN - bias) > CLUNK_Z * sdT);
      });
      let wd = 0, sd = 0, wl = 0, sl = 0;
      mine.forEach((s, i) => { if (flags[i]) return; const a = wD(s), l = wL(s); wd += a; sd += a * s.along; wl += l; sl += l * s.latN; });
      b = sd / (K_MEAN + wd); bias = sl / (K_BIAS + wl);
      let ed = 0, el = 0;
      mine.forEach((s, i) => { if (flags[i]) return; ed += wD(s) * (s.along - b) ** 2; if (wL(s) > 0) el += wL(s) * (s.latN - bias) ** 2; });
      sdL = Math.sqrt((K_SD * p.sdLong ** 2 + ed) / (K_SD + wd));
      sdT = Math.sqrt((K_SD * p.sdLat ** 2 + el) / (K_SD + wl));
    }
    clW = mine.reduce((a, s, i) => a + (flags[i] ? W(s) : 0), 0);
    const clunkerRate = nEff >= WARMUP ? (K_CLUNK * p.clunkerRate + clW) / (K_CLUNK + nEff) : p.clunkerRate;
    return {
      club: c, bagDist: bd, meanDist: bd + b, sdLong: sdL, sdLat: sdT, biasLat: bias, clunkerRate,
      n: mine.length, nAll: (shots || []).filter(s => s && canon(s.club) === c).length,
      nEff, clunkers: flags.filter(Boolean).length, priorWeight: K_SD / (K_SD + nEff),
      // headline numbers. Joint ellipses (2-D, chi-square) vs 1-D marginals: "95% of shots within ±X yds left-right"
      // uses the marginal ±1.96σ (the joint 95% ellipse is 2.45σ and overstates width).
      lr68: Z68 * sdT, lr95: Z95 * sdT, depth68: Z68 * sdL, depth95: Z95 * sdL,
      source: nEff < 1 ? 'prior' : nEff >= 3 * K_SD ? 'learned' : 'blend',
      prior: p
    };
  }
  /* models(rounds, bag, hcp, course?) → {club: model} for every club in the bag (bag order, no putter) */
  function models(rounds, bag, hcp, course) {
    const shots = extractShots(rounds, course, bag, hcp), out = {};
    fullBag(bag, hcp).forEach(b => { out[b.club] = model(b.club, shots, bag, hcp); });
    return out;
  }

  /* ---------- drawing ---------- */
  const kCov = p => Math.sqrt(-2 * Math.log(1 - Math.max(1e-6, Math.min(0.999999, p == null ? 0.95 : p))));
  /* ellipse(model, from, aim, p=0.95, dist?) — dist overrides meanDist (e.g. a partial shot to a closer target) */
  function ellipse(m, from, aim, p, dist) {
    if (!m || !isPt(from) || !isPt(aim)) return null;
    const brg = bearing(from, aim), t = brg * Math.PI / 180, D = dist != null ? dist : m.meanDist;
    const ux = Math.sin(t), uy = Math.cos(t), rx = Math.cos(t), ry = -Math.sin(t);   // u = along aim, r = to the right
    const scale = dist != null && m.meanDist > 0 ? D / m.meanDist : 1;
    const bl = (m.biasLat || 0) * scale, k = kCov(p);
    const center = fromXY(from, ux * D + rx * bl, uy * D + ry * bl);
    const k68 = kCov(0.68), k95 = kCov(0.95), sl = m.sdLong, st = m.sdLat * scale;
    return { center, long: k * sl, lat: k * st, bearing: brg, p: p == null ? 0.95 : p, dist: D,
      long68: k68 * sl, lat68: k68 * st, long95: k95 * sl, lat95: k95 * st,          // joint 2-D ellipses
      lr68: Z68 * st, lr95: Z95 * st, depth68: Z68 * sl, depth95: Z95 * sl };        // 1-D marginal half-widths
  }
  /* mapDispersion(model, from, aim, dist?) → object for NBMap.setDispersion */
  function mapDispersion(m, from, aim, dist) {
    const e95 = ellipse(m, from, aim, 0.95, dist), e68 = ellipse(m, from, aim, 0.68, dist); if (!e95) return null;
    return { from, aim, center: e95.center, long95: e95.long, lat95: e95.lat, long68: e68.long, lat68: e68.lat,
      bearing: e95.bearing, lr68: e95.lr68, lr95: e95.lr95, depth68: e95.depth68, depth95: e95.depth95, label: m.club + ' · ' + Math.round(e95.dist), source: m.source };
  }
  function label(m) { return m ? Math.round(m.meanDist) + ' ± ' + Math.round(m.sdLong) : ''; }

  /* suggestClub(yds, models) → {club, meanDist, diff} | null.
   * Candidates are clubs not "badly short": meanDist ≥ yds - SHORT_TOL (6 yds). Pick the smallest |diff|;
   * within 1 yd, prefer the shorter club. If every club is short, return the longest. */
  const SHORT_TOL = 6;
  function suggestClub(yds, ms) {
    if (!(yds > 0) || !ms) return null;
    const list = (Array.isArray(ms) ? ms : Object.values(ms)).filter(m => m && m.club !== 'Putter' && m.meanDist > 0);
    if (!list.length) return null;
    const ok = list.filter(m => m.meanDist >= yds - SHORT_TOL);
    let best;
    if (!ok.length) best = list.reduce((a, m) => m.meanDist > a.meanDist ? m : a);
    else best = ok.reduce((a, m) => {
      const da = Math.abs(a.meanDist - yds), dm = Math.abs(m.meanDist - yds);
      if (Math.abs(da - dm) <= 1) return m.meanDist < a.meanDist ? m : a;
      return dm < da ? m : a;
    });
    return { club: best.club, meanDist: best.meanDist, diff: best.meanDist - yds };
  }

  const NBDisp = {
    CLUBS, canon, defaultBag, fullBag, prior, extractShots, model, models, ellipse, mapDispersion, suggestClub, label,
    fairwayResult, shotWeight, bearing, offsets, toXY, fromXY, kCov,
    K: { K_SD, K_MEAN, K_BIAS, K_CLUNK, WARMUP, CLUNK_Z, SHORT_TOL }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = NBDisp;
  if (typeof window !== 'undefined') window.NBDisp = NBDisp;
})();
