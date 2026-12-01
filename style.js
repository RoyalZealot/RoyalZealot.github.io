'use strict';
// KINETIC CAGE mobile - fighter styles, settings (saved in localStorage), controller bindings
// (port of Settings.cs and the binding parts of Input.cs). The phone version is controller-only.

const GuardType = { Standard: 0, PhillyShell: 1, Peekaboo: 2, LongGuard: 3 };
const FootworkType = { PlantedOrthodox: 0, PlantedSouthpaw: 1, MovingOrthodox: 2, MovingSouthpaw: 3 };
const FightBase = { AllRounder: 0, Boxer: 1, MuayThai: 2, Wrestler: 3, Jiujitsu: 4 };
const WorkoutType = { Weights: 0, Calisthenics: 1, Mixed: 2 };

class FighterStyle {
  constructor() {
    this.name = 'PLAYER'; this.guard = GuardType.Standard; this.footwork = FootworkType.MovingOrthodox;
    this.base = FightBase.AllRounder; this.workout = WorkoutType.Mixed;
    this.heightCm = 180; this.weightKg = 77; this.reachCm = 0;
    this.bodyColor = 0; this.gloveColor = 0; this.accentColor = 0;
  }
  get southpaw() { return this.footwork === FootworkType.PlantedSouthpaw || this.footwork === FootworkType.MovingSouthpaw; }
  get moving() { return this.footwork === FootworkType.MovingOrthodox || this.footwork === FootworkType.MovingSouthpaw; }
  get bodyRGB() { return FighterStyle.bodyPalette[MU.clamp(this.bodyColor, 0, 7)]; }
  get gloveRGB() { return FighterStyle.glovePalette[MU.clamp(this.gloveColor, 0, 5)]; }
  get accentRGB() { return FighterStyle.glovePalette[MU.clamp(this.accentColor, 0, 5)]; }
  clone() { const s = new FighterStyle(); Object.assign(s, this); return s; }

  // attributes ~1.0 = average
  get power() { let v = 1; if (this.base === FightBase.Boxer) v = 1.08; if (this.base === FightBase.MuayThai) v = 1.05; if (this.base === FightBase.Jiujitsu) v = 0.94; return v * (this.moving ? 0.95 : 1.08); }
  get kickPower() { let v = this.power; if (this.base === FightBase.MuayThai) v *= 1.12; if (this.base === FightBase.Boxer) v *= 0.9; return v; }
  get handSpeed() { return this.base === FightBase.Boxer ? 1.08 : (this.base === FightBase.Wrestler ? 0.95 : 1); }
  get wrestling() { return [1.0, 0.8, 0.9, 1.3, 1.05][this.base]; }
  get grappling() { return [1.0, 0.75, 0.85, 1.1, 1.35][this.base]; }
  get clinchSkill() { return [1.0, 0.85, 1.3, 1.15, 1.0][this.base]; }
  // cardio: martial-art base, and heavier fighters tire faster
  get cardio() { return [1.0, 1.06, 1.04, 1.12, 1.0][this.base] * (1 - (this.weightKg - 77) * 0.003); }
  // every fighter gets the base fight max; cardio above average adds extra on top (5 points per cardio %)
  get staminaBonus() { return Math.max(0, Math.round((this.cardio - 1) * 500)); }
  get fightStamina() { return FighterStyle.BaseFightStamina + this.staminaBonus; }
  get chin() { return 1 + (this.weightKg - 77) * 0.004; }
  get moveSpeed() { return (this.moving ? 1.15 : 0.88) * (1 - (this.weightKg - 77) * 0.003) * this.moveMult; }
  get balance() { return (this.moving ? 0.92 : 1.15) * (1 + (this.weightKg - 77) * 0.004); }
  // workout method: weights hit harder (and a little stronger in struggles), calisthenics burn the fight max
  // slower and move a little quicker, mixed gets half of each
  get damageMult() { return this.workout === WorkoutType.Weights ? 1.20 : (this.workout === WorkoutType.Mixed ? 1.10 : 1); }
  get struggleMult() { return this.workout === WorkoutType.Weights ? 1.10 : (this.workout === WorkoutType.Mixed ? 1.05 : 1); }
  get burnMult() { return this.workout === WorkoutType.Calisthenics ? 0.80 : (this.workout === WorkoutType.Mixed ? 0.90 : 1); }
  get moveMult() { return this.workout === WorkoutType.Calisthenics ? 1.08 : (this.workout === WorkoutType.Mixed ? 1.04 : 1); }
  get workoutEffect() { return ['+20% damage, +10% in struggles', '-20% fight max burn, +8% movement speed', '+10% damage, +5% struggles, -10% burn, +4% speed'][this.workout]; }

  static guardName(g) { return ['Standard', 'Philly Shell', 'Peekaboo', 'Long Guard'][g]; }
  static guardDesc(g) {
    return ['Both gloves up at the chin, elbows in. Balanced protection and offense.',
      'Lead hand low across the body, rear hand high, chin behind the shoulder. Rolls straight punches, fast counters, body exposed.',
      'Gloves high at the cheeks, elbows tight, crouched. Excellent face cover and fast head movement, shorter jab.',
      'Lead arm extended to frame and measure range, rear hand at the chin. Jams forward pressure, lead side open to hooks.'][g];
  }
  static footworkName(f) { return ['Planted Orthodox', 'Planted Southpaw', 'Moving Orthodox', 'Moving Southpaw'][f]; }
  static footworkDesc(f) {
    const sp = f === 1 || f === 3, mv = f === 2 || f === 3;
    return (sp ? 'Right foot forward (southpaw).' : 'Left foot forward (orthodox).') +
      (mv ? ' Bouncing on the balls of the feet: faster footwork and angles, slightly less power and stability.' : ' Flat-footed, wide base: heavier power and hard to knock down, slower to move.');
  }
  static baseName(b) { return ['All-Rounder', 'Boxer', 'Muay Thai', 'Wrestler', 'Jiu-Jitsu'][b]; }
  static workoutName(w) { return ['Weights', 'Calisthenics', 'Mixed'][w]; }
  static workoutDesc(w) {
    return ['Weight room strength: every strike that lands does 20% more damage to head, body and legs, and each press in a power struggle is 10% stronger.',
      'Bodyweight conditioning: your fight max burns 20% slower (moves, mash presses and penalties), so you gas out later, and you move 8% faster (footwork and head movement).',
      'Half of each: strikes do 10% more damage, struggle presses are 5% stronger, your fight max burns 10% slower and you move 4% faster.'][w];
  }
  clone() { return Object.assign(new FighterStyle(), this); }
  static defaultPlayer() { const s = new FighterStyle(); s.name = 'PLAYER'; s.guard = GuardType.Standard; s.footwork = FootworkType.MovingOrthodox; s.base = FightBase.AllRounder; s.bodyColor = 0; s.gloveColor = 1; s.accentColor = 1; return s; }
  static defaultCpu() { const s = new FighterStyle(); s.name = 'CPU'; s.guard = GuardType.Peekaboo; s.footwork = FootworkType.PlantedOrthodox; s.base = FightBase.Wrestler; s.heightCm = 177; s.weightKg = 79; s.bodyColor = 2; s.gloveColor = 2; s.accentColor = 2; return s; }
  static randomCpu() {
    const s = new FighterStyle();
    const names = ['VOLKOV', 'SANTOS', 'OKAFOR', 'KAITO', 'BRENNAN', 'MORALES', 'HALVORSEN', 'DIALLO', 'PETRAKIS', 'REYES'];
    s.name = names[MU.randInt(0, names.length)];
    s.guard = MU.randInt(0, 4); s.footwork = MU.randInt(0, 4); s.base = MU.randInt(0, 5); s.workout = MU.randInt(0, 3);
    s.heightCm = MU.randInt(172, 190); s.weightKg = MU.randInt(70, 90); s.reachCm = MU.randInt(-3, 7);
    s.bodyColor = MU.randInt(1, 8); s.gloveColor = MU.randInt(0, 6); s.accentColor = s.gloveColor;
    return s;
  }
}
FighterStyle.BaseFightStamina = 425;
FighterStyle.bodyPalette = [new V3(0.92, 0.92, 0.94), new V3(0.85, 0.12, 0.10), new V3(0.12, 0.35, 0.95), new V3(0.12, 0.12, 0.14),
  new V3(0.95, 0.65, 0.10), new V3(0.15, 0.75, 0.35), new V3(0.60, 0.25, 0.85), new V3(0.10, 0.80, 0.85)];
FighterStyle.bodyPaletteNames = ['Chalk', 'Crimson', 'Cobalt', 'Onyx', 'Amber', 'Jade', 'Violet', 'Cyan'];
FighterStyle.glovePalette = [new V3(0.08, 0.08, 0.09), new V3(0.75, 0.06, 0.05), new V3(0.06, 0.20, 0.75), new V3(0.92, 0.92, 0.92),
  new V3(0.95, 0.75, 0.15), new V3(0.10, 0.55, 0.20)];
FighterStyle.glovePaletteNames = ['Black', 'Red', 'Blue', 'White', 'Gold', 'Green'];

// ------------------------------------------------------------------ controller bindings
// standard gamepad layout (W3C "standard" mapping; the Android app reports the same indices)
const Pad = { None: -1, A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, Back: 8, Start: 9, LS: 10, RS: 11, DUp: 12, DDown: 13, DLeft: 14, DRight: 15 };
const PadNames = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'L3', 'R3', 'D-Pad Up', 'D-Pad Down', 'D-Pad Left', 'D-Pad Right'];
const PadShort = ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'VIEW', 'MENU', 'L3', 'R3', 'DPAD UP', 'DPAD DOWN', 'DPAD LEFT', 'DPAD RIGHT'];

const GA = { LeadPunch: 0, RearPunch: 1, LeadKick: 2, RearKick: 3, Block: 4, HookMod: 5, UpperMod: 6, BodyMod: 7, Clinch: 8, Takedown: 9, Escape: 10, Mash: 11, SwitchStance: 12, CameraToggle: 13, Count: 14 };
const GANames = ['Lead Punch (Jab)', 'Rear Punch (Cross)', 'Lead Kick', 'Rear Kick', 'Block (hold)', 'Hook / High Kick Modifier', 'Uppercut / Teep Modifier',
  'Body Shot Modifier', 'Clinch / Pass / Sweep', 'Takedown / Submission', 'Escape / Get Up / Break', 'Mash (Power Struggles)', 'Switch Stance', 'Toggle Camera'];

class Bindings {
  constructor() { this.pad = new Array(GA.Count); this.setDefaults(); }
  setDefaults() {
    const p = this.pad;
    p[GA.LeadPunch] = Pad.X; p[GA.RearPunch] = Pad.Y; p[GA.LeadKick] = Pad.A; p[GA.RearKick] = Pad.B;
    p[GA.Block] = Pad.RT; p[GA.HookMod] = Pad.LB; p[GA.UpperMod] = Pad.RB; p[GA.BodyMod] = Pad.LT;
    p[GA.Clinch] = Pad.DUp; p[GA.Takedown] = Pad.DDown; p[GA.Escape] = Pad.DRight; p[GA.Mash] = Pad.A;
    p[GA.SwitchStance] = Pad.DLeft; p[GA.CameraToggle] = Pad.Back;
  }
  // which actions may share a button with each other (different contexts)
  static context(a) { return a === GA.Mash ? 1 : (a === GA.CameraToggle ? 2 : 0); }
  static conflicts(a, b) { const ca = Bindings.context(a), cb = Bindings.context(b); return ca === 2 || cb === 2 || ca === cb; }
  // assign with conflict swap; returns the swapped action's name or null
  assign(a, button) {
    let swapped = null;
    const old = this.pad[a];
    for (let i = 0; i < GA.Count; i++) {
      if (i === a) continue;
      if (this.pad[i] === button && button !== Pad.None && Bindings.conflicts(a, i)) { this.pad[i] = old; swapped = GANames[i]; }
    }
    this.pad[a] = button;
    return swapped;
  }
  name(a) { const b = this.pad[a]; return b >= 0 ? PadShort[b] : '-'; }
}

// one fighter's input for one tick
class FighterInput {
  constructor() { this.clear(); }
  clear() {
    this.move = V2.ZERO; this.head = V2.ZERO;
    this.leadPunch = this.rearPunch = this.leadKick = this.rearKick = false;
    this.block = this.hookMod = this.upperMod = this.bodyMod = false;
    this.clinch = this.takedown = this.escape = this.switchStance = this.cameraToggle = false;
    this.mash = 0;
    this.moveIsWorld = false;
  }
}

// ------------------------------------------------------------------ settings
class Settings {
  constructor() {
    this.cameraMode = 0;      // 0 third person, 1 first person, 2 broadcast
    this.fov = 70; this.cameraShake = 2; this.fpStabilize = 55; this.vibration = 2; this.deadzonePct = 18;
    this.swapSticks = false; this.invertHeadY = false;
    this.rounds = 3; this.roundSeconds = 180; this.difficulty = 1; this.difficulty1 = 2;
    this.hud = 0; this.hints = true; this.replays = true; this.trails = true; this.mashDifficulty = 1;
    this.physicsQuality = 0;  // phones: 8 substeps by default
    this.graphics = 1;        // 0 low, 1 medium, 2 high (render scale, shadows, MSAA)
    this.fpsCap = 1;          // 0: 30 fps, 1: 60 fps, 2: whatever the screen does (90 / 120 Hz phones)
    this.showFps = false;
    this.masterVolume = 80; this.sfxVolume = 100; this.crowdVolume = 70;
    this.player = FighterStyle.defaultPlayer(); this.cpu = FighterStyle.defaultCpu();
    this.bindings = new Bindings();
  }
  get substeps() { return [8, 12, 16][this.physicsQuality]; }
  get vibrationScale() { return this.vibration * 0.34; }
  save() {
    if (Settings.readOnly) return;
    try {
      const o = {};
      for (const k of Object.keys(this)) if (k !== 'player' && k !== 'cpu' && k !== 'bindings') o[k] = this[k];
      o.player = Object.assign({}, this.player); o.cpu = Object.assign({}, this.cpu); o.pad = this.bindings.pad.slice();
      localStorage.setItem('kineticcage.settings', JSON.stringify(o));
    } catch (e) { /* storage unavailable: keep defaults */ }
  }
  load() {
    try {
      const txt = localStorage.getItem('kineticcage.settings');
      if (!txt) return;
      const o = JSON.parse(txt);
      for (const k of Object.keys(o)) if (k !== 'player' && k !== 'cpu' && k !== 'pad' && k in this && typeof this[k] === typeof o[k]) this[k] = o[k];
      if (o.player) Object.assign(this.player, o.player);
      if (o.cpu) Object.assign(this.cpu, o.cpu);
      if (Array.isArray(o.pad) && o.pad.length === GA.Count) this.bindings.pad = o.pad.slice();
    } catch (e) { /* corrupt settings: keep defaults */ }
  }
}
Settings.readOnly = false;
Settings.cameraNames = ['Third Person', 'First Person', 'Broadcast (Side)'];
Settings.difficultyNames = ['Rookie', 'Pro', 'Elite', 'Champion'];
Settings.levelNames = ['Off', 'Low', 'Medium', 'High'];
