import asyncio, json
from common import *
async def main():
    reqs = []
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 4}, watch=reqs) as (page, errors, _):
        print('start round', await page.evaluate("JSON.stringify(NBApp.state.round.scores.me).slice(0,80)"))
        await page.evaluate("NBApp.loadDemo()"); await page.wait_for_timeout(800)
        print('after demo: course', await page.evaluate("NBApp.state.course.id"), 'round', await page.evaluate("JSON.stringify(NBApp.state.round.scores.me)"))
        await page.evaluate("NBApp.show('setup')"); await page.wait_for_timeout(600)
        await page.click('#libList button.btn[data-open="wildhorse-test"]'); await page.wait_for_timeout(800)
        print('back to wildhorse: round', await page.evaluate("JSON.stringify(NBApp.state.round.scores.me)"), 'saved rounds', len(await page.evaluate("NBStore.listRounds()")))
        print('toast', await page.inner_text('#toastTxt'))
        print('golfkit reqs', [u for u in reqs if 'golfkit' in u]); print('errors', errors)
asyncio.run(main())
