import asyncio, json
from common import *
async def main():
    async def api(route):
        if route.request.method == 'OPTIONS': return await route.fulfill(status=204, headers={'x-nobogeys-voice': 'ready'})
        await route.fulfill(status=200, content_type='application/json', body=json.dumps({'actions': [{'type': 'fairway', 'value': 'x"><img src=x onerror="window.__xss=(window.__xss||0)+1">'}], 'remaining': 9}))
    async with app_with({'rt.course': COURSE}) as (page, errors, _):
        await page.route('**/api/voice', api)
        await page.evaluate("NBApp.go(4)"); await page.evaluate("NBApp.voice('hit the fairway','cmd')"); await page.wait_for_timeout(500)
        print('after voice', await page.evaluate("window.__xss||0"))
        await page.evaluate("NBApp.show('card')"); await page.wait_for_timeout(300)
        print('after opening card', await page.evaluate("window.__xss||0"))
        await reload(page); await page.evaluate("NBApp.show('card')"); await page.wait_for_timeout(300)
        print('after reload + card (stored)', await page.evaluate("window.__xss||0"))
asyncio.run(main())
