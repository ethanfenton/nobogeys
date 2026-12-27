import asyncio, sys, json
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app
from run import touch, drag, role
OUT = '/home/claude/nobogeys/test/shots/map'
async def main():
    res = {}
    async with open_app(path='/test/map/page.html?bar=0&hole=4', gps=('hole', 4, 160)) as (page, shots, errors):
        cdp = await page.context.new_cdp_session(page)
        await page.wait_for_function('window.ready'); await page.wait_for_timeout(1200)
        res['sync_measure'] = await page.evaluate('NBMap.measure()')
        # per-hole tile counts in DOM (detail + underlay)
        cnt = []
        for n in range(1, 19):
            await page.evaluate(f'NBMap.showHole(course.holes[{n-1}])'); await page.wait_for_timeout(250)
            cnt.append(await page.evaluate("[...document.querySelectorAll('.nbm-tiles img')].map(i=>+i.style.zIndex).reduce((a,z)=>(a[z]=(a[z]||0)+1,a),{})"))
        res['hole_tiles'] = cnt
        await page.wait_for_timeout(800)
        res['double_downloads'] = await page.evaluate("Object.values(tileLoads).filter(v=>v>1).length")
        res['net_img_srcs'] = await page.evaluate("[...document.querySelectorAll('.nbm-tiles img')].filter(i=>i.src.startsWith('https')).length")
        res['offline19'] = await page.evaluate('NBMap.tileURLsForCourse(course).length')
        res['offline18'] = await page.evaluate('NBMap.tileURLsForCourse(course,{maxZoom:18}).length')
        for n in (4, 9, 2, 3):
            await page.evaluate(f'NBMap.showHole(course.holes[{n-1}])'); await page.wait_for_timeout(1000)
            await page.screenshot(path=f'{OUT}/v2_hole{n}.png')
        # tap on blue dot: origin must stay 'me'
        await page.evaluate('NBMap.showHole(course.holes[3])'); await page.wait_for_timeout(600)
        me = await role(page, 'player') or None
        o = await role(page, 'origin')
        await touch(cdp, 'touchStart', [o]); await page.wait_for_timeout(60); await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(150)
        res['tap_me_kind'] = (await page.evaluate('NBMap.measure()'))['origin']['kind']
        await page.wait_for_timeout(400)
        # quick drag from dot -> target, not origin
        await drag(page, cdp, o, (o[0] + 20, o[1] - 120))
        m = await page.evaluate('NBMap.measure()'); res['quickdrag_from_me'] = [m['origin']['kind'], m['mode'], m['d1']]
        await page.screenshot(path=f'{OUT}/v2_short_from_me.png')
        await page.evaluate('NBMap.resetMeasure()'); await page.wait_for_timeout(100)
        # hold 400ms then drag -> custom
        await touch(cdp, 'touchStart', [o]); await page.wait_for_timeout(420)
        for k in range(1, 8): await touch(cdp, 'touchMove', [(o[0] + 8*k, o[1] - 10*k)]); await page.wait_for_timeout(16)
        await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(150)
        res['hold_drag_kind'] = (await page.evaluate('NBMap.measure()'))['origin']['kind']
        await drag(page, cdp, (200, 360), (215, 330))
        await page.screenshot(path=f'{OUT}/v2_custom_start.png')
        # pin drag in hole view must not move pin
        await page.evaluate('NBMap.resetMeasure()'); await page.wait_for_timeout(100)
        p0 = await page.evaluate('NBMap.measure().pin'); p = await role(page, 'pin')
        await drag(page, cdp, p, (p[0] + 30, p[1] + 30))
        res['pin_fixed_in_hole_view'] = p0 == (await page.evaluate('NBMap.measure().pin'))
        # target near pin: pills avoid flag
        await page.evaluate('NBMap.resetMeasure()')
        await drag(page, cdp, (p[0] + 10, p[1] + 120), (p[0] + 15, p[1] + 95))
        await page.screenshot(path=f'{OUT}/v2_target_near_pin.png')
        # nodata
        await page.evaluate("NBMap.showHole({n:1,par:4,line:[],green:[]})"); await page.wait_for_timeout(300)
        await page.screenshot(path=f'{OUT}/v2_nodata.png')
        res['errors'] = errors
    for mz in (18, 19):
        async with open_app(path=f'/test/map/page.html?bar=0&hole=9&maxZoom={mz}') as (page, shots, errors):
            await page.wait_for_function('window.ready'); await page.wait_for_timeout(1500)
            await page.screenshot(path=f'{OUT}/v2_h9_z{mz}.png')
            res[f'err_z{mz}'] = errors
    async with open_app(path='/test/map/page.html?bar=0&hole=14&avoid=1') as (page, shots, errors):
        await page.wait_for_function('window.ready'); await page.wait_for_timeout(1200)
        await page.screenshot(path=f'{OUT}/v2_avoid_h14.png'); res['err_avoid'] = errors
    for k, v in res.items(): print(k, json.dumps(v))
asyncio.run(main())
