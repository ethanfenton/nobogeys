// node test/disp/test_disp.js — tests for js/dispersion.js (NBDisp)
const path = require('path');
const D = require(path.join(__dirname, '../../js/dispersion.js'));
const Core = require(path.join(__dirname, '../../js/core.js'));
const course = require(path.join(__dirname, '../fixtures/course_old_format.json'));

let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.log('  FAIL:', msg); } }
const near = (a, b, tol) => Math.abs(a - b) <= tol;
const f1 = x => (x == null ? '-' : (+x).toFixed(1));

// seeded PRNG + normal
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function gauss(r) { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); }

// point at (along, right) yards relative to the line from→(bearing deg)
function place(from, brgDeg, along, right) {
  const t = brgDeg * Math.PI / 180;
  return D.fromXY(from, Math.sin(t) * along + Math.cos(t) * right, Math.cos(t) * along - Math.sin(t) * right);
}

// ---------------------------------------------------------------- 1. priors
console.log('\n1. Priors (defaultBag dist, sdLong / sdLat yards, 95% width = 2·2.45·sdLat)');
for (const h of [5, 18, 28]) {
  const bag = D.defaultBag(h);
  console.log(`  hcp ${h}  clunker prior ${(D.prior('7 iron', null, h).clunkerRate * 100).toFixed(1)}%`);
  console.log('   club      dist  sdLong sdLat  width95');
  for (const b of bag) {
    const p = D.prior(b.club, b.dist, h);
    if (['Driver', '3 wood', 'Hybrid', '5 iron', '7 iron', '9 iron', 'PW', 'SW'].includes(b.club))
      console.log('   ' + b.club.padEnd(8), String(b.dist).padStart(5), f1(p.sdLong).padStart(7), f1(p.sdLat).padStart(5), f1(2 * 2.448 * p.sdLat).padStart(8));
    ok(p.sdLat > 0 && p.sdLong > 0, 'positive sds ' + b.club);
  }
  // monotone distances in bag order
  for (let i = 1; i < bag.length; i++) ok(bag[i].dist < bag[i - 1].dist, `hcp ${h} bag monotone ${bag[i - 1].club}>${bag[i].club}`);
}
{
  const p5 = D.prior('7 iron', null, 5), p18 = D.prior('7 iron', null, 18), p28 = D.prior('7 iron', null, 28);
  ok(p5.sdLat < p18.sdLat && p18.sdLat < p28.sdLat, 'lateral grows with hcp');
  ok(p5.clunkerRate < p18.clunkerRate && p18.clunkerRate < p28.clunkerRate, 'clunker grows with hcp');
  // HackMotion: hcp 15 7-iron 90% width ≈ 30-35
  const p15 = D.prior('7 iron', null, 15); const w90 = 2 * 1.645 * p15.sdLat;
  ok(w90 > 29 && w90 < 36, 'hcp15 7i 90% width in 30-35 (' + f1(w90) + ')');
  // angular: same club at longer distance → proportionally wider
  ok(near(D.prior('7 iron', 170, 18).sdLat / D.prior('7 iron', 136, 18).sdLat, 170 / 136, 1e-9), 'lateral angular');
  ok(D.prior('Driver', 230, 18).sdLat / 230 > D.prior('7 iron', 150, 18).sdLat / 150 * 1.4, 'driver wider cone');
  ok(D.defaultBag(null)[9].dist === D.defaultBag(18)[9].dist, 'null hcp => 18');
  ok(D.canon('56°') === 'SW' && D.canon('50°') === 'GW' && D.canon('60°') === 'LW' && D.canon('4 hybrid') === 'Hybrid' && D.canon('7 iron') === '7 iron', 'canon aliases');
}

// ---------------------------------------------------------------- 2. simulation
// true 7-iron: 152 ± 9 long, ±14 lateral, 5% clunkers. Ethan's bag says 145 (he underestimates).
const BAG = [{ club: '7 iron', dist: 145 }], HCP = 18;
const ORIGIN = { lat: 38.56, lon: -121.69 };
function simRound(n, seed, opts = {}) {
  const r = rng(seed), shots = [];
  const brg0 = 20;
  for (let i = 0; i < n; i++) {
    const from = place(ORIGIN, 90, i * 400, 0);           // spread shots out, any spot works
    const brg = (brg0 + i * 37) % 360;
    let aimD = 145, kind = 'line', ctx = {};
    if (opts.partial) { aimD = 105; kind = 'pin'; }
    const aim = place(from, brg, aimD, 0);
    const clunk = r() < (opts.clunk == null ? 0.05 : opts.clunk);
    const trueD = opts.partial ? 105 + 6 * gauss(r) : 152 + 9 * gauss(r);
    const along = clunk ? -(40 + 30 * r()) : trueD - aimD;
    const lat = clunk ? (r() < .5 ? -1 : 1) * (45 + 20 * r()) : 14 * gauss(r) * (opts.partial ? 105 / 145 : 1);
    if (opts.ctx) ctx = opts.ctx;
    const end = place(from, brg, aimD + along, lat);
    shots.push({ id: 's' + i, club: '7 iron', pos: from, end, aim, aimKind: kind, ctx, t: i });
  }
  // put each shot on its own "hole" so next-shot logic doesn't interfere
  const me = {}; shots.forEach((s, i) => { me[i + 1] = { score: 4, shots: [s] }; });
  return { id: 'sim' + seed, date: '2026-12-01', scores: { me } };
}
function fit(round) { const shots = D.extractShots([round], null, BAG, HCP); return D.model('7 iron', shots, BAG, HCP); }

console.log('\n2. Convergence (truth: 152 ± 9 long, ±14 lat, 5% clunkers; bag says 145). Mean over 200 sims; one sim in ()');
console.log('     n   meanDist        sdLong        sdLat        biasLat   clunker%   source');
const table = [];
for (const n of [0, 5, 20, 60, 200]) {
  const acc = { m: 0, l: 0, t: 0, b: 0, c: 0 }; let one = null;
  for (let k = 0; k < 200; k++) {
    const m = fit(simRound(n, 1000 + k)); if (!one) one = m;
    acc.m += m.meanDist / 200; acc.l += m.sdLong / 200; acc.t += m.sdLat / 200; acc.b += m.biasLat / 200; acc.c += m.clunkerRate / 200;
  }
  table.push({ n, ...acc });
  console.log(String(n).padStart(6), `${f1(acc.m)} (${f1(one.meanDist)})`.padStart(14), `${f1(acc.l)} (${f1(one.sdLong)})`.padStart(13),
    `${f1(acc.t)} (${f1(one.sdLat)})`.padStart(13), f1(acc.b).padStart(8), (acc.c * 100).toFixed(1).padStart(9), '  ' + one.source);
}
ok(near(table[0].m, 145, 1e-9) && near(table[0].t, D.prior('7 iron', 145, HCP).sdLat, 1e-9), 'n=0 equals prior');
ok(Math.abs(table[3].m - 152) < Math.abs(table[1].m - 152) && near(table[3].m, 152, 1.5), 'meanDist converges to 152');
ok(near(table[4].l, 9, 1.2), 'sdLong → 9 at n=200 (' + f1(table[4].l) + ')');
ok(near(table[4].t, 14, 1.2), 'sdLat → 14 at n=200 (' + f1(table[4].t) + ')');
ok(near(table[4].c, 0.05, 0.02), 'clunker rate ≈ 5%');
ok(table[1].m > 145 && table[1].m < table[2].m && table[2].m < table[3].m, 'monotone shrinkage path');
{ // clunkers don't inflate σ: naive SD vs model
  const rd = simRound(200, 77, { clunk: 0.08 }); const shots = D.extractShots([rd], null, BAG, HCP); const m = D.model('7 iron', shots, BAG, HCP);
  const naive = Math.sqrt(shots.reduce((a, s) => a + s.lateral ** 2, 0) / shots.length);
  console.log(`  8% clunkers, n=200: naive lateral SD ${f1(naive)}, model sdLat ${f1(m.sdLat)}, clunkers flagged ${m.clunkers}, rate ${(m.clunkerRate * 100).toFixed(1)}%`);
  ok(naive > 17 && near(m.sdLat, 14, 1.5), 'clunkers excluded from σ');
  ok(m.clunkers >= 10 && m.clunkers <= 24, 'about 16 clunkers flagged');
  const r5 = fit(simRound(4, 3, { clunk: 1 }));
  ok(r5.clunkers === 0, 'no clunker classification before warm-up (nEff<5)');
}
{ // excluded / weighted / partial
  const base = simRound(30, 11), extra = simRound(30, 12, { clunk: 1, ctx: { exclude: true, reason: 'tree' } });
  const shotsA = D.extractShots([base], null, BAG, HCP), shotsB = D.extractShots([base, extra], null, BAG, HCP);
  const mA = D.model('7 iron', shotsA, BAG, HCP), mB = D.model('7 iron', shotsB, BAG, HCP);
  ok(mA.meanDist === mB.meanDist && mA.sdLat === mB.sdLat && mB.nAll === 60 && mB.n === 30, 'excluded shots ignored (kept in extract, weight 0)');
  ok(shotsB.filter(s => s.excluded).length === 30 && shotsB.find(s => s.excluded).ctx.reason === 'tree', 'excluded shots keep ctx');
  const fes = simRound(10, 13, { ctx: { lie: 'fescue' } }); const sF = D.extractShots([fes], null, BAG, HCP);
  ok(sF.every(s => s.weight === 0.5) && near(D.model('7 iron', sF, BAG, HCP).nEff, 5, 1e-9), 'fescue lie → weight 0.5');
  const w = simRound(10, 14, { ctx: { lie: 'sand', weight: 0.8 } }); ok(D.extractShots([w], null, BAG, HCP).every(s => s.weight === 0.8), 'explicit weight wins over lie');
  ok(D.shotWeight({ obstruction: true, weight: 1 }) === 0 && D.shotWeight({ shotType: 'recovery' }) === 0 && D.shotWeight({ mishit: 'thin' }) === 1, 'obstruction/recovery 0, mishit 1');
  // partial: 40 shots to a pin at 105 must not drag the 7-iron mean down; lateral still counts
  const part = simRound(40, 15, { partial: true, clunk: 0 }); const sP = D.extractShots([part], null, BAG, HCP);
  ok(sP.every(s => s.partial && !s.forDist && s.forLat), 'aim < 85% of club → partial, lateral only');
  const mAP = D.model('7 iron', shotsA.concat(sP), BAG, HCP);
  ok(mAP.meanDist === mA.meanDist && mAP.sdLong === mA.sdLong, 'partials excluded from distance');
  ok(mAP.sdLat !== mA.sdLat && near(mAP.sdLat, 14, 3), 'partials used laterally (normalised)');
  const near90 = simRound(10, 16, { clunk: 0 }); near90.scores.me[1].shots[0].aimKind = 'pin';
  ok(D.extractShots([near90], null, BAG, HCP)[0].intended === 145, 'pin at ~club distance → intended = aim distance');
}

// ---------------------------------------------------------------- 3. extractShots on a fixture hole
console.log('\n3. extractShots on fixture hole 1 (' + course.name + ')');
{
  const h = course.holes[0], tee = h.tee, gc = h.center;
  const brg = D.bearing(tee, gc), holeLen = Core.yards(tee, gc);
  const bag = D.defaultBag(18), dDr = bag[0].dist;  // Driver
  // Driver aimed down the line at dDr, ended 12 yds long and 20 yds RIGHT
  const aim1 = place(tee, brg, dDr, 0), end1 = place(tee, brg, dDr + 12, 20);
  // 2nd: 9 iron from end1, no aim (falls back to green center), ends 8 short and 6 LEFT of the line to the green
  const brg2 = D.bearing(end1, gc), d2 = Core.yards(end1, gc);
  const end2 = place(end1, brg2, d2 - 8, -6);
  const round = {
    id: 'r1', date: '2026-12-20', courseId: course.id, centers: { 1: gc }, pars: { 1: 4 },
    scores: { me: { 1: { score: 4, putts: 2, shots: [
      { id: 'a', club: 'Driver', pos: tee, end: end1, aim: aim1, aimKind: 'line', ctx: { lie: 'tee' } },
      { id: 'b', club: '9 iron', pos: end1, aim: null, aimKind: null },            // end = next shot's pos
      { id: 'c', club: 'Putter', pos: end2 },
      { id: 'd', club: 'Putter', pos: place(end2, 0, 2, 0) }] },
      2: { score: 5, shots: [{ id: 'e', club: '7 iron', pos: course.holes[1].tee }] } } }   // no end → skipped
  };
  const xs = D.extractShots([round], course, bag, 18);
  console.log(`  hole bearing ${f1(brg)}°, ${f1(holeLen)} yds. extracted:`, xs.map(s => `${s.club} along ${f1(s.along)} lat ${f1(s.lateral)} (${s.aimKind})`).join(' | '));
  ok(xs.length === 2, '2 shots extracted (putters + endless skipped)');
  const [a, b] = xs;
  ok(near(a.along, Math.hypot(dDr + 12, 20) - dDr, 0.5) && near(a.lateral, 20, 0.3), 'driver along = actual - intended (≈+13) / lateral +20 (right)');
  ok(near(a.dist, Math.hypot(dDr + 12, 20), 0.6), 'driver distance');
  ok(b.aimKind === 'green' && near(b.lateral, -6, 0.3), '9 iron fallback to green centre, lateral -6 (left)');
  // 9 iron default 126 vs green ~ d2: intended = aim distance if closer than the club
  ok(near(b.intended, Math.min(d2, bag[11].dist), 0.5), '9 iron intended = min(green dist, club dist)');
  ok(near(b.end.lat, end2.lat, 1e-12), 'end taken from next shot pos');
  // independent sign check: aim due north, ball east of the line → right (+)
  const o = { lat: 38.5, lon: -121.7 }, north = { lat: 38.5 + 0.0013, lon: -121.7 }, eastish = { lat: 38.5 + 0.0012, lon: -121.7 + 0.0002 };
  const off = D.offsets(o, north, eastish);
  ok(off.lateral > 0 && near(off.lateral, 0.0002 * 111320 * Math.cos(38.5 * Math.PI / 180) * 1.09361, 0.2), 'east of a northward line is RIGHT (+' + f1(off.lateral) + ')');
  ok(D.offsets(o, { lat: 38.5, lon: -121.699 }, { lat: 38.4999, lon: -121.6995 }).lateral > 0, 'south of an eastward line is RIGHT');
  // the fixture round file too (old format shots: {club,pos,t}) must not throw
  const fr = require(path.join(__dirname, '../fixtures/round_old_format.json'));
  let threw = false; try { D.extractShots(fr, course); D.models([fr].flat(), null, 18, course); } catch (e) { threw = e; }
  ok(!threw, 'old-format fixture round does not throw ' + (threw || ''));
}

// ---------------------------------------------------------------- 4. ellipse geometry
console.log('\n4. Ellipse geometry');
{
  const from = { lat: 38.5605, lon: -121.6935 }, aim = place(from, 305, 300, 0);
  const m = { club: '7 iron', meanDist: 152, sdLong: 9, sdLat: 14, biasLat: 0, source: 'blend' };
  const e = D.ellipse(m, from, aim, 0.95);
  ok(near(Core.yards(from, e.center), 152, 0.3), 'center at meanDist (' + f1(Core.yards(from, e.center)) + ')');
  ok(near(e.bearing, 305, 0.01) && near(D.bearing(from, e.center), 305, 0.05), 'center on aim bearing');
  ok(near(e.long, 2.4477 * 9, 0.01) && near(e.lat, 2.4477 * 14, 0.01), '95% semi-axes = 2.448σ');
  ok(near(D.ellipse(m, from, aim, 0.68).lat, 1.5096 * 14, 0.01), '68% semi-axis = 1.51σ');
  const mb = Object.assign({}, m, { biasLat: 10 }), eb = D.ellipse(mb, from, aim, 0.95);
  const ob = D.offsets(from, aim, eb.center);
  ok(near(ob.lateral, 10, 0.1) && near(ob.along, 152, 0.2), 'biasLat shifts centre to the right');
  const ep = D.ellipse(m, from, aim, 0.95, 110); ok(near(Core.yards(from, ep.center), 110, 0.3), 'dist override');
  const md = D.mapDispersion(m, from, aim); ok(md && md.long95 > md.long68 && md.label === '7 iron · 152', 'mapDispersion shape');
  console.log('  center', JSON.stringify(e.center), 'long95', f1(e.long), 'lat95', f1(e.lat));
}

// ---------------------------------------------------------------- 5. suggestClub
{
  const ms = D.models([], null, 18);
  ok(Object.keys(ms).length === 16 && !ms.Putter, 'models: 16 clubs, no putter');
  const s = D.suggestClub(147, ms); ok(s && s.club === '7 iron', 'suggest 147 → 7 iron (' + (s && s.club) + ')');
  ok(D.suggestClub(400, ms).club === 'Driver', 'too far → driver');
  const tie = D.suggestClub(150, [{ club: '7 iron', meanDist: 151 }, { club: '6 iron', meanDist: 149.5 }, { club: '8 iron', meanDist: 140 }]);
  ok(tie.club === '6 iron' || tie.club === '7 iron', 'tie handled');
  ok(D.suggestClub(150, [{ club: '7 iron', meanDist: 150.6 }, { club: '6 iron', meanDist: 149.6 }]).club === '6 iron', 'tie → shorter club');
  ok(D.suggestClub(150, [{ club: '8 iron', meanDist: 141 }, { club: '6 iron', meanDist: 162 }]).club === '6 iron', 'never badly short');
  ok(D.suggestClub(150, [{ club: '8 iron', meanDist: 146 }, { club: '6 iron', meanDist: 162 }]).club === '8 iron', 'slightly short ok');
}

// ---------------------------------------------------------------- 6. QA v4 fixes
console.log('\n6. QA fixes: endApprox, actual lateral, 68/95 + marginal numbers');
{
  // endApprox: excluded from distance, lateral weight <= 0.3
  const ap = simRound(20, 21, { clunk: 0, ctx: { endApprox: true } });
  const sA = D.extractShots([ap], null, BAG, HCP);
  ok(sA.every(s => !s.forDist && s.wDist === 0 && s.wLat === 0.3 && s.endApprox), 'endApprox → wDist 0, wLat 0.3');
  const mAp = D.model('7 iron', sA, BAG, HCP);
  ok(mAp.meanDist === 145 && near(mAp.sdLong, D.prior('7 iron', 145, HCP).sdLong, 1e-9) && near(mAp.nEff, 6, 1e-9), 'endApprox does not move distance; nEff 6');
  const fesA = simRound(5, 22, { clunk: 0, ctx: { endApprox: true, exclude: true } });
  ok(D.extractShots([fesA], null, BAG, HCP).every(s => s.wLat === 0), 'endApprox + exclude → 0');
  // stale short target on a driver: lateral = actual perpendicular offset, not rescaled
  const from = { lat: 38.5605, lon: -121.6935 }, tgt = place(from, 305, 120, 0), end = place(from, 305, 235, 9.8);
  const rd = { id: 'x', scores: { me: { 1: { shots: [{ club: 'Driver', pos: from, end, aim: tgt, aimKind: 'target' }] } } } };
  const x = D.extractShots([rd], null, null, 18)[0];
  ok(near(x.lateral, 9.8, 0.1) && near(x.latN, 9.8, 0.1), 'driver lateral 9.8 with stale 120-yd target (' + f1(x.latN) + ')');
  // partial: rescaled by ACTUAL distance (same angle)
  const pend = place(from, 305, 100, 5), pr = { id: 'y', scores: { me: { 1: { shots: [{ club: '7 iron', pos: from, end: pend, aim: place(from, 305, 100, 0), aimKind: 'pin' }] } } } };
  const px = D.extractShots([pr], null, BAG, HCP)[0];
  ok(px.partial && near(px.latN, 5 * 145 / Core.yards(from, pend), 0.05), 'partial latN = lateral·bag/actual');
  // both 68 and 95 + 1-D marginals
  const m = D.model('7 iron', [], BAG, HCP), e = D.ellipse(m, from, tgt, 0.68), md = D.mapDispersion(m, from, tgt);
  ok(near(m.lr95, 1.96 * m.sdLat, 0.01) && near(m.lr68, 0.9945 * m.sdLat, 0.01) && near(m.depth95, 1.96 * m.sdLong, 0.01), 'model lr/depth marginals');
  ok(near(e.lat68, 1.5096 * m.sdLat, 0.01) && near(e.lat95, 2.4477 * m.sdLat, 0.01) && near(e.lr95, m.lr95, 1e-9) && near(e.lat, e.lat68, 1e-9), 'ellipse exposes 68 + 95 + marginal');
  ok(md.lr95 < md.lat95 && near(md.lr95 / md.lat95, 1.96 / 2.4477, 1e-3) && md.long68 && md.depth95, 'mapDispersion marginal narrower than joint');
  const dr = D.model('Driver', [], null, 18);
  console.log(`  hcp18 driver: joint 95% width ${f1(2 * 2.4477 * dr.sdLat)} vs "95% within ±${f1(dr.lr95)}" (width ${f1(2 * dr.lr95)})`);
}

// ---------------------------------------------------------------- 7. v5 penalties + fairway
console.log('\n7. v5: penalty markers, ctx.penalty, ctx.shape, fairwayResult');
{
  const h = course.holes[0], tee = h.tee, gc = h.center, brg = D.bearing(tee, gc);
  const drop = place(tee, brg, 200, 30), wet = place(tee, brg, 230, 45);
  const mk = (driverExtra) => ({ id: 'p', scores: { me: { 1: { shots: [
    Object.assign({ id: 'a', club: 'Driver', pos: tee, aim: place(tee, brg, 228, 0), aimKind: 'line', ctx: { penalty: 'hazard', shape: 'slice' } }, driverExtra),
    { id: 'm', type: 'penalty', strokes: 1, kind: 'hazard', pos: drop, t: 2 },
    { id: 'b', club: '9 iron', pos: drop, end: gc, t: 3 }] } } } });
  const x1 = D.extractShots([mk({})], course, null, 18);
  ok(x1.length === 1 && x1[0].club === '9 iron', 'marker skipped; penalised drive without end skipped (not ended at drop)');
  const x2 = D.extractShots([mk({ end: wet })], course, null, 18), dr = x2.find(s => s.club === 'Driver');
  ok(dr && near(dr.end.lat, wet.lat, 1e-12) && !dr.forDist && dr.wDist === 0 && dr.forLat && near(dr.lateral, 45, 0.5), 'penalised drive with explicit end: lateral only');
  ok(dr.penalty === 'hazard' && dr.ctx.shape === 'slice', 'ctx.penalty + ctx.shape kept');
  // no ctx.penalty but a marker follows: still never uses the drop as the end
  const r3 = mk({}); delete r3.scores.me[1].shots[0].ctx.penalty;
  ok(!D.extractShots([r3], course, null, 18).some(s => s.club === 'Driver'), 'marker pos never used as previous end');
  const m = D.model('Driver', x2, null, 18); ok(m.meanDist === D.defaultBag(18)[0].dist, 'penalty shot does not move distance');
  // fairwayResult
  const fw = h.fairway[0], cen = { lat: fw.reduce((a, p) => a + p.lat, 0) / fw.length, lon: fw.reduce((a, p) => a + p.lon, 0) / fw.length };
  ok(D.fairwayResult({ pos: tee, end: cen }, h) === 'hit', 'fairway centroid → hit');
  ok(D.fairwayResult({ pos: tee, end: place(tee, brg, 230, 70) }, h) === 'right', '70 yds right → right');
  ok(D.fairwayResult({ pos: tee, end: place(tee, brg, 230, -70) }, h) === 'left', '70 yds left → left');
  ok(D.fairwayResult({ pos: tee }, h) === null && D.fairwayResult({ pos: tee, end: cen }, Object.assign({}, h, { fairway: [] })) === null, 'null without end / fairway');
  console.log('  fairway centroid', D.fairwayResult({ end: cen }, h), '| right', D.fairwayResult({ end: place(tee, brg, 230, 70) }, h));
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
