"""Senior designer (screens): scorecard / finish / stats / setup states.
Usage: python3 shots.py [se] [proto]
  proto -> serve index.html/css/js from test/design/screens/proto/ (copies with fixes) instead of the app files.
"""
import asyncio, sys, json, os, random
sys.path.insert(0, '/home/claude/nobogeys/test'); sys.path.insert(0, '/home/claude/nobogeys/test/design')
from harness import open_app, COURSE, ROOT
OUT = os.path.join(ROOT, 'test/shots/design/screens')
SE = 'se' in sys.argv[1:]; PROTO = 'proto' in sys.argv[1:]
W, H = (375, 667) if SE else (390, 844)
SFX = ('_proto' if PROTO else '') + ('_se' if SE else '')
PDIR = os.path.join(ROOT, 'test/design/screens/proto')

async def protoify(page):
    if not PROTO: return
    for rel in ('index.html', 'css/app.css', 'js/app.js'):
        p = os.path.join(PDIR, rel)
        if not os.path.exists(p): continue
        body = open(p, 'rb').read(); ct = 'text/html' if rel.endswith('html') else 'text/css' if rel.endswith('css') else 'application/javascript'
        def mk(body, ct):
            async def h(route): await route.fulfill(status=200, body=body, headers={'Content-Type': ct})
            return h
        await page.route('**/' + rel, mk(body, ct))
    await page.reload(); await page.wait_for_timeout(1500)

async def shot(page, name, full=False):
    await page.wait_for_timeout(450)
    await page.screenshot(path=f'{OUT}/{name}{SFX}.png'); print('shot', name + SFX)

PARS = {str(h['n']): h['par'] for h in COURSE['holes']}
CENT = {str(h['n']): h['center'] for h in COURSE['holes']}
def mk_round(i, rnd, n=18, date=None):
    sc = {}
    for h in COURSE['holes'][:n]:
        p = h['par']; d = rnd.choices([-1, 0, 1, 2, 3], [1, 6 + i // 3, 7, 3, 1])[0]
        putts = rnd.choice([1, 2, 2, 2, 3]); fw = None if p == 3 else rnd.choice(['hit', 'hit', 'left', 'right'])
        sc[str(h['n'])] = {'score': p + d, 'putts': putts, 'fw': fw, 'pen': 1 if d >= 3 else 0, 'shots': []}
    return {'id': f'seed{i}', 'date': date or f'2026-{(i // 4) + 7:02d}-{(i * 7) % 27 + 1:02d}', 'courseId': COURSE['id'], 'courseName': COURSE['name'],
            'tee': '', 'players': [{'id': 'me', 'name': 'Ethan', 'hcp': '18.4'}], 'scores': {'me': sc}, 'pars': PARS, 'centers': CENT}

async def main():
    # ---------- 0. first launch after migration with an old (Dec 20) round ----------
    async with open_app(seed_old=True, width=W, height=H) as (page, _, errors):
        await protoify(page); await page.wait_for_timeout(300); await shot(page, 'boot_old_round')
        await page.click('#tabs [data-v=stats]'); await page.wait_for_timeout(600); await shot(page, 'boot_old_round_stats')
    # ---------- 1. old data: card, stale-round, edit past hole, new-round confirm ----------
    async with open_app(seed_old=True, width=W, height=H) as (page, _, errors):
        await page.evaluate("async()=>{await NBStore.ready;const r=await NBStore.getRound();const d=new Date();r.date=d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');await NBStore.saveRound(r)}")
        await page.reload(); await page.wait_for_timeout(1200)
        await protoify(page); await page.wait_for_timeout(800)
        await page.click('#tabs [data-v=card]'); await shot(page, 'card_partial')
        await page.click('#cardTbl tr[data-h="2"]'); await shot(page, 'card_edit_hole2')
        await page.keyboard.press('Escape'); await page.wait_for_timeout(300)
        await page.click('#newRoundBtn'); await shot(page, 'card_newround_confirm')
        await page.keyboard.press('Escape'); await page.wait_for_timeout(300)
        await page.click('#finishBtn'); await page.wait_for_timeout(400); await shot(page, 'card_finish_partial')
        await page.keyboard.press('Escape'); await page.wait_for_timeout(300)
        # stats with only an in-progress round (0 saved)
        await page.keyboard.press('Escape')
        await page.click('#tabs [data-v=stats]'); await page.wait_for_timeout(600); await shot(page, 'stats_live_only')
        st = await page.evaluate("[document.getElementById('vStats').scrollTop, getComputedStyle(document.querySelector('#vStats .page-head')).opacity, document.getElementById('statsSub').textContent]")
        print('stats scrollTop/opacity/sub', st)
        await page.evaluate("document.getElementById('vStats').scrollTop=0"); await shot(page, 'stats_live_only_top')
        print('ERR1', errors)

    # ---------- 2. full 18 on card + finish ----------
    async with open_app(seed_old=True, width=W, height=H) as (page, _, errors):
        await protoify(page)
        r = mk_round(99, random.Random(5), 18, '2026-12-26'); r['id'] = 'cur1'; del r['pars']; del r['centers']
        await page.evaluate("async r=>{await NBStore.saveRound(r)}", r); await page.reload(); await page.wait_for_timeout(1500)
        await page.click('#tabs [data-v=card]'); await shot(page, 'card_full_top')
        await page.evaluate("document.getElementById('vCard').scrollTop=99999"); await shot(page, 'card_full_bottom')
        await page.click('#finishBtn'); await page.wait_for_timeout(500); await shot(page, 'summary_full')
        await page.evaluate("document.getElementById('sumSheet').scrollTop=999"); await shot(page, 'summary_full_bottom')
        # close with X, then edit a hole after saving -> does saved copy update?
        await page.click('#sumSheet [data-close]'); await page.wait_for_timeout(300)
        await page.evaluate("document.getElementById('vCard').scrollTop=0")
        await page.click('#cardTbl tr[data-h="1"]'); await page.click('#ssScore .chip[data-v="3"]'); await page.wait_for_timeout(300)
        await page.keyboard.press('Escape'); await page.wait_for_timeout(300)
        saved = await page.evaluate("async()=>{const l=await NBStore.listRounds();const r=l.find(x=>x.id==='cur1');return r&&r.scores.me['1'].score}")
        print('saved hole1 after edit-after-finish (was not 3?):', saved)
        await shot(page, 'card_after_finish_edit')
        print('ERR2', errors)

    # ---------- 3. many rounds stats ----------
    async with open_app(seed_old=True, width=W, height=H) as (page, _, errors):
        await protoify(page)
        rnd = random.Random(7)
        rs = [mk_round(i, rnd, 9 if i in (3, 8) else 18) for i in range(14)]
        await page.evaluate("async rs=>{for(const r of rs)await NBStore.saveFinishedRound(r)}", rs)
        await page.click('#tabs [data-v=stats]'); await page.wait_for_timeout(800)
        await page.evaluate("document.getElementById('vStats').scrollTop=0"); await shot(page, 'stats_many_top')
        await page.evaluate("document.getElementById('vStats').scrollTop=600"); await shot(page, 'stats_many_mid')
        await page.evaluate("document.getElementById('vStats').scrollTop=99999"); await shot(page, 'stats_many_bottom')
        rows = await page.query_selector_all('#roundList .row[data-r]')
        if rows:
            await rows[0].click(); await page.wait_for_timeout(400); await shot(page, 'round_sheet')
            await page.click('#rsDel'); await page.wait_for_timeout(400); await shot(page, 'round_delete_confirm')
        await page.keyboard.press('Escape')
        await page.click('#tabs [data-v=setup]'); await page.wait_for_timeout(1200); await shot(page, 'setup_top')
        await page.click('#libList [data-redl]'); await page.wait_for_timeout(400); await shot(page, 'setup_redownload_confirm')
        await page.keyboard.press('Escape'); await page.wait_for_timeout(200)
        await page.evaluate("document.getElementById('vSetup').scrollTop=99999"); await shot(page, 'setup_bottom')
        print('ERR3', errors)

    # ---------- 4. setup: errors ----------
    for case, status, body in [('badkey', 401, {'error': {'message': 'Invalid API key'}}), ('quota', 402, {'error': {'message': 'Insufficient balance'}}), ('network', None, None)]:
        async with open_app(seed_old=True, width=W, height=H) as (page, _, errors):
            await protoify(page)
            if status:
                def mkh(status, body):
                    async def h(route): await route.fulfill(status=status, body=json.dumps(body), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
                    return h
                await page.route('**/v1/tools/**', mkh(status, body))
            await page.click('#tabs [data-v=setup]'); await page.wait_for_timeout(400)
            await page.fill('#cq', 'Davis golf'); await page.click('#searchBtn'); await page.wait_for_timeout(1200)
            await page.evaluate("document.getElementById('results').scrollIntoView({block:'center'})"); await shot(page, 'setup_err_' + case)
    # ---------- 5. setup: load progress + friend first run ----------
    async with open_app(seed_old=True, width=W, height=H) as (page, _, errors):
        await protoify(page)
        calls = {'n': 0}
        async def ok(route):
            u = route.request.url; calls['n'] += 1
            d = {'results': [{'courseId': 'c9', 'name': 'Davis Golf Course', 'city': 'Davis', 'state': 'CA'}, {'courseId': 'c8', 'name': 'Wildhorse Golf Club', 'city': 'Davis', 'state': 'CA'}]} if 'search' in u else {'holes': [{'number': i, 'par': 4} for i in range(1, 19)]} if 'list_holes' in u else {}
            await asyncio.sleep(0.3)
            await route.fulfill(status=200, body=json.dumps({'data': d}), headers={'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*'})
        await page.route('**/v1/tools/**', ok)
        await page.click('#tabs [data-v=setup]'); await page.wait_for_timeout(400)
        await page.fill('#cq', 'Davis'); await page.click('#searchBtn'); await page.wait_for_timeout(900)
        await page.evaluate("document.getElementById('results').scrollIntoView({block:'center'})"); await shot(page, 'setup_results')
        await page.click('#results button[data-i="0"]'); await page.wait_for_timeout(5000); await shot(page, 'setup_loading')
    async with open_app(width=W, height=H) as (page, _, errors):
        await protoify(page)
        await page.click('#tabs [data-v=setup]'); await page.wait_for_timeout(500); await shot(page, 'setup_firstrun')
        await page.click('#tabs [data-v=card]'); await shot(page, 'card_nocourse')
        await page.click('#tabs [data-v=stats]'); await shot(page, 'stats_nocourse')
        print('ERR5', errors)

asyncio.run(main())
