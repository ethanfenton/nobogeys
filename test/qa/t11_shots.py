"""v4 shot flow: walk hole 4 tagging clubs by tap; check pos/end/aim, ball-here, putts close, undo, shots sheet, far GPS, extractShots, Stats dispersion, map ellipse."""
import asyncio, json, math
from common import *
H = COURSE['holes'][3]
def pt(yds, right=0.0):
    """point on the tee→center line of hole 4, `yds` from the tee, `right` yards to the right of the line"""
    t, c = H['tee'], H['center']; k = math.cos(math.radians(t['lat']))
    dx, dy = (c['lon'] - t['lon']) * 111320 * k, (c['lat'] - t['lat']) * 110540; L = math.hypot(dx, dy); ux, uy = dx / L, dy / L
    rx, ry = uy, -ux   # right of travel
    m, r = yds * 0.9144, right * 0.9144
    return {'latitude': t['lat'] + (uy * m + ry * r) / 110540, 'longitude': t['lon'] + (ux * m + rx * r) / (111320 * k), 'accuracy': 4}
SH4 = "()=>JSON.parse(JSON.stringify((NBApp.state.round.scores.me[4]||{}).shots||[]))"
async def at(page, p): await page.context.set_geolocation(p); await page.wait_for_timeout(1300)
async def chip(page, club):
    sel = f'#clubChips button[data-c="{club}"]'
    if await page.locator(sel).count(): await page.click(sel); return 'chip'
    await page.click('#moreClubs'); await page.wait_for_timeout(250); await page.click(f'#clubGrid button[data-c="{club}"]'); return 'grid'
def fmt(s): return {k: (round(v['lat'], 6), round(v['lon'], 6)) if isinstance(v, dict) and 'lat' in v else v for k, v in s.items() if k in ('club', 'pos', 'end', 'aim', 'aimKind')} | {'ctx': s.get('ctx')}
async def main():
    async with app_with({'rt.course': COURSE, 'rt.me': {'name': 'Ethan', 'hcp': '18'}}, gps=('hole', 4, 0)) as (page, errors, reqs):
        await page.evaluate("NBApp.go(4)"); await page.wait_for_timeout(500)
        await at(page, pt(0))
        print('strip chips at tee:', await page.evaluate("[...document.querySelectorAll('#clubChips button')].map(b=>b.dataset.c||b.id)"))
        await page.screenshot(path=f'{SH}/v4_tee_strip.png')
        how = await chip(page, 'Driver'); await page.wait_for_timeout(300)
        print('shot bar:', await page.evaluate("!shotBar.classList.contains('hide')"), (await page.inner_text('#shotBar')).replace('\n', ' ')[:120])
        await page.screenshot(path=f'{SH}/v4_after_driver.png')
        await at(page, pt(235, 14))      # drive: 235 yds, 14 right
        await chip(page, '3 wood'); await page.wait_for_timeout(300)
        await at(page, pt(440, -6))      # 3 wood: 205 yds, ends 6 left
        await chip(page, 'PW'); await page.wait_for_timeout(300)
        s = await page.evaluate(SH4)
        for x in s: print('  ', fmt(x))
        tee = pt(0); p2 = pt(235, 14)
        print('driver pos==tee', abs(s[0]['pos']['lat'] - tee['latitude']) < 1e-7, 'driver end==fairway pos', abs(s[0]['end']['lat'] - p2['latitude']) < 1e-7, 'aimKinds', [x['aimKind'] for x in s])
        # undo exactness: snapshot, tag a 9 iron by mistake, undo via shot bar
        before = await page.evaluate("JSON.stringify(NBApp.state.round)")
        await chip(page, '9 iron'); await page.wait_for_timeout(200); await page.click('#sbUndo'); await page.wait_for_timeout(200)
        after = await page.evaluate("JSON.stringify(NBApp.state.round)")
        print('undo restores exactly:', before == after)
        # walk onto the green: PW ended 8 yds short-right of centre: "Ball here"
        await at(page, pt(522, 3))
        print('strip on green:', await page.evaluate("[...document.querySelectorAll('#clubChips button')].map(b=>b.dataset.c||b.id)"))
        if await page.locator('#ballHere').count():
            await page.click('#ballHere'); await page.wait_for_timeout(200); print('ball here toast:', await page.inner_text('#toastTxt'))
        s = await page.evaluate(SH4); print('PW end set:', s[-1]['club'], s[-1]['end'] is not None)
        await page.screenshot(path=f'{SH}/v4_on_green.png')
        # score with putts via sheet
        await page.click('#scoreBtn'); await page.wait_for_timeout(200); await page.click('#ssScore .chip[data-v="5"]'); await page.click('#ssPutts .chip[data-v="2"]'); await page.evaluate("NBApp.closeSheets()")
        # extractShots / models
        ex = await page.evaluate("()=>NBDisp.extractShots([NBApp.state.round],NBApp.state.course,NBStore.pref('bag',null),18).map(s=>({club:s.club,dist:Math.round(s.dist),intended:Math.round(s.intended),along:Math.round(s.along),lateral:+(s.lateral||0).toFixed(1),aimKind:s.aimKind,w:s.weight,forDist:s.forDist,forLat:s.forLat}))")
        print('extractShots:'); [print('  ', e) for e in ex]
        # ---- hole 5: putts entered from the NEXT tee (typical) — what end does the approach get?
        await page.evaluate("NBApp.go(5)"); await page.wait_for_timeout(300)
        H5 = COURSE['holes'][4]
        await page.context.set_geolocation({'latitude': H5['tee']['lat'], 'longitude': H5['tee']['lon'], 'accuracy': 4}); await page.wait_for_timeout(1200)
        await chip(page, 'Driver'); await page.wait_for_timeout(200)
        lat, lon = harness.gps_for(('hole', 5, 250)); await page.context.set_geolocation({'latitude': lat, 'longitude': lon, 'accuracy': 4}); await page.wait_for_timeout(1200)
        await chip(page, '9 iron'); await page.wait_for_timeout(200)
        H6 = COURSE['holes'][5]; await page.context.set_geolocation({'latitude': H6['tee']['lat'], 'longitude': H6['tee']['lon'], 'accuracy': 4}); await page.wait_for_timeout(1200)
        await page.evaluate("NBApp.go(5)"); await page.click('#scoreBtn'); await page.wait_for_timeout(200); await page.click('#ssPutts .chip[data-v="2"]'); await page.evaluate("NBApp.closeSheets()")
        s5 = await page.evaluate("()=>NBApp.state.round.scores.me[5].shots.map(s=>({club:s.club,end:s.end,ctx:s.ctx}))")
        print('hole 5 approach after putts entered on hole-6 tee:', s5[-1], '| equals green centre:', s5[-1]['end'] and abs(s5[-1]['end']['lat'] - H5['center']['lat']) < 1e-9)
        ex5 = await page.evaluate("()=>NBDisp.extractShots([NBApp.state.round],NBApp.state.course,null,18).filter(s=>s.hole===5).map(s=>({club:s.club,lateral:+(s.lateral||0).toFixed(1),along:Math.round(s.along),w:s.weight}))")
        print('  extracted (counted as a perfect shot?):', ex5)
        # ---- far GPS: no position, no end on previous
        await page.evaluate("NBApp.go(6)"); await page.context.set_geolocation({'latitude': 37.0, 'longitude': -122.0, 'accuracy': 4}); await page.wait_for_timeout(1200)
        await chip(page, '7 iron'); await page.wait_for_timeout(200); await chip(page, '8 iron'); await page.wait_for_timeout(200)
        print('far GPS hole 6 shots:', await page.evaluate("()=>NBApp.state.round.scores.me[6].shots.map(s=>[s.club,s.pos,s.end,s.aim])"), '| bar:', (await page.inner_text('#sbTxt')))
        # ---- shots sheet on hole 4: change club, don't count, move, delete
        await page.evaluate("NBApp.go(4)"); await at(page, pt(522, 3))
        await page.click('#tagBtn'); await page.wait_for_timeout(300)
        await page.screenshot(path=f'{SH}/v4_shots_sheet.png')
        rows = page.locator('#shotList .shot-row')
        print('sheet rows:', await rows.count(), [t.replace('\n', ' ') for t in await rows.all_inner_texts()])
        await rows.nth(1).locator('[data-act="club"]').click(); await page.wait_for_timeout(150); await page.click('#clubGrid button[data-c="5 wood"]'); await page.wait_for_timeout(150)
        await rows.nth(1).locator('[data-act="ex"]').click(); await page.wait_for_timeout(150)
        s = await page.evaluate(SH4); print('after change club + dont count:', s[1]['club'], s[1]['ctx'])
        # move shot 2 (5 wood) to a map tap
        await rows.nth(1).locator('[data-act="move"]').click(); await page.wait_for_timeout(300)
        await page.touchscreen.tap(200, 420); await page.wait_for_timeout(400)
        s = await page.evaluate(SH4); print('moved: shot2 pos', s[1]['pos'], '| shot1 end == shot2 pos:', s[0]['end'] == {'lat': s[1]['pos']['lat'], 'lon': s[1]['pos']['lon']}, '| toast', await page.inner_text('#toastTxt'))
        # delete shot 2: shot1.end should become shot3.pos
        await page.click('#tagBtn'); await page.wait_for_timeout(300)
        await page.locator('#shotList .shot-row').nth(1).locator('[data-act="del"]').click(); await page.wait_for_timeout(200)
        s = await page.evaluate(SH4); print('after delete: clubs', [x['club'] for x in s], '| shot1.end == new shot2.pos:', s[0]['end'] == {'lat': s[1]['pos']['lat'], 'lon': s[1]['pos']['lon']})
        await page.click('#toastAct'); await page.wait_for_timeout(200)
        print('undo delete -> clubs', [x['club'] for x in await page.evaluate(SH4)])
        await page.evaluate("NBApp.closeSheets()")
        # map ellipse present?
        await page.wait_for_timeout(400)
        print('map dispersion g:', await page.evaluate("!!document.querySelector('#map g[data-role=dispersion]')"), '| label:', await page.evaluate("(document.querySelector('#map g[data-role=disp-label]')||{}).textContent"), '| chip:', await page.inner_text('#dispLab'))
        await page.evaluate("NBApp.go(4)"); await at(page, pt(150))
        await page.screenshot(path=f'{SH}/v4_disp_map.png')
        # stats → dispersion
        await page.evaluate("NBApp.show('stats')"); await page.wait_for_timeout(400); await page.click('#statsTabs button[data-t="disp"]'); await page.wait_for_timeout(500)
        print('disp note:', await page.inner_text('#dispNote'))
        cards = await page.locator('#dispGrid .disp-card').all_inner_texts(); print('cards:', [c.replace('\n', ' ') for c in cards[:4]])
        print('dots in Driver card:', await page.evaluate("[...document.querySelectorAll('#dispGrid .disp-card')].find(c=>c.querySelector('b').textContent==='Driver').querySelectorAll('circle').length"))
        await page.screenshot(path=f'{SH}/v4_stats_disp.png', full_page=True)
        print('errors', errors)
asyncio.run(main())
