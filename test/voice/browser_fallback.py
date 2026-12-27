"""Real browser (harness, iPhone viewport): NBVoice with /api/voice unreachable on the static server -> local fallback."""
import asyncio, json, sys
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app

async def main():
    async with open_app(path='/test/blank.html') as (page, shots, errors):
        await page.add_script_tag(url='/js/core.js'); await page.add_script_tag(url='/js/voice.js')
        r = await page.evaluate("""async () => {
          const a = await NBVoice.interpret('bogey, two putts', {hole:1, par:4});
          const b = await NBVoice.interpret('seven iron', {hole:1, par:4});
          return {a, b, id: NBVoice.deviceId(), avail: NBVoice.available(), st: NBVoice.status()};
        }""")
        print(json.dumps(r, indent=1))
        assert r['a']['source'] == 'local' and r['a']['actions'][0] == {'type': 'score', 'score': 5}
        assert r['a']['actions'][1] == {'type': 'putts', 'n': 2}
        assert r['b']['actions'][0] == {'type': 'shot', 'club': '7 iron'}
        assert r['avail'] is False
        print('page errors:', errors)
        print('BROWSER FALLBACK OK')
asyncio.run(main())
