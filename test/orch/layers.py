import asyncio,sys,json;sys.path.insert(0,'/home/claude/nobogeys/test')
from harness import open_app
async def main():
    async with open_app(seed_old=True,gps=(37.80,-122.27)) as (pg,shots,errs):  # far from the course, like the user
        cdp=await pg.context.new_cdp_session(pg)
        await cdp.send('LayerTree.enable');layers={}
        cdp.on('LayerTree.layerTreeDidChange',lambda e:layers.update({'l':e.get('layers') or []}))
        async def report(tag):
            await pg.wait_for_timeout(1500)
            L=layers.get('l',[]);area=sum(l['width']*l['height'] for l in L if l.get('drawsContent'))
            big=sorted(((l['width'],l['height']) for l in L if l.get('drawsContent')),key=lambda x:-x[0]*x[1])[:3]
            imgs=await pg.evaluate("document.querySelectorAll('.nbm-tiles img').length")
            heap=await pg.evaluate("performance.memory?Math.round(performance.memory.usedJSHeapSize/1e6):null")
            print(f"{tag}: layers={len(L)} drawn_area={area/1e6:.1f}Mpx (screen {390*844/1e6:.2f}Mpx css) biggest={big} tile_imgs={imgs} heapMB={heap}")
        await report('load')
        box=await pg.evaluate("(()=>{const r=document.querySelector('.nbm').getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()")
        cx,cy=box
        for i in range(12):
            for sgn in (1,-1):
                await cdp.send('Input.synthesizePinchGesture',{'x':cx,'y':cy,'scaleFactor':2.2 if sgn>0 else 0.45,'relativeSpeed':1600,'gestureSourceType':'touch'})
        await report('after 24 pinches')
        print('errors',errs[:3])
asyncio.run(main())
