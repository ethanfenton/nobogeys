import sys, json, contextlib
sys.path.insert(0, '/home/claude/nobogeys/test')
import harness
from harness import open_app, COURSE, ROUND
SH = '/home/claude/nobogeys/test/shots/qa'

@contextlib.asynccontextmanager
async def app_with(ls=None, gps=None, width=390, height=844, watch=None):
    """Open blank page, seed arbitrary localStorage dict (values JSON-encoded unless str), then load app.
    watch: list collecting every request URL."""
    async with open_app(path='/test/blank.html', gps=gps, width=width, height=height) as (page, shots, errors):
        reqs = watch if watch is not None else []
        page.on('request', lambda r: reqs.append(r.url))
        if ls:
            await page.evaluate("o=>{for(const [k,v] of Object.entries(o))localStorage.setItem(k,v)}",
                                {k: (v if isinstance(v, str) else json.dumps(v)) for k, v in ls.items()})
        await page.goto(page.url.replace('/test/blank.html', '/index.html'))
        await page.wait_for_timeout(1200)
        yield page, errors, reqs

async def reload(page):
    await page.reload(); await page.wait_for_timeout(1200)

STATE = """async()=>({mr:NBStore.migrationReport, courses:await NBStore.listCourses(), round:await NBStore.getRound(),
 rounds:await NBStore.listRounds(), app:{cur:NBApp.state.cur, view:NBApp.state.view, course:NBApp.state.course&&NBApp.state.course.id,
 roundId:NBApp.state.round&&NBApp.state.round.id, scores:NBApp.state.round&&NBApp.state.round.scores},
 old:Object.fromEntries(Object.keys(localStorage).filter(k=>k.startsWith('rt.')).map(k=>[k,localStorage.getItem(k).length]))})"""
