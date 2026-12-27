# NoBogeys: independent QA report

Tested: 2026-12-26, against files with these mtimes: app.js and storage.js 20:26, index.html and app.css 20:23, map.js 20:12, core.js 20:02.
Harness: `test/harness.py` (Chrome headless, 390x844 at 2x, touch, fake Esri tiles). Scripts: `test/qa/t*.py`. Screenshots: `test/shots/qa/`.
App files were not edited.

## What passed (verified by running it)
- **Migration of real-format data** (`t1_migration.py`): course from `rt.course` shows up with no GolfKit call. The in-progress round from `rt.round2` shows on the scorecard (12 strokes, +1 thru 3). Every `rt.*` key is still there afterwards. A second load reports `migrated:false` and creates no duplicate courses or rounds. The first-version format also migrates: `raw` per hole, `rt.round` with `.holes`, and `rt.rounds` mixing `.holes` and `.scores` (2 saved rounds normalised, ids assigned) (`t1b_v1.py`).
- **No GolfKit traffic** on start, on reload, when opening a saved course from the library, or when switching courses (`t1`, `t4`, `t7`, `t9`: 0 requests to api.golfkit.dev).
- **Drag-to-measure math**: d1, d2 and d0 match `NBCore.yards` of the same points to within 0.4 yd. A target at the screen midpoint gives 185 + 185 = 370 = d0. Screen scale is consistent: 29 px came out as 27.4 yd, matching the reported d2 = 27. Touch drag puts the ring 40 px above the finger, and a tap puts it exactly where you tapped. Double-tap resets.
- **Hole navigation** works by prev/next buttons, swipe on the hole bar (both directions), the hole grid, score-sheet prev/next and swipe, and voice ("previous hole", "go back a hole", "next hole", "hole twelve"). 70 rapid switches gave no errors, and the map pin ended on the right hole.
- **Scoring**: 3-tap entry, tapping the last chip again goes +1, undo, Finish & save (pars and centers included), New round keeps the saved round, unsaved-round guard toast, stats, and persistence across reload. Voice parser wiring works through the real `onresult` path (fake `webkitSpeechRecognition`, `t5b_voice.py`).
- **XSS**: a course name, round course name, club name and GolfKit search result containing `<img onerror>` never ran (`t7`). Everything goes through `esc()` or `textContent`.
- **Incomplete GolfKit data**: null tee, center, front and back, empty or malformed polygons, a missing `green`, `bunkers` or `line`, and a 404 hole all render with no exceptions. A hole with nothing shows a clean "No map for this hole" state (`incomplete_h4.png`).
- **Layout** at 375x667 and 390x844, dark and sunlight themes: no overlap between the hole bar, rail, rangefinder card, hazards or target card, action bar and tab bar. No horizontal scroll. The score sheet fits without scrolling (`small_*.png`).
- All tile URLs match `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}` exactly.

---

## MAJOR

### M1. Opening another course or the demo silently throws away the unsaved in-progress round
`js/app.js:391` (library open), `js/app.js:487` (`loadDemo` calls `newRound()`), `js/app.js:470`, `js/app.js:406` (import), and `ensureRound` at `js/app.js:73`.
**Repro** (`t9_switch.py`): migrated round with holes 1–3 scored → tap "Load the demo course" → go back to Wildhorse in the library. The round is now `{}`, nothing was saved, and there was no warning. The kv store only holds one current round, so `newRound()` → `persist()` overwrites it.
**Fix**: before replacing a round that has any score and isn't saved, either auto-save it to `rounds` (as an unfinished round) or ask first. Better still, keep one in-progress round per course (`kv` key `round:<courseId>`).

### M2. Touching your own blue dot freezes the measuring origin; the map and the rangefinder card then disagree
`js/map.js:448` (`near(O…)` → `kind:'origin'`) together with `apply()` at `js/map.js:458`: on pointer-down, even a zero-movement tap turns the origin into `custom`.
**Repro** (`t3_map.py`): GPS on hole 4 → tap the blue dot (28 px hit radius, right where a thumb rests) → walk 40 yd. The map pill still says **370** from the old spot; the card says **330** (`map_after_tap_me.png`). The origin stays frozen until a double-tap or a hole change.
**Fix**: only turn the origin into `custom` once `gesture.moved` is true (keep `before` and restore it on a tap). When the origin is `me`, consider requiring a long-press to drag it, as the spec says.

### M3. The rangefinder card and the map use different rules for "am I on this hole"
`js/app.js:130` (`onHole`: within 650 yd of the green center) vs `js/map.js:145` (`playerOnHole`: also needs to be within 120 yd of the tee→pin line and no farther than the hole length + 100).
**Repro** (`t4_nav.py`): stand on hole N and view a neighbouring hole. This gave **119 mismatches** across the 18×17 combinations. Example: standing on hole 1 at 60 yd and viewing hole 2, the card reads "GPS ±4 yds · 410" from you, while the map line starts at the tee and reads 373.
**Fix**: one source of truth. Have the app use `measure.origin.kind === 'me'` (or expose `NBMap.playerOnHole()`) for the card, the hazards, the club-sheet text and shot tagging.

### M4. "Ready for no-signal play" isn't true: there is no service worker or app-shell cache
No `serviceWorker` registration or manifest anywhere (`index.html`, `js/`).
**Repro** (`t6c_offline_race.py`, first version): after prefetching tiles, a reload with no network fails with `net::ERR_INTERNET_DISCONNECTED`. iOS often unloads home-screen web apps in the background, so a relaunch on a no-signal course shows Safari's offline page. The cached course, round and tiles can't be reached.
**Fix**: add a small `sw.js` that precaches `index.html`, `css/app.css`, `js/*.js` and the icons (cache-first, versioned), and serves `nb-tiles-v1` hits for tile URLs. Register it in `app.js`. Add a `manifest.webmanifest`.

### M5. Tile data volume: every uncached tile downloads twice, and a round streams about 1,650 z19 tiles
`js/map.js:201-207` (`img.src = url` and also `opts.cacheTile(url)`, which runs its own `fetch` in `js/storage.js:237+`).
**Evidence** (`t6_tiles.py`):
- Hole 1 made 396 requests for 198 unique tiles, so every tile was requested twice (once by the `<img>`, once by the CORS fetch).
- Unique tiles per hole view: 14 to 166. All 18 holes total about 1,650 tiles. At about 20 KB each that is **~32 MB per round on cellular**, or up to ~64 MB if Safari's HTTP cache doesn't share the no-cors and cors entries.
- The "Save offline maps" prefetch is **1,456 tiles ≈ 28 MB**. That's fine on Wi-Fi, but the UI doesn't show the size before starting.
- A long hole (hole 9) puts **252 z19 images** in the DOM, about 64 MB of decoded bitmaps. iOS Safari is prone to reloading tabs under that much memory.

**Fix**:
- Load each tile once: `await cacheTile(url)`, then set `img.src` to the blob (or to the URL on failure). Or drop the `<img>` network load when the Cache API is available.
- Cap hole-view tile density at about 0.6 to 0.7 device px per tile px, which on a 3x phone means z18 for most holes (4x fewer tiles). Keep z19 for green view only. Right now `showHole` forces `max(fitV.z, greenV.z)` for the whole hole (`js/map.js:240`).
- Show "≈28 MB, use Wi-Fi" on the Save button.

### M6. An in-progress round with a missing or mismatched `courseId` is overwritten on first launch
`js/app.js:73` (`ensureRound`: `round.courseId !== course.id` → `newRound()`) combined with `js/storage.js:365`, where migration gives an id-less course a new slug id but leaves the round's `courseId` unchanged.
**Repro** (`t1_migration.py` scenarios `round_no_courseId`, `course_no_id_name`, and `v1` without a courseId): the migrated round is replaced by an empty one at first render. The `rt.*` keys are still there, but migration won't run again, so the data is effectively gone from the app. (The fixture with a matching `courseId` is fine. The risk only applies if the live data lacks or has a different `courseId`. The previous version's `migrate()` copied `old.courseId`, which may be undefined.)
**Fix**: in migration, if the round has no `courseId` (or it matches the old `rt.course.id`), set it to the migrated course's final id. In `ensureRound`, never replace a round that has scores without saving it first (see M1).

---

## MINOR

| # | Where | Problem (evidence) | Fix |
|---|---|---|---|
| m1 | `js/app.js:46`, `:382` | `course.name.replace` throws when the course has no `name` (pageerror in `course_no_id_name`). | `String(course.name||'Course')` |
| m2 | `js/app.js:68` (`h.n===n`) | Hole numbers stored as strings (`"1"`) break lookups: "Cannot read properties of undefined (reading 'par')" (`string_n`). | Normalise `n=+n` in migration and loader, or compare with `+h.n===n`. |
| m3 | `js/app.js:372-375` vs `js/storage.js` `listCourses` (`id:String`) | A numeric GolfKit course id (e.g. 777) means the library never shows "Playing now" and shows a "Play" button for the active course (`gk_loaded_setup`). The same mismatch hits delete (`course.id===id`, `:398`). | Compare `String(course.id)===String(c.id)` everywhere. |
| m4 | `js/app.js:464`, `:141`, `:207` | The loader takes whatever `findKey` returns. When `yards` is an object (`{blue:520,white:500}`) the header shows "**null yds**" (`gk_loaded_play_h3.png`). | Accept a value only if `typeof==='number'` (or a numeric string). Pick the per-tee value when `tee` is set. |
| m5 | `js/app.js:87` | Shot tagging saves the GPS position even when you're not on the hole, which contradicts the club sheet ("saved without a map position"). GPS at 37.0,-122.0 gave the toast "7 iron tagged · **192601 to pin**". On a neighbouring hole: "1483 to pin". | Use the same on-hole test as M3. Save `pos:null` and skip the distance when off the hole. |
| m6 | `js/app.js:418` | After "Save offline maps" finishes, `renderSetup()` immediately overwrites "Saved N tiles · ready for no-signal play" with the default subtitle, so the user never sees the result (`setup_after_prefetch.png`). | Set the message after `renderSetup()`, or keep it in state. |
| m7 | `js/map.js:279` | `tileURLsForCourse` assumes a 390x700 screen. On a 430x932 phone (Plus/Pro Max), hole 2 requested **27 tiles not in the prefetch** while tiles were blocked (`t6b_offline_cover.py`). | Use the actual `W()`/`H()` (max of portrait sizes) or add about 25% margin. |
| m8 | `js/map.js:200-206` | Offline race: `img.src=url` goes to the network first. If that fails before the cache lookup resolves, `onerror` removes the `<img>`, and the later blob is dropped because `img.isConnected` is false. Chrome resolved the cache first in testing; Safari in airplane mode fails almost instantly. | In `onerror`, wait for `cacheTile` before removing, or set `src` only after `cacheTile` (which also fixes M5). |
| m9 | `js/storage.js:227` | Object URLs in `tileMap` are never revoked except by `clearTiles`. After a full round that's about 1,650 blobs (about 30 MB) held for the whole session. | LRU-cap `tileMap` (e.g. 400) and revoke evicted entries; the Cache API still has the bytes. |
| m10 | `js/app.js:261` | Voice takes the *first* alternative that parses to anything. With `["bogie to put","bogey two putts"]` it saved the score and lost the putts. | Pick the alternative whose parse has the most keys. |
| m11 | `js/app.js:60` + `js/map.js:271` | Every switch to the Play tab calls `NBMap.redraw()`, which runs `showHole` and clears and rebuilds the tile layer (blob hits, but a visible 0.25 s fade). Theme toggle does the same. | Have `redraw()` reproject without `resetTiles()` when the size and hole haven't changed. |
| m12 | `js/map.js:449` | A drag that starts on the flag moves the pin in hole view (the spec says green view). It also shows "From marker" when the custom origin is really the tee (`js/app.js:178`). | Allow pin drag only when `mode==='green'`. |
| m13 | `js/app.js:151` | After moving the pin in green view, the rangefinder center still shows green-center (330) while the map shows 327. That may be intended, but it's confusing. | Label it "Center" vs "Pin", or follow the pin. |
| m14 | `css/app.css:270`; `js/app.js:316` | `100dvh` has no fallback (iOS < 15.4 drops `max-height`, so a sheet can exceed the screen). The `color-mix()` Birdie colour needs iOS 16.2+, so on older iOS the segment is invisible. | Add `max-height:calc(100vh - …)` before the `dvh` line. Use a precomputed rgba for Birdie. |
| m15 | `js/storage.js:363` | The migrated course keeps the first version's per-hole `raw` GolfKit payload, which roughly doubles its size in IndexedDB. | `delete h.raw` on migration. Harmless otherwise. |
| m16 | `js/app.js:46` | The 5 s welcome toast covers the Green/Shot rail and the flag on first launch (`small_375x667_sun_play.png`). | Position it lower or shorten it to 3 s. |

## Not verifiable here
- Whether the real `server.arcgisonline.com` sends `Access-Control-Allow-Origin`. The sandbox proxy blocks the host. If it doesn't, `cacheTile` and `prefetchTiles` silently cache nothing (`net.type==='opaque'` → return url), so offline maps fail with no error. Check once on a device: Setup should show "N map tiles saved" after viewing a hole.
- Real iPhone Safari behaviour (pointer capture, memory limits, the M8 race), and real GolfKit response shapes. The loader is defensive enough not to crash on the shapes tried (`t7`), but see m4.

---

# Re-verification (2026-12-26, after fixes)

Files tested: app.js 20:52, map.js 20:51, index.html and app.css 20:48, sw.js 20:47, storage.js 20:26 (unchanged).
Updated scripts: `t1`, `t3`, `t4`, `t5`, `t5b`, `t7`, `t8`, `t6*`. New scripts: `t1c_sameday.py`, `t6e_dpr3.py`, `t8b_card_bottom.py`, `t10_sw.py`, `t10b_sw_block.py`.
No page errors in any run. 0 requests to api.golfkit.dev on start, reload, migration or course switching.

## MAJORs

| # | Status | Evidence |
|---|---|---|
| M1 unsaved round lost on course switch or demo | **FIXED** | `archiveRound()` runs before library open, demo, import and load. The New round button now asks first ("saved to Stats first"), and the round it replaces is in `listRounds()` (`t5`). |
| M2 tap on blue dot freezes origin | **FIXED** | A tap now places a target and the origin stays `me`. After walking, the map and card both read 330 (`t3`). Hold for 450 ms then drag turns it into a custom origin ("From your marker", card follows, 277). The Clear button resets to `me`. |
| M3 card vs map on-hole rule | **FIXED** | 0 mismatches across 18 holes × 17 viewing holes × 2 positions (was 119) (`t4`). |
| M4 no offline app shell | **FIXED** | With the SW on and every same-origin and tile request aborted, the app relaunches: course, hole and scores are back, and a score entered offline survives an offline reload (`t10b`, `t10`). |
| M5 tile volume and double fetch | **FIXED** | Each tile is requested once (0 duplicates; was 198 per hole). 7–30 tiles per hole view (was 14–198), about 370 for a full round. The prefetch is 423 tiles ≈ 8 MB (was 1,456 ≈ 28 MB), and the UI now shows the MB before saving. With the SW, prefetch made 370 network fetches for the 370 uncached tiles, so the SW and storage don't double-download. |
| M6 courseId mismatch overwrites the round | **FIXED** | Same-day rounds with no `courseId` or the wrong one are adopted, keep their scores and stay on hole 4 (`t1c_sameday`). Older-dated migrated rounds go to Stats instead of being lost (all 7 `t1` scenarios keep their scores). |

## MINORs

| # | Status | Notes |
|---|---|---|
| m1 no course name crash | FIXED | `normCourse()` |
| m2 string hole numbers | FIXED | |
| m3 numeric id "Playing now" | FIXED | `sameId()` (`t7`) |
| m4 object `yards` | **STILL OPEN (minor)** | `js/app.js:558` `pick()`: with no tee set, `tee` is `''`, and `'' ?? Object.values(...)` keeps `''`, so `{blue:520,white:500}` turns into `null` (`t7` hole 3 shows no yardage). Fix: `(tee ? (x[tee] ?? x[tee.toLowerCase()]) : undefined) ?? Object.values(x).find(...)`. |
| m5 off-hole shot position | FIXED | "saved (not on this hole, no position)", `pos:null` |
| m6 offline message overwritten | FIXED | "All 18 holes … are saved. Works with no signal." |
| m7 prefetch viewport | **MOSTLY FIXED (minor)** | At DPR 3 (`t6e_dpr3.py`): 390x844, 393x852 and 430x932 have no gaps. 375x812 (mini) is missing 1 tile on 7 holes. **440x956 (16 Pro Max) is missing 58 tiles on hole 5.** `js/map.js:359` only plans for 390 and 430 widths; add the current `W()`×`H()` as a third size. |
| m8 offline img race | FIXED | Blob first, then URL fallback |
| m9 object URLs never revoked | STILL OPEN (minor, lower impact) | `js/storage.js:227` is unchanged, but it's now about 400 blobs per round instead of about 1,650. |
| m10 voice alternative choice | FIXED | It now picks "bogey two putts" over "bogie to put" (`t5b`). |
| m11 tab switch rebuilds tiles | FIXED | `redraw()` only repaints when the size is the same. |
| m12 pin and tee-handle drags | PARTLY FIXED | Pin drag is green-view only now. Still open: a plain *tap* on the tee handle (GPS off-hole) turns the origin into `custom` and shows "From your marker" (`js/map.js:601`). Apply the same hold rule as the blue dot, or switch only once `moved`. |
| m13 card ignores dragged pin | OPEN (design call) | Map 327 vs card "center" 330 after a pin drag. |
| m14 `dvh` / `color-mix` | PARTLY FIXED | `vh` fallback added and Birdie uses a token. `.card-actions` still uses `color-mix()` with no fallback (`css/app.css:378`), so on iOS < 16.2 there is no backdrop colour behind Finish/New round. |
| m15 `raw` kept in migrated course | OPEN (minor) | `js/storage.js:364` |
| m16 welcome toast placement | **OPEN, now worse (minor)** | The toast now sits at `top: sat+8px` (`css/app.css:150`). For 4.5 s on first launch it **covers the whole hole bar, including the prev/next buttons**, and at 375 wide the top of the Green button (`small_375x667_sun_ov_0.15_0.7.png`). Taps on prev/next hit the toast. Place it below the hole bar, or make it `pointer-events:none` except for its action. |

## New findings

- **N1 (minor)** `js/app.js:46`: at launch, any round dated before today is archived to Stats and a fresh round starts. That's correct for "yesterday", but a twilight round that runs past midnight, or filling in the last holes the next morning, gets split. Archived rounds open read-only (mini card, delete only). Also, a round with shots tagged but no scores is dropped without being archived (`archiveRound` returns false when `thru` is 0). Suggest a "Continue yesterday's round?" choice, and making saved rounds editable from Stats.
- **N2 (minor)** Rangefinder card text is selectable: a drag that starts on `#rf` (`index.html:93`) highlighted "FRONT 355" (same screenshot as m16). On iOS a long-press there would open the selection callout mid-round. Add `-webkit-user-select:none; -webkit-touch-callout:none` to the Play chrome (`#vPlay .glass`).
- **N3 (minor)** `sw.js:28`: app files are network-first with a 4 s timeout. With a slow server (6 s delay per JS file) the relaunch took **4.1 s** to load (`t10b`). Weak on-course signal is the normal case. Suggest stale-while-revalidate for the shell (serve the cache immediately, update in the background, bump `VERSION` on deploy).
- **N4 (test-infrastructure, important for the orchestrator)** In this harness, `context.set_offline(True)` does **not** block service-worker requests that the harness route fulfils. After "going offline", the SW kept fetching tiles: the cache grew from 69 to 157 entries and unvisited holes 15 and 16 rendered fully (`t10_sw.py`). So `test/sw/test_sw.py` (line 8) and any offline tile check that relies on `set_offline` can pass falsely. The trustworthy pattern is the one in `t10b_sw_block.py`: a single route handler with an `off` flag that aborts both page and SW requests.
- **N5 (nit)** "Save a 8-hole round?" should read "an 8-hole" for 8, 11 and 18 (`js/app.js:357`). `ask()` puts its body into `innerHTML`, and `openRound`'s delete prompt includes `fmtDate(r.date)`, which returns the raw string for an unparseable date from an imported backup. Escape it.

## Final 375x667 and sunlight overlap pass (`t8_small.py`, `t8b_card_bottom.py`)
- Dark and sunlight at 375x667 and 390x844: no overlap between the hole bar, rail (Green, Shot, Hazards, Clear), rangefinder card, action bar, tab bar, hint, and the map distance pills. I placed the target at 5 positions (centre, top-right, lower-left, lower-right, near the top). The only overlap is the welcome toast (m16).
- The score sheet fits without scrolling (410 px of 667). Scorecard: the Total row ends at y=479, above the pinned Finish/New round bar at y=535, in both themes. Stats empty state and Setup render cleanly.

---

# v4: shots, dispersion, AI voice (2026-12-26)

New scripts:
- `t11_shots.py`: walks hole 4 tagging clubs, plus hole 5/6 scenarios.
- `t12_voice.py`, `t12b_fw_xss.py`: mocked `/api/voice`, fallbacks, hostile responses.
- `t13_server.mjs`: run with `node test/qa/t13_server.mjs`.

Owner suites: `node test/disp/test_disp.js` passed 141/141. `node --test test/voice/*.test.mjs` passed 25/25.

## What passed
- **Tap shot flow** (`t11`), walking tee → 235 yd → 440 yd → green on hole 4:
  - `pos` is the exact GPS point every time.
  - Driver `end` equals the next shot's `pos`.
  - `aimKind` is line → line → pin, as specified.
  - "Ball here" appears on the green and closes the PW (82 yd).
- **Undo** restores the round JSON byte-for-byte.
- **Far GPS** (37,-122): `pos`, `end` and `aim` are all null, and the bar says "not on this hole, no position".
- **Shots sheet**: change club, don't count (`exclude`, `weight 0`, `reason`), move (map tap; previous `end` follows), delete (previous `end` re-linked to the next `pos`), and Undo-delete all work.
- **`extractShots` sign is correct**: a synthetic ball 10 yd east of a north aim gives lateral = +9.5. The "‑22.9" in `t11` is right too: the dogleg line-aim sits right of the tee→green line, and I checked with an independent cross product.
- **Stats and map**: Stats → Dispersion shows "4 tracked shots counted · 1 set aside", Driver is "LEARNING" with 2 dots, and the map draws the ellipse and label (`v4_disp_map.png`).
- **Voice, mocked server** (`t12`), each applied to the right shot with a confirmation:
  - shot
  - note on the last shot (exclude, obstruction, reason)
  - shot + current note (fescue, weight .5)
  - aim (left edge → `aimKind` voice)
  - score + putts
  - undo
  - nav
  - unknown ("I can only log golf shots and scores.")
  - The transcript is always stored.
- **Voice fallbacks**: 503, 429 (sets `limitedUntil`; the next call doesn't hit the server), non-JSON, network abort and the 6 s timeout all fall back to the local parser and keep the transcript. The offline note reader filled exclude, fescue and ball-above.
- **Server** (`t13`):
  - The key never appears in any response (ok, text-only, 500 with the key in the message, throw, 529).
  - Text-only model output gives a 502. `tool_choice` is forced.
  - Hostile values in `sanitizeActions` are dropped.
  - Limits work sequentially: burst 429 at #31, device at #121, rotating deviceId then IP at #151, rotating device and IP then global at #2001.
  - Cross-origin gives 403, GET gives 405, a bad deviceId gives 400, the 400-char transcript cap holds, and the prompt sent upstream is about 1.2 k chars.
  - No key or `sk-ant` anywhere in client files. The Netlify build copies only app files to `dist/`.
- **Regressions**: t1, t1c, t3, t4, t5, t5b, t6, t7 are green. (t3's hold-drag check is timing-sensitive and passes when run alone.) Tee-handle tap now stays "tee", so m12 is fixed. Prefetch is 463 tiles ≈ 9 MB.
- **Service worker** (`t10b`, with dispersion.js and voice.js now in SHELL, v3.0.1): offline relaunch works. No tile was blocked across 18 holes. The weak-signal relaunch now takes 1.6 s (it was 4.1 s, so N3 is better).

## MAJOR

### V1. The voice client trusts server actions: stored XSS and state corruption
`js/app.js:664-667,675` (applyActions) and `js/app.js:333` (card `class="fw ${s.fw}"`). `js/voice.js:118` passes `data.actions` straight through with no checks.
**Repro** (`t12_voice.py`, `t12b_fw_xss.py`): mock `/api/voice` to return `{type:'score', score:'<img onerror=…>'}`, or the same in putts or penalty. Each one **fires** in the toast (innerHTML), and `score`/`putts`/`pen` are saved as `NaN`.
- `{type:'fairway', value:'x"><img src=x onerror=…>'}` is stored in `s.fw`. It **fires every time the Card opens, including after a reload** (stored XSS).
- `{type:'nav', hole:'<img…>'}` makes `cur` NaN, and the app throws "Cannot read properties of undefined (reading 'par')".

The real server whitelists all of these, so exploiting this needs a compromised function or response. But you asked that no mocked response be able to inject HTML, and it can.
**Fix**: in `NBVoice.interpret`, run the same whitelist as `sanitizeActions` (ints in range, enums, canonical clubs, strings capped). In app.js, use `esc()` on every interpolated value, and never put `s.fw` in a class attribute without checking it against `['hit','left','right','short','long']`.

### V2. "Putts" closes the approach at wherever you happen to be standing, which corrupts dispersion data
`js/app.js:611` `closeApproach`. It's called from the putts chip (`:271`) and voice putts (`:665`).
**Repro** (`t11`, hole 5): tag Driver at the tee and 9 iron at 250 yd. Walk to the hole-6 tee (48 yd from hole 5's green), then enter putts for hole 5. The 9 iron's `end` becomes **the hole-6 tee**: lateral 47.8, weight 1, counted as a real shot.
- If you enter putts while standing at the cup after holing out, the approach ends at the cup, which biases every approach toward "perfect".
- With no usable GPS it falls back to green centre with `ctx.endApprox`, but `NBDisp.shotWeight` (`js/dispersion.js:174`) ignores `endApprox`, so that also counts as a perfect shot at weight 1.

Entering the score at the next tee is the normal habit, so this would systematically pollute approach dispersion.
**Fix**:
- Set `end` from GPS only when you are inside the green polygon (`onGreen`) **and** no Putter shot has been tagged yet. Otherwise leave `end` null.
- Or give `endApprox` shots weight 0 in `shotWeight`, and treat a GPS end as approximate when it is more than 10 yd from where the first putt was tagged.
- Prompt "Tap Ball here / Putter when you reach your ball". The Putter chip already closes the approach correctly at the ball (`addShot`).

## MINOR
| # | Where | Finding | Fix |
|---|---|---|---|
| V3 | `js/dispersion.js:222` | `latN = lateral·expected/intended` normalises by the *intended* distance, not the distance actually flown. A Driver tagged while an old rangefinder target (133 yd) is still set: `aimKind:'target'`, flew 232 yd, 10 yd right → latN **17.0** instead of the angle-correct 9.8. That inflates driver width. | Use `lateral·expected/dist`. Also, in `inferAim` (`js/app.js:604`), ignore a target nearer than about 0.6× the club's distance for full-swing clubs, or clear the target after the shot is logged. |
| V4 | `netlify/functions/voice.mjs:230` | Peek-then-bump race: **60 concurrent requests from one device all succeeded** against a burst limit of 30 (store with 20 ms latency). The global cap can overshoot by the concurrency. Netlify's edge `rateLimit` (30/60 s per IP) bounds this per IP, not globally. | Bump first and check the returned count (reject if the new count is over the limit), or reserve with `onlyIfMatch` on the global key. |
| V5 | `voice.mjs:291-292,315` | If Blobs is unavailable it **fails open** to per-instance memory counters, so the device, IP and global limits only apply per warm instance. | Fail closed for the global scope (e.g. 503 "voice resting"), or use a much lower per-instance cap when Blobs is down. |
| V6 | `voice.mjs:147,185` | The model can still return free text in `say` (80), `reason` (60) and `note` (120 chars), and the `t13` probe got "Sure! Here is the essay…" through. That's only about 180 chars per call, capped at 120 calls a day, so it's useless for real work, but it's the one free-text channel. | Fine to accept. Optionally drop `note`/`reason` unless the transcript contains words that match them. |
| V7 | `voice.mjs:278` | The same-origin check passes any request with no `Origin` (curl, scripts) or a forged one. That's expected: it stops browsers on other sites, not abuse. The quotas are the only real protection. | Document it. Costs are bounded: about 1.5 k input + 100 output tokens per call on Haiku 4.5 ≈ $0.002, so the global cap of 2,000/day ≈ **$4/day worst case** and 120/device ≈ $0.25/day. |
| V8 | `package.json:7` | `"@netlify/blobs": "latest"` isn't pinned. A major version change could break `getWithMetadata` / `onlyIfMatch` semantics silently, and the code would then fail open (V5). | Pin a version (e.g. `^8`). |
| V9 | `.gitignore` | Has no `.env` entry. `netlify dev` / `netlify env:pull` write the key to `.env`, so one `git add .` would commit it to GitHub. | Add `.env*`. |
| V10 | `css/app.css:541` | The shot bar sits at `top: sat+8px` for 8 s after every tag and covers the hole bar (prev/next) and the top of the rail (`small_375x667_sun_shotbar.png`), same as m16. You can't go back a hole for 8 s after logging a shot. | Dock it below the hole bar, or above the club strip. |
| V11 | 375x667 | The rangefinder card's bottom edge touches or overlaps the club strip by a few px. The "Drag on the map to measure" hint overlaps the rangefinder card. The map's dispersion label can sit on a shot-number marker (`v4_disp_map.png`). | Add 6–8 px of spacing at small heights. Include shot markers in the label's avoid list. |
| V12 | `js/dispersion.js:306` | When every club is short, `suggestClub` returns the longest club, so it suggests **Driver from the fairway** at 380 yd (`v4_disp_map.png`). | Exclude Driver when the ball isn't on a tee box (or when this isn't the hole's first shot). |
| V13 | `js/app.js:547` | (m4 still open) `pick()` with no tee set: `'' ?? …` keeps `''`, so object yardages turn into null. | See m4. |

## Dispersion math: is it sane, and should the UI show 68% or 95%?
Priors from `NBDisp.prior` (σ in yards). 95%e is the 95% ellipse as the app draws it. 95%m is the width that 95% of shots fall inside, side to side.

| hcp | club | dist | σ lat | σ long | 95%e width × depth | 68% ellipse width | 95%m width | P(within ±16 yd, e.g. a 32-yd fairway) |
|---|---|---|---|---|---|---|---|---|
| 5 | Driver | 268 | 17.4 | 8.5 | 85 × 41 | 53 | 68 | 64% |
| 18 | Driver | 228 | 26.8 | 14.4 | **131** × 71 | 81 | 105 | 45% |
| 28 | Driver | 198 | 33.7 | 18.7 | 165 × 92 | 102 | 132 | 37% |
| 18 | 7 iron | 147 | 10.8 | 9.3 | 53 × 45 | 33 | 42 | – |
| 18 | PW | 109 | 8.0 | 7.2 | 39 × 35 | 24 | 31 | – |

- **Consistent with the cited sources** (HackMotion widths read as 90% ranges; Shot Scope's roughly 47% fairways hit). The 18-hcp driver gives 45% within ±16 yd. A 5-hcp driver at 64% looks optimistic; Shot Scope's low handicaps hit closer to 55% of fairways. Because clunkers are left out of σ by design, real hit rates will be a bit lower than this.
- **Convergence test is good**: true values 152 ± 9 long, ±14 lateral; the model reaches 151/8.8/12.2 at n=20 and 152.7/8.9/13.6 at n=200. With 8% clunkers it estimates σ lat 14.5 where the naive estimate is 21.9.
- **The "133 wide" label is misleading.** It's the width of the joint 95% ellipse (2.45σ each side), which is about 25% wider than the width 95% of shots actually fall inside (1.96σ: 105 yd). Golfers usually hear driver spread quoted at around 60–80 yd for mid handicaps, which is closer to the 68% figure, so 131 looks alarming.
- **Recommendation**: make **68% ("2 of 3 shots") the headline number** on Stats cards and the map chip (18-hcp driver ≈ 81 wide). Keep the 95% ellipse as the faint outer ring on the map. Label it in words ("19 of 20 shots"), and if a 95% *width* is shown, use the per-axis 1.96σ, not the ellipse axis.
