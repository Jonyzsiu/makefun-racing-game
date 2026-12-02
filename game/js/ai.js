// The AI field: each rival chases a point ahead on the racing line, brakes
// for the corner it can see coming, and holds its own line through traffic.

import { curvatureAhead, pointAt, tangentAtDistance, track } from './track.js';

function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

// Corner speed from curvature (turn rate per pixel of track): a hairpin
// (~0.0067, radius ~150 px) is a ~160 px/s corner, a gentle sweeper
// (~0.002) can be taken near flat-out.
function cornerSpeed(curv, skill) {
  const c = Math.abs(curv);
  if (c < 0.0008) return 9999;
  const v = 160 + ((0.0067 - Math.min(c, 0.0067)) / 0.0067) * 430;
  return v * (0.92 + 0.1 * skill);
}

export function aiInput(car, others, dt, time) {
  const speed = Math.abs(car.speed);
  // Look further ahead the faster we go, so braking starts in time.
  const lookAhead = 60 + speed * 0.55;
  const target = pointAt(car.progress + lookAhead + car.lateralOffset * 0.4);
  const tan = tangentAtDistance(car.progress);

  // Aim at the target point, with a small per-driver wobble so the field
  // does not drive in lockstep.
  const wobble = Math.sin(time * 0.9 + car.number * 2.1) * 6;
  const nx = -tan.y;
  const ny = tan.x;
  const aimX = target.x + nx * (car.lateralOffset + wobble) - car.x;
  const aimY = target.y + ny * (car.lateralOffset + wobble) - car.y;
  const wantAngle = Math.atan2(aimY, aimX);
  const steer = Math.max(-1, Math.min(1, angleDiff(wantAngle, car.angle) * 2.4));

  // Brake for the worst corner in the next stretch of track.
  let worst = 0;
  for (let d = 40; d <= 320; d += 40) {
    worst = Math.max(worst, Math.abs(curvatureAhead(car.progress, d)));
  }
  const allowed = cornerSpeed(worst, car.skill);
  const braking = speed > allowed;

  // Lift off the throttle if a slower car is right ahead, and nudge sideways.
  // Only once rolling: at the launch every car has a neighbour "ahead" of it
  // in the staggered grid, and that must not cut the throttle.
  let blocked = false;
  if (speed > 80) {
    for (const o of others) {
      if (o === car || o.finished) continue;
      const dx = o.x - car.x;
      const dy = o.y - car.y;
      const ahead = dx * Math.cos(car.angle) + dy * Math.sin(car.angle);
      const side = dx * -Math.sin(car.angle) + dy * Math.cos(car.angle);
      if (ahead > 25 && ahead < 110 && Math.abs(side) < 34) { blocked = true; break; }
    }
  }

  // Rubber band: a rival far behind the leader finds a little extra pace,
  // one far ahead eases off, so the field stays close for a whole race.
  const leader = Math.max(...others.map((o) => o.totalProgress));
  const gap = leader - car.totalProgress;
  const band = Math.max(-0.06, Math.min(0.08, gap / 9000));

  return {
    steer,
    throttle: braking || blocked ? 0 : 1,
    brake: braking ? 1 : 0,
    handbrake: false,
    // game.js turns this into a small top-speed trim on the car.
    band,
  };
}
