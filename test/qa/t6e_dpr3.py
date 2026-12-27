"""Offline coverage at the real iPhone DPR (3): prefetch, block tiles, reload, visit every hole in hole + green view."""
import asyncio, json, datetime
from common import *
from playwright.async_api import async_playwright
async def run(w, h):
    port = harness.serve(); base = f'http://127.0.0.1:{port}'
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=3, is_mobile=True, has_touch=True, service_workers='block')
        block = {'on': False}; failed = []; net = []
        async def route(r):
            u = r.request.url
            t = harness.parse_tile(u) if 'arcgisonline' in u else None
            if t:
                if block['on']: failed.append(u); return await r.abort()
                net.append(u); return await r.fulfill(status=200, body=harness.render_tile(*t), headers={'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*'})
            if u.startswith(base): return await r.continue_()
            return await r.abort()
        await ctx.route('**/*', route)
        page = await ctx.new_page()
        await page.goto(base + '/test/blank.html')
        await page.evaluate("c=>{localStorage.clear();localStorage.setItem('rt.course',JSON.stringify(c))}", COURSE)
        await page.goto(base + '/index.html'); await page.wait_for_timeout(1500)
        urls = await page.evaluate("NBMap.tileURLsForCourse(NBApp.state.course)")
        await page.evaluate("u=>NBStore.prefetchTiles(u)", urls)
        live = set()
        block['on'] = True; await page.reload(); await page.wait_for_timeout(1200)
        miss = []
        for n in range(1, 19):
            failed.clear(); await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(700)
            a = len(set(failed))
            await page.evaluate("viewBtn.click()"); await page.wait_for_timeout(700)
            g = len(set(failed)) - a
            await page.evaluate("viewBtn.click()"); await page.wait_for_timeout(300)
            if a or g: miss.append((n, a, g))
        print(f'dpr3 {w}x{h}: prefetch {len(urls)} (~{len(urls)*20/1024:.1f} MB); holes missing tiles offline (hole view, green view):', miss)
        await page.evaluate("NBApp.go(9)"); await page.wait_for_timeout(800); await page.screenshot(path=f'{SH}/dpr3_offline_h9_{w}.png')
        await b.close()
async def main():
    for wh in ((375, 812), (393, 852), (440, 956)): await run(*wh)
asyncio.run(main())
