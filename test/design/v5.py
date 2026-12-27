"""v5: discard round (cancel / confirm / reload), penalty-drop chain, fairway derivation, score suggestion, tee sets (mock GolfKit), move tee."""
import asyncio, sys, json
sys.path.insert(0, '/home/claude/nobogeys/test'); sys.path.insert(0, '/home/claude/nobogeys/test/design')
from harness import open_app, gps_for, COURSE
from shoot import stubify, safearea
OUT = '/home/claude/nobogeys/test/shots/design/v5'
def ok(c, m): print(('PASS ' if c else 'FAIL ') + m); return c
GK_CALLS = []
async def gk_mock(route):
    req = route.request; tool = req.url.rsplit('/', 1)[1]; body = json.loads(req.post_data or '{}'); GK_CALLS.append(tool); data = None
    if tool == 'list_tees': data = {'tees': [{'name': 'Blue'}, {'name': 'White'}]}
    elif tool == 'get_tee_scorecard':
        add = 20 if body.get('tee') == 'Blue' else -15
        data = {'holes': [{'number': h['n'], 'par': h['par'], 'yards': h['yards'] + add, 'handicap': h['si']} for h in COURSE['holes']]}
    elif tool == 'get_tee_boxes':
        h = COURSE['holes'][body['hole'] - 1]; t = h['tee']; d = 0.0004
        data = {'boxes': [{'tees': ['White'], 'geometry': {'type': 'Polygon', 'coordinates': [[[t['lon'] + d, t['lat'] + d], [t['lon'] + d + .0001, t['lat'] + d], [t['lon'] + d + .0001, t['lat'] + d + .0001], [t['lon'] + d, t['lat'] + d + .0001]]]}},
                          {'tees': ['Blue'], 'center': {'lat': t['lat'], 'lon': t['lon']}}]}
    await route.fulfill(status=200, body=json.dumps({'data': data}), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})

async def main():
    res = []
    async with open_app(seed_old=True, gps=('hole', 5, 2)) as (page, _, errors):
        await page.route('**/v1/tools/*', gk_mock)
        await stubify(page); await safearea(page)
        await page.evaluate("NBApp.go(5)"); await page.wait_for_timeout(400)
        if await page.locator('#toast').is_visible(): await page.click('#toastTxt')
        st = lambda n=5: page.evaluate(f"JSON.parse(JSON.stringify(NBApp.state.round.scores.me['{n}']||{{}}))")
        # tee shot, walk, penalty, drop, next shot
        # walk to where the tee shot went in, track it there, then take a penalty drop a few yards away
        la, lo = gps_for(('hole', 5, 200)); await page.context.set_geolocation({'latitude': la + .0006, 'longitude': lo, 'accuracy': 4}); await page.wait_for_timeout(1000)
        await page.click('#trackBtn'); await page.click('#trGrid button.is-sug'); await page.click('#trSave'); await page.wait_for_timeout(200)
        await page.context.set_geolocation({'latitude': la + .0003, 'longitude': lo, 'accuracy': 4}); await page.wait_for_timeout(1000)
        await page.click('#scoreBtn'); await page.click('#penBtn'); await page.wait_for_timeout(100)
        await page.screenshot(path=f'{OUT}/penalty_choices.png')
        await page.click('#penChoices [data-k=hazard]'); await page.wait_for_timeout(300)
        s = await st(); res.append(ok(s['shots'][0]['ctx'].get('penalty') == 'hazard' and s['shots'][1]['type'] == 'penalty' and s['shots'][1]['pos'], 'penalty marks tee shot; drop spot recorded'))
        await page.evaluate("NBApp.closeSheets()")
        la, lo = gps_for(('hole', 5, 320)); await page.context.set_geolocation({'latitude': la, 'longitude': lo, 'accuracy': 4}); await page.wait_for_timeout(1000)
        await page.click('#trackBtn'); sub = await page.text_content('#trSub'); res.append(ok(sub == 'From your drop', f'next shot starts at the drop: {sub}'))
        await page.click('#trGrid button >> nth=0'); await page.click('#trSave'); await page.wait_for_timeout(200)
        s = await st(); res.append(ok(s['shots'][2]['pos'] == {**s['shots'][1]['pos'], 'acc': None}, 'shot after the drop starts at the drop'))
        await page.click('#scoreBtn'); await page.wait_for_timeout(200)
        v = await page.text_content('#scVal'); res.append(ok(v.strip() == '3', f'suggested score = 2 shots + 1 penalty (putts not yet): {v}'))
        await page.click('#ptPlus'); v = await page.text_content('#scVal'); res.append(ok(v.strip() == '5', f'suggestion adds 2 putts: {v}'))
        await page.screenshot(path=f'{OUT}/hole_panel_pen.png')
        await page.click('#ssDone'); s = await st(5); res.append(ok(s['score'] == 5 and s['pen'] == 1, f"saved suggested score with penalty: {s['score']} pen {s['pen']}"))
        # fairway derivation on hole 6: tee shot, walk down the line, next shot
        await page.evaluate("NBApp.go(6)"); la, lo = gps_for(('hole', 6, 1)); await page.context.set_geolocation({'latitude': la, 'longitude': lo, 'accuracy': 4}); await page.wait_for_timeout(900)
        la, lo = gps_for(('hole', 6, 230)); await page.context.set_geolocation({'latitude': la, 'longitude': lo, 'accuracy': 4}); await page.wait_for_timeout(900)
        await page.click('#trackBtn'); await page.click('#trGrid button >> nth=0'); await page.click('#trSave'); await page.wait_for_timeout(200)
        s = await st(6); res.append(ok(s.get('fw') in ('hit', 'left', 'right'), f"fairway derived from tracked tee shot: {s.get('fw')}"))
        # tees: pick White (mock GolfKit), yards change
        await page.evaluate("NBApp.go(4)"); await page.evaluate("document.getElementById('apiKey').value='gk_test'")
        await page.click('#scoreBtn'); await page.click('#teePickBtn'); await page.wait_for_selector('#teeList [data-tee=White]')
        await page.screenshot(path=f'{OUT}/tee_sheet.png')
        await page.click('#teeList [data-tee=White]'); await page.wait_for_timeout(1500)
        sub = await page.evaluate("(()=>{NBApp.openSheet('scoreSheet');return ''})()")
        await page.click('#scoreBtn'); await page.wait_for_timeout(200)
        t = await page.text_content('#ssSub'); res.append(ok('515 yds' in t, f'White tees yards: {t}'))
        lab = await page.text_content('#teeLab'); res.append(ok('White' in lab, f'tee label: {lab}'))
        n1 = len(GK_CALLS)
        await page.click('#teePickBtn'); await page.wait_for_selector('#teeList [data-tee=Blue]'); await page.click('#teeList [data-tee=Blue]'); await page.wait_for_timeout(1500)
        await page.click('#scoreBtn'); t = await page.text_content('#ssSub'); res.append(ok('550 yds' in t, f'Blue tees yards: {t}'))
        await page.click('#teePickBtn'); await page.wait_for_selector('#teeList [data-tee=White]'); n2 = len(GK_CALLS)
        await page.click('#teeList [data-tee=White]'); await page.wait_for_timeout(600)
        res.append(ok(len(GK_CALLS) == n2, f'switching back to a saved tee set makes no calls ({len(GK_CALLS)-n2})'))
        # move tee via map tap (round only)
        await page.click('#scoreBtn'); await page.click('#teeMoveBtn'); await page.wait_for_timeout(200); await page.screenshot(path=f'{OUT}/move_tee.png')
        await page.click('#mtTap'); await page.wait_for_timeout(200); await page.screenshot(path=f'{OUT}/move_tee_banner.png')
        await page.mouse.click(195, 600); await page.wait_for_timeout(500)
        ov = await page.evaluate("NBApp.state.round.teeOverrides"); res.append(ok(bool(ov and ov.get('4')), f'tee moved for the round: {bool(ov)}'))
        await page.click('#scoreBtn'); moved = await page.is_visible('#teeMoved'); res.append(ok(moved, '"Tee moved" chip'))
        # keep for course: via my location
        await page.evaluate("NBApp.closeSheets()"); await page.evaluate("NBApp.go(4)"); la, lo = gps_for(('hole', 4, 3)); await page.context.set_geolocation({'latitude': la, 'longitude': lo, 'accuracy': 4}); await page.wait_for_timeout(900)
        await page.click('#scoreBtn'); await page.click('#teeMoveBtn'); await page.click('#mtKeep'); await page.click('#mtHere'); await page.wait_for_timeout(400)
        c = await page.evaluate("NBApp.state.course.teeOverrides"); res.append(ok(bool(c and c.get('4')), 'tee kept for course'))
        # discard flow: cancel keeps, confirm removes
        await page.evaluate("NBApp.closeSheets()"); await page.click('#tabs [data-v=card]'); await page.click('#finishBtn'); await page.wait_for_timeout(200)
        await page.screenshot(path=f'{OUT}/finish_choices.png')
        await page.click('#askAlt'); await page.wait_for_timeout(200); await page.screenshot(path=f'{OUT}/discard_confirm.png')
        await page.click('#askCancel'); rid = await page.evaluate("NBApp.state.round.id")
        s = await st(5); res.append(ok(s.get('score') == 5, 'discard cancelled keeps the round'))
        await page.click('#finishBtn'); await page.click('#askAlt'); await page.wait_for_timeout(150); await page.click('#askOk'); await page.wait_for_timeout(500)
        nid = await page.evaluate("NBApp.state.round.id"); s = await st(5)
        lst = await page.evaluate("NBStore.listRounds().then(l=>l.map(r=>r.id))")
        res.append(ok(nid != rid and not s.get('score') and rid not in lst, f'discard removes round (new {nid!=rid}, not in storage {rid not in lst})'))
        await page.reload(); await page.wait_for_timeout(1500)
        lst = await page.evaluate("NBStore.listRounds().then(l=>l.map(r=>r.id))"); cr = await page.evaluate("NBApp.state.round.id")
        res.append(ok(rid not in lst and cr != rid, 'reload after discard does not resurrect it'))
        c = await page.evaluate("NBApp.state.course.teeOverrides"); res.append(ok(bool(c and c.get('4')), 'course tee override survives new round + reload'))
        await page.evaluate("NBApp.go(4)"); await page.click('#scoreBtn'); await page.click('#teeMoveBtn'); await page.click('#mtReset'); await page.wait_for_timeout(300)
        c = await page.evaluate("NBApp.state.course.teeOverrides||{}"); res.append(ok(not c.get('4'), 'reset tee'))
        await page.evaluate("NBApp.closeSheets()"); await page.wait_for_timeout(300)
        await page.screenshot(path=f'{OUT}/play_after.png')
        res.append(ok(errors == [], f'no errors: {errors}'))
    # track shot from a map tap (no GPS on the hole), and the "tap to measure" hint
    async with open_app(seed_old=True) as (page, _, errors):
        await stubify(page); await page.evaluate("NBApp.closeSheets()"); await page.evaluate("NBApp.go(3)"); await page.wait_for_timeout(500)
        if await page.locator('#toast').is_visible(): await page.click('#toastTxt')
        hint = await page.text_content('#hint'); res.append(ok('Tap the map' in hint, f'hint text: {hint.strip()}'))
        await page.click('#trackBtn'); await page.wait_for_timeout(200)
        dis = await page.get_attribute('#trWhere [data-w=gps]', 'disabled'); res.append(ok(dis is not None, 'Here (GPS) disabled when not on the hole'))
        await page.click('#trGrid button >> nth=2'); await page.screenshot(path=f'{OUT}/track_sheet_map.png')
        await page.click('#trSave'); await page.wait_for_timeout(300); await page.screenshot(path=f'{OUT}/track_pick_banner.png')
        res.append(ok(await page.is_visible('#banner'), 'pick banner shown'))
        await page.mouse.click(200, 520); await page.wait_for_timeout(500)
        s = await page.evaluate("JSON.parse(JSON.stringify(NBApp.state.round.scores.me['3']||{}))")
        sh = (s.get('shots') or [{}])[-1]; res.append(ok(bool(sh.get('end')) and sh.get('endSource') == 'map' and sh.get('startSource') == 'tee', f"shot saved: start tee, end at tapped spot: {sh.get('startSource')} {sh.get('endSource')}"))
        res.append(ok(not await page.is_visible('#banner'), 'banner cleared'))
        await page.screenshot(path=f'{OUT}/after_map_track.png')
        res.append(ok(errors == [], f'no errors (map track): {errors}'))
    # iOS standalone strip (WebKit 313800): dock fully above the tab bar, both inside innerHeight, with and without the gap
    for gap in (True, False):
        async with open_app(seed_old=True, width=393, height=789 if gap else 852) as (page, _, errors):
            if gap: await page.add_init_script("Object.defineProperty(navigator,'standalone',{get:()=>true});Object.defineProperty(screen,'height',{get:()=>852});Object.defineProperty(screen,'width',{get:()=>393})")
            await stubify(page); await safearea(page)
            b = await page.evaluate("""(()=>{const d=document.getElementById('actionbar').getBoundingClientRect(),t=document.querySelector('.tabbar').getBoundingClientRect();
              return {db:d.bottom,tt:t.top,tb:t.bottom,ih:innerHeight,gap:document.documentElement.classList.contains('has-gap'),pb:getComputedStyle(document.querySelector('.tabbar')).paddingBottom,
                      bg:getComputedStyle(document.body).backgroundColor,tbg:getComputedStyle(document.querySelector('.tabbar')).backgroundColor}})()""")
            res.append(ok(b['db'] <= b['tt'] and b['tb'] <= b['ih'] + .5 and b['gap'] == gap and b['bg'] == b['tbg'] and (b['pb'] == '0px') == gap,
                          f"gap={gap}: dock bottom {b['db']:.0f} <= tab top {b['tt']:.0f}, tab bottom {b['tb']:.0f} <= {b['ih']}, pad {b['pb']}, body bg = tab bg {b['bg'] == b['tbg']}"))
            await page.screenshot(path=f"{OUT}/standalone_{'gap' if gap else 'nogap'}.png")
            res.append(ok(errors == [], f'no errors (standalone {gap}): {errors}'))
    # offline: no cached tee data
    async with open_app(seed_old=True) as (page, _, errors):
        await page.route('**/v1/tools/*', lambda r: r.abort())
        await stubify(page); await page.evaluate("NBApp.closeSheets()")
        await page.evaluate("document.getElementById('apiKey').value='gk_test'")
        await page.click('#scoreBtn'); await page.click('#teePickBtn'); await page.wait_for_timeout(800)
        t = await page.text_content('#teeList'); res.append(ok('Can’t load tee sets' in t, f'offline tee picker explains: {t.strip()[:70]}'))
        await page.screenshot(path=f'{OUT}/tee_offline.png')
        res.append(ok(errors == [], f'no errors offline: {errors}'))
    print('ALL PASS' if all(res) else 'SOME FAILED')
asyncio.run(main())
