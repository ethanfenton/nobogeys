"""UX interaction tests for the on-course experience (senior interaction designer).
Run:  cd /home/claude/nobogeys/test && python3 design/ux/ux_tests.py [proto]
With 'proto', serves the prototype copy (test/design/ux/proto/) instead of the app files.
Screenshots -> test/shots/design/ux/<prefix>*.png ; prints FINDING lines with numbers."""
import asyncio, os, sys, json, math
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app, COURSE, ROOT

PROTO = len(sys.argv) > 1 and sys.argv[1] == 'proto'
PFX = 'after_' if PROTO else 'before_'
OUT = os.path.join(ROOT, 'test/shots/design/ux'); os.makedirs(OUT, exist_ok=True)
PROTO_DIR = os.path.join(ROOT, 'test/design/ux/proto')

async def use_proto(page):
    if not PROTO: return
    for rel, ct in (('index.html', 'text/html'), ('css/app.css', 'text/css'), ('js/app.js', 'application/javascript'), ('js/map.js', 'application/javascript')):
        p = os.path.join(PROTO_DIR, rel)
        if not os.path.exists(p): continue
        body = open(p).read()
        def mk(body, ct):
            async def h(route): await route.fulfill(status=200, body=body, headers={'Content-Type': ct})
            return h
        await page.route('**/' + rel, mk(body, ct))
    await page.reload(); await page.wait_for_timeout(1500)

async def shot(page, name):
    await page.wait_for_timeout(450)
    await page.screenshot(path=f'{OUT}/{PFX}{name}.png'); print('shot', PFX + name)

def F(msg): print('FINDING', msg)

async def touch_drag(page, pts, hold=0):
    """real touch events via CDP: pts = [(x,y),...]"""
    cdp = await page.context.new_cdp_session(page)
    x, y = pts[0]
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': x, 'y': y}]})
    if hold: await page.wait_for_timeout(hold)
    for (x, y) in pts[1:]:
        await cdp.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': x, 'y': y}]})
        await page.wait_for_timeout(16)
    await cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    await page.wait_for_timeout(120)

def line(a, b, n=10): return [(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n) for i in range(n + 1)]

async def rf(page):
    return await page.evaluate("""()=>({c:rfC.textContent,f:rfF.textContent,b:rfB.textContent,note:rfNoteTxt.textContent,
      m:NBApp.state.measure&&{kind:NBApp.state.measure.origin&&NBApp.state.measure.origin.kind,d0:NBApp.state.measure.d0,d1:NBApp.state.measure.d1,d2:NBApp.state.measure.d2},
      pills:[...document.querySelectorAll('.nbm-pill:not(.hide) span')].map(s=>s.textContent)})""")

async def svg_xy(page, role):
    return await page.evaluate(f"""()=>{{const g=document.querySelector('[data-role="{role}"]');return g&&g.dataset.x?[+g.dataset.x,+g.dataset.y]:null}}""")

async def covered(page, x, y):
    """which floating element (if any) sits over screen point x,y"""
    return await page.evaluate(f"""()=>{{const e=document.elementFromPoint({x},{y});if(!e)return null;const m=e.closest('#map');if(m)return null;const c=e.closest('[id]');return c?c.id:e.tagName}}""")

async def main():
    for (W, H, sfx) in ((390, 844, ''), (375, 667, '_se')):
        # ---------- A. on hole 4 with GPS; then hole 5 while still standing on 4 ----------
        async with open_app(seed_old=True, gps=('hole', 4, 160), width=W, height=H) as (page, _, errors):
            await use_proto(page); await page.wait_for_timeout(2500)
            r = await rf(page); F(f'{sfx} H4 gps@160: rf={r}')
            # what covers tee, pin, player?
            for role in ('origin', 'pin'):
                xy = await svg_xy(page, role)
                if xy: F(f'{sfx} H4 {role} at {xy} covered by: {await covered(page, *xy)}')
            await page.click('#nextHole'); await page.wait_for_timeout(1200)
            r = await rf(page); F(f'{sfx} H5 while standing on H4: rf center={r["c"]} note={r["note"]!r} map d0={r["m"] and r["m"]["d0"]} kind={r["m"] and r["m"]["kind"]} pills={r["pills"]}')
            await shot(page, 'h5_standing_on_h4' + sfx)
            for role in ('origin', 'pin'):
                xy = await svg_xy(page, role)
                if xy: F(f'{sfx} H5 {role} at {xy} covered by: {await covered(page, *xy)}')
            # touch-drag target, then drag the origin (tee) up the fairway
            o = await svg_xy(page, 'origin'); p = await svg_xy(page, 'pin')
            mid = (W * 0.5, (o[1] + p[1]) / 2)
            await touch_drag(page, line((mid[0] + 30, mid[1] + 60), mid))
            r = await rf(page); F(f'{sfx} after touch target drag: {r}')
            await shot(page, 'h5_target' + sfx)
            await touch_drag(page, line(o, (o[0], o[1] - 120)))
            r = await rf(page); F(f'{sfx} after origin drag: kind={r["m"]["kind"]} d1={r["m"]["d1"]} rf center={r["c"]} (rf still from {r["note"]!r})')
            await shot(page, 'h5_origin_dragged' + sfx)
            # tap the score button, count taps for a full hole entry, see where Next lands
            await page.click('#scoreBtn'); await page.click('#ssScore .chip[data-v="4"]'); await page.click('#ssDone'); await page.wait_for_timeout(400)
            st = await page.evaluate("({cur:NBApp.state.cur,sheetOpen:!document.getElementById('scoreSheet').classList.contains('hide')})")
            F(f'{sfx} after score+Next: {st} (sheet still open = map hidden after holing out)')
            await shot(page, 'after_next' + sfx)
            await page.evaluate("NBApp.closeSheets()")
            # toast placement vs green
            await page.evaluate("NBApp.toast('Driver tagged · 370 to pin',{action:'Undo',icon:'undo'})")
            p = await svg_xy(page, 'pin'); F(f'{sfx} toast over pin? pin={p} covered by {await covered(page, p[0], p[1]-20) if p else None}')
            await shot(page, 'toast' + sfx)
            F(f'{sfx} errors: {errors}')
        # ---------- B. standing on the 5th tee with hole 4 shown (nudge) ----------
        async with open_app(seed_old=True, gps=('hole', 5, 3), width=W, height=H) as (page, _, errors):
            await use_proto(page); await page.wait_for_timeout(2500)
            vis = await page.evaluate("!document.getElementById('nudge').classList.contains('hide')")
            p = await svg_xy(page, 'pin'); F(f'{sfx} nudge visible={vis}; pin={p} covered by {await covered(page, p[0], p[1]-10) if p else None}')
            await shot(page, 'nudge' + sfx)
            # score hole 4, then a fresh GPS fix on the 5th tee: does it advance by itself?
            await page.evaluate("NBApp.apply({score:5})"); await page.wait_for_timeout(3000)
            from harness import gps_for
            la, lo = gps_for(('hole', 5, 5))
            await page.context.set_geolocation({'latitude': la, 'longitude': lo, 'accuracy': 5}); await page.wait_for_timeout(2500)
            st = await page.evaluate("({cur:NBApp.state.cur,nudge:!document.getElementById('nudge').classList.contains('hide'),toast:document.getElementById('toast').classList.contains('hide')?null:document.getElementById('toast').innerText})")
            F(f'{sfx} after scoring H4 and new fix on 5 tee: {st}')
            await shot(page, 'autoadvance' + sfx)
        # ---------- C. GPS far away (at home in Davis) ----------
        async with open_app(seed_old=True, gps=(38.5449, -121.7405), width=W, height=H) as (page, _, errors):
            await use_proto(page); await page.wait_for_timeout(2500)
            r = await rf(page); F(f'{sfx} at home: {r}')
            await shot(page, 'home' + sfx)
        # ---------- D. no GPS at all; hole without map data ----------
        async with open_app(seed_old=True, gps=None, width=W, height=H) as (page, _, errors):
            await use_proto(page); await page.wait_for_timeout(2500)
            r = await rf(page); F(f'{sfx} no GPS: {r}')
            await shot(page, 'nogps' + sfx)
            await page.evaluate("""()=>{const h=NBApp.state.course.holes[5];['tee','front','center','back'].forEach(k=>h[k]=null);h.line=[];h.green=[];h.fairway=[];h.bunkers=[];h.water=[];h.teeBoxes=[];NBApp.go(6)}""")
            await page.wait_for_timeout(900)
            r = await rf(page); F(f'{sfx} no-map hole 6: {r}')
            await shot(page, 'nomap' + sfx)
            F(f'{sfx} errors: {errors}')

asyncio.run(main())
