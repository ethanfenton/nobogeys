import asyncio, json, datetime
from common import *
R2 = dict(ROUND, date=datetime.date.today().isoformat())
async def main():
    async with open_app(sw=True, path='/test/blank.html', gps=('hole', 4, 160)) as (page, shots, errors):
        reqs = []; page.on('request', lambda r: reqs.append((r.url, r.frame is None if False else '')))
        swreqs = []
        page.context.on('request', lambda r: swreqs.append(r.url) if r.service_worker else None)
        await page.evaluate("([c,r])=>{localStorage.setItem('rt.course',JSON.stringify(c));localStorage.setItem('rt.round2',JSON.stringify(r));localStorage.setItem('rt.hole','4')}", [COURSE, R2])
        base = page.url.split('/test/')[0]
        await page.goto(base + '/index.html'); await page.wait_for_timeout(1500)
        ctl = await page.evaluate("navigator.serviceWorker.ready.then(()=>!!navigator.serviceWorker.controller)")
        print('controlled on first load:', ctl)
        await page.reload(); await page.wait_for_timeout(2000)
        print('controlled after reload:', await page.evaluate("!!navigator.serviceWorker.controller"))
        print('sw-originated requests so far:', len(swreqs), [u for u in swreqs if 'arcgis' in u][:2])
        for n in (4, 5, 6): await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(1200)
        keys = await page.evaluate("caches.keys()"); nt = await page.evaluate("caches.open('nb-tiles-v1').then(c=>c.keys()).then(k=>k.length)")
        print('caches', keys, 'tiles cached', nt)
        imgs = await page.evaluate("()=>{const im=[...document.querySelectorAll('#map img')];return [im.length, im.filter(i=>i.classList.contains('on')).length]}"); print('online hole 6 imgs', imgs)
        # offline relaunch
        await page.context.set_offline(True)
        await page.context.route('**/arcgisonline.com/**', lambda r: r.abort('internetdisconnected'))
        await page.goto(base + '/index.html'); await page.wait_for_timeout(3000)
        st = await page.evaluate("()=>({title:document.title, course:NBApp.state.course&&NBApp.state.course.name, cur:NBApp.state.cur, scored:Object.keys(NBApp.state.round.scores.me)})")
        print('offline relaunch:', st)
        for n in (4, 5, 6, 7, 15, 16):
            await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(1500)
            imgs = await page.evaluate("()=>{const im=[...document.querySelectorAll('#map img')];return [im.length, im.filter(i=>i.classList.contains('on')).length, im.filter(i=>i.src.startsWith('blob:')).length]}")
            print(f'  offline hole {n} imgs [total,on,blob]', imgs)
        print('tiles cached after offline browsing', await page.evaluate("caches.open('nb-tiles-v1').then(c=>c.keys()).then(k=>k.length)"), 'navigator.onLine', await page.evaluate('navigator.onLine'))
        await page.evaluate("NBApp.go(6)"); await page.wait_for_timeout(1500)
        await page.screenshot(path=f'{SH}/sw_offline_h6.png')
        await page.evaluate("NBApp.go(7)"); await page.wait_for_timeout(1500)
        await page.screenshot(path=f'{SH}/sw_offline_h7_unvisited.png')
        # score while offline then reload offline
        await page.evaluate("NBApp.go(4)"); await page.click('#scoreBtn'); await page.click('#scPlus'); await page.click('#scMinus'); await page.wait_for_timeout(300); await page.evaluate("NBApp.closeSheets()")  # v5 stepper: par 5 -> 6 -> 5
        await page.reload(); await page.wait_for_timeout(2500)
        print('offline reload keeps score:', await page.evaluate("JSON.stringify(NBApp.state.round.scores.me['4'])"))
        print('errors', [e for e in errors if 'INTERNET_DISCONNECTED' not in e][:6])
asyncio.run(main())
