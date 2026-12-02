// One racing car: arcade physics with a velocity vector, grip that lets the
// tail step out under the handbrake, off-track drag and a hard wall scrape.

import { nearestOnTrack, pointAt, tangentAtDistance, track } from './track.js';

export const CAR_LENGTH = 44;
export const CAR_WIDTH = 22;

const ACCEL = 560;        // px/s^2
const BRAKE = 950;
const REVERSE_ACCEL = 340;
const MAX_SPEED = 575;    // ~205 km/h on the speedo
const MAX_REVERSE = 170;
const DRAG = 0.35;        // per-second velocity decay on tarmac
const OFFTRACK_DRAG = 2.4;
const OFFTRACK_MAX = 215; // gravel traps punish, but never stop you dead
const WALL_MARGIN = 10;   // how far past the white line the wall bites

export function makeCar(opts) {
  return {
    name: opts.name,
    color: opts.color,
    accent: opts.accent,
    number: opts.number,
    isPlayer: !!opts.isPlayer,
    skill: opts.skill ?? 1,          // AI top-speed / braking multiplier
    baseSkill: opts.skill ?? 1,
    lateralOffset: opts.lateralOffset ?? 0,
    x: 0, y: 0, angle: 0,
    vx: 0, vy: 0,
    speed: 0,                        // signed forward speed, px/s
    steer: 0,                        // smoothed steering, -1..1
    throttle: 0, brake: 0, handbrake: false,
    offTrack: false,
    scraping: false,
    drifting: false,
    lap: 1,
    progress: 0,                     // distance along track this lap
    totalProgress: 0,                // laps * length + progress, for positions
    passedMid: false,                // anti-cut checkpoint (halfway round)
    finished: false,
    finishTime: null,
    lapStart: 0,
    lastLapTime: null,
    bestLap: null,
    lapTimes: [],
    trackIndex: 0,                   // hint for nearestOnTrack
    skid: 0,                         // 0..1, how hard the tyres are sliding
    spin: 0,                         // visual tilt while drifting
  };
}

export function placeOnGrid(car, slot, distance) {
  // Staggered 2x2 grid behind the start line, facing along the track.
  const col = slot % 2;
  const row = Math.floor(slot / 2);
  const d = distance - row * 62;
  const lateral = (col === 0 ? -22 : 22);
  const p = pointAt(d);
  const tan = tangentAtDistance(d);
  const nx = -tan.y;
  const ny = tan.x;
  car.x = p.x + nx * lateral;
  car.y = p.y + ny * lateral;
  car.angle = Math.atan2(tan.y, tan.x);
  car.vx = 0; car.vy = 0; car.speed = 0;
  car.lap = 1; car.progress = d; car.totalProgress = d - track.totalLength;
  car.trackIndex = Math.floor(((d % track.totalLength) + track.totalLength) % track.totalLength / 8);
}

export function stepCar(car, dt, input) {
  car.throttle = input.throttle;
  car.brake = input.brake;
  car.handbrake = input.handbrake;

  const forwardX = Math.cos(car.angle);
  const forwardY = Math.sin(car.angle);
  const rightX = -forwardY;
  const rightY = forwardX;

  // --- longitudinal ---
  // The forward speed is a persistent scalar, not re-derived from the
  // velocity vector every frame: the wall eats the velocity's outward part,
  // so a dot product read after that stalls the car nose-first into the wall
  // (the throttle only ever sees ~10 px/s and the car never slides out).
  // While scraping, the scalar is kept; otherwise it is re-derived from the
  // velocity, so a bump from another car still costs speed.
  let speed = car.scraping
    ? car.speed
    : car.vx * forwardX + car.vy * forwardY;
  if (car.throttle > 0) speed += ACCEL * car.throttle * dt;
  if (car.brake > 0) {
    if (speed > 20) speed -= BRAKE * car.brake * dt;
    else speed -= REVERSE_ACCEL * car.brake * dt; // reverse
  }
  const drag = car.offTrack ? OFFTRACK_DRAG : DRAG;
  speed -= speed * drag * dt;
  const cap = car.offTrack ? OFFTRACK_MAX : (car.isPlayer ? MAX_SPEED : MAX_SPEED * car.skill);
  if (speed > cap) speed = cap;
  if (speed < -MAX_REVERSE) speed = -MAX_REVERSE;

  // --- steering: sharper at low speed, calmer flat-out ---
  const speedFactor = Math.min(1, Math.abs(speed) / 240);
  const steerRate = 2.6 - 1.4 * speedFactor;
  const targetSteer = input.steer;
  car.steer += (targetSteer - car.steer) * Math.min(1, dt * 11);
  if (Math.abs(speed) > 8) {
    car.angle += car.steer * steerRate * dt * Math.sign(speed) * (0.3 + 0.7 * speedFactor);
  }

  // --- velocity: grip pulls velocity toward the nose; handbrake lets it slide ---
  const grip = car.handbrake ? 2.6 : 9.5;
  const fvx = forwardX * speed;
  const fvy = forwardY * speed;
  car.vx += (fvx - car.vx) * Math.min(1, grip * dt);
  car.vy += (fvy - car.vy) * Math.min(1, grip * dt);
  car.x += car.vx * dt;
  car.y += car.vy * dt;

  // Lateral slide = drift (for skid marks, smoke and sound).
  const latSpeed = car.vx * rightX + car.vy * rightY;
  car.drifting = Math.abs(latSpeed) > 90 && Math.abs(speed) > 140;
  car.skid = Math.max(0, Math.min(1, (Math.abs(latSpeed) - 60) / 160));
  car.spin = latSpeed / 420; // visual yaw offset, clamped by the renderer
  car.speed = speed;

  // --- track limits ---
  const near = nearestOnTrack(car.x, car.y, car.trackIndex);
  car.trackIndex = near.index;
  car.offTrack = near.dist > track.halfWidth;
  car.scraping = false;
  if (near.dist > track.halfWidth + WALL_MARGIN) {
    // Push back inside the wall and scrub the outward velocity.
    const p = track.points[near.index];
    let dx = car.x - p.x;
    let dy = car.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    dx /= len; dy /= len;
    const over = near.dist - (track.halfWidth + WALL_MARGIN);
    car.x -= dx * over;
    car.y -= dy * over;
    const outward = car.vx * dx + car.vy * dy;
    if (outward > 0) {
      // Take out exactly the outward part: the car keeps its speed along the
      // wall, so it can slide out of a nose-first pin instead of sticking.
      car.vx -= dx * outward;
      car.vy -= dy * outward;
    }
    // Scrub a little speed on the wall, but never trap the car: this runs
    // every frame while scraping, so it must stay a mild per-frame damping.
    car.vx *= 0.985;
    car.vy *= 0.985;
    car.scraping = true;
  }

  // --- lap progress (only forward motion past the line counts) ---
  const prev = car.progress;
  car.progress = near.distance;
  // Unwrapped distance, so the standings stay monotonic across the line.
  let delta = car.progress - prev;
  if (delta < -track.totalLength / 2) delta += track.totalLength;
  if (delta > track.totalLength / 2) delta -= track.totalLength;
  if (Math.abs(delta) < 200) car.totalProgress += delta;
  if (prev > track.totalLength * 0.75 && car.progress < track.totalLength * 0.25) {
    // Crossed the start/finish line forward.
    if (car.passedMid) {
      car.lap += 1;
      car.passedMid = false;
    }
  }
  // Progress is quantised to 8 px samples and the halfway mark (2816) is a
  // multiple of 8, so the car lands exactly on it: use >=, not >, or the
  // checkpoint is stepped over and never fires.
  if (!car.passedMid && car.progress >= track.totalLength * 0.5 && prev < track.totalLength * 0.5) {
    car.passedMid = true;
  }
}

// Simple circle-vs-circle bump between two cars.
export function collideCars(a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = CAR_LENGTH * 0.82;
  if (d === 0 || d >= min) return;
  const nx = dx / d;
  const ny = dy / d;
  const push = (min - d) / 2;
  a.x -= nx * push; a.y -= ny * push;
  b.x += nx * push; b.y += ny * push;
  // Exchange a little forward speed along the impact normal.
  const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
  if (rel < 0) {
    const imp = -rel * 0.45;
    a.vx -= nx * imp; a.vy -= ny * imp;
    b.vx += nx * imp; b.vy += ny * imp;
  }
}
