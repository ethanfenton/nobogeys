import asyncio, sys, json
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app
from run import drag, touch
OUT = '/home/claude/nobogeys/test/shots/map'
JS = """([n, frac, club, yds, l95, w95, src, theme, dots])=>{
  const h=course.holes[n-1]; NBMap.showHole(h);
  const t=h.tee, c=h.center, ky=110540, kx=111320*Math.cos(t.lat*Math.PI/180);
  const from = window.fromPt || t;
  const br=Math.atan2((c.lon-from.lon)*kx,(c.lat-from.lat)*ky)*180/Math.PI;
  const m=yds*0.9144, center={lat:from.lat+Math.cos(br*Math.PI/180)*m/ky, lon:from.lon+Math.sin(br*Math.PI/180)*m/kx};
  NBMap.setDispersion({from, aim:c, center, long95:l95, lat95:w95, long68:l95*.55, lat68:w95*.55, bearing:br, label:club+' · '+yds, source:src});
  NBMap.setShotDots(dots? [0,1,2,3,4,5].map(i=>({lat:center.lat+(Math.sin(i*2.1)*l95*.6*0.9144)/ky, lon:center.lon+(Math.cos(i*1.7)*w95*.7*0.9144)/kx, club, excluded:i===4})) : null);
  if(theme) document.documentElement.dataset.theme=theme;
}"""
async def main():
    async with open_app(path='/test/map/page.html?bar=0&hole=3') as (page, shots, errors):
        cdp = await page.context.new_cdp_session(page)
        await page.wait_for_function('window.ready'); await page.wait_for_timeout(600)
        await page.evaluate(JS, [3, 0, '7 iron', 178, 16, 11, 'prior', None, False]); await page.wait_for_timeout(900)
        await page.screenshot(path=f'{OUT}/disp_par3_prior.png')
        await page.evaluate(JS, [8, 0, 'Driver', 245, 24, 26, 'learned', None, True]); await page.wait_for_timeout(900)
        await page.screenshot(path=f'{OUT}/disp_par4_driver.png')
        # approach: from 250 yds along hole 2
        await page.evaluate("()=>{const h=course.holes[1],t=h.tee,c=h.center;window.fromPt={lat:t.lat+(c.lat-t.lat)*.6,lon:t.lon+(c.lon-t.lon)*.6}}")
        await page.evaluate(JS, [2, 0, '8 iron', 145, 12, 9, 'blend', None, True]); await page.wait_for_timeout(900)
        await touch(cdp, 'touchStart', [(205, 520)]); await touch(cdp, 'touchEnd', []); await page.wait_for_timeout(150)
        await page.screenshot(path=f'{OUT}/disp_approach_target.png')
        m = await page.evaluate('NBMap.measure()'); print('aim', m['aim'] is not None, m['mode'])
        await page.evaluate('NBMap.setDispersion(null);NBMap.setShotDots(null)'); await page.wait_for_timeout(100)
        print('cleared', await page.evaluate("!document.querySelector('[data-role=dispersion]')"))
        print('errors', errors)
asyncio.run(main())
