import asyncio, sys, json
sys.path.insert(0, '/home/claude/nobogeys/test'); sys.path.insert(0, '/home/claude/nobogeys/test/design')
from harness import open_app
from shoot import stubify, shot, safearea

async def drag(page, x0, y0, x1, y1, steps=8):
    # touch-like pointer drag via mouse (map listens to pointer events)
    await page.mouse.move(x0, y0); await page.mouse.down()
    for i in range(1, steps + 1):
        await page.mouse.move(x0 + (x1 - x0) * i / steps, y0 + (y1 - y0) * i / steps)
    await page.mouse.up()

async def main(which):
    allerr = []
    W, H = (375, 667) if 'se' in which else (430, 932) if 'max' in which else (393, 852) if 'pro' in which else (390, 844)
    sfx = '_se' if 'se' in which else '_max' if 'max' in which else '_pro' if 'pro' in which else ''
    safe = 'se' not in which
    async with open_app(seed_old=True, gps=('hole', 4, 160), width=W, height=H) as (page, _, errors):
        await stubify(page)
        if safe: await safearea(page)
        await page.wait_for_timeout(1500)
        await shot(page, 'play_migrated' + sfx)
        await page.wait_for_timeout(6500)
        await page.evaluate('NBApp.go(4)'); await page.wait_for_timeout(300)
        await shot(page, 'play' + sfx)
        # measure: drag on the map
        await drag(page, W * 0.45, H * 0.55, W * 0.58, H * 0.40)
        await shot(page, 'play_measure' + sfx)
        await page.click('#scoreBtn'); await page.wait_for_timeout(400)
        await shot(page, 'score_sheet_empty' + sfx)
        await page.click('#scPlus'); await page.click('#ptPlus')
        await shot(page, 'score_sheet' + sfx)
        await page.click('#ssDone'); await page.wait_for_timeout(400)
        await shot(page, 'play_hole5' + sfx)
        await page.click('#prevHole'); await page.wait_for_timeout(300)
        await shot(page, 'play_back_to_4' + sfx)
        await page.click('#holeBtn'); await shot(page, 'hole_grid' + sfx); await page.evaluate("NBApp.closeSheets()")
        await page.click('#trackBtn'); await page.click('#trGrid button >> nth=0'); await shot(page, 'track_sheet' + sfx); await page.click('#trSave')
        await shot(page, 'toast_club' + sfx)
        await page.click('#tabs [data-v=card]'); await shot(page, 'card' + sfx)
        await page.click('#finishBtn'); await page.wait_for_timeout(300)
        if await page.locator('#askSheet').is_visible():
            await shot(page, 'finish_confirm' + sfx); await page.click('#askOk')
        await shot(page, 'summary' + sfx); await page.evaluate("NBApp.closeSheets()")
        await page.click('#tabs [data-v=stats]'); await shot(page, 'stats' + sfx)
        await page.click('#tabs [data-v=setup]'); await page.wait_for_timeout(500); await shot(page, 'setup' + sfx)
        await page.evaluate("document.getElementById('vSetup').scrollTop=700"); await shot(page, 'setup2' + sfx)
        await page.click('#sunToggle'); await page.click('#tabs [data-v=play]'); await shot(page, 'play_sun' + sfx)
        await page.click('#scoreBtn'); await shot(page, 'score_sheet_sun' + sfx)
        allerr += errors
    async with open_app(width=W, height=H) as (page, _, errors):
        await stubify(page); await page.wait_for_timeout(800)
        await shot(page, 'empty' + sfx)
        await page.click('#emptyDemo'); await page.wait_for_timeout(1500); await shot(page, 'demo' + sfx)
        allerr += errors
    print('ERRORS:', json.dumps(allerr, indent=1))

asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else 'main'))
