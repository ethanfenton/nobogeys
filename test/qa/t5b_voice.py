import asyncio, json
from common import *
import datetime
ROUND = dict(ROUND, date=datetime.date.today().isoformat())
FAKE = """window.__recs=[];class F{constructor(){window.__recs.push(this)}start(){setTimeout(()=>this.onstart&&this.onstart(),5)}stop(){setTimeout(()=>this.onend&&this.onend(),5)}};window.webkitSpeechRecognition=F;delete window.SpeechRecognition;
window.__say=(alts,final=true)=>{const r=window.__recs[window.__recs.length-1];const res=alts.map(t=>({transcript:t,confidence:.9}));res.isFinal=final;r.onresult({results:[res],resultIndex:0});if(final)r.onend&&r.onend()}"""
async def main():
    async with app_with({'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 4}) as (page, errors, _):
        await page.add_init_script(FAKE); await reload(page)
        for alts in (['bogie to put', 'bogey two putts'], ['par'], ['uh hello'], ['next hole']):
            await page.click('#micBtn'); await page.wait_for_timeout(60)
            print('overlay shown', await page.evaluate("!voice.classList.contains('hide')"))
            await page.evaluate("a=>window.__say(a)", alts); await page.wait_for_timeout(100)
            print(alts, '->', await page.evaluate("JSON.stringify([NBApp.state.cur,NBApp.state.round.scores.me[NBApp.state.cur]])"), '|', await page.inner_text('#toastTxt'))
        # mic tapped twice quickly while listening
        await page.click('#micBtn'); await page.wait_for_timeout(30); await page.click('#micBtn'); await page.wait_for_timeout(50)
        print('instances', await page.evaluate("__recs.length"), 'mic on class', await page.evaluate("micBtn.className"))
        print('errors', errors)
asyncio.run(main())
