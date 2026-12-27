import asyncio, json, copy, datetime
from common import *
async def main():
    today = datetime.date.today().isoformat()
    for name, mod in (('sameday', lambda r: r), ('sameday_no_courseId', lambda r: (r.pop('courseId'), r)[1]), ('sameday_wrong_courseId', lambda r: dict(r, courseId='other-id'))):
        r = mod(dict(copy.deepcopy(ROUND), date=today))
        async with app_with({'rt.course': COURSE, 'rt.round2': r, 'rt.hole': 4}) as (page, errors, _):
            s = await page.evaluate(STATE)
            print(name, 'cur', s['app']['cur'], 'round', s['app']['roundId'], 'scored', sorted(s['app']['scores']['me'].keys()), 'saved', [x['id'] for x in s['rounds']], 'toast', await page.inner_text('#toastTxt'), errors)
asyncio.run(main())
