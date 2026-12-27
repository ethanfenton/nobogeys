"""Memory/layer check: load, 30 pinch cycles + pans, all 18 holes twice. Usage: python3 memory.py [label]"""
import asyncio, sys, json
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app
from run import touch
label = sys.argv[1] if len(sys.argv) > 1 else 'now'
async def main():
    async with open_app(path='/test/map/page.html?bar=0&hole=4') as (page, shots, errors):
        cdp = await page.context.new_cdp_session(page)
        last = {'layers': []}
        cdp.on('LayerTree.layerTreeDidChange', lambda e: last.__setitem__('layers', e.get('layers') or last['layers']))
        await cdp.send('LayerTree.enable')
        await page.wait_for_function('window.ready'); await page.wait_for_timeout(1500)
        async def stats(tag):
            await page.wait_for_timeout(600)
            await page.evaluate('NBMap.redraw()')  # nudge a frame
            await page.wait_for_timeout(300)
            heap = await cdp.send('Runtime.getHeapUsage')
            s = await page.evaluate("""()=>{const r=document.querySelector('.nbm');const c=r.querySelector('canvas');
              return {imgsInDom:document.querySelectorAll('.nbm img').length, cached:+(r.dataset.tiles||-1),
                canvas:c?[c.width,c.height]:null}}""")
            L = [l for l in last['layers'] if l.get('drawsContent')]
            area = sum(l['width'] * l['height'] for l in L)
            big = sorted(((round(l['width']), round(l['height'])) for l in L), key=lambda t: -t[0]*t[1])[:4]
            print(f"[{label}] {tag}: heapMB={heap['usedSize']/1e6:.1f} layers={len(L)} layerArea={area/1e6:.2f}Mpx (screen=0.33Mpx css) biggest={big} {json.dumps(s)}")
        await stats('load')
        for i in range(30):
            a, b = (150, 420), (240, 520)
            k = 1 if i % 2 == 0 else -1
            await touch(cdp, 'touchStart', [a, b])
            for j in range(1, 7):
                d = 8 * j * k
                await touch(cdp, 'touchMove', [(a[0] - d + 5*j, a[1] - d + 7*j), (b[0] + d + 5*j, b[1] + d + 7*j)]); await page.wait_for_timeout(16)
            await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(140)
        await stats('after 30 pinch')
        for rep in range(2):
            for n in range(1, 19):
                await page.evaluate(f'NBMap.showHole(course.holes[{n-1}])'); await page.wait_for_timeout(150)
        await stats('after 36 holes')
        await page.screenshot(path=f'/home/claude/nobogeys/test/shots/map/mem_{label}.png')
        print('errors', errors)
asyncio.run(main())
