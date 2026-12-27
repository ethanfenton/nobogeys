import asyncio, sys, base64
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app
OUT = '/home/claude/nobogeys/test/shots/map'
async def main():
    async with open_app(path='/test/map/page.html?bar=0&hole=2') as (page, shots, errors):
        cdp = await page.context.new_cdp_session(page)
        await cdp.send('Emulation.setDeviceMetricsOverride', {'width': 390, 'height': 844, 'deviceScaleFactor': 3, 'mobile': True})
        await page.reload(); await page.wait_for_function('window.ready'); await page.wait_for_timeout(2500)
        r = await cdp.send('Page.captureScreenshot', {'format': 'png'})
        open(f'{OUT}/v6_hole2_dpr3_native.png', 'wb').write(base64.b64decode(r['data']))
        print('errors', errors)
asyncio.run(main())
