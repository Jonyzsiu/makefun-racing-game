// All sound is synthesized with WebAudio: no audio files, no network.
// Engine hum, tyre skid, wall scrape, countdown beeps and a finish fanfare.

let ctx = null;
let master = null;
let engineOsc = null;
let engineGain = null;
let skidSrc = null;
let skidGain = null;
let muted = false;
let started = false;

function ensure() {
  if (ctx) return true;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.5;
    master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch follows speed.
    engineOsc = ctx.createOscillator();
    const engineOsc2 = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc2.type = 'square';
    engineOsc.frequency.value = 60;
    engineOsc2.frequency.value = 90;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    engineOsc.connect(lp);
    engineOsc2.connect(lp);
    lp.connect(engineGain);
    engineGain.connect(master);
    engineOsc.start();
    engineOsc2.start();
    engineOsc._mate = engineOsc2;

    // Skid: looped noise through a bandpass.
    const len = ctx.sampleRate;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    skidSrc = ctx.createBufferSource();
    skidSrc.buffer = buf;
    skidSrc.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 0.8;
    skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    skidSrc.connect(bp);
    bp.connect(skidGain);
    skidGain.connect(master);
    skidSrc.start();
    started = true;
    return true;
  } catch {
    return false;
  }
}

// Call from a user gesture (start button / key press).
export function unlockAudio() {
  if (ensure() && ctx.state === 'suspended') void ctx.resume();
}

export function setMuted(m) {
  muted = m;
  if (master && ctx) master.gain.value = muted ? 0 : 0.5;
}
export function isMuted() { return muted; }

export function engineSound(speedRatio, drifting, scraping) {
  if (!ctx || !started || muted) return;
  const t = ctx.currentTime;
  const rpm = 55 + speedRatio * 165 + (drifting ? 22 : 0);
  engineOsc.frequency.setTargetAtTime(rpm, t, 0.05);
  engineOsc._mate.frequency.setTargetAtTime(rpm * 1.5, t, 0.05);
  engineGain.gain.setTargetAtTime(0.045 + speedRatio * 0.05, t, 0.08);
  const skidLevel = drifting ? 0.16 : scraping ? 0.1 : 0;
  skidGain.gain.setTargetAtTime(skidLevel, t, 0.06);
}

export function beep(freq, dur = 0.16, when = 0) {
  if (!ensure() || muted) return;
  const t = ctx.currentTime + when;
  const o = ctx.createOscillator();
  const g = ctx.createGain();
  o.type = 'sine';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(0.28, t + 0.015);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g);
  g.connect(master);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export function fanfare() {
  if (!ensure() || muted) return;
  [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.34, i * 0.13));
}
