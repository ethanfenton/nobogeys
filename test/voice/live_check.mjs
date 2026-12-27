#!/usr/bin/env node
// Post every phrase in utterances.json to a deployed /api/voice and score the answers.
//   node test/voice/live_check.mjs https://mellow-swan-ba13fb.netlify.app [--delay 1500]
// Uses ONE device id per run (17 calls of the 120/day device quota). Sends Origin = base URL so the same-origin check passes.
import { readFileSync } from 'node:fs';
const base = (process.argv[2] || '').replace(/\/$/, '');
if (!/^https?:\/\//.test(base)) { console.error('usage: node test/voice/live_check.mjs <base-url> [--delay ms]'); process.exit(2); }
const di = process.argv.indexOf('--delay'); const delay = di > 0 ? Number(process.argv[di + 1]) : 1200; // stay under 30/min
const { cases } = JSON.parse(readFileSync(new URL('./utterances.json', import.meta.url)));
const deviceId = 'livecheck' + Math.random().toString(36).slice(2, 10);

const matchVal = (want, got) => Array.isArray(want) ? want.some(w => matchVal(w, got)) :
  (want && typeof want === 'object') ? !!got && typeof got === 'object' && Object.entries(want).every(([k, v]) => matchVal(v, got[k])) : want === got;

let pass = 0;
for (const c of cases) {
  const t0 = Date.now();
  let status, data;
  try {
    const r = await fetch(base + '/api/voice', { method: 'POST', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ transcript: c.transcript, context: { ...c.context, deviceId } }) });
    status = r.status; data = await r.json().catch(() => null);
  } catch (e) { status = 'ERR ' + e.message; }
  const acts = (data && data.actions) || [];
  const problems = [];
  if (status !== 200) problems.push('HTTP ' + status + ' ' + JSON.stringify(data));
  for (const e of c.expect || []) if (!acts.some(a => matchVal(e, a))) problems.push('missing ' + JSON.stringify(e));
  for (const f of c.forbid || []) if (acts.some(a => a.type === f)) problems.push('forbidden ' + f);
  if (c.forbidCtx) for (const a of acts) if (a.type === 'note' && matchVal(c.forbidCtx, a.ctx)) problems.push('forbidden ctx ' + JSON.stringify(c.forbidCtx));
  const ok = !problems.length; if (ok) pass++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${String(Date.now() - t0).padStart(5)}ms  "${c.transcript}"\n      -> ${JSON.stringify(acts)}${data && data.model ? '  [' + data.model + ']' : ''}${ok ? '' : '\n      ' + problems.join('; ')}`);
  await new Promise(r => setTimeout(r, delay));
}
console.log(`\n${pass}/${cases.length} passed. remaining today for this test device: see last response.`);
process.exit(pass === cases.length ? 0 : 1);
