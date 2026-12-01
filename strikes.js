'use strict';
// KINETIC CAGE mobile - strike definitions and trajectories (port of Strikes.cs).
// Strikes are not animations: they define muscle targets (limb path + hip/spine rotation); the physics decides
// whether the limb actually gets there and what it hits.

const StrikeType = { Straight: 0, Hook: 1, Uppercut: 2, Overhand: 3, Roundhouse: 4, Teep: 5, Knee: 6, Check: 7, GroundPunch: 8 };
const Zone = { Head: 0, Body: 1, Legs: 2 };

class StrikeDef {
  constructor() {
    this.name = ''; this.limb = 0; this.type = 0; this.zone = 0;
    this.wind = 0; this.ext = 0; this.rec = 0; this.stamina = 0; this.power = 0;
    this.chHip = 0; this.chTwist = 0; this.chLean = 0; this.chSide = 0; this.chDrop = 0; this.chLunge = 0;
    this.imHip = 0; this.imTwist = 0; this.imLean = 0; this.imSide = 0; this.imDrop = 0; this.imLunge = 0;
    this.reach = 0; this.pivot = 0;
  }
  get isKick() { return this.limb >= 2; }
  get isHand() { return this.limb < 2; }
  get isLead() { return this.limb === 0 || this.limb === 2; }
  get total() { return this.wind + this.ext + this.rec; }

  static get(limb, type, zone) {
    const key = limb * 100 + type * 10 + zone;
    let d = StrikeDef._cache.get(key);
    if (!d) { d = StrikeDef.build(limb, type, zone); StrikeDef._cache.set(key, d); }
    return d;
  }

  static build(limb, type, zone) {
    const D = MU.Deg, d = new StrikeDef();
    d.limb = limb; d.type = type; d.zone = zone;
    const lead = limb === 0 || limb === 2, body = zone === Zone.Body;
    switch (type) {
      case StrikeType.Straight:
        if (lead) {
          d.name = body ? 'Jab to the body' : 'Jab';
          d.wind = 0.035; d.ext = 0.10; d.rec = 0.13; d.stamina = 2.2; d.power = 0.62;
          d.chHip = 4 * D; d.imHip = -10 * D; d.imTwist = -14 * D; d.imLean = 5 * D; d.imLunge = 0.07; d.reach = 0.10;
        } else {
          d.name = body ? 'Cross to the body' : 'Cross';
          d.wind = 0.055; d.ext = 0.12; d.rec = 0.17; d.stamina = 4.2; d.power = 1.12;
          d.chHip = -6 * D; d.imHip = 38 * D; d.imTwist = 26 * D; d.imLean = 8 * D; d.imLunge = 0.10; d.reach = 0.13; d.pivot = 40 * D;
        }
        if (body) { d.wind += 0.04; d.chDrop = 0.06; d.imDrop = 0.16; d.imLean += 14 * D; d.power *= 0.95; }
        break;
      case StrikeType.Hook:
        if (lead) {
          d.name = body ? 'Lead hook to the body' : 'Lead hook';
          d.wind = 0.075; d.ext = 0.13; d.rec = 0.17; d.stamina = 4.8; d.power = 1.22;
          d.chHip = -14 * D; d.chTwist = -12 * D; d.chSide = 6 * D; d.imHip = 22 * D; d.imTwist = 26 * D; d.imSide = -4 * D; d.imLean = 4 * D;
          d.reach = 0.10; d.pivot = -30 * D;
        } else {
          d.name = body ? 'Rear hook to the body' : 'Rear hook';
          d.wind = 0.09; d.ext = 0.15; d.rec = 0.2; d.stamina = 5.8; d.power = 1.32;
          d.chHip = -8 * D; d.chTwist = -6 * D; d.imHip = 45 * D; d.imTwist = 32 * D; d.imLean = 6 * D; d.imLunge = 0.05;
          d.reach = 0.10; d.pivot = 45 * D;
        }
        if (body) { d.wind += 0.04; d.chDrop = 0.07; d.imDrop = 0.17; d.imLean += 12 * D; d.imSide += (lead ? 8 : -8) * D; }
        break;
      case StrikeType.Uppercut:
        if (lead) {
          d.name = body ? 'Lead uppercut to the body' : 'Lead uppercut';
          d.wind = 0.08; d.ext = 0.12; d.rec = 0.16; d.stamina = 4.4; d.power = 1.12;
          d.chHip = -12 * D; d.chSide = 8 * D; d.chDrop = 0.08; d.imHip = 15 * D; d.imTwist = 10 * D; d.imLean = -4 * D; d.imDrop = -0.02;
          d.reach = 0.08; d.pivot = -20 * D;
        } else {
          d.name = body ? 'Rear uppercut to the body' : 'Rear uppercut';
          d.wind = 0.09; d.ext = 0.13; d.rec = 0.18; d.stamina = 5.2; d.power = 1.28;
          d.chHip = -4 * D; d.chSide = -8 * D; d.chDrop = 0.09; d.imHip = 34 * D; d.imTwist = 18 * D; d.imLean = -3 * D; d.imDrop = -0.02;
          d.reach = 0.08; d.pivot = 35 * D;
        }
        if (body) { d.chDrop += 0.04; d.imDrop = 0.08; d.imLean += 10 * D; }
        break;
      case StrikeType.Overhand:
        d.name = 'Overhand';
        d.wind = 0.11; d.ext = 0.16; d.rec = 0.22; d.stamina = 6.5; d.power = 1.4;
        d.chHip = -6 * D; d.chSide = -6 * D; d.imHip = 50 * D; d.imTwist = 30 * D; d.imLean = 16 * D; d.imSide = 10 * D; d.imDrop = 0.08; d.imLunge = 0.1;
        d.reach = 0.12; d.pivot = 50 * D;
        break;
      case StrikeType.GroundPunch:
        d.name = lead ? 'Ground punch' : 'Ground hammer';
        d.wind = 0.12; d.ext = 0.13; d.rec = 0.18; d.stamina = 3.8; d.power = lead ? 0.85 : 1.05;
        d.chTwist = -10 * D; d.chLean = -10 * D; d.imTwist = 22 * D; d.imLean = 20 * D; d.reach = 0.06;
        break;
      case StrikeType.Roundhouse: {
        const where = zone === Zone.Head ? 'head' : (zone === Zone.Body ? 'body' : 'leg');
        d.name = (lead ? 'Lead ' : 'Rear ') + where + ' kick';
        const lvl = zone === Zone.Head ? 2 : (zone === Zone.Body ? 1 : 0);
        d.wind = (lead ? 0.10 : 0.12) + lvl * 0.025;
        d.ext = (lead ? 0.15 : 0.17) + lvl * 0.02;
        d.rec = (lead ? 0.20 : 0.24) + lvl * 0.035;
        d.stamina = (lead ? 5.5 : 7) + lvl * 2.8;
        d.power = (lead ? 1.0 : 1.35) + lvl * 0.25;
        const yaw = (lead ? -30 : 55) + lvl * 12;
        d.chHip = (lead ? -10 : 10) * D; d.imHip = yaw * D; d.imTwist = (lead ? -10 : 15) * D;
        d.chSide = 0; d.imSide = (lead ? -1 : 1) * (12 + lvl * 14) * D;
        d.imLean = -(4 + lvl * 6) * D;
        d.reach = 0.30; d.pivot = (lead ? -60 : 75) * D;
        break;
      }
      case StrikeType.Teep:
        d.name = lead ? 'Lead teep' : 'Rear teep';
        d.wind = 0.12; d.ext = 0.13; d.rec = 0.2; d.stamina = lead ? 5 : 6.5; d.power = lead ? 0.8 : 0.95;
        d.chLean = -6 * D; d.imLean = -14 * D; d.imLunge = 0.08; d.imHip = (lead ? -6 : 12) * D; d.reach = 0.15;
        break;
      case StrikeType.Knee:
        d.name = zone === Zone.Head ? 'Knee to the head' : 'Knee to the body';
        d.wind = 0.08; d.ext = 0.13; d.rec = 0.18; d.stamina = 5.5; d.power = zone === Zone.Head ? 1.5 : 1.25;
        d.chLean = -4 * D; d.imLean = -12 * D; d.imLunge = 0.12; d.imHip = (lead ? -12 : 20) * D; d.reach = 0.12;
        break;
      case StrikeType.Check:
        d.name = 'Leg check';
        d.wind = 0.06; d.ext = 0.32; d.rec = 0.14; d.stamina = 1.5; d.power = 0;
        d.imSide = 4 * D; d.imLean = -3 * D;
        break;
    }
    return d;
  }
}
StrikeDef._cache = new Map();

class ActiveStrike {
  constructor(d) { this.d = d; this.t = 0; this.speed = 1; this.landed = false; this.blocked = false; this.locked = false; this.impact = V3.ZERO; }
  get phase() { const d = this.d; return this.t < d.wind ? 0 : (this.t < d.wind + d.ext ? 1 : (this.t < d.total ? 2 : 3)); }
  get done() { return this.t >= this.d.total; }
  // true while the strike can register a hit
  get live() { const d = this.d; return !this.landed && this.t >= d.wind * 0.6 && this.t < d.wind + d.ext + d.rec * 0.3; }
  get extProgress() { return MU.clamp01((this.t - this.d.wind) / this.d.ext); }
  // pose interpolation: chamber -> impact -> neutral; returns [hip, twist, lean, side, drop, lunge]
  pose() {
    const D = this.d, T = this.t;
    if (T < D.wind) {
      const k = MU.smoothStep(T / D.wind);
      return [D.chHip * k, D.chTwist * k, D.chLean * k, D.chSide * k, D.chDrop * k, D.chLunge * k];
    }
    if (T < D.wind + D.ext) {
      const k = MU.smoothStep((T - D.wind) / D.ext);
      return [MU.lerp(D.chHip, D.imHip, k), MU.lerp(D.chTwist, D.imTwist, k), MU.lerp(D.chLean, D.imLean, k),
        MU.lerp(D.chSide, D.imSide, k), MU.lerp(D.chDrop, D.imDrop, k), MU.lerp(D.chLunge, D.imLunge, k)];
    }
    const k = 1 - MU.smoothStep((T - D.wind - D.ext) / D.rec);
    return [D.imHip * k, D.imTwist * k, D.imLean * k, D.imSide * k, D.imDrop * k, D.imLunge * k];
  }
  // envelope 0..1..0 used for muscle activation boost
  get activation() {
    const D = this.d, T = this.t;
    if (T < D.wind) return 0.5 + 0.5 * T / D.wind;
    if (T < D.wind + D.ext) return 1;
    return Math.max(0, 1 - (T - D.wind - D.ext) / D.rec);
  }
}
