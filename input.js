'use strict';
// KINETIC CAGE mobile - controller input. Sources, in order of preference:
//   1. window.AndroidPad: the Android app's native bridge (reads the controller through Android's own input events)
//   2. the W3C Gamepad API (Safari on iPhone, Chrome, desktop browsers)
//   3. a virtual pad: driven by tests, or by the keyboard when the page is opened with ?dev=1
// Same latch / menu semantics as the Windows build: presses are latched until a simulation tick consumes them.

class PadState {
  constructor(index) {
    this.index = index; this.connected = false; this.id = ''; this.source = ''; this.srcIndex = -1;
    this.btn = new Uint8Array(16); this.prev = new Uint8Array(16); this.tap = new Uint8Array(16);
    this.lt = 0; this.rt = 0; this.prevLT = 0; this.prevRT = 0;
    this.ls = V2.ZERO; this.rs = V2.ZERO;
    this.latch = new Uint8Array(16); this.latchCount = new Int32Array(16);
    this.rumbleLow = 0; this.rumbleHigh = 0; this.sentLow = -1; this.sentHigh = -1; this.sentAt = 0;
  }
  down(b) { if (b === Pad.LT) return this.lt > 0.3; if (b === Pad.RT) return this.rt > 0.3; return b >= 0 && b < 16 && this.btn[b] !== 0; }
  wasDown(b) { if (b === Pad.LT) return this.prevLT > 0.3; if (b === Pad.RT) return this.prevRT > 0.3; return b >= 0 && b < 16 && this.prev[b] !== 0; }
  // pressed since the last frame (also catches a tap that started and ended between two polls)
  pressed(b) { return this.connected && b >= 0 && b < 16 && this.tap[b] !== 0; }
  latched(b) { return this.connected && b >= 0 && b < 16 && this.latch[b] !== 0; }
  consumeLatch() { this.latch.fill(0); this.latchCount.fill(0); }
  anyDown() { for (let b = 0; b < 16; b++) if (this.down(b)) return true; return false; }

  static stick(x, y, dz) {
    x = MU.clamp(x || 0, -1, 1); y = MU.clamp(y || 0, -1, 1);
    const m = Math.sqrt(x * x + y * y);
    if (m < dz) return V2.ZERO;
    const nm = Math.min(1, (m - dz) / (1 - dz));
    return new V2(x / m * nm, y / m * nm);
  }
  // raw: { buttons: 16 x 0/1, lt, rt, lx, ly, rx, ry (stick up = +y), presses?: 16 x press counts since the last poll }
  feed(raw, dz) {
    const fresh = !this.connected;
    this.prev.set(this.btn); this.prevLT = this.lt; this.prevRT = this.rt;
    this.connected = true; this.id = raw.id || ''; this.source = raw.source || ''; this.srcIndex = raw.srcIndex == null ? -1 : raw.srcIndex;
    this.lt = MU.clamp01(raw.lt || 0); this.rt = MU.clamp01(raw.rt || 0);
    for (let b = 0; b < 16; b++) this.btn[b] = raw.buttons[b] ? 1 : 0;
    this.btn[Pad.LT] = this.lt > 0.3 ? 1 : 0; this.btn[Pad.RT] = this.rt > 0.3 ? 1 : 0;
    if (fresh) { this.prev.set(this.btn); this.prevLT = this.lt; this.prevRT = this.rt; this.sentLow = this.sentHigh = -1; }
    this.ls = PadState.stick(raw.lx, raw.ly, dz); this.rs = PadState.stick(raw.rx, raw.ry, dz);
    for (let b = 0; b < 16; b++) {
      let n = (this.down(b) && !this.wasDown(b)) ? 1 : 0;
      if (raw.presses && !fresh) n = Math.max(n, raw.presses[b] | 0);
      this.tap[b] = n > 0 ? 1 : 0;
      if (n > 0) { this.latch[b] = 1; this.latchCount[b] += n; }
    }
  }
  disconnect() {
    this.connected = false; this.btn.fill(0); this.prev.fill(0); this.tap.fill(0); this.lt = this.rt = this.prevLT = this.prevRT = 0;
    this.ls = this.rs = V2.ZERO; this.rumbleLow = this.rumbleHigh = 0;
  }
}

class InputManager {
  constructor() {
    this.pads = [0, 1, 2, 3].map(i => new PadState(i));
    this.menu = { up: false, down: false, left: false, right: false, confirm: false, back: false, pause: false, alt: false, any: false };
    this.repeatDir = -1; this.repeatTimer = 0;
    this.deadzone = 0.18;
    this.lastUsedPad = -1;
    this.android = (typeof window !== 'undefined' && window.AndroidPad) ? window.AndroidPad : null;
    this.virtual = null;           // { buttons, lt, rt, lx, ly, rx, ry }: test harness controller
    this.dev = false;              // ?dev=1: keyboard drives a virtual controller (for development only)
    this.keys = new Set();
    this.webPads = [];
    this.everConnected = false;
    this.systemBack = 0;           // the phone's own Back button / gesture (Android app)
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', e => { if (this.dev) { this.keys.add(e.code); if (e.code === 'Tab' || e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault(); } });
      window.addEventListener('keyup', e => { this.keys.delete(e.code); });
      window.addEventListener('blur', () => this.keys.clear());
    }
  }

  static fromWeb(gp, i) {
    const b = new Array(16).fill(0), B = gp.buttons;
    for (let k = 0; k < 16 && k < B.length; k++) b[k] = B[k] && (B[k].pressed || B[k].value > 0.5) ? 1 : 0;
    const ax = gp.axes;
    return {
      id: gp.id, source: 'web', srcIndex: gp.index, buttons: b,
      lt: B[6] ? B[6].value : 0, rt: B[7] ? B[7].value : 0,
      lx: ax[0] || 0, ly: -(ax[1] || 0), rx: ax[2] || 0, ry: -(ax[3] || 0)
    };
  }

  devRaw() {
    const k = this.keys, b = new Array(16).fill(0);
    const on = c => k.has(c) ? 1 : 0;
    b[Pad.A] = on('Enter') | on('Space'); b[Pad.B] = on('Escape') | on('Backspace'); b[Pad.X] = on('KeyQ'); b[Pad.Y] = on('KeyE');
    b[Pad.LB] = on('KeyZ'); b[Pad.RB] = on('KeyC'); b[Pad.Back] = on('Tab'); b[Pad.Start] = on('KeyP');
    b[Pad.DUp] = on('ArrowUp'); b[Pad.DDown] = on('ArrowDown'); b[Pad.DLeft] = on('ArrowLeft'); b[Pad.DRight] = on('ArrowRight');
    return {
      id: 'Keyboard (dev mode)', source: 'dev', buttons: b, lt: on('Digit1'), rt: on('Digit3'),
      lx: on('KeyD') - on('KeyA'), ly: on('KeyW') - on('KeyS'), rx: on('KeyL') - on('KeyJ'), ry: on('KeyI') - on('KeyK')
    };
  }

  // once per rendered frame
  update(now, dt) {
    const raws = [];
    if (this.android) {
      try {
        // { back: system Back presses since the last poll, pads: [{ dev, id, b: button bits, p: press counts, lt, rt, lx, ly, rx, ry }] }
        const r = JSON.parse(this.android.poll() || '{}');
        this.systemBack += r.back | 0;
        for (const p of (r.pads || [])) {
          const b = new Array(16).fill(0), pr = new Array(16).fill(0);
          for (let k = 0; k < 16; k++) { b[k] = (p.b >> k) & 1; pr[k] = p.p ? (p.p[k] | 0) : 0; }
          raws.push({ id: p.id || 'Controller', source: 'android', srcIndex: p.dev, buttons: b, presses: pr, lt: p.lt, rt: p.rt, lx: p.lx, ly: p.ly, rx: p.rx, ry: p.ry });
        }
      } catch (e) { /* bridge unavailable this frame */ }
    }
    if (raws.length === 0 && typeof navigator !== 'undefined' && navigator.getGamepads) {
      let gps = [];
      try { gps = navigator.getGamepads() || []; } catch (e) { gps = []; }
      for (const gp of gps) if (gp && gp.connected && gp.buttons && gp.buttons.length >= 4) raws.push(InputManager.fromWeb(gp));
    }
    if (this.virtual) raws.push(Object.assign({ id: 'Virtual controller', source: 'virtual' }, this.virtual));
    else if (this.dev) raws.push(this.devRaw());
    for (let i = 0; i < 4; i++) {
      const p = this.pads[i];
      if (i < raws.length) {
        // a different controller took this slot: start it fresh so held buttons don't fire
        if (p.connected && (p.source !== raws[i].source || p.srcIndex !== (raws[i].srcIndex == null ? -1 : raws[i].srcIndex))) p.disconnect();
        p.feed(raws[i], this.deadzone);
        if (p.anyDown() || p.ls.len() > 0.5) this.lastUsedPad = i;
      } else if (p.connected) p.disconnect();
    }
    if (this.connectedCount() > 0) this.everConnected = true;
    this.buildMenu(dt);
  }

  // after each simulation tick
  consumeLatches() { for (const p of this.pads) p.consumeLatch(); }
  connectedCount() { let n = 0; for (const p of this.pads) if (p.connected) n++; return n; }
  firstConnected() { for (const p of this.pads) if (p.connected) return p; return null; }
  anyPadPressed(b) { for (const p of this.pads) if (p.pressed(b)) return true; return false; }
  actionPressed(a, bindings) { const pb = bindings.pad[a]; return pb >= 0 && this.anyPadPressed(pb); }
  anyButtonPressed() {
    for (const p of this.pads) { if (!p.connected) continue; for (let b = 0; b < 16; b++) if (p.pressed(b)) return { pad: p.index, button: b }; }
    return null;
  }

  buildMenu(dt) {
    const m = this.menu;
    m.up = m.down = m.left = m.right = m.confirm = m.back = m.pause = m.alt = m.any = false;
    const held = [false, false, false, false];
    for (const p of this.pads) {
      if (!p.connected) continue;
      if (p.down(Pad.DUp) || p.ls.y > 0.6) held[0] = true;
      if (p.down(Pad.DDown) || p.ls.y < -0.6) held[1] = true;
      if (p.down(Pad.DLeft) || p.ls.x < -0.6) held[2] = true;
      if (p.down(Pad.DRight) || p.ls.x > 0.6) held[3] = true;
      if (p.pressed(Pad.A)) m.confirm = true;
      if (p.pressed(Pad.B)) m.back = true;
      if (p.pressed(Pad.Start)) m.pause = true;
      if (p.pressed(Pad.Y) || p.pressed(Pad.X)) m.alt = true;
      for (let b = 0; b < 16; b++) if (p.pressed(b)) m.any = true;
    }
    let dir = -1;
    for (let d = 0; d < 4; d++) if (held[d]) { dir = d; break; }
    let fire = false;
    if (dir !== this.repeatDir) { this.repeatDir = dir; this.repeatTimer = 0.38; fire = dir >= 0; }
    else if (dir >= 0) { this.repeatTimer -= dt; if (this.repeatTimer <= 0) { fire = true; this.repeatTimer = 0.085; } }
    if (fire) { if (dir === 0) m.up = true; if (dir === 1) m.down = true; if (dir === 2) m.left = true; if (dir === 3) m.right = true; }
  }

  // padIndex: -2 = any controller, 0..3 = that controller only
  readFighter(fi, padIndex, b, s) {
    fi.clear();
    const pads = [];
    if (padIndex === -2) { for (const p of this.pads) if (p.connected) pads.push(p); }
    else if (padIndex >= 0 && padIndex < 4 && this.pads[padIndex].connected) pads.push(this.pads[padIndex]);
    let move = V2.ZERO, head = V2.ZERO;
    for (const p of pads) {
      const ms = s.swapSticks ? p.rs : p.ls, hs = s.swapSticks ? p.ls : p.rs;
      if (ms.len() > move.len()) move = ms;
      if (hs.len() > head.len()) head = hs;
      for (let a = 0; a < GA.Count; a++) {
        const pb = b.pad[a];
        if (pb < 0) continue;
        if (a === GA.Mash) { fi.mash += p.latchCount[pb]; continue; }
        const down = p.down(pb), pr = p.latched(pb);
        switch (a) {
          case GA.LeadPunch: fi.leadPunch = fi.leadPunch || pr; break;
          case GA.RearPunch: fi.rearPunch = fi.rearPunch || pr; break;
          case GA.LeadKick: fi.leadKick = fi.leadKick || pr; break;
          case GA.RearKick: fi.rearKick = fi.rearKick || pr; break;
          case GA.Block: fi.block = fi.block || down; break;
          case GA.HookMod: fi.hookMod = fi.hookMod || down; break;
          case GA.UpperMod: fi.upperMod = fi.upperMod || down; break;
          case GA.BodyMod: fi.bodyMod = fi.bodyMod || down; break;
          case GA.Clinch: fi.clinch = fi.clinch || pr; break;
          case GA.Takedown: fi.takedown = fi.takedown || pr; break;
          case GA.Escape: fi.escape = fi.escape || pr; break;
          case GA.SwitchStance: fi.switchStance = fi.switchStance || pr; break;
          case GA.CameraToggle: fi.cameraToggle = fi.cameraToggle || pr; break;
        }
      }
    }
    if (s.invertHeadY) head = new V2(head.x, -head.y);
    fi.move = move.clampLen(1);
    fi.head = head.clampLen(1);
  }

  // ---------------- rumble ----------------
  rumble(pad, low, high, scale) {
    if (scale <= 0) return;
    const apply = p => { p.rumbleLow = Math.max(p.rumbleLow, low * scale); p.rumbleHigh = Math.max(p.rumbleHigh, high * scale); };
    if (pad === -2) { for (const p of this.pads) if (p.connected) apply(p); }
    else if (pad >= 0 && pad < 4) apply(this.pads[pad]);
  }
  updateRumble(dt, now) {
    for (const p of this.pads) {
      if (!p.connected) continue;
      p.rumbleLow = Math.max(0, p.rumbleLow - dt * 3.5);
      p.rumbleHigh = Math.max(0, p.rumbleHigh - dt * 6);
      const l = Math.round(MU.clamp01(p.rumbleLow) * 20) / 20, h = Math.round(MU.clamp01(p.rumbleHigh) * 20) / 20;
      const active = l > 0 || h > 0;
      if (l !== p.sentLow || h !== p.sentHigh || (active && now - p.sentAt > 0.09)) {
        this.sendRumble(p, l, h, 120);
        p.sentLow = l; p.sentHigh = h; p.sentAt = now;
      }
    }
  }
  sendRumble(p, low, high, ms) {
    try {
      if (p.source === 'android' && this.android && this.android.rumble) this.android.rumble(p.srcIndex, low, high, ms);
      else if (p.source === 'web' && navigator.getGamepads) {
        const gp = navigator.getGamepads()[p.srcIndex];
        const act = gp && gp.vibrationActuator;
        if (act && act.playEffect) {
          if (low <= 0 && high <= 0) { if (act.reset) act.reset(); }
          else act.playEffect('dual-rumble', { startDelay: 0, duration: ms, weakMagnitude: high, strongMagnitude: low }).catch(() => {});
        }
      }
    } catch (e) { /* rumble is best effort */ }
  }
  stopRumble() { for (const p of this.pads) { p.rumbleLow = p.rumbleHigh = 0; if (p.connected) { this.sendRumble(p, 0, 0, 0); p.sentLow = p.sentHigh = 0; } } }
}
