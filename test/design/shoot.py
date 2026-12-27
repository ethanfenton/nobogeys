"""Design-team screenshot runner. Uses stubs for storage/map only when the real files are missing (or STUB=1)."""
import asyncio, os, sys
sys.path.insert(0, '/home/claude/nobogeys/test')
from harness import open_app, ROOT
OUT = os.path.join(ROOT, 'test/shots/design')
STUB = os.environ.get('STUB') == '1'

async def _voice_offline(route):
    # no Netlify function in the sandbox: answer the free probe as "not configured" so the app shows basic phrases
    if route.request.method == 'OPTIONS':
        return await route.fulfill(status=204)
    await route.fulfill(status=503, body='{"error":"offline in test"}', headers={'Content-Type': 'application/json'})

async def stubify(page, voice=True):
    used = False
    if voice: await page.route('**/api/voice', _voice_offline)
    for f in ('storage', 'map', 'dispersion', 'voice'):
        if STUB or not os.path.exists(os.path.join(ROOT, 'js', f + '.js')):
            body = open(os.path.join(ROOT, 'test/design/stubs', f + '.js')).read()
            async def h(route, body=body):
                await route.fulfill(status=200, body=body, headers={'Content-Type': 'application/javascript'})
            await page.route(f'**/js/{f}.js', h); used = True
    if used:
        await page.reload(); await page.wait_for_timeout(1200)

async def shot(page, name):
    await page.wait_for_timeout(500)
    await page.screenshot(path=f'{OUT}/{name}.png'); print('shot', name)
