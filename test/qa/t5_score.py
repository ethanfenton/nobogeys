import asyncio, json
from common import *
import datetime
ROUND = dict(ROUND, date=datetime.date.today().isoformat())
SC = "n=>JSON.stringify(NBApp.state.round.scores.me[n]||null)"
async def main():
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 4}, gps=('hole', 4, 160)) as (page, errors, _):
        # 3-tap entry on hole 4 (par 5)
        await page.click('#scoreBtn'); await page.wait_for_timeout(250)
        await page.screenshot(path=f'{SH}/score_sheet.png')
        await page.click('#ssScore .chip[data-v="6"]'); await page.click('#ssPutts .chip[data-v="2"]'); await page.click('#ssFw button[data-fw="right"]')
        await page.click('#penPlus'); print('h4', await page.evaluate(SC, 4))
        # tap last chip (7 => "Double"? par5 lo=3..9). tap last twice increments
        await page.click('#ssScore .chip[data-last="true"]'); await page.click('#ssScore .chip[data-last="true"]'); print('last x2', await page.evaluate(SC, 4))
        # undo 2x via toast? use doUndo through voice 'undo'
        await page.evaluate("NBApp.apply({undo:true})"); await page.evaluate("NBApp.apply({undo:true})"); print('after 2 undo', await page.evaluate(SC, 4))
        await page.click('#ssDone'); await page.wait_for_timeout(200); print('after Next: cur', await page.evaluate("NBApp.state.cur"), await page.inner_text('#ssTitle'))
        await page.evaluate("NBApp.closeSheets()")
        # voice transcripts
        tests = [(5, 'bogey two putts'), (5, 'I hit the fairway'), (6, 'par one putt'), (7, 'birdie'), (8, 'double bogey three putts one penalty'), (8, 'undo'), (9, 'got a seven'), (9, 'seven iron'), (10, 'missed left'), (10, 'scratch that')]
        for n, t in tests:
            await page.evaluate("n=>NBApp.go(n)", n)
            await page.evaluate("t=>NBApp.apply(NBCore.parseCommand(t,(NBApp.state.course.holes.find(h=>h.n===NBApp.state.cur)||{}).par||4),t)", t)
            print(f'  voice "{t}" on {n}:', await page.evaluate(SC, n), '| toast:', await page.inner_text('#toastTxt'))
        # is the real onresult handler reachable? simulate webkitSpeechRecognition
        await page.evaluate("""()=>{window.__recs=[];class F{constructor(){window.__recs.push(this)}start(){setTimeout(()=>this.onstart&&this.onstart(),10)}stop(){this.onend&&this.onend()}};window.webkitSpeechRecognition=F;window.SpeechRecognition=F}""")
        await page.evaluate("NBApp.go(11)"); await page.click('#micBtn'); await page.wait_for_timeout(100)
        print('fake SR instances (SR captured at load, so expect 0 if not re-read):', await page.evaluate("window.__recs.length"), '| toast:', await page.inner_text('#toastTxt'))
        # totals on scorecard
        await page.evaluate("NBApp.show('card')"); await page.wait_for_timeout(300)
        print('card kpis', (await page.inner_text('#cardKpis')).replace('\n', ' '))
        st = await page.evaluate("()=>{const s=NBCore.summary(NBApp.state.round.scores.me,Object.fromEntries(NBApp.state.course.holes.map(h=>[h.n,h.par])));return s}")
        print('NBCore.summary', st)
        print('card text', (await page.inner_text('#cardTbl')).replace('\t', ' ').replace('\n', ' | ')[:700])
        await page.screenshot(path=f'{SH}/card.png', full_page=True)
        # finish & save
        await page.click('#finishBtn'); await page.wait_for_timeout(400)
        print('ask sheet:', (await page.inner_text('#askSheet')).replace('\n',' '))
        await page.screenshot(path=f'{SH}/finish_ask.png')
        await page.click('#askOk'); await page.wait_for_timeout(500)
        print('summary sheet', (await page.inner_text('#sumSheet')).replace('\n', ' ')[:200])
        await page.screenshot(path=f'{SH}/finish_sheet.png')
        saved = await page.evaluate("NBStore.listRounds()"); print('saved rounds', [(r['id'], len(r['scores']['me']), bool(r.get('pars')), bool(r.get('centers'))) for r in saved])
        await page.click('#sumNew'); await page.wait_for_timeout(400)
        print('new round', await page.evaluate("JSON.stringify({id:NBApp.state.round.id,cur:NBApp.state.cur,sc:NBApp.state.round.scores.me})"))
        saved = await page.evaluate("NBStore.listRounds()"); print('saved after new', [(r['id'], len(r['scores']['me'])) for r in saved])
        # stats
        await page.evaluate("NBApp.show('stats')"); await page.wait_for_timeout(500)
        print('stats', (await page.inner_text('#vStats')).replace('\n', ' | ')[:500])
        await page.screenshot(path=f'{SH}/stats.png')
        # new round button when current unsaved round has scores
        await page.evaluate("NBApp.show('play')"); await page.click('#scoreBtn'); await page.click('#ssScore .chip[data-v="4"]'); await page.evaluate("NBApp.closeSheets()")
        await page.evaluate("NBApp.show('card')"); await page.click('#newRoundBtn'); await page.wait_for_timeout(200)
        print('newRound ask:', (await page.inner_text('#askSheet')).replace('\n',' ')[:160]); await page.click('#askOk'); await page.wait_for_timeout(400)
        print('saved after new-round confirm', [(r['id'], len(r['scores']['me'])) for r in await page.evaluate("NBStore.listRounds()")], 'cur round', await page.evaluate("JSON.stringify(NBApp.state.round.scores.me)"))
        # reload persistence
        await reload(page)
        print('after reload round', await page.evaluate("JSON.stringify(NBApp.state.round.scores.me)"), 'saved', len(await page.evaluate("NBStore.listRounds()")))
        # edit a saved round from the card: does the saved copy update?
        print('errors', errors)
asyncio.run(main())
