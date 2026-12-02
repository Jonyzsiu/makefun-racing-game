// Ember Ridge Circuit: the track itself. A closed Catmull-Rom loop through
// hand-placed control points, resampled to evenly spaced samples so the
// physics, the AI and the renderer all share one notion of "along the track".

export const TRACK_WIDTH = 96; // pixels of asphalt, edge to edge
export const HALF_WIDTH = TRACK_WIDTH / 2;

// Control points of the circuit, clockwise. Start/finish sits on the long
// southern straight (between points 0 and 1); the point before it comes up
// from the south-west corner, so the grid starts heading east, not into a
// bend.
const CONTROL = [
  [500, 1400], [900, 1400], [1500, 1370], [1980, 1290], [2240, 1060],
  [2300, 720], [2120, 420], [1720, 330], [1300, 380], [1010, 560],
  [760, 390], [460, 420], [250, 700], [210, 1050], [260, 1300],
  [300, 1400],
];

function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return [
    0.5 * ((2 * p1[0]) + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
    0.5 * ((2 * p1[1]) + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
  ];
}

function buildSamples() {
  const raw = [];
  const n = CONTROL.length;
  for (let i = 0; i < n; i++) {
    const p0 = CONTROL[(i - 1 + n) % n];
    const p1 = CONTROL[i];
    const p2 = CONTROL[(i + 1) % n];
    const p3 = CONTROL[(i + 2) % n];
    for (let s = 0; s < 24; s++) raw.push(catmullRom(p0, p1, p2, p3, s / 24));
  }
  // Resample to even spacing so "progress" is honest distance, not point count.
  const cum = [0];
  for (let i = 1; i <= raw.length; i++) {
    const a = raw[i - 1];
    const b = raw[i % raw.length];
    cum.push(cum[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[raw.length];
  const step = 8; // one sample every 8 px of track
  const count = Math.floor(total / step);
  const pts = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const d = i * step;
    while (j < raw.length - 1 && cum[j + 1] < d) j++;
    const segLen = cum[j + 1] - cum[j] || 1;
    const t = (d - cum[j]) / segLen;
    const a = raw[j];
    const b = raw[(j + 1) % raw.length];
    pts.push({ x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t });
  }
  return { points: pts, totalLength: count * step };
}

const { points, totalLength } = buildSamples();
const COUNT = points.length;

// Tangent (unit) and curvature at a sample index.
function tangentAt(i) {
  const a = points[(i - 1 + COUNT) % COUNT];
  const b = points[(i + 1) % COUNT];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: dx / len, y: dy / len };
}

function curvatureAt(i) {
  // Signed turn rate per pixel of track: angle change across a 96 px window
  // divided by the window, so a hairpin (radius ~150 px) reads ~0.0067 and
  // a straight reads ~0. >0 = turning left.
  const span = 6;
  const a = tangentAt((i - span + COUNT) % COUNT);
  const b = tangentAt((i + span) % COUNT);
  const cross = a.x * b.y - a.y * b.x;
  const dot = Math.max(-1, Math.min(1, a.x * b.x + a.y * b.y));
  return Math.atan2(cross, dot) / (2 * span * 8);
}

// Precompute curvature once; the AI brakes for what is coming.
const curvature = new Float32Array(COUNT);
for (let i = 0; i < COUNT; i++) curvature[i] = curvatureAt(i);

export const track = {
  points,
  count: COUNT,
  totalLength,
  width: TRACK_WIDTH,
  halfWidth: HALF_WIDTH,
  startIndex: 0,
  // World bounds, for the background painter.
  minX: 120,
  minY: 230,
  maxX: 2400,
  maxY: 1500,
};

export function pointAt(distance) {
  const d = ((distance % totalLength) + totalLength) % totalLength;
  const i = Math.floor(d / 8) % COUNT;
  const f = (d / 8) - Math.floor(d / 8);
  const a = points[i];
  const b = points[(i + 1) % COUNT];
  return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, index: i };
}

export function tangentAtDistance(distance) {
  const d = ((distance % totalLength) + totalLength) % totalLength;
  return tangentAt(Math.floor(d / 8) % COUNT);
}

export function curvatureAhead(distance, lookAhead) {
  const d = ((distance + lookAhead) % totalLength + totalLength) % totalLength;
  return curvature[Math.floor(d / 8) % COUNT];
}

// Nearest sample to (x, y), with a coarse-to-fine search. Returns the signed
// lateral offset (positive = left of the driving direction) and the distance
// along the track. Brute force over ~230 samples is cheap at 60 fps.
export function nearestOnTrack(x, y, hintIndex = 0) {
  // Coarse pass around the hint first (cars move continuously), fall back to
  // a full scan when the hint is stale (race start, respawn). The window
  // wraps around the start/finish line, where the sample index jumps from
  // COUNT-1 back to 0.
  let best = -1;
  let bestD2 = Infinity;
  const scan = (from, to) => {
    for (let k = from; k < to; k++) {
      const i = ((k % COUNT) + COUNT) % COUNT;
      const p = points[i];
      const dx = p.x - x;
      const dy = p.y - y;
      const d2 = dx * dx + dy * dy;
      if (d2 < bestD2) { bestD2 = d2; best = i; }
    }
  };
  const window = 60;
  scan(hintIndex - window, hintIndex + window);
  if (bestD2 > 120 * 120) {
    bestD2 = Infinity;
    scan(0, COUNT);
  }
  const p = points[best];
  const tan = tangentAt(best);
  // Lateral offset: cross product of tangent with (car - point).
  const lateral = tan.x * (y - p.y) - tan.y * (x - p.x);
  return { index: best, distance: best * 8, lateral, dist: Math.sqrt(bestD2) };
}

// Corner sections (for red/white curbs): where |curvature| stays high.
export function cornerSegments() {
  const segs = [];
  let start = -1;
  for (let i = 0; i < COUNT; i++) {
    const hot = Math.abs(curvature[i]) > 0.0016;
    if (hot && start === -1) start = i;
    if (!hot && start !== -1) {
      if (i - start > 4) segs.push([start, i]);
      start = -1;
    }
  }
  if (start !== -1) segs.push([start, COUNT - 1]);
  return segs;
}
