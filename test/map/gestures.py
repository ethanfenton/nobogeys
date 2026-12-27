"""v6 gestures + HD corridor checks, at DPR 3."""
import asyncio, sys, json
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app
from run import touch, role
OUT = '/home/claude/nobogeys/test/shots/map'
res = {}
def check(name, cond, extra=''):
    res[name] = bool(cond); print(('PASS ' if cond else 'FAIL ') + name, extra)

async def drag(page, cdp, a, b, steps=10, hold=0):
    await touch(cdp, 'touchStart', [a])
    if hold: await page.wait_for_timeout(hold)
    for k in range(1, steps + 1):
        await touch(cdp, 'touchMove', [(a[0] + (b[0]-a[0])*k/steps, a[1] + (b[1]-a[1])*k/steps)]); await page.wait_for_timeout(16)
    await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(150)

async def tap(page, cdp, p):
    await touch(cdp, 'touchStart', [p]); await page.wait_for_timeout(40); await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(120)

async def main():
    async with open_app(path='/test/map/page.html?bar=0&hole=4', gps=('hole', 4, 160)) as (page, shots, errors):
        cdp = await page.context.new_cdp_session(page)
        await cdp.send('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 3, 'mobile': True})
        await page.reload(); await page.wait_for_function('window.ready'); await page.wait_for_timeout(1800)
        canvas = await page.evaluate("(()=>{const c=document.querySelector('.nbm canvas');return [c.width,c.height]})()")
        check('canvas at DPR3', canvas == [1170, 2532], canvas)
        await page.screenshot(path=f'{OUT}/v6_hole4_dpr3.png')
        # pan: view moves, no target
        p0 = await role(page, 'pin')
        await drag(page, cdp, (200, 500), (140, 600))
        p1 = await role(page, 'pin'); m = await page.evaluate('NBMap.measure()')
        check('pan moves view', abs(p1[0]-p0[0]-(-60)) < 3 and abs(p1[1]-p0[1]-100) < 3, (p0, p1))
        check('pan creates no target', m['mode'] == 'none')
        # double tap resets view
        await tap(page, cdp, (100, 400)); await page.wait_for_timeout(60); await tap(page, cdp, (100, 400)); await page.wait_for_timeout(500)
        p2 = await role(page, 'pin'); m = await page.evaluate('NBMap.measure()')
        check('double-tap resets view + measure', abs(p2[0]-p0[0]) < 2 and abs(p2[1]-p0[1]) < 2 and m['mode'] == 'none', p2)
        await page.wait_for_timeout(400)
        # tap creates target exactly there
        await tap(page, cdp, (220, 420)); t = await role(page, 'target'); m = await page.evaluate('NBMap.measure()')
        check('tap creates target at tap point', t and abs(t[0]-220) < 1.5 and abs(t[1]-420) < 1.5 and m['mode'] == 'target', t)
        await page.wait_for_timeout(400)
        # drag on target moves it
        await drag(page, cdp, (225, 425), (250, 360)); t2 = await role(page, 'target')
        check('drag on target moves it', t2 and abs(t2[0]-245) < 2 and abs(t2[1]-355) < 2, t2)
        await page.screenshot(path=f'{OUT}/v6_target.png')
        # pinch zooms (target stays geographically)
        tg0 = await page.evaluate('JSON.stringify(NBMap.measure().target)')
        await touch(cdp, 'touchStart', [(170, 420), (230, 520)])
        for k in range(1, 10): await touch(cdp, 'touchMove', [(170-7*k, 420-9*k), (230+7*k, 520+9*k)]); await page.wait_for_timeout(16)
        await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(1500)
        pz = await role(page, 'pin'); tg1 = await page.evaluate('JSON.stringify(NBMap.measure().target)')
        check('pinch zooms', pz and abs(pz[1] - p0[1]) > 40, pz)
        check('pinch keeps target', tg0 == tg1)
        await page.screenshot(path=f'{OUT}/v6_pinched_dpr3.png')
        # blue dot: quick drag pans (origin stays me); hold+drag moves origin
        await tap(page, cdp, (30, 700)); await page.wait_for_timeout(60); await tap(page, cdp, (30, 700)); await page.wait_for_timeout(600)
        o = await role(page, 'origin')
        await drag(page, cdp, o, (o[0]+30, o[1]-60)); m = await page.evaluate('NBMap.measure()')
        check('quick drag on blue dot keeps origin me', m['origin']['kind'] == 'me')
        await tap(page, cdp, (30, 700)); await page.wait_for_timeout(60); await tap(page, cdp, (30, 700)); await page.wait_for_timeout(600)
        o = await role(page, 'origin')
        await drag(page, cdp, o, (o[0]+40, o[1]-80), hold=380); m = await page.evaluate('NBMap.measure()')
        check('hold+drag blue dot -> custom origin', m['origin']['kind'] == 'custom')
        await tap(page, cdp, (30, 700)); await page.wait_for_timeout(60); await tap(page, cdp, (30, 700)); await page.wait_for_timeout(600)
        # pickPoint
        await page.evaluate("window.pp=null;NBMap.pickPoint({prompt:'Tap where the ball is'}).then(p=>window.pp=p);0")
        await page.wait_for_timeout(200); await page.screenshot(path=f'{OUT}/v6_pick_prompt.png')
        await drag(page, cdp, (200, 500), (210, 450))   # pan still works, no resolve
        r1 = await page.evaluate('window.pp')
        await tap(page, cdp, (180, 380)); r2 = await page.evaluate('window.pp'); m = await page.evaluate('NBMap.measure()')
        await page.wait_for_timeout(100); await page.screenshot(path=f'{OUT}/v6_pick_mark.png')
        check('pickPoint: pan does not resolve, tap resolves, no target', r1 is None and r2 and 'lat' in r2 and m['mode'] == 'none', r2)
        await page.evaluate("window.pq='x';NBMap.pickPoint({}).then(p=>window.pq=p);NBMap.cancelPick();0"); await page.wait_for_timeout(50)
        check('cancelPick resolves null', await page.evaluate('window.pq') is None)
        # pin drag only when zoomed: green view
        await page.evaluate("NBMap.view('green')"); await page.wait_for_timeout(1500)
        await page.screenshot(path=f'{OUT}/v6_green_dpr3.png')
        p = await role(page, 'pin'); pin0 = await page.evaluate('NBMap.measure().pin')
        await drag(page, cdp, p, (p[0]-40, p[1]+40))
        check('pin drag in green view', pin0 != await page.evaluate('NBMap.measure().pin'))
        # corridor zooms in use
        await page.evaluate("NBMap.view('hole')"); await page.wait_for_timeout(1200)
        zs = await page.evaluate("[...new Set(Object.keys(window.tileLoads).map(u=>u.split('/tile/')[1].split('/')[0]))].sort()")
        check('HD corridor z19 + outside z17 + underlay z15 requested', set(['19', '17', '15']) <= set(zs), zs)
        check('no arcs', await page.evaluate("![...document.querySelectorAll('.nbm-svg path')].some(p=>/A/.test(p.getAttribute('d')||''))"))
        check('zero errors', not errors, errors)
    print(json.dumps(res))
asyncio.run(main())
