import asyncio, sys, json
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app
async def main():
    async with open_app(path='/test/map/page.html?bar=0&hole=9') as (page, shots, errors):
        await page.wait_for_function('window.ready'); await page.wait_for_timeout(800)
        await page.mouse.move(200, 400); await page.mouse.down(); await page.mouse.move(210, 380, steps=5); await page.mouse.up()
        await page.wait_for_timeout(100)
        tg = await page.evaluate("(()=>{const g=document.querySelector('[data-role=target]');return [+g.dataset.x,+g.dataset.y]})()")
        print('mouse target at', tg, '(expect ~210,380)')
        print(json.dumps(await page.evaluate('lastM')))
        print('tiles in DOM', await page.evaluate("document.querySelectorAll('.nbm-tiles img').length"), 'loaded', await page.evaluate("document.querySelectorAll('.nbm-tiles img.on').length"))
        await page.screenshot(path='/home/claude/nobogeys/test/shots/map/hole9_par5_mouse.png')
        print('errors', errors)
asyncio.run(main())
