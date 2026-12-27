# NoBogeys · On-course UX review (senior interaction designer)

The lens: standing in a fairway in bright sun, one hand, glove on, 15 seconds between shots.
Everything below was measured with real touch events (CDP) and fake GPS, at 390x844 and 375x667.

- Test script: `test/design/ux/ux_tests.py` (`python3 design/ux/ux_tests.py` runs the live app, `... proto` runs the prototype)
- Prototype: `test/design/ux/proto/` (index.html, css/app.css, js/app.js). **Full patch: `test/design/ux/ux.patch`**, which applies cleanly from the repo root with `patch -p0 < test/design/ux/ux.patch` (dry-run checked against the current files).
- Screenshots: `test/shots/design/ux/before_*.png` (current app) and `test/shots/design/ux/after_*.png` (prototype), `_se` = 375x667.
- No page errors in either run. js/map.js is untouched.
- **After applying:** in `test/design/run_all.py` line 36, change `#hazBox` to `#hazBtn`. The button only shows when the hole has hazards.

## What the tests found (numbers from `ux_tests.py`)
| Situation | Current app | Prototype |
|---|---|---|
| GPS on hole 4, viewing hole 5 | big number **545** "GPS ±4 yds", map line **357** from the tee: two different answers on one screen | 357 "From tee · off hole", matches the map |
| Origin dragged to a custom marker | rangefinder still 545 "GPS"; the tee handle sits **under the Target card**, so you can't grab it | 278 "From your marker"; tee handle visible and draggable |
| Toast / migration toast / tee nudge | all three sit **on the flag and green** (top centre, y≈84) | toast sits on the hole bar; nudge is bottom-right |
| Score, then the sheet's Next button | sheet **stays open on the next hole**, so the map stays hidden after you hole out | sheet closes, map shows the next hole, toast "Saved hole 5: 4 · Par [Edit]" |
| Standing on the 5th tee after scoring 4 | nudge only, placed over hole 4's green | moves to hole 5 by itself, toast "[Back to 4]" |
| No GPS (permission denied) | "Location off" (from where?) | "From tee · GPS off" |
| GPS at home, far from the course | "From tee" | "From tee · off hole" |
| Hole with no map data | big **373** looks like a live distance to the centre | "373 · Card length · no map", Green button hidden |

## P1 (do these)

**1. One origin for the whole screen (app.js).** `onHole()` was "within 650 yds of this green", which is true when you stand on the next hole. The map uses a stricter test (near the tee→pin line) and also knows about dragged markers. So the app now reads `measure.origin` from `onMeasure` and recomputes the rangefinder only when the origin actually moves (not on every drag frame).
```js
// old
const onHole=()=>{const h=hole();return !!(me&&h&&h.center&&C().yards(me,h.center)<650)};
const origin=()=>onHole()?me:(hole()||{}).tee;
// new
const mOrigin=()=>measure&&measure.origin;
const onHole=()=>{const o=mOrigin();if(o)return o.kind==='me';const h=hole();return !!(!mapOK&&me&&h&&h.center&&C().yards(me,h.center)<650)};
const origin=()=>mOrigin()||(onHole()?me:(hole()||{}).tee);
// mountMap onMeasure: old  onMeasure:m=>{measure=m;renderMeasure()}
onMeasure:m=>{const ko=o=>o?o.kind+o.lat.toFixed(6)+o.lon.toFixed(6):'',moved=ko(m.origin)!==ko(measure&&measure.origin);
  measure=m;renderMeasure();if(moved&&view==='play'&&course)renderRF()}
```
The rangefinder label now always says where it measures from: `From you · ±4`, `From tee · off hole`, `From tee · GPS off`, `From tee · no GPS yet`, `From your marker`. This is in the `renderRF` hunk of the patch.
Screenshots: `test/shots/design/ux/before_h5_standing_on_h4.png` vs `test/shots/design/ux/after_h5_standing_on_h4.png`

**2. Drop the "Target" card. The map pills carry the numbers, and Clear moves to the rail.** The card repeated the two pill numbers word for word. At 390 wide it also covered the bottom-right of the hole, where the tee/origin handle sits on any hole that bends (hole 5: tee at x=225, y=680). The only thing it added was the origin name, which now lives in the rangefinder label (item 1). Double-tap-to-reset can't be discovered, so a contrasting **Clear** rail button appears while a target or marker is set. index.html: remove `#measure` and add `#resetBtn`/`#hint`. app.js: `renderMeasure()` rewritten (see patch).
Screenshots: `test/shots/design/ux/before_h5_origin_dragged.png` vs `test/shots/design/ux/after_h5_origin_dragged.png`

**3. Turn the hazards panel into a rail button with a count.** The panel's "Left 47 / 64" doesn't say *which* bunker; you have to look at the map anyway, and a drag on the map answers the carry question more precisely. It held the whole bottom-right corner, 178x110 px. The full list still opens as the sheet. The glanceable version belongs on the map (see map engineer B).
```html
<button id="hazBtn" class="rail-btn glass hide" aria-label="Hazards"><svg class="ic"><use href="#i-warn"/></svg><span>Hazards</span><b class="rail-badge num" id="hazCount"></b></button>
```
```js
function renderHazards(){const list=hazList();$('hazBtn').classList.toggle('hide',!list.length);$('hazCount').textContent=list.length||'';}
```

**4. Toast and voice overlay go on the hole bar, never on the green.** With the map rotated, the green is always top-centre, just under the hole bar, and toasts landed exactly there (`test/shots/design/ux/before_toast_se.png`, `test/shots/design/ux/before_nudge_se.png`). The hole bar is static for 3 seconds, so covering it costs nothing. Tapping the toast anywhere except its button dismisses it, so ‹ › are never blocked.
```css
/* old */ .toast{position:fixed;left:50%;top:calc(var(--sat) + 84px);transform:translateX(-50%);...width:max-content;max-width:min(360px,calc(100vw - 32px));...min-height:48px;border-radius:16px;
/* new */ .toast{position:fixed;left:calc(var(--sal) + 10px);right:calc(var(--sar) + 10px);top:calc(var(--sat) + 8px);...justify-content:space-between;padding:10px 12px 10px 18px;min-height:66px;border-radius:var(--r-lg);
@keyframes toastIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
```
(`.voice` gets the same treatment; at ≤700px tall both use `min-height:58px`.) app.js `toast()`: `t.onclick=e=>{if(!e.target.closest('.toast-act'))t.classList.add('hide')};`

**5. The score sheet's main button saves and returns to the map.** Score entry is now: tap the score bar, tap a score chip, then tap **Save · Hole 6 ›** (3 taps; putts make it 4). The sheet closes and the next hole's map shows. Before, the sheet re-rendered for the next hole and hid the rangefinder you need on the next tee (`test/shots/design/ux/before_after_next_se.png`). If no score is entered, the button turns ghost-style and reads **Skip to hole 6**, so a stray tap can't look like a save. A toast with **Edit** reopens the hole you just saved.
```js
// old
$('ssDone').onclick=()=>{if(cur>=course.holes.length){closeSheets();finishRound();return}go(cur+1)};
// new
$('ssDone').onclick=()=>{const n=cur,s=peek(n),h=hole(n);closeSheets();
  if(n>=course.holes.length){if(s.score!=null)finishRound();return}
  go(n+1);if(s.score!=null)toast(`Saved hole ${n}: ${s.score} · ${esc(C().scoreName(s.score,h.par)||'')}`,{action:'Edit',onAction:()=>{go(n);renderScoreSheet();openSheet('scoreSheet')}})};
```
Fat-finger check: score chips are 47x50 at 375 wide, putts 63x50, with a 6px gap. Every tap is undoable and the chosen value is shown in lime. No change needed.

## P2

**6. Move the tee nudge bottom-right, and auto-advance.** When the current hole has a score and GPS puts you within 35 yds of the *next* tee, the app goes there itself. The toast offers **Back to 4** and the hole is marked dismissed, so it never fights you. Without a score it only nudges, from the free bottom-right slot. It won't auto-advance while a sheet is open. (`test/shots/design/ux/after_nudge_se.png`, `test/shots/design/ux/after_autoadvance.png`) Note: a voice-entered score while standing on the next tee advances right away, and the "Back to" toast replaces the voice confirmation toast. That's acceptable.

**7. Easier going back a hole.** The ‹ chevron (44x58) and the swipe already work and pass the tests. What was missing is a *reason* to go back: if the previous hole has no score, the score bar's subtitle reads **"Hole 4 has no score yet"**, and the sheet's ‹ is one tap away. (`test/shots/design/ux/after_h5_origin_dragged.png`)

**8. Holes without map data.** The big number shows the scorecard length labelled "Card length · no map". Front/back rows and the Green button are hidden. (`test/shots/design/ux/before_nomap_se.png` vs `test/shots/design/ux/after_nomap_se.png`)

**9. One-time measure hint.** A pill reading "Drag on the map to measure" sits mid-map, ignores touches, and disappears for good after the first measurement (pref `hintMeasure`).

**10. Attribution moves into the 18px gap between the action bar and the tab bar.** At 390x844 it sat on top of the tee marker (`test/shots/design/ux/before_h5_origin_dragged.png`, y≈695).

## P3 (not prototyped)
11. Hide the tab bar while on Play (the hole map gets 56px back). Put Card/Stats/Setup behind a long-press on the score bar or a ≡ in the hole bar. 18Birdies' GPS view is full-screen.
12. The last score chip increments when you tap it again (8 → 9 → 10). Nothing shows this; give that chip a small "+" when it's selected.
13. When GPS is far from the course (more than about 2 mi), show a one-time toast: "You're 3.1 mi from Wildhorse · distances from the tee."

## For the map engineer (js/map.js, not touched)
A. **Pill placement must avoid the flag and the origin.** Standing behind hole 4's green, the 45y pill is clamped right onto the flag (`test/shots/design/ux/after_nudge_se.png`). Add the pin's flag rect (x-4..x+20, y-38..y+4) and the origin to the clash test in `pillAt`, and clamp pills to `y ≥ padTop - 24`.
B. **Hazard reach/carry labels on the map**, for bunkers and water ahead of the origin. A small "64" at the far edge of each, in sand/water colour. This replaces the glanceable panel removed in item 3.
C. **Grabbing the player dot by accident.** A touch within 28px of your own blue dot turns the origin into a custom marker. That happens easily when measuring a short pitch. For `kind==='me'`, require a ~300ms hold (or start the drag outside 16px) before moving the origin. The tee and a custom marker can stay immediate.
D. **"No map for this hole" is vertically centred** and runs into the rangefinder card at 375x667. Use `justify-content:flex-start;padding-top:calc(padTop + 40px)`.
E. Optional `opts.avoid` (a list of DOMRects; the app would pass the rangefinder card) so that on a bending hole the fit shifts sideways rather than putting the tee under the card.
F. Put a tiny flag glyph in the target→pin pill so it reads "to pin" without the card. When the origin is a custom marker, show a small "START" tag next to it.
G. Expose a synchronous `NBMap.measure()` so the app's first render doesn't need its fallback origin.

## Appendix: full patch (`test/design/ux/ux.patch`)
```diff
--- index.html	2026-12-26 20:23:18.768958764 -0800
+++ index.html	2026-12-26 20:32:27.230322110 -0800
@@ -46,6 +46,7 @@
     <symbol id="i-offline" viewBox="0 0 24 24"><path d="M7 18h10a4 4 0 00.5-8 6 6 0 00-11.3 1.5A3.3 3.3 0 007 18z"/><path d="M12 10.5v5M9.8 13.4l2.2 2.2 2.2-2.2"/></symbol>
     <symbol id="i-grid" viewBox="0 0 24 24"><rect x="4" y="4" width="6" height="6" rx="1.5"/><rect x="14" y="4" width="6" height="6" rx="1.5"/><rect x="4" y="14" width="6" height="6" rx="1.5"/><rect x="14" y="14" width="6" height="6" rx="1.5"/></symbol>
     <symbol id="i-sun" viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></symbol>
+    <symbol id="i-warn" viewBox="0 0 24 24"><path d="M12 4l9 16H3z"/><path d="M12 10v4.5M12 17.3v.2"/></symbol>
     <symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
     <symbol id="i-minus" viewBox="0 0 24 24"><path d="M5 12h14"/></symbol>
     <symbol id="i-arrow-l" viewBox="0 0 24 24"><path d="M19 12H5M10 7l-5 5 5 5"/></symbol>
@@ -82,15 +83,13 @@
 
   <button id="nudge" class="nudge glass hide"></button>
 
-  <div id="measure" class="measure glass hide" aria-live="polite">
-    <div class="ms-head"><span class="ms-title"><svg class="ic"><use href="#i-target"/></svg>Target</span><button id="msClear" class="ms-clear" aria-label="Clear target"><svg class="ic"><use href="#i-x"/></svg></button></div>
-    <div class="ms-row"><span class="ms-lab" id="msFrom">From tee</span><span class="num ms-val" id="msD1">–</span></div>
-    <div class="ms-row"><span class="ms-lab">Then to pin</span><span class="num ms-val ms-val2" id="msD2">–</span></div>
-  </div>
+  <div id="hint" class="hint hide" aria-hidden="true"><svg class="ic"><use href="#i-target"/></svg>Drag on the map to measure</div>
 
   <div class="rail" id="rail">
     <button id="viewBtn" class="rail-btn glass" aria-label="Green view"><svg class="ic"><use href="#i-green"/></svg><span>Green</span></button>
     <button id="tagBtn" class="rail-btn glass" aria-label="Tag a shot here"><svg class="ic"><use href="#i-club"/></svg><span>Shot</span></button>
+    <button id="hazBtn" class="rail-btn glass hide" aria-label="Hazards"><svg class="ic"><use href="#i-warn"/></svg><span>Hazards</span><b class="rail-badge num" id="hazCount"></b></button>
+    <button id="resetBtn" class="rail-btn glass rail-reset hide" aria-label="Reset measurement"><svg class="ic"><use href="#i-x"/></svg><span>Clear</span></button>
   </div>
 
   <div id="rf" class="rf glass" aria-live="polite">
@@ -100,7 +99,6 @@
     <div class="rf-note" id="rfNote"><i class="dot" id="gpsDot"></i><span id="rfNoteTxt">From tee</span></div>
   </div>
 
-  <button id="hazBox" class="haz glass" aria-label="Hazards"></button>
 
   <div class="actionbar" id="actionbar">
     <button id="scoreBtn" class="score-btn">
--- css/app.css	2026-12-26 20:23:18.769243627 -0800
+++ css/app.css	2026-12-26 20:33:15.249587587 -0800
@@ -138,8 +138,8 @@
 .brand-lockup.sm .wordmark{font-size:24px}
 
 /* toast */
-.toast{position:fixed;left:50%;top:calc(var(--sat) + 84px);transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:12px;
-  width:max-content;max-width:min(360px,calc(100vw - 32px));padding:10px 10px 10px 16px;min-height:48px;border-radius:16px;line-height:1.3;background:#F3F6F2;color:#0A0E0C;
+.toast{position:fixed;left:calc(var(--sal) + 10px);right:calc(var(--sar) + 10px);top:calc(var(--sat) + 8px);z-index:60;display:flex;align-items:center;justify-content:space-between;gap:12px;
+  padding:10px 12px 10px 18px;min-height:66px;border-radius:var(--r-lg);line-height:1.3;background:#F3F6F2;color:#0A0E0C;
   font-size:14.5px;font-weight:600;box-shadow:var(--shadow-2);animation:toastIn .22s var(--ease)}
 .toast-act{flex:none;white-space:nowrap;min-height:36px;padding:0 14px;border-radius:999px;background:#0A0E0C;color:#F3F6F2;font-size:13.5px;font-weight:700;display:inline-flex;align-items:center;gap:6px}
 .toast-act .ic{width:16px;height:16px}
@@ -147,8 +147,8 @@
 :root[data-theme=sun] .toast-act{background:#E4FF6A;color:#0A0E0C}
 
 /* voice overlay */
-.voice{position:fixed;left:50%;top:calc(var(--sat) + 84px);transform:translateX(-50%);z-index:61;display:flex;align-items:center;gap:12px;
-  width:min(360px,calc(100vw - 32px));padding:12px 16px 12px 12px;border-radius:22px;background:var(--glass);color:var(--glass-ink);
+.voice{position:fixed;left:calc(var(--sal) + 10px);right:calc(var(--sar) + 10px);top:calc(var(--sat) + 8px);z-index:61;display:flex;align-items:center;gap:12px;
+  min-height:66px;padding:10px 16px 10px 11px;border-radius:var(--r-lg);background:var(--glass);color:var(--glass-ink);
   -webkit-backdrop-filter:blur(18px);backdrop-filter:blur(18px);border:1px solid var(--glass-line);box-shadow:var(--shadow-2)}
 .voice-ring{width:44px;height:44px;border-radius:50%;background:var(--bad);color:#fff;display:grid;place-items:center;flex:none;animation:pulse 1.3s infinite}
 .voice-txt{font-size:15px;font-weight:600;line-height:1.3}
@@ -180,8 +180,9 @@
 .holebar.swipe-l .hb-main{animation:slideL .22s var(--ease)}
 .holebar.swipe-r .hb-main{animation:slideR .22s var(--ease)}
 
-.nudge{position:absolute;z-index:6;top:calc(var(--sat) + 84px);left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;
-  min-height:44px;padding:0 6px 0 16px;border-radius:999px;font-size:14px;font-weight:600;white-space:nowrap}
+.nudge{position:absolute;z-index:6;right:calc(var(--sar) + 10px);bottom:calc(var(--tab-h) + var(--sab) + 92px);display:flex;align-items:center;gap:8px;
+  min-height:48px;padding:0 6px 0 12px;border-radius:999px;font-size:14px;font-weight:650;white-space:nowrap}
+.nudge .ic{width:18px;height:18px;color:var(--info)}
 .nudge b{background:var(--accent);color:var(--accent-ink);border-radius:999px;padding:7px 12px;font-size:13px}
 
 .measure{position:absolute;z-index:4;right:calc(var(--sar) + 10px);bottom:calc(var(--tab-h) + var(--sab) + 92px);width:164px;padding:4px 12px 10px;border-radius:var(--r-lg)}
@@ -201,6 +202,15 @@
 .rail-btn span{font-size:10px;font-weight:700;letter-spacing:.03em}
 .rail-btn:active{transform:scale(.94)}
 .rail-btn[aria-pressed=true]{background:var(--accent);color:var(--accent-ink);border-color:transparent}
+.rail-btn{position:relative}
+.rail-badge{position:absolute;top:-5px;right:-5px;min-width:20px;height:20px;padding:0 5px;border-radius:10px;background:var(--sand);color:#1a1405;font-size:13px;line-height:20px;text-align:center}
+.rail-reset{background:var(--ink);color:var(--bg);border-color:transparent}
+:root[data-theme=sun] .rail-reset{background:var(--accent);color:var(--accent-ink)}
+.hint{position:absolute;z-index:4;left:50%;top:52%;transform:translate(-50%,-50%);display:flex;align-items:center;gap:8px;padding:10px 16px;border-radius:999px;
+  background:rgba(12,16,14,.78);color:#fff;font-size:14px;font-weight:650;white-space:nowrap;pointer-events:none;box-shadow:var(--shadow-1);animation:hintPulse 2.4s var(--ease) infinite}
+.hint .ic{width:18px;height:18px;color:var(--accent)}
+@keyframes hintPulse{0%,100%{opacity:.92}50%{opacity:.6}}
+.rf.nomap .rf-row{display:none}
 
 .rf{position:absolute;z-index:4;left:calc(var(--sal) + 10px);bottom:calc(var(--tab-h) + var(--sab) + 92px);min-width:124px;padding:10px 14px 10px;border-radius:var(--r-lg)}
 .rf-row{display:flex;justify-content:space-between;align-items:baseline;gap:12px;line-height:1}
@@ -242,7 +252,7 @@
 .mic-btn .ic{width:26px;height:26px}
 .mic-btn.on{background:var(--bad);color:#fff;animation:pulse 1.3s infinite}
 
-.attr{position:absolute;z-index:3;left:0;right:0;bottom:calc(var(--tab-h) + var(--sab) + 82px);text-align:center;font-size:8.5px;color:rgba(255,255,255,.7);
+.attr{position:absolute;z-index:3;left:0;right:0;bottom:calc(var(--tab-h) + var(--sab) + 4px);text-align:center;font-size:8.5px;color:rgba(255,255,255,.7);
   text-shadow:0 1px 2px rgba(0,0,0,.8);pointer-events:none;letter-spacing:.01em}
 
 .empty{position:absolute;inset:0;z-index:7;display:flex;flex-direction:column;justify-content:flex-end;gap:12px;padding:0 24px calc(var(--tab-h) + var(--sab) + 32px);
@@ -421,7 +431,7 @@
 /* ---------- 7. MOTION ---------- */
 @keyframes sheetIn{from{transform:translateY(100%)}to{transform:none}}
 @keyframes fadeIn{from{opacity:0}to{opacity:1}}
-@keyframes toastIn{from{opacity:0;transform:translate(-50%,-8px)}to{opacity:1;transform:translate(-50%,0)}}
+@keyframes toastIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}
 @keyframes pulse{0%{box-shadow:0 0 0 0 rgba(255,122,89,.5)}100%{box-shadow:0 0 0 14px rgba(255,122,89,0)}}
 @keyframes slideL{from{opacity:.2;transform:translateX(24px)}to{opacity:1;transform:none}}
 @keyframes slideR{from{opacity:.2;transform:translateX(-24px)}to{opacity:1;transform:none}}
@@ -434,8 +444,9 @@
   .rf{bottom:calc(var(--tab-h) + var(--sab) + 84px);padding:8px 10px}.rf-big{font-size:54px}
   .haz{bottom:calc(var(--tab-h) + var(--sab) + 84px)}
   .actionbar{bottom:calc(var(--tab-h) + var(--sab) + 12px)}.score-btn,.mic-btn{height:58px}.mic-btn{width:58px}
-  .attr{bottom:calc(var(--tab-h) + var(--sab) + 72px)}
-  .rail,.nudge{top:calc(var(--sat) + 74px)}
+  .attr{bottom:calc(var(--tab-h) + var(--sab) + 1px)}
+  .rail{top:calc(var(--sat) + 74px)}.nudge{bottom:calc(var(--tab-h) + var(--sab) + 84px)}
+  .toast,.voice{min-height:58px}
   .measure{bottom:calc(var(--tab-h) + var(--sab) + 84px)}
   .chip{min-height:50px}.ss-block{margin-bottom:10px}
 }
--- js/app.js	2026-12-26 20:26:45.950960057 -0800
+++ js/app.js	2026-12-26 20:36:43.239639864 -0800
@@ -119,7 +119,9 @@
   /* keep the hole clear of the floating chrome: top bar above, distance card + action bar below */
   const H=window.innerHeight,hb=$('holebar').getBoundingClientRect(),ab=$('actionbar').getBoundingClientRect();
   const padTop=Math.round((hb.bottom||74)+34),padBottom=Math.round(H-(ab.top||H-150)+16);
-  try{NBMap.mount($('map'),{tileURL:u=>NBStore.tileURL(u),cacheTile:u=>NBStore.cacheTile(u),padTop,padBottom,padSide:18,onMeasure:m=>{measure=m;renderMeasure()}});mapOK=true}
+  try{NBMap.mount($('map'),{tileURL:u=>NBStore.tileURL(u),cacheTile:u=>NBStore.cacheTile(u),padTop,padBottom,padSide:18,onMeasure:m=>{
+      const ko=o=>o?o.kind+o.lat.toFixed(6)+o.lon.toFixed(6):'',moved=ko(m.origin)!==ko(measure&&measure.origin);
+      measure=m;renderMeasure();if(moved&&view==='play'&&course)renderRF()}});mapOK=true}
   catch(e){console.warn('map mount failed',e);$('mapFallback').textContent='Map failed to start.';$('mapFallback').classList.remove('hide')}
 }
 function syncMap(){
@@ -127,8 +129,11 @@
   if(key!==shownKey){shownKey=key;measure=null;try{NBMap.showHole(h)}catch(e){console.warn(e)}$('viewBtn').setAttribute('aria-pressed','false');renderMeasure()}
   try{NBMap.setShots(peek().shots||[])}catch(e){}
 }
-const onHole=()=>{const h=hole();return !!(me&&h&&h.center&&C().yards(me,h.center)<650)};
-const origin=()=>onHole()?me:(hole()||{}).tee;
+/* the map decides where measuring starts (you, the tee, or a dragged marker); the rangefinder and hazards
+   use the same origin so the big number always matches the line on the map */
+const mOrigin=()=>measure&&measure.origin;
+const onHole=()=>{const o=mOrigin();if(o)return o.kind==='me';const h=hole();return !!(!mapOK&&me&&h&&h.center&&C().yards(me,h.center)<650)};
+const origin=()=>mOrigin()||(onHole()?me:(hole()||{}).tee);
 
 function renderPlay(){
   const has=!!(course&&course.holes&&course.holes.length);
@@ -146,45 +151,43 @@
   syncMap();renderRF();renderScoreBtn();
 }
 function renderRF(){
-  const h=hole();if(!h)return;const o=origin(),ok=onHole();
-  const d=p=>o&&p?R(C().yards(o,p)):null;
-  const c=d(h.center)??(ok?null:R(h.yards));
+  const h=hole();if(!h)return;const o=origin(),ok=onHole(),kind=(mOrigin()||{}).kind||(ok?'me':'tee');
+  const d=p=>o&&p?R(C().yards(o,p)):null,noMap=!(h.center||h.front||h.back);
+  const c=noMap?R(h.yards):d(h.center);
+  $('rf').classList.toggle('nomap',noMap);
   $('rfC').textContent=dash(c);$('rfF').textContent=dash(d(h.front));$('rfB').textContent=dash(d(h.back));
   const dot=$('gpsDot');dot.className='dot'+(ok?' ok':me?'':' warn');
-  $('rfNoteTxt').textContent=ok?(me.demo?'Demo position':`GPS ±${Math.max(1,R((me.acc||4)*1.094))} yds`):me?'From tee':gpsErr.length>16?'From tee · no GPS':gpsErr;
+  $('rfNoteTxt').textContent=noMap?'Card length · no map':kind==='me'?(me&&me.demo?'Demo position':`From you · ±${Math.max(1,R(((me&&me.acc)||4)*1.094))}`):
+    kind==='custom'?'From your marker':!me?(gpsErr==='Location off'?'From tee · GPS off':'From tee · no GPS yet'):'From tee · off hole';
+  $('viewBtn').classList.toggle('hide',noMap);
   renderHazards();checkHole();
 }
 function hazList(){const h=hole(),o=origin();if(!h||!o)return[];
   return[...C().hazards(o,h.center,h.bunkers||[],'Bunker'),...C().hazards(o,h.center,h.water||[],'Water')].sort((a,b)=>a.reach-b.reach)}
 const SIDE={left:'Left',right:'Right',center:'Middle'};
 function renderHazards(){
-  const list=hazList(),box=$('hazBox');
-  if(!list.length){box.innerHTML='';return}
-  box.innerHTML=`<div class="haz-h"><span>Hazards</span><span>Reach</span><span>Carry</span></div>`+
-    list.slice(0,3).map(z=>`<div class="haz-row" aria-label="${z.kind} ${z.side}, reach ${z.reach}, carry ${z.carry}"><i class="i-${z.kind.toLowerCase()}"></i><span class="k">${SIDE[z.side]}</span><span class="num">${z.reach}</span><span class="num c">${z.carry}</span></div>`).join('')+
-    (list.length>3?`<div class="haz-more">+${list.length-3} more</div>`:'');
+  const list=hazList();$('hazBtn').classList.toggle('hide',!list.length);$('hazCount').textContent=list.length||'';
 }
-$('hazBox').onclick=()=>{const list=hazList();
+$('hazBtn').onclick=()=>{const list=hazList();
   $('hazSub').textContent=(onHole()?'From where you stand':'From the tee')+' · hole '+cur;
   $('hazList').innerHTML=list.length?`<div class="hl-row hl-head"><span></span><span>Hazard</span><span style="text-align:right">Reach</span><span style="text-align:right">Carry</span></div>`+
     list.map(z=>`<div class="hl-row"><i class="i-${z.kind.toLowerCase()}"></i><span class="k"><b>${z.kind}</b><span>${z.side==='center'?'In line':z.side==='left'?'Left side':'Right side'}</span></span><span class="num">${z.reach}</span><span class="num">${z.carry}</span></div>`).join('')
     :'<p class="haz-empty">No mapped hazards between here and the green.</p>';
   openSheet('hazSheet')};
 function renderMeasure(){
-  const m=measure,box=$('measure');
-  const on=!!(m&&m.mode==='target'&&m.d1!=null);$('vPlay').classList.toggle('measuring',on);
-  if(!on){box.classList.add('hide');return}
-  const k=m.origin&&m.origin.kind;
-  $('msFrom').textContent=k==='me'?'From you':k==='custom'?'From marker':'From tee';
-  $('msD1').textContent=dash(R(m.d1));$('msD2').textContent=dash(R(m.d2));box.classList.remove('hide');
+  const m=measure,on=!!(m&&(m.mode==='target'||(m.origin&&m.origin.kind==='custom')));
+  $('vPlay').classList.toggle('measuring',on);$('resetBtn').classList.toggle('hide',!on);
+  if(on&&!NBStore.pref('hintMeasure',false))NBStore.setPref('hintMeasure',true);
+  $('hint').classList.toggle('hide',on||!!NBStore.pref('hintMeasure',false)||!course||!(m&&m.d0!=null));
 }
-$('msClear').onclick=()=>{if(mapOK)NBMap.resetMeasure();measure=null;renderMeasure()};
+$('resetBtn').onclick=()=>{if(mapOK)NBMap.resetMeasure()};
 $('viewBtn').onclick=()=>{if(!mapOK)return;mapView=mapView==='green'?'hole':'green';NBMap.view(mapView);$('viewBtn').setAttribute('aria-pressed',String(mapView==='green'));
   $('viewBtn').querySelector('span').textContent=mapView==='green'?'Hole':'Green';$('viewBtn').querySelector('use').setAttribute('href',mapView==='green'?'#i-hole':'#i-green')};
 function renderScoreBtn(){
   const h=hole(),s=peek(),b=$('scoreBtn'),badge=$('sbVal');
   if(s.score==null){b.classList.remove('done');badge.className='sb-badge num';badge.innerHTML=ic('plus');
-    $('sbTitle').textContent='Enter score';$('sbSub').textContent=`Hole ${cur} · Par ${h.par??'–'}`;return}
+    const miss=cur>1&&peek(cur-1).score==null&&Object.keys(round.scores[ME]).length>0;
+    $('sbTitle').textContent='Enter score';$('sbSub').textContent=miss?`Hole ${cur-1} has no score yet`:`Hole ${cur} · Par ${h.par??'–'}`;return}
   b.classList.add('done');badge.className='sb-badge num mk '+markCls(s.score,h.par);badge.textContent=s.score;
   $('sbTitle').textContent=C().scoreName(s.score,h.par)||'Score';
   $('sbSub').textContent=[s.putts!=null?s.putts+' putt'+(s.putts===1?'':'s'):null,h.par>3&&s.fw?(s.fw==='hit'?'Fairway':'Missed '+s.fw):null,s.pen?s.pen+' pen':null].filter(Boolean).join(' · ')||'Tap to add putts';
@@ -193,7 +196,11 @@
 function checkHole(){ // suggest the hole whose tee you're standing on
   const nb=$('nudge');if(!course||!me||me.demo){nb.classList.add('hide');return}
   let best=null,bd=1e9;for(const h of course.holes){const d=C().yards(me,h.tee);if(d!=null&&d<bd){bd=d;best=h}}
-  if(best&&best.n!==cur&&bd<35&&!dismissed[best.n]){nb.innerHTML=`On the ${best.n} tee <b>Go to ${best.n}</b>`;nb.onclick=()=>{dismissed[best.n]=1;go(best.n)};nb.classList.remove('hide')}
+  if(best&&best.n!==cur&&bd<35&&!dismissed[best.n]){
+    const sheetOpen=qa('.sheet').some(s=>!s.classList.contains('hide'));
+    if(best.n===cur+1&&peek().score!=null&&!sheetOpen){const from=cur;dismissed[best.n]=1;nb.classList.add('hide');go(best.n);
+      toast(`You're on the ${best.n} tee`,{action:`Back to ${from}`,onAction:()=>go(from)});return}
+    nb.innerHTML=`${ic('loc')}On the ${best.n} tee <b>Go to ${best.n}</b>`;nb.onclick=()=>{dismissed[best.n]=1;go(best.n)};nb.classList.remove('hide')}
   else nb.classList.add('hide');
 }
 $('emptySetup').onclick=()=>{show('setup');setTimeout(()=>$('cq').focus(),50)};
@@ -218,8 +225,9 @@
   $('penVal').textContent=s.pen||0;$('ssPen').classList.toggle('has-val',!!s.pen);
   const sh=s.shots||[],dd=C().shotDistances(sh,h.center);
   $('ssShots').innerHTML=sh.map((x,i)=>`<span class="shot-pill"><i>${i+1}</i>${esc(x.club)}${dd[i]?` <span class="num">${dd[i]}</span>`:''}</span>`).join('');
-  const last=cur>=course.holes.length;$('ssDone').textContent=last?'Finish round':`Hole ${cur+1}`;
-  $('ssDone').innerHTML=last?'Finish round':`Next · Hole ${cur+1} ${ic('chev-r')}`;
+  const last=cur>=course.holes.length,none=s.score==null;
+  $('ssDone').classList.toggle('btn-primary',!none);$('ssDone').classList.toggle('btn-ghost',none);
+  $('ssDone').innerHTML=last?(none?'Close':'Finish round'):`${none?'Skip to':'Save · Hole'} ${none?'hole ':''}${cur+1} ${ic('chev-r')}`;
 }
 $('ssScore').onclick=e=>{const b=e.target.closest('.chip');if(!b)return;const v=+b.dataset.v;
   change(s=>{s.score=s.score===v&&b.dataset.last==='true'?v+1:v})};
@@ -230,7 +238,9 @@
 $('penPlus').onclick=()=>change(s=>{s.pen=Math.min(9,(s.pen||0)+1)});
 $('ssPrev').onclick=()=>go(cur-1);
 $('ssNext').onclick=()=>go(cur+1);
-$('ssDone').onclick=()=>{if(cur>=course.holes.length){closeSheets();finishRound();return}go(cur+1)};
+$('ssDone').onclick=()=>{const n=cur,s=peek(n),h=hole(n);closeSheets();
+  if(n>=course.holes.length){if(s.score!=null)finishRound();return}
+  go(n+1);if(s.score!=null)toast(`Saved hole ${n}: ${s.score} · ${esc(C().scoreName(s.score,h.par)||'')}`,{action:'Edit',onAction:()=>{go(n);renderScoreSheet();openSheet('scoreSheet')}})};
 $('ssMic').onclick=()=>listen();
 
 /* ---------- 7. CLUB / HOLE SHEETS ---------- */
@@ -507,6 +517,7 @@
 function toast(html,o={}){
   const t=$('toast'),a=$('toastAct');$('toastTxt').innerHTML=html;clearTimeout(toastT);
   if(o.action){a.innerHTML=(o.icon?ic(o.icon):'')+esc(o.action);a.classList.remove('hide');a.onclick=()=>{t.classList.add('hide');o.onAction&&o.onAction()}}else a.classList.add('hide');
+  t.onclick=e=>{if(!e.target.closest('.toast-act'))t.classList.add('hide')};  // it sits on the hole bar: one tap clears it
   t.classList.remove('hide');t.style.animation='none';void t.offsetWidth;t.style.animation='';
   toastT=setTimeout(()=>t.classList.add('hide'),o.ms||(o.action?4500:2600));
 }
```
