import asyncio, json, copy
from common import *

def gkreq(reqs): return [u for u in reqs if 'golfkit' in u]

async def scen(name, ls, check_card=True):
    print('\n=== ', name)
    reqs = []
    async with app_with(ls, watch=reqs) as (page, errors, _):
        s = await page.evaluate(STATE)
        print('migrationReport', s['mr']); print('courses', s['courses']); print('app', json.dumps(s['app'])[:400])
        print('kv round id/courseId', s['round'] and (s['round'].get('id'), s['round'].get('courseId'), list(s['round'].get('scores',{}).get('me',{}).keys())))
        print('saved rounds', [(r.get('id'), r.get('courseId'), list((r.get('scores') or {}).get('me',{}).keys())) for r in s['rounds']])
        print('old keys', s['old'])
        await page.screenshot(path=f'{SH}/mig_{name}_play.png')
        if check_card:
            await page.evaluate("NBApp.show('card')"); await page.wait_for_timeout(300)
            txt = await page.inner_text('#cardTbl'); print('card rows:', txt.replace('\n', ' | ')[:300])
            print('kpis', (await page.inner_text('#cardKpis')).replace('\n',' '))
            await page.screenshot(path=f'{SH}/mig_{name}_card.png')
        await reload(page)
        s2 = await page.evaluate(STATE)
        print('after reload: mr', s2['mr'], 'courses', len(s2['courses']), 'rounds', len(s2['rounds']), 'round', s2['round'] and s2['round']['id'])
        print('gk requests', gkreq(reqs))
        print('errors', errors)

async def main():
    base = {'rt.course': COURSE, 'rt.round2': ROUND, 'rt.rounds': [], 'rt.hole': 4, 'rt.key': 'gk_live_test', 'rt.me': {'name': 'Ethan', 'hcp': '18.4'}}
    await scen('standard', base)
    # earliest version: raw field per hole, rt.round with .holes, rt.rounds with .holes and .scores; no courseId on round
    c = copy.deepcopy(COURSE)
    for h in c['holes']: h['raw'] = {'data': {'par': h['par'], 'big': 'x' * 2000}}
    old_r = {'id': 'r100', 'date': '2026-11-02', 'courseName': c['name'], 'holes': {'1': {'score': 6, 'putts': 2, 'fw': 'hit', 'pen': 0, 'shots': []}, '2': {'score': 4, 'putts': 1}}}
    saved_holes = {'date': '2026-10-01', 'courseId': c['id'], 'courseName': c['name'], 'holes': {'1': {'score': 5, 'putts': 2}}, 'pars': {'1': 4}}
    saved_scores = dict(copy.deepcopy(ROUND), id='r200', pars={str(h['n']): h['par'] for h in c['holes']})
    await scen('v1', {'rt.course': c, 'rt.round': old_r, 'rt.rounds': [saved_holes, saved_scores], 'rt.hole': 2, 'rt.theme': 'sun'})
    # round2 lacking courseId (old loader when the course object had no courseId)
    r = copy.deepcopy(ROUND); r.pop('courseId')
    await scen('round_no_courseId', {'rt.course': COURSE, 'rt.round2': r})
    # course without id and without name
    c2 = copy.deepcopy(COURSE); c2.pop('id'); c2.pop('name')
    await scen('course_no_id_name', {'rt.course': c2, 'rt.round2': ROUND})
    # numeric id
    c3 = copy.deepcopy(COURSE); c3['id'] = 4821; r3 = dict(copy.deepcopy(ROUND), courseId=4821)
    await scen('numeric_id', {'rt.course': c3, 'rt.round2': r3})
    # string hole numbers
    c4 = copy.deepcopy(COURSE)
    for h in c4['holes']: h['n'] = str(h['n'])
    await scen('string_n', {'rt.course': c4, 'rt.round2': ROUND})
    # rt.course "null" (old wipeCourse wrote null) + rounds
    await scen('null_course', {'rt.course': 'null', 'rt.round2': ROUND, 'rt.rounds': [dict(ROUND, pars={'1':4,'2':4,'3':3})]})

asyncio.run(main())
