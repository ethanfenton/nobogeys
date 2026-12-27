import asyncio, base64
from playwright.async_api import async_playwright
SVG = """<svg xmlns='http://www.w3.org/2000/svg' width='180' height='180' viewBox='0 0 180 180'>
<defs><radialGradient id='g' cx='.7' cy='.15' r='1'><stop offset='0' stop-color='#1B2A17'/><stop offset='.7' stop-color='#0A0E0C'/></radialGradient></defs>
<rect width='180' height='180' fill='url(#g)'/>
<circle cx='90' cy='90' r='58' fill='none' stroke='#D4F84A' stroke-width='12'/>
<circle cx='90' cy='90' r='31' fill='none' stroke='#F3F6F2' stroke-width='12'/>
<circle cx='90' cy='90' r='10' fill='#D4F84A'/></svg>"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await b.new_page(viewport={'width': 180, 'height': 180})
        await pg.set_content(f"<html><body style='margin:0'>{SVG}</body></html>")
        png = await pg.screenshot(path='/home/claude/nobogeys/test/shots/design/apple_touch_icon.png')
        await b.close()
    uri = 'data:image/png;base64,' + base64.b64encode(png).decode()
    s = open('/home/claude/nobogeys/index.html').read().replace('href="APPLE_TOUCH_ICON"', f'href="{uri}"')
    open('/home/claude/nobogeys/index.html', 'w').write(s); print(len(uri))
asyncio.run(main())
