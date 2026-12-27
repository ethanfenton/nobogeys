"""v7: pinch anchoring on the green (synthesized + dispatched touch), hi-zoom with 404 fallback, corridor size."""
import asyncio, sys, json, re
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app, render_tile, parse_tile
from run import touch, role
OUT = '/home/claude/nobogeys/test/shots/map'
def check(name, cond, extra=''): print(('PASS ' if cond else 'FAIL ') + name, extra)
async def main():
    async with open_app(path='/test/map/page.html?bar=0&hole=8') as (page, shots, errors):
        cdp = await page.context.new_cdp_session(page)
        seen = []
        async def hi(route):
            u = route.request.url; seen.append(u); t = parse_tile(u)
            if t and t[0] >= 21: return await route.fulfill(status=404, body='')
            return await route.fulfill(status=200, body=render_tile(*t), headers={'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*'})
        await page.route(re.compile(r'.*/tile/(20|21)/.*'), hi)
        await cdp.send('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 3, 'mobile': True})
        await page.evaluate("localStorage.removeItem('nb.maxz')")
        await page.reload(); await page.wait_for_function('window.ready'); await page.wait_for_timeout(1200)
        for n in (8, 2, 14):   # straight, dogleg (rotated), rotated
            await page.evaluate(f'NBMap.showHole(course.holes[{n-1}])'); await page.wait_for_timeout(500)
            for scale in (1.8, 2.5, 0.6):
                p = await role(page, 'pin')
                await cdp.send('Input.synthesizePinchGesture', {'x': p[0], 'y': p[1], 'scaleFactor': scale, 'relativeSpeed': 800, 'gestureSourceType': 'touch'})
                await page.wait_for_timeout(250)
                q = await role(page, 'pin')
                check(f'h{n} synth pinch x{scale} keeps green under fingers', abs(q[0]-p[0]) < 8 and abs(q[1]-p[1]) < 8, (p, q))
            # dispatched two-finger pinch centred on the green, with the midpoint also moving 20px right
            await page.evaluate(f'NBMap.showHole(course.holes[{n-1}])'); await page.wait_for_timeout(400)
            p = await role(page, 'pin'); cx, cy = p[0], p[1]
            await touch(cdp, 'touchStart', [(cx - 30, cy - 30), (cx + 30, cy + 30)])
            for k in range(1, 11):
                d = 30 + 8 * k; await touch(cdp, 'touchMove', [(cx - d + 2*k, cy - d), (cx + d + 2*k, cy + d)]); await page.wait_for_timeout(16)
            await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(300)
            q = await role(page, 'pin')
            check(f'h{n} touch pinch + pan follows fingers', abs(q[0]-(p[0]+20)) < 8 and abs(q[1]-p[1]) < 8, (p, q))
        # hi zoom: zoom into the green, z20 requested with blankTile=false, z21 404 -> remembered
        await page.evaluate('NBMap.showHole(course.holes[1])'); await page.wait_for_timeout(500)
        await page.evaluate("NBMap.view('green')"); await page.wait_for_timeout(2500)
        z20 = [u for u in seen if '/tile/20/' in u]; z21 = [u for u in seen if '/tile/21/' in u]
        check('green view requests z21 with blankTile=false', z21 and all('blankTile=false' in u for u in z21), len(z21))
        mz = await page.evaluate("Object.values(JSON.parse(localStorage.getItem('nb.maxz')||'{}'))")
        check('404 at z21 remembered as max 20', mz and set(mz) == {20}, len(mz))
        check('fell back to z20 tiles', len(z20) > 0, len(z20))
        n21 = len(z21); await page.evaluate("NBMap.view('hole')"); await page.wait_for_timeout(600); await page.evaluate("NBMap.view('green')"); await page.wait_for_timeout(1200)
        check('no retry of known-missing z21', len([u for u in seen if '/tile/21/' in u]) == n21)
        import base64
        r = await cdp.send('Page.captureScreenshot', {'format': 'png'}); open(f'{OUT}/v7_green_z20_dpr3.png', 'wb').write(base64.b64decode(r['data']))
        await page.evaluate('NBMap.showHole(course.holes[1])'); await page.wait_for_timeout(2000)
        r = await cdp.send('Page.captureScreenshot', {'format': 'png'}); open(f'{OUT}/v7_hole2_corridor_dpr3.png', 'wb').write(base64.b64decode(r['data']))
        errs = [e for e in errors if '404' not in e]; check('zero errors (404s are the simulated missing z21)', not errs, errs[:3])
asyncio.run(main())
