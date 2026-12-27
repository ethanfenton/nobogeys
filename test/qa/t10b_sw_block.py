"""SW offline flow with a single route handler whose 'offline' flag aborts every tile (page AND service-worker requests)."""
import asyncio, json, datetime
from common import *
from playwright.async_api import async_playwright
R2 = dict(ROUND, date=datetime.date.today().isoformat())
async def main():
    port = harness.serve(); base = f'http://127.0.0.1:{port}'
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        lat, lon = harness.gps_for(('hole', 4, 160))
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=3, is_mobile=True, has_touch=True, service_workers='allow',
                                  geolocation={'latitude': lat, 'longitude': lon, 'accuracy': 4}, permissions=['geolocation'])
        st = {'off': False, 'tile_net': 0, 'tile_blocked': 0, 'app_blocked': 0}
        async def route(r):
            u = r.request.url; t = harness.parse_tile(u) if 'arcgisonline' in u else None
            if t:
                if st['off']: st['tile_blocked'] += 1; return await r.abort('internetdisconnected')
                st['tile_net'] += 1
                return await r.fulfill(status=200, body=harness.render_tile(*t), headers={'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*'})
            if u.startswith(base):
                if st['off']: st['app_blocked'] += 1; return await r.abort('internetdisconnected')
                return await r.continue_()
            return await r.abort()
        await ctx.route('**/*', route)
        page = await ctx.new_page(); errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        await page.goto(base + '/test/blank.html')
        await page.evaluate("([c,r])=>{localStorage.clear();localStorage.setItem('rt.course',JSON.stringify(c));localStorage.setItem('rt.round2',JSON.stringify(r));localStorage.setItem('rt.hole','4')}", [COURSE, R2])
        await page.goto(base + '/index.html'); await page.wait_for_timeout(2000)
        await page.evaluate("navigator.serviceWorker.ready"); await page.reload(); await page.wait_for_timeout(1500)
        print('controlled', await page.evaluate("!!navigator.serviceWorker.controller"))
        for n in (4, 5): await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(1500)
        n0 = st['tile_net']; print('tile network fetches while browsing holes 4-5 (online):', n0)
        # 1) prefetch via the UI button, measure network fetches vs list size (SW + storage both fetch?)
        await page.evaluate("NBApp.show('setup')"); await page.wait_for_timeout(800)
        print('offline sub before:', await page.inner_text('#offlineSub'))
        urls = await page.evaluate("NBMap.tileURLsForCourse(NBApp.state.course)")
        await page.click('#offlineBtn')
        for i in range(60):
            await page.wait_for_timeout(1000)
            if 'Saved' in await page.inner_text('#offlineSub') or 'saved' in await page.inner_text('#offlineSub'): break
        print('prefetch list', len(urls), '| new tile fetches', st['tile_net'] - n0, '| sub:', await page.inner_text('#offlineSub'))
        await page.evaluate("NBApp.show('play')")
        # 2) offline relaunch
        st['off'] = True
        try:
            await page.goto(base + '/index.html'); await page.wait_for_timeout(3000)
            s = await page.evaluate("()=>({course:NBApp.state.course&&NBApp.state.course.name,cur:NBApp.state.cur,scored:Object.keys(NBApp.state.round.scores.me)})")
            print('offline relaunch OK:', s, 'app requests blocked (served by SW after):', st['app_blocked'])
        except Exception as e:
            print('offline relaunch FAILED', e)
        bad = []
        for n in range(1, 19):
            b0 = st['tile_blocked']; await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(900)
            im = await page.evaluate("()=>{const im=[...document.querySelectorAll('#map img')];return [im.length, im.filter(i=>i.classList.contains('on')).length]}")
            if st['tile_blocked'] - b0: bad.append((n, st['tile_blocked'] - b0, im))
        print('offline holes with blocked tile requests:', bad)
        await page.evaluate("NBApp.go(9)"); await page.wait_for_timeout(1200); await page.screenshot(path=f'{SH}/sw_offline_dpr3_h9.png')
        # 3) app loads when network is "lie-fi" (hangs) — simulate slow app files: measure time to boot
        st['off'] = False
        async def slow(r):
            u = r.request.url
            if u.startswith(base) and not 'arcgis' in u: await asyncio.sleep(6); return await r.continue_()
            return await r.fallback()
        await ctx.route('**/*.js', slow)
        import time; t = time.time()
        await page.goto(base + '/index.html', wait_until='load', timeout=60000)
        print(f'lie-fi (6s server delay) relaunch to load event: {time.time()-t:.1f}s')
        print('errors', errors[:5])
        await b.close()
asyncio.run(main())
