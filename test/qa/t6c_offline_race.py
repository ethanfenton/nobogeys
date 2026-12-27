import asyncio, json
from common import *
async def main():
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 1}) as (page, errors, reqs):
        urls = await page.evaluate("NBMap.tileURLsForCourse(NBApp.state.course)")
        await page.evaluate("u=>NBStore.prefetchTiles(u)", urls)
        failed = []; page.on('requestfailed', lambda r: 'arcgis' in r.url and failed.append(r.url))
        await page.context.route('**/arcgisonline.com/**', lambda r: r.abort('internetdisconnected'))
        await page.reload(); await page.wait_for_timeout(300)
        for n in (5, 9):
            failed.clear()
            await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(2500)
            st = await page.evaluate("()=>{const im=[...document.querySelectorAll('#map img')];return {n:im.length,on:im.filter(i=>i.classList.contains('on')).length,blob:im.filter(i=>i.src.startsWith('blob:')).length,hi:im.filter(i=>i.style.zIndex==='1').length}}")
            print('offline hole', n, st, 'failed img requests', len(failed))
            await page.screenshot(path=f'{SH}/offline_race_h{n}.png')
        print('errors', errors[:3])
asyncio.run(main())
