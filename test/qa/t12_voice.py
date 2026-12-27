"""v4 voice: mock /api/voice with realistic action arrays; failure fallbacks; HTML injection from a hostile response."""
import asyncio, json, datetime
from common import *
H = COURSE['holes'][3]
SC = "n=>JSON.parse(JSON.stringify(NBApp.state.round.scores.me[n]||null))"
async def main():
    reply = {'mode': 'ok', 'actions': [], 'calls': []}
    async def api(route):
        req = route.request; body = json.loads(req.post_data or '{}') if req.method == 'POST' else {}
        reply['calls'].append({'method': req.method, 'transcript': body.get('transcript'), 'ctx': body.get('context')})
        m = reply['mode']
        if req.method == 'OPTIONS': return await route.fulfill(status=204, headers={'x-nobogeys-voice': 'ready'})
        if m == 'ok': return await route.fulfill(status=200, content_type='application/json', body=json.dumps({'actions': reply['actions'], 'model': 'mock', 'remaining': 99}))
        if m == '503': return await route.fulfill(status=503, content_type='application/json', body='{"error":"voice AI busy"}')
        if m == '429': return await route.fulfill(status=429, content_type='application/json', body='{"error":"Too many voice notes in a short time.","retryAfter":120}')
        if m == 'timeout': await asyncio.sleep(8); return await route.fulfill(status=200, content_type='application/json', body='{"actions":[]}')
        if m == 'garbage': return await route.fulfill(status=200, content_type='text/html', body='<html>oops</html>')
        return await route.abort()
    async with app_with({'rt.course': COURSE, 'rt.me': {'name': 'Ethan', 'hcp': '18'}}, gps=('hole', 4, 0)) as (page, errors, _):
        await page.route('**/api/voice', api)
        await page.evaluate("NBApp.go(4)"); await page.wait_for_timeout(800)
        async def say(t, actions=None, mode='ok', m='cmd', wait=400):
            reply['mode'] = mode
            if actions is not None: reply['actions'] = actions
            await page.evaluate("([t,m])=>NBApp.voice(t,m)", [t, m]); await page.wait_for_timeout(wait)
            bar = await page.evaluate("!shotBar.classList.contains('hide')")
            msg = await page.inner_text('#sbTxt') if bar else await page.inner_text('#toastTxt')
            return msg
        # 1 shot
        print('shot:', await say('hitting driver', [{'type': 'shot', 'club': 'Driver'}]), '|', [ (s['club'], bool(s['pos']), s['ctx']) for s in (await page.evaluate(SC, 4))['shots']])
        print('  request ctx sent:', json.dumps(reply['calls'][-1]['ctx'])[:200])
        # 2 note on last shot with exclude + lie
        lat, lon = harness.gps_for(('hole', 4, 230)); await page.context.set_geolocation({'latitude': lat, 'longitude': lon, 'accuracy': 4}); await page.wait_for_timeout(1200)
        print('note:', await say("don't count that one, a tree blocked my swing", [{'type': 'note', 'target': 'last', 'ctx': {'exclude': True, 'weight': 0, 'reason': 'tree blocked swing', 'obstruction': True}}], m='note'), '|', (await page.evaluate(SC, 4))['shots'][-1]['ctx'])
        # 3 shot + current-shot note (lie, weight .5)
        print('shot+note:', await say('7 iron from deep fescue, count it half', [{'type': 'shot', 'club': '7 iron'}, {'type': 'note', 'target': 'current', 'ctx': {'lie': 'fescue', 'weight': 0.5, 'reason': 'deep fescue'}}]))
        sh = (await page.evaluate(SC, 4))['shots']; print('   shots:', [(s['club'], s['ctx']) for s in sh], '| driver.end set by 7i pos:', bool(sh[0]['end']))
        # 4 aim
        print('aim:', await say('I was aiming at the left edge', [{'type': 'aim', 'where': 'left-edge'}]), '|', (await page.evaluate(SC, 4))['shots'][-1]['aimKind'])
        # 5 score + putts
        print('score+putts:', await say('made a six, two putts', [{'type': 'score', 'score': 6}, {'type': 'putts', 'n': 2}]), '|', {k: v for k, v in (await page.evaluate(SC, 4)).items() if k != 'shots'})
        # 6 undo
        print('undo:', await say('scratch that', [{'type': 'undo'}]), '|', {k: v for k, v in (await page.evaluate(SC, 4)).items() if k != 'shots'})
        # 7 nav
        print('nav:', await say('next hole', [{'type': 'nav', 'delta': 1}]), '| cur', await page.evaluate("NBApp.state.cur"))
        await page.evaluate("NBApp.go(4)")
        # 8 unknown
        print('unknown:', await say('write me a poem', [{'type': 'unknown', 'say': 'I can only log golf shots and scores.'}]))
        # 9 failures → local fallback, transcript stored
        for mode in ('503', '429', 'garbage', 'abort'):
            await page.evaluate("Object.assign(NBVoice._state,{limitedUntil:0,ok:true,at:0})"); c0 = len(reply['calls'])
            n0 = len((await page.evaluate(SC, 4))['shots'])
            msg = await say('8 iron', None, mode=mode)
            sh = (await page.evaluate(SC, 4))['shots']
            print(f'fallback {mode}: server hit {len(reply["calls"])-c0},', msg, '| new shot', len(sh) > n0 and sh[-1]['club'], '| transcript kept:', sh[-1]['ctx'].get('transcript'))
            if mode == '429': print('    status:', await page.evaluate("NBVoice.status()"), '| 2nd call within limit window hits server?', (await say('PW', None, mode='ok', wait=300)) and None, len(reply['calls']) - c0 - 1)
        print('  status after 429 (expect limitedUntil>0):', await page.evaluate("NBVoice.status()"))
        # timeout (6 s): new page state needed since 429 sets limitedUntil; reset internal state
        await page.evaluate("Object.assign(NBVoice._state,{limitedUntil:0,ok:true,at:0})")
        import time; t0 = time.time(); msg = await say('9 iron', None, mode='timeout', wait=100)
        await page.wait_for_timeout(6500); print(f'timeout fallback after {time.time()-t0:.1f}s:', await page.inner_text('#sbTxt'), (await page.evaluate(SC, 4))['shots'][-1]['club'])
        # offline note: local reader
        await page.context.set_offline(True)
        msg = await say("ignore that, ball was way above my feet in the fescue", None, mode='abort', m='note')
        print('offline note:', msg, '|', (await page.evaluate(SC, 4))['shots'][-1]['ctx'])
        await page.context.set_offline(False)
        # 10 HTML injection via hostile server response
        await page.evaluate("Object.assign(NBVoice._state,{limitedUntil:0,ok:true,at:0})")
        X = '<img src=x onerror="window.__xss=(window.__xss||0)+1">'
        hostile = [
            [{'type': 'score', 'score': X}],
            [{'type': 'putts', 'n': X}],
            [{'type': 'penalty', 'n': X}],
            [{'type': 'shot', 'club': X}],
            [{'type': 'unknown', 'say': X}],
            [{'type': 'note', 'target': 'last', 'ctx': {'reason': X, 'note': X, 'lie': X}}],
            [{'type': 'aim', 'where': X}],
            [{'type': 'fairway', 'value': X}],
            [{'type': 'nav', 'hole': X}],
        ]
        for acts in hostile:
            await page.evaluate("NBApp.go(4)")
            before = await page.evaluate("window.__xss||0")
            try: msg = await say('x', acts, wait=300)
            except Exception as e: print('  hostile', acts[0]['type'], 'THREW', str(e).split('\n')[0][:120]); continue
            after = await page.evaluate("window.__xss||0")
            imgs = await page.evaluate("document.querySelectorAll('#toastTxt img,#sbTxt img').length")
            print(f"  hostile {acts[0]['type']}: xss fired {after-before}, <img> in toast/bar {imgs}")
        await page.evaluate("NBApp.go(4)"); await page.click('#tagBtn'); await page.wait_for_timeout(300)
        print('  xss after opening shots sheet:', await page.evaluate("window.__xss||0"), '| stored score on hole 4:', repr((await page.evaluate(SC, 4))['score']))
        await page.screenshot(path=f'{SH}/v4_voice_hostile.png')
        await page.evaluate("NBApp.closeSheets()"); await page.evaluate("NBApp.show('card')"); await page.wait_for_timeout(300)
        print('  xss after card:', await page.evaluate("window.__xss||0"), '| card row 4:', (await page.inner_text('#cardTbl tr[data-h="4"]')).replace('\t', ' '))
        await page.evaluate("NBApp.show('stats')"); await page.wait_for_timeout(300); await page.click('#statsTabs button[data-t="disp"]'); await page.wait_for_timeout(400)
        print('  xss after stats:', await page.evaluate("window.__xss||0"))
        print('errors', errors[:6])
asyncio.run(main())
