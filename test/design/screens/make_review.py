import sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from patches import P
SH='/home/claude/nobogeys/test/shots/design/screens/'
INFO={
'S1':('P1','Stats header is invisible (bug) + trend chart unreadable with many rounds',
"`drawTrend` toggles class `empty` on the SVG, which picks up the Play screen's `.empty{position:absolute;inset:0;background:radial-gradient…}` rule: the SVG becomes a full-screen green layer covering the \"Stats\" title on every 0/1-round state (elementFromPoint at y=40 returns `svg#trend`). Also: with 14+ rounds the date labels overprint, the note says \"Lower is better\" while the chart draws better rounds higher, and \"Up 0.0 strokes since your first round\" compares two noisy single rounds. Fix: class `is-empty` (hidden) + a text note, at most ~5 date labels, last-5 vs first-5 average.",
['stats_live_only.png (before: no title)','stats_many_top.png (before: labels collide)','stats_many_top_proto.png (after)']),
'S2':('P1','One real confirm (bottom action sheet) instead of toast-with-button confirms',
"Destructive or paid actions (New round, Download again, Delete course, Delete round) are confirmed with a 4-6 s toast that floats over the scorecard mid-screen. A toast is a notification, not a decision (HIG: use an action sheet/alert). Adds `ask(title, body, okLabel, {danger})` → Promise<boolean>; scrim/Escape = cancel. Used by S3-S8.",
['card_newround_confirm.png (before)','card_finish_partial_proto.png (after)']),
'S3':('P1','Never lose a round: archive before replace, saved round follows edits, new day = new round',
"Verified data-loss paths in current code: (a) opening another course in the library, loading the demo, importing a course file or loading a new course all call `newRound()`/`ensureRound()` which overwrites the single in-progress slot (`NBStore.saveRound`) — an unsaved round with scores is gone; (b) after Finish, editing a hole does NOT reach the saved copy (test: change hole 1 4→3 after Finish → `listRounds()` still says 4); (c) opening the app on a later day silently continues the old round (Ethan's migrated Dec 20 round would collect today's scores). Fix: `finishedCopy(course)` (also stores `sis` stroke indexes for future handicap/skins), `persist()` re-saves if the round is already saved, `archiveRound()` files an unsaved round with ≥1 score under Stats before anything replaces it, and boot starts a fresh round when `round.date !== today()` (old one archived, toast tells him where it went). NOTE for the lead: with this, `run_all.py`'s seeded Dec 20 round is archived on first boot, so `play_migrated`/`card` screenshots show a fresh round.",
['boot_old_round_proto.png','boot_old_round_stats_proto.png','card_after_finish_edit_proto.png']),
'S4':('P1','Finish flow: confirm a partial round; New round never discards; saved state is visible',
"\"Finish round\" with 4 of 18 holes silently saves a 4-hole round (and the summary sheet says \"Round saved\" with no undo). Now: \"Save a 3-hole round? No score yet on holes 4–18\" sheet. New round saves the current round first instead of offering \"Start over anyway?\". After saving, the Card button reads \"Round saved · summary\" (ghost) instead of \"Update saved round\" (edits sync by S3).",
['summary.png (before: 4-hole round saved without asking)','card_finish_partial_proto.png','card_newround_confirm_proto.png']),
'S5':('P1','Rounds list opens the round (mini 18Birdies-style card); delete moves inside behind a confirm',
"Today a saved round can't be opened at all — the only action on a row is a trash can, one mis-tap from deleting it (toast confirm). Stats-over-time needs \"what did I shoot on 7 that day\". Rows become buttons (date first, course second: with one home course the repeated name was noise); tap → sheet with two 9-hole horizontal grids (circles/squares), putts/FW/GIR/penalties, and Delete round (ask). The live round row jumps to the Card.",
['stats_many_bottom.png (before: trash on every row)','round_sheet_proto.png','round_delete_confirm_proto.png']),
'S6':('P2','Stats KPIs that mean something at 0, 1 and many rounds',
"0 rounds: eight dashes and a legend of zeros. 1 round of 4 holes: \"+9 avg to par / 18\" (2 over in 4 holes × 4.5). Live round is averaged in, so KPIs move as he scores. Now: KPIs from saved rounds only; Avg score and Best 18 in strokes (how golfers think) from 18-hole rounds; rates (putts/FW/GIR/penalties) per 18 over all holes; a real empty state that also explains the in-progress round. 3×2 grid fits 375 px.",
['stats_nocourse.png (before)','stats_live_only_proto.png','stats_many_top_proto.png','stats_many_top_proto_se.png']),
'S7':('P2','Card: Done when editing a past hole, pinned Finish/New round, KPI overflow',
"Tapping hole 2 on the Card opens the sheet with \"Next · Hole 3\" as the main button — wrong intent when fixing a past hole (he has to swipe the sheet away). Now it says Done when opened from the Card (prev/next arrows still move between holes). Finish/New round are pinned above the tab bar (were 18 rows down). \"12/18\" overflowed its KPI tile; long values shrink.",
['card_edit_hole2.png (before)','card_edit_hole2_proto.png','card_full_top.png (before: 12/18 clipped)','card_full_bottom_proto.png']),
'S8':('P1','Setup: "Download again" is priced and demoted; search knows what is already on the phone',
"\"Download again\" sits as a full pill next to Export, one tap + a toast away from ~92 paid calls for something he must never redownload. Now a quiet text link (\"Course changed? Download again\") → sheet with the call count and price range (18 holes × 5 calls + 2; $0.001–$0.005/call per GolfKit pricing) in a red button. Search results for a course already saved show \"On this phone · opens free\" + Open (uses the library path, no calls). The search box no longer ships pre-filled with \"Wildhorse Golf Club Davis CA\" (placeholder instead). Remove course also uses `ask` and says it costs a re-download.",
['setup.png (before)','setup_top_proto.png','setup_redownload_confirm_proto.png','setup_results.png']),
'S9':('P2','Errors in plain language, styled as errors',
"Network block, bad key and empty balance surface as raw grey strings (\"Insufficient balance\", \"Network error… set up the proxy\"). Now mapped: offline vs blocked, 401/403 → check key, 402/balance → top up, each saying saved courses still work; rendered in `--bad` with role=alert.",
['setup_err_quota.png (before)','setup_err_quota_proto_se.png','setup_err_network_proto.png','setup_err_badkey_proto.png']),
'S10':('P2','Offline maps: size, cost and done-state',
"\"Save\" never says how big, whether it costs GolfKit money, or whether Wildhorse is already saved (the global \"298 tiles saved\" line doesn't answer it). Now counts this course's tiles in Cache `nb-tiles-v1`: \"About N MB · free (no GolfKit calls) · best on Wi-Fi\" / \"22% saved · about 28 MB left\" / \"All 18 holes … saved\" + button Save/Finish/Saved. FYI map agent: `tileURLsForCourse` returns ~1,450 tiles for Wildhorse (≈36 MB at 25 KB/tile) — may be generous. Better long-term home for the count: `NBStore.tilesCached(urls)`.",
['setup.png (before)','setup_top_proto.png']),
'S11':('P2','Voice help renders one phrase per line with orphan commas (bug)',
"`.cell-main` is `flex-direction:column`, so every `<b>` in the voice help became its own row with a stray comma line between. One CSS line.",
['setup2.png (before)','setup_bottom_proto.png']),
'S12':('P3','Summary/Stats legend: hide zero categories',"\"Eagle+ 0 · Birdie 0 · Double+ 0\" is noise on most rounds.",['summary_full.png (before)','stats_many_top_proto.png']),
'S13':('P3','Setup for a non-technical friend: GolfKit key/address collapsed as "Course data (GolfKit)"',
"\"Key / Address / proxy (worker.js)\" is the scariest block on the page and irrelevant once a course is saved. `<details>` open on first run or when no key, collapsed for Ethan. Order stays: Courses → Offline maps → Add a course → You → Course data → Voice → Data.",
['setup_firstrun.png (before)','setup_bottom_proto.png']),
}
out=['# Screens review: Scorecard · Finish flow · Stats · Setup','',
'Senior designer (screens), 2026-12-26. Judged against 18Birdies + Apple HIG at 390×844 and 375×667.','',
'**How to apply:** every change below is an exact `old → new` string replacement; each `old` occurs exactly once in the current file. All of them are applied, in order, by `python3 /home/claude/nobogeys/test/design/screens/apply.py`, which writes patched copies to `test/design/screens/proto/` (fails loudly if any `old` no longer matches). Prototype verified with `python3 test/design/screens/shots.py proto` (+ `se`): no page errors; saved-round edit sync checked programmatically (hole 1 4→3 after Finish → saved copy = 3; before = 4).',
'S1-S13 are independent except: S3, S4, S5 and S8 call `ask()` from S2; S4 uses `isSaved/finishedCopy/archiveRound` from S3; S5/S6 both edit `renderStats` and must go together with S1. Apply S1→S13 in order.','',
'Screenshots: `'+SH+'` (setup.png, setup2.png, summary.png come from run_all in `/home/claude/nobogeys/test/shots/design/`) — `<name>.png` = current app, `<name>_proto.png` = with patches, `_se` = 375×667.','',
'## What is already good (keep)','- Score marks: circles under par, squares over, double ring/square for eagle/double+ match 18Birdies and read well; single-column 18-row card is more readable on a phone than 18Birdies\' horizontal card.',
'- Score sheet: 7 score chips centered on par with names, putts, FW arrows, penalty stepper; prev/next in the sheet header plus swipe. ≤3 taps holds.',
'- iOS inset-grouped Setup, honest storage line, migration toast.','',
'## Priority list']
cur=None
for id in INFO:
    pr,title,why,shots=INFO[id]
    out+=[f'### {id} · {pr} · {title}','',why,'','Screens: '+', '.join(f'`{s}`' for s in shots),'']
    for i,(pid,f,old,new) in enumerate([p for p in P if p[0]==id]):
        out+=[f'**{f}** — replace:','```'+('js' if f.endswith('.js') else 'css' if f.endswith('.css') else 'html'),old,'```','with:','```'+('js' if f.endswith('.js') else 'css' if f.endswith('.css') else 'html'),new,'```','']
out+=['### S14 · flag (no code) · Things in the current IA that will block the future features','',
'- **Handicap index**: `me.hcp` is a free-text string and rounds store no course rating/slope or tee, so differentials can\'t be computed retroactively. Start saving `rating`/`slope` (GolfKit `get_tee_scorecard`, when a tee is chosen) on the course and copy them onto each finished round now; S3 already copies per-hole stroke index (`sis`) so stroke allocation/skins can be computed later from saved rounds.',
'- **Friends / live multiplayer / 2v2 / skins**: the score sheet, card, summary and stats all read `round.scores[ME]` through `S()`/`peek()` with the constant `ME=\'me\'`. Keep the shape, but route all reads through a `playerId` argument (default `ME`) so a player switcher at the top of the score sheet and extra columns on the card are additive. `\'me\'` is also not globally unique: when friends\' rounds are merged across phones, ids must be stable per person (e.g. `p_<random>` stored in prefs, with `\'me\'` kept as an alias).',
'- **One in-progress slot** (`NBStore.getRound/saveRound`): fine for live play (one shared round id), but S3\'s `archiveRound()` must run before anything replaces it — keep that invariant when multiplayer joins a round by id.',
'- **Stats tab** currently has no player filter; the round sheet (S5) is the natural place for a per-player row later.','']
open('/home/claude/nobogeys/test/design/reviews/screens.md','w').write('\n'.join(out))
print(len('\n'.join(out)))
