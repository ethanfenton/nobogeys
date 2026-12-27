import asyncio
from common import *
async def main():
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 9}) as (page, errors, _):
        await page.wait_for_timeout(1500)
        for n in (9, 3):
            await page.evaluate("n=>NBApp.go(n)", n); await page.wait_for_timeout(800)
            r = await page.evaluate("""()=>{const t=document.querySelector('#map .nbm-tiles');const m=new DOMMatrix(getComputedStyle(t).transform);const k=Math.hypot(m.a,m.b);
              const im=[...t.querySelectorAll('img')].filter(i=>i.style.zIndex==='1');const css=parseFloat(im[0].style.width)*k;
              return {hiTiles:im.length, tileCssPx:css.toFixed(1), deviceDensity:(256/(css*devicePixelRatio)).toFixed(2), dpr:devicePixelRatio}}""")
            print('hole', n, r)
asyncio.run(main())
