// Bootstrap: input, the main loop, the overlays, and the hooks the maker
// uses to take screenshots (?shot=start|race|end) and to self-test
// (?selftest=1 runs a full autopilot race headlessly and reports).

import { createGame, fmtTime, TOTAL_LAPS } from './game.js';
import { createRenderer } from './render.js';
import { unlockAudio, beep } from './audio.js';

const canvas = document.getElementById('game');
const minimap = document.getElementById('minimap');
const renderer = createRenderer(canvas, minimap);

const el = {
  hud: document.getElementById('hud'),
  title: document.getElementById('title'),
  countdown: document.getElementById('countdown'),
  cdText: document.getElementById('cd-text'),
  cdLights: document.getElementById('cd-lights'),
  finish: document.getElementById('finish'),
  finishTitle: document.getElementById('finish-title'),
  finishSub: document.getElementById('finish-sub'),
  results: document.getElementById('results'),
  pause: document.getElementById('pause'),
  selftest: document.getElementById('selftest'),
};

const params = new URLSearchParams(location.search);
const shotScene = params.get('shot');
const selftest = params.get('selftest') === '1';

const keys = new Set();
const input = { steer: 0, throttle: 0, brake: 0, handbrake: false };

function readInput() {
  const left = keys.has('ArrowLeft') || keys.has('KeyA');
  const right = keys.has('ArrowRight') || keys.has('KeyD');
  const up = keys.has('ArrowUp') || keys.has('KeyW');
  const down = keys.has('ArrowDown') || keys.has('KeyS');
  input.steer = (left ? -1 : 0) + (right ? 1 : 0);
  input.throttle = up ? 1 : 0;
  input.brake = down ? 1 : 0;
  input.handbrake = keys.has('Space');
}

window.addEventListener('keydown', (e) => {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  unlockAudio();
  keys.add(e.code);
  if (e.code === 'Enter') {
    if (game.state === 'title') startRace();
    else if (game.state === 'finished') startRace();
  }
  if (e.code === 'KeyR') startRace();
  if (e.code === 'KeyP' || e.code === 'Escape') togglePause();
  if (e.code === 'KeyM') {
    const muted = game.toggleMute();
    showToast(muted ? 'Sound off' : 'Sound on');
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

let toastTimer = 0;
function showToast(text) {
  const msg = document.getElementById('hud-msg');
  msg.textContent = text;
  toastTimer = 1.2;
}

const game = createGame(onEvent);
let prevSkid = { x: 0, y: 0 };

function onEvent(name, data) {
  if (name === 'countdown') {
    el.title.classList.add('hidden');
    el.finish.classList.add('hidden');
    el.hud.classList.remove('hidden');
    el.countdown.classList.remove('hidden');
  } else if (name === 'countdownTick') {
    el.cdText.textContent = data.mark;
    const lights = el.cdLights.querySelectorAll('span');
    const lit = data.mark === 'GO!' ? 3 : Number(data.mark);
    lights.forEach((s, i) => {
      s.classList.toggle('on', i < lit && data.mark !== 'GO!');
      s.classList.toggle('go', data.mark === 'GO!');
    });
  } else if (name === 'go') {
    el.countdown.classList.add('hidden');
  } else if (name === 'finished') {
    el.hud.classList.remove('hidden');
    el.finish.classList.remove('hidden');
    const pos = data.playerPos;
    el.finishTitle.textContent = pos === 1 ? 'You win!' : `P${pos} — race over`;
    el.finishSub.textContent = pos === 1
      ? `A lights-to-flag victory at Ember Ridge. Total ${fmtTime(game.player.finishTime)} · best lap ${fmtTime(game.player.bestLap)}.`
      : `Winner: ${data.results[0].name} in ${fmtTime(data.results[0].finishTime)}. Your best lap ${fmtTime(game.player.bestLap)}.`;
    el.results.innerHTML = '<tr><th>POS</th><th>DRIVER</th><th>BEST LAP</th><th>TIME</th></tr>' +
      data.results.map((car, i) => {
        const gap = i === 0 ? '' : `+${(car.finishTime - data.results[0].finishTime).toFixed(2)}s`;
        return `<tr class="${car.isPlayer ? 'you' : ''}"><td>${i + 1}</td>` +
          `<td><span class="swatch" style="background:${car.color}"></span>${car.name}</td>` +
          `<td>${fmtTime(car.bestLap)}</td><td>${fmtTime(car.finishTime)} ${gap}</td></tr>`;
      }).join('');
  } else if (name === 'paused') {
    el.pause.classList.remove('hidden');
  } else if (name === 'resumed') {
    el.pause.classList.add('hidden');
  } else if (name === 'title') {
    el.title.classList.remove('hidden');
    el.finish.classList.add('hidden');
    el.countdown.classList.add('hidden');
    el.pause.classList.add('hidden');
  }
}

function startRace() {
  unlockAudio();
  el.pause.classList.add('hidden');
  game.startCountdown();
}

function togglePause() {
  if (game.togglePause()) {
    // onEvent handles the overlay.
  }
}

document.getElementById('btn-start').addEventListener('click', startRace);
document.getElementById('btn-again').addEventListener('click', startRace);

let last = performance.now();
let elapsed = 0;

function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000 || 1 / 60);
  last = now;
  elapsed += dt;
  readInput();
  const wasPaused = game.paused;
  game.update(dt, input, elapsed);
  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) document.getElementById('hud-msg').textContent = '';
  }
  // Skid marks + particles from the player's tyres.
  const p = game.player;
  if (game.state === 'racing' && !wasPaused) {
    if (p.drifting || p.offTrack) {
      const rearX = p.x - Math.cos(p.angle) * 16;
      const rearY = p.y - Math.sin(p.angle) * 16;
      if (p.drifting) {
        renderer.addSkid(prevSkid.x || rearX, prevSkid.y || rearY, rearX, rearY);
        if (Math.random() < 0.5) renderer.burst(rearX, rearY, 'smoke', 1);
      }
      if (p.offTrack && Math.random() < 0.6) renderer.burst(rearX, rearY, 'dust', 2);
      if (p.scraping && Math.random() < 0.7) renderer.burst(p.x, p.y, 'spark', 2);
      prevSkid = { x: rearX, y: rearY };
    } else {
      prevSkid = { x: 0, y: 0 };
    }
  }
  renderer.update(dt);
  renderer.render(game.cars, game.player, dt, elapsed);
  requestAnimationFrame(frame);
}

// ---- maker hooks: deterministic screenshots and a headless self-test ----
if (shotScene) {
  game.setupShot(shotScene);
  if (shotScene === 'start') {
    el.title.classList.remove('hidden');
  } else {
    el.title.classList.add('hidden');
    el.hud.classList.remove('hidden');
    if (shotScene === 'end') {
      // onEvent('finished') already filled the results table.
    }
  }
  // Render a few frames so particles/skids settle, then freeze on a frame.
  for (let i = 0; i < 5; i++) renderer.render(game.cars, game.player, 1 / 60, i / 60);
  document.title = `shot:${shotScene}`;
} else if (selftest) {
  runSelfTest();
} else {
  game.toTitle();
  requestAnimationFrame(frame);
}

async function runSelfTest() {
  // Autopilot the player with the same AI brain and run the race to the end
  // through the real update loop, at fixed steps: proves the loop, the lap
  // counting and the finish work. Rendering is skipped; the result is written
  // into #selftest as JSON and into the document title.
  const result = { ok: false, steps: 0, laps: [], positions: [], errors: [] };
  try {
    game.setAutopilot(true);
    game.startCountdown();
    const dt = 1 / 60;
    let t = 0;
    let prevLap = 1;
    while (t < 400) {
      game.update(dt, { steer: 0, throttle: 0, brake: 0, handbrake: false }, t);
      t += dt;
      result.steps++;
      if (game.player.lap !== prevLap) {
        result.laps.push({ lap: prevLap, time: +game.raceTime.toFixed(2) });
        prevLap = game.player.lap;
      }
      // Stop stepping once the player is over the line: the rest of the
      // field gets projected times, exactly like the live game does.
      if (game.player.finished) break;
      if (game.state === 'finished') break;
    }
    // The results screen waits 1.4 s of real time after the player finishes.
    const t0 = Date.now();
    while (game.state !== 'finished' && Date.now() - t0 < 5000) {
      await new Promise((r) => setTimeout(r, 100));
    }
    result.positions = game.standings().map((c) => ({ name: c.name, time: c.finishTime == null ? null : +c.finishTime.toFixed(2) }));
    result.playerLap = game.player.lap;
    result.playerFinished = game.player.finished;
    result.playerBestLap = game.player.bestLap == null ? null : +game.player.bestLap.toFixed(2);
    result.raceTime = +game.raceTime.toFixed(2);
    result.state = game.state;
    result.ok = game.state === 'finished' && game.player.finished && game.player.lap > TOTAL_LAPS;
  } catch (err) {
    result.errors.push(String((err && err.stack) || err));
  }
  el.selftest.textContent = JSON.stringify(result);
  document.title = result.ok ? 'SELFTEST PASS' : 'SELFTEST FAIL';
}
