'use strict';
// KINETIC CAGE mobile - procedural sound (port of Audio.cs synthesis) played through Web Audio.

const Snd = { Punch: 0, PunchHeavy: 1, Body: 2, Kick: 3, Block: 4, Whoosh: 5, Thud: 6, Bell: 7, Grapple: 8, Count: 9 };

class GameAudio {
  constructor() {
    this.ok = false; this.ctx = null; this.buffers = []; this.voices = 0;
    this.master = 0.8; this.sfx = 1; this.crowdVol = 0.7;
    this.crowdLevel = 0.35; this.roar = 0; this.roarTarget = 0;
    this.seed = 5;
  }
  noise() { // deterministic xorshift noise so every device makes the same sounds
    let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x >>> 0;
    return (this.seed / 4294967296) * 2 - 1;
  }

  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
      const ctx = this.ctx;
      this.rate = 44100;
      // master chain: gain -> soft clip -> speakers
      this.out = ctx.createGain();
      const clip = ctx.createWaveShaper(), curve = new Float32Array(1025);
      for (let i = 0; i < curve.length; i++) { const x = (i / 512 - 1) * 3; curve[i] = x / (1 + Math.abs(x) * 0.6) * 0.92; }
      clip.curve = curve;
      this.pre = ctx.createGain(); this.pre.gain.value = 1 / 3;   // curve input spans -3..3
      this.out.connect(this.pre); this.pre.connect(clip); clip.connect(ctx.destination);
      this.sfxBus = ctx.createGain(); this.sfxBus.connect(this.out);
      this.generate();
      // crowd beds loop forever; their gains follow the fight
      this.crowdGain = ctx.createGain(); this.roarGain = ctx.createGain();
      this.crowdGain.gain.value = 0; this.roarGain.gain.value = 0;
      this.crowdGain.connect(this.out); this.roarGain.connect(this.out);
      for (const [buf, g] of [[this.crowdBuf, this.crowdGain], [this.roarBuf, this.roarGain]]) {
        const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true; src.connect(g); src.start();
      }
      this.ok = true;
    } catch (e) { this.ok = false; }
  }
  // browsers start audio suspended until the player touches the screen / presses a key
  resume() { if (this.ctx && this.ctx.state !== 'running') { try { this.ctx.resume(); } catch (e) { /* ignore */ } } }
  get running() { return !!this.ctx && this.ctx.state === 'running'; }

  makeBuf(arr) { const b = this.ctx.createBuffer(1, arr.length, this.rate); b.getChannelData(0).set(arr); return b; }

  play(s, vol, pitch) {
    if (!this.ok || this.voices > 24 || !this.running) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.buffers[s];
    src.playbackRate.value = pitch * (1 + (Math.random() - 0.5) * 0.06);
    const g = ctx.createGain(); g.gain.value = vol * 0.9;
    let node = g;
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = (Math.random() - 0.5) * 0.3; g.connect(p); node = p; }
    src.connect(g); node.connect(this.sfxBus);
    this.voices++;
    src.onended = () => { this.voices--; try { node.disconnect(); } catch (e) { /* ignore */ } };
    src.start();
  }
  crowdReact(amount) { this.roarTarget = Math.max(this.roarTarget, Math.min(1.3, amount)); }

  // once per frame: crowd bed levels and volumes
  update(dt) {
    if (!this.ok) return;
    this.roar += (this.roarTarget - this.roar) * (1 - Math.exp(-11 * dt));
    this.roarTarget *= Math.exp(-0.66 * dt);
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(this.master, t, 0.03);
    this.sfxBus.gain.setTargetAtTime(this.sfx, t, 0.03);
    this.crowdGain.gain.setTargetAtTime((0.25 + this.crowdLevel * 0.55) * this.crowdVol, t, 0.05);
    this.roarGain.gain.setTargetAtTime(this.roar * this.crowdVol, t, 0.05);
  }

  // ---------------------------------------------------------------- synthesis (same recipes as the PC build)
  make(seconds) { return new Float32Array(Math.floor(seconds * this.rate) + 2); }
  normalize(d, peak) { let m = 0; for (let i = 0; i < d.length; i++) m = Math.max(m, Math.abs(d[i])); if (m < 1e-6) return; const k = peak / m; for (let i = 0; i < d.length; i++) d[i] *= k; }
  impact(len, thumpHz, thumpDecay, noiseLP, noiseDecay, slapAmt, peak) {
    const R = this.rate, d = this.make(len);
    let lp = 0, hp = 0, prev = 0;
    const a = Math.exp(-2 * Math.PI * noiseLP / R);
    for (let i = 0; i < d.length; i++) {
      const t = i / R, n = this.noise();
      lp = lp * a + n * (1 - a);
      hp = 0.92 * (hp + n - prev); prev = n;
      const sweep = thumpHz * (1 + 1.2 * Math.exp(-t * 60));
      const thump = Math.sin(2 * Math.PI * sweep * t) * Math.exp(-t * thumpDecay);
      const body = lp * Math.exp(-t * noiseDecay) * 2.2;
      const slap = hp * Math.exp(-t * 180) * slapAmt;
      d[i] = (thump * 0.9 + body + slap) * Math.min(1, t * 3000);
    }
    this.normalize(d, peak);
    return d;
  }
  generate() {
    const R = this.rate, S = this.buffers, raw = [];
    raw[Snd.Punch] = this.impact(0.16, 110, 38, 2600, 55, 0.9, 0.75);
    raw[Snd.PunchHeavy] = this.impact(0.26, 78, 22, 1800, 30, 1.0, 0.95);
    raw[Snd.Body] = this.impact(0.22, 62, 24, 900, 26, 0.35, 0.85);
    raw[Snd.Kick] = this.impact(0.22, 95, 30, 3200, 40, 1.4, 0.95);
    raw[Snd.Block] = this.impact(0.14, 140, 45, 700, 50, 0.25, 0.55);
    raw[Snd.Thud] = this.impact(0.45, 48, 10, 350, 14, 0.15, 0.9);
    { // whoosh: swept band-pass noise
      const T = 0.24, d = this.make(T);
      let l1 = 0, l2 = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / R, fc = 500 + 2600 * Math.sin(Math.PI * t / T), a = Math.exp(-2 * Math.PI * fc / R), n = this.noise();
        l1 = l1 * a + n * (1 - a); l2 = l2 * a + l1 * (1 - a);
        d[i] = (l1 - l2) * Math.pow(Math.sin(Math.PI * t / T), 2);
      }
      this.normalize(d, 0.5); raw[Snd.Whoosh] = d;
    }
    { // grapple scuffle
      const d = this.make(0.35);
      let lp = 0;
      for (let i = 0; i < d.length; i++) {
        const t = i / R, n = this.noise();
        lp = lp * 0.82 + n * 0.18;
        const am = 0.5 + 0.5 * Math.sin(t * 70 + Math.sin(t * 23) * 3);
        d[i] = (n - lp) * am * Math.sin(Math.PI * t / 0.35);
      }
      this.normalize(d, 0.4); raw[Snd.Grapple] = d;
    }
    { // bell: three strikes of an inharmonic bell
      const d = this.make(2.6), partials = [1, 2.42, 3.86, 5.61, 7.23], amps = [1, 0.55, 0.35, 0.22, 0.12], f0 = 830;
      for (let strike = 0; strike < 3; strike++) {
        const start = Math.floor(strike * 0.33 * R);
        for (let i = start; i < d.length; i++) {
          const t = (i - start) / R;
          let s = 0;
          for (let k = 0; k < 5; k++) s += Math.sin(2 * Math.PI * f0 * partials[k] * t) * amps[k] * Math.exp(-t * (1.6 + k * 1.1));
          d[i] += s * Math.min(1, t * 2000);
        }
      }
      this.normalize(d, 0.6); raw[Snd.Bell] = d;
    }
    for (let i = 0; i < Snd.Count; i++) S[i] = this.makeBuf(raw[i]);
    this.crowdBuf = this.makeBuf(this.crowdBed(6, 0.9, 280, 2400, 0.5));
    this.roarBuf = this.makeBuf(this.crowdBed(5, 1.0, 380, 3200, 1.0));
  }
  crowdBed(seconds, peak, lo, hi, excite) {
    const R = this.rate, n = Math.floor(seconds * R), d = new Float32Array(n);
    const a1 = Math.exp(-2 * Math.PI * hi / R), a2 = Math.exp(-2 * Math.PI * lo / R);
    let l1 = 0, l2 = 0, mod = 0, modT = 0.5;
    const vf = []; for (let k = 0; k < 8; k++) vf.push(0.3 + (this.noise() * 0.5 + 0.5) * 2.5);
    for (let i = 0; i < n; i++) {
      const t = i / R, x = this.noise();
      l1 = l1 * a1 + x * (1 - a1); l2 = l2 * a2 + l1 * (1 - a2);
      if (i % 2205 === 0) modT = 0.55 + (this.noise() * 0.5 + 0.5) * 0.45;
      mod += (modT - mod) * 0.0004;
      let chatter = 0;
      for (let k = 0; k < 8; k++) chatter += Math.max(0, Math.sin(2 * Math.PI * vf[k] * t + k * 1.7));
      chatter = 0.6 + 0.4 * chatter / 8 * excite;
      d[i] = (l1 - l2) * mod * chatter;
    }
    // crossfade the loop seam
    const fade = Math.floor(R / 4);
    for (let i = 0; i < fade; i++) { const w = i / fade; d[i] = d[i] * w + d[n - fade + i] * (1 - w); }
    const r = d.slice(0, n - fade);
    this.normalize(r, peak * 0.32);
    return r;
  }
}
