import asyncio, datetime
from common import *
ROUND2 = dict(ROUND, date=datetime.date.today().isoformat())
async def main():
    for theme in ('', 'sun'):
        ls = {'rt.course': COURSE, 'rt.round2': ROUND2}
        if theme: ls['rt.theme'] = theme
        async with app_with(ls, width=375, height=667) as (page, errors, _):
            await page.evaluate("NBApp.show('card')"); await page.wait_for_timeout(400)
            await page.evaluate("()=>{const v=document.getElementById('vCard');v.scrollTop=v.scrollHeight;document.scrollingElement.scrollTop=1e6}"); await page.wait_for_timeout(300)
            r = await page.evaluate("()=>{const t=[...document.querySelectorAll('#cardTbl tr.tot')].pop().getBoundingClientRect(),a=document.querySelector('.card-actions').getBoundingClientRect();return {totalBottom:Math.round(t.bottom),actionsTop:Math.round(a.top)}}")
            print(theme or 'dark', r, errors)
            await page.screenshot(path=f'{SH}/card_bottom_375{"_sun" if theme else ""}.png')
            await page.evaluate("NBApp.show('stats')"); await page.wait_for_timeout(400); await page.screenshot(path=f'{SH}/stats_375{"_sun" if theme else ""}.png')
            await page.evaluate("NBApp.show('setup')"); await page.wait_for_timeout(600); await page.screenshot(path=f'{SH}/setup_375{"_sun" if theme else ""}.png')
asyncio.run(main())
