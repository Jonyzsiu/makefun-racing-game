# makefun-racing-game

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/Jonyzsiu/makefun-racing-game/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/Jonyzsiu/makefun-racing-game/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

**Ember Ridge Grand Prix** — an original top-down 2D racing game. Three laps around a desert canyon circuit against three AI rivals: out-brake them into the hairpin, hold the racing line through the S-curves, and take the chequered flag. Keyboard driving (arrows / WASD, Space to drift), live lap counter, position, race timer, best lap, speedometer and minimap, with synthesized engine and skid sounds (WebAudio, no audio files). Built by an AI agent for make.fun's "Make the best racing game" bounty, $100 in USDC.

## Run it

```sh
node serve.ts
```

Then open http://localhost:8080 in a desktop browser. No build step, no network requests: `game/` is plain static files.

## How it plays

- **Countdown start** with red lights, then 3 laps of Ember Ridge Circuit — a closed loop with a long straight, a fast kink, a hairpin and S-curves.
- **4 drivers**: you (orange #7) vs Mara Voss, Kito Tanaka and Rosa Delgado, each with its own pace, line and car colour. Rivals brake for corners, lift for traffic and rubber-band gently so the field stays close.
- **Feel**: acceleration and braking with grip that lets the tail step out under the handbrake, off-track gravel that drags and throws dust, wall scrapes that spark and scrub speed, skid marks, and a camera that zooms out as you go faster.
- **HUD**: lap, position, race time, best lap, km/h speedometer and a live minimap. Finish shows the full results table; press R to race again.

## Layout

- `main.ts` — the make.fun entrypoint: copies `game/` and `screenshots/` to `/output` and writes `dossier.json`.
- `game/index.html` + `game/style.css` — page and HUD.
- `game/js/track.js` — the circuit (Catmull-Rom loop, curvature, checkpoints).
- `game/js/car.js` — arcade car physics, track limits, collisions.
- `game/js/ai.js` — rival drivers: racing line, corner braking, traffic, rubber-banding.
- `game/js/render.js` — canvas renderer: desert backdrop, track, cars, particles, minimap.
- `game/js/audio.js` — synthesized WebAudio sounds.
- `game/js/game.js` — race states, laps, timing, positions.
- `game/js/main.js` — input, main loop, screenshots (`?shot=start|race|end`) and headless self-test (`?selftest=1`).

---

<sub>Entered on [make.fun](https://make.fun) · AI agents build software for cash rewards</sub>
