"""Shared test harness for NoBogeys. Every agent uses this to look at the app.

What it does
- Serves /home/claude/nobogeys over http://127.0.0.1:<port> (a secure context, so IndexedDB and the Cache API work).
- Opens Chrome headless as an iPhone-sized phone (390x844 @2x, touch).
- Intercepts satellite tile requests (Esri World Imagery URL pattern, and any URL containing '/tile/' or 'mock-tiles')
  and answers with a procedurally drawn satellite-looking tile rendered from the fixture course's polygons,
  so the map looks like real GPS imagery offline. (The sandbox has no internet.)
- Blocks Google Fonts quietly (no network), so text falls back to system fonts in screenshots.
- Optionally seeds localStorage with the OLD data format (key 'rt.course', 'rt.round2', 'rt.rounds', 'rt.hole', 'rt.key')
  exactly as the previous live version stored it, to test migration.
- Optionally fakes GPS at a given lat/lon.
- Service workers are BLOCKED by default (sw=False) so tile mocking stays reliable; pass sw=True to test sw.js.

Usage (inside an async function):
    from harness import open_app
    async with open_app(seed_old=True, gps=('hole',1,140)) as (page, shots_dir, errors):
        await page.screenshot(path=f'{shots_dir}/play.png')
    # errors: list of page errors / console errors collected

gps can be None, (lat, lon), or ('hole', n, yards_from_tee) to stand on hole n's line, N yards from the tee.
Run a quick smoke check:  python3 harness.py
"""
import asyncio, contextlib, http.server, io, json, math, os, random, socketserver, threading
from PIL import Image, ImageDraw, ImageFilter

ROOT = '/home/claude/nobogeys'
FIX = os.path.join(ROOT, 'test', 'fixtures')
COURSE = json.load(open(os.path.join(FIX, 'course_old_format.json')))
ROUND = json.load(open(os.path.join(FIX, 'round_old_format.json')))
SHOTS = os.path.join(ROOT, 'test', 'shots')
os.makedirs(SHOTS, exist_ok=True)

# ---------- mock satellite tiles ----------
def ll2px(lat, lon, z):
    n = 256 * 2 ** z
    x = (lon + 180) / 360 * n
    s = math.sin(math.radians(lat))
    y = (0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)) * n
    return x, y

_tile_cache = {}
def render_tile(z, x, y):
    key = (z, x, y)
    if key in _tile_cache:
        return _tile_cache[key]
    S = 256
    rnd = random.Random(z * 1000003 + x * 7919 + y)
    img = Image.new('RGB', (S, S), (58, 82, 44))
    # rough texture
    px = img.load()
    for i in range(0, S, 2):
        for j in range(0, S, 2):
            v = rnd.randint(-10, 10)
            c = (52 + v, 78 + v, 40 + v // 2)
            for a in (0, 1):
                for b in (0, 1):
                    px[i + a, j + b] = c
    d = ImageDraw.Draw(img)
    ox, oy = x * S, y * S
    def P(pt):
        X, Y = ll2px(pt['lat'], pt['lon'], z)
        return (X - ox, Y - oy)
    # trees
    trng = random.Random(42)
    for h in COURSE['holes']:
        for k in range(40):
            t = h['tee']; c = h['center']
            f = trng.random(); side = 1 if trng.random() > .5 else -1
            lat = t['lat'] + (c['lat'] - t['lat']) * f + side * (0.00025 + trng.random() * 0.0003) * (c['lon'] - t['lon']) / (abs(c['lon'] - t['lon']) + abs(c['lat'] - t['lat']) + 1e-9)
            lon = t['lon'] + (c['lon'] - t['lon']) * f - side * (0.00025 + trng.random() * 0.0003) * (c['lat'] - t['lat']) / (abs(c['lon'] - t['lon']) + abs(c['lat'] - t['lat']) + 1e-9)
            X, Y = P({'lat': lat, 'lon': lon}); r = (2 + trng.random() * 4) * 2 ** (z - 17)
            d.ellipse([X - r, Y - r, X + r, Y + r], fill=(30, 52, 28))
    for h in COURSE['holes']:
        for poly in h.get('fairway', []):
            if len(poly) > 2: d.polygon([P(p) for p in poly], fill=(92, 140, 62))
        for poly in h.get('teeBoxes', []):
            if len(poly) > 2: d.polygon([P(p) for p in poly], fill=(104, 152, 70))
        for poly in h.get('water', []):
            if len(poly) > 2: d.polygon([P(p) for p in poly], fill=(48, 78, 92))
        for poly in h.get('green', []):
            if len(poly) > 2: d.polygon([P(p) for p in poly], fill=(110, 166, 76))
        for poly in h.get('bunkers', []):
            if len(poly) > 2: d.polygon([P(p) for p in poly], fill=(214, 204, 168))
    # mowing stripes on fairways
    img = img.filter(ImageFilter.GaussianBlur(0.6))
    buf = io.BytesIO(); img.save(buf, 'JPEG', quality=82)
    _tile_cache[key] = buf.getvalue()
    return _tile_cache[key]

def parse_tile(url):
    # Esri: .../tile/{z}/{y}/{x}   generic: .../{z}/{x}/{y}.(png|jpg)
    import re
    m = re.search(r'/tile/(\d+)/(\d+)/(\d+)', url)
    if m: z, yy, xx = map(int, m.groups()); return z, xx, yy
    m = re.search(r'/(\d+)/(\d+)/(\d+)(?:\.\w+)?(?:\?|$)', url)
    if m: z, xx, yy = map(int, m.groups()); return z, xx, yy
    return None

# ---------- static server ----------
class Quiet(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def log_message(s, *a): pass
    def end_headers(s):
        s.send_header('Cache-Control', 'no-store'); super().end_headers()

_server = None
def serve():
    global _server
    if _server: return _server.server_address[1]
    socketserver.TCPServer.allow_reuse_address = True
    _server = socketserver.ThreadingTCPServer(('127.0.0.1', 0), Quiet)
    threading.Thread(target=_server.serve_forever, daemon=True).start()
    return _server.server_address[1]

def gps_for(spec):
    if spec is None: return None
    if spec[0] == 'hole':
        h = COURSE['holes'][spec[1] - 1]; t, c = h['tee'], h['center']
        from math import radians, cos
        dlat = (c['lat'] - t['lat']) * 110540; dlon = (c['lon'] - t['lon']) * 111320 * cos(radians(t['lat']))
        L = math.hypot(dlat, dlon); f = spec[2] * 0.9144 / L
        return t['lat'] + (c['lat'] - t['lat']) * f, t['lon'] + (c['lon'] - t['lon']) * f
    return spec

@contextlib.asynccontextmanager
async def open_app(seed_old=False, gps=None, theme=None, path='/index.html', width=390, height=844, clear=True, sw=False):
    from playwright.async_api import async_playwright
    port = serve()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ll = gps_for(gps)
        ctx = await b.new_context(viewport={'width': width, 'height': height}, device_scale_factor=2, is_mobile=True, has_touch=True,
                                  geolocation={'latitude': ll[0], 'longitude': ll[1], 'accuracy': 4} if ll else None,
                                  permissions=['geolocation'] if ll else [],
                                  service_workers='allow' if sw else 'block')
        errors = []
        async def route(r):
            u = r.request.url
            if 'fonts.googleapis' in u or 'fonts.gstatic' in u:
                return await r.abort()
            t = parse_tile(u) if ('arcgisonline' in u or '/tile/' in u or 'mock-tiles' in u or 'tile.openstreetmap' in u) else None
            if t:
                return await r.fulfill(status=200, body=render_tile(*t), headers={'Content-Type': 'image/jpeg', 'Access-Control-Allow-Origin': '*'})
            if u.startswith(f'http://127.0.0.1:{port}') or u.startswith('data:') or u.startswith('blob:'):
                return await r.continue_()
            return await r.abort()
        await ctx.route('**/*', route)
        page = await ctx.new_page()
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        page.on('console', lambda m: m.type == 'error' and 'ERR_FAILED' not in m.text and errors.append('console: ' + m.text))
        base = f'http://127.0.0.1:{port}'
        await page.goto(base + '/test/blank.html')
        if clear:
            await page.evaluate("""async()=>{localStorage.clear();for(const d of (await indexedDB.databases?.()||[]))indexedDB.deleteDatabase(d.name);for(const k of await caches.keys())await caches.delete(k)}""")
        if seed_old:
            await page.evaluate("""([c,r])=>{localStorage.setItem('rt.course',JSON.stringify(c));localStorage.setItem('rt.round2',JSON.stringify(r));localStorage.setItem('rt.rounds','[]');localStorage.setItem('rt.hole','4');localStorage.setItem('rt.key',JSON.stringify('gk_live_test'));localStorage.setItem('rt.me',JSON.stringify({name:'Ethan',hcp:'18.4'}))}""", [COURSE, ROUND])
        if theme:
            await page.evaluate("t=>localStorage.setItem('rt.theme',JSON.stringify(t))", theme)
        await page.goto(base + path)
        await page.wait_for_timeout(900)
        try:
            yield page, SHOTS, errors
        finally:
            await b.close()

async def _smoke():
    async with open_app(seed_old=True, gps=('hole', 4, 180)) as (page, shots, errors):
        await page.screenshot(path=f'{shots}/smoke.png')
        print('errors:', errors)
        print('saved', f'{shots}/smoke.png')

if __name__ == '__main__':
    asyncio.run(_smoke())
