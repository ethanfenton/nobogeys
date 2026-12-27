import asyncio, json
from common import *
async def run(w, h):
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 1}, width=w, height=h) as (page, errors, _):
        urls = await page.evaluate("NBMap.tileURLsForCourse(NBApp.state.course)")
        await page.evaluate("u=>NBStore.prefetchTiles(u)", urls)
        await page.context.route('**/arcgisonline.com/**', lambda r: r.abort())
        # fresh page so the in-memory blob index is empty (like reopening the app on course with no signal)
        await reload(page)
        res = []; failed = []
        page.on('requestfailed', lambda r: 'arcgis' in r.url and failed.append(r.url))
        for n in range(1, 19):
            failed.clear()
            await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(700)
            st = await page.evaluate("()=>{const im=[...document.querySelectorAll('#map img')].filter(i=>i.style.zIndex==='1');return [im.length,im.filter(i=>i.classList.contains('on')).length]}")
            if failed: res.append((n, len(failed), len(set(failed))))
        print(f'{w}x{h}: prefetch {len(urls)} tiles; holes with missing hi-res tiles offline:', res)
        await page.evaluate("NBApp.go(%d)" % (res[0][0] if res else 1)); await page.wait_for_timeout(800)
        await page.screenshot(path=f'{SH}/offline_{w}x{h}.png')
        print(' errors', errors)
async def main():
    for w, h in ((390, 844), (375, 667), (430, 932)): await run(w, h)
asyncio.run(main())
