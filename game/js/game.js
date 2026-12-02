// The race itself: states, laps, timing, positions and the HUD.
// States: title -> countdown -> racing -> finished (paused overlays racing).

import { aiInput } from './ai.js';
import { collideCars, makeCar, placeOnGrid, stepCar } from './car.js';
import { track } from './track.js';
import { beep, engineSound, fanfare, setMuted, isMuted } from './audio.js';

export const TOTAL_LAPS = 3;
export const KMH = 0.36; // px/s -> km/h on the speedo (575 px/s reads ~207)

const DRIVERS = [
  { name: 'You', color: '#ff5a3c', accent: '#ffd166', number: 7, isPlayer: true, skill: 1, lateralOffset: 0 },
  { name: 'Mara Voss', color: '#2e7fe0', accent: '#bfe0ff', number: 12, skill: 0.985, lateralOffset: -14 },
  { name: 'Kito Tanaka', color: '#22b573', accent: '#c8f5dd', number: 23, skill: 0.965, lateralOffset: 16 },
  { name: 'Rosa Delgado', color: '#b04fe0', accent: '#ecd2ff', number: 44, skill: 0.945, lateralOffset: -6 },
];

const ORDINALS = ['1st', '2nd', '3rd', '4th'];

export function fmtTime(t) {
  if (t == null || !isFinite(t)) return '--:--.--';
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

export function createGame(onEvent) {
  const cars = DRIVERS.map((d) => makeCar(d));
  const player = cars[0];
  let state = 'title'; // title | countdown | racing | finished
  let paused = false;
  let autopilot = false; // self-test / screenshots: drive the player with the AI
  let raceTime = 0;
  let countdownT = 0;
  let countdownShown = '';
  let lastLapMark = 0;
  let finishShown = false;
  let msgTimer = 0;
  let lastPlayerPos = 4; // grid slot: the player starts last
  let lastPosMsgAt = -10;

  const hud = {
    lap: document.getElementById('hud-lap'),
    pos: document.getElementById('hud-pos'),
    time: document.getElementById('hud-time'),
    best: document.getElementById('hud-best'),
    speed: document.getElementById('hud-speed'),
    msg: document.getElementById('hud-msg'),
  };

  function showMsg(text, seconds = 1.6) {
    hud.msg.textContent = text;
    msgTimer = seconds;
  }

  function resetRace() {
    cars.forEach((car, i) => {
      placeOnGrid(car, i, track.totalLength - 30);
      car.lap = 1;
      car.passedMid = false;
      car.finished = false;
      car.finishTime = null;
      car.bestLap = null;
      car.lapTimes = [];
      car.lastLapTime = null;
      car.lapStart = 0;
    });
    raceTime = 0;
    lastLapMark = 0;
    finishShown = false;
    lastPlayerPos = 4;
    lastPosMsgAt = -10;
  }

  function startCountdown() {
    resetRace();
    state = 'countdown';
    countdownT = 0;
    countdownShown = '';
    onEvent('countdown');
  }

  function standings() {
    return [...cars].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.totalProgress - a.totalProgress;
    });
  }

  function positionOf(car) {
    return standings().indexOf(car) + 1;
  }

  function lapCompleted(car, now) {
    const lapTime = now - car.lapStart;
    car.lapTimes.push(lapTime);
    car.lastLapTime = lapTime;
    if (car.bestLap == null || lapTime < car.bestLap) car.bestLap = lapTime;
    car.lapStart = now;
    if (car.lap > TOTAL_LAPS) {
      // Crossed the line for the last time: the race is over for this car,
      // whoever it is, and its time is recorded at the line — not projected
      // later, or a rival that keeps driving would end up with a nonsense time.
      car.finished = true;
      car.finishTime = now;
      if (car.isPlayer) showMsg('FINISH!', 2.5);
      return;
    }
    if (car.isPlayer) {
      if (car.lap === TOTAL_LAPS) {
        showMsg('FINAL LAP!', 2.2);
        beep(1046, 0.2);
      } else {
        showMsg(lapTime <= (car.bestLap ?? Infinity) ? `LAP ${car.lap - 1} — ${fmtTime(lapTime)} ★ BEST` : `LAP ${car.lap - 1} — ${fmtTime(lapTime)}`);
        beep(880, 0.12);
      }
    }
  }

  function finishRace() {
    state = 'finished';
    // Any rival still running gets its projected time from its progress.
    for (const car of cars) {
      if (!car.finished) {
        car.finished = true;
        car.finishTime = raceTime + (track.totalLength * TOTAL_LAPS - car.totalProgress) / Math.max(120, Math.abs(car.speed));
      }
    }
    fanfare();
    onEvent('finished', { results: standings(), playerPos: positionOf(player) });
  }

  function update(dt, input, time) {
    if (paused) return;
    if (state === 'countdown') {
      countdownT += dt;
      const marks = ['3', '2', '1', 'GO!'];
      const idx = Math.floor(countdownT / 0.8);
      const mark = marks[Math.min(idx, 3)];
      if (mark !== countdownShown) {
        countdownShown = mark;
        onEvent('countdownTick', { mark, go: mark === 'GO!' });
        if (mark === 'GO!') beep(1200, 0.3);
        else beep(440, 0.14);
      }
      if (countdownT >= 3.2) {
        state = 'racing';
        raceTime = 0;
        for (const car of cars) car.lapStart = 0;
        onEvent('go');
      }
      return;
    }
    if (state !== 'racing') return;

    raceTime += dt;
    for (const car of cars) {
      if (car.finished) continue;
      let inp;
      if (car.isPlayer && !autopilot) {
        inp = input;
      } else {
        inp = aiInput(car, cars, dt, raceTime);
        car.skill = car.baseSkill * (1 + (inp.band || 0));
      }
      const prevLap = car.lap;
      stepCar(car, dt, inp);
      if (car.lap !== prevLap) lapCompleted(car, raceTime);
    }
    // Car-to-car bumps.
    for (let i = 0; i < cars.length; i++) {
      for (let j = i + 1; j < cars.length; j++) collideCars(cars[i], cars[j]);
    }
    // Lap flash for the player.
    if (player.lap !== lastLapMark) {
      lastLapMark = player.lap;
    }
    // Position changes, announced at most every 2 seconds so the first-corner
    // shuffle does not spam the screen.
    const pos = positionOf(player);
    if (pos !== lastPlayerPos && raceTime > 5 && raceTime - lastPosMsgAt > 2) {
      showMsg(pos < lastPlayerPos ? `P${pos} ▲ OVERTAKE!` : `P${pos} ▼`, 1.4);
      lastPosMsgAt = raceTime;
    }
    lastPlayerPos = pos;
    // Engine + skid audio follows the player.
    engineSound(Math.min(1, Math.abs(player.speed) / 575), player.drifting, player.scraping);
    if (player.finished && !finishShown) {
      finishShown = true;
      // Let the player roll past the line, then show the results.
      setTimeout(finishRace, 1400);
    }
    updateHud(dt);
  }

  function updateHud(dt) {
    hud.lap.textContent = player.finished ? `${TOTAL_LAPS}/${TOTAL_LAPS}` : `${Math.min(player.lap, TOTAL_LAPS)}/${TOTAL_LAPS}`;
    hud.pos.textContent = ORDINALS[positionOf(player) - 1] ?? '';
    hud.time.textContent = fmtTime(raceTime);
    hud.best.textContent = fmtTime(player.bestLap);
    hud.speed.textContent = String(Math.round(Math.abs(player.speed) * KMH));
    if (msgTimer > 0) {
      msgTimer -= dt;
      if (msgTimer <= 0) hud.msg.textContent = '';
    }
  }

  return {
    cars,
    player,
    get state() { return state; },
    get paused() { return paused; },
    get raceTime() { return raceTime; },
    get countdownMark() { return countdownShown; },
    standings,
    positionOf,
    setAutopilot(v) { autopilot = v; },
    startCountdown,
    resetRace,
    update,
    updateHud,
    togglePause() {
      if (state !== 'racing' && state !== 'countdown') return false;
      paused = !paused;
      onEvent(paused ? 'paused' : 'resumed');
      return true;
    },
    toggleMute() {
      setMuted(!isMuted());
      return isMuted();
    },
    toTitle() {
      state = 'title';
      paused = false;
      resetRace();
      onEvent('title');
    },
    // Deterministic scene setup for screenshots / self-test (no user input).
    setupShot(scene) {
      resetRace();
      if (scene === 'start') {
        state = 'title';
      } else if (scene === 'race') {
        state = 'racing';
        // Fast-forward a believable mid-race through the real update loop,
        // with the player on autopilot: 16 seconds at fixed steps.
        autopilot = true;
        for (let step = 0; step < 60 * 16; step++) {
          update(1 / 60, { steer: 0, throttle: 0, brake: 0, handbrake: false }, step / 60);
        }
        autopilot = false;
        updateHud(0);
      } else if (scene === 'end') {
        state = 'finished';
        cars.forEach((car, i) => {
          // Park the field just past the chequered line, as if it just finished.
          placeOnGrid(car, i, 90);
          car.finished = true;
          car.finishTime = 165 + i * 3.7;
          car.bestLap = 52 + i * 1.3;
          car.lapTimes = [54, 53, 52 + i];
          car.lap = TOTAL_LAPS + 1;
          car.totalProgress = TOTAL_LAPS * track.totalLength + 90 - Math.floor(i / 2) * 62;
        });
        player.finishTime = 165;
        raceTime = 165;
        updateHud(0);
        onEvent('finished', { results: standings(), playerPos: 1 });
      }
    },
  };
}
