# NoBogeys: build spec (v3)

A golf GPS rangefinder + scorecard web app for one golfer (Ethan), hosted as static files on Netlify
(site `mellow-swan-ba13fb.netlify.app`). Opened in iPhone Safari, added to the home screen. No build step:
plain HTML, CSS and ES2020 scripts loaded with `<script src>` (no modules bundler, no npm). No frameworks.
One external library is allowed only if it does real work (none expected).

The previous single-file version is at `research/previous_version_index.html`. Read it to see what exists.

## What Ethan asked for (verbatim intent)
1. Rename the app **NoBogeys**.
2. **The hole map must look like real GPS satellite imagery, not a cartoon.** Critical.
3. Put a finger on the map and it traces distance: from the tee or his current location to that spot,
   and from that spot to the flag. He can also measure to an arbitrary spot, then from there to the flag
   (e.g. carry a bunker, then what's left to the hole). Plan the next shot.
4. An **easy way to go back a hole**, not just forward.
5. Take inspiration from **18Birdies**.
6. **Expert-level aesthetics.** The last version "looks hacked together by a novice".
7. **Smart storage**: Wildhorse is already downloaded on his phone. Never requery/redownload it, for the next
   test iteration or when he plays a course again.
8. Main use: log scores + rangefinder on the course.

Future (do NOT build now, but don't paint us into a corner): friends with quick login, handicap index,
live multi-player leaderboard, handicap strokes per hole, 2v2 best ball, skins with split/carry-over.
The round object already holds `players[]` and `scores[playerId]`; keep that shape.

## 18Birdies reference (from research)
- GPS screen shows: hole layout, your location, front/center/back distances, distance to targets, hazards,
  bunkers, greens, tee boxes, fairways, hole number, par, hole distance, hole handicap, score entry, tools.
- **Target circle**: tap or drag it anywhere. It shows two numbers: you → target, and target → green.
- Users love being able to **drag the starting point** (e.g. back to the tee while walking).
- Distance arcs to the flag; distances to bunkers/hazards; layups and carries.
- Scoring from the GPS screen in **about three taps**. Classic entry: score, putts, fairways, GIR, penalties
  (chips and sand shots optional). Scorecard symbols: circles for under par, squares for over.
- Hole view is **portrait, tee at the bottom, green at the top**, satellite imagery full-bleed, dark UI
  chrome floating over the map, big white numbers with shadows so they read in sunlight.

## Hard constraints
- **Satellite imagery**: Esri World Imagery tiles
  `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}`
  (note y before x). Show attribution "Imagery © Esri, Maxar, Earthstar Geographics" plus
  "© OpenStreetMap contributors" (course shapes come from GolfKit, which uses OSM). Max zoom 19.
  The sandbox has no internet: the test harness serves fake satellite tiles at that URL. Never hardcode mock tiles in the app.
- The map is **rotated so tee→green points straight up**, filling the screen width, like 18Birdies.
- GPS works only on HTTPS; it's on Netlify, fine. Geolocation via `navigator.geolocation.watchPosition`.
- Voice: `webkitSpeechRecognition` (Safari). Keep the parser in `js/core.js` (`NBCore.parseCommand`).
- **Data already on Ethan's phone (same Netlify origin) must survive.** Old localStorage keys, written by
  the previous version and to be MIGRATED, never deleted by the migration:
  `rt.course` (course object, can be 100-500 KB), `rt.round2` (current round), `rt.round` (older round
  format with `.holes`), `rt.rounds` (saved rounds array), `rt.hole`, `rt.key` (GolfKit key), `rt.base`,
  `rt.tee`, `rt.me` ({name,hcp}), `rt.theme`. Values are JSON strings.
- Course object shape (keep it):
  `{id, name, tee, loaded, demo?, holes:[{n, par, yards, si, tee:{lat,lon}, front, center, back,
  line:[{lat,lon}], green:[[{lat,lon}...]], fairway:[[...]], bunkers:[[...]], water:[[...]], teeBoxes?:[[...]]}]}`
  Any point may be null if GolfKit lacked it: code defensively.
- Round shape: `{id, date:'YYYY-MM-DD', courseId, courseName, tee, players:[{id:'me',name,hcp}],
  scores:{me:{[hole]:{score, putts, fw:'hit'|'left'|'right'|null, pen, shots:[{club,pos:{lat,lon}|null,t}]}}}}`.
  Saved rounds additionally carry `pars:{[hole]:par}` and `centers:{[hole]:{lat,lon}}`.

## Files and owners (do not edit files you don't own; ask the orchestrator instead)
| File | Owner | Purpose |
|---|---|---|
| `js/core.js` | orchestrator | Pure helpers, `window.NBCore` (yards, parseCommand, hazards, summary, scoreName, fmtToPar, normHole, rings, asPt, shotDistances). Read-only for everyone else. |
| `js/storage.js` | **storage agent** | `window.NBStore`: IndexedDB, migration, course library, GolfKit response cache, tile cache, export/import. |
| `js/map.js` | **map agent** | `window.NBMap`: satellite hole map, rotation, player dot, drag-to-measure, arcs, green view. |
| `index.html`, `css/app.css`, `js/app.js` | **design team** | All UI: layout, screens, score entry, scorecard, stats, setup/course library, navigation, voice button, GolfKit loader UI. |
| `test/harness.py`, `test/fixtures/*` | orchestrator | Shared test harness. Agents may add their own scripts under `test/<agent>/`. |
| `worker.js` | orchestrator | Optional Cloudflare proxy (unchanged). |

Script load order in index.html: `js/core.js`, `js/storage.js`, `js/map.js`, `js/app.js` (all `defer`).

## Interfaces

### NBStore (js/storage.js) — all async unless noted
```
NBStore.ready            // Promise resolving after open + migration. app.js awaits it before first render.
NBStore.migrationReport  // sync, after ready: {migrated:bool, from:[keys], courseIds:[...]} for a one-time toast
// prefs (small, sync, localStorage-backed, JSON): key names WITHOUT prefix
NBStore.pref(key, fallback) / NBStore.setPref(key, value)   // keys: key, base, tee, me, theme, hole, activeCourse, units
// courses
NBStore.listCourses() -> [{id, name, holes, savedAt, tee}]      // newest first
NBStore.getCourse(id) -> course | null
NBStore.saveCourse(course) -> void                               // also sets activeCourse
NBStore.deleteCourse(id)
NBStore.activeCourse() -> course | null                          // convenience
// rounds
NBStore.getRound() -> round | null ; NBStore.saveRound(round)    // the in-progress round
NBStore.listRounds() -> [round] ; NBStore.saveFinishedRound(round) ; NBStore.deleteRound(id)
// GolfKit response cache: course shapes/scorecards may be retained up to 12 months (GolfKit terms 5.6)
NBStore.gk(tool, body, fetcher) -> data   // returns cached data for (tool, body) if < 365 days old,
                                         // else awaits fetcher(), stores and returns it. null results cached too (404s).
// satellite tiles (Cache API 'nb-tiles-v1'; fall back gracefully if unavailable or CORS-blocked)
NBStore.tileURL(url) -> string           // SYNC: returns a blob: URL if already cached in memory index, else the url
NBStore.cacheTile(url) -> Promise<string>// fetch+store if needed, resolve to blob: URL (or url on failure)
NBStore.prefetchTiles(urls, onProgress(done,total)) -> {ok, failed}
NBStore.tileStats() -> {count, bytes}    ; NBStore.clearTiles()
// files
NBStore.exportCourse(id) -> string (JSON text, includes a format tag)  ; NBStore.importCourse(text) -> course
NBStore.exportAll() -> string ; NBStore.importAll(text)
NBStore.estimate() -> {usage, quota, persisted}  // navigator.storage.estimate + persist() requested once
```
Storage rules: IndexedDB db `nobogeys`, stores `courses` (key id), `rounds` (key id), `kv` (current round etc.),
`gk` (response cache). Request `navigator.storage.persist()` once. Keep working (in-memory) if IndexedDB fails.
Migration reads the old keys, writes them into IndexedDB / new prefs, records `nb.migrated=1`, and LEAVES the old keys.
Old saved rounds (`rt.rounds`) may be either shape (with `.holes` or with `.scores`): normalize to the round shape.

### NBMap (js/map.js)
```
NBMap.mount(containerEl, opts)  // creates its own SVG/canvas inside containerEl (which has a fixed CSS size).
   opts.tileURL(url)->string     // use NBStore.tileURL; opts.cacheTile(url)->Promise<string>
   opts.onMeasure(m)             // called on every change: {mode:'none'|'target', origin:{lat,lon,kind:'me'|'tee'|'custom'},
                                 //   target:{lat,lon}|null, pin:{lat,lon}, d1 (origin→target yds), d2 (target→pin yds), d0 (origin→pin)}
NBMap.showHole(hole)            // rotate tee→green up, fit hole, reset measuring & zoom, load tiles
NBMap.setPlayer({lat,lon,acc}|null)   // blue dot; becomes the origin when within ~650 yds of this hole's green
NBMap.setShots([{club,pos}])    // numbered shot markers + path
NBMap.resetMeasure()            // clear target, origin back to me/tee, pin back to green center
NBMap.view('hole'|'green')      // green view zooms to the green (for pin placement and front/back)
NBMap.tileURLsForCourse(course) -> [url]   // every tile needed for all holes at the zooms showHole/green view use
NBMap.redraw()                  // after container resize / theme change
```
Measuring behaviour (18Birdies-style, refine as needed):
- Touch/drag anywhere on the map moves a **target ring** under the finger (offset slightly up so the finger doesn't hide it).
  Two lines: origin → target and target → pin, each with a **distance pill** at its midpoint (big, legible, shadowed).
- The **origin** is the player if on this hole, else the tee. It can be dragged to an arbitrary spot (long-press or drag the origin handle). Double-tap resets.
- The **pin** (flag) defaults to green center and can be dragged in green view.
- Default state (no target): one line origin → pin with its distance, plus faint 50-yd arcs from the origin toward the green.
- Pinch to zoom is nice to have; must not break drag-to-measure. The page must not scroll while the finger is on the map (`touch-action:none` on the map).
- Must perform smoothly on an iPhone: update with requestAnimationFrame, no full re-render per move.

### app.js (design team) responsibilities
Everything else: header with hole nav (**prev / next buttons and swipe**, plus a hole grid), rangefinder numbers
(front/center/back, from GPS; from tee when not on the hole), hazards list (NBCore.hazards), score entry
(≤3 taps: score, putts, fairway, penalties; voice), scorecard with circles/squares and Out/In/Total, stats,
setup: profile, sunlight mode, GolfKit key/proxy, **course library** (saved courses load instantly, no requery;
"download again" is explicit), GolfKit loader using `NBStore.gk()` so interrupted loads resume for free,
export/import course file, "Save offline maps" button (prefetch tiles via NBMap.tileURLsForCourse + NBStore.prefetchTiles),
demo course, migration toast. Round flow: finish & save, new round.

## Testing
`python3 test/harness.py` serves the app at http://127.0.0.1, phone viewport, fake satellite tiles, optional seed of
the OLD localStorage data (`seed_old=True`, the realistic 18-hole fixture), optional fake GPS on a hole.
Every agent must look at screenshots of its own work before reporting. Put screenshots in `test/shots/<agent>/`.

---------------------------------------------------------------------------------------------------------
# v4 addendum: shot tracking, dispersion, AI voice notes, GitHub + Netlify Functions

Deployment changes: the site moves to a GitHub repo with Netlify continuous deploy, so server code is possible.
Static files stay at the repo root (publish dir "."). Server code lives in `netlify/functions/`. Keep a no-build
setup: no bundler; `package.json` only for function dependencies (Netlify installs them).

## What Ethan asked for (verbatim intent)
- Build **dispersion patterns** for his clubs. Start from **expected** dispersions: an optional menu where he
  estimates his distance per club; estimate dispersion from what's known about golfers of his handicap.
- As he tracks shots, it **learns** his real dispersion.
- **Painless shot tracking during a round**, by touch or by voice.
- Voice should be **intelligent** (an LLM), so he isn't stuck with fixed phrases, and can add notes like
  "don't count this, my angle was completely blocked by a tree" or "the lie was bad, deep in fescue, either
  don't count it or factor that in".
- Start the math **super simple**, but **collect context data** (rough vs fairway, uphill/downhill/sidehill
  lie, obstruction...) so the model can be refined later, without a bulky UI of selectors. The LLM voice note
  is the way to capture that context.
- The LLM runs on **Ethan's Anthropic key**; all users share it; **hard limits** so nobody can run a huge number
  of queries or use it for other work; limits generous for real golf. An **old small model** is fine.

## Shot data model (extends round.scores.me[hole].shots[])
```
shot = {
  id: 's'+timestamp, club: 'Driver'|'3 wood'|...|'60°'|'Putter'|null, t: epoch ms,
  pos: {lat,lon,acc}|null,        // where the shot was HIT FROM (GPS at tag time, or a map tap)
  end: {lat,lon}|null,            // where it ended; filled automatically from the NEXT shot's pos, or "ball here"/green tap
  aim: {lat,lon}|null, aimKind: 'target'|'pin'|'line'|'voice'|null,   // inferred at tag time (see below)
  ctx: {                          // ALL optional; written by the AI voice note or the quick buttons
    exclude: bool, weight: 0..1,  // exclude => weight 0; default weight 1
    reason: string,               // short human reason ("tree blocked swing")
    lie: 'tee'|'fairway'|'first-cut'|'rough'|'deep-rough'|'fescue'|'sand'|'hardpan'|'divot'|'pine-straw'|'other'|null,
    slope: 'flat'|'uphill'|'downhill'|'ball-above'|'ball-below'|null,
    obstruction: bool, shotType: 'full'|'partial'|'punch'|'chip'|'layup'|'recovery'|null,
    wind: 'none'|'into'|'down'|'left-to-right'|'right-to-left'|null,
    mishit: 'thin'|'fat'|'top'|'shank'|'toe'|'heel'|null,
    intended: 'draw'|'fade'|'straight'|null,
    note: string,                 // anything else, free text
    transcript: string            // the raw words, always kept
  }
}
```
Aim inference at tag time (no extra input): if the map has a target set (onMeasure target) → that, aimKind 'target';
else if the pin is within the club's expected distance × 1.15 → pin; else the point on the hole line at the club's
expected distance from pos → 'line'. Voice can override ("I was aiming at the left edge").

## js/dispersion.js — `window.NBDisp` (pure, no DOM; node-testable; owner: dispersion engineer)
```
NBDisp.CLUBS                       // canonical ordered list: Driver,3 wood,5 wood,7 wood,Hybrid,3 iron..9 iron,PW,GW,SW,LW,Putter (+ '50°'..'60°' aliases map to GW/SW/LW)
NBDisp.defaultBag(hcp)             // [{club, dist}] typical TOTAL distances (yards) for a handicap (null hcp => 18); cite sources in comments
NBDisp.prior(club, dist, hcp)      // {meanDist, sdLong, sdLat, clunkerRate} prior for a full shot with that club
NBDisp.extractShots(rounds, course?)// -> [{club, from, end, aim, dist, along, lateral, weight, ctx, roundId, hole}] for completed shots;
                                   //    along = signed distance error vs INTENDED distance, lateral = signed yards right(+)/left(-) of aim line
NBDisp.model(club, shots, bag, hcp)// Bayesian-ish update -> {club, meanDist, sdLong, sdLat, biasLat, clunkerRate, n, nEff, priorWeight, source:'prior'|'blend'|'learned'}
NBDisp.models(rounds, bag, hcp)    // all clubs
NBDisp.ellipse(model, from, aim, p)// geometry for drawing: center {lat,lon}, semi-axes yds (long, lat), bearing deg, for coverage p (0.68 / 0.95)
NBDisp.suggestClub(yds, models)    // best club for a distance
```
Model rules (start simple, document them): errors ~ bivariate normal in (along, lateral) per club; prior from handicap
data acts like k0≈8 pseudo-shots; robust: shots beyond 3σ (after warm-up) count as clunkers (tracked as a rate,
excluded from σ); shots with weight<1 count fractionally; ctx.exclude → ignored; partial/chip/punch/recovery shots
excluded from distance learning (lateral may still count for partial). Lateral σ scales with distance (angular); driver
gets a wider cone. Keep ALL ctx fields in the data even if unused by the math (future: lie/slope adjustments).

## Voice AI — `netlify/functions/voice.mjs` + `js/voice.js` (owner: voice/backend engineer)
Endpoint `POST /api/voice` body `{transcript, context:{hole, par, club?, lastShot?:{club, ctx}, clubs:[names], deviceId}}`
→ `{actions:[...], model, remaining}` where actions are strictly from a whitelist:
`{type:'shot', club}` `{type:'score', score}` `{type:'putts', n}` `{type:'penalty', n}` `{type:'fairway', value}`
`{type:'nav', delta|hole}` `{type:'undo'}` `{type:'note', target:'last'|'current', ctx:{...subset of shot.ctx}}`
`{type:'aim', where:'left-edge'|'right-edge'|'pin'|'center'|...}` `{type:'unknown', say}`.
Server: key in env var `NOBOGEYS_ANTHROPIC_KEY` (never sent to the client, never in the repo); model from env
`NOBOGEYS_MODEL` with a default small/old Claude model and automatic fallback to `claude-haiku-5-5` if the first is
unavailable; tool-use / JSON output constrained to the schema; max_tokens ~300; transcript capped at ~400 chars;
system prompt refuses anything that isn't golf round logging (returns `unknown`). Limits (generous for golf, useless
for abuse): per device id AND per IP 120 requests/day and 30/10 min; global 2,000/day; enforced with Netlify Blobs
counters plus Netlify's function rate-limit config; over limit → 429 with a friendly message. Logs no transcripts.
Client `NBVoice.interpret(transcript, ctx)` → actions: calls /api/voice when online; on failure/offline falls back
to `NBCore.parseCommand` mapped into the same action shape, and stores the raw transcript on the shot so it can be
re-interpreted later. Device id: random, kept in prefs.

## Map — `NBMap.setDispersion(d|null)` (owner: map engineer)
`d = {from:{lat,lon}, aim:{lat,lon}, center:{lat,lon}, long95, lat95, long68, lat68 (yards semi-axes), bearing, label:'7 iron · 148', source}`
Draw a soft filled ellipse (95%) + brighter inner (68%) at the landing area, rotated along the aim line, with a small
label; subtle, readable over satellite; does not block touch. Optionally `NBMap.setShotDots([{lat,lon,club}])`.

## UI (owner: design team)
- **Shot logging, fastest path**: a persistent club strip / quick picker on the Play screen (last-used and suggested
  clubs first) → one tap = "hitting this club from here" (records pos + aim). Voice does the same. The previous
  shot's end fills automatically. On the green: "Ball here"/putts closes the approach. Edit/delete shots in a sheet.
- **Notes**: after a shot, a small "Add note" chip (mic) attached to the last shot; the AI fills ctx. Quick toggles only
  for the 2 most common: "Don't count" and "Bad lie". Everything else via voice.
- **Dispersion on the map**: when a club is selected/suggested, show its ellipse at the target (or at its distance on
  the line) via NBMap.setDispersion; a small chip "7i · 148 ± 12" toggles it.
- **My bag** (Setup or Stats): optional distance per club, prefilled from NBDisp.defaultBag(hcp); handicap field.
- **Stats → Dispersion**: per-club card with mean distance, width/depth (95%), n shots, prior vs learned badge, and a
  small plot of the ellipse with real shot dots (excluded shots shown hollow).

---------------------------------------------------------------------------------------------------------
# v5 addendum: minimal on-course UI (user feedback after first phone test)

User's words, condensed: "A ton of space at the bottom is wasted being blank. The screen is too busy, too much of it covered
with options. Generally minimalistic is better."
1. Remove blank space at the bottom of the screen (check iPhone safe-area / dvh handling in Safari AND home-screen mode).
2. Remove the big bottom-left distance box (Back / Center / Front). Distance to the middle of the green goes in the TOP bar,
   more prominent than now. Front/back are found by using the map interactively (drag), so they're not shown by default.
3. Remove the Hazards button (hazards are visible on the map with their carry labels).
4. Remove the Green button (pinch to zoom on the green instead).
5. Logging a shot must not happen on one accidental tap: tap a club = select it; then a clear confirm button
   ("Hit 7 iron from here") logs it. Scores can be entered WITHOUT logging any clubs (e.g. score after each hole), and
   that must never create fake shots that pollute stats.
6. Dispersion toggle: smaller, no numbers; an eye icon + "Dispersion" (or "See dispersion").
7. The Shots button merges with score entry into ONE hole panel (always reachable, visible): score as a single number
   starting at par with − / + (label Birdie/Par/Bogey/Double as it changes), putts the same, then this hole's tracked
   shots (edit/delete/move) and a "Penalty / drop" action. Remove the Fairway selector and the Penalties counter.
8. Fairway hit/miss: derived automatically from the tracked tee shot (par 4/5 first shot's end inside a mapped fairway =
   hit, else left/right of the line) when shots are tracked; otherwise not recorded. Voice notes can add things like
   "sliced it" / "hooked it" (ctx.shape).
9. Penalty / drop while tracking: e.g. sliced into a hazard, then dropped. Record it so the previous shot is NOT treated
   as having ended at the drop spot: the previous shot gets ctx.penalty = 'hazard'|'ob'|'unplayable'|'lost', its end
   stays null unless the user taps where it went in/out on the map (optional), and a penalty marker entry
   {type:'penalty', strokes:1|2, pos (drop spot), t} is added to the hole's shots list. The next shot starts at the drop.
   Penalty strokes count toward the suggested score.
10. Score suggestion: when shots are tracked for the hole, the score stepper starts at tracked strokes + penalty strokes +
   putts (still editable); otherwise at par.

Data: shots[] may now contain penalty markers {id, type:'penalty', strokes, kind, pos, t}. Normal shots have no `type`
(or type 'shot'). NBDisp.extractShots must skip markers, never use a marker's pos as the previous shot's end, and treat a
shot with ctx.penalty as: excluded from distance; lateral only if it has an explicit end. Voice actions gain
{type:'penalty', n, kind?} (record a penalty/drop) and ctx.shape: 'slice'|'hook'|'push'|'pull'|'straight'|null.
