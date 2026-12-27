import asyncio, sys
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app
from run import role
async def main():
    for a in ('', '&avoid=2'):
        async with open_app(path=f'/test/map/page.html?bar=0&hole=14{a}') as (page, shots, errors):
            await page.wait_for_function('window.ready'); await page.wait_for_timeout(1000)
            print(a or 'none', 'tee/origin', await role(page, 'origin'), 'pin', await role(page, 'pin'), errors)
            await page.screenshot(path=f'/home/claude/nobogeys/test/shots/map/v2_avoid{a[-1:] or "0"}.png')
asyncio.run(main())
