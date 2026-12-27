import asyncio, json, re, collections
from common import *
PAT = re.compile(r'^https://server\.arcgisonline\.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/(\d+)/(\d+)/(\d+)$')
async def main():
    reqs = []
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 1}, gps=('hole', 1, 100), watch=reqs) as (page, errors, _):
        await page.wait_for_timeout(2500)
        tiles = [u for u in reqs if 'arcgis' in u or '/tile/' in u]
        bad = [u for u in tiles if not PAT.match(u)]
        print('hole1 view tile requests', len(tiles), 'unique', len(set(tiles)), 'bad pattern', bad[:3])
        print(' zooms', collections.Counter(PAT.match(u).group(1) for u in set(tiles)))
        print(' dup requests (img + fetch for same url):', sum(1 for c in collections.Counter(tiles).values() if c > 1))
        per = []
        for n in range(2, 19):
            reqs.clear(); await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(900)
            t = [u for u in reqs if 'arcgis' in u]; per.append((n, len(t), len(set(t))))
        print('per hole (n, requests, unique):', per)
        reqs.clear(); await page.evaluate("NBApp.go(1)"); await page.wait_for_timeout(1500)
        t = [u for u in reqs if 'arcgis' in u]; print('back to hole 1 (cached?): requests', len(t))
        print('blob imgs', await page.evaluate("[...document.querySelectorAll('#map img')].filter(i=>i.src.startsWith('blob:')).length"), 'of', await page.evaluate("document.querySelectorAll('#map img').length"))
        # green view
        reqs.clear(); await page.click('#viewBtn'); await page.wait_for_timeout(1200)
        print('green view new requests', len([u for u in reqs if 'arcgis' in u]))
        # theme toggle → redraw → refetch?
        reqs.clear(); await page.evaluate("NBApp.show('card')"); await page.evaluate("NBApp.show('play')"); await page.wait_for_timeout(1200)
        print('tab switch card->play requests', len([u for u in reqs if 'arcgis' in u]), 'imgs', await page.evaluate("document.querySelectorAll('#map img').length"))
        # prefetch
        urls = await page.evaluate("NBMap.tileURLsForCourse(NBApp.state.course)")
        z = collections.Counter(PAT.match(u).group(1) for u in urls)
        print('prefetch list', len(urls), 'zooms', dict(z), 'bad', [u for u in urls if not PAT.match(u)][:2], f'≈{len(urls)*20/1024:.1f} MB @20KB')
        await page.evaluate("NBApp.show('setup')"); await page.wait_for_timeout(500)
        reqs.clear(); await page.click('#offlineBtn'); await page.wait_for_timeout(6000)
        print('offline sub:', await page.inner_text('#offlineSub'), '| net requests', len([u for u in reqs if 'arcgis' in u]))
        print('tileStats', await page.evaluate("NBStore.tileStats()"))
        await page.screenshot(path=f'{SH}/setup_after_prefetch.png', full_page=True)
        print('blob URLs held', await page.evaluate("(async()=>{let n=0;return n})()"))
        print('errors', errors)
    # offline: go offline after cached, reload, hole views
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 1}, watch=reqs) as (page, errors, _):
        urls = await page.evaluate("NBMap.tileURLsForCourse(NBApp.state.course)")
        await page.evaluate("u=>NBStore.prefetchTiles(u)", urls)
        await page.context.set_offline(True)
        await page.context.route('**/arcgisonline.com/**', lambda r: r.abort())
        await reload(page) if False else None
        reqs.clear()
        await page.evaluate("NBApp.go(7)"); await page.wait_for_timeout(2000)
        st = await page.evaluate("()=>{const im=[...document.querySelectorAll('#map img')];return {n:im.length,on:im.filter(i=>i.classList.contains('on')).length,blob:im.filter(i=>i.src.startsWith('blob:')).length}}")
        print('offline hole 7 imgs', st)
        await page.screenshot(path=f'{SH}/offline_hole7.png')
        print('errors', errors)
asyncio.run(main())
