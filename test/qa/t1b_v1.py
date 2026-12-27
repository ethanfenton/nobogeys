import asyncio, json, copy
from common import *
async def main():
    c = copy.deepcopy(COURSE)
    for h in c['holes']: h['raw'] = {'data': {'par': h['par']}}
    old_r = {'courseId': c['id'], 'courseName': c['name'], 'holes': {'1': {'score': 6, 'putts': 2, 'fw': 'hit', 'pen': 0, 'shots': []}, '2': {'score': 4, 'putts': 1}}}
    async with app_with({'rt.course': c, 'rt.round': old_r, 'rt.hole': 2}) as (page, errors, reqs):
        s = await page.evaluate(STATE); print(json.dumps(s['app'])[:300], s['mr'])
        await page.evaluate("NBApp.show('card')"); await page.wait_for_timeout(300)
        print((await page.inner_text('#cardKpis')).replace('\n',' '))
        # hole 2 score had no shots array: open score sheet & tap a putt chip
        await page.evaluate("NBApp.go(2);NBApp.show('play')"); await page.wait_for_timeout(300)
        await page.click('#scoreBtn'); await page.wait_for_timeout(300)
        await page.click('#ssPutts .chip[data-v="2"]'); await page.wait_for_timeout(200)
        print('h2 after', await page.evaluate("JSON.stringify(NBApp.state.round.scores.me['2'])"))
        c2 = await page.evaluate("JSON.stringify(Object.keys(NBApp.state.course.holes[0]))"); print('hole keys', c2)
        print('errors', errors)
asyncio.run(main())
