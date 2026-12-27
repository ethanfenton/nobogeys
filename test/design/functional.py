import asyncio, sys, json
sys.path.insert(0, '/home/claude/nobogeys/test'); sys.path.insert(0, '/home/claude/nobogeys/test/design')
from harness import open_app, COURSE
from shoot import stubify, shot

def ok(c, m):
    print(('PASS ' if c else 'FAIL ') + m)
    return c

async def main():
    res = []
    async with open_app(seed_old=True, gps=('hole', 4, 160)) as (page, _, errors):
        await stubify(page); await page.wait_for_timeout(1200)
        st = lambda: page.evaluate("({cur:NBApp.state.cur, s:NBApp.state.round.scores.me})")
        s = await st(); res.append(ok(s['cur'] == 1, f"old-day round replaced by fresh round at hole 1: {s['cur']}"))
        arch = await page.evaluate("NBStore.listRounds().then(l=>l.map(r=>r.scores.me['3']&&r.scores.me['3'].score))")
        res.append(ok(3 in arch, f'migrated Dec 20 round archived to Stats: {arch}'))
        await page.evaluate("NBApp.go(4)")
        if await page.locator('#toast').is_visible(): await page.click('#toastTxt')  # tap dismisses the toast that sits on the hole bar
        res.append(ok(await page.locator('#toast').is_hidden(), 'tap dismisses toast'))
        # swipe left on hole bar -> next hole
        bb = await page.locator('#holebar').bounding_box()
        y = bb['y'] + bb['height'] / 2
        await page.mouse.move(300, y); await page.mouse.down(); await page.mouse.move(200, y, steps=5); await page.mouse.up()
        res.append(ok((await st())['cur'] == 5, 'swipe left on bar -> hole 5'))
        await page.mouse.move(120, y); await page.mouse.down(); await page.mouse.move(260, y, steps=5); await page.mouse.up()
        res.append(ok((await st())['cur'] == 4, 'swipe right on bar -> back to hole 4'))
        await page.click('#nextHole'); await page.click('#prevHole')
        res.append(ok((await st())['cur'] == 4, 'chevrons next+prev'))
        res.append(ok(await page.locator('#holeSheet').is_hidden(), 'swipe did not open hole grid'))
        # voice commands through the real parser
        await page.evaluate("NBApp.apply(NBCore.parseCommand('bogey two putts missed left', 5), 'bogey two putts missed left')")
        s = (await st())['s']['4']; res.append(ok(s['score'] == 6 and s['putts'] == 2 and s['fw'] == 'left', f'voice bogey/2 putts/left -> {s}'))
        await page.evaluate("NBApp.apply(NBCore.parseCommand('seven iron', 5), 'seven iron')")
        s = (await st())['s']['4']; res.append(ok(len(s['shots']) == 1 and s['shots'][0]['club'] == '7 iron' and s['shots'][0]['pos'], 'voice club tag with GPS pos'))
        await page.evaluate("NBApp.apply(NBCore.parseCommand('undo', 5), 'undo')")
        s = (await st())['s']['4']; res.append(ok(len(s['shots']) == 0, 'voice undo removes tag'))
        await page.evaluate("NBApp.apply(NBCore.parseCommand('previous hole', 5), 'previous hole')")
        res.append(ok((await st())['cur'] == 3, 'voice previous hole'))
        await page.evaluate("NBApp.apply(NBCore.parseCommand('next hole', 3), 'next hole')")
        # score sheet in 3 taps
        await page.click('#nextHole'); await page.click('#scoreBtn'); await page.click('#ptMinus'); await page.click('#scPlus'); await page.click('#scMinus')
        s = (await st())['s']['5']; res.append(ok(s['score'] == 4 and s['putts'] == 1, 'stepper score entry on hole 5 (par 4, +/-, 1 putt)'))
        await page.click('#ssPrev'); res.append(ok((await st())['cur'] == 4, 'score sheet prev arrow goes back a hole'))
        t = await page.text_content('#ssTitle'); res.append(ok(t == 'Hole 4', 'sheet re-rendered for hole 4'))
        await page.mouse.click(30, 20)
        await page.wait_for_timeout(400)
        res.append(ok(errors == [], f'no errors: {errors}'))
        # reload: everything persisted
        await page.reload(); await page.wait_for_timeout(1500)
        s = await st(); res.append(ok(s['cur'] == 4 and s['s']['5']['score'] == 4, 'persisted after reload (hole + scores)'))
        res.append(ok(await page.locator('#toast').is_hidden() or 'Welcome' not in (await page.text_content('#toastTxt')), 'migration toast not repeated'))
        res.append(ok(errors == [], f'no errors after reload: {errors}'))

    # GolfKit loader: second load must use 0 network calls
    async with open_app() as (page, _, errors):
        await stubify(page)
        calls = []
        H = [h for h in COURSE['holes'][:2]]
        async def gk(route):
            req = route.request; tool = req.url.rsplit('/', 1)[1]; body = json.loads(req.post_data or '{}'); calls.append(tool)
            data = None
            if tool == 'search_courses': data = {'results': [{'courseId': 'wh1', 'name': 'Wildhorse Golf Club', 'city': 'Davis', 'state': 'CA'}]}
            elif tool == 'list_holes': data = {'holes': [{'number': 1, 'par': 4}, {'number': 2, 'par': 4}]}
            elif tool == 'get_hole':
                h = H[body['hole'] - 1]; data = {'par': h['par'], 'yards': h['yards'], 'strokeIndex': h['si'], 'tee': h['tee'], 'green': {'front': h['front'], 'center': h['center'], 'back': h['back']}}
            else:
                key = {'get_green_shape': 'green', 'get_fairway': 'fairway', 'get_bunkers': 'bunkers', 'get_water': 'water'}[tool]
                polys = H[body['hole'] - 1].get(key, [])
                data = {'type': 'FeatureCollection', 'features': [{'type': 'Feature', 'geometry': {'type': 'Polygon', 'coordinates': [[[p['lon'], p['lat']] for p in poly]]}} for poly in polys]}
            await route.fulfill(status=200, body=json.dumps({'data': data}), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
        await page.route('**/v1/tools/*', gk)
        await page.evaluate("()=>{NBApp.show('setup')}")
        await page.fill('#cq', 'Wildhorse Davis'); await page.fill('#apiKey', 'gk_test'); await page.dispatch_event('#apiKey', 'change')
        await page.click('#searchBtn'); await page.wait_for_selector('#results button[data-i]')
        await page.click('#results button[data-i]')
        await page.wait_for_function("document.getElementById('loadMsg').textContent.includes('saved on this phone')", timeout=60000)
        n1 = len(calls); await shot(page, 'setup_loaded')
        res.append(ok(n1 == 1 + 1 + 2 * 5, f'first load calls: {n1}'))
        await page.click('#searchBtn'); await page.wait_for_timeout(500)
        lab = await page.text_content('#results button[data-i]'); res.append(ok(lab.strip() == 'Open', f'search marks saved course: {lab}'))
        await page.click('#results button[data-i]'); await page.wait_for_timeout(400)
        res.append(ok(len(calls) == n1, f'second load: {len(calls) - n1} network calls'))
        c = await page.evaluate("NBApp.state.course"); res.append(ok(c['holes'][0]['green'] and len(c['holes'][0]['green'][0]) > 3 and c['holes'][1]['par'] == 4, 'course shape built'))
        await page.click('#tabs [data-v=play]'); await page.wait_for_timeout(800); await shot(page, 'play_after_load')
        res.append(ok(errors == [], f'no errors: {errors}'))
    print('ALL PASS' if all(res) else 'SOME FAILED')

asyncio.run(main())
