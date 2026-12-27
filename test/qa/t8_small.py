import asyncio, json
from common import *
import datetime
ROUND = dict(ROUND, date=datetime.date.today().isoformat())
BOX = """()=>{const ids=['holebar','rail','rf','actionbar','tabs','nudge','hint','toast','clubStrip','dispChip','shotBar'];const o={};for(const id of ids){const e=document.getElementById(id);if(!e||e.classList.contains('hide')||!e.offsetParent&&getComputedStyle(e).position!=='fixed')continue;const r=e.getBoundingClientRect();if(r.width&&r.height)o[id]=[r.left,r.top,r.right,r.bottom].map(Math.round)}
 const ov=[];const k=Object.keys(o);for(let i=0;i<k.length;i++)for(let j=i+1;j<k.length;j++){const a=o[k[i]],b=o[k[j]];if(a[0]<b[2]-1&&b[0]<a[2]-1&&a[1]<b[3]-1&&b[1]<a[3]-1)ov.push(k[i]+'×'+k[j])}
 const pills=[...document.querySelectorAll('#map .nbm-pill:not(.hide)')].map(p=>p.getBoundingClientRect());for(const [k2,a] of Object.entries(o)){if(k2==='toast')continue;pills.forEach((p,i)=>{if(a[0]<p.right-1&&p.left<a[2]-1&&a[1]<p.bottom-1&&p.top<a[3]-1)ov.push('pill'+i+'×'+k2)})}
 const sc=document.scrollingElement;return {boxes:o,overlaps:ov,hscroll:sc.scrollWidth>innerWidth}}"""
async def main():
    for theme in ('', 'sun'):
        for (w, h) in ((375, 667), (390, 844)):
            ls = {'rt.course': COURSE, 'rt.round2': ROUND, 'rt.hole': 4}
            if theme: ls['rt.theme'] = theme
            async with app_with(ls, gps=('hole', 4, 160), width=w, height=h) as (page, errors, _):
                tag = f'{w}x{h}{"_sun" if theme else ""}'
                await page.evaluate("toast.classList.add('hide')")
                r = await page.evaluate(BOX); print(tag, 'play overlaps', r['overlaps'], 'hscroll', r['hscroll'])
                await page.screenshot(path=f'{SH}/small_{tag}_play.png')
                # measuring state
                for fx, fy in ((0.5, 0.4), (0.85, 0.25), (0.15, 0.7), (0.8, 0.72), (0.5, 0.18)):
                    await page.mouse.move(w * fx + 30, h * fy + 30); await page.mouse.down(); await page.mouse.move(w * fx, h * fy); await page.mouse.up(); await page.wait_for_timeout(250)
                    r = await page.evaluate(BOX)
                    if r['overlaps']: print('  measuring at', fx, fy, 'overlaps', r['overlaps']); await page.screenshot(path=f'{SH}/small_{tag}_ov_{fx}_{fy}.png')
                await page.mouse.move(w * 0.55, h * 0.45); await page.mouse.down(); await page.mouse.move(w * 0.5, h * 0.4); await page.mouse.up(); await page.wait_for_timeout(250)
                await page.screenshot(path=f'{SH}/small_{tag}_measure.png')
                await page.click('#clubChips button[data-c]'); await page.wait_for_timeout(300)
                r = await page.evaluate(BOX); print('  with shot bar overlaps', r['overlaps']); await page.screenshot(path=f'{SH}/small_{tag}_shotbar.png')
                await page.evaluate("NBApp.closeSheets()"); await page.click('#scoreBtn'); await page.wait_for_timeout(400)
                sh = await page.evaluate("()=>{const s=scoreSheet.getBoundingClientRect();return {top:Math.round(s.top),h:Math.round(s.height),scrollH:scoreSheet.scrollHeight,client:scoreSheet.clientHeight,done:Math.round(ssDone.getBoundingClientRect().bottom)}}")
                print('  score sheet', sh, 'viewport h', h)
                await page.screenshot(path=f'{SH}/small_{tag}_sheet.png')
                await page.evaluate("NBApp.closeSheets()")
                for v in ('card', 'stats', 'setup'):
                    await page.evaluate("v=>NBApp.show(v)", v); await page.wait_for_timeout(400)
                    await page.screenshot(path=f'{SH}/small_{tag}_{v}.png')
                print('  errors', errors)
asyncio.run(main())
