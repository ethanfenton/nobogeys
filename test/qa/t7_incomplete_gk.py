import asyncio, json, copy
from common import *
XSS = '<img src=x onerror="window.__xss=(window.__xss||0)+1">'
async def main():
    c = copy.deepcopy(COURSE); c['name'] = 'Evil ' + XSS + ' (test)'
    hs = c['holes']
    hs[0]['tee'] = None                                   # null tee (line still there)
    hs[1].update(tee=None, line=[], teeBoxes=[])          # no tee at all
    hs[2].update(center=None, front=None, back=None)      # no green points, polygon present
    hs[3].update(center=None, front=None, back=None, green=[], fairway=[], bunkers=[], water=[], line=[], tee=None, teeBoxes=[])  # nothing
    hs[4].update(green=[[]], bunkers=[[None, {'lat': 38.5, 'lon': -121.6}]], fairway=None, water=None)  # malformed polys
    hs[5]['par'] = None; hs[5]['yards'] = None; hs[5]['si'] = None
    hs[6].pop('green'); hs[6].pop('bunkers'); hs[6].pop('line')
    r = copy.deepcopy(ROUND); r['courseName'] = c['name']
    r['scores']['me']['1']['shots'] = [{'club': XSS, 'pos': None, 't': 1}]
    async with app_with({'rt.course': c, 'rt.round2': r, 'rt.hole': 1, 'rt.rounds': [dict(r, id='old', pars={'1': 4})]}, gps=('hole', 2, 120)) as (page, errors, reqs):
        for n in range(1, 9):
            await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(400)
            st = await page.evaluate("()=>[NBApp.state.measure&&NBApp.state.measure.d0, NBApp.state.measure&&NBApp.state.measure.origin&&NBApp.state.measure.origin.kind, rfF.textContent+'/'+rfC.textContent+'/'+rfB.textContent, hSub.textContent, hPar.textContent, document.querySelector('.nbm-msg').style.display]")
            print('hole', n, st)
            if n in (2, 4, 6): await page.screenshot(path=f'{SH}/incomplete_h{n}.png')
            # drag on the map
            await page.mouse.move(200, 400); await page.mouse.down(); await page.mouse.move(210, 350); await page.mouse.up()
        await page.evaluate("NBApp.go(4)"); await page.evaluate("viewBtn.click()"); await page.wait_for_timeout(300); await page.click('#scoreBtn'); await page.wait_for_timeout(200); await page.evaluate("NBApp.closeSheets()")
        await page.evaluate("hazBtn.click()"); await page.evaluate("NBApp.closeSheets()")
        for v in ('card', 'stats', 'setup'):
            await page.evaluate("v=>NBApp.show(v)", v); await page.wait_for_timeout(500)
            await page.screenshot(path=f'{SH}/incomplete_{v}.png')
        await page.evaluate("NBApp.show('play')"); await page.evaluate("NBApp.go(1)"); await page.click('#scoreBtn'); await page.wait_for_timeout(300)
        # offline map urls for incomplete course
        print('tileURLsForCourse', len(await page.evaluate("NBMap.tileURLsForCourse(NBApp.state.course)")))
        print('XSS fired:', await page.evaluate("window.__xss||0"))
        print('errors', errors)

    # GolfKit mock: loader defensiveness + cache + "Download again"
    print('\n--- GolfKit loader with mocked API')
    calls = []
    def ring(lat, lon, d=0.0002): return [[lon - d, lat - d], [lon + d, lat - d], [lon + d, lat + d], [lon - d, lat + d], [lon - d, lat - d]]
    async def gk(route):
        tool = route.request.url.rsplit('/', 1)[-1]; body = json.loads(route.request.post_data or '{}'); calls.append(tool)
        n = body.get('hole'); h = COURSE['holes'][(n or 1) - 1]
        if tool == 'search_courses': data = {'results': [{'courseId': 777, 'name': 'Mock ' + XSS + ' GC', 'city': 'Davis', 'state': 'CA'}]}
        elif tool == 'list_holes': data = {'holes': [{'number': 1, 'par': 4}, {'number': 2, 'par': 3}, {'number': 3, 'par': 5}]}
        elif tool == 'get_hole':
            if n == 2: return await route.fulfill(status=404, body='{"error":{"message":"not found"}}', headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
            if n == 3: data = {'hole': {'number': 3, 'par': 5, 'tee': 'Blue', 'yards': {'blue': 520, 'white': 500}, 'green': {'center': [h['center']['lon'], h['center']['lat']]}}}
            else: data = {'hole': {'number': 1, 'par': 4, 'yards': 355, 'strokeIndex': 7, 'teeLocation': {'latitude': h['tee']['lat'], 'longitude': h['tee']['lon']}, 'green': {'front': {'lat': h['front']['lat'], 'lng': h['front']['lon']}, 'center': {'lat': h['center']['lat'], 'lng': h['center']['lon']}, 'back': {'lat': h['back']['lat'], 'lng': h['back']['lon']}}}}
        elif tool == 'get_green_shape': data = {'type': 'Feature', 'geometry': {'type': 'Polygon', 'coordinates': [ring(h['center']['lat'], h['center']['lon'])]}}
        elif tool == 'get_bunkers': data = {'type': 'FeatureCollection', 'features': [{'type': 'Feature', 'geometry': {'type': 'MultiPolygon', 'coordinates': [[ring(h['center']['lat'] + .0003, h['center']['lon'], .00005)]]}}]}
        else: data = None
        await route.fulfill(status=200, body=json.dumps({'data': data}), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
    async with app_with({'rt.key': 'gk_test'}) as (page, errors, reqs):
        await page.route('https://api.golfkit.dev/**', gk)
        await page.evaluate("NBApp.show('setup')"); await page.fill('#cq', 'mock'); await page.click('#searchBtn'); await page.wait_for_timeout(1500)
        await page.click('#results button[data-i="0"]')
        for i in range(60):
            await page.wait_for_timeout(1000)
            t = await page.inner_text('#loadTitle')
            if 'saved' in t or 'Stopped' in await page.inner_text('#loadMsg'): break
        print('load:', t, '|', await page.inner_text('#loadMsg'), '| calls', len(calls))
        crs = await page.evaluate("NBApp.state.course"); print('course id', crs['id'], type(crs['id']).__name__, 'holes', [(h['n'], h['par'], h['yards'], bool(h['tee']), bool(h['center']), len(h['green']), len(h['bunkers'])) for h in crs['holes']])
        await page.screenshot(path=f'{SH}/gk_loaded_setup.png', full_page=True)
        print('library "Playing now" badge present:', await page.evaluate("!!document.querySelector('#libList .lib-badge')"))
        await page.evaluate("NBApp.show('play')"); await page.wait_for_timeout(500); print('hSub hole1', await page.inner_text('#hSub'))
        await page.evaluate("NBApp.go(3)"); await page.wait_for_timeout(300); print('hSub hole3', await page.inner_text('#hSub'))
        await page.screenshot(path=f'{SH}/gk_loaded_play_h3.png')
        # Download again
        n0 = len(calls)
        await page.evaluate("NBApp.show('setup')"); await page.wait_for_timeout(500)
        await page.click('#libList [data-redl]'); await page.wait_for_timeout(300); print('redl ask:', (await page.inner_text('#askSheet')).replace('\n',' ')[:200]); await page.click('#askOk')
        for i in range(30):
            await page.wait_for_timeout(1000)
            if 'saved' in await page.inner_text('#loadTitle'): break
        print('download again: new network calls', len(calls) - n0, '|', await page.inner_text('#loadMsg'))
        # reload: open from library without calls
        n0 = len(calls); await reload(page)
        await page.evaluate("NBApp.show('setup')"); await page.wait_for_timeout(500)
        print('after reload calls', len(calls) - n0, 'XSS fired', await page.evaluate("window.__xss||0"))
        print('errors', errors)
asyncio.run(main())
