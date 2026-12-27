"""Visual-system patches. Each = (id, file, old, new). apply() rewrites the proto copy; the review doc is generated from the same list."""
import os, sys, shutil
ROOT = '/home/claude/nobogeys'; PROTO = ROOT + '/test/design/visual/proto'
P = []
def p(id, f, old, new): P.append((id, f, old, new))

# V1 .empty class collision (stats trend svg gets .empty -> full-page overlay hides the Stats header)
p('V1', 'css/app.css',
""".empty{position:absolute;inset:0;z-index:7;""",
""".view-play>.empty{position:absolute;inset:0;z-index:7;""")
p('V1', 'css/app.css',
""":root[data-theme=sun] .empty{background:var(--bg)}
.empty .brand-lockup{margin-bottom:auto;margin-top:calc(var(--sat) + 28px)}""",
""":root[data-theme=sun] .view-play>.empty{background:var(--bg)}
.view-play>.empty .brand-lockup{margin-bottom:auto;margin-top:calc(var(--sat) + 28px)}""")
p('V1', 'css/app.css',
""".empty>*:not(.empty-art){position:relative}""",
""".view-play>.empty>*:not(.empty-art){position:relative}""")

# V2 offline-proof numerals: drop Google Fonts, system SF Pro stack, tuned numerics
p('V2', 'index.html',
"""<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&display=swap" rel="stylesheet">
""", "")
p('V2', 'css/app.css',
"""  --font-num:"Barlow Condensed","SF Pro Display",-apple-system,BlinkMacSystemFont,"Inter Display","Inter","Roboto",sans-serif;""",
"""  --font-num:"SF Pro Display",-apple-system,BlinkMacSystemFont,"Inter Display","Inter","Roboto",system-ui,sans-serif;  /* system only: identical online and with no signal */""")
p('V2', 'css/app.css',
""".num{font-family:var(--font-num);font-variant-numeric:tabular-nums lining-nums;font-weight:700;letter-spacing:-.01em}""",
""".num{font-family:var(--font-num);font-variant-numeric:tabular-nums lining-nums;font-feature-settings:"tnum" 1,"lnum" 1;font-weight:700;letter-spacing:-.02em}
.rf-big,.sum-score,.hb-num{letter-spacing:-.045em}""")

# V3 sunlight: primary CTA stays lime over the map (dark green vanished on green imagery); ghost buttons visible
p('V3', 'css/app.css',
""":root[data-theme=sun] .btn-tonal{color:var(--accent)}""",
""":root[data-theme=sun] .btn-tonal{color:var(--accent)}
:root[data-theme=sun] .score-btn:not(.done){background:#D4F84A;color:#0B1006;box-shadow:0 0 0 1.5px rgba(0,0,0,.55),0 8px 24px rgba(0,0,0,.35)}
:root[data-theme=sun] .btn-ghost{background:#fff;box-shadow:inset 0 0 0 1.5px var(--line-2)}
:root[data-theme=sun] .glass{box-shadow:0 0 0 1px rgba(0,0,0,.18),0 8px 24px rgba(0,0,0,.30)}""")
p('V3', 'css/app.css',
"""  --glass-ink:#050806; --glass-ink-2:#38423C;""",
"""  --glass-ink:#050806; --glass-ink-2:#38423C;
  --sand:#C29A45; --water:#1E78C8;   /* swatches readable on white glass */""")

# V4 glass system: one recipe (fill, hairline, top highlight, ambient shadow) for every floating panel
p('V4', 'css/app.css',
"""  --glass:rgba(12,16,14,.74);
  --glass-line:rgba(255,255,255,.09);""",
"""  --glass:rgba(10,14,12,.70);
  --glass-line:rgba(255,255,255,.12);
  --glass-hi:inset 0 1px 0 rgba(255,255,255,.07);""")
p('V4', 'css/app.css',
""".glass{background:var(--glass);border:1px solid var(--glass-line);color:var(--glass-ink);box-shadow:var(--shadow-1);
  -webkit-backdrop-filter:blur(18px) saturate(1.5);backdrop-filter:blur(18px) saturate(1.5)}""",
""".glass{background:var(--glass);border:.5px solid var(--glass-line);color:var(--glass-ink);box-shadow:var(--glass-hi,0 0 0 transparent),var(--shadow-1);
  -webkit-backdrop-filter:blur(22px) saturate(1.8);backdrop-filter:blur(22px) saturate(1.8)}""")

# V5 attribution no longer collides with the rangefinder/hazard panels: tuck it between action bar and tab bar
p('V5', 'css/app.css',
""".attr{position:absolute;z-index:3;left:0;right:0;bottom:calc(var(--tab-h) + var(--sab) + 82px);text-align:center;font-size:8.5px;color:rgba(255,255,255,.7);""",
""".attr{position:absolute;z-index:3;left:0;right:0;bottom:calc(var(--tab-h) + var(--sab) + 3px);text-align:center;font-size:8.5px;line-height:12px;color:rgba(255,255,255,.62);""")
p('V5', 'css/app.css',
"""  .attr{bottom:calc(var(--tab-h) + var(--sab) + 72px)}""",
"""  .attr{bottom:calc(var(--tab-h) + var(--sab) + 0px)}""")

# V6 label type token: 10-10.5px all-caps micro labels -> 11.5px (Apple floor 11pt; outdoor legibility)
p('V6', 'css/app.css',
"""  --tab-h:56px;""",
"""  --tab-h:56px;
  --label:700 11.5px/1 var(--font-ui);  /* the one all-caps micro label */""")
for sel in [""".rf-lab{font-size:10.5px;font-weight:700;letter-spacing:.07em;""",
            """.ms-title{display:flex;align-items:center;gap:6px;font-size:10.5px;font-weight:700;letter-spacing:.07em;""",
            """.hb-thru{font-size:10.5px;font-weight:700;letter-spacing:.07em;"""]:
    new = sel.replace('font-size:10.5px;font-weight:700;letter-spacing:.07em;', 'font:var(--label);letter-spacing:.06em;')
    p('V6', 'css/app.css', sel, new)
p('V6', 'css/app.css',
""".haz-h{display:grid;grid-template-columns:1fr 40px 38px;gap:6px;font-size:10px;font-weight:700;letter-spacing:.06em;""",
""".haz-h{display:grid;grid-template-columns:1fr 40px 38px;gap:6px;font:var(--label);letter-spacing:.05em;""")
p('V6', 'css/app.css',
""".kpi span:last-child{display:block;margin-top:5px;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--ink-3)}""",
""".kpi span:last-child{display:block;margin-top:6px;font:var(--label);letter-spacing:.03em;text-transform:uppercase;color:var(--ink-3);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}""")

# V7 dark tertiary ink passes 4.5:1 on panels (was 3.9:1)
p('V7', 'css/app.css',
"""  --ink-3:#6C7871;""",
"""  --ink-3:#86928B;""")

# V8 scorecard: one numeric voice, totals row no longer louder than the holes
p('V8', 'css/app.css',
""".sc td{height:48px;text-align:center;border-top:1px solid var(--line);font-variant-numeric:tabular-nums;font-size:15px;color:var(--ink-2)}""",
""".sc td{height:46px;text-align:center;border-top:1px solid var(--line);font-family:var(--font-num);font-variant-numeric:tabular-nums;font-size:17px;font-weight:500;color:var(--ink-2)}""")
p('V8', 'css/app.css',
""".sc tr.tot td{background:var(--surface-2);font-weight:700;color:var(--ink);font-family:var(--font-num);font-size:19px}""",
""".sc tr.tot td{background:var(--surface-2);font-weight:700;color:var(--ink);font-family:var(--font-num);font-size:17px;height:40px}""")

# V9 score palette: bogey no longer GPS-blue; diverging lime -> grey -> coral
p('V9', 'css/app.css',
"""  --sand:#E8D7A2; --water:#5AA9E6;""",
"""  --sand:#E8D7A2; --water:#5AA9E6;
  --sc-bogey:#F0B4A0;   /* bogey in charts: light coral, between par grey and double coral */""")
p('V9', 'css/app.css',
"""  --info:#0060DF; --bad:#C2360F;""",
"""  --info:#0060DF; --bad:#C2360F; --sc-bogey:#E7957A;""")
p('V9', 'js/app.js',
"""bogey:['var(--info)','Bogey']""",
"""bogey:['var(--sc-bogey)','Bogey']""")

# V10 wordmark: mixed-case system wordmark (the uppercase look depended on Barlow Condensed)
p('V10', 'css/app.css',
""".wordmark{font-family:var(--font-num);font-size:30px;font-weight:600;letter-spacing:.01em;line-height:1;text-transform:uppercase}
.wordmark b{font-weight:700;color:var(--accent)}
.brand-lockup.sm .wordmark{font-size:24px}""",
""".wordmark{font-family:var(--font-num);font-size:30px;font-weight:800;letter-spacing:-.04em;line-height:1}
.wordmark b{font-weight:800;color:var(--accent)}
.brand-lockup.sm .wordmark{font-size:25px}""")

# V11 balanced headings (no one-word widows like "tee box")
p('V11', 'css/app.css',
""".empty-title{font-size:34px;line-height:1.08;letter-spacing:-.025em;margin:0;font-weight:750}""",
""".empty-title{font-size:34px;line-height:1.08;letter-spacing:-.025em;margin:0;font-weight:750;text-wrap:balance}
.page-title,.sheet-title,.sheet-sub,.empty-copy{text-wrap:balance}""")

# V12 hazard table columns fit the 11.5px labels (header and rows share one grid)
p('V12', 'css/app.css',
""".haz-h span+span{text-align:right}""",
""".haz-h span+span{text-align:right}
.haz-h{grid-template-columns:1fr 46px 40px;letter-spacing:.03em}
.haz-row{grid-template-columns:10px 1fr 46px 40px}""")
p('V12', 'css/app.css',
"""@media (max-width:380px){.haz{width:170px}""",
"""@media (max-width:380px){.haz{width:180px}.haz-h{font-size:10.5px;letter-spacing:.02em;grid-template-columns:1fr 44px 38px}.haz-row{grid-template-columns:10px 1fr 44px 38px}""")

def apply():
    for f in ('index.html',): shutil.copy(f'{ROOT}/{f}', f'{PROTO}/{f}')
    shutil.copytree(f'{ROOT}/css', f'{PROTO}/css', dirs_exist_ok=True); shutil.copytree(f'{ROOT}/js', f'{PROTO}/js', dirs_exist_ok=True)
    for id, f, old, new in P:
        path = f'{PROTO}/{f}'; s = open(path).read()
        n = s.count(old)
        if n != 1: print('!! patch', id, 'matches', n, 'times:', old[:70]); continue
        open(path, 'w').write(s.replace(old, new))
    print('applied', len(P), 'hunks')
if __name__ == '__main__': apply()
