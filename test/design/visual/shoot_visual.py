"""Visual-design screenshots. Usage: python3 shoot_visual.py before|after [se]
before = live app (/index.html); after = prototype copy (/test/design/visual/proto/index.html)."""
import asyncio, sys, os
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app
OUT = '/home/claude/nobogeys/test/shots/design/visual'
tag = sys.argv[1]; se = len(sys.argv) > 2 and sys.argv[2] == 'se'
W, H = (375, 667) if se else (390, 844)
PATH = '/index.html' if tag == 'before' else '/test/design/visual/proto/index.html'
sfx = ('_se' if se else '')
async def shot(page, name):
    await page.wait_for_timeout(450)
    await page.screenshot(path=f'{OUT}/{tag}_{name}{sfx}.png'); print(tag, name)
async def run(theme):
    t = '_sun' if theme == 'sun' else ''
    async with open_app(seed_old=True, gps=('hole', 4, 160), theme=theme, path=PATH, width=W, height=H) as (page, _, errors):
        await page.wait_for_timeout(5000)
        await shot(page, 'play' + t)
        await page.mouse.move(W*.45, H*.55); await page.mouse.down()
        for i in range(1, 9): await page.mouse.move(W*.45 + W*.13*i/8, H*.55 - H*.15*i/8)
        await page.mouse.up(); await shot(page, 'measure' + t)
        await page.click('#scoreBtn'); await page.click('#ssScore .chip[data-v="4"]'); await shot(page, 'sheet' + t)
        await page.mouse.click(30, 20); await page.wait_for_timeout(300)
        await page.click('#tabs [data-v=card]'); await shot(page, 'card' + t)
        await page.click('#tabs [data-v=stats]'); await page.wait_for_timeout(300); await shot(page, 'stats' + t)
        await page.click('#tabs [data-v=setup]'); await shot(page, 'setup' + t)
        print('errors', errors)
    async with open_app(theme=theme, path=PATH, width=W, height=H) as (page, _, errors):
        await page.wait_for_timeout(900); await shot(page, 'empty' + t)
asyncio.run(run(None)); asyncio.run(run('sun'))
