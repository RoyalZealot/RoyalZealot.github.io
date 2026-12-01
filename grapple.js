'use strict';
// KINETIC CAGE mobile - clinch, takedowns, ground game (port of Grapple.cs). Every power struggle is a mash contest.

const StruggleKind = { ClinchEntry: 0, Pummel: 1, ClinchEscape: 2, ClinchTakedown: 3, Takedown: 4, CaughtKick: 5, GroundPass: 6, Sweep: 7, GetUp: 8, Submission: 9 };
const GPhase = { None: 0, ClinchEntry: 1, Clinch: 2, Shoot: 3, TakedownStruggle: 4, TakedownFall: 5, Sprawl: 6, Ground: 7, Submission: 8 };
const GroundPos = { Guard: 0, Mount: 1 };

class Struggle {
  constructor() {
    this.kind = 0; this.att = null; this.def = null;   // att = initiator (wants the change), def = resisting
    this.value = 0;                                     // -1 .. +1, + = initiator winning
    this.time = 0; this.duration = 0; this.attPow = 0; this.defPow = 0; this.drift = 0;
    this.done = false; this.attWon = false; this.attPulse = 0; this.defPulse = 0;
    this.title = ''; this.attLabel = ''; this.defLabel = ''; this.attTotal = 0; this.defTotal = 0;
  }
}

class GrappleSystem {
  constructor(m, w) {
    this.M = m; this.phase = GPhase.None; this.att = null; this.def = null; this.pos = GroundPos.Guard; this.cur = null;
    this.phaseTime = 0; this.anchor = V3.ZERO; this.axis = V3.X; this.clinchMid = V3.ZERO;
    this.inactivity = 0; this.stall = 0;   // stall: time since the position last changed or a significant strike landed (referee stand-up)
    this.subName = ''; this.cooldownUntil = 0;
    this.grips = [];
    for (let i = 0; i < 4; i++) { const t = new Tether(); t.enabled = false; this.grips.push(t); w.tethers.push(t); }
  }

  // ---- test hooks ----
  debugClinch(a, d) {
    this.att = a; this.def = d; this.phase = GPhase.ClinchEntry; this.phaseTime = 0;
    this.clinchMid = a.pelvisPos.add(d.pelvisPos).flat().mul(0.5);
    this.begin(StruggleKind.ClinchEntry, a, d, 2.4, a.style.clinchSkill, d.style.clinchSkill, 0, 'CLINCH FIGHT', 'SECURE', 'SHRUG OFF');
  }
  debugGround(top, bottom, pos) {
    this.cur = null;
    this.startGround(top, bottom, pos, true);
    const ax = bottom.pelvisPos.sub(top.pelvisPos).flat();
    this.axis = ax.len() > 0.05 ? ax.norm() : V3.X;
    this.anchor = bottom.pelvisPos.flat();
    this.clampAnchor();
  }
  debugStand() { this.standBoth(); }

  get busy() { return this.phase !== GPhase.None; }
  get onGround() { return this.phase === GPhase.Ground || this.phase === GPhase.Submission || this.phase === GPhase.TakedownFall; }
  get inClinch() { return this.phase === GPhase.Clinch || this.phase === GPhase.ClinchEntry; }
  get mashScale() { const d = this.M.settings.mashDifficulty; return d === 0 ? 1.35 : (d === 1 ? 1.0 : 0.75); }

  begin(k, initiator, resister, dur, attSkill, defSkill, bias, title, aLabel, dLabel) {
    const s = new Struggle();
    s.kind = k; s.att = initiator; s.def = resister; s.duration = dur;
    const baseP = 0.062 * this.mashScale;
    s.attPow = baseP * attSkill * initiator.style.struggleMult;   // workout: weights +10%, mixed +5% per press
    s.defPow = baseP * defSkill * resister.style.struggleMult;
    s.drift = (attSkill - defSkill) * 0.05 + bias;
    s.value = MU.clamp(bias * 2, -0.5, 0.5);
    s.title = title; s.attLabel = aLabel; s.defLabel = dLabel;
    this.cur = s;
    this.M.onStruggleStart(s);
    return s;
  }

  static cond(f) {
    let k = 0.5 + 0.5 * f.staminaFrac;
    if (f.rocked) k *= 0.6;
    if (!f.conscious) k = 0;
    return k;
  }

  tickStruggle(dt) {
    const s = this.cur;
    if (!s || s.done) return;
    const an = s.att.in.mash, dn = s.def.in.mash;
    s.attTotal += an; s.defTotal += dn;
    s.value += an * s.attPow * GrappleSystem.cond(s.att) - dn * s.defPow * GrappleSystem.cond(s.def) + s.drift * dt;
    s.att.useStamina(an * 0.4);
    s.def.useStamina(dn * 0.4);
    s.att.mashBurn(an);   // every press also burns 1 point of the presser's fight max
    s.def.mashBurn(dn);
    s.attPulse = an > 0 ? 1 : Math.max(0, s.attPulse - dt * 6);
    s.defPulse = dn > 0 ? 1 : Math.max(0, s.defPulse - dt * 6);
    if (an > 0 && !s.att.isCpu) this.M.rumble(s.att, 0.15, 0.25);
    if (dn > 0 && !s.def.isCpu) this.M.rumble(s.def, 0.15, 0.25);
    s.value = MU.clamp(s.value, -1, 1);
    s.time += dt;
    if (s.value >= 1 || s.value <= -1 || s.time >= s.duration) {
      s.done = true;
      s.attWon = s.value > 0;
      if (!s.att.conscious) s.attWon = false;
      if (!s.def.conscious) s.attWon = true;
      this.M.onStruggleEnd(s);
      this.resolve(s);
    }
  }

  tick(dt) {
    const a = this.M.F[0], b = this.M.F[1];
    a.gp.reset(); b.gp.reset();
    for (const g of this.grips) g.enabled = false;
    this.phaseTime += dt;
    if (!a.conscious || !b.conscious || a.state === FState.KO || b.state === FState.KO) {
      if (this.phase !== GPhase.None) { this.phase = GPhase.None; this.cur = null; }
      return;
    }
    switch (this.phase) {
      case GPhase.None: this.tickNone(dt); break;
      case GPhase.ClinchEntry: this.tickStruggle(dt); if (this.phase === GPhase.ClinchEntry) this.poseClinch(dt, true); break;
      case GPhase.Clinch: this.tickClinch(dt); break;
      case GPhase.Shoot: this.tickShoot(dt); break;
      case GPhase.TakedownStruggle: this.tickStruggle(dt); if (this.phase === GPhase.TakedownStruggle) this.poseTakedown(dt); break;
      case GPhase.TakedownFall: this.tickFall(dt); break;
      case GPhase.Sprawl: this.tickSprawl(dt); break;
      case GPhase.Ground: this.tickGround(dt); break;
      case GPhase.Submission: this.tickStruggle(dt); if (this.phase === GPhase.Submission) this.poseSubmission(dt); break;
    }
  }

  tickNone(dt) {
    const M = this.M;
    if (M.time < this.cooldownUntil) return;
    for (let i = 0; i < 2; i++) {
      const f = M.F[i], o = M.F[1 - i];
      if (!f.canAct) continue;
      const dist = V3.flatDist(f.chestPos, o.chestPos);
      // pounce on a downed opponent
      if ((f.in.clinch || f.in.takedown) && o.state === FState.Down && o.conscious && dist < 1.9) {
        f.spendMove();
        this.startGround(f, o, o.rocked || o.daze > 0.7 ? GroundPos.Mount : GroundPos.Guard, true);
        this.poseTop(this.att, this.def, 0.6);
        this.poseBottom(this.def, this.att, 0.6);
        M.notify(f, 'GROUND AND POUND!', 1);
        return;
      }
      if (o.state !== FState.Active) continue;
      if (f.in.clinch && dist < 1.05 * f.S && f.active.length === 0) {
        f.spendMove();
        this.att = f; this.def = o; this.phase = GPhase.ClinchEntry; this.phaseTime = 0;
        this.clinchMid = f.pelvisPos.add(o.pelvisPos).flat().mul(0.5);
        this.begin(StruggleKind.ClinchEntry, f, o, 2.4, f.style.clinchSkill, o.style.clinchSkill * 1.05, 0, 'CLINCH FIGHT', 'SECURE', 'SHRUG OFF');
        return;
      }
      if (f.in.takedown && dist < 2.1 * f.S && dist > 0.35 && f.active.length === 0) {
        this.att = f; this.def = o; this.phase = GPhase.Shoot; this.phaseTime = 0;
        f.stats.tdAttempts++;
        f.spendMove();
        f.useStamina(6);
        M.notify(f, 'SHOOTING!', 0);
        return;
      }
    }
  }

  catchKick(catcher, kicker) {
    if (this.phase !== GPhase.None) return;
    this.att = catcher; this.def = kicker; this.phase = GPhase.TakedownStruggle; this.phaseTime = 0;
    kicker.active.length = 0;
    this.M.notify(catcher, 'KICK CAUGHT!', 1);
    this.begin(StruggleKind.CaughtKick, catcher, kicker, 2.6, catcher.style.wrestling, kicker.style.balance * 0.95, 0.08, 'KICK CAUGHT', 'DUMP HIM', 'PULL FREE');
  }

  resolve(s) {
    const M = this.M;
    switch (s.kind) {
      case StruggleKind.ClinchEntry:
        if (s.attWon) { this.phase = GPhase.Clinch; this.phaseTime = 0; this.inactivity = 0; this.stall = 0; M.notify(s.att, 'CLINCH!', 1); }
        else { this.separate(s.att, 0.45); M.notify(s.def, 'CLINCH DENIED', 0); }
        this.cur = null;
        break;
      case StruggleKind.Pummel:
        if (s.attWon) { const t = this.att; this.att = this.def; this.def = t; this.stall = 0; M.notify(this.att, 'CONTROL REVERSED', 0); }
        this.phase = GPhase.Clinch; this.phaseTime = 0; this.cur = null;
        break;
      case StruggleKind.ClinchEscape:
        if (s.attWon) { this.separate(s.def, 0.25); M.notify(s.att, 'BROKE FREE', 0); }
        else { this.phase = GPhase.Clinch; s.att.useStamina(6); M.notify(s.def, 'CLINCH HELD', 0); }
        this.cur = null;
        break;
      case StruggleKind.ClinchTakedown:
      case StruggleKind.Takedown:
      case StruggleKind.CaughtKick:
        if (s.attWon) {
          this.att = s.att; this.def = s.def;
          this.phase = GPhase.TakedownFall; this.phaseTime = 0;
          const ax = this.def.pelvisPos.sub(this.att.pelvisPos).flat();
          this.axis = ax.len() > 0.05 ? ax.norm() : this.att.forward;
          this.anchor = this.def.pelvisPos.flat().add(this.axis.mul(0.45 * this.def.S));
          this.clampAnchor();
          this.att.stats.takedowns++;
          if (s.kind !== StruggleKind.Takedown) this.att.stats.tdAttempts++;
          M.onTakedown(this.att, this.def);
        } else {
          if (s.kind === StruggleKind.CaughtKick) { this.separate(s.att, 0.3); M.notify(s.def, 'LEG FREED', 0); }
          else if (s.kind === StruggleKind.ClinchTakedown) { this.phase = GPhase.Clinch; const t = this.att; this.att = this.def; this.def = t; M.notify(this.att, 'DEFENDED - CONTROL', 0); }
          else { this.phase = GPhase.Sprawl; this.phaseTime = 0; M.notify(s.def, 'SPRAWL!', 1); s.att.useStamina(10); }
        }
        this.cur = null;
        break;
      case StruggleKind.GroundPass:
        if (s.attWon) { this.pos = GroundPos.Mount; this.stall = 0; M.notify(s.att, 'FULL MOUNT!', 1); }
        else { s.att.useStamina(6); M.notify(s.def, 'PASS BLOCKED', 0); }
        this.phase = GPhase.Ground; this.phaseTime = 0; this.inactivity = 0; this.cur = null;
        break;
      case StruggleKind.Sweep:
        if (s.attWon) {
          const top = s.def, bottom = s.att;
          this.att = bottom; this.def = top; this.pos = GroundPos.Guard;
          this.axis = this.axis.neg();
          this.anchor = top.pelvisPos.flat().add(this.axis.mul(0.2));
          this.clampAnchor();
          M.notify(this.att, 'SWEEP!', 1);
          this.stall = 0;
        } else { s.att.useStamina(6); M.notify(s.def, 'SWEEP STUFFED', 0); }
        this.phase = GPhase.Ground; this.phaseTime = 0; this.inactivity = 0; this.cur = null;
        break;
      case StruggleKind.GetUp:
        if (s.attWon) { M.notify(s.att, 'BACK TO THE FEET', 0); this.standBoth(); }
        else { s.att.useStamina(5); M.notify(s.def, 'HELD DOWN', 0); this.phase = GPhase.Ground; this.phaseTime = 0; }
        this.cur = null;
        break;
      case StruggleKind.Submission:
        if (s.attWon) { M.endBySubmission(s.att, s.def, this.subName); this.phase = GPhase.None; }
        else {
          M.notify(s.def, 'ESCAPED!', 1);
          s.att.useStamina(14);
          this.phase = GPhase.Ground; this.phaseTime = 0; this.inactivity = 0;
        }
        this.cur = null;
        break;
    }
  }

  clampAnchor() { const r = this.anchor.len(); if (r > 3.3) this.anchor = this.anchor.mul(3.3 / r); }

  separate(pushed, stagger) {
    const M = this.M;
    this.phase = GPhase.None; this.cur = null;
    this.cooldownUntil = M.time + 0.8;
    const o = pushed === M.F[0] ? M.F[1] : M.F[0];
    const away = pushed.pelvisPos.sub(o.pelvisPos).flat().norm();
    pushed.root = pushed.root.add(away.mul(0.35));
    pushed.stagger = Math.max(pushed.stagger, stagger);
    o.root = o.root.sub(away.mul(0.1));
  }

  standBoth() {
    const M = this.M;
    this.phase = GPhase.None; this.cur = null;
    this.cooldownUntil = M.time + 1.2;
    for (const f of M.F) if (f.state === FState.Active || f.state === FState.Down) f.beginGetUp();
    const ax = M.F[1].pelvisPos.sub(M.F[0].pelvisPos).flat();
    if (ax.len() < 0.6) {
      const d = ax.len() > 0.01 ? ax.norm() : V3.X;
      M.F[0].root = M.F[0].root.sub(d.mul(0.4)); M.F[1].root = M.F[1].root.add(d.mul(0.4));
    }
  }

  // fight stopped mid-grapple (gas out): drop all holds, anyone left on the canvas starts getting up
  abort() {
    if (this.phase === GPhase.None) return;
    this.phase = GPhase.None; this.cur = null;
    this.cooldownUntil = this.M.time + 3;
    for (const f of this.M.F) if (f.state === FState.Active && f.pelvisPos.y < 0.75 * f.restPelvisY) f.beginGetUp();
  }

  refereeReset() {
    if (this.phase === GPhase.None) return;
    this.M.notify(null, 'REFEREE: BREAK!', 1);
    if (this.onGround) this.standBoth();
    else { this.phase = GPhase.None; this.cur = null; this.separate(this.def, 0.1); }
  }

  startGround(top, bottom, pos, fromDown) {
    this.att = top; this.def = bottom; this.pos = pos;
    let headDir = bottom.headPos.sub(bottom.pelvisPos).flat();
    if (headDir.len() < 0.15) headDir = bottom.pelvisPos.sub(top.pelvisPos).flat();
    this.axis = headDir.len() > 0.01 ? headDir.norm() : V3.X;
    this.anchor = bottom.pelvisPos.flat();
    this.clampAnchor();
    if (fromDown) { bottom.state = FState.Active; bottom.stateTime = 0; }
    this.phase = GPhase.Ground; this.phaseTime = 0; this.inactivity = 0; this.stall = 0;
  }

  tickShoot(dt) {
    const a = this.att, d = this.def, t = this.phaseTime, M = this.M;
    const ax = d.pelvisPos.sub(a.pelvisPos).flat(), dist = ax.len();
    const axis = dist > 0.01 ? ax.div(dist) : a.forward;
    // level change + penetration step
    const g = a.gp;
    g.active = true;
    const k = MU.smoothStep(t / 0.32);
    const start = a.pelvisPos.flat();
    const goal = d.pelvisPos.flat().sub(axis.mul(0.42 * a.S));
    g.pelvisPos = V3.lerp(start, goal, Math.min(1, k * 0.6 + 0.25)).add(V3.Y.mul(MU.lerp(a.restPelvisY * 0.92, 0.56 * a.S, k)));
    g.pelvisRot = Q.lookRotation(axis, V3.Y);
    g.lean = 0.55 + 0.5 * k;
    g.support = 1; g.horiz = 1.4;
    this.handsToThighs(a, d, 0.6 * k);
    a.yaw = MU.yawOf(axis);
    const reach = V3.dist(a.chestPos, d.pelvisPos);
    if (t > 0.16 && reach < 0.62 * a.S) {
      this.phase = GPhase.TakedownStruggle; this.phaseTime = 0;
      const bias = (a.style.wrestling - d.style.wrestling) * 0.04 + (d.active.length > 0 ? 0.1 : 0) - (d.blocking ? 0.03 : 0);
      this.begin(StruggleKind.Takedown, a, d, 3.0, a.style.wrestling, d.style.wrestling * 1.05, bias, 'TAKEDOWN', 'DRIVE', 'SPRAWL');
      return;
    }
    if (t > 0.6 || a.daze > 0.6 || !a.canAct) {
      this.phase = GPhase.None;
      this.cooldownUntil = M.time + 0.6;
      a.stagger = 0.6;
      a.useStamina(6);
      M.notify(d, 'TAKEDOWN AVOIDED', 0);
    }
  }

  handsToThighs(a, d, strength) {
    const g = a.gp, tl = d.P(Part.ThighL), tr = d.P(Part.ThighR);
    const back = d.pelvisPos.sub(a.pelvisPos).flat().norm();
    g.handL = g.handR = true;
    const lt = a.leftDir;
    g.handLPos = tr.pos.add(back.mul(0.07)).sub(V3.Y.mul(0.08));
    g.handRPos = tl.pos.add(back.mul(0.07)).sub(V3.Y.mul(0.08));
    if (V3.dist(g.handLPos, a.chestPos) > V3.dist(g.handRPos, a.chestPos) + 0.1) { const tmp = g.handLPos; g.handLPos = g.handRPos; g.handRPos = tmp; }
    g.poleL = lt.sub(V3.Y.mul(0.2)); g.poleR = lt.neg().sub(V3.Y.mul(0.2));
    if (strength > 0.05) {
      const fl = a.fist(true), fr = a.fist(false);
      this.setGrip(0, a.P(Part.FArmL), a.P(Part.FArmL).capB, V3.dist(fl, tl.pos) < V3.dist(fl, tr.pos) ? tl : tr, new V3(0, -0.06, 0), strength, 350);
      this.setGrip(1, a.P(Part.FArmR), a.P(Part.FArmR).capB, V3.dist(fr, tl.pos) < V3.dist(fr, tr.pos) ? tl : tr, new V3(0, -0.06, 0), strength, 350);
    }
  }

  setGrip(i, a, la, b, lb, strength, maxF) {
    const t = this.grips[i];
    t.a = a; t.la = la; t.b = b; t.lb = lb; t.rest = 0.03; t.strength = strength; t.maxForce = maxF; t.compliance = 3e-5;
    t.enabled = true;
  }

  poseTakedown(dt) {
    const a = this.att, d = this.def, s = this.cur;
    const v = s ? s.value : 0;
    const ax = d.pelvisPos.sub(a.pelvisPos).flat();
    const axis = ax.len() > 0.01 ? ax.norm() : a.forward;
    const mid = a.pelvisPos.add(d.pelvisPos).flat().mul(0.5).add(axis.mul(v * 0.03));
    const sprawl = Math.max(0, -v), drive = Math.max(0, v);
    const caught = s && s.kind === StruggleKind.CaughtKick;
    const ga = a.gp;
    ga.active = true;
    if (caught) {
      ga.pelvisPos = mid.sub(axis.mul(0.38 * a.S)).add(V3.Y.mul(a.restPelvisY * 0.9));
      ga.pelvisRot = Q.lookRotation(axis, V3.Y);
      ga.lean = 0.15; ga.support = 1; ga.horiz = 1;
      // hold the kicker's leg
      const kl = d.ankle(true).y > d.ankle(false).y;
      const shin = d.P(kl ? Part.ShinL : Part.ShinR);
      ga.handL = ga.handR = true;
      ga.handLPos = shin.pos.add(V3.Y.mul(0.05)); ga.handRPos = shin.pos.sub(V3.Y.mul(0.05));
      ga.poleL = a.leftDir.sub(V3.Y); ga.poleR = a.leftDir.neg().sub(V3.Y);
      this.setGrip(0, a.P(Part.FArmL), a.P(Part.FArmL).capB, shin, V3.ZERO, 1, 500);
      this.setGrip(1, a.P(Part.FArmR), a.P(Part.FArmR).capB, shin, V3.ZERO, 1, 500);
      const gd = d.gp;
      gd.active = true;
      gd.pelvisPos = mid.add(axis.mul(0.38 * d.S)).add(V3.Y.mul(d.restPelvisY * 0.95));
      gd.pelvisRot = Q.lookRotation(axis.neg(), V3.Y).mul(Q.rotZ(0.1));
      gd.support = 1 - 0.4 * drive; gd.horiz = 0.8;
      gd.lean = -0.1;
      const held = a.fist(true).add(a.fist(false)).mul(0.5).sub(V3.Y.mul(0.12));
      if (kl) { gd.footLSet = true; gd.footLPos = held; gd.kneeL = axis.neg().add(V3.Y); gd.footLRot = Q.lookRotation(axis.neg(), V3.Y); }
      else { gd.footRSet = true; gd.footRPos = held; gd.kneeR = axis.neg().add(V3.Y); gd.footRRot = Q.lookRotation(axis.neg(), V3.Y); }
      a.yaw = MU.yawOf(axis); d.yaw = MU.yawOf(axis.neg());
      return;
    }
    ga.pelvisPos = mid.sub(axis.mul((0.40 - 0.12 * drive + 0.12 * sprawl) * a.S)).add(V3.Y.mul((0.56 - 0.18 * sprawl) * a.S));
    ga.pelvisRot = Q.lookRotation(axis, V3.Y);
    ga.lean = 1.0 + 0.25 * sprawl;
    ga.support = 1 - 0.35 * sprawl; ga.horiz = 1.2;
    this.handsToThighs(a, d, 0.5 + 0.5 * drive);
    ga.look = true; ga.lookAt = d.chestPos.sub(V3.Y.mul(0.3));
    // defender
    const g = d.gp;
    g.active = true;
    g.pelvisPos = mid.add(axis.mul((0.32 + 0.38 * sprawl - 0.1 * drive) * d.S)).add(V3.Y.mul(d.restPelvisY * 0.95 - 0.30 * sprawl * d.S - 0.12 * drive * d.S));
    g.pelvisRot = Q.lookRotation(axis.neg(), V3.Y);
    g.lean = 0.25 + 0.55 * sprawl - 0.25 * drive;
    g.support = 1 - 0.45 * drive; g.horiz = 1 - 0.3 * drive;
    g.handL = g.handR = true;
    const back = a.chestPos.add(V3.Y.mul(0.12));
    g.handLPos = back.add(d.leftDir.mul(0.1)); g.handRPos = back.sub(d.leftDir.mul(0.1));
    g.poleL = d.leftDir.sub(V3.Y.mul(0.5)); g.poleR = d.leftDir.neg().sub(V3.Y.mul(0.5));
    if (sprawl > 0.2) {
      // legs kick back
      const bk = axis.mul(0.55 * d.S);
      g.footLSet = g.footRSet = true;
      g.footLPos = d.pelvisPos.flat().add(bk).add(d.leftDir.mul(0.15)).add(V3.Y.mul(0.08));
      g.footRPos = d.pelvisPos.flat().add(bk).sub(d.leftDir.mul(0.15)).add(V3.Y.mul(0.08));
      g.kneeL = g.kneeR = V3.Y.neg().sub(axis.mul(0.3));
      g.footLRot = g.footRRot = Q.lookRotation(axis.neg(), V3.Y).mul(Q.rotX(0.9));
    }
    a.yaw = MU.yawOf(axis); d.yaw = MU.yawOf(axis.neg());
  }

  tickFall(dt) {
    const top = this.att, bot = this.def;
    const k = MU.smoothStep(this.phaseTime / 0.85);
    // bottom falls onto back
    const gb = bot.gp;
    gb.active = true;
    const lie = Q.fromBasis(V3.cross(this.axis, V3.Y), this.axis, V3.Y);
    gb.pelvisPos = this.anchor.add(V3.Y.mul(MU.lerp(bot.pelvisPos.y, 0.12 * bot.S, k)));
    gb.pelvisRot = Q.slerp(bot.P(Part.Pelvis).rot, lie, 0.15 + 0.85 * k);
    gb.support = 0.15 + 0.6 * k; gb.horiz = 0.2 + 0.6 * k; gb.orient = 0.15 + 0.85 * k; gb.chest = 0.2;
    gb.drive = 0.45 + 0.4 * k;
    // top follows
    this.poseTop(top, bot, 0.25 + 0.75 * k);
    top.gp.support *= 0.3 + 0.7 * k;
    if (this.phaseTime > 0.9) {
      this.phase = GPhase.Ground; this.phaseTime = 0; this.inactivity = 0; this.stall = 0; this.pos = GroundPos.Guard;
      this.M.notify(top, 'TAKEDOWN!', 1);
    }
  }

  tickSprawl(dt) {
    const a = this.att, d = this.def;
    const ax = d.pelvisPos.sub(a.pelvisPos).flat();
    const axis = ax.len() > 0.01 ? ax.norm() : a.forward;
    const ga = a.gp;
    ga.active = true;
    ga.pelvisPos = a.pelvisPos.flat().add(V3.Y.mul(0.36 * a.S));
    ga.pelvisRot = Q.lookRotation(axis, V3.Y);
    ga.lean = 1.05; ga.support = 0.8; ga.horiz = 0.6;
    const gd = d.gp;
    gd.active = true;
    gd.pelvisPos = d.pelvisPos.flat().add(axis.mul(0.02)).add(V3.Y.mul(0.62 * d.S));
    gd.pelvisRot = Q.lookRotation(axis.neg(), V3.Y);
    gd.lean = 0.7; gd.support = 0.9;
    gd.handL = gd.handR = true;
    gd.handLPos = a.chestPos.add(V3.Y.mul(0.1)).add(d.leftDir.mul(0.1)); gd.handRPos = a.chestPos.add(V3.Y.mul(0.1)).sub(d.leftDir.mul(0.1));
    gd.poleL = d.leftDir.sub(V3.Y); gd.poleR = d.leftDir.neg().sub(V3.Y);
    if (this.phaseTime > 0.9) this.standBoth();
  }

  tickClinch(dt) {
    const a = this.att, d = this.def, M = this.M;
    this.inactivity += dt;
    if (a.active.length > 0 || d.active.length > 0) this.inactivity = 0;
    a.stats.control += dt;
    a.stats.rControl[Math.min(5, M.round - 1)] += dt;
    if (this.cur && !this.cur.done) { this.tickStruggle(dt); if (this.phase !== GPhase.Clinch) return; this.poseClinch(dt, false); return; }
    if (d.in.escape) {
      d.spendMove();
      this.begin(StruggleKind.ClinchEscape, d, a, 2.2, d.style.clinchSkill * 1.05, a.style.clinchSkill, 0.02, 'BREAK THE CLINCH', 'BREAK', 'HOLD');
    } else if (d.in.clinch) {
      d.spendMove();
      this.begin(StruggleKind.Pummel, d, a, 2.2, d.style.clinchSkill, a.style.clinchSkill, -0.02, 'PUMMEL FOR CONTROL', 'WIN TIES', 'KEEP TIES');
    } else if (a.in.takedown) {
      a.stats.tdAttempts++;
      a.spendMove();
      this.begin(StruggleKind.ClinchTakedown, a, d, 2.8, (a.style.wrestling + a.style.clinchSkill) * 0.5, d.style.wrestling * 1.05, 0, 'CLINCH TAKEDOWN', 'TRIP', 'STAY UP');
    } else if (a.in.escape) {
      a.spendMove();
      this.separate(d, 0.15);
      return;
    }
    this.stall += dt;
    if (this.inactivity > 9 || (this.stall > 14 && (!this.cur || this.cur.done))) { this.refereeReset(); return; }
    this.poseClinch(dt, false);
  }

  poseClinch(dt, entry) {
    const a = this.att, d = this.def;
    const ax = d.pelvisPos.sub(a.pelvisPos).flat();
    const axis = ax.len() > 0.01 ? ax.norm() : a.forward;
    // controller walks the pair (cage work)
    const mv = a.moveWorld.mul(0.7).add(d.moveWorld.mul(0.25));
    this.clinchMid = this.clinchMid.add(mv.mul(0.55 * dt));
    const actual = a.pelvisPos.add(d.pelvisPos).flat().mul(0.5);
    this.clinchMid = V3.lerp(this.clinchMid, actual, 0.1);
    const r = this.clinchMid.len();
    if (r > 3.85) this.clinchMid = this.clinchMid.mul(3.85 / r);
    const v = this.cur && !this.cur.done ? this.cur.value : 1;
    const sep = entry ? (0.62 - 0.12 * Math.max(0, v) + 0.12 * Math.max(0, -v)) : 0.48;
    let headKnee = false;
    for (const s of a.active) if (s.d.type === StrikeType.Knee && s.d.zone === Zone.Head) headKnee = true;
    for (let i = 0; i < 2; i++) {
      const f = i === 0 ? a : d, o = i === 0 ? d : a;
      const dir = i === 0 ? axis : axis.neg();
      const g = f.gp;
      g.active = true;
      g.allowStrikes = true; g.allowKnees = !entry;
      const hdown = (i === 1 && headKnee) ? 0.12 : 0;
      g.pelvisPos = this.clinchMid.sub(dir.mul(sep * 0.5 * f.S)).add(V3.Y.mul(f.restPelvisY * 0.94 - hdown * f.S));
      g.pelvisRot = Q.lookRotation(dir, V3.Y);
      g.lean = 0.22 + (i === 1 ? 0.15 + hdown * 3 : 0.05);
      g.support = 1; g.horiz = 0.9; g.orient = 0.9;
      f.yaw = MU.yawOf(dir);
      const lt = Q.rotY(f.yaw).rotate(V3.X);
      if (i === 0) {
        // collar tie: hands behind the opponent's head
        const oh = o.P(Part.Head);
        const behind = oh.pos.add(dir.mul(0.05)).sub(V3.Y.mul(0.05 + hdown));
        g.handL = g.handR = true;
        g.handLPos = behind.add(lt.mul(0.06)); g.handRPos = behind.sub(lt.mul(0.06));
        g.poleL = lt.mul(0.2).sub(V3.Y); g.poleR = lt.mul(-0.2).sub(V3.Y);
        const gs = entry ? Math.max(0.1, v) * 0.7 : 1;
        this.setGrip(0, f.P(Part.FArmL), f.P(Part.FArmL).capB, oh, new V3(0.04, -0.05, -0.07), gs, 420);
        this.setGrip(1, f.P(Part.FArmR), f.P(Part.FArmR).capB, oh, new V3(-0.04, -0.05, -0.07), gs, 420);
      } else {
        // frames on biceps / chest
        const oc = o.P(Part.Chest);
        g.handL = g.handR = true;
        g.handLPos = oc.pos.add(V3.Y.mul(0.08)).add(lt.mul(0.12));
        g.handRPos = oc.pos.add(V3.Y.mul(0.08)).sub(lt.mul(0.12));
        g.poleL = lt.sub(V3.Y); g.poleR = lt.neg().sub(V3.Y);
        if (entry && v < 0) {
          this.setGrip(2, f.P(Part.FArmL), f.P(Part.FArmL).capB, oc, new V3(0.1, 0.05, 0.08), -v * 0.5, 300);
          this.setGrip(3, f.P(Part.FArmR), f.P(Part.FArmR).capB, oc, new V3(-0.1, 0.05, 0.08), -v * 0.5, 300);
        }
      }
    }
  }

  poseTop(top, bot, strength) {
    const g = top.gp, A = this.axis;
    g.active = true;
    g.allowStrikes = true; g.groundMode = true;
    const lat = V3.cross(V3.Y, A);   // left of the top fighter when facing the axis
    const s = top.S, yaw = MU.yawOf(A);
    top.yaw = yaw;
    if (this.pos === GroundPos.Mount) {
      g.pelvisPos = this.anchor.add(A.mul(0.16 * bot.S)).add(V3.Y.mul(0.30 * s));
      g.pelvisRot = Q.rotY(yaw).mul(Q.rotX(0.05));
      g.lean = 0.12;
      g.footLSet = g.footRSet = true;
      const bp = g.pelvisPos.flat();
      g.footLPos = bp.sub(A.mul(0.30 * s)).add(lat.mul(0.30 * s)).add(V3.Y.mul(0.06 * s));
      g.footRPos = bp.sub(A.mul(0.30 * s)).sub(lat.mul(0.30 * s)).add(V3.Y.mul(0.06 * s));
      g.kneeL = lat.mul(0.8).add(A.mul(0.6)).sub(V3.Y.mul(0.3));
      g.kneeR = lat.mul(-0.8).add(A.mul(0.6)).sub(V3.Y.mul(0.3));
    } else {
      g.pelvisPos = this.anchor.sub(A.mul(0.30 * bot.S)).add(V3.Y.mul(0.42 * s));
      g.pelvisRot = Q.rotY(yaw).mul(Q.rotX(0.15));
      g.lean = 0.38;
      g.footLSet = g.footRSet = true;
      const bp = g.pelvisPos.flat();
      g.footLPos = bp.sub(A.mul(0.42 * s)).add(lat.mul(0.16 * s)).add(V3.Y.mul(0.06 * s));
      g.footRPos = bp.sub(A.mul(0.42 * s)).sub(lat.mul(0.16 * s)).add(V3.Y.mul(0.06 * s));
      g.kneeL = A.sub(V3.Y.mul(0.5)).add(lat.mul(0.2));
      g.kneeR = A.sub(V3.Y.mul(0.5)).sub(lat.mul(0.2));
    }
    g.footLRot = g.footRRot = Q.rotY(yaw).mul(Q.rotX(1.3));
    // posture hands on chest
    const bc = bot.chestPos;
    g.handL = g.handR = true;
    g.handLPos = bc.add(lat.mul(0.12 * s)).add(V3.Y.mul(0.06));
    g.handRPos = bc.sub(lat.mul(0.12 * s)).add(V3.Y.mul(0.06));
    g.poleL = lat.sub(V3.Y.mul(0.2)); g.poleR = lat.neg().sub(V3.Y.mul(0.2));
    g.support = strength; g.horiz = strength; g.orient = strength;
    g.look = true; g.lookAt = bot.headPos;
  }

  poseBottom(bot, top, strength) {
    const g = bot.gp, A = this.axis;
    g.active = true;
    g.allowStrikes = true; g.groundMode = true;
    const s = bot.S;
    const lie = Q.fromBasis(V3.cross(A, V3.Y), A, V3.Y);
    g.pelvisPos = this.anchor.add(V3.Y.mul(0.11 * s));
    g.pelvisRot = lie;
    g.lean = this.pos === GroundPos.Guard ? 0.35 : 0.12;   // crunch up a little
    g.support = 0.7 * strength; g.horiz = 0.8 * strength; g.orient = 0.9 * strength; g.chest = 0.6;
    bot.yaw = MU.yawOf(A.neg());
    const lat = V3.cross(V3.Y, A);
    g.footLSet = g.footRSet = true;
    if (this.pos === GroundPos.Guard) {
      const tp = top.pelvisPos;
      g.footLPos = tp.sub(A.mul(0.16 * s)).add(lat.mul(0.05)).add(V3.Y.mul(0.05));
      g.footRPos = tp.sub(A.mul(0.16 * s)).sub(lat.mul(0.05)).add(V3.Y.mul(0.05));
      g.kneeL = lat.add(V3.Y.mul(0.8)); g.kneeR = lat.neg().add(V3.Y.mul(0.8));
    } else {
      g.footLPos = this.anchor.sub(A.mul(0.85 * s)).add(lat.mul(0.14 * s)).add(V3.Y.mul(0.09 * s));
      g.footRPos = this.anchor.sub(A.mul(0.85 * s)).sub(lat.mul(0.14 * s)).add(V3.Y.mul(0.09 * s));
      g.kneeL = V3.Y.add(lat.mul(0.3)); g.kneeR = V3.Y.sub(lat.mul(0.3));
    }
    g.footLRot = g.footRRot = Q.lookRotation(A.neg(), V3.Y).mul(Q.rotX(-0.6));
    // hands: cover face or frame
    const hp = bot.headPos;
    g.handL = g.handR = true;
    const cover = bot.blocking || top.active.length > 0;
    if (cover) {
      g.handLPos = hp.add(V3.Y.mul(0.11 * s)).add(lat.mul(0.07 * s)).add(A.mul(0.02));
      g.handRPos = hp.add(V3.Y.mul(0.11 * s)).sub(lat.mul(0.07 * s)).add(A.mul(0.02));
    } else {
      const tc = top.chestPos;
      g.handLPos = tc.add(lat.mul(0.12 * s)).sub(V3.Y.mul(0.05));
      g.handRPos = tc.sub(lat.mul(0.12 * s)).sub(V3.Y.mul(0.05));
    }
    g.poleL = lat.sub(A.mul(0.5)); g.poleR = lat.neg().sub(A.mul(0.5));
    g.look = true; g.lookAt = top.headPos;
  }

  tickGround(dt) {
    const top = this.att, bot = this.def, M = this.M;
    this.inactivity += dt;
    if (top.active.length > 0 || bot.active.length > 0) this.inactivity = 0;
    top.stats.control += dt;
    top.stats.rControl[Math.min(5, M.round - 1)] += dt;
    if (this.cur && !this.cur.done) {
      this.tickStruggle(dt);
      if (this.phase !== GPhase.Ground) return;
    } else if (this.phaseTime > 0.5) {
      if (top.in.clinch && this.pos === GroundPos.Guard) {
        top.spendMove();
        this.begin(StruggleKind.GroundPass, top, bot, 2.8, top.style.grappling, bot.style.grappling * 1.05, 0, 'PASS THE GUARD', 'PASS', 'RECOVER');
      } else if (top.in.takedown && this.pos === GroundPos.Mount) {
        this.subName = 'ARM-TRIANGLE CHOKE';
        top.stats.subAttempts++;
        top.spendMove();
        this.phase = GPhase.Submission; this.phaseTime = 0;
        this.begin(StruggleKind.Submission, top, bot, 5.5, top.style.grappling, bot.style.grappling, 0.04 - bot.staminaFrac * 0.04, 'ARM-TRIANGLE CHOKE', 'SQUEEZE', 'ESCAPE');
        M.notify(top, 'SUBMISSION ATTEMPT!', 1);
        return;
      } else if (top.in.escape) { top.spendMove(); M.notify(top, 'STANDS UP', 0); this.standBoth(); return; }
      else if (bot.in.escape) {
        bot.spendMove();
        const mount = this.pos === GroundPos.Mount;
        this.begin(StruggleKind.GetUp, bot, top, 2.8, bot.style.wrestling * (mount ? 0.85 : 1.05), top.style.grappling, mount ? -0.06 : 0, 'GET BACK UP', 'STAND UP', 'PIN DOWN');
      } else if (bot.in.clinch) {
        bot.spendMove();
        const mount = this.pos === GroundPos.Mount;
        this.begin(StruggleKind.Sweep, bot, top, 2.8, bot.style.grappling * (mount ? 0.8 : 1.0), top.style.wrestling, mount ? -0.08 : 0, 'SWEEP', 'SWEEP', 'BASE OUT');
      } else if (bot.in.takedown && this.pos === GroundPos.Guard) {
        this.subName = MU.rand() < 0.5 ? 'TRIANGLE CHOKE' : 'ARMBAR';
        bot.stats.subAttempts++;
        bot.spendMove();
        this.phase = GPhase.Submission; this.phaseTime = 0;
        this.begin(StruggleKind.Submission, bot, top, 5.5, bot.style.grappling, top.style.grappling, -0.02, this.subName, 'LOCK IT IN', 'POSTURE OUT');
        M.notify(bot, 'SUBMISSION ATTEMPT!', 1);
        return;
      }
    }
    this.stall += dt;
    if (this.inactivity > 18 || (this.stall > 22 && (!this.cur || this.cur.done))) { this.refereeReset(); return; }
    this.poseTop(top, bot, 1);
    this.poseBottom(bot, top, 1);
    // struggle feedback: bodies shift toward the winner
    if (this.cur && !this.cur.done) {
      const v = this.cur.value;
      if (this.cur.kind === StruggleKind.GetUp || this.cur.kind === StruggleKind.Sweep) {
        const k = v * 0.5 + 0.5;
        bot.gp.pelvisPos = bot.gp.pelvisPos.add(V3.Y.mul(0.12 * k * bot.S));
        bot.gp.lean += 0.4 * k;
      }
      if (this.cur.kind === StruggleKind.GroundPass)
        top.gp.pelvisPos = top.gp.pelvisPos.add(this.axis.mul(0.12 * Math.max(0, v))).add(V3.cross(V3.Y, this.axis).mul(0.1 * v));
    }
  }

  poseSubmission(dt) {
    const s = this.cur, sa = s.att, sd = s.def, top = this.att, bot = this.def, A = this.axis;
    this.poseTop(top, bot, 1);
    this.poseBottom(bot, top, 1);
    const v = MU.clamp01(s.value * 0.5 + 0.5);
    const lat = V3.cross(V3.Y, A);
    if (sa === bot) {
      // triangle / armbar from guard: legs climb high around the head, pull the posture down
      const g = bot.gp, th = top.headPos;
      g.footLPos = th.sub(A.mul(0.12)).add(lat.mul(0.10)).add(V3.Y.mul(0.05));
      g.footRPos = th.sub(A.mul(0.12)).sub(lat.mul(0.10)).add(V3.Y.mul(0.08));
      g.kneeL = lat.add(V3.Y); g.kneeR = lat.neg().add(V3.Y);
      g.legDrive = 1.3;
      g.handLPos = th.add(lat.mul(0.08)).sub(A.mul(0.05)); g.handRPos = th.sub(lat.mul(0.08)).sub(A.mul(0.05));
      this.setGrip(0, bot.P(Part.FArmL), bot.P(Part.FArmL).capB, top.P(Part.Head), new V3(0, -0.05, -0.06), 0.3 + 0.7 * v, 350);
      this.setGrip(1, bot.P(Part.ShinL), bot.ankleInShin, top.P(Part.Head), new V3(0.05, -0.1, -0.05), 0.3 + 0.7 * v, 450);
      top.gp.pelvisPos = top.gp.pelvisPos.sub(V3.Y.mul(0.10 * v));
      top.gp.lean = 0.38 + 0.5 * v;
    } else {
      // arm-triangle from mount: lean forward, arms around the head
      const g = top.gp, bh = bot.headPos;
      g.lean = 0.9 * (0.4 + 0.6 * v);
      g.pelvisPos = g.pelvisPos.add(A.mul(0.1 * v)).sub(V3.Y.mul(0.06 * v));
      g.handLPos = bh.add(lat.mul(0.08)).sub(V3.Y.mul(0.04));
      g.handRPos = bh.sub(lat.mul(0.08)).sub(V3.Y.mul(0.04));
      this.setGrip(0, top.P(Part.FArmL), top.P(Part.FArmL).capB, bot.P(Part.Head), new V3(0.06, -0.04, 0), 0.4 + 0.6 * v, 300);
      this.setGrip(1, top.P(Part.FArmR), top.P(Part.FArmR).capB, bot.P(Part.Head), new V3(-0.06, -0.04, 0), 0.4 + 0.6 * v, 300);
    }
    sd.gp.drive = 1;
  }
}
