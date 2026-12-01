'use strict';
// KINETIC CAGE mobile - game shell: main loop, screen stack, rendering, and the controller-required gate.

const APP_VERSION = '1.1.3';

class Game {
  constructor() {
    this.params = new URLSearchParams(location.search);
    const ua = navigator.userAgent || '';
    this.platform = window.AndroidPad ? 'android' : ((/iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) ? 'ios' : (/Android/.test(ua) ? 'android-browser' : 'web'));
    this.settings = new Settings();
    Settings.readOnly = this.params.has('readonly');
    this.settings.load();
    this.input = new InputManager();
    this.input.deadzone = this.settings.deadzonePct / 100;
    this.input.dev = this.params.has('dev');
    this.audio = new GameAudio();
    this.audio.init();
    this.glCanvas = document.getElementById('gl');
    this.uiCanvas = document.getElementById('ui');
    this.r = new Renderer(this.glCanvas);
    this.ui = new UI(this.uiCanvas);
    this.arena = new Arena();
    this.arenaQuality = -1;
    this.stack = []; this.time = 0; this.tickAcc = 0; this.alpha = 1; this.lastMode = 0;
    this.match = null; this.gated = false; this.gateCooldown = 0; this.lostController = false;
    this.post = { vignette: 1.15, flash: 0, flashColor: new V3(1, 0.92, 0.85), blur: 0, desat: 0, time: 0 };
    this.fps = 60; this.fpsAcc = 0; this.fpsFrames = 0; this.lastFrame = 0;
    this.safe = { l: 0, r: 0, t: 0, b: 0 }; this.safeEl = document.getElementById('safe');
    this.wakeLock = null;
    this.applyVideo(); this.applyAudio();
    this.startDemo();
    this.push(new TitleScreen(this));
    this.measureSafe();
    window.addEventListener('resize', () => this.measureSafe());
    window.addEventListener('orientationchange', () => setTimeout(() => this.measureSafe(), 300));
    // sound can only start after the player touches the screen (or presses a key)
    const unlock = () => { this.audio.resume(); };
    for (const ev of ['pointerdown', 'touchend', 'keydown', 'click']) window.addEventListener(ev, unlock, { passive: true });
    document.addEventListener('visibilitychange', () => this.onVisibility());
    window.addEventListener('gamepadconnected', () => this.audio.resume());
    window.game = this;
  }

  get top() { return this.stack.length ? this.stack[this.stack.length - 1] : null; }
  push(s) { this.stack.push(s); }
  pop() { this.stack.pop(); }
  get canQuit() { return this.platform === 'android' && window.AndroidPad && typeof window.AndroidPad.exit === 'function'; }
  quit() { if (this.canQuit) window.AndroidPad.exit(); }

  measureSafe() {
    try {
      const cs = getComputedStyle(this.safeEl);
      this.safe = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
    } catch (e) { /* keep the previous insets */ }
  }

  onVisibility() {
    if (document.hidden) {
      if (this.match && !this.match.demo && this.top instanceof FightScreen) this.push(new PauseScreen(this));
      this.input.stopRumble();
      if (this.audio.ctx && this.audio.ctx.state === 'running') this.audio.ctx.suspend();
    } else {
      this.audio.resume();
      if (this.inFight) this.requestWakeLock();
    }
  }
  get inFight() { return this.match && !this.match.demo && this.stack.some(s => s instanceof FightScreen); }
  requestWakeLock() {
    try {
      if (navigator.wakeLock && !this.wakeLock) navigator.wakeLock.request('screen').then(l => { this.wakeLock = l; l.addEventListener('release', () => { this.wakeLock = null; }); }).catch(() => {});
    } catch (e) { /* not supported */ }
  }
  releaseWakeLock() { try { if (this.wakeLock) this.wakeLock.release(); } catch (e) { /* ignore */ } this.wakeLock = null; }

  applyVideo() {
    const q = this.settings.graphics;
    this.r.configure(q);
    const aq = q === 0 ? 0 : 1;
    if (aq !== this.arenaQuality) {
      if (this.arenaQuality >= 0) this.arena.dispose(this.r.gl);
      this.arena.build(this.r.gl, q);
      this.arenaQuality = aq;
    }
  }
  applyAudio() {
    const s = this.settings;
    this.audio.master = s.masterVolume / 100; this.audio.sfx = s.sfxVolume / 100; this.audio.crowdVol = s.crowdVolume / 100;
  }
  uiSound() { this.audio.play(Snd.Block, 0.15, 2.2); }

  // button names follow the controller: PlayStation pads show shapes, everything else Xbox letters
  get psLayout() {
    const p = this.input.firstConnected();
    return !!p && /054c|dualsense|dualshock|playstation|sony|wireless controller/i.test(p.id || '');
  }
  btn(b) {
    if (b < 0) return '-';
    return (this.psLayout ? Game.psNames : PadShort)[b] || '?';
  }
  bindName(a) { return this.btn(this.settings.bindings.pad[a]); }
  shortPadName(id) { return String(id || '').replace(/\(.*?\)/g, '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Controller'; }

  startDemo() {
    this.match = new Match(this, this.settings, this.settings.player.clone(), this.settings.cpu.clone(), false, false, true, false);
    this.tickAcc = 0;
  }
  startFight(mode) {
    this.lastMode = mode;
    this.stack.length = 0;
    const a = this.settings.player.clone(), b = this.settings.cpu.clone();
    if (mode === 1 && b.name === 'CPU') b.name = 'PLAYER 2';
    if (mode === 3) { if (a.name === 'PLAYER') a.name = 'CPU 1'; if (b.name === 'CPU' || b.name === 'PLAYER 2') b.name = 'CPU 2'; }
    this.match = new Match(this, this.settings, a, b, mode !== 3, mode === 1, false, mode === 2);
    this.tickAcc = 0;
    this.push(new FightScreen());
    this.requestWakeLock();
  }
  toTitle() {
    this.stack.length = 0;
    this.input.stopRumble();
    this.releaseWakeLock();
    this.startDemo();
    this.push(new TitleScreen(this));
  }

  // ---------------------------------------------------------------- main loop
  loop(ts) {
    requestAnimationFrame(t => this.loop(t));
    const now = ts / 1000;
    const cap = [30, 60, 1000][this.settings.fpsCap];
    if (this.lastFrame > 0 && now - this.lastFrame < 1 / cap - 0.004) return;
    const dt = Math.min(0.1, this.lastFrame > 0 ? now - this.lastFrame : 1 / 60);
    this.lastFrame = now;
    if (this.r.lost) return;
    try { this.frame(dt); }
    catch (e) { this.fatal(e); throw e; }
  }

  frame(dt) {
    this.time += dt;
    this.fpsAcc += dt; this.fpsFrames++;
    if (this.fpsAcc >= 0.5) { this.fps = this.fpsFrames / this.fpsAcc; this.fpsAcc = 0; this.fpsFrames = 0; }
    this.input.update(this.time, dt);
    this.input.deadzone = this.settings.deadzonePct / 100;
    // controller required: without one, everything waits behind the gate (and a running fight pauses)
    const connected = this.input.connectedCount() > 0;
    if (!connected) {
      if (!this.gated) {
        this.gated = true;
        if (this.inFight && !(this.top && this.top.pausesMatch)) { this.push(new PauseScreen(this, 'Controller disconnected - reconnect it to continue')); this.lostController = true; }
        this.input.stopRumble();
      }
    } else if (this.gated) {
      this.gated = false; this.gateCooldown = 0.35;   // the press that woke the controller must not also pick a menu item
      this.lostController = false;
      this.audio.resume();
    }
    if (this.gateCooldown > 0) {
      this.gateCooldown -= dt;
      const m = this.input.menu; m.up = m.down = m.left = m.right = m.confirm = m.back = m.pause = m.alt = false;
      this.input.consumeLatches();
    }
    if (this.input.menu.any) this.audio.resume();
    // the phone's Back gesture: pauses a fight, steps back in menus, leaves the app from the title screen
    if (this.input.systemBack > 0) {
      this.input.systemBack = 0;
      const t = this.top;
      if (t instanceof TitleScreen) { if (this.canQuit) this.quit(); }
      else if (t instanceof FightScreen) { if (this.match && this.match.phase !== MatchPhase.Results) this.push(new PauseScreen(this)); }
      else if (!this.gated) this.input.menu.back = true;
    }
    const top = this.top;
    const pausedAtStart = !!(top && top.pausesMatch);
    if (!this.gated && top) top.update(this, dt);
    const paused = pausedAtStart || !!(this.top && this.top.pausesMatch) || (this.gated && this.match && !this.match.demo);
    if (this.match && !paused) {
      const TickDt = 1 / 120;
      this.tickAcc += dt * this.match.timeScale;
      let n = 0;
      while (this.tickAcc >= TickDt && n < 6) {
        this.match.tick(TickDt, this.input);
        this.input.consumeLatches();
        this.tickAcc -= TickDt;
        n++;
      }
      if (n === 6) this.tickAcc = 0;
      this.alpha = this.tickAcc / TickDt;
    } else { this.alpha = 1; this.input.consumeLatches(); }   // menu presses must not leak into the fight
    this.input.updateRumble(dt, this.time);
    this.audio.update(dt);
    this.render(dt);
  }

  render(dt) {
    const cssW = Math.max(1, window.innerWidth), cssH = Math.max(1, window.innerHeight);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    for (const c of [this.glCanvas, this.uiCanvas]) { if (c.style.width !== cssW + 'px') c.style.width = cssW + 'px'; if (c.style.height !== cssH + 'px') c.style.height = cssH + 'px'; }
    const scale = [0.6, 0.8, 1.0][this.settings.graphics];
    const gw = Math.max(1, Math.round(cssW * dpr * scale)), gh = Math.max(1, Math.round(cssH * dpr * scale));
    if (this.glCanvas.width !== gw || this.glCanvas.height !== gh) { this.glCanvas.width = gw; this.glCanvas.height = gh; }
    const r = this.r;
    r.ensureTargets(gw, gh);
    r.time = this.time;
    const top = this.top, m = this.match;
    const world = m && (!top || top.showWorld);
    if (world) {
      const focus = m.playerIndex;
      m.cam.update(m, this.settings, Math.min(0.05, dt), focus, this.alpha, -1);
      r.setCamera(m.cam.pos, m.cam.rot, m.cam.fovDeg * MU.Deg, gw / gh, m.cam.near, 120);
      r.hype = m.hype;
      this.arena.draw(r, true);
      for (let i = 0; i < 2; i++) {
        const hide = (i === 0 && m.cam.hideHeadOf0) || (i === 1 && m.cam.hideHeadOf1);
        r.drawFighter(m.F[i], this.alpha, hide);
        if (this.settings.trails) r.drawTrails(m.F[i]);
      }
      r.drawEffects(m);
      r.renderScene();
      // post FX driven by the player's condition
      const pi = m.playerIndex, pf = m.F[pi], human = m.human[pi] && !m.demo, P = this.post;
      P.time = this.time; P.vignette = 1.15;
      P.flash = human ? m.hitFlash[pi] * 0.18 : 0;
      let daze = human ? MU.clamp01((pf.daze - 0.3) * 1.2) : 0;
      if (human && !pf.conscious) daze = 1;
      P.blur = daze * (m.cam.activeMode === 1 ? 1 : 0.45);
      P.desat = human ? MU.clamp01((0.35 - pf.staminaFrac) * 1.2) * 0.5 + daze * 0.3 : 0;
      if (human) P.vignette += daze * 1.5 + (1 - pf.staminaFrac) * 0.4;
      if (m.phase === MatchPhase.Replay) { P.desat = 0.35; P.vignette = 1.6; }
      r.postProcess(P);
    } else r.clearScreen(new V3(0.02, 0.022, 0.03));

    const ui = this.ui;
    ui.resize(cssW, cssH, dpr, this.safe);
    ui.time = this.time;
    ui.begin();
    // draw the topmost full screen and everything above it
    const S = this.stack;
    let start = S.length - 1;
    while (start > 0 && (S[start] instanceof PauseScreen || S[start] instanceof SettingsScreen || S[start] instanceof ControlsScreen) && S[start].pausesMatch) start--;
    for (let i = Math.max(0, start); i < S.length; i++) {
      if (i < S.length - 1 && S[i] instanceof PauseScreen) continue;
      S[i].draw(this, ui);
    }
    if (this.gated) this.drawGate(ui);
    if (cssH > cssW * 1.05) this.drawRotate(ui);
    if (this.settings.showFps) ui.text(Math.round(this.fps) + ' FPS', ui.R, 4, 16, Col.Dim, 2);
  }

  drawGate(ui) {
    ui.screenRect(new Col(0.01, 0.012, 0.02, 0.9));
    const cx = ui.VW / 2, w = ui.R - ui.L;
    ui.textShadow('KINETIC', cx - ui.measure('CAGE', 44, true) / 2 - 8, 70, 44, Col.White, 1, true);
    ui.textShadow('CAGE', cx + ui.measure('KINETIC', 44, true) / 2 + 8, 70, 44, Col.Accent, 1, true);
    ui.textShadow('CONNECT A CONTROLLER', cx, 170, ui.fit('CONNECT A CONTROLLER', 58, w, true), Col.White, 1, true);
    const pulse = 0.6 + 0.4 * Math.sin(this.time * 4);
    ui.textFit('Then press any button on it', cx, 250, 30, Col.Accent.withA(pulse), 1, w);
    const how = this.platform === 'android' ? 'Pair it in Android Settings > Connected devices > Pair new device (or plug it in with a USB-C adapter).'
      : this.platform === 'ios' ? 'Pair it in iPhone Settings > Bluetooth (Xbox, PlayStation and MFi controllers work).'
      : this.platform === 'android-browser' ? 'Pair it in Android Settings > Connected devices > Pair new device.'
      : 'Connect it by USB or Bluetooth.';
    let y = 320;
    y = ui.wrapped('This game needs a game controller - Xbox, PlayStation, or another Bluetooth gamepad. Touch controls are not supported.', ui.L + 40, y, w - 80, 21, new Col(0.85, 0.87, 0.9));
    y = ui.wrapped(how, ui.L + 40, y + 6, w - 80, 21, new Col(0.85, 0.87, 0.9));
    if (this.lostController) y = ui.wrapped('The controller disconnected, so the fight is paused. Reconnect it to carry on.', ui.L + 40, y + 6, w - 80, 21, Col.Accent);
    if (!this.audio.running) ui.textFit('Tap the screen once to turn on sound.', cx, ui.B - 50, 19, Col.Dim, 1, w);
  }
  drawRotate(ui) {
    ui.screenRect(new Col(0.01, 0.012, 0.02, 0.96));
    ui.textShadow('TURN YOUR PHONE', ui.VW / 2, ui.VH * 0.36, ui.fit('TURN YOUR PHONE', 60, ui.VW - 40, true), Col.White, 1, true);
    ui.textShadow('SIDEWAYS', ui.VW / 2, ui.VH * 0.36 + 70, ui.fit('SIDEWAYS', 60, ui.VW - 40, true), Col.Accent, 1, true);
    ui.textFit('KINETIC CAGE plays in landscape.', ui.VW / 2, ui.VH * 0.36 + 160, 24, Col.Dim, 1, ui.VW - 40);
  }

  fatal(e) {
    const el = document.getElementById('boot');
    if (!el) return;
    el.style.display = 'flex';
    el.textContent = 'Something went wrong: ' + (e && e.message ? e.message : e);
  }
}
Game.psNames = ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'SHARE', 'OPTIONS', 'L3', 'R3', 'DPAD UP', 'DPAD DOWN', 'DPAD LEFT', 'DPAD RIGHT'];

// ---------------------------------------------------------------- boot
(function boot() {
  const bootEl = document.getElementById('boot');
  try {
    const g = new Game();
    if (bootEl) bootEl.style.display = 'none';
    requestAnimationFrame(t => g.loop(t));
    // offline play from the home screen (not needed inside the Android app, which carries its own files)
    if ('serviceWorker' in navigator && !window.AndroidPad && !g.params.has('nosw') && (location.protocol === 'https:' || location.hostname === 'localhost')) {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  } catch (e) {
    if (bootEl) { bootEl.style.display = 'flex'; bootEl.textContent = 'KINETIC CAGE could not start: ' + (e && e.message ? e.message : e); }
    console.error(e);
  }
})();
