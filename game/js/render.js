// The look of the game: a pre-rendered desert backdrop with the circuit
// painted on it, then the moving parts — cars, skid marks, dust and sparks —
// drawn every frame under a camera that follows the player.

import { cornerSegments, nearestOnTrack, pointAt, track } from './track.js';
import { CAR_LENGTH, CAR_WIDTH } from './car.js';

// Deterministic decoration, so every load of the track looks the same.
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRectPath(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export function createRenderer(canvas, minimapCanvas) {
  const ctx = canvas.getContext('2d');
  const mm = minimapCanvas.getContext('2d');
  const W = canvas.width;
  const H = canvas.height;

  // ---- static world, painted once to an offscreen canvas ----
  const world = document.createElement('canvas');
  world.width = 2560;
  world.height = 1760;
  const wc = world.getContext('2d');
  paintBackdrop(wc);
  paintTrack(wc);

  const skids = [];      // {x1,y1,x2,y2,life}
  const particles = [];  // {x,y,vx,vy,life,maxLife,size,color}

  function paintBackdrop(c) {
    const g = c.createLinearGradient(0, 0, 2560, 1760);
    g.addColorStop(0, '#e08a4c');
    g.addColorStop(0.45, '#d97b3e');
    g.addColorStop(1, '#c96a35');
    c.fillStyle = g;
    c.fillRect(0, 0, 2560, 1760);

    const rng = mulberry32(20261202);
    // Sandy speckle.
    for (let i = 0; i < 5200; i++) {
      const x = rng() * 2560;
      const y = rng() * 1760;
      const near = nearestOnTrack(x, y);
      if (near.dist < track.halfWidth + 26) continue;
      c.fillStyle = rng() > 0.5 ? 'rgba(120,60,20,0.10)' : 'rgba(255,220,170,0.10)';
      c.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
    }
    // Rocks and cacti, kept off the asphalt.
    for (let i = 0; i < 240; i++) {
      const x = 60 + rng() * 2440;
      const y = 60 + rng() * 1640;
      const near = nearestOnTrack(x, y);
      if (near.dist < track.halfWidth + 46) continue;
      if (rng() > 0.45) {
        // Rock.
        c.fillStyle = '#8d5a34';
        c.beginPath();
        c.ellipse(x, y, 6 + rng() * 12, 5 + rng() * 8, rng() * 3, 0, Math.PI * 2);
        c.fill();
        c.fillStyle = 'rgba(255,220,170,0.25)';
        c.beginPath();
        c.ellipse(x - 2, y - 2, 4 + rng() * 6, 3 + rng() * 4, rng() * 3, 0, Math.PI * 2);
        c.fill();
      } else {
        // Cactus.
        c.strokeStyle = '#3f7a34';
        c.lineWidth = 7;
        c.lineCap = 'round';
        const h = 18 + rng() * 22;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x, y - h);
        c.moveTo(x, y - h * 0.55);
        c.lineTo(x - 10, y - h * 0.55);
        c.lineTo(x - 10, y - h * 0.78);
        c.moveTo(x, y - h * 0.4);
        c.lineTo(x + 10, y - h * 0.4);
        c.lineTo(x + 10, y - h * 0.62);
        c.stroke();
      }
    }
    // A dry wash and a few scrub bushes for the long straight's backdrop.
    c.strokeStyle = 'rgba(120,70,25,0.35)';
    c.lineWidth = 26;
    c.beginPath();
    c.moveTo(60, 1650);
    c.bezierCurveTo(700, 1560, 1400, 1680, 2500, 1580);
    c.stroke();
  }

  function strokePath(c, offset, width, style) {
    c.strokeStyle = style;
    c.lineWidth = width;
    c.lineJoin = 'round';
    c.lineCap = 'round';
    c.beginPath();
    for (let i = 0; i <= track.count; i++) {
      const p = track.points[i % track.count];
      const q = track.points[(i + 1) % track.count];
      const dx = q.x - p.x;
      const dy = q.y - p.y;
      const len = Math.hypot(dx, dy) || 1;
      const x = p.x + (-dy / len) * offset;
      const y = p.y + (dx / len) * offset;
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
  }

  function paintTrack(c) {
    // Shoulder, then asphalt.
    strokePath(c, 0, track.width + 26, '#7a4a26');
    strokePath(c, 0, track.width, '#33333d');
    strokePath(c, 0, track.width - 14, '#3a3a44');
    // Edge lines.
    strokePath(c, track.halfWidth - 5, 4, 'rgba(255,255,255,0.85)');
    strokePath(c, -track.halfWidth + 5, 4, 'rgba(255,255,255,0.85)');
    // Centre dashes.
    c.setLineDash([26, 34]);
    strokePath(c, 0, 4, 'rgba(255,214,120,0.75)');
    c.setLineDash([]);
    // Red/white curbs on both edges of corners.
    for (const [a, b] of cornerSegments()) {
      for (let i = a; i < b; i += 2) {
        const p = track.points[i];
        const q = track.points[(i + 1) % track.count];
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        for (const side of [1, -1]) {
          const cx = p.x + nx * (track.halfWidth + 8) * side;
          const cy = p.y + ny * (track.halfWidth + 8) * side;
          c.fillStyle = (Math.floor(i / 2) % 2 === 0) ? '#e33' : '#f5f5f5';
          c.save();
          c.translate(cx, cy);
          c.rotate(Math.atan2(dy, dx));
          c.fillRect(-6, -8, 12, 16);
          c.restore();
        }
      }
    }
    // Start/finish chequered line.
    const s = pointAt(0);
    const t = track.points[1];
    const dx = t.x - s.x;
    const dy = t.y - s.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const cell = 12;
    for (let r = -2; r < 2; r++) {
      for (let col = -4; col < 4; col++) {
        c.fillStyle = (r + col) % 2 === 0 ? '#111' : '#fff';
        c.save();
        c.translate(s.x + nx * col * cell, s.y + ny * col * cell);
        c.rotate(Math.atan2(dy, dx));
        c.fillRect(-7, r * cell - 6, 14, cell);
        c.restore();
      }
    }
  }

  function drawCar(c, car) {
    c.save();
    c.translate(car.x, car.y);
    // Shadow.
    c.fillStyle = 'rgba(0,0,0,0.28)';
    c.beginPath();
    c.ellipse(3, 5, CAR_LENGTH * 0.52, CAR_WIDTH * 0.55, car.angle, 0, Math.PI * 2);
    c.fill();
    c.rotate(car.angle + (car.spin || 0) * 0.35);
    // Body.
    roundRectPath(c, -CAR_LENGTH / 2, -CAR_WIDTH / 2, CAR_LENGTH, CAR_WIDTH, 7);
    c.fillStyle = car.color;
    c.fill();
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(0,0,0,0.45)';
    c.stroke();
    // Nose stripe + spoiler.
    c.fillStyle = car.accent;
    c.fillRect(CAR_LENGTH / 2 - 12, -CAR_WIDTH / 2 + 3, 5, CAR_WIDTH - 6);
    c.fillRect(-CAR_LENGTH / 2 - 1, -CAR_WIDTH / 2 - 3, 5, CAR_WIDTH + 6);
    // Windshield and roof.
    c.fillStyle = 'rgba(20,30,45,0.85)';
    roundRectPath(c, 2, -CAR_WIDTH / 2 + 4, 12, CAR_WIDTH - 8, 3);
    c.fill();
    c.fillStyle = 'rgba(255,255,255,0.22)';
    roundRectPath(c, -8, -CAR_WIDTH / 2 + 5, 8, CAR_WIDTH - 10, 3);
    c.fill();
    // Number roundel.
    c.fillStyle = '#fff';
    c.beginPath();
    c.arc(-2, 0, 7.5, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#111';
    c.font = 'bold 10px sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(String(car.number), -2, 0.5);
    // Headlight glow.
    c.fillStyle = 'rgba(255,244,180,0.85)';
    c.fillRect(CAR_LENGTH / 2 - 2, -CAR_WIDTH / 2 + 2, 3, 4);
    c.fillRect(CAR_LENGTH / 2 - 2, CAR_WIDTH / 2 - 6, 3, 4);
    c.restore();
  }

  function drawMinimap(cars, player) {
    const s = 220 / 2560;
    const sy = 150 / 1760;
    mm.clearRect(0, 0, 220, 150);
    mm.strokeStyle = 'rgba(255,255,255,0.55)';
    mm.lineWidth = 5;
    mm.lineJoin = 'round';
    mm.beginPath();
    for (let i = 0; i <= track.count; i++) {
      const p = track.points[i % track.count];
      const x = p.x * s;
      const y = p.y * sy;
      if (i === 0) mm.moveTo(x, y);
      else mm.lineTo(x, y);
    }
    mm.stroke();
    for (const car of cars) {
      mm.fillStyle = car === player ? '#fff' : car.color;
      mm.beginPath();
      mm.arc(car.x * s, car.y * sy, car === player ? 5 : 3.5, 0, Math.PI * 2);
      mm.fill();
      if (car === player) {
        mm.strokeStyle = '#111';
        mm.lineWidth = 1.5;
        mm.stroke();
      }
    }
  }

  return {
    addSkid(x1, y1, x2, y2) {
      skids.push({ x1, y1, x2, y2, life: 1 });
      if (skids.length > 420) skids.splice(0, skids.length - 420);
    },
    burst(x, y, kind, n = 8) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2;
        const sp = 40 + Math.random() * (kind === 'spark' ? 260 : 60);
        particles.push({
          x, y,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp,
          life: 1,
          maxLife: kind === 'spark' ? 0.35 : 0.9,
          size: kind === 'spark' ? 2.5 : 7 + Math.random() * 9,
          color: kind === 'spark' ? '#ffd166' : kind === 'smoke' ? 'rgba(220,210,200,0.5)' : 'rgba(190,140,90,0.55)',
        });
      }
      if (particles.length > 320) particles.splice(0, particles.length - 320);
    },
    update(dt) {
      for (const s of skids) s.life -= dt * 0.12;
      for (let i = skids.length - 1; i >= 0; i--) if (skids[i].life <= 0) skids.splice(i, 1);
      for (const p of particles) {
        p.life -= dt / p.maxLife;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 1 - 2.2 * dt;
        p.vy *= 1 - 2.2 * dt;
      }
      for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life <= 0) particles.splice(i, 1);
    },
    render(cars, player, dt, time) {
      // Camera: follow the player, look a little ahead, zoom out with speed.
      const speedRatio = Math.min(1, Math.abs(player.speed) / 575);
      const zoom = 0.92 - speedRatio * 0.14;
      const lookX = Math.cos(player.angle) * 70 * speedRatio;
      const lookY = Math.sin(player.angle) * 70 * speedRatio;
      const cx = player.x + lookX;
      const cy = player.y + lookY;
      ctx.save();
      ctx.clearRect(0, 0, W, H);
      ctx.translate(W / 2, H / 2);
      ctx.scale(zoom, zoom);
      // Subtle shake on gravel or at the limit.
      if (player.offTrack || speedRatio > 0.92) {
        ctx.translate((Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3);
      }
      ctx.translate(-cx, -cy);
      ctx.drawImage(world, 0, 0);

      // Skid marks.
      ctx.lineCap = 'round';
      for (const s of skids) {
        ctx.strokeStyle = `rgba(15,10,8,${0.4 * s.life})`;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      }
      // Particles.
      for (const p of particles) {
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (1.6 - p.life * 0.6), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      // Cars, furthest first is unnecessary top-down; draw AI first, player last.
      for (const car of cars) if (car !== player) drawCar(ctx, car);
      drawCar(ctx, player);

      // Speed streaks at the screen edge when flat-out.
      if (speedRatio > 0.86) {
        ctx.strokeStyle = 'rgba(255,255,255,0.35)';
        ctx.lineWidth = 2;
        for (let i = 0; i < 10; i++) {
          const a = Math.random() * Math.PI * 2;
          const r = 420 + Math.random() * 260;
          const x = cx + Math.cos(a) * r;
          const y = cy + Math.sin(a) * r;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.lineTo(x - Math.cos(player.angle) * 46, y - Math.sin(player.angle) * 46);
          ctx.stroke();
        }
      }
      ctx.restore();
      drawMinimap(cars, player);
    },
  };
}
