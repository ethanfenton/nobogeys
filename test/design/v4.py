"""v4 flows: club strip shot logging while walking, shot bar toggles, AI voice note, ball here, shots sheet, dispersion stats, bag."""
import asyncio, sys, json, os
sys.path.insert(0, '/home/claude/nobogeys/test'); sys.path.insert(0, '/home/claude/nobogeys/test/design')
from harness import open_app, gps_for
from shoot import stubify
OUT = '/home/claude/nobogeys/test/shots/design/v4'
def ok(c, m): print(('PASS ' if c else 'FAIL ') + m); return c

async def mock_voice(route):
    req = route.request
    if req.method == 'OPTIONS':
        return await route.fulfill(status=204, headers={'x-nobogeys-voice': 'ready', 'Access-Control-Expose-Headers': 'x-nobogeys-voice'})
    b = json.loads(req.post_data or '{}'); t = b.get('transcript', '').lower(); acts = []
    if 'tree' in t: acts.append({'type': 'note', 'target': 'last', 'ctx': {'exclude': True, 'obstruction': True, 'reason': 'tree blocked swing'}})
    elif 'fescue' in t: acts.append({'type': 'note', 'target': 'last', 'ctx': {'lie': 'fescue', 'weight': 0.5, 'reason': 'deep fescue'}})
    elif 'iron' in t: acts.append({'type': 'shot', 'club': '7 iron'})
    else: acts.append({'type': 'unknown', 'say': 'Didn’t catch that'})
    await route.fulfill(status=200, body=json.dumps({'actions': acts, 'model': 'mock', 'remaining': 118}), headers={'Content-Type': 'application/json'})

async def main(se=False):
    W, H = (375, 667) if se else (390, 844); sfx = '_se' if se else ''; res = []
    async with open_app(seed_old=True, gps=('hole', 4, 2), width=W, height=H) as (page, _, errors):
        await page.route('**/api/voice', mock_voice)
        await stubify(page, voice=False); await page.wait_for_timeout(1200)
        await page.evaluate("NBApp.go(4)"); await page.wait_for_timeout(300)
        if await page.locator('#toast').is_visible(): await page.click('#toastTxt')
        await page.wait_for_timeout(600)
        await page.screenshot(path=f'{OUT}/play_tee{sfx}.png')
        st = lambda: page.evaluate("JSON.parse(JSON.stringify(NBApp.state.round.scores.me['4']||{}))")
        res.append(ok(await page.locator('#dispToggle, #clubChips').count() == 0, 'no dispersion toggle / club strip on the map screen'))
        # walk 235 yds to the ball, then track the shot you just hit (start = tee, end = here)
        la, lo = gps_for(('hole', 4, 235)); await page.context.set_geolocation({'latitude': la, 'longitude': lo, 'accuracy': 4}); await page.wait_for_timeout(1200)
        await page.click('#trackBtn'); await page.wait_for_timeout(200)
        sub = await page.text_content('#trSub'); res.append(ok(sub == 'From the tee', f'first shot starts at the tee: {sub}'))
        sug = await page.get_attribute('#trGrid button.is-sug', 'data-c'); res.append(ok(bool(sug), f'suggested club for 233 yds: {sug}'))
        await page.click('#trGrid button.is-sug'); await page.wait_for_timeout(200)
        s = await st(); res.append(ok(len(s.get('shots', [])) == 0, 'one tap only selects (no shot logged)'))
        await page.screenshot(path=f'{OUT}/confirm{sfx}.png')
        await page.click('#trSave'); await page.wait_for_timeout(300)
        s = await st(); sh = s['shots'][0]; res.append(ok(sh['pos'] and sh['end'] and sh['aim'] and sh.get('startSource') == 'tee', 'tracked: start = tee, end = GPS, aim inferred'))
        await page.screenshot(path=f'{OUT}/shotbar{sfx}.png')
        # walk on to the green and track the second shot (start = first shot's end)
        la, lo = gps_for(('hole', 4, 520)); await page.context.set_geolocation({'latitude': la, 'longitude': lo, 'accuracy': 4}); await page.wait_for_timeout(1200)
        await page.click('#trackBtn'); sub = await page.text_content('#trSub'); res.append(ok('From your last shot' in sub, f'second shot starts at last end: {sub}'))
        await page.click('#trGrid button >> nth=0'); await page.click('#trSave'); await page.wait_for_timeout(300)
        s = await st(); res.append(ok(len(s['shots']) == 2 and s['shots'][1]['pos'] == {**s['shots'][0]['end'], 'acc': None} and s['shots'][1]['end'], 'second shot chains from the first end'))
        await page.click('#sbEx'); s = await st(); res.append(ok(s['shots'][1]['ctx'].get('exclude') is True, "Don't count toggle"))
        await page.click('#sbEx'); s = await st(); res.append(ok(not s['shots'][1]['ctx'].get('exclude'), "Don't count toggles back"))
        await page.screenshot(path=f'{OUT}/walk_second{sfx}.png')
        await page.evaluate("NBApp.voice('dont count that a tree blocked my swing','note')"); await page.wait_for_timeout(500)
        s = await st(); c = s['shots'][1]['ctx']; res.append(ok(c.get('exclude') and 'tree' in c.get('transcript', ''), f'AI note applied + transcript kept: {c}'))
        txt = await page.text_content('#toastTxt'); res.append(ok('not counted' in txt, f'confirmation: {txt}'))
        await page.screenshot(path=f'{OUT}/voice_note{sfx}.png')
        await page.click('#scoreBtn'); await page.wait_for_timeout(300); await page.screenshot(path=f'{OUT}/hole_panel{sfx}.png')
        await page.click('.shot-row >> nth=0 >> [data-act=club]'); await page.click('#clubGrid button[data-c="3 wood"]'); await page.wait_for_timeout(200)
        s = await st(); res.append(ok(s['shots'][0]['club'] == '3 wood', 'change club in shots sheet'))
        await page.evaluate("NBApp.closeSheets()"); await page.wait_for_timeout(300)
        # offline fallback note
        await page.unroute('**/api/voice'); await page.route('**/api/voice', lambda r: r.abort())
        await page.evaluate("NBApp.voice('bad lie deep in the fescue','note')"); await page.wait_for_timeout(800)
        s = await st(); c = s['shots'][1]['ctx']; res.append(ok(c.get('lie') == 'fescue', f'offline note fallback: {c}'))
        await page.click('#tabs [data-v=stats]'); await page.click('#statsTabs [data-t=disp]'); await page.wait_for_timeout(400)
        await page.screenshot(path=f'{OUT}/stats_disp{sfx}.png', full_page=False)
        n = await page.locator('.disp-card').count(); res.append(ok(n >= 10, f'dispersion cards: {n}'))
        await page.click('#bagBtn2'); await page.wait_for_timeout(300); await page.screenshot(path=f'{OUT}/bag{sfx}.png')
        await page.fill('#bagList input[data-c="7 iron"]', '152'); await page.dispatch_event('#bagList input[data-c="7 iron"]', 'change')
        b = await page.evaluate("NBStore.pref('bag')"); res.append(ok(any(x['club'] == '7 iron' and x['dist'] == 152 for x in b), 'bag saved'))
        await page.evaluate("NBApp.closeSheets()")
        await page.click('#tabs [data-v=setup]'); await page.wait_for_timeout(600)
        await page.evaluate("document.getElementById('voiceStatus').scrollIntoView({block:'center'})"); await page.wait_for_timeout(200)
        await page.screenshot(path=f'{OUT}/setup_voice{sfx}.png')
        await page.click('#tabs [data-v=play]'); await page.evaluate("document.getElementById('sunToggle')")
        res.append(ok(errors == [], f'no errors: {errors}'))
    print('ALL PASS' if all(res) else 'SOME FAILED')
asyncio.run(main(len(sys.argv) > 1 and sys.argv[1] == 'se'))
