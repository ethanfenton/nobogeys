import asyncio, sys, json
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app
OUT = '/home/claude/nobogeys/test/shots/map'

async def touch(cdp, typ, pts):
    await cdp.send('Input.dispatchTouchEvent', {'type': typ, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in enumerate(pts)]})

async def drag(page, cdp, a, b, steps=12, end=True):
    await touch(cdp, 'touchStart', [a])
    for k in range(1, steps + 1):
        await touch(cdp, 'touchMove', [(a[0] + (b[0] - a[0]) * k / steps, a[1] + (b[1] - a[1]) * k / steps)])
        await page.wait_for_timeout(16)
    if end: await touch(cdp, 'touchEnd', [])
    await page.wait_for_timeout(120)

async def role(page, r):
    return await page.evaluate(f"""()=>{{const g=document.querySelector('[data-role="{r}"]');return g?[+g.dataset.x,+g.dataset.y]:null}}""")

async def main():
    res = {}
    async with open_app(path='/test/map/page.html?bar=0&hole=3', gps=('hole', 4, 160)) as (page, shots, errors):
        cdp = await page.context.new_cdp_session(page)
        await page.wait_for_function('window.ready')
        holes = {3: 'par3', 2: 'par4', 4: 'par5', 8: 'par4b', 14: 'par4c'}
        for n, nm in holes.items():
            await page.evaluate(f'NBMap.showHole(course.holes[{n-1}])'); await page.wait_for_timeout(900)
            await page.screenshot(path=f'{OUT}/hole{n}_{nm}.png')
            res[f'hole{n}'] = await page.evaluate('lastM')
        # hole 4 with GPS (player at 160 yds)
        await page.evaluate('NBMap.showHole(course.holes[3])'); await page.wait_for_timeout(900)
        res['h4_default'] = await page.evaluate('lastM')
        await drag(page, cdp, (200, 600), (230, 420))
        await page.wait_for_timeout(200)
        await page.screenshot(path=f'{OUT}/h4_target.png')
        res['h4_target'] = await page.evaluate('lastM')
        # pinch: target must not move
        t0 = await page.evaluate('JSON.stringify(lastM.target)')
        await touch(cdp, 'touchStart', [(150, 400), (240, 500)])
        for k in range(1, 10):
            await touch(cdp, 'touchMove', [(150 - 6*k, 400 - 6*k), (240 + 6*k, 500 + 6*k)]); await page.wait_for_timeout(16)
        await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(700)
        await page.screenshot(path=f'{OUT}/h4_pinch.png')
        res['pinch_target_same'] = t0 == await page.evaluate('JSON.stringify(lastM.target)')
        # origin drag (player dot)
        await page.evaluate('NBMap.showHole(course.holes[3])'); await page.wait_for_timeout(500)
        await drag(page, cdp, (200, 300), (190, 250))   # target first
        o = await role(page, 'origin')
        await drag(page, cdp, (o[0], o[1]), (o[0] + 60, o[1] + 80))
        await page.screenshot(path=f'{OUT}/h4_origin_drag.png')
        res['origin_drag'] = await page.evaluate('lastM')
        # double tap reset
        for _ in range(2):
            await touch(cdp, 'touchStart', [(100, 500)]); await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(90)
        await page.wait_for_timeout(150)
        res['after_dbl'] = await page.evaluate('lastM')
        # green view + pin drag, hole 2 (no GPS on hole → tee origin)
        await page.evaluate('NBMap.showHole(course.holes[1])'); await page.wait_for_timeout(600)
        await page.evaluate("NBMap.view('green')"); await page.wait_for_timeout(1000)
        await page.screenshot(path=f'{OUT}/h2_green.png')
        p = await role(page, 'pin')
        await drag(page, cdp, (p[0], p[1]), (p[0] - 40, p[1] + 50))
        await page.wait_for_timeout(200)
        await page.screenshot(path=f'{OUT}/h2_green_pindrag.png')
        res['pin_drag'] = await page.evaluate('lastM')
        await page.evaluate("NBMap.view('hole')"); await page.wait_for_timeout(800)
        await drag(page, cdp, (180, 500), (170, 440))
        await page.screenshot(path=f'{OUT}/h2_hole_after_pin.png')
        res['h2_target'] = await page.evaluate('lastM')
        # missing data
        await page.evaluate("NBMap.showHole({n:1,par:4,line:[],green:[]})"); await page.wait_for_timeout(300)
        await page.screenshot(path=f'{OUT}/nodata.png')
        res['nodata'] = await page.evaluate('lastM')
        n = await page.evaluate('NBMap.tileURLsForCourse(course).length')
        res['tilecount'] = n
        res['zs'] = await page.evaluate("[...new Set(NBMap.tileURLsForCourse(course).map(u=>u.split('/tile/')[1].split('/')[0]))]")
        res['errors'] = errors
    for k, v in res.items(): print(k, json.dumps(v))

if __name__ == '__main__':
    asyncio.run(main())
