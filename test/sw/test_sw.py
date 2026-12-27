import asyncio,sys;sys.path.insert(0,'/home/claude/nobogeys/test')
from harness import open_app
async def main():
    async with open_app(seed_old=True,sw=True,path='/test/sw/page.html') as (pg,shots,errs):
        await pg.wait_for_function("document.title==='sw ready'",timeout=15000)
        keys=await pg.evaluate("caches.keys()");print('caches',keys)
        n=await pg.evaluate("caches.open('nb-app-v3.0.0').then(c=>c.keys()).then(k=>k.length)");print('shell entries',n)
        await pg.context.set_offline(True)
        await pg.goto(pg.url.split('/test/')[0]+'/index.html');await pg.wait_for_timeout(2500)
        print('offline title:',await pg.title())
        await pg.screenshot(path=shots+'/sw_offline.png')
        print('errors',[e for e in errs if 'ERR_INTERNET_DISCONNECTED' not in e][:5])
asyncio.run(main())
