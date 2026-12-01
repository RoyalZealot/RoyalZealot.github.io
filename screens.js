'use strict';
// KINETIC CAGE mobile - menus, settings, control remapping, fighter setup, HUD, results (port of Screens.cs,
// laid out for phone screens: 720 units tall, width follows the screen).

class Screen {
  get pausesMatch() { return false; }
  get showWorld() { return true; }
  update(g, dt) { }
  draw(g, ui) { }
}

const wrapI = (v, n) => ((v % n) + n) % n;

class MenuList {
  constructor() { this.items = []; this.sel = 0; this.x = 80; this.y = 180; this.w = 620; this.rowH = 44; this.size = 27; this.visible = 10; this.scroll = 0; }
  add(label, act) { const m = { label: label, activate: act }; this.items.push(m); return m; }
  addValue(label, val, adj, help) { const m = { label: label, value: val, adjust: adj, help: help }; this.items.push(m); return m; }
  addHeader(label) { const m = { label: label, header: true }; this.items.push(m); return m; }
  fix(dir) { let guard = 0; while (this.items[this.sel].header && guard++ < this.items.length) this.sel = wrapI(this.sel + dir, this.items.length); }
  update(g) {
    if (this.items.length === 0) return;
    const mi = g.input.menu;
    this.fix(1);
    if (mi.up) { this.sel = wrapI(this.sel - 1, this.items.length); this.fix(-1); g.uiSound(); }
    if (mi.down) { this.sel = wrapI(this.sel + 1, this.items.length); this.fix(1); g.uiSound(); }
    const it = this.items[this.sel];
    if (it.adjust) {
      if (mi.left) { it.adjust(-1); g.uiSound(); }
      if (mi.right) { it.adjust(1); g.uiSound(); }
    }
    if (mi.confirm) {
      if (it.activate) { g.uiSound(); it.activate(); }
      else if (it.adjust) { it.adjust(1); g.uiSound(); }
    }
    if (this.sel < this.scroll) this.scroll = this.sel;
    if (this.sel >= this.scroll + this.visible) this.scroll = this.sel - this.visible + 1;
    // keep a header visible above the first row of its block
    if (this.scroll > 0 && this.sel === this.scroll && this.items[this.scroll - 1].header) this.scroll--;
  }
  draw(ui, time) {
    const X = this.x, W = this.w, RowH = this.rowH, Size = this.size;
    for (let i = 0; i < this.visible && i + this.scroll < this.items.length; i++) {
      const idx = i + this.scroll, it = this.items[idx], y = this.y + i * RowH;
      if (it.header) {
        ui.text(it.label, X, y + RowH * 0.32, Size * 0.62, Col.Accent);
        ui.rect(X, y + RowH * 0.32 + Size * 0.78, W, 2, Col.Accent.withA(0.4));
        continue;
      }
      const sel = idx === this.sel;
      if (sel) {
        const pulse = 0.16 + 0.05 * Math.sin(time * 5);
        ui.rectGradH(X - 16, y - 2, W + 32, RowH - 5, Col.Accent.withA(pulse + 0.1), Col.Accent.withA(0));
        ui.rect(X - 16, y - 2, 5, RowH - 5, Col.Accent);
      }
      const c = sel ? Col.White : new Col(0.78, 0.8, 0.84);
      const ty = y + (RowH - 5 - Size) * 0.5;
      let valW = 0;
      if (it.value) {
        const v = it.value(), txt = it.adjust ? '<  ' + v + '  >' : v;
        const vs = ui.fit(txt, Size * 0.92, W * 0.56, false);
        valW = ui.measure(txt, vs, false);
        ui.text(txt, X + W, y + (RowH - 5 - vs) * 0.5, vs, sel ? Col.Accent : new Col(0.9, 0.9, 0.92), 2);
      }
      ui.textFit(it.label, X, ty, Size, c, 0, W - valW - 16);
    }
    if (this.items.length > this.visible) {
      const h = this.visible * RowH, k = this.visible / this.items.length;
      ui.rect(X + W + 24, this.y, 3, h, new Col(1, 1, 1, 0.1));
      ui.rect(X + W + 24, this.y + h * this.scroll / this.items.length, 3, h * k, Col.Accent.withA(0.7));
    }
    const s = this.items[this.sel];
    if (s && s.help) ui.wrapped(s.help, X, this.y + this.visible * RowH + 8, W + 20, 17, Col.Dim);
  }
}

const UiUtil = {
  backdrop(ui, width) {
    ui.rectGradH(0, 0, width, ui.VH, new Col(0.01, 0.012, 0.02, 0.92), new Col(0.01, 0.012, 0.02, 0.6));
    ui.rectGradH(width, 0, 220, ui.VH, new Col(0.01, 0.012, 0.02, 0.6), new Col(0.01, 0.012, 0.02, 0));
  },
  header(ui, title, sub) {
    ui.textShadow(title, ui.L, 26, 60, Col.White, 0, true);
    ui.rect(ui.L + 2, 98, 84, 5, Col.Accent);
    if (sub) ui.textFit(sub, ui.L, 112, 19, Col.Dim, 0, ui.R - ui.L);
  },
  footer(ui, text) {
    ui.rect(0, ui.B - 38, ui.VW, 38, new Col(0, 0, 0, 0.55));
    ui.textFit(text, ui.L, ui.B - 28, 17, Col.Dim, 0, ui.R - ui.L);
  },
  clock(secs) { if (secs < 0) secs = 0; const s = Math.ceil(secs); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); },
  hpColor(hp) {
    const k = MU.clamp01(hp / 100);
    if (k > 0.5) return Col.lerp(new Col(0.95, 0.8, 0.1), new Col(0.2, 0.85, 0.35), (k - 0.5) * 2);
    return Col.lerp(new Col(0.9, 0.1, 0.08), new Col(0.95, 0.8, 0.1), k * 2);
  }
};

// ============================================================ TITLE
class TitleScreen extends Screen {
  constructor(g) {
    super();
    this.t = 0;
    const m = this.menu = new MenuList();
    m.y = 222; m.rowH = 46; m.size = 29; m.w = 560;
    m.add('FIGHT VS CPU', () => g.push(new SetupScreen(g, 0)));
    m.add('LOCAL VERSUS (2 CONTROLLERS)', () => g.push(new SetupScreen(g, 1)));
    m.add('AI VS AI (WATCH)', () => g.push(new SetupScreen(g, 3)));
    m.add('TRAINING (PRACTICE DUMMY)', () => g.push(new SetupScreen(g, 2)));
    m.add('MOVE LIST', () => g.push(new MoveListScreen()));
    m.add('SETTINGS', () => g.push(new SettingsScreen(g, false)));
    m.add('CONTROLS', () => g.push(new ControlsScreen(g, false)));
    if (g.canQuit) m.add('QUIT', () => g.quit());
    m.visible = m.items.length;
  }
  update(g, dt) { this.t += dt; this.menu.x = g.ui.L + 16; this.menu.update(g); }
  draw(g, ui) {
    UiUtil.backdrop(ui, Math.min(ui.VW * 0.55, ui.L + 680));
    const k = MU.easeOut(Math.min(1, this.t * 1.5)), y = 34 - (1 - k) * 30;
    ui.textShadow('KINETIC', ui.L, y, 100, Col.White.withA(k), 0, true);
    ui.textShadow('CAGE', ui.L + ui.measure('KINETIC ', 100, true), y, 100, Col.Accent.withA(k), 0, true);
    ui.text('PHYSICS-DRIVEN MIXED MARTIAL ARTS', ui.L + 4, 160, 22, Col.Dim.withA(k));
    this.menu.draw(ui, g.time);
    const n = g.input.connectedCount(), p = g.input.firstConnected();
    const ps = n > 0 ? n + ' controller' + (n > 1 ? 's' : '') + ' connected' + (p && p.id ? ' (' + g.shortPadName(p.id) + ')' : '') : 'No controller';
    UiUtil.footer(ui, ps + '        ' + g.btn(Pad.A) + ': select     ' + g.btn(Pad.B) + ': back');
  }
}

// ============================================================ SETUP / STYLE CUSTOMIZATION
class SetupScreen extends Screen {
  constructor(g, mode) {
    super();
    this.mode = mode;   // 0 cpu, 1 versus, 2 training, 3 ai vs ai
    this.rebuildTimer = -1; this.notice = ''; this.noticeT = 0;
    const m = this.menu = new MenuList();
    m.y = 150; m.rowH = 36; m.size = 23;
    const s = g.settings, p = s.player, c = s.cpu;
    if (mode === 1 && c.name === 'CPU') c.name = 'PLAYER 2';
    if (mode !== 1 && c.name === 'PLAYER 2') c.name = 'CPU';
    this.addStyle(p, mode === 1 ? 'PLAYER 1' : (mode === 3 ? 'FIGHTER 1 (CPU)' : 'YOUR FIGHTER'));
    this.firstBlock = m.items.length;
    this.addStyle(c, mode === 1 ? 'PLAYER 2' : (mode === 2 ? 'TRAINING DUMMY' : (mode === 3 ? 'FIGHTER 2 (CPU)' : 'OPPONENT')));
    m.add('    Randomize opponent', () => { const r = FighterStyle.randomCpu(); if (mode === 1) r.name = 'PLAYER 2'; SetupScreen.copyStyle(r, g.settings.cpu); this.changed(); });
    m.addHeader('FIGHT RULES');
    const D = Settings.difficultyNames;
    if (mode === 0) m.addValue('    CPU difficulty', () => D[s.difficulty], d => { s.difficulty = wrapI(s.difficulty + d, 4); }, 'How fast the CPU reacts, defends, combines, mashes and paces its stamina.');
    if (mode === 3) {
      m.addValue('    Fighter 1 AI level', () => D[s.difficulty1], d => { s.difficulty1 = wrapI(s.difficulty1 + d, 4); }, 'Higher levels react faster and pace their fight stamina better.');
      m.addValue('    Fighter 2 AI level', () => D[s.difficulty], d => { s.difficulty = wrapI(s.difficulty + d, 4); }, 'Higher levels react faster and pace their fight stamina better.');
    }
    if (mode !== 2) {
      m.addValue('    Rounds', () => String(s.rounds), d => { let i = s.rounds <= 1 ? 0 : (s.rounds <= 3 ? 1 : 2); i = wrapI(i + d, 3); s.rounds = 1 + i * 2; }, 'Championship fights go 5 rounds.');
      m.addValue('    Round length', () => UiUtil.clock(s.roundSeconds), d => { s.roundSeconds = MU.clamp(s.roundSeconds + d * 30, 60, 300); }, null);
    }
    m.addValue('    Mash struggles', () => ['Easy', 'Normal', 'Hard'][s.mashDifficulty], d => { s.mashDifficulty = wrapI(s.mashDifficulty + d, 3); }, 'How many presses it takes to win clinch, takedown and submission battles.');
    m.add(mode === 3 ? 'START AI VS AI' : 'START FIGHT', () => {
      if (mode === 1 && g.input.connectedCount() < 2) { this.notice = 'Connect a second controller for versus (press a button on it)'; this.noticeT = 3.5; return; }
      g.settings.save(); g.startFight(mode);
    });
    m.add('BACK', () => { g.settings.save(); g.pop(); g.startDemo(); });
    this.changed();
  }
  static copyStyle(src, dst) {
    for (const k of ['name', 'guard', 'footwork', 'base', 'workout', 'heightCm', 'weightKg', 'reachCm', 'bodyColor', 'gloveColor', 'accentColor']) dst[k] = src[k];
  }
  addStyle(f, header) {
    const m = this.menu, W = SetupScreen.weights;
    m.addHeader(header + '  -  ' + f.name);
    m.addValue('    Martial art base', () => FighterStyle.baseName(f.base), d => { f.base = wrapI(f.base + d, 5); this.changed(); }, 'Boxer: hands/speed.  Muay Thai: kicks/clinch.  Wrestler: takedowns/cardio.  Jiu-Jitsu: submissions.');
    m.addValue('    Workout method', () => FighterStyle.workoutName(f.workout), d => { f.workout = wrapI(f.workout + d, 3); this.changed(); }, 'Weights: +20% damage, +10% in struggles.  Calisthenics: -20% fight max burn, +8% speed.  Mixed: half of each.');
    m.addValue('    Guard', () => FighterStyle.guardName(f.guard), d => { f.guard = wrapI(f.guard + d, 4); this.changed(); }, null);
    m.addValue('    Footwork', () => FighterStyle.footworkName(f.footwork), d => { f.footwork = wrapI(f.footwork + d, 4); this.changed(); }, null);
    m.addValue('    Height', () => f.heightCm + ' cm', d => { f.heightCm = MU.clamp(f.heightCm + d * 2, 165, 198); this.changed(); }, 'Taller = longer levers and reach, higher centre of mass.');
    m.addValue('    Weight class', () => SetupScreen.weightName(f.weightKg), d => { f.weightKg = W[MU.clamp(SetupScreen.weightIdx(f.weightKg) + d, 0, W.length - 1)]; this.changed(); }, 'Mass is simulated: heavier fighters hit with more momentum and are harder to move.');
    m.addValue('    Reach (ape index)', () => (f.reachCm >= 0 ? '+' : '') + f.reachCm + ' cm', d => { f.reachCm = MU.clamp(f.reachCm + d, -6, 10); this.changed(); }, 'Arm length relative to height.');
    m.addValue('    Body colour', () => FighterStyle.bodyPaletteNames[f.bodyColor], d => { f.bodyColor = wrapI(f.bodyColor + d, FighterStyle.bodyPalette.length); this.changed(); }, null);
    m.addValue('    Gloves & shorts', () => FighterStyle.glovePaletteNames[f.gloveColor], d => { f.gloveColor = wrapI(f.gloveColor + d, FighterStyle.glovePalette.length); f.accentColor = f.gloveColor; this.changed(); }, null);
  }
  static weightIdx(kg) { const W = SetupScreen.weights; let best = 0; for (let i = 0; i < W.length; i++) if (Math.abs(W[i] - kg) < Math.abs(W[best] - kg)) best = i; return best; }
  static weightName(kg) { const i = SetupScreen.weightIdx(kg); return SetupScreen.weightNames[i] + ' (' + SetupScreen.weights[i] + ' kg)'; }
  changed() { this.rebuildTimer = 0.35; }
  update(g, dt) {
    const ui = g.ui, m = this.menu;
    m.x = ui.L + 16; m.w = Math.min(620, ui.VW * (ui.VW > 1250 ? 0.42 : 0.9) - ui.L);
    m.visible = Math.max(6, Math.floor((ui.B - 38 - 46 - m.y) / m.rowH));
    this.noticeT -= dt;
    m.update(g);
    if (g.input.menu.back) { g.settings.save(); g.pop(); g.startDemo(); return; }
    if (this.rebuildTimer > 0) { this.rebuildTimer -= dt; if (this.rebuildTimer <= 0) g.startDemo(); }
  }
  draw(g, ui) {
    const m = this.menu, wide = ui.VW > 1250;
    UiUtil.backdrop(ui, m.x + m.w + 50);
    const title = this.mode === 1 ? 'LOCAL VERSUS' : (this.mode === 2 ? 'TRAINING' : (this.mode === 3 ? 'AI VS AI' : 'FIGHT SETUP'));
    UiUtil.header(ui, title, 'Build your fighter: stance, guard, footwork and physique are all simulated.');
    m.draw(ui, g.time);
    const f = m.sel < this.firstBlock ? g.settings.player : g.settings.cpu;
    if (wide) {
      const it = m.items[m.sel];
      const px = Math.max(m.x + m.w + 80, ui.VW * 0.5), pw = ui.R - px, py = 150;
      ui.rect(px, py, pw, 250, Col.Panel);
      ui.rect(px, py, 5, 250, Col.Accent);
      ui.textFit(f.name, px + 22, py + 14, 30, Col.White, 0, pw - 40);
      ui.textFit(FighterStyle.baseName(f.base) + '  |  ' + FighterStyle.workoutName(f.workout) + '  |  ' + FighterStyle.guardName(f.guard) + '  |  ' + FighterStyle.footworkName(f.footwork), px + 22, py + 52, 17, Col.Accent, 0, pw - 40);
      const desc = it.label.indexOf('Footwork') >= 0 ? FighterStyle.footworkDesc(f.footwork) : (it.label.indexOf('Workout') >= 0 ? FighterStyle.workoutDesc(f.workout) : FighterStyle.guardDesc(f.guard));
      ui.wrapped(desc, px + 22, py + 82, pw - 44, 18, Col.White.withA(0.9));
      const pct = v => String(Math.round(v * 100));
      ui.textFit('Power ' + pct(f.power) + '   Kicks ' + pct(f.kickPower) + '   Speed ' + pct(f.handSpeed), px + 22, py + 170, 16, Col.Dim, 0, pw - 40);
      ui.textFit('Wrestling ' + pct(f.wrestling) + '   Grappling ' + pct(f.grappling) + '   Clinch ' + pct(f.clinchSkill), px + 22, py + 194, 16, Col.Dim, 0, pw - 40);
      ui.textFit('Cardio ' + pct(f.cardio) + '   Balance ' + pct(f.balance) + '   Mobility ' + pct(f.moveSpeed), px + 22, py + 218, 16, Col.Dim, 0, pw - 40);
      ui.rect(px, py + 258, pw, 84, Col.Panel);
      ui.textFit('FIGHT STAMINA MAX  ' + f.fightStamina + (f.staminaBonus > 0 ? '   (' + FighterStyle.BaseFightStamina + ' + ' + f.staminaBonus + ' cardio bonus)' : '   (no cardio bonus)'), px + 22, py + 266, 19, Col.Accent, 0, pw - 40);
      ui.textFit('Every move burns 1 of it (5 under half stamina). Reach 0 and you gas out.', px + 22, py + 292, 15, Col.Dim, 0, pw - 40);
      ui.textFit('Workout: ' + FighterStyle.workoutName(f.workout) + '  -  ' + f.workoutEffect, px + 22, py + 314, 15, Col.White.withA(0.9), 0, pw - 40);
    }
    if (this.noticeT > 0) ui.textShadow(this.notice, ui.VW / 2, ui.B - 82, 24, Col.Accent.withA(Math.min(1, this.noticeT)), 1);
    UiUtil.footer(ui, 'Left/Right: change    ' + g.btn(Pad.A) + ': select    ' + g.btn(Pad.B) + ': back      Live preview updates behind the menu');
  }
}
SetupScreen.weights = [61, 66, 70, 77, 84, 93, 105, 120];
SetupScreen.weightNames = ['Bantamweight', 'Featherweight', 'Lightweight', 'Welterweight', 'Middleweight', 'Light Heavyweight', 'Heavyweight', 'Super Heavyweight'];

// ============================================================ SETTINGS
class SettingsScreen extends Screen {
  constructor(g, fromPause) {
    super();
    this.fromPause = fromPause;
    const s = g.settings, m = this.menu = new MenuList();
    m.y = 150; m.rowH = 38; m.size = 24;
    const onOff = v => v ? 'On' : 'Off', L = Settings.levelNames;
    m.addHeader('CAMERA');
    m.addValue('Camera mode', () => Settings.cameraNames[s.cameraMode], d => { s.cameraMode = wrapI(s.cameraMode + d, 3); }, 'Third person (over the shoulder), First person (through your fighter\'s eyes), or Broadcast side view.');
    m.addValue('Field of view', () => s.fov + ' deg', d => { s.fov = MU.clamp(s.fov + d * 2, 50, 100); }, 'First person adds +14 deg automatically.');
    m.addValue('First person head stabilisation', () => s.fpStabilize + '%', d => { s.fpStabilize = MU.clamp(s.fpStabilize + d * 5, 0, 100); }, '0% = camera locked to your skull (every hit rattles you). 100% = steady view.');
    m.addValue('Camera shake', () => L[s.cameraShake], d => { s.cameraShake = wrapI(s.cameraShake + d, 4); }, null);
    m.addHeader('CONTROLLER');
    m.addValue('Vibration', () => L[s.vibration], d => { s.vibration = wrapI(s.vibration + d, 4); g.input.rumble(-2, 0.5, 0.5, s.vibrationScale); }, 'Controller rumble on impacts, blocks and struggles (where the phone and controller support it).');
    m.addValue('Stick deadzone', () => s.deadzonePct + '%', d => { s.deadzonePct = MU.clamp(s.deadzonePct + d, 5, 40); g.input.deadzone = s.deadzonePct / 100; }, null);
    m.addValue('Swap sticks (move / head movement)', () => onOff(s.swapSticks), d => { s.swapSticks = !s.swapSticks; }, null);
    m.addValue('Invert head movement Y', () => onOff(s.invertHeadY), d => { s.invertHeadY = !s.invertHeadY; }, null);
    m.add('Remap controls...', () => g.push(new ControlsScreen(g, fromPause)));
    m.addHeader('GAMEPLAY');
    m.addValue('CPU difficulty', () => Settings.difficultyNames[s.difficulty], d => { s.difficulty = wrapI(s.difficulty + d, 4); }, null);
    m.addValue('Mash struggles', () => ['Easy', 'Normal', 'Hard'][s.mashDifficulty], d => { s.mashDifficulty = wrapI(s.mashDifficulty + d, 3); }, null);
    m.addValue('Rounds', () => String(s.rounds), d => { s.rounds = MU.clamp(s.rounds + d * 2, 1, 5); }, null);
    m.addValue('Round length', () => UiUtil.clock(s.roundSeconds), d => { s.roundSeconds = MU.clamp(s.roundSeconds + d * 30, 60, 300); }, null);
    m.addValue('HUD', () => ['Full', 'Minimal', 'Off'][s.hud], d => { s.hud = wrapI(s.hud + d, 3); }, null);
    m.addValue('Control hints', () => onOff(s.hints), d => { s.hints = !s.hints; }, null);
    m.addValue('KO replays', () => onOff(s.replays), d => { s.replays = !s.replays; }, null);
    m.addValue('Strike trails', () => onOff(s.trails), d => { s.trails = !s.trails; }, null);
    m.addHeader('VIDEO & AUDIO');
    m.addValue('Graphics quality', () => ['Low (battery saver)', 'Medium', 'High'][s.graphics], d => { s.graphics = wrapI(s.graphics + d, 3); g.applyVideo(); }, 'Low: lower resolution, no shadows or anti-aliasing.  High: full resolution, sharp shadows, 4x anti-aliasing.');
    m.addValue('Frame rate', () => ['30 fps', '60 fps', 'Screen maximum'][s.fpsCap], d => { s.fpsCap = wrapI(s.fpsCap + d, 3); }, 'Lower frame rates save battery and keep the phone cooler. The physics always runs at 120 Hz.');
    m.addValue('Physics quality', () => ['Fast (8 substeps)', 'Normal (12 substeps)', 'High (16 substeps)'][s.physicsQuality], d => { s.physicsQuality = wrapI(s.physicsQuality + d, 3); }, 'Solver substeps per 120 Hz tick. Higher = stiffer bodies but more work for the phone.');
    m.addValue('Show FPS', () => onOff(s.showFps), d => { s.showFps = !s.showFps; }, null);
    m.addValue('Master volume', () => s.masterVolume + '%', d => { s.masterVolume = MU.clamp(s.masterVolume + d * 5, 0, 100); g.applyAudio(); }, null);
    m.addValue('Effects volume', () => s.sfxVolume + '%', d => { s.sfxVolume = MU.clamp(s.sfxVolume + d * 5, 0, 100); g.applyAudio(); if (g.audio) g.audio.play(Snd.Punch, 0.8, 1); }, null);
    m.addValue('Crowd volume', () => s.crowdVolume + '%', d => { s.crowdVolume = MU.clamp(s.crowdVolume + d * 5, 0, 100); g.applyAudio(); }, null);
    m.add('BACK', () => { s.save(); g.pop(); });
  }
  get pausesMatch() { return this.fromPause; }
  update(g, dt) {
    const ui = g.ui, m = this.menu;
    m.x = ui.L + 16; m.w = Math.min(760, ui.R - m.x - 60);
    m.visible = Math.max(6, Math.floor((ui.B - 38 - 46 - m.y) / m.rowH));
    m.update(g);
    if (g.input.menu.back) { g.settings.save(); g.pop(); }
  }
  draw(g, ui) {
    if (this.fromPause) ui.screenRect(new Col(0, 0, 0, 0.5));
    UiUtil.backdrop(ui, this.menu.x + this.menu.w + 60);
    UiUtil.header(ui, 'SETTINGS', 'Changes apply immediately and are saved on this phone.');
    this.menu.draw(ui, g.time);
    UiUtil.footer(ui, 'Up/Down: select    Left/Right: change    ' + g.btn(Pad.A) + ': toggle    ' + g.btn(Pad.B) + ': back & save');
  }
}

// ============================================================ CONTROLS / REMAPPING
class ControlsScreen extends Screen {
  constructor(g, fromPause) {
    super();
    this.fromPause = fromPause; this.sel = 0; this.waiting = false; this.waitTime = 0; this.notice = ''; this.noticeT = 0; this.scroll = 0;
    this.order = [GA.LeadPunch, GA.RearPunch, GA.LeadKick, GA.RearKick, GA.Block, GA.HookMod, GA.UpperMod, GA.BodyMod, GA.Clinch, GA.Takedown, GA.Escape, GA.Mash, GA.SwitchStance, GA.CameraToggle];
  }
  get pausesMatch() { return this.fromPause; }
  get rows() { return this.order.length + 2; }
  get visibleRows() { return 11; }
  note(s) { this.notice = s; this.noticeT = 3.5; }
  update(g, dt) {
    const b = g.settings.bindings;
    this.noticeT -= dt;
    if (this.waiting) {
      this.waitTime -= dt;
      if (this.waitTime <= 0) { this.waiting = false; this.note('Cancelled'); return; }
      const a = this.order[this.sel], hit = g.input.anyButtonPressed();
      if (hit) {
        this.waiting = false;
        if (hit.button === Pad.Start) { this.note(g.btn(Pad.Start) + ' is reserved for pause - cancelled'); return; }
        const sw = b.assign(a, hit.button);
        this.note(GANames[a] + ' = ' + g.btn(hit.button) + (sw ? '   (swapped with ' + sw + ')' : ''));
        g.settings.save();
      }
      return;
    }
    const mi = g.input.menu, R = this.rows;
    if (mi.up) { this.sel = wrapI(this.sel - 1, R); g.uiSound(); }
    if (mi.down) { this.sel = wrapI(this.sel + 1, R); g.uiSound(); }
    const V = this.visibleRows;
    if (this.sel < this.scroll) this.scroll = this.sel;
    if (this.sel >= this.scroll + V) this.scroll = this.sel - V + 1;
    if (mi.confirm) {
      g.uiSound();
      if (this.sel === this.order.length) { b.setDefaults(); g.settings.save(); this.note('All bindings reset to defaults'); }
      else if (this.sel === this.order.length + 1) { g.settings.save(); g.pop(); return; }
      else { this.waiting = true; this.waitTime = 6; g.input.consumeLatches(); }
      return;
    }
    if (mi.alt && this.sel < this.order.length) { const a = this.order[this.sel]; b.pad[a] = Pad.None; this.note('Cleared ' + GANames[a]); g.settings.save(); }
    if (mi.back) { g.settings.save(); g.pop(); }
  }
  draw(g, ui) {
    if (this.fromPause) ui.screenRect(new Col(0, 0, 0, 0.5));
    ui.screenRect(new Col(0.01, 0.012, 0.02, 0.86));
    UiUtil.header(ui, 'CONTROLS', 'Pick an action, press ' + g.btn(Pad.A) + ', then press the new button on your controller.');
    const b = g.settings.bindings, x0 = ui.L + 10, w = Math.min(980, ui.R - x0), xc = x0 + w * 0.62, y0 = 146, rowH = 37;
    ui.text('ACTION', x0, y0, 17, Col.Accent);
    ui.text('CONTROLLER', xc, y0, 17, Col.Accent);
    const blink = 0.5 + 0.5 * Math.sin(g.time * 10);
    for (let i = 0; i < this.visibleRows && i + this.scroll < this.rows; i++) {
      const r = i + this.scroll, y = 172 + i * rowH, s = r === this.sel;
      if (s) ui.rect(x0 - 14, y - 3, w + 14, rowH - 3, Col.Accent.withA(0.12));
      if (r >= this.order.length) { ui.text(r === this.order.length ? 'RESET ALL TO DEFAULTS' : 'BACK', x0, y + 4, 22, s ? Col.White : Col.Dim); continue; }
      const a = this.order[r];
      ui.textFit(GANames[a], x0, y + 4, 22, s ? Col.White : new Col(0.82, 0.84, 0.88), 0, xc - x0 - 30);
      const wc = this.waiting && s;
      const bg = wc ? Col.Accent.withA(0.25 + 0.25 * blink) : (s ? new Col(1, 1, 1, 0.12) : new Col(1, 1, 1, 0.04));
      const cw = x0 + w - xc;
      ui.rect(xc - 10, y - 2, cw, rowH - 5, bg);
      if (s) ui.border(xc - 10, y - 2, cw, rowH - 5, 2, Col.Accent);
      ui.textFit(wc ? 'PRESS A BUTTON...' : (b.pad[a] >= 0 ? g.btn(b.pad[a]) : '-'), xc, y + 5, 21, Col.White, 0, cw - 20);
    }
    const ny = 172 + this.visibleRows * rowH + 6;
    if (this.noticeT > 0) ui.textFit(this.notice, x0, ny, 19, Col.Accent.withA(Math.min(1, this.noticeT)), 0, w);
    else ui.textFit('Sticks: left = move, right = head movement (swap them in Settings). Mash may share a button with a strike.', x0, ny, 16, Col.Dim, 0, w);
    UiUtil.footer(ui, this.waiting ? 'Waiting for a button... (6 s timeout, ' + g.btn(Pad.Start) + ' cancels)' : 'Up/Down: action    ' + g.btn(Pad.A) + ': rebind    ' + g.btn(Pad.X) + '/' + g.btn(Pad.Y) + ': clear    ' + g.btn(Pad.B) + ': back');
  }
}

// ============================================================ MOVE LIST
function movesList(g, ui, x, y, w, h) {
  const n = a => g.bindName(a), s = g.settings;
  ui.rect(x, y, w, h, Col.Panel);
  ui.text('MOVE LIST', x + 20, y + 14, 26, Col.Accent);
  const lines = [
    'Move: ' + (s.swapSticks ? 'Right stick' : 'Left stick') + '     Head movement: ' + (s.swapSticks ? 'Left stick' : 'Right stick'),
    'Jab / Cross: ' + n(GA.LeadPunch) + ' / ' + n(GA.RearPunch),
    'Hooks: hold ' + n(GA.HookMod) + ' + punch     Uppercuts: hold ' + n(GA.UpperMod) + ' + punch',
    'Overhand: ' + n(GA.HookMod) + ' + ' + n(GA.UpperMod) + ' + ' + n(GA.RearPunch),
    'Body shots: hold ' + n(GA.BodyMod) + ' + any strike',
    'Leg kick: ' + n(GA.LeadKick) + ' / ' + n(GA.RearKick),
    'Body kick: ' + n(GA.BodyMod) + ' + kick    Head kick: ' + n(GA.HookMod) + ' + kick',
    'Teep (push kick): ' + n(GA.UpperMod) + ' + kick',
    'Block: hold ' + n(GA.Block) + '   Low block / catch kick: ' + n(GA.Block) + ' + ' + n(GA.BodyMod),
    'Check leg kick: ' + n(GA.Block) + ' + ' + n(GA.LeadKick),
    'Clinch: ' + n(GA.Clinch) + ' (close)     Takedown: ' + n(GA.Takedown),
    'In clinch: kicks = knees, ' + n(GA.Escape) + ' = break, ' + n(GA.Clinch) + ' = pummel, ' + n(GA.Takedown) + ' = trip',
    'Ground top: punches, ' + n(GA.Clinch) + ' = pass to mount, ' + n(GA.Takedown) + ' = choke (mount)',
    'Ground bottom: ' + n(GA.Escape) + ' = get up, ' + n(GA.Clinch) + ' = sweep, ' + n(GA.Takedown) + ' = submission',
    'Downed opponent: ' + n(GA.Clinch) + ' to pounce',
    'POWER STRUGGLES: mash ' + n(GA.Mash) + ' to win!',
    'Switch stance: ' + n(GA.SwitchStance) + '    Camera: ' + n(GA.CameraToggle) + '    Pause: ' + g.btn(Pad.Start),
    'STAMINA: each move burns 1 of your fight max (' + FighterStyle.BaseFightStamina + ' + cardio), 5 under half',
    '    6th+ same strike in a row: +1, +2...  Mash presses: 1 each.  0 = GAS OUT',
    'GUARD: holding block drains 1/s, each blocked hit 1; empty = guard broken',
    'INJURIES: 3 strikes on a leg or the body at 0 health = TKO, on the head = KO'
  ];
  const dy = Math.min(28, (h - 60) / lines.length), size = Math.min(18, dy * 0.68);
  let yy = y + 54;
  for (const l of lines) {
    const hi = l.startsWith('POWER') || l.startsWith('STAMINA') || l.startsWith('GUARD') || l.startsWith('    6th') || l.startsWith('INJURIES');
    ui.textFit(l, x + 20, yy, size, hi ? Col.Accent : new Col(0.88, 0.9, 0.93), 0, w - 40);
    yy += dy;
  }
}

class MoveListScreen extends Screen {
  update(g, dt) { if (g.input.menu.back || g.input.menu.confirm) g.pop(); }
  draw(g, ui) {
    ui.screenRect(new Col(0.01, 0.012, 0.02, 0.8));
    const w = Math.min(980, ui.R - ui.L), x = (ui.VW - w) / 2;
    movesList(g, ui, x, 24, w, ui.B - 24 - 52);
    UiUtil.footer(ui, g.btn(Pad.B) + ': back');
  }
}

// ============================================================ PAUSE
class PauseScreen extends Screen {
  constructor(g, reason) {
    super();
    this.reason = reason || '';
    const m = this.menu = new MenuList();
    m.y = 150; m.rowH = 46; m.size = 28; m.w = 420;
    m.add('RESUME', () => g.pop());
    m.add('SETTINGS', () => g.push(new SettingsScreen(g, true)));
    m.add('CONTROLS', () => g.push(new ControlsScreen(g, true)));
    m.add('RESTART FIGHT', () => { g.pop(); g.startFight(g.lastMode); });
    m.add('QUIT TO MAIN MENU', () => g.toTitle());
    m.visible = m.items.length;
    if (g.input) g.input.stopRumble();
  }
  get pausesMatch() { return true; }
  update(g, dt) {
    this.menu.x = g.ui.L + 16;
    this.menu.update(g);
    if (g.input.menu.back || g.input.menu.pause) g.pop();
  }
  draw(g, ui) {
    ui.screenRect(new Col(0, 0, 0, 0.45));
    UiUtil.backdrop(ui, ui.L + 480);
    UiUtil.header(ui, 'PAUSED', this.reason || null);
    this.menu.draw(ui, g.time);
    const x = Math.max(ui.L + 500, ui.VW * 0.4), w = ui.R - x;
    if (w > 380) movesList(g, ui, x, 20, w, ui.B - 40);
  }
}

// ============================================================ FIGHT (HUD, round breaks, results)
class FightScreen extends Screen {
  constructor() { super(); this.results = new MenuList(); this.resultsBuilt = false; this.camNotice = 0; this.camText = ''; }
  update(g, dt) {
    const m = g.match;
    if (!m) return;
    this.camNotice -= dt;
    if (g.input.menu.pause && m.phase !== MatchPhase.Results) { g.push(new PauseScreen(g)); return; }
    for (let i = 0; i < 2; i++)
      if (m.human[i] && m.F[i].in.cameraToggle) {
        m.F[i].in.cameraToggle = false;
        if (!m.versus) { g.settings.cameraMode = (g.settings.cameraMode + 1) % 3; this.camText = Settings.cameraNames[g.settings.cameraMode]; this.camNotice = 1.6; }
      }
    if (m.spectate) {
      // watching AI vs AI: the camera button cycles the camera, switch stance swaps which fighter it follows
      const b = g.settings.bindings;
      if (g.input.actionPressed(GA.CameraToggle, b)) { g.settings.cameraMode = (g.settings.cameraMode + 1) % 3; this.camText = Settings.cameraNames[g.settings.cameraMode]; this.camNotice = 1.6; }
      if (g.input.actionPressed(GA.SwitchStance, b)) { m.spectateFocus = 1 - m.spectateFocus; this.camText = 'following ' + m.F[m.spectateFocus].name; this.camNotice = 1.6; }
    }
    if (m.phase === MatchPhase.Between) {
      if ((g.input.menu.confirm && m.phaseTime > 1.0) || m.phaseTime > (m.spectate ? 7 : 14)) m.nextRound();
    }
    if (m.phase === MatchPhase.Replay && (g.input.menu.confirm || g.input.menu.back)) m.skipReplay();
    if (m.phase === MatchPhase.Results) {
      if (!this.resultsBuilt) {
        this.resultsBuilt = true;
        const r = this.results;
        r.items = []; r.w = 330; r.rowH = 40; r.size = 25;
        r.add('REMATCH', () => g.startFight(g.lastMode));
        r.add('CHANGE SETUP', () => { g.toTitle(); g.push(new SetupScreen(g, g.lastMode)); });
        r.add('MAIN MENU', () => g.toTitle());
        r.visible = 3;
        g.input.stopRumble();
      }
      if (m.phaseTime > 1.0) this.results.update(g);
    }
  }

  draw(g, ui) {
    const m = g.match, s = g.settings;
    if (!m) return;
    switch (m.phase) {
      case MatchPhase.Between: this.drawBetween(g, ui, m); return;
      case MatchPhase.Results: this.drawResults(g, ui, m); return;
      case MatchPhase.Replay:
        ui.rect(0, 0, ui.VW, 62, new Col(0, 0, 0, 0.8));
        ui.rect(0, ui.VH - 62, ui.VW, 62, new Col(0, 0, 0, 0.8));
        ui.text('REPLAY', ui.L, 12, 38, Col.Accent, 0, true);
        ui.textFit(m.methodDetail, ui.R, 18, 26, Col.White, 2, ui.R - ui.L - 260);
        ui.text(g.btn(Pad.A) + ': skip', ui.R, ui.VH - 42, 19, Col.Dim, 2);
        return;
    }
    if (s.hud < 2) this.drawBars(g, ui, m, s.hud === 1);
    this.drawStruggle(g, ui, m);
    this.drawNotices(g, ui, m);
    if (m.phase === MatchPhase.Intro) {
      const t = m.phaseTime, txt = t < 2.2 ? 'ROUND ' + m.round : 'FIGHT!';
      const a = Math.min(1, t * 3) * (t < 3.2 ? 1 : 0);
      ui.textShadow(txt, ui.VW / 2, 250, 100, Col.White.withA(a), 1, true);
      if (t < 2.2) ui.textFit(m.F[0].name + '  vs  ' + m.F[1].name, ui.VW / 2, 368, 28, Col.Dim.withA(a), 1, ui.R - ui.L);
    }
    if (m.spectate) {
      ui.text('AI VS AI', ui.VW / 2, 104, 21, Col.Accent, 1);
      if (s.hints && m.phase === MatchPhase.Fighting) {
        const h = g.bindName(GA.CameraToggle) + ': camera     ' + g.bindName(GA.SwitchStance) + ': follow the other fighter (now ' + m.F[m.spectateFocus].name + ')     ' + g.btn(Pad.Start) + ': pause';
        ui.rect(0, ui.B - 36, ui.VW, 36, new Col(0, 0, 0, 0.45));
        ui.textFit(h, ui.VW / 2, ui.B - 27, 17, new Col(0.85, 0.87, 0.9, 0.9), 1, ui.R - ui.L);
      }
    } else if (s.hints && m.phase === MatchPhase.Fighting && !m.versus) this.drawHints(g, ui, m);
    if (this.camNotice > 0) ui.text('CAMERA: ' + this.camText.toUpperCase(), ui.R, ui.B - 84, 21, Col.Accent.withA(Math.min(1, this.camNotice)), 2);
    if (m.training) {
      ui.text('TRAINING', ui.VW / 2, 100, 24, Col.Accent, 1);
      ui.textFit('Last strike: ' + m.lastStrikeName + '   impulse ' + m.lastImpulse.toFixed(1) + ' N*s   peak shock ' + m.debugMaxShock.toFixed(2), ui.VW / 2, 128, 16, Col.Dim, 1, ui.R - ui.L);
    }
  }

  drawBars(g, ui, m, minimal) {
    const w = Math.min(500, (ui.R - ui.L - 190) / 2);
    for (let side = 0; side < 2; side++) {
      const f = m.F[side], x = side === 0 ? ui.L : ui.R - w, y = 12, ph = minimal ? 58 : 114;
      const fc = Col.fromVec(f.style.gloveRGB).mul(1.2);
      ui.rect(x, y, w, ph, new Col(0.02, 0.02, 0.03, 0.75));
      ui.rect(side === 0 ? x : x + w - 6, y, 6, ph, fc);
      const al = side === 0 ? 0 : 2, tx = side === 0 ? x + 18 : x + w - 18;
      const ns = ui.fit(f.name, 24, w * 0.5, false);
      ui.text(f.name, tx, y + 5, ns, Col.White, al);
      if (!minimal) {
        const nw = ui.measure(f.name, ns, false);
        const sub = (f.leadSign > 0 ? 'ORTHODOX' : 'SOUTHPAW') + ' - ' + FighterStyle.guardName(f.style.guard) + ' - ' + FighterStyle.workoutName(f.style.workout) + (m.human[side] || m.versus ? '' : '  (CPU)');
        ui.textFit(sub, side === 0 ? tx + nw + 12 : tx - nw - 12, y + 11, 13, Col.Dim, al, w - nw - 50);
      }
      this.drawMeters(g, ui, f, x + 18, y + (minimal ? 33 : 36), w - 36, side === 1, minimal);
      if (!minimal) {
        const labels = ['HEAD', 'BODY', 'L.LEG', 'R.LEG'], hp = [f.headHP, f.bodyHP, f.legHPL, f.legHPR], inj = [3, 2, 0, 1];
        const gap = 8, bw = (w - 36 - gap * 3) / 4;
        for (let i = 0; i < 4; i++) {
          const bx = side === 0 ? x + 18 + i * (bw + gap) : x + w - 18 - bw - i * (bw + gap), by = y + 84;
          ui.rect(bx, by, bw, 22, new Col(0, 0, 0, 0.5));
          ui.rect(bx, by, bw * MU.clamp01(hp[i] / 100), 22, UiUtil.hpColor(hp[i]).withA(0.85));
          if (hp[i] <= 0) {
            // out of health: strikes here count toward the stoppage (3 = KO for the head, TKO otherwise)
            const n = f.stats.injuryHits[inj[i]], pl = 0.5 + 0.5 * Math.sin(g.time * 7);
            ui.rect(bx, by, bw, 22, new Col(0.55, 0.05, 0.04, 0.55 + 0.3 * pl * Math.min(1, n)));
            ui.text(labels[i] + '  ' + n + '/' + Match.InjuryHitsToStop, bx + bw / 2, by + 4, 14, new Col(1, 0.85, 0.8), 1);
          } else ui.text(labels[i], bx + bw / 2, by + 4, 14, Col.Black.withA(0.85), 1);
        }
      }
      let uy = y + ph + 6;
      if (f.rocked && f.conscious) {
        const bl = 0.5 + 0.5 * Math.sin(g.time * 12);
        ui.text('ROCKED', side === 0 ? x : x + w, uy, 22, new Col(1, 0.2, 0.15, bl), al);
        uy += 27;
      }
      // repeated-strike warning: past the free 5 identical strikes in a row each one costs extra
      if (f.sameStreak >= FX.RepeatFree && f.lastStrikeDef && f.time - f.lastStrikeTime < 4) {
        const wc = Col.lerp(new Col(1, 0.85, 0.2), new Col(1, 0.25, 0.15), MU.clamp01((f.sameStreak - FX.RepeatFree) / 3));
        const txt = f.lastStrikeDef.name.toUpperCase() + ' x' + f.sameStreak + '  -  NEXT SAME STRIKE +' + (f.sameStreak + 1 - FX.RepeatFree) + ' STAMINA';
        ui.textShadow(txt, side === 0 ? x : x + w, uy, ui.fit(txt, 16, w, false), wc, al);
      }
    }
    // clock
    const cx = ui.VW / 2;
    ui.rect(cx - 78, 12, 156, 80, new Col(0.02, 0.02, 0.03, 0.85));
    ui.rect(cx - 78, 89, 156, 3, Col.Accent);
    if (m.training || m.demo) ui.text('--:--', cx, 32, 40, Col.White, 1, true);
    else {
      ui.text('ROUND ' + m.round + ' / ' + m.rounds, cx, 18, 15, Col.Dim, 1);
      ui.text(UiUtil.clock(m.roundTime), cx, 37, 44, m.roundTime < 10 ? Col.Accent : Col.White, 1, true);
    }
  }

  static seg(ui, x, w, rtl, a, b, y, h, c) {
    a = MU.clamp01(a); b = MU.clamp01(b);
    if (b <= a) return;
    ui.rect(rtl ? x + w - b * w : x + a * w, y, (b - a) * w, h, c);
  }

  // stamina bar (fill, burned fight max, x5 line) and guard pips
  drawMeters(g, ui, f, x, y, w, rtl, minimal) {
    const t = g.time, al = rtl ? 2 : 0, ar = rtl ? 0 : 2, xl = rtl ? x + w : x, xr = rtl ? x : x + w;
    const full = Math.max(1, f.startMax), tired = f.staminaFrac < 0.5, lowTank = f.maxStamina < full * 0.2;
    const pulse = 0.55 + 0.45 * Math.sin(t * 9);
    const by = minimal ? y : y + 17, bh = minimal ? 7 : 9;
    if (!minimal) {
      ui.text('STAMINA', xl, y, 13, Col.Dim, al);
      const lw = ui.measure('STAMINA ', 13, false);
      ui.text(String(Math.ceil(f.stamina)), rtl ? xl - lw : xl + lw, y - 1, 15, Col.White, al);
      if (tired) {
        const vw = lw + ui.measure('0000 ', 15, false);
        ui.text('x5 MOVE COST', rtl ? xl - vw : xl + vw, y, 13, new Col(1, 0.6, 0.15, 0.65 + 0.35 * pulse), al);
      }
      const mx = 'MAX ' + Math.ceil(f.maxStamina) + ' / ' + Math.round(full);
      ui.text(mx, xr, y - 1, 15, lowTank ? new Col(1, 0.25, 0.2, pulse) : new Col(0.92, 0.92, 0.95), ar);
      if (f.moveCostFlash > 0 && f.lastMoveCost > 1.5) {
        const mw = ui.measure(mx + '  ', 15, false);
        ui.text('-' + (Math.round(f.lastMoveCost * 10) / 10), rtl ? xr + mw : xr - mw, y - 1, 15, new Col(1, 0.35, 0.15, f.moveCostFlash), ar);
      }
    }
    // bar: whole width = this fighter's starting fight max
    ui.rect(x, by, w, bh, new Col(1, 1, 1, 0.07));
    FightScreen.seg(ui, x, w, rtl, f.maxStamina / full, 1, by, bh, new Col(0.40, 0.05, 0.04, 0.92));   // burned for good
    const fill = lowTank ? new Col(1, 0.2, 0.15, 0.6 + 0.4 * pulse) : (tired ? new Col(1, 0.55, 0.12) : new Col(0.3, 0.75, 1));
    FightScreen.seg(ui, x, w, rtl, 0, f.stamina / full, by, bh, fill);
    const half = (f.maxStamina * 0.5) / full;   // the x5 line
    ui.rect((rtl ? x + w - half * w : x + half * w) - 1, by - 3, 2, bh + 6, new Col(1, 1, 1, 0.75));
    // guard pips
    const gy = minimal ? y + 13 : y + 33, gh = minimal ? 6 : 8, lab = minimal ? 0 : 64;
    const gl = f.guardBroken ? new Col(1, 0.25, 0.18, pulse) : (f.blocking ? Col.Accent : Col.Dim);
    if (!minimal) ui.text(f.guardBroken ? 'BROKEN' : 'GUARD', xl, gy - 3, 13, gl, al);
    const n = FX.GuardMax, gap = 3, pw = (w - lab - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const px = rtl ? x + w - lab - (i + 1) * pw - i * gap : x + lab + i * (pw + gap);
      ui.rect(px, gy, pw, gh, f.guardBroken ? new Col(0.5, 0.06, 0.05, 0.5 + 0.3 * pulse) : new Col(1, 1, 1, 0.08));
      const k = MU.clamp01(f.guard - i);
      if (k <= 0) continue;
      const pc = f.guardBroken ? new Col(1, 0.35, 0.25) : (f.guard <= 3 ? new Col(1, 0.72, 0.2) : new Col(0.85, 0.92, 0.98));
      ui.rect(rtl ? px + pw * (1 - k) : px, gy, pw * k, gh, pc);
    }
  }

  drawStruggle(g, ui, m) {
    const s = m.grapple.cur;
    if (!s || s.done) return;
    const cx = ui.VW / 2, w = Math.min(640, ui.R - ui.L - 120);
    let y = ui.B - 128;
    ui.rectGrad(cx - w / 2 - 24, y - 60, w + 48, 190, new Col(0, 0, 0, 0), new Col(0, 0, 0, 0.72));
    ui.textShadow(s.title, cx, y - 50, 36, Col.White, 1, true);
    let ca = Col.fromVec(s.att.style.gloveRGB).mul(1.3), cd = Col.fromVec(s.def.style.gloveRGB).mul(1.3);
    if (Math.abs(ca.r - cd.r) + Math.abs(ca.g - cd.g) + Math.abs(ca.b - cd.b) < 0.3) { ca = Col.Accent; cd = Col.Accent2; }
    ui.rect(cx - w / 2, y, w, 22, new Col(1, 1, 1, 0.12));
    const v = s.value, mx = cx + v * w / 2;
    if (v > 0) ui.rect(cx, y, mx - cx, 22, ca); else ui.rect(mx, y, cx - mx, 22, cd);
    ui.rect(cx - 2, y - 4, 4, 30, Col.White.withA(0.6));
    ui.rect(mx - 4, y - 6, 8, 34, Col.White);
    ui.textFit(s.att.name + ': ' + s.attLabel, cx + w / 2, y + 28, 17, Col.lerp(ca, Col.White, 0.35), 2, w / 2 - 10);
    ui.textFit(s.def.name + ': ' + s.defLabel, cx - w / 2, y + 28, 17, Col.lerp(cd, Col.White, 0.35), 0, w / 2 - 10);
    ui.rect(cx - w / 2, y + 52, w * (1 - s.time / s.duration), 3, Col.White.withA(0.5));
    y -= 10;
    // prompt for humans
    for (let i = 0; i < 2; i++) {
      if (!m.human[i]) continue;
      const f = m.F[i];
      if (f !== s.att && f !== s.def) continue;
      const pulse = f === s.att ? s.attPulse : s.defPulse, sz = 40 + pulse * 10;
      const px = m.versus ? (f === s.att ? cx + w / 2 - 120 : cx - w / 2 + 120) : cx;
      ui.textShadow('MASH ' + g.bindName(GA.Mash) + '!', px, y + 70 - pulse * 4, sz, Col.lerp(Col.White, Col.Accent, pulse), 1, true);
    }
  }

  drawNotices(g, ui, m) {
    let yb = 196;
    const struggling = m.grapple.cur && !m.grapple.cur.done, smallY = struggling ? ui.B - 226 : ui.B - 104;
    for (let i = m.notices.length - 1; i >= 0; i--) {
      const n = m.notices[i];
      const a = n.time < 0.12 ? n.time / 0.12 : (n.time > 1.8 ? Math.max(0, 1 - (n.time - 1.8) / 0.6) : 1);
      const pop = 1 + Math.max(0, 0.25 - n.time) * 1.6;
      let c = n.side < 0 ? Col.White : Col.fromVec(m.F[n.side].style.gloveRGB).mul(1.25);
      if (c.r + c.g + c.b < 0.5) c = Col.White;
      if (n.priority >= 2) { ui.textShadow(n.text, ui.VW / 2, yb, ui.fit(n.text, 80 * pop, ui.R - ui.L, true), Col.White.withA(a), 1, true); yb += 92; }
      else if (n.priority === 1) { ui.textShadow(n.text, ui.VW / 2, yb, ui.fit(n.text, 46 * pop, ui.R - ui.L, true), Col.lerp(Col.White, c, 0.5).withA(a), 1, true); yb += 56; }
      else ui.textShadow(n.text, ui.VW / 2, smallY - (m.notices.length - 1 - i) * 26, 21, Col.White.withA(a * 0.9), 1);
    }
  }

  drawHints(g, ui, m) {
    const f = m.F[m.playerIndex], n = a => g.bindName(a), gr = m.grapple;
    if (gr.cur && !gr.cur.done) return;
    let h;
    if (gr.phase === GPhase.Clinch)
      h = n(GA.LeadKick) + '/' + n(GA.RearKick) + ' knees (' + n(GA.HookMod) + ' = to head)   ' + n(GA.LeadPunch) + '/' + n(GA.RearPunch) + ' short punches   ' + (gr.att === f ? n(GA.Takedown) + ' trip   ' + n(GA.Escape) + ' release' : n(GA.Escape) + ' break   ' + n(GA.Clinch) + ' pummel');
    else if (gr.onGround && gr.att === f)
      h = n(GA.LeadPunch) + '/' + n(GA.RearPunch) + ' ground strikes   ' + (gr.pos === GroundPos.Guard ? n(GA.Clinch) + ' pass to mount   ' : n(GA.Takedown) + ' arm-triangle   ') + n(GA.Escape) + ' stand up';
    else if (gr.onGround)
      h = n(GA.Block) + ' cover up   ' + n(GA.Escape) + ' get up   ' + n(GA.Clinch) + ' sweep   ' + (gr.pos === GroundPos.Guard ? n(GA.Takedown) + ' submission' : '');
    else if (f.opp.state === FState.Down)
      h = 'Opponent is down!  ' + n(GA.Clinch) + ' pounce for ground and pound';
    else
      h = n(GA.LeadPunch) + ' jab  ' + n(GA.RearPunch) + ' cross  ' + n(GA.LeadKick) + '/' + n(GA.RearKick) + ' kicks   hold ' + n(GA.HookMod) + ' hook  ' + n(GA.UpperMod) + ' upper  ' + n(GA.BodyMod) + ' body   ' + n(GA.Block) + ' block   ' + n(GA.Clinch) + ' clinch  ' + n(GA.Takedown) + ' takedown';
    ui.rect(0, ui.B - 36, ui.VW, 36, new Col(0, 0, 0, 0.45));
    ui.textFit(h, ui.VW / 2, ui.B - 27, 17, new Col(0.85, 0.87, 0.9, 0.9), 1, ui.R - ui.L);
  }

  statsTable(ui, m, y, dy) {
    const a = m.F[0].stats, b = m.F[1].stats, fa = m.F[0], fb = m.F[1], cx = ui.VW / 2, off = Math.min(250, ui.VW * 0.17);
    const row = (label, va, vb) => { ui.text(va, cx - off, y, 23, Col.White, 2); ui.text(label, cx, y + 4, 16, Col.Dim, 1); ui.text(vb, cx + off, y, 23, Col.White, 0); y += dy; };
    ui.textFit(fa.name, cx - off, y, 28, Col.fromVec(fa.style.gloveRGB).mul(1.3), 2, off + ui.VW / 2 - ui.L - 40);
    ui.textFit(fb.name, cx + off, y, 28, Col.fromVec(fb.style.gloveRGB).mul(1.3), 0, off + ui.VW / 2 - ui.L - 40);
    y += dy + 8;
    row('SIGNIFICANT STRIKES', a.significant + '', b.significant + '');
    row('TOTAL LANDED / THROWN', a.landed + ' / ' + a.thrown, b.landed + ' / ' + b.thrown);
    row('HEAD / BODY / LEGS', a.head + ' / ' + a.bodyShots + ' / ' + a.legs, b.head + ' / ' + b.bodyShots + ' / ' + b.legs);
    row('KNOCKDOWNS', a.knockdowns + '', b.knockdowns + '');
    row('TAKEDOWNS', a.takedowns + ' / ' + a.tdAttempts, b.takedowns + ' / ' + b.tdAttempts);
    row('CONTROL TIME', UiUtil.clock(a.control), UiUtil.clock(b.control));
    row('BLOCKED / GUARD BREAKS', a.blocked + ' / ' + a.guardBreaks, b.blocked + ' / ' + b.guardBreaks);
    row('MOVES / MASH PRESSES', a.moves + ' / ' + a.mashPresses, b.moves + ' / ' + b.mashPresses);
    row('STAMINA MAX LEFT', Math.ceil(fa.maxStamina) + ' / ' + Math.round(fa.startMax), Math.ceil(fb.maxStamina) + ' / ' + Math.round(fb.startMax));
    return y;
  }

  drawBetween(g, ui, m) {
    ui.screenRect(new Col(0, 0, 0, 0.6));
    ui.textShadow('END OF ROUND ' + m.round, ui.VW / 2, 40, 68, Col.White, 1, true);
    const y = this.statsTable(ui, m, 140, 32);
    ui.textFit('Corner: some damage heals, stamina and guard refill - but only up to what is left of the fight max', ui.VW / 2, y + 8, 17, Col.Dim, 1, ui.R - ui.L);
    const bl = 0.6 + 0.4 * Math.sin(g.time * 4);
    ui.textFit(m.spectate ? 'Next round starts automatically (' + g.btn(Pad.A) + ' to skip)' : 'Press ' + g.btn(Pad.A) + ' to start ROUND ' + (m.round + 1), ui.VW / 2, y + 50, 28, Col.Accent.withA(bl), 1, ui.R - ui.L);
  }

  drawResults(g, ui, m) {
    ui.screenRect(new Col(0, 0, 0, 0.62));
    const a = Math.min(1, m.phaseTime * 2), cx = ui.VW / 2;
    if (m.winner) {
      ui.text('WINNER', cx, 18, 24, Col.Accent.withA(a), 1);
      ui.textShadow(m.winner.name, cx, 42, ui.fit(m.winner.name, 80, ui.R - ui.L, true), Col.White.withA(a), 1, true);
    } else ui.textShadow('DRAW', cx, 42, 80, Col.White.withA(a), 1, true);
    const how = m.method === WinMethod.Decision || m.method === WinMethod.Draw ? m.decisionText : m.methodDetail;
    ui.textFit(how, cx, 134, 28, Col.White.withA(a), 1, ui.R - ui.L);
    ui.text('Round ' + m.endRound + '  -  ' + UiUtil.clock(m.endClock), cx, 168, 19, Col.Dim.withA(a), 1);
    let ty = 200;
    if (m.method === WinMethod.Decision || m.method === WinMethod.Draw) {
      for (let j = 0; j < 3; j++) ui.text('Judge ' + (j + 1) + ':  ' + m.judgeTotals[j * 2] + ' - ' + m.judgeTotals[j * 2 + 1], cx - 220 + j * 220, 196, 18, Col.White.withA(a), 1);
      ty = 228;
    }
    const narrow = ui.VW < 1450, r = this.results;
    this.statsTable(ui, m, ty, narrow ? 27 : 31);
    if (narrow) { r.x = ui.L + 16; r.y = ui.B - 3 * r.rowH - 6; }
    else { r.x = ui.L + 16; r.y = Math.max(ty + 60, ui.B - 3 * r.rowH - 40); }
    r.draw(ui, g.time);
  }
}
