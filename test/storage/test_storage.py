"""Browser tests for js/storage.js (NBStore). Run: cd /home/claude/nobogeys/test && python3 storage/test_storage.py"""
import asyncio, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from harness import open_app, COURSE, ROUND

PAGE = '/test/storage/page.html'
TILE = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/17/{y}/{x}'
results = []

def check(name, cond, detail=''):
    results.append((name, bool(cond)))
    print(('PASS ' if cond else 'FAIL ') + name + ('' if cond else f'  -> {detail}'))

async def ready(page):
    await page.wait_for_function('window.NBStore && NBStore.migrationReport && NBStore.backend')
    await page.evaluate('NBStore.ready')

async def main():
    async with open_app(seed_old=True, path=PAGE) as (page, shots, errors):
        await ready(page)
        rep = await page.evaluate('NBStore.migrationReport')
        check('backend is idb', rep.get('backend') == 'idb', rep)
        check('migration ran', rep['migrated'] and 'rt.course' in rep['from'] and 'rt.round2' in rep['from'], rep)
        check('courseIds reported', rep['courseIds'] == [COURSE['id']], rep)
        lst = await page.evaluate('NBStore.listCourses()')
        check('listCourses has 1 course of 18 holes', len(lst) == 1 and lst[0]['holes'] == 18 and lst[0]['name'] == COURSE['name'], lst)
        c = await page.evaluate(f'NBStore.getCourse({json.dumps(COURSE["id"])})')
        check('getCourse returns identical course', c == COURSE)
        check('activeCourse is migrated course', (await page.evaluate('NBStore.activeCourse().then(c=>c&&c.id)')) == COURSE['id'])
        r = await page.evaluate('NBStore.getRound()')
        check('round migrated', r and r['id'] == ROUND['id'] and r['scores'] == ROUND['scores'], r)
        prefs = await page.evaluate("[NBStore.pref('key',''),NBStore.pref('hole',1),NBStore.pref('me',null),NBStore.pref('units','yd'),localStorage.getItem('nb.migrated')]")
        check('prefs carried over', prefs == ['gk_live_test', 4, {'name': 'Ethan', 'hcp': '18.4'}, 'yd', '1'], prefs)
        old = await page.evaluate("['rt.course','rt.round2','rt.rounds','rt.hole','rt.key','rt.me'].every(k=>localStorage.getItem(k)!==null)")
        check('old keys still present', old)

        # second load: no duplicates, no re-migration
        await page.evaluate('NBStore.saveFinishedRound(Object.assign({},window.__r||{},{id:"done1",date:"2026-12-21",scores:{me:{}}}))')
        await page.reload(); await ready(page)
        rep2 = await page.evaluate('NBStore.migrationReport')
        check('second load does not migrate', rep2['migrated'] is False, rep2)
        n = await page.evaluate('Promise.all([NBStore.listCourses(),NBStore.listRounds()]).then(([a,b])=>[a.length,b.length])')
        check('no duplicates after reload', n == [1, 1], n)

        # old-format rounds (both shapes, missing ids) migrate idempotently
        await page.evaluate("""()=>{localStorage.setItem('rt.rounds',JSON.stringify([{date:'2026-11-01',courseId:'x',holes:{1:{score:5}}},{date:'2026-11-02',scores:{me:{1:{score:4}}},players:[{id:'me',name:'E'}]}]));localStorage.removeItem('nb.migrated')}""")
        await page.reload(); await ready(page)
        await page.evaluate("localStorage.removeItem('nb.migrated')")
        await page.reload(); await ready(page)
        rs = await page.evaluate('NBStore.listRounds()')
        check('old rounds normalized, not duplicated', len(rs) == 3 and all(x.get('id') and x.get('scores', {}).get('me') is not None and x.get('players') for x in rs), rs)
        check('rounds newest first', [x['date'] for x in rs] == sorted([x['date'] for x in rs], reverse=True), [x['date'] for x in rs])
        check('course still single', len(await page.evaluate('NBStore.listCourses()')) == 1)

        # older rt.round (.holes) shape when no rt.round2
        await page.evaluate("""async()=>{localStorage.removeItem('rt.round2');localStorage.setItem('rt.round',JSON.stringify({courseId:'wildhorse-test',courseName:'W',holes:{1:{score:6}}}));localStorage.removeItem('nb.migrated');localStorage.removeItem('nb.round');await NBStore.saveRound(null)}""")
        await page.reload(); await ready(page)
        r = await page.evaluate('NBStore.getRound()')
        check('rt.round .holes converted', r and r['scores'] == {'me': {'1': {'score': 6}}} and r['players'][0]['id'] == 'me' and r['players'][0]['name'] == 'Ethan', r)
        await page.evaluate("localStorage.setItem('rt.round2',localStorage.getItem('rt.round2')||'null')")

        # flag set but IndexedDB wiped -> re-migrate
        await page.evaluate("""()=>new Promise(res=>{const r=indexedDB.deleteDatabase('nobogeys');r.onsuccess=r.onerror=r.onblocked=()=>res()})""")
        await page.reload(); await ready(page)
        rep3 = await page.evaluate('NBStore.migrationReport')
        check('re-migrates after IDB wipe', rep3['migrated'] and len(await page.evaluate('NBStore.listCourses()')) == 1, rep3)

        # gk cache
        g = await page.evaluate("""async()=>{let calls=0;const f=()=>{calls++;return Promise.resolve({holes:[1,2],n:calls})};
          const a=await NBStore.gk('get_hole',{courseId:'w',hole:1},f);
          const b=await NBStore.gk('get_hole',{hole:1,courseId:'w'},f);
          const n1=await NBStore.gk('get_water',{hole:9},()=>{calls++;return null});
          const n2=await NBStore.gk('get_water',{hole:9},()=>{calls++;return {x:1}});
          let err='';try{await NBStore.gk('bad',{},()=>Promise.reject(new Error('boom')))}catch(e){err=e.message}
          const c=await NBStore.gk('bad',{},()=>({ok:1}));
          const [p,q]=await Promise.all([NBStore.gk('par',{a:1},async()=>{calls++;return 7}),NBStore.gk('par',{a:1},async()=>{calls++;return 8})]);
          return {a,b,n1,n2,err,c,p,q,calls}}""")
        check('gk caches (key order independent, no second fetch)', g['a'] == g['b'] == {'holes': [1, 2], 'n': 1}, g)
        check('gk caches null', g['n1'] is None and g['n2'] is None, g)
        check('gk errors propagate & not cached', g['err'] == 'boom' and g['c'] == {'ok': 1}, g)
        check('gk dedupes concurrent calls', g['p'] == g['q'] == 7 and g['calls'] == 3, g)
        await page.reload(); await ready(page)
        g2 = await page.evaluate("NBStore.gk('get_hole',{courseId:'w',hole:1},()=>{throw new Error('should not fetch')})")
        check('gk cache survives reload', g2 == {'holes': [1, 2], 'n': 1}, g2)

        # tiles
        urls = [TILE.format(y=50000 + i, x=21000) for i in range(8)]
        t = await page.evaluate("""async(urls)=>{const sync0=NBStore.tileURL(urls[0]);const b=await NBStore.cacheTile(urls[0]);const sync1=NBStore.tileURL(urls[0]);
          const bad=await NBStore.cacheTile('http://127.0.0.1:1/nope.jpg');
          let prog=[];const pf=await NBStore.prefetchTiles(urls.concat(['http://127.0.0.1:1/x/nope.jpg']),(d,t)=>prog.push([d,t]));
          const st=await NBStore.tileStats();
          const im=document.createElement('img');im.src=sync1;document.getElementById('tiles').append(im);await im.decode();
          return {sync0,b,sync1,bad,pf,last:prog[prog.length-1],st,w:im.naturalWidth}}""", urls)
        check('tileURL miss returns url', t['sync0'] == urls[0], t)
        check('cacheTile -> blob URL, tileURL then sync blob', t['b'].startswith('blob:') and t['sync1'] == t['b'], t)
        check('cacheTile failure resolves to url', t['bad'] == 'http://127.0.0.1:1/nope.jpg', t)
        check('prefetchTiles counts', t['pf'] == {'ok': 8, 'failed': 1} and t['last'] == [9, 9], t)
        check('tileStats', t['st']['count'] == 8 and t['st']['bytes'] > 1000, t['st'])
        check('blob tile renders as 256px image', t['w'] == 256, t['w'])
        await page.reload(); await ready(page)
        lazy = await page.evaluate("""async(u)=>{const a=NBStore.tileURL(u);await new Promise(r=>setTimeout(r,300));return [a,NBStore.tileURL(u)]}""", urls[3])
        check('tileURL lazily finds Cache API tile after reload', lazy[0] == urls[3] and lazy[1].startswith('blob:'), lazy)
        # offline: tile served from cache even though network fails
        await page.context.set_offline(True)
        off = await page.evaluate("(u)=>NBStore.cacheTile(u)", urls[5])
        await page.context.set_offline(False)
        check('cached tile works offline', off.startswith('blob:'), off)
        await page.evaluate('NBStore.clearTiles()')
        check('clearTiles', (await page.evaluate('NBStore.tileStats()'))['count'] == 0)

        # export / import round trip
        e = await page.evaluate(f"""async()=>{{const t=await NBStore.exportCourse({json.dumps(COURSE['id'])});const o=JSON.parse(t);
          await NBStore.deleteCourse({json.dumps(COURSE['id'])});const after=(await NBStore.listCourses()).length;
          const c=await NBStore.importCourse(t);const bare=await NBStore.importCourse(JSON.stringify(Object.assign({{}},o.course,{{id:'bare'}})));
          let bad='';try{{await NBStore.importCourse('{{"holes":"x"}}')}}catch(e){{bad=e.message}}
          let bad2='';try{{await NBStore.importCourse('not json')}}catch(e){{bad2=e.message}}
          return {{fmt:o.format,v:o.version,after,same:JSON.stringify(c)===JSON.stringify(o.course),bare:bare.id,bad,bad2,n:(await NBStore.listCourses()).length,active:NBStore.pref('activeCourse')}}}}""")
        check('exportCourse format tag', e['fmt'] == 'nobogeys-course' and e['v'] == 1, e)
        check('importCourse round-trips', e['after'] == 0 and e['same'] and e['bare'] == 'bare' and e['n'] == 2, e)
        check('importCourse rejects invalid', e['bad'] and e['bad2'], e)
        a = await page.evaluate("""async()=>{const t=await NBStore.exportAll();const o=JSON.parse(t);const nr0=o.rounds.length;
          const hasKey=t.includes('gk_live_test');
          for(const c of await NBStore.listCourses())await NBStore.deleteCourse(c.id);for(const r of await NBStore.listRounds())await NBStore.deleteRound(r.id);
          const res=await NBStore.importAll(t);
          const oldfmt=await NBStore.importAll(JSON.stringify({rounds:[{id:'oldx',date:'2025-01-01',holes:{1:{score:3}}}],round:null}));
          return {fmt:o.format,hasKey,res,oldfmt,nc:(await NBStore.listCourses()).length,nr:(await NBStore.listRounds()).length,nr0}}""")
        check('exportAll excludes GolfKit key', not a['hasKey'] and a['fmt'] == 'nobogeys-backup', a)
        check('importAll restores', a['nr0'] >= 2 and a['res'] == {'courses': 2, 'rounds': a['nr0']} and a['nc'] == 2, a)
        check('importAll accepts old {rounds,round}', a['oldfmt'] == {'courses': 0, 'rounds': 1} and a['nr'] == a['nr0'] + 1, a)
        est = await page.evaluate('NBStore.estimate()')
        check('estimate', isinstance(est.get('usage'), (int, float)) and 'persisted' in est, est)
        await page.screenshot(path=f'{shots}/storage/idb.png')
        check('no page errors (idb)', not errors, errors)

    # fallback: IndexedDB unavailable
    async with open_app(seed_old=True, path='/test/blank.html') as (page, shots, errors):
        await page.add_init_script("Object.defineProperty(window,'indexedDB',{value:undefined,configurable:true})")
        await page.goto(page.url.replace('/test/blank.html', PAGE)); await ready(page)
        rep = await page.evaluate('NBStore.migrationReport')
        check('fallback backend is memory', rep['backend'] == 'memory' and rep['migrated'], rep)
        await page.evaluate("NBStore.saveFinishedRound({id:'fb1',date:'2026-12-22',scores:{me:{}}})")
        await page.reload(); await ready(page)
        n = await page.evaluate('Promise.all([NBStore.listCourses(),NBStore.listRounds(),NBStore.getRound()]).then(([a,b,r])=>[a.length,b.length,!!r])')
        check('fallback persists across reload without dupes', n == [1, 1, True], n)
        g = await page.evaluate("(async()=>{await NBStore.gk('t',{a:1},()=>5);return NBStore.gk('t',{a:1},()=>6)})()")
        check('fallback gk cache', g == 5, g)
        check('no page errors (fallback)', not errors, errors)

    failed = [n for n, ok in results if not ok]
    print(f'\n{len(results) - len(failed)}/{len(results)} passed')
    sys.exit(1 if failed else 0)

asyncio.run(main())
