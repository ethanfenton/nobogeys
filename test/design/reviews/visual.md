# NoBogeys: visual system review (senior visual designer)

Scope: type, colour/contrast (dark + sunlight), spacing, glass, brand. Every diff below was applied to a copy of the app (`test/design/visual/proto/`) by `test/design/visual/patches.py` (each `old` matches the current file exactly once) and screenshotted with `test/design/visual/shoot_visual.py before|after [se]`. Re-run `python3 patches.py` after app edits to check which hunks still apply (it prints `!! patch Vn matches 0 times` for stale ones).

Screenshots: `/home/claude/nobogeys/test/shots/design/visual/` (`before_*` = current app, `after_*` = proto, `_sun` = sunlight theme, `_se` = 375×667).

Apply order: top to bottom. Files: `css/app.css` unless marked. No change to map.js/storage.js.


## 1. [P1] Stats page is unreadable: `.empty` class collision  (V1)

app.js toggles class `empty` on the `#trend` SVG when there are <2 rounds. The global `.empty{position:absolute;inset:0;z-index:7;background:gradient}` rule (meant for the Play empty state) then turns the SVG into a full-page overlay: the **Stats title and subtitle disappear under a green smear** and the "Two rounds…" hint is never seen. Scope the empty-state rules to `.view-play>.empty` (CSS only; no JS change).

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_stats.png`, `/home/claude/nobogeys/test/shots/design/visual/after_stats.png`


`css/app.css`

old:
```css
.empty{position:absolute;inset:0;z-index:7;
```
new:
```css
.view-play>.empty{position:absolute;inset:0;z-index:7;
```


`css/app.css`

old:
```css
:root[data-theme=sun] .empty{background:var(--bg)}
.empty .brand-lockup{margin-bottom:auto;margin-top:calc(var(--sat) + 28px)}
```
new:
```css
:root[data-theme=sun] .view-play>.empty{background:var(--bg)}
.view-play>.empty .brand-lockup{margin-bottom:auto;margin-top:calc(var(--sat) + 28px)}
```


`css/app.css`

old:
```css
.empty>*:not(.empty-art){position:relative}
```
new:
```css
.view-play>.empty>*:not(.empty-art){position:relative}
```


## 2. [P1] Numerals must look the same with no signal: drop Google Fonts, system numeric stack  (V2)

On the course there is often no signal, so Barlow Condensed may never load; the rangefinder, hole number and wordmark then reflow into a different, wider face (and the first load shows a FOUT). The design only stays stable if it is system-only. SF Pro Display (via `-apple-system`) has excellent tabular lining figures; tighter tracking on the three hero numbers gives it the "instrument" look. Inter Display is the screenshot proxy for SF here. Also removes a third-party request (privacy, speed).

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_play.png`, `/home/claude/nobogeys/test/shots/design/visual/after_play.png`


`index.html`

old:
```html
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&display=swap" rel="stylesheet">
```
new:
```html
(delete these lines)
```


`css/app.css`

old:
```css
  --font-num:"Barlow Condensed","SF Pro Display",-apple-system,BlinkMacSystemFont,"Inter Display","Inter","Roboto",sans-serif;
```
new:
```css
  --font-num:"SF Pro Display",-apple-system,BlinkMacSystemFont,"Inter Display","Inter","Roboto",system-ui,sans-serif;  /* system only: identical online and with no signal */
```


`css/app.css`

old:
```css
.num{font-family:var(--font-num);font-variant-numeric:tabular-nums lining-nums;font-weight:700;letter-spacing:-.01em}
```
new:
```css
.num{font-family:var(--font-num);font-variant-numeric:tabular-nums lining-nums;font-feature-settings:"tnum" 1,"lnum" 1;font-weight:700;letter-spacing:-.02em}
.rf-big,.sum-score,.hb-num{letter-spacing:-.045em}
```


## 3. [P1] Sunlight theme: CTA vanished into the map, ghost buttons invisible, hazard swatches washed out  (V3)

In sun mode `--accent` is dark green, so the big **Enter score** button became dark-green-on-green-satellite (lowest contrast element on the screen, and the most important). Keep it lime with black text plus a dark hairline: lime is the highest-luminance contrast against turf in sunlight. `.btn-ghost` (#F0EFE8 on #EEEDE6) was invisible on the empty state ("Try the demo course"). Sand #E8D7A2 on white glass is 1.4:1; #C29A45 is 2.6:1, enough for a non-text swatch next to its label. Glass panels get a crisper hairline so white cards separate from bright imagery.

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_measure_sun.png`, `/home/claude/nobogeys/test/shots/design/visual/after_measure_sun.png`, `/home/claude/nobogeys/test/shots/design/visual/before_empty_sun.png`, `/home/claude/nobogeys/test/shots/design/visual/after_empty_sun.png`, `/home/claude/nobogeys/test/shots/design/visual/after_play_sun_se.png`


`css/app.css`

old:
```css
:root[data-theme=sun] .btn-tonal{color:var(--accent)}
```
new:
```css
:root[data-theme=sun] .btn-tonal{color:var(--accent)}
:root[data-theme=sun] .score-btn:not(.done){background:#D4F84A;color:#0B1006;box-shadow:0 0 0 1.5px rgba(0,0,0,.55),0 8px 24px rgba(0,0,0,.35)}
:root[data-theme=sun] .btn-ghost{background:#fff;box-shadow:inset 0 0 0 1.5px var(--line-2)}
:root[data-theme=sun] .glass{box-shadow:0 0 0 1px rgba(0,0,0,.18),0 8px 24px rgba(0,0,0,.30)}
```


`css/app.css`

old:
```css
  --glass-ink:#050806; --glass-ink-2:#38423C;
```
new:
```css
  --glass-ink:#050806; --glass-ink-2:#38423C;
  --sand:#C29A45; --water:#1E78C8;   /* swatches readable on white glass */
```


## 4. [P1] Attribution text collides with the rangefinder and hazard panels  (V5)

The Esri/OSM credit sat at tab+82px, exactly under the panels' bottom edge (tab+92px), so it ran through both cards. Move it into the 14px gap between the score bar and the tab bar: legible, required credit, zero overlap.

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_play.png`, `/home/claude/nobogeys/test/shots/design/visual/after_play.png`, `/home/claude/nobogeys/test/shots/design/visual/after_play_se.png`


`css/app.css`

old:
```css
.attr{position:absolute;z-index:3;left:0;right:0;bottom:calc(var(--tab-h) + var(--sab) + 82px);text-align:center;font-size:8.5px;color:rgba(255,255,255,.7);
```
new:
```css
.attr{position:absolute;z-index:3;left:0;right:0;bottom:calc(var(--tab-h) + var(--sab) + 3px);text-align:center;font-size:8.5px;line-height:12px;color:rgba(255,255,255,.62);
```


`css/app.css`

old:
```css
  .attr{bottom:calc(var(--tab-h) + var(--sab) + 72px)}
```
new:
```css
  .attr{bottom:calc(var(--tab-h) + var(--sab) + 0px)}
```


## 5. [P2] One glass recipe for every floating panel  (V4)

Hairline 0.5px border at 12% white, a 1px top inner highlight, stronger blur/saturation and a slightly lighter fill. Reads as one material (iOS-like) instead of flat dark boxes, and lets more imagery colour through.

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_play.png`, `/home/claude/nobogeys/test/shots/design/visual/after_play.png`


`css/app.css`

old:
```css
  --glass:rgba(12,16,14,.74);
  --glass-line:rgba(255,255,255,.09);
```
new:
```css
  --glass:rgba(10,14,12,.70);
  --glass-line:rgba(255,255,255,.12);
  --glass-hi:inset 0 1px 0 rgba(255,255,255,.07);
```


`css/app.css`

old:
```css
.glass{background:var(--glass);border:1px solid var(--glass-line);color:var(--glass-ink);box-shadow:var(--shadow-1);
  -webkit-backdrop-filter:blur(18px) saturate(1.5);backdrop-filter:blur(18px) saturate(1.5)}
```
new:
```css
.glass{background:var(--glass);border:.5px solid var(--glass-line);color:var(--glass-ink);box-shadow:var(--glass-hi,0 0 0 transparent),var(--shadow-1);
  -webkit-backdrop-filter:blur(22px) saturate(1.8);backdrop-filter:blur(22px) saturate(1.8)}
```


## 6. [P2] One micro-label token at 11.5px (was 10–10.5px)  (V6)

BACK / FRONT / THRU / TARGET / HAZARDS / KPI labels were below Apple's 11pt floor and hard to read outdoors. One `--label` token; KPI labels also get nowrap + ellipsis so "PENALTIES" never overflows a 4-up tile on SE.

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_play.png`, `/home/claude/nobogeys/test/shots/design/visual/after_play.png`, `/home/claude/nobogeys/test/shots/design/visual/before_card.png`, `/home/claude/nobogeys/test/shots/design/visual/after_card.png`


`css/app.css`

old:
```css
  --tab-h:56px;
```
new:
```css
  --tab-h:56px;
  --label:700 11.5px/1 var(--font-ui);  /* the one all-caps micro label */
```


`css/app.css`

old:
```css
.rf-lab{font-size:10.5px;font-weight:700;letter-spacing:.07em;
```
new:
```css
.rf-lab{font:var(--label);letter-spacing:.06em;
```


`css/app.css`

old:
```css
.ms-title{display:flex;align-items:center;gap:6px;font-size:10.5px;font-weight:700;letter-spacing:.07em;
```
new:
```css
.ms-title{display:flex;align-items:center;gap:6px;font:var(--label);letter-spacing:.06em;
```


`css/app.css`

old:
```css
.hb-thru{font-size:10.5px;font-weight:700;letter-spacing:.07em;
```
new:
```css
.hb-thru{font:var(--label);letter-spacing:.06em;
```


`css/app.css`

old:
```css
.haz-h{display:grid;grid-template-columns:1fr 40px 38px;gap:6px;font-size:10px;font-weight:700;letter-spacing:.06em;
```
new:
```css
.haz-h{display:grid;grid-template-columns:1fr 40px 38px;gap:6px;font:var(--label);letter-spacing:.05em;
```


`css/app.css`

old:
```css
.kpi span:last-child{display:block;margin-top:5px;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3)}
```
new:
```css
.kpi span:last-child{display:block;margin-top:6px;font:var(--label);letter-spacing:.03em;text-transform:uppercase;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
```


## 7. [P2] Dark theme tertiary ink passes AA  (V7)

`--ink-3` #6C7871 on #131915 3.9:1 (labels, footers, legends). #86928B is 5.5:1 on surface, still clearly tertiary.

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_setup.png`, `/home/claude/nobogeys/test/shots/design/visual/after_setup.png`


`css/app.css`

old:
```css
  --ink-3:#6C7871;
```
new:
```css
  --ink-3:#86928B;
```


## 8. [P2] Scorecard: one numeric voice; totals no longer louder than holes  (V8)

Par/Yds cells were 15px UI font while Out/In totals were 19px numeric bold, so the OUT row shouted. All cells now use the numeric face (17px/500, tabular); totals keep weight 700 but the same size and a shorter row.

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_card.png`, `/home/claude/nobogeys/test/shots/design/visual/after_card.png`, `/home/claude/nobogeys/test/shots/design/visual/before_card_sun.png`, `/home/claude/nobogeys/test/shots/design/visual/after_card_sun.png`


`css/app.css`

old:
```css
.sc td{height:48px;text-align:center;border-top:1px solid var(--line);font-variant-numeric:tabular-nums;font-size:15px;color:var(--ink-2)}
```
new:
```css
.sc td{height:46px;text-align:center;border-top:1px solid var(--line);font-family:var(--font-num);font-variant-numeric:tabular-nums;font-size:17px;font-weight:500;color:var(--ink-2)}
```


`css/app.css`

old:
```css
.sc tr.tot td{background:var(--surface-2);font-weight:700;color:var(--ink);font-family:var(--font-num);font-size:19px}
```
new:
```css
.sc tr.tot td{background:var(--surface-2);font-weight:700;color:var(--ink);font-family:var(--font-num);font-size:17px;height:40px}
```


## 9. [P2] Score palette: bogey is not GPS blue  (V9)

Blue already means "you / GPS" on the map. Scoring mix becomes a diverging scale lime → olive → grey → light coral → coral (`--sc-bogey` token, tuned per theme). One-line change in app.js `MIXC`.

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_stats.png`, `/home/claude/nobogeys/test/shots/design/visual/after_stats.png`


`css/app.css`

old:
```css
  --sand:#E8D7A2; --water:#5AA9E6;
```
new:
```css
  --sand:#E8D7A2; --water:#5AA9E6;
  --sc-bogey:#F0B4A0;   /* bogey in charts: light coral, between par grey and double coral */
```


`css/app.css`

old:
```css
  --info:#0060DF; --bad:#C2360F;
```
new:
```css
  --info:#0060DF; --bad:#C2360F; --sc-bogey:#E7957A;
```


`js/app.js`

old:
```js
bogey:['var(--info)','Bogey']
```
new:
```js
bogey:['var(--sc-bogey)','Bogey']
```


## 10. [P2] Hazard table columns fit the labels (390 and 375 wide)  (V12)

With legible labels the header grid (40/38px) was too narrow ("HAZARDSREACH" on SE). Header and rows share 46/40px columns; on ≤380px the card is 180px wide with 44/38 columns.

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_play_se.png`, `/home/claude/nobogeys/test/shots/design/visual/after_play_se.png`


`css/app.css`

old:
```css
.haz-h span+span{text-align:right}
```
new:
```css
.haz-h span+span{text-align:right}
.haz-h{grid-template-columns:1fr 46px 40px;letter-spacing:.03em}
.haz-row{grid-template-columns:10px 1fr 46px 40px}
```


`css/app.css`

old:
```css
@media (max-width:380px){.haz{width:170px}
```
new:
```css
@media (max-width:380px){.haz{width:180px}.haz-h{font-size:10.5px;letter-spacing:.02em;grid-template-columns:1fr 44px 38px}.haz-row{grid-template-columns:10px 1fr 44px 38px}
```


## 11. [P3] Wordmark: mixed-case system wordmark  (V10)

The uppercase NOBOGEYS only worked in Barlow Condensed; in SF it reads as a shouty block. "NoBogeys" at 800 weight, -0.04em, with Bogeys in accent, is calmer and more Apple.

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_setup.png`, `/home/claude/nobogeys/test/shots/design/visual/after_setup.png`, `/home/claude/nobogeys/test/shots/design/visual/after_empty_sun.png`


`css/app.css`

old:
```css
.wordmark{font-family:var(--font-num);font-size:30px;font-weight:600;letter-spacing:.01em;line-height:1;text-transform:uppercase}
.wordmark b{font-weight:700;color:var(--accent)}
.brand-lockup.sm .wordmark{font-size:24px}
```
new:
```css
.wordmark{font-family:var(--font-num);font-size:30px;font-weight:800;letter-spacing:-.04em;line-height:1}
.wordmark b{font-weight:800;color:var(--accent)}
.brand-lockup.sm .wordmark{font-size:25px}
```


## 12. [P3] Balanced headings  (V11)

`text-wrap:balance` removes one-word widows ("tee box" on the empty state, long sheet subtitles such as "…Dec 20 · 4 / holes").

Before/after: `/home/claude/nobogeys/test/shots/design/visual/before_empty_sun.png`, `/home/claude/nobogeys/test/shots/design/visual/after_empty_sun.png`


`css/app.css`

old:
```css
.empty-title{font-size:34px;line-height:1.08;letter-spacing:-.025em;margin:0;font-weight:750}
```
new:
```css
.empty-title{font-size:34px;line-height:1.08;letter-spacing:-.025em;margin:0;font-weight:750;text-wrap:balance}
.page-title,.sheet-title,.sheet-sub,.empty-copy{text-wrap:balance}
```


## 13. [P3] Not prototyped (notes for the lead)

- **Hole grid sheet** mixes two cell layouts: played holes show the score mark *instead of* "Par n" (so hole 2 reads "2 / 4", ambiguous). Keep "Par n" on every cell and put the score mark top-right as a small badge (`.hole-grid button{position:relative}` + `.mk{position:absolute;top:6px;right:6px}`), in app.js `nine()`. See `/home/claude/nobogeys/test/shots/design/hole_grid.png`.
- **App icon** (`test/design/make_icon.py`): the lime/white concentric rings read as a generic target or radio icon. Put a small white flag (pin) through the centre dot so it reads as golf at 60px. Keep the near-black field and lime ring.
- **Map distance pills** (map.js, map agent): to match the new glass recipe, use the same fill rgba(10,14,12,.70) with a 0.5px rgba(255,255,255,.12) border. In sunlight mode, use white pills with black numerals, as the panels now are.
- **Fresh install toast**: a brand-new install with no old data still shows "Your data came along, nothing re-downloaded" (`after_empty_sun.png`). Show it only when `migrationReport.migrated && from.length`.
