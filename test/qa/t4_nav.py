import asyncio, json, math, copy
from common import *
CUR = "()=>NBApp.state.cur"
async def main():
    reqs = []
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 4}, gps=('hole', 4, 160), watch=reqs) as (page, errors, _):
        await page.wait_for_timeout(800)
        await page.evaluate("NBApp.go(4)"); await page.wait_for_timeout(300)
        r = []
        await page.click('#prevHole'); r.append(('prev btn', await page.evaluate(CUR)))
        await page.click('#nextHole'); r.append(('next btn', await page.evaluate(CUR)))
        # swipe on holebar via touch CDP
        cdp = await page.context.new_cdp_session(page)
        async def swipe(sel, dx):
            b = await page.locator(sel).bounding_box(); x, y = b['x'] + b['width'] / 2, b['y'] + b['height'] / 2
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
            for i in range(1, 7): await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x + dx * i / 6, 'y': y}]})
            await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await page.wait_for_timeout(250)
        await swipe('#holebar', 120); r.append(('swipe right (back)', await page.evaluate(CUR)))
        await swipe('#holebar', -120); r.append(('swipe left (fwd)', await page.evaluate(CUR)))
        # swipe on the map itself? (18Birdies swipes) - should measure, not navigate
        await page.click('#holeBtn'); await page.wait_for_timeout(300)
        vis = await page.evaluate("!holeSheet.classList.contains('hide')"); r.append(('hole grid opened', vis))
        await page.click('#holeGrid button[data-h="9"]'); await page.wait_for_timeout(200); r.append(('grid->9', await page.evaluate(CUR)))
        await page.click('#scoreBtn'); await page.wait_for_timeout(300)
        await page.click('#ssPrev'); r.append(('sheet prev', await page.evaluate(CUR), await page.inner_text('#ssTitle')))
        await page.click('#ssNext'); r.append(('sheet next', await page.evaluate(CUR), await page.inner_text('#ssTitle')))
        await swipe('#ssHead', 120); r.append(('sheet swipe back', await page.evaluate(CUR), await page.inner_text('#ssTitle')))
        await page.evaluate("NBApp.closeSheets()")
        await page.evaluate("NBApp.apply(NBCore.parseCommand('previous hole',4),'previous hole')"); r.append(('voice previous hole', await page.evaluate(CUR)))
        await page.evaluate("NBApp.apply(NBCore.parseCommand('go back a hole',4),'go back a hole')"); r.append(('voice go back a hole', await page.evaluate(CUR)))
        await page.evaluate("NBApp.apply(NBCore.parseCommand('next hole',4),'next hole')"); r.append(('voice next hole', await page.evaluate(CUR)))
        await page.evaluate("NBApp.apply(NBCore.parseCommand('hole twelve',4),'hole twelve')"); r.append(('voice hole twelve', await page.evaluate(CUR)))
        await page.keyboard.press('ArrowLeft'); r.append(('ArrowLeft key', await page.evaluate(CUR)))
        for x in r: print(x)
        # hole/map sync after nav
        m = await page.evaluate("()=>NBApp.state.measure"); print('measure after nav pin', m and m['pin'], 'hole', await page.evaluate(CUR), 'center', COURSE['holes'][await page.evaluate(CUR)-1]['center'])
        # rapid switching
        for i in range(40):
            await page.evaluate("n=>NBApp.go(n)", (i * 7) % 18 + 1)
        for i in range(30):
            await page.click('#nextHole' if i % 3 else '#prevHole', force=True, no_wait_after=True)
        await page.wait_for_timeout(800)
        cur = await page.evaluate(CUR); m = await page.evaluate("()=>NBApp.state.measure")
        print('after rapid: cur', cur, 'hNum', await page.inner_text('#hNum'), 'pin', m and m['pin'], 'expected center', COURSE['holes'][cur-1]['center'])
        imgs = await page.evaluate("document.querySelectorAll('#map .nbm-tiles img').length"); print('tile imgs in DOM', imgs)
        await page.screenshot(path=f'{SH}/nav_after_rapid.png')
        print('gk reqs', [u for u in reqs if 'golfkit' in u]); print('errors', errors)

    # RF vs map origin consistency: stand on each hole, view each neighbour hole
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 1}, gps=('hole', 1, 100)) as (page, errors, _):
        bad = []
        for stand in range(1, 19):
            for yds in (60, 200):
                h = COURSE['holes'][stand-1]
                lat, lon = harness.gps_for(('hole', stand, yds))
                await page.context.set_geolocation({'latitude': lat, 'longitude': lon, 'accuracy': 4}); await page.wait_for_timeout(250)
                for view in range(1, 19):
                    if view == stand: continue
                    await page.evaluate("n=>NBApp.go(n)", view); await page.wait_for_timeout(60)
                    res = await page.evaluate("()=>[NBApp.state.measure&&NBApp.state.measure.origin&&NBApp.state.measure.origin.kind, rfNoteTxt.textContent, rfC.textContent, NBApp.state.measure&&NBApp.state.measure.d0]")
                    rfme = res[1].startswith('From you')
                    if (res[0] == 'me') != rfme: bad.append((stand, yds, view, res))
        print('RF-vs-map origin mismatches:', len(bad)); [print(' ', b) for b in bad[:8]]
        print('errors', errors)

    # GPS far away and no permission
    for gps, nm in (((37.0, -122.0), 'far'), (None, 'noperm')):
        async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 4}, gps=gps) as (page, errors, _):
            await page.wait_for_timeout(2500)
            st = await page.evaluate("()=>[NBApp.state.me, NBApp.state.measure, rfNoteTxt.textContent, rfC.textContent, document.querySelector('#nudge').className]")
            print(nm, json.dumps(st)[:400])
            await page.screenshot(path=f'{SH}/gps_{nm}.png')
            await page.evaluate("NBApp.go(4)"); await page.evaluate("NBApp.apply({club:'7 iron'})"); await page.wait_for_timeout(200)
            print(' toast', await page.inner_text('#toastTxt'), '| shots', await page.evaluate("JSON.stringify(NBApp.state.round.scores.me[4])"))
            print(' errors', errors)
asyncio.run(main())
