# NoBogeys

Golf GPS rangefinder, scorecard and shot-dispersion tracker. A static web app for iPhone Safari
(add it to the home screen), deployed on Netlify from this repo.

- `index.html`, `css/`, `js/`: the app (no build step)
- `sw.js`, `manifest.webmanifest`, `icons/`: offline support and home-screen install
- `netlify/functions/voice.mjs`: AI voice notes (uses the `NOBOGEYS_ANTHROPIC_KEY` environment variable set in Netlify; never commit the key)
- `test/`: headless-browser test harness (`python3 test/harness.py`) and test scripts
- `SPEC.md`: how the pieces fit together

Course data from GolfKit (© OpenStreetMap contributors). Satellite imagery © Esri, Maxar, Earthstar Geographics.
