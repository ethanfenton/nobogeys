import asyncio, json, math
from common import *

M = "()=>NBApp.state.measure"
async def role(page, r):
    return await page.evaluate("r=>{const g=document.querySelector('#map svg g[data-role='+r+']');if(!g)return null;const b=document.querySelector('#map').getBoundingClientRect();return {x:+g.dataset.x+b.left,y:+g.dataset.y+b.top}}", r)
async def mdrag(page, a, b, steps=8):
    await page.mouse.move(a['x'], a['y']); await page.mouse.down()
    for i in range(1, steps + 1): await page.mouse.move(a['x'] + (b['x'] - a['x']) * i / steps, a['y'] + (b['y'] - a['y']) * i / steps)
    await page.mouse.up(); await page.wait_for_timeout(120)
async def tdrag(page, cdp, a, b, steps=8, hold=0):
    pt = lambda p: [{'x': p['x'], 'y': p['y'], 'id': 1}]
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': pt(a)})
    if hold: await page.wait_for_timeout(hold)
    for i in range(1, steps + 1):
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': pt({'x': a['x'] + (b['x'] - a['x']) * i / steps, 'y': a['y'] + (b['y'] - a['y']) * i / steps})})
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); await page.wait_for_timeout(150)
YD = "([a,b])=>a&&b?NBCore.yards(a,b):null"

async def main():
    async with open_app(seed_old=True, gps=('hole', 4, 160)) as (page, shots, errors):
        await page.wait_for_timeout(1500); await page.evaluate("NBApp.go(4)"); await page.wait_for_timeout(800)
        cdp = await page.context.new_cdp_session(page)
        st = await page.evaluate("()=>({me:NBApp.state.me,cur:NBApp.state.cur,m:NBApp.state.measure,rf:[rfF.textContent,rfC.textContent,rfB.textContent,rfNoteTxt.textContent]})")
        print('start', json.dumps(st))
        h4 = COURSE['holes'][3]
        print('expected d0 me->center', await page.evaluate(YD, [st['me'], h4['center']]))
        await page.screenshot(path=f'{SH}/map_default.png')
        O = await role(page, 'origin'); P = await role(page, 'pin'); print('screen O', O, 'P', P)
        # b. drag target onto pin (mouse => no lift). Start away from handles.
        start = {'x': (O['x'] + P['x']) / 2 + 60, 'y': (O['y'] + P['y']) / 2}
        await mdrag(page, start, {'x': P['x'] + 0.5, 'y': P['y'] + 29})  # can't start on pin (would grab pin); end just below
        m = await page.evaluate(M); print('target near pin: d1', m['d1'], 'd2', m['d2'], 'd0', m['d0'], 'origin', m['origin']['kind'])
        chk = await page.evaluate(YD, [m['origin'], m['target']]); chk2 = await page.evaluate(YD, [m['target'], m['pin']])
        print('  recomputed d1', chk, 'd2', chk2)
        # px/yd scale check: 29px below pin should be d2 yards: compute scale from O-P pixel distance
        pxd = math.hypot(O['x'] - P['x'], O['y'] - P['y']); print('  scale px/yd', pxd / m['d0'], '=> 29px ≈', 29 / (pxd / m['d0']), 'yd')
        # c. midpoint
        mid = {'x': (O['x'] + P['x']) / 2, 'y': (O['y'] + P['y']) / 2}
        await mdrag(page, {'x': mid['x'] + 50, 'y': mid['y'] + 50}, mid)
        m = await page.evaluate(M); print('midpoint: d1', m['d1'], 'd2', m['d2'], 'sum', m['d1'] + m['d2'], 'd0', m['d0'])
        await page.screenshot(path=f'{SH}/map_target_mid.png')
        print('pills', await page.evaluate("()=>[...document.querySelectorAll('#map .nbm-pill:not(.hide)')].map(p=>p.textContent)"), 'resetBtn visible', await page.evaluate("!resetBtn.classList.contains('hide')"))
        # d. touch drag: finger at mid → target 40px above
        await tdrag(page, cdp, {'x': mid['x'] - 40, 'y': mid['y'] + 80}, {'x': mid['x'], 'y': mid['y'] + 40})
        T = await role(page, 'target'); print('touch: finger y', mid['y'] + 40, 'target y', T and T['y'], 'x', T and T['x'], 'vs', mid['x'])
        # touch tap: target where tapped?
        await page.wait_for_timeout(400)
        await page.touchscreen.tap(mid['x'] + 30, mid['y']); await page.wait_for_timeout(200)
        T = await role(page, 'target'); print('touch tap at', mid['x'] + 30, mid['y'], '-> target', T)
        # h. double tap reset
        await page.touchscreen.tap(mid['x'] + 30, mid['y'] + 60); await page.wait_for_timeout(80); await page.touchscreen.tap(mid['x'] + 30, mid['y'] + 60); await page.wait_for_timeout(200)
        m = await page.evaluate(M); print('after double tap: mode', m['mode'], 'origin', m['origin']['kind'])
        # e. touch tap on my own blue dot
        O = await role(page, 'origin'); await page.wait_for_timeout(400)
        await page.touchscreen.tap(O['x'] + 3, O['y'] + 3); await page.wait_for_timeout(200)
        m = await page.evaluate(M); print('after tap on me dot: origin kind', m['origin']['kind'], 'mode', m['mode'])
        # simulate walking 40 yds forward
        lat, lon = harness.gps_for(('hole', 4, 200))
        await page.context.set_geolocation({'latitude': lat, 'longitude': lon, 'accuracy': 4}); await page.wait_for_timeout(1500)
        m = await page.evaluate(M); me = await page.evaluate("()=>NBApp.state.me")
        print('after walking: origin', m['origin'], 'me', me, 'd0', m['d0'], 'rfC', await page.inner_text('#rfC'))
        await page.screenshot(path=f'{SH}/map_after_tap_me.png')
        # g. green view & pin drag
        await page.evaluate("()=>NBMap.resetMeasure()")
        await page.click('#viewBtn'); await page.wait_for_timeout(600)
        P = await role(page, 'pin'); await mdrag(page, P, {'x': P['x'] + 30, 'y': P['y'] + 20})
        m = await page.evaluate(M); print('pin moved:', m['pin'], 'center', h4['center'], 'd0', m['d0'], 'rfC', await page.inner_text('#rfC'))
        await page.screenshot(path=f'{SH}/map_green_pin.png')
        await page.click('#viewBtn'); await page.wait_for_timeout(500)
        # hold-to-pick-up the blue dot (touch, 450ms) then drag 60px: origin should become custom
        await page.evaluate("()=>NBMap.resetMeasure()"); await page.wait_for_timeout(200)
        O = await role(page, 'origin'); await page.wait_for_timeout(400)
        await tdrag(page, cdp, O, {'x': O['x'] + 50, 'y': O['y'] - 60}, hold=450)
        m = await page.evaluate(M); print('hold+drag dot: origin', m['origin']['kind'], 'd0', m['d0'], 'rfNote', await page.inner_text('#rfNoteTxt'), 'rfC', await page.inner_text('#rfC'))
        await page.click('#resetBtn'); await page.wait_for_timeout(200)
        m = await page.evaluate(M); print('after resetBtn origin', m['origin']['kind'])
        # far GPS: tap (no move) on the tee handle
        await page.context.set_geolocation({'latitude': 37.0, 'longitude': -122.0, 'accuracy': 4}); await page.wait_for_timeout(1500)
        O = await role(page, 'origin'); await page.wait_for_timeout(400)
        await page.touchscreen.tap(O['x'], O['y']); await page.wait_for_timeout(200)
        m = await page.evaluate(M); print('tap on tee handle -> origin', m['origin']['kind'], '| rfNote', await page.inner_text('#rfNoteTxt'))
        print('errors', errors)

asyncio.run(main())
