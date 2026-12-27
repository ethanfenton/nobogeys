import sys; sys.path.insert(0, '.')
from patches import P
S = '/home/claude/nobogeys/test/shots/design/visual/'
META = {
 'V1': ('P1', 'Stats page is unreadable: `.empty` class collision',
  "app.js toggles class `empty` on the `#trend` SVG when there are <2 rounds. The global `.empty{position:absolute;inset:0;z-index:7;background:gradient}` rule (meant for the Play empty state) then turns the SVG into a full-page overlay: the **Stats title and subtitle disappear under a green smear** and the \"Two rounds…\" hint is never seen. Scope the empty-state rules to `.view-play>.empty` (CSS only; no JS change).",
  ['before_stats.png', 'after_stats.png']),
 'V2': ('P1', 'Numerals must look the same with no signal: drop Google Fonts, system numeric stack',
  "On the course there is often no signal, so Barlow Condensed may never load; the rangefinder, hole number and wordmark then reflow into a different, wider face (and the first load shows a FOUT). The design only stays stable if it is system-only. SF Pro Display (via `-apple-system`) has excellent tabular lining figures; tighter tracking on the three hero numbers gives it the \"instrument\" look. Inter Display is the screenshot proxy for SF here. Also removes a third-party request (privacy, speed).",
  ['before_play.png', 'after_play.png']),
 'V3': ('P1', 'Sunlight theme: CTA vanished into the map, ghost buttons invisible, hazard swatches washed out',
  "In sun mode `--accent` is dark green, so the big **Enter score** button became dark-green-on-green-satellite (lowest contrast element on the screen, and the most important). Keep it lime with black text plus a dark hairline: lime is the highest-luminance contrast against turf in sunlight. `.btn-ghost` (#F0EFE8 on #EEEDE6) was invisible on the empty state (\"Try the demo course\"). Sand #E8D7A2 on white glass is 1.4:1; #C29A45 is 2.6:1, enough for a non-text swatch next to its label. Glass panels get a crisper hairline so white cards separate from bright imagery.",
  ['before_measure_sun.png', 'after_measure_sun.png', 'before_empty_sun.png', 'after_empty_sun.png', 'after_play_sun_se.png']),
 'V5': ('P1', 'Attribution text collides with the rangefinder and hazard panels',
  "The Esri/OSM credit sat at tab+82px, exactly under the panels' bottom edge (tab+92px), so it ran through both cards. Move it into the 14px gap between the score bar and the tab bar: legible, required credit, zero overlap.",
  ['before_play.png', 'after_play.png', 'after_play_se.png']),
 'V4': ('P2', 'One glass recipe for every floating panel',
  "Hairline 0.5px border at 12% white, a 1px top inner highlight, stronger blur/saturation and a slightly lighter fill. Reads as one material (iOS-like) instead of flat dark boxes, and lets more imagery colour through.",
  ['before_play.png', 'after_play.png']),
 'V6': ('P2', 'One micro-label token at 11.5px (was 10–10.5px)',
  "BACK / FRONT / THRU / TARGET / HAZARDS / KPI labels were below Apple's 11pt floor and hard to read outdoors. One `--label` token; KPI labels also get nowrap + ellipsis so \"PENALTIES\" never overflows a 4-up tile on SE.",
  ['before_play.png', 'after_play.png', 'before_card.png', 'after_card.png']),
 'V7': ('P2', 'Dark theme tertiary ink passes AA',
  "`--ink-3` #6C7871 on #131915 3.9:1 (labels, footers, legends). #86928B is 5.5:1 on surface, still clearly tertiary.",
  ['before_setup.png', 'after_setup.png']),
 'V8': ('P2', 'Scorecard: one numeric voice; totals no longer louder than holes',
  "Par/Yds cells were 15px UI font while Out/In totals were 19px numeric bold, so the OUT row shouted. All cells now use the numeric face (17px/500, tabular); totals keep weight 700 but the same size and a shorter row.",
  ['before_card.png', 'after_card.png', 'before_card_sun.png', 'after_card_sun.png']),
 'V9': ('P2', 'Score palette: bogey is not GPS blue',
  "Blue already means \"you / GPS\" on the map. Scoring mix becomes a diverging scale lime → olive → grey → light coral → coral (`--sc-bogey` token, tuned per theme). One-line change in app.js `MIXC`.",
  ['before_stats.png', 'after_stats.png']),
 'V12': ('P2', 'Hazard table columns fit the labels (390 and 375 wide)',
  "With legible labels the header grid (40/38px) was too narrow (\"HAZARDSREACH\" on SE). Header and rows share 46/40px columns; on ≤380px the card is 180px wide with 44/38 columns.",
  ['before_play_se.png', 'after_play_se.png']),
 'V10': ('P3', 'Wordmark: mixed-case system wordmark',
  "The uppercase NOBOGEYS only worked in Barlow Condensed; in SF it reads as a shouty block. \"NoBogeys\" at 800 weight, -0.04em, with Bogeys in accent, is calmer and more Apple.",
  ['before_setup.png', 'after_setup.png', 'after_empty_sun.png']),
 'V11': ('P3', 'Balanced headings',
  "`text-wrap:balance` removes one-word widows (\"tee box\" on the empty state, long sheet subtitles such as \"…Dec 20 · 4 / holes\").",
  ['before_empty_sun.png', 'after_empty_sun.png']),
}
ORDER = ['V1', 'V2', 'V3', 'V5', 'V4', 'V6', 'V7', 'V8', 'V9', 'V12', 'V10', 'V11']
out = ["# NoBogeys: visual system review (senior visual designer)\n",
"Scope: type, colour/contrast (dark + sunlight), spacing, glass, brand. Every diff below was applied to a copy of the app "
"(`test/design/visual/proto/`) by `test/design/visual/patches.py` (each `old` matches the current file exactly once) and screenshotted with "
"`test/design/visual/shoot_visual.py before|after [se]`. Re-run `python3 patches.py` after app edits to check which hunks still apply "
"(it prints `!! patch Vn matches 0 times` for stale ones).\n",
"Screenshots: `/home/claude/nobogeys/test/shots/design/visual/` (`before_*` = current app, `after_*` = proto, `_sun` = sunlight theme, `_se` = 375×667).\n",
"Apply order: top to bottom. Files: `css/app.css` unless marked. No change to map.js/storage.js.\n"]
for i, v in enumerate(ORDER, 1):
    pr, title, why, shots = META[v]
    out.append(f"\n## {i}. [{pr}] {title}  ({v})\n\n{why}\n\nBefore/after: " + ", ".join(f"`{S}{s}`" for s in shots) + "\n")
    for id, f, old, new in P:
        if id != v: continue
        out.append(f"\n`{f}`\n\nold:\n```{'html' if f.endswith('html') else 'js' if f.endswith('js') else 'css'}\n{old.rstrip()}\n```\nnew:\n```{'html' if f.endswith('html') else 'js' if f.endswith('js') else 'css'}\n{new.rstrip() if new.strip() else '(delete these lines)'}\n```\n")
out.append("""
## 13. [P3] Not prototyped (notes for the lead)

- **Hole grid sheet** mixes two cell layouts: played holes show the score mark *instead of* "Par n" (so hole 2 reads "2 / 4", ambiguous). Keep "Par n" on every cell and put the score mark top-right as a small badge (`.hole-grid button{position:relative}` + `.mk{position:absolute;top:6px;right:6px}`), in app.js `nine()`. See `/home/claude/nobogeys/test/shots/design/hole_grid.png`.
- **App icon** (`test/design/make_icon.py`): the lime/white concentric rings read as a generic target or radio icon. Put a small white flag (pin) through the centre dot so it reads as golf at 60px. Keep the near-black field and lime ring.
- **Map distance pills** (map.js, map agent): to match the new glass recipe, use the same fill rgba(10,14,12,.70) with a 0.5px rgba(255,255,255,.12) border. In sunlight mode, use white pills with black numerals, as the panels now are.
- **Fresh install toast**: a brand-new install with no old data still shows "Your data came along, nothing re-downloaded" (`after_empty_sun.png`). Show it only when `migrationReport.migrated && from.length`.
""")
open('/home/claude/nobogeys/test/design/reviews/visual.md', 'w').write('\n'.join(out))
print('ok')
