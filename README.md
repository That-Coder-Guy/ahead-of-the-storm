# Ahead of the storm

A first-person driving game set on the mostly empty grass plains of Nebraska as a thunderstorm rolls in. It runs in the browser. Everything you see and hear is generated in code: there are no image, model or sound files in the game. The truck is a 1997 Chevrolet C1500 Work Truck, modelled from drawings and photos.

**[Play it in your browser](https://that-coder-guy.github.io/ahead-of-the-storm/)**

![Driving toward the storm at 8:42 PM](screenshots/opening-drive.png)

| Heavy rain | Night, with the optional tornado |
|---|---|
| ![Heavy rain on the windshield](screenshots/in-the-rain.png) | ![A moonlit tornado](screenshots/tornado-night.png) |

## Run it locally

You need [Node.js](https://nodejs.org) and an internet connection (three.js and the menu font load from public servers).

```
npm start
```

Then open http://localhost:5173. There is nothing to install or build first. Opening `index.html` by double-clicking does not work, because browsers block JavaScript modules on pages loaded from disk.

To host it, copy `index.html` and `src/` to any static web host.

The game needs WebGL2 and hardware acceleration. It was developed on an RTX 4070 Ti in Microsoft Edge and also tested on Intel UHD 770 integrated graphics, where Low quality suits it best. It starts and draws correctly in test builds of Firefox and WebKit on Windows. Phones, Macs and AMD graphics have not been tested. If it runs slowly, lower the graphics quality under More settings.

## Settings

Time of day and distance to the storm are on the title screen. Press Esc to change them during a drive. More settings has clock speed, graphics quality, units, volume, field of view, mouse sensitivity, a tornado, and reduced lightning flashes.

**The game contains flashing lightning.** Turn on Reduce flashes if you are sensitive to it.

## Controls

| Key | Action |
|---|---|
| W A S D or arrows | Drive |
| Space | Handbrake |
| Mouse | Look around, after clicking the view |
| O | Outside view; the mouse circles the truck |
| B | Look back while held |
| V | Wipers |
| H | Headlights |
| Q, E | Turn signals |
| G | Horn |
| T | Radio |
| C | Cruise control |
| P | Autopilot |
| R | Back on the road |
| Esc | Pause and settings |

Gamepads and touch screens are supported in code but have not been tested on real devices.

## Development

[ARCHITECTURE.md](ARCHITECTURE.md) explains the coordinates, rendering, storm model and modules. The test tools need `npm install` and Microsoft Edge; set `BROWSER_PATH` to use another Chromium browser.

- `node tools/shot.mjs --out shots/a.png --q "tod=20&storm=6"` renders a screenshot and prints console errors
- `node tools/smoke.mjs` plays the real game for a couple of minutes and reports errors and frame times; `node tools/smoke.mjs 30 <url>` does the same for a hosted copy
- `node tools/preload.mjs` refreshes the preload list in `index.html` after adding or removing a source file
