'use strict';
// KINETIC CAGE mobile - active ragdoll fighter (port of Fighter.cs): skeleton, muscles, balance, footwork,
// guards, head movement, strikes, stamina / guard-meter / repeat-strike rules.

const Part = { Pelvis: 0, Abdomen: 1, Chest: 2, Head: 3, UArmL: 4, FArmL: 5, UArmR: 6, FArmR: 7, ThighL: 8, ShinL: 9, FootL: 10, ThighR: 11, ShinR: 12, FootR: 13, Count: 14 };
const FState = { Active: 0, Down: 1, GettingUp: 2, KO: 3 };

class FootCtl {
  constructor() { this.plant = V3.ZERO; this.yaw = 0; this.stepping = false; this.t = 0; this.dur = 0.2; this.lift = 0; this.from = V3.ZERO; this.to = V3.ZERO; this.fromYaw = 0; this.toYaw = 0; this.cur = V3.ZERO; this.curYaw = 0; this.override = false; }
}

// full-body targets supplied by the grapple system
class GrapplePose {
  constructor() { this.pelvisPos = V3.ZERO; this.pelvisRot = Q.ID; this.handLPos = V3.ZERO; this.handRPos = V3.ZERO; this.poleL = V3.ZERO; this.poleR = V3.ZERO;
    this.footLPos = V3.ZERO; this.footRPos = V3.ZERO; this.kneeL = V3.ZERO; this.kneeR = V3.ZERO; this.footLRot = Q.ID; this.footRRot = Q.ID; this.lookAt = V3.ZERO; this.reset(); }
  reset() {
    this.active = false; this.support = this.horiz = this.orient = this.chest = 1; this.twist = this.lean = this.side = 0;
    this.handL = this.handR = this.footLSet = this.footRSet = this.look = false; this.drive = this.armDrive = this.legDrive = 1;
    this.allowStrikes = this.allowKnees = this.groundMode = false;
  }
}

class FightStats {
  constructor() {
    this.thrown = 0; this.landed = 0; this.significant = 0; this.head = 0; this.bodyShots = 0; this.legs = 0; this.knockdowns = 0;
    this.tdAttempts = 0; this.takedowns = 0; this.subAttempts = 0; this.blocked = 0;
    this.moves = 0; this.guardBreaks = 0; this.mashPresses = 0;
    // strikes taken on a part already at 0 health: [0] left leg, [1] right leg, [2] body, [3] head (3rd ends it)
    this.injuryHits = [0, 0, 0, 0];
    this.damage = 0; this.control = 0; this.maxBurned = 0;
    this.rDamage = [0, 0, 0, 0, 0, 0]; this.rControl = [0, 0, 0, 0, 0, 0]; this.rSig = [0, 0, 0, 0, 0, 0]; this.rKD = [0, 0, 0, 0, 0, 0]; this.rTD = [0, 0, 0, 0, 0, 0];
  }
}

// stamina rules: every fighter starts with a 425-point fight max plus a cardio bonus; every move burns it for the
// rest of the fight (1 point, 5 under half stamina, + repeat penalty), at 0 the fighter gasses out and loses
const FX = { CostScale: 3, RegenBase: 30, RegenScale: 0.35, GuardMax: 10, GuardRecover: 4, RepeatFree: 5 };

function basisXY(x, y) {
  y = y.norm();
  x = x.sub(y.mul(x.dot(y))).norm();
  if (x.lenSq() < 0.5) x = Math.abs(y.x) < 0.9 ? y.cross(V3.X).norm() : y.cross(V3.Z).norm();
  return Q.fromBasis(x, y, x.cross(y));
}
function twoBone(a, t, l1, l2, pole) {
  const d = t.sub(a), dist = d.len();
  const dir = dist > 1e-5 ? d.div(dist) : V3.Z;
  const D = MU.clamp(dist, Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.998);
  const end = a.addScaled(dir, D);
  let perp = pole.sub(dir.mul(pole.dot(dir)));
  if (perp.lenSq() < 1e-6) { perp = dir.cross(V3.Y); if (perp.lenSq() < 1e-6) perp = dir.cross(V3.X); }
  perp = perp.norm();
  const cosA = MU.clamp((l1 * l1 + D * D - l2 * l2) / (2 * l1 * D), -1, 1), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  return { mid: a.addScaled(dir, l1 * cosA).addScaled(perp, l1 * sinA), end: end, dir: dir, perp: perp };
}

class Fighter {
  constructor(index, style, world, origin, yaw) {
    this.index = index; this.style = style; this.name = style.name;
    this.isCpu = false; this.match = null; this.opp = null;
    this.leadSign = style.southpaw ? -1 : 1;
    this.S = style.heightCm / 180; this.M = style.weightKg;
    this.startMax = style.fightStamina; this.maxStamina = this.startMax; this.stamina = this.maxStamina;
    this.guard = FX.GuardMax; this.guardBroken = false; this.guardIdle = 5;
    this.lastStrikeDef = null; this.sameStreak = 0; this.lastMoveCost = 0; this.moveCostFlash = 0;
    this.headRef = V3.ZERO; this.refInit = false; this.heelCur = [0, 0]; this.headIn = V2.ZERO;
    this.B = new Array(Part.Count); this.joints = [];
    this.yaw = yaw; this.root = origin; this.rootVel = V3.ZERO; this.moveWorld = V3.ZERO;
    this.in = new FighterInput();
    this.feet = [new FootCtl(), new FootCtl()];
    this.active = [];
    this.bufLimb = -1; this.bufTime = 0; this.bufHook = this.bufUpper = this.bufBody = this.bufBlock = false;
    this.blocking = false; this.lowBlock = false;
    this.gp = new GrapplePose();
    this.state = FState.Active; this.stateTime = 0; this.downDuration = 0; this.getUpStartH = 0;
    this.time = 0; this.bounce = 0;
    this.headHP = 100; this.bodyHP = 100; this.legHPL = 100; this.legHPR = 100;
    this.daze = 0; this.stagger = 0; this.flinch = 0; this.rocked = false; this.conscious = true; this.liverTimer = -1;
    this.fencingTime = 0; this.fencingLeft = false; this.lastHitTime = -10; this.lastStrikeTime = -10;
    this.headAngVelBefore = V3.ZERO; this.headVelBefore = V3.ZERO;
    this.stats = new FightStats();
    this.counterWindow = 0; this.regenDelay = 0; this.headMoveAmount = 0; this.trailTimer = 0;
    this.trails = [[], [], [], []]; this.damageFlash = 0;
    this.legBase = V3.ZERO;
    this.visuals = [];
    this.build(world, origin, yaw);
  }

  makeBody(p, center, a, b, r, mass, iscale) {
    const bd = new Body(); bd.pos = center; bd.setup(mass, a, b, r, iscale); bd.owner = this; bd.part = p; this.B[p] = bd; return bd;
  }
  makeJoint(name, a, b, anchor, hinge, compliance, maxTorque, damping) {
    const j = new Joint();
    j.name = name; j.a = a; j.b = b; j.la = anchor.sub(a.pos); j.lb = anchor.sub(b.pos); j.hinge = hinge;
    j.compliance = compliance; j.maxTorque = maxTorque * (this.M / 77); j.damping = damping;
    this.joints.push(j); return j;
  }

  build(world, origin, yaw) {
    const s = this.S, M = this.M, st = this.style;
    const armK = (st.heightCm + st.reachCm) / st.heightCm;
    const ankleY = 0.085 * s, kneeY = 0.50 * s, hipY = 0.92 * s, hipX = 0.095 * s;
    const pelvisY = 0.975 * s, spineLowY = 1.06 * s, abdY = 1.14 * s, spineUpY = 1.22 * s, chestY = 1.36 * s;
    const shoulderY = 1.45 * s, shoulderX = 0.19 * s, neckY = 1.52 * s, headY = 1.645 * s;
    this.upperArmLen = 0.285 * s * armK; this.foreArmLen = 0.30 * s * armK;
    const elbowY = shoulderY - this.upperArmLen, fistY = elbowY - this.foreArmLen;
    this.thighLen = hipY - kneeY; this.shinLen = kneeY - ankleY;
    this.ankleH = ankleY; this.restPelvisY = pelvisY;
    const footR = 0.032 * s, footZ = 0.05 * s;
    const pelvis = this.makeBody(Part.Pelvis, new V3(0, pelvisY, 0), new V3(-0.07 * s, 0, 0), new V3(0.07 * s, 0, 0), 0.085 * s, 0.145 * M, 1.4);
    const abd = this.makeBody(Part.Abdomen, new V3(0, abdY, 0), new V3(-0.06 * s, 0, 0), new V3(0.06 * s, 0, 0), 0.078 * s, 0.13 * M, 1.4);
    const chest = this.makeBody(Part.Chest, new V3(0, chestY, 0), new V3(-0.095 * s, 0, 0), new V3(0.095 * s, 0, 0), 0.088 * s, 0.22 * M, 1.3);
    const head = this.makeBody(Part.Head, new V3(0, headY, 0), V3.ZERO, V3.ZERO, 0.10 * s, 0.07 * M, 1.25);
    const ua = [], fa = [], th = [], sh = [], ft = [];
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? 1 : -1;
      ua[side] = this.makeBody(side === 0 ? Part.UArmL : Part.UArmR, new V3(sx * shoulderX, (shoulderY + elbowY) / 2, 0),
        new V3(0, this.upperArmLen / 2 - 0.03 * s, 0), new V3(0, -this.upperArmLen / 2 + 0.02 * s, 0), 0.042 * s, 0.028 * M, 1.7);
      fa[side] = this.makeBody(side === 0 ? Part.FArmL : Part.FArmR, new V3(sx * shoulderX, (elbowY + fistY) / 2, 0),
        new V3(0, this.foreArmLen / 2 - 0.03 * s, 0), new V3(0, -this.foreArmLen / 2, 0), 0.046 * s, 0.022 * M, 1.7);
      th[side] = this.makeBody(side === 0 ? Part.ThighL : Part.ThighR, new V3(sx * hipX, (hipY + kneeY) / 2, 0),
        new V3(0, this.thighLen / 2 - 0.04 * s, 0), new V3(0, -this.thighLen / 2 + 0.03 * s, 0), 0.062 * s, 0.105 * M, 1.5);
      sh[side] = this.makeBody(side === 0 ? Part.ShinL : Part.ShinR, new V3(sx * hipX, (kneeY + ankleY) / 2, 0),
        new V3(0, this.shinLen / 2 - 0.03 * s, 0), new V3(0, -this.shinLen / 2 + 0.02 * s, 0), 0.046 * s, 0.047 * M, 1.5);
      ft[side] = this.makeBody(side === 0 ? Part.FootL : Part.FootR, new V3(sx * hipX, footR, footZ),
        new V3(0, 0, -0.075 * s), new V3(0, 0, 0.075 * s), footR, 0.016 * M, 2.0);
      ft[side].friction = 0.9; ft[side].staticFriction = 1.1;
    }
    this.shoulderL = new V3(shoulderX, shoulderY - chestY, 0); this.shoulderR = new V3(-shoulderX, shoulderY - chestY, 0);
    this.hipL = new V3(hipX, hipY - pelvisY, 0); this.hipR = new V3(-hipX, hipY - pelvisY, 0);
    this.ankleInShin = new V3(0, -this.shinLen / 2, 0);
    this.eyeLocal = new V3(0, 0.02 * s, 0.07 * s);

    let j = this.jSpineLow = this.makeJoint('spineLow', pelvis, abd, new V3(0, spineLowY, 0), false, 1.2e-5, 450, 16);
    j.boneAxisB = V3.Y; j.coneAxisA = V3.Y; j.swingMax = 0.5; j.twistMin = -0.45; j.twistMax = 0.45;
    j = this.jSpineUp = this.makeJoint('spineUp', abd, chest, new V3(0, spineUpY, 0), false, 1.2e-5, 380, 16);
    j.boneAxisB = V3.Y; j.coneAxisA = V3.Y; j.swingMax = 0.55; j.twistMin = -0.5; j.twistMax = 0.5;
    j = this.jNeck = this.makeJoint('neck', chest, head, new V3(0, neckY, 0), false, 2e-5, 110, 9);
    j.boneAxisB = V3.Y; j.coneAxisA = new V3(0, 1, 0.12).norm(); j.swingMax = 0.85; j.twistMin = -1.2; j.twistMax = 1.2;
    for (let side = 0; side < 2; side++) {
      const sx = side === 0 ? 1 : -1;
      const shj = this.makeJoint(side === 0 ? 'shoulderL' : 'shoulderR', chest, ua[side], new V3(sx * shoulderX, shoulderY, 0), false, 1.5e-5, 140, 7);
      shj.boneAxisB = new V3(0, -1, 0); shj.coneAxisA = new V3(0.35 * sx, -0.35, 0.87).norm(); shj.swingMax = 2.0; shj.twistMin = -1.3; shj.twistMax = 1.3;
      const elj = this.makeJoint(side === 0 ? 'elbowL' : 'elbowR', ua[side], fa[side], new V3(sx * shoulderX, elbowY, 0), true, 1.5e-5, 90, 5);
      elj.hingeMin = -2.6; elj.hingeMax = 0.05;
      // legs: slightly softer and better damped than the arms so step landings don't jolt the whole body
      const hip = this.makeJoint(side === 0 ? 'hipL' : 'hipR', pelvis, th[side], new V3(sx * hipX, hipY, 0), false, 2.2e-5, 500, 22);
      hip.boneAxisB = new V3(0, -1, 0); hip.coneAxisA = new V3(0.35 * sx, -0.45, 0.6).norm(); hip.swingMax = 1.66; hip.twistMin = -0.6; hip.twistMax = 0.6;
      const knee = this.makeJoint(side === 0 ? 'kneeL' : 'kneeR', th[side], sh[side], new V3(sx * hipX, kneeY, 0), true, 2.2e-5, 450, 22);
      knee.hingeMin = -0.05; knee.hingeMax = 2.5;
      const ank = this.makeJoint(side === 0 ? 'ankleL' : 'ankleR', sh[side], ft[side], new V3(sx * hipX, ankleY, 0), false, 3.7e-5, 180, 16);
      ank.boneAxisB = V3.Z; ank.coneAxisA = V3.Z; ank.swingMax = 0.75; ank.twistMin = -0.35; ank.twistMax = 0.35;
      if (side === 0) { this.jShL = shj; this.jElL = elj; this.jHipL = hip; this.jKneeL = knee; this.jAnkL = ank; }
      else { this.jShR = shj; this.jElR = elj; this.jHipR = hip; this.jKneeR = knee; this.jAnkR = ank; }
    }
    this.buildVisuals(spineLowY, spineUpY, neckY, shoulderY, shoulderX, elbowY, fistY, hipY, hipX, kneeY, ankleY, footR, footZ, pelvisY, abdY, chestY, headY);

    const q = Q.rotY(yaw);
    for (const bd of this.B) {
      bd.pos = origin.add(q.rotate(bd.pos)); bd.rot = q;
      bd.prevPos = bd.pos; bd.prevRot = bd.rot; bd.renderPos = bd.pos; bd.renderRot = bd.rot;
      world.bodies.push(bd);
    }
    for (const jj of this.joints) world.joints.push(jj);

    const supV = this.supV = new PointTarget(); supV.b = pelvis; supV.mode = 1; supV.compliance = 1.5e-5; supV.maxForce = M * 9.81 * 2.4; supV.maxDownForce = M * 9.81 * 0.9;
    const supH = this.supH = new PointTarget(); supH.b = pelvis; supH.mode = 2; supH.compliance = 8e-5; supH.maxForce = 900 * (M / 77);
    const supRot = this.supRot = new OrientTarget(); supRot.b = pelvis; supRot.compliance = 2e-6; supRot.maxTorque = 1100 * (M / 77);
    const supChest = this.supChest = new OrientTarget(); supChest.b = chest; supChest.compliance = 1.5e-5; supChest.maxTorque = 220 * (M / 77);
    supV.damping = 3900 * (M / 77); supH.damping = 1950 * (M / 77); supRot.damping = 210; supChest.damping = 90;
    world.pointTargets.push(supV, supH); world.orientTargets.push(supRot, supChest);

    for (let i = 0; i < 2; i++) { const f = this.feet[i]; f.plant = this.idealFoot(i === 0); f.yaw = this.idealFootYaw(i === 0); f.cur = f.plant; f.curYaw = f.yaw; }
  }

  // body-local geometry for the renderer: sticks (capsules) and balls, kind 0 body, 1 head (hidden in first person), 2 glove
  buildVisuals(spineLowY, spineUpY, neckY, shoulderY, shoulderX, elbowY, fistY, hipY, hipX, kneeY, ankleY, footR, footZ, pelvisY, abdY, chestY, headY) {
    const s = this.S, bodyC = this.style.bodyRGB, glove = this.style.gloveRGB, accent = this.style.accentRGB, stk = 0.031 * s;
    const V = this.visuals;
    // spec / gloss as in the Windows build: body 0.35/30, head 0.45/40, eyes 0.8/80, gloves 0.7/50, shorts band 0.3/24
    const stick = (p, a, b, ra, rb, c, kind, spec, gloss) => V.push({ part: p, type: 0, a: a, b: b, ra: ra, rb: rb, color: c, kind: kind || 0, spec: spec || 0.35, gloss: gloss || 30 });
    const ball = (p, c0, r, c, kind, spec, gloss) => V.push({ part: p, type: 1, a: c0, r: r, color: c, kind: kind || 0, spec: spec || 0.35, gloss: gloss || 30 });
    stick(Part.Pelvis, new V3(hipX, hipY - pelvisY, 0), new V3(-hipX, hipY - pelvisY, 0), stk * 1.25, stk * 1.25, accent, 0, 0.3, 24);
    stick(Part.Pelvis, new V3(0, hipY - pelvisY, 0), new V3(0, spineLowY - pelvisY, 0), stk * 1.1, stk * 1.1, bodyC);
    stick(Part.Abdomen, new V3(0, spineLowY - abdY, 0), new V3(0, spineUpY - abdY, 0), stk * 1.1, stk * 1.1, bodyC);
    stick(Part.Chest, new V3(0, spineUpY - chestY, 0), new V3(0, neckY - chestY, 0), stk * 1.1, stk * 1.05, bodyC);
    stick(Part.Chest, new V3(shoulderX, shoulderY - chestY, 0), new V3(-shoulderX, shoulderY - chestY, 0), stk, stk, bodyC);
    ball(Part.Head, V3.ZERO, 0.098 * s, bodyC, 1, 0.45, 40);
    stick(Part.Head, new V3(0, neckY - headY, 0), new V3(0, -0.05 * s, 0), stk * 0.8, stk * 0.8, bodyC, 1);
    const eyeC = new V3(0.03, 0.03, 0.035);
    ball(Part.Head, new V3(0.034 * s, 0.018 * s, 0.086 * s), 0.013 * s, eyeC, 1, 0.8, 80);
    ball(Part.Head, new V3(-0.034 * s, 0.018 * s, 0.086 * s), 0.013 * s, eyeC, 1, 0.8, 80);
    for (let side = 0; side < 2; side++) {
      const uc = (shoulderY + elbowY) / 2, fc = (elbowY + fistY) / 2, tc = (hipY + kneeY) / 2, sc = (kneeY + ankleY) / 2;
      const pu = side === 0 ? Part.UArmL : Part.UArmR, pf = side === 0 ? Part.FArmL : Part.FArmR;
      const pt = side === 0 ? Part.ThighL : Part.ThighR, ps = side === 0 ? Part.ShinL : Part.ShinR, pft = side === 0 ? Part.FootL : Part.FootR;
      stick(pu, new V3(0, shoulderY - uc, 0), new V3(0, elbowY - uc, 0), stk * 1.05, stk * 0.95, bodyC);
      stick(pf, new V3(0, elbowY - fc, 0), new V3(0, fistY - fc + 0.02 * s, 0), stk * 0.95, stk * 0.85, bodyC);
      ball(pf, new V3(0, fistY - fc, 0), 0.05 * s, glove, 2, 0.7, 50);
      stick(pt, new V3(0, hipY - tc, 0), new V3(0, kneeY - tc, 0), stk * 1.2, stk * 1.05, bodyC);
      stick(ps, new V3(0, kneeY - sc, 0), new V3(0, ankleY - sc, 0), stk * 1.05, stk * 0.9, bodyC);
      stick(pft, new V3(0, ankleY - footR, -footZ), new V3(0, -footR * 0.2, 0.08 * s), stk * 0.85, stk * 0.7, bodyC);
      stick(pft, new V3(0, ankleY - footR, -footZ), new V3(0, -footR * 0.3, -0.075 * s), stk * 0.8, stk * 0.7, bodyC);
    }
  }

  // ---------------- helpers ----------------
  P(p) { return this.B[p]; }
  get headPos() { return this.B[Part.Head].pos; }
  get pelvisPos() { return this.B[Part.Pelvis].pos; }
  get chestPos() { return this.B[Part.Chest].pos; }
  get leadIsLeft() { return this.leadSign > 0; }
  fist(left) { const fa = this.B[left ? Part.FArmL : Part.FArmR]; return fa.worldPoint(fa.capB); }
  ankle(left) { const sh = this.B[left ? Part.ShinL : Part.ShinR]; return sh.worldPoint(this.ankleInShin); }
  get forward() { return MU.dirFromYaw(this.yaw); }
  get leftDir() { return Q.rotY(this.yaw).rotate(V3.X); }
  get down() { return this.state === FState.Down || this.state === FState.KO; }
  get canAct() { return this.state === FState.Active && this.conscious; }
  get staminaFrac() { return MU.clamp01(this.stamina / Math.max(1, this.maxStamina)); }
  get tankFrac() { return MU.clamp01(this.maxStamina / Math.max(1, this.startMax)); }
  // points per second at rest: the original 30/s, 65% slower; cardio and body damage scale it
  get regenPerSec() { return FX.RegenBase * FX.RegenScale * this.style.cardio * (0.5 + 0.5 * this.bodyHP / 100); }
  get leadThigh() { return this.B[this.leadIsLeft ? Part.ThighL : Part.ThighR]; }
  useStamina(pct) { this.stamina = Math.max(0, this.stamina - pct * FX.CostScale); }

  // a move burns the fight max: 1, or 5 under half stamina, + repeat penalty; workout scales it
  burnMax(extra) {
    if (this.match && this.match.demo) return 0;
    const cost = ((this.staminaFrac < 0.5 ? 5 : 1) + extra) * this.style.burnMult;
    this.maxStamina = Math.max(0, this.maxStamina - cost);
    if (this.stamina > this.maxStamina) this.stamina = this.maxStamina;
    this.stats.moves++; this.stats.maxBurned += cost; this.lastMoveCost = cost;
    if (cost > 1) this.moveCostFlash = 1;
    return cost;
  }
  spendMove() { this.lastStrikeDef = null; this.sameStreak = 0; this.burnMax(0); }
  spendStrike(d) {
    if (d.type === StrikeType.Check) { this.lastStrikeDef = null; this.sameStreak = 0; return this.burnMax(0); }
    if (d === this.lastStrikeDef) this.sameStreak++; else { this.lastStrikeDef = d; this.sameStreak = 1; }
    return this.burnMax(Math.max(0, this.sameStreak - FX.RepeatFree));
  }
  nextRepeatPenalty(d) { return d === this.lastStrikeDef ? Math.max(0, this.sameStreak + 1 - FX.RepeatFree) : 0; }
  // power-struggle presses: a flat 1 point of the fight max per press (workout scales it)
  mashBurn(presses) {
    if (presses <= 0 || (this.match && this.match.demo)) return;
    this.lastStrikeDef = null; this.sameStreak = 0;
    const cost = presses * this.style.burnMult;
    this.maxStamina = Math.max(0, this.maxStamina - cost);
    if (this.stamina > this.maxStamina) this.stamina = this.maxStamina;
    this.stats.mashPresses += presses; this.stats.maxBurned += cost;
  }
  blockedHit() { this.guard = Math.max(0, this.guard - 1); this.guardIdle = 0; if (this.guard <= 0 && !this.guardBroken) this.breakGuard(); }
  breakGuard() {
    this.guardBroken = true; this.blocking = false; this.lowBlock = false; this.flinch = 1; this.stats.guardBreaks++;
    if (this.match) { this.match.notify(this, 'GUARD BROKEN!', 1); this.match.rumble(this, 0.6, 0.3); }
  }

  idealFoot(left) {
    const lead = left === this.leadIsLeft, planted = !this.style.moving;
    let w = planted ? 0.125 : 0.105, l = planted ? 0.25 : 0.21;
    if (this.style.guard === GuardType.Peekaboo) w += 0.02;
    if (this.style.guard === GuardType.PhillyShell || this.style.guard === GuardType.LongGuard) { l += 0.02; w -= 0.015; }
    const L = this.leadSign;
    const local = lead ? new V3(w * L, 0, l) : new V3(-w * L * 1.05, 0, -l * 0.95);
    const p = this.root.add(Q.rotY(this.yaw).rotate(local.mul(this.S))).add(this.rootVel.mul(0.09));
    return new V3(p.x, 0, p.z);
  }
  idealFootYaw(left) { return this.yaw + ((left === this.leadIsLeft) ? -0.21 : -0.72) * this.leadSign; }

  solveArm(left, target, pole, drive) {
    const chest = this.B[Part.Chest], sh = left ? this.jShL : this.jShR, el = left ? this.jElL : this.jElR;
    const Sp = chest.worldPoint(left ? this.shoulderL : this.shoulderR);
    const tb = twoBone(Sp, target, this.upperArmLen, this.foreArmLen, pole);
    const X = tb.dir.cross(tb.perp);
    const uw = basisXY(X, tb.mid.sub(Sp).neg()), fw = basisXY(X, tb.end.sub(tb.mid).neg());
    sh.target = chest.rot.conj().mul(uw); el.target = uw.conj().mul(fw);
    sh.drive = drive; el.drive = drive;
  }
  solveLeg(left, ankle, kneePole, footRot, drive) {
    const pelvis = this.B[Part.Pelvis];
    const hip = left ? this.jHipL : this.jHipR, knee = left ? this.jKneeL : this.jKneeR, ank = left ? this.jAnkL : this.jAnkR;
    const off = this.legBase.sub(pelvis.pos).clampLen(0.15 * this.S);
    const H = pelvis.pos.add(off).add(pelvis.rot.rotate(left ? this.hipL : this.hipR));
    const tb = twoBone(H, ankle, this.thighLen, this.shinLen, kneePole);
    const X = tb.perp.cross(tb.dir);
    const tw = basisXY(X, tb.mid.sub(H).neg()), sw = basisXY(X, tb.end.sub(tb.mid).neg());
    hip.target = pelvis.rot.conj().mul(tw); knee.target = tw.conj().mul(sw);
    const shin = this.B[left ? Part.ShinL : Part.ShinR];
    ank.target = shin.rot.conj().mul(footRot);
    hip.drive = drive; knee.drive = drive; ank.drive = drive;
  }
  setAllDrives(d) { for (const j of this.joints) j.drive = d; }

  // ---------------- per tick ----------------
  preStep(dt) {
    this.time += dt; this.stateTime += dt;
    const head = this.B[Part.Head];
    this.headAngVelBefore = head.angVel; this.headVelBefore = head.vel;
    if (!this.refInit) { this.headRef = head.pos; this.refInit = true; }
    this.headRef = MU.dampV(this.headRef, head.pos, 30, dt);
    this.updateStatus(dt);
    if (this.state === FState.KO) { this.koControl(dt); return; }
    if (this.gp.active) { if (this.state !== FState.Active) { this.state = FState.Active; this.stateTime = 0; } this.grappleControl(dt); return; }
    if (this.state === FState.Down) { this.downControl(dt); return; }
    this.standControl(dt);
  }

  updateStatus(dt) {
    const dazeDecay = this.rocked ? 0.07 : 0.12;
    if (this.time - this.lastHitTime > 1.5) this.daze = Math.max(0, this.daze - dazeDecay * dt);
    if (this.rocked && this.daze < 0.38) this.rocked = false;
    this.stagger = Math.max(0, this.stagger - dt * 1.8);
    this.flinch = Math.max(0, this.flinch - dt * 4);
    this.counterWindow = Math.max(0, this.counterWindow - dt);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 3);
    this.regenDelay = Math.max(0, this.regenDelay - dt);
    if (this.regenDelay <= 0 && this.active.length === 0) {
      let regen = this.regenPerSec;
      if (this.staminaFrac >= 0.5) regen *= 1.5;   // at or above the half line it refills 50% faster
      if (this.blocking) regen *= 0.5;
      if (this.rootVel.len() > 0.4) regen *= 0.7;
      if (this.gp.active) regen *= 0.6;
      this.stamina = Math.min(this.maxStamina, this.stamina + regen * dt);
    }
    if (this.stamina > this.maxStamina) this.stamina = this.maxStamina;
    if (this.headMoveAmount > 0.3) this.useStamina(1.6 * this.headMoveAmount * dt);
    this.moveCostFlash = Math.max(0, this.moveCostFlash - dt * 1.5);
    // guard meter: holding block drains 1/s, each blocked hit 1; refills 1/s after a second off the block
    if (this.blocking) { this.guard = Math.max(0, this.guard - dt); this.guardIdle = 0; }
    else { this.guardIdle += dt; if (this.guardIdle > 1) this.guard = Math.min(FX.GuardMax, this.guard + dt); }
    if (this.guard <= 0 && !this.guardBroken) this.breakGuard();
    if (this.guardBroken && this.guard >= FX.GuardRecover) { this.guardBroken = false; if (this.match) this.match.notify(this, 'GUARD BACK', 0); }
    if (this.liverTimer >= 0) {
      this.liverTimer -= dt;
      if (this.liverTimer < 0 && this.state === FState.Active && !this.gp.active) {
        if (this.match) this.match.notify(this, 'LIVER SHOT!', 1);
        this.knockdown(2.6 + MU.randRange(0, 1.5), true);
      }
    }
    if (this.fencingTime > 0) this.fencingTime -= dt;
  }

  knockdown(duration, conscious) {
    if (this.state === FState.KO) return;
    this.state = FState.Down; this.stateTime = 0; this.downDuration = duration;
    this.active.length = 0; this.bufLimb = -1;
    this.feet[0].override = this.feet[1].override = false;
    if (!conscious) this.conscious = false;
  }
  knockOut() {
    this.state = FState.KO; this.stateTime = 0; this.conscious = false; this.active.length = 0; this.gp.reset();
    if (MU.rand() < 0.35) { this.fencingTime = MU.randRange(1.2, 2.6); this.fencingLeft = MU.rand() < 0.5; }
  }
  koControl(dt) {
    this.supV.strength = this.supH.strength = this.supRot.strength = this.supChest.strength = 0;
    this.setAllDrives(0.035);
    if (this.fencingTime > 0 && this.stateTime > 0.05) {
      const chest = this.B[Part.Chest], up = chest.rot.rotate(V3.Y), fwd = chest.rot.rotate(V3.Z);
      const sp = chest.worldPoint(this.fencingLeft ? this.shoulderL : this.shoulderR);
      this.solveArm(this.fencingLeft, sp.add(up.mul(0.7).add(fwd.mul(0.6)).norm().mul(this.upperArmLen + this.foreArmLen)), fwd, 0.55);
    }
  }
  downControl(dt) {
    this.supV.strength = this.supH.strength = this.supRot.strength = this.supChest.strength = 0;
    this.setAllDrives(this.conscious ? 0.22 : 0.04);
    if (this.conscious && this.stateTime < 0.8) {
      // protective reflex: arms reach toward the ground
      const chest = this.B[Part.Chest];
      const reach = chest.vel.flat().norm().mul(0.4).add(new V3(0, -1, 0)).norm();
      const pole = reach.neg().add(V3.Y);
      this.solveArm(true, chest.worldPoint(this.shoulderL).add(reach.mul(0.55 * this.S)), pole, 0.35);
      this.solveArm(false, chest.worldPoint(this.shoulderR).add(reach.mul(0.55 * this.S)), pole, 0.35);
    }
    if (this.stateTime > this.downDuration && this.conscious && (!this.match || this.match.canGetUp(this))) this.beginGetUp();
  }
  beginGetUp() {
    this.state = FState.GettingUp; this.stateTime = 0;
    this.getUpStartH = this.B[Part.Pelvis].pos.y;
    this.root = this.B[Part.Pelvis].pos.flat(); this.rootVel = V3.ZERO;
    this.active.length = 0; this.gp.reset();
    const to = this.opp.pelvisPos.sub(this.pelvisPos).flat();
    if (to.len() > 0.1) this.yaw = MU.yawOf(to);
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i];
      f.plant = this.idealFoot(i === 0); f.yaw = this.idealFootYaw(i === 0); f.stepping = false; f.override = false; f.cur = f.plant; f.curYaw = f.yaw;
    }
  }

  // ---------------- standing control ----------------
  standControl(dt) {
    const pelvis = this.B[Part.Pelvis], chest = this.B[Part.Chest], head = this.B[Part.Head], st = this.style, S = this.S;
    let getUp = 1;
    if (this.state === FState.GettingUp) {
      getUp = MU.clamp01(this.stateTime / 1.7);
      if (this.stateTime > 1.7) { this.state = FState.Active; this.stateTime = 0; }
    }
    const canAct = this.state === FState.Active && this.conscious;
    let L = this.leadSign;
    const moving = st.moving;
    // facing
    const toOpp = this.opp.pelvisPos.sub(pelvis.pos).flat();
    if (toOpp.len() > 0.05) {
      let turn = (this.active.length > 0 ? 4.5 : 7.5) * dt;
      if (this.rocked) turn *= 0.6;
      this.yaw = MU.approachAngle(this.yaw, MU.yawOf(toOpp), turn);
    }
    const qYaw = Q.rotY(this.yaw), fwd = qYaw.rotate(V3.Z), left = qYaw.rotate(V3.X), up = V3.Y;
    let leadDir = left.mul(L);
    // stance switch
    if (canAct && this.in.switchStance && this.active.length === 0) {
      this.leadSign = -this.leadSign; L = this.leadSign; leadDir = left.mul(L);
      if (this.match) this.match.notify(this, this.leadSign > 0 ? 'ORTHODOX' : 'SOUTHPAW', 0);
    }
    // strikes
    this.blocking = canAct && this.in.block && !this.gp.active && !this.guardBroken;
    this.lowBlock = this.blocking && this.in.bodyMod;
    if (canAct) this.handleStrikeInput(dt);
    this.updateStrikes(dt);
    // movement
    const legF = 0.55 + 0.45 * Math.min(this.legHPL, this.legHPR) / 100;
    let speedK = st.moveSpeed * legF * (0.65 + 0.35 * this.staminaFrac);
    if (this.rocked) speedK *= 0.55;
    if (this.active.length > 0) speedK *= 0.45;
    if (this.blocking) speedK *= 0.75;
    if (!canAct) speedK *= 0.2;
    const mv = canAct ? this.moveWorld : V3.ZERO;
    const mf = mv.dot(fwd), ml = mv.dot(left);
    let desired = fwd.mul(mf * (mf > 0 ? 1.45 : 1.25)).add(left.mul(ml * (moving ? 1.5 : 1.25))).mul(speedK);
    if (this.rocked) desired = desired.add(new V3(Math.sin(this.time * 1.7), 0, Math.cos(this.time * 1.3)).mul(0.35));
    const accel = (moving ? 8.5 : 6.5) * st.moveMult * dt;
    this.rootVel = new V3(MU.approach(this.rootVel.x, desired.x, accel), 0, MU.approach(this.rootVel.z, desired.z, accel));
    this.root = this.root.addScaled(this.rootVel, dt);
    const pel = pelvis.pos.flat(), off = this.root.sub(pel), maxLead = 0.14 * S;
    if (off.len() > maxLead) this.root = pel.add(off.mul(maxLead / off.len()));
    const rr = this.root.len();
    if (rr > 4.0) { this.root = this.root.mul(4.0 / rr); this.rootVel = this.rootVel.mul(0.5); }
    // personal space
    const toO = this.opp.root.sub(this.root).flat(), dO = toO.len(), minD = 0.5 * S;
    if (dO < minD && dO > 1e-4) this.root = this.root.sub(toO.mul((minD - dO) / dO * 0.5));

    // pose
    const t = this.time, fatigue = 1 - this.staminaFrac;
    let pelvisH = this.restPelvisY - (moving ? 0.045 : 0.06) * S;
    let bladeYaw = -0.52, spineLean = 0.10, spineTwist = 0, spineSide = 0, neckPitch = 0.12;
    let offX = 0, offZ = 0;   // facing frame: x left, z forward
    const pelvisPitch = 0.06, pelvisRoll = 0;
    if (st.guard === GuardType.PhillyShell) { bladeYaw = -0.70; spineTwist = -0.10 * L; spineSide = -0.07 * L; neckPitch = 0.2; }
    else if (st.guard === GuardType.Peekaboo) { bladeYaw = -0.36; pelvisH -= 0.05 * S; spineLean += 0.13; }
    else if (st.guard === GuardType.LongGuard) { bladeYaw = -0.66; spineLean += 0.02; }
    if (moving) { this.bounce = Math.sin(t * 2 * Math.PI * 2.1); pelvisH += 0.013 * S * this.bounce * (0.6 + 0.4 * this.staminaFrac); }
    spineLean += 0.012 * Math.sin(t * 2 * Math.PI * 0.32) * (1 + 2.5 * fatigue);
    spineLean += 0.06 * fatigue;
    spineLean += 0.05 * MU.clamp(this.rootVel.dot(fwd), -1.5, 1.5);
    // head movement: big committed slips, ducks and pulls (head travels ~0.4 m); input smoothed
    const hm = st.guard === GuardType.Peekaboo ? 1.15 : (moving ? 1.05 : 0.95);
    let hraw = canAct ? this.in.head : V2.ZERO;
    if (st.guard === GuardType.Peekaboo && canAct && hraw.len() < 0.1) {
      const ph = Math.sin(t * 2 * Math.PI * 0.65);
      hraw = new V2(0.16 * ph, -0.10 * Math.abs(ph));
    }
    const hr = 13 * st.moveMult;
    this.headIn = new V2(MU.damp(this.headIn.x, hraw.x, hr, dt), MU.damp(this.headIn.y, hraw.y, hr, dt));
    const hx = this.headIn.x * hm, hy = this.headIn.y * hm;
    this.headMoveAmount = Math.abs(this.in.head.x) + Math.abs(this.in.head.y);
    spineSide += -hx * 0.78; spineTwist += hx * 0.15; offX += -hx * 0.16 * S; pelvisH -= Math.abs(hx) * 0.06 * S; spineLean += Math.abs(hx) * 0.07;
    if (hy < 0) { const d = -hy; pelvisH -= d * 0.36 * S; spineLean += d * 0.56; offZ -= d * 0.08 * S; neckPitch -= d * 0.42; }
    else { spineLean -= hy * 0.60; offZ -= hy * 0.18 * S; neckPitch += hy * 0.14; pelvisH -= hy * 0.03 * S; }
    // blocking posture
    if (this.blocking) {
      neckPitch += 0.12; pelvisH -= 0.02 * S;
      if (this.lowBlock) spineLean += 0.12;
      if (st.guard === GuardType.PhillyShell && !this.lowBlock) { spineTwist += -0.22 * L; spineSide += -0.08 * L; }
    }
    // strike contributions
    let hipYaw = 0, sTwist = 0, sLean = 0, sSide = 0, sDrop = 0, sLunge = 0;
    for (const a of this.active) { const p = a.pose(); hipYaw += p[0]; sTwist += p[1]; sLean += p[2]; sSide += p[3]; sDrop += p[4]; sLunge += p[5]; }
    if (this.rocked) {
      const w = Math.min(1, this.daze);
      spineSide += 0.12 * w * Math.sin(t * 3.1);
      pelvisH -= 0.05 * S * w * (0.5 + 0.5 * Math.sin(t * 2.3));
      neckPitch -= 0.15 * w;
    }
    if (this.state === FState.GettingUp) {
      const k = MU.smoothStep(getUp), lowH = Math.max(this.getUpStartH, 0.42 * S);
      pelvisH = getUp < 0.45 ? MU.lerp(this.getUpStartH, lowH, getUp / 0.45) : MU.lerp(lowH, pelvisH, (getUp - 0.45) / 0.55);
      spineLean += (1 - k) * 0.6;
    }
    const pelvisTarget = this.root.add(up.mul(pelvisH - sDrop * S)).add(qYaw.rotate(new V3(offX, 0, offZ + sLunge * S)));
    const pelvisRot = Q.rotY(this.yaw + bladeYaw * L + hipYaw * L).mul(Q.rotX(pelvisPitch + sLean * 0.25)).mul(Q.rotZ(pelvisRoll - sSide * 0.35 * L));
    this.legBase = pelvisTarget;
    // supports
    let bal = st.balance * (this.conscious ? 1 : 0);
    if (this.rocked) bal *= 0.6;
    bal *= (1 - 0.75 * Math.min(1, this.stagger));
    bal *= legF;
    const B = this.B;
    const anyFoot = B[Part.FootL].grounded || B[Part.FootR].grounded || B[Part.ShinL].grounded || B[Part.ShinR].grounded;
    const groundK = anyFoot ? 1 : 0.35;
    this.supV.target = pelvisTarget; this.supH.target = pelvisTarget; this.supRot.target = pelvisRot;
    this.supH.targetVel = this.rootVel; this.supV.targetVel = V3.ZERO;
    this.supV.strength = MU.clamp(bal * groundK, 0, 1.3) * getUp;
    this.supH.strength = MU.clamp(bal * groundK * (1 - 0.6 * Math.min(1, this.stagger)), 0, 1.3) * getUp;
    this.supRot.strength = MU.clamp(bal, 0, 1.3) * (0.2 + 0.8 * getUp);
    this.supChest.strength = 0.6 * MU.clamp(bal, 0, 1.2) * getUp;
    // spine
    const totTwist = spineTwist + sTwist * L, totLean = spineLean + sLean * 0.75, totSide = spineSide + sSide * L * 0.65;
    this.jSpineLow.target = Q.rotY(totTwist * 0.4).mul(Q.rotX(totLean * 0.45)).mul(Q.rotZ(-totSide * 0.45));
    this.jSpineUp.target = Q.rotY(totTwist * 0.6).mul(Q.rotX(totLean * 0.55)).mul(Q.rotZ(-totSide * 0.55));
    this.supChest.target = pelvisRot.mul(this.jSpineLow.target).mul(this.jSpineUp.target);
    let muscle = (this.conscious ? 1 : 0.04) * (this.rocked ? 0.7 : 1) * (0.75 + 0.25 * this.staminaFrac);
    muscle *= 0.35 + 0.65 * getUp;
    this.jSpineLow.drive = this.jSpineUp.drive = muscle * (this.active.length > 0 ? 1.25 : 1);
    // neck: look at opponent
    let look = this.opp.headPos.sub(head.pos);
    if (look.lenSq() < 1e-4) look = fwd;
    let rel = chest.rot.conj().mul(Q.lookRotation(look, up).mul(Q.rotX(neckPitch)));
    const rv = rel.toRotVec();
    if (rv.len() > 1.0) rel = Q.fromRotVec(rv.mul(1 / rv.len()));
    this.jNeck.target = rel;
    this.jNeck.drive = muscle * (this.rocked ? 0.55 : 1);
    // arms
    const g = this.guardTargets(this.headRef, fwd, leadDir, up, fatigue);
    const leadArmLeft = this.leadIsLeft;
    let sLeadHand = null, sRearHand = null, sLeadLeg = null, sRearLeg = null;
    for (const a of this.active) { if (a.d.limb === 0) sLeadHand = a; else if (a.d.limb === 1) sRearHand = a; else if (a.d.limb === 2) sLeadLeg = a; else sRearLeg = a; }
    const armDrive = muscle * (this.blocking ? 1.25 : 1);
    if (sLeadHand) { const hp = this.handPath(sLeadHand, g.gLead, g.pLead, true, fwd, leadDir, up); this.solveArm(leadArmLeft, hp.target, hp.pole, armDrive * (1 + 0.75 * sLeadHand.activation)); }
    else this.solveArm(leadArmLeft, g.gLead, g.pLead, armDrive);
    if (sRearHand) { const hp = this.handPath(sRearHand, g.gRear, g.pRear, false, fwd, leadDir, up); this.solveArm(!leadArmLeft, hp.target, hp.pole, armDrive * (1 + 0.75 * sRearHand.activation)); }
    else this.solveArm(!leadArmLeft, g.gRear, g.pRear, armDrive);
    // legs / footwork
    let heel = moving ? 0.18 : 0.04;
    if (this.blocking) heel *= 0.6;
    this.updateFeet(dt, moving, getUp < 1);
    let pivotLead = 0, pivotRear = 0;
    for (const a of this.active) {
      const D = a.d;
      const k = a.phase === 0 ? 0.3 * a.t / D.wind : (a.phase === 1 ? 0.3 + 0.7 * a.extProgress : 1 - MU.smoothStep((a.t - D.wind - D.ext) / D.rec));
      if (D.isKick) { if (D.isLead) pivotRear += D.pivot * k; else pivotLead += D.pivot * k; }
      else if (D.limb === 1) pivotRear += D.pivot * k;
      else pivotLead += D.pivot * k;
    }
    const legDrive = muscle * (this.state === FState.GettingUp ? 1.2 : 1);
    for (let i = 0; i < 2; i++) {
      const leftFoot = i === 0, isLead = leftFoot === this.leadIsLeft;
      const ks = isLead ? sLeadLeg : sRearLeg;
      if (ks) {
        this.feet[i].override = true;
        const kp = this.kickPath(ks, i, fwd, left, up);
        this.solveLeg(leftFoot, kp.pos, kp.kneePole, kp.footRot, legDrive * (1.1 + 0.5 * ks.activation));
      } else {
        const f = this.feet[i];
        if (f.override) {
          f.override = false;
          f.stepping = true; f.t = 0; f.dur = 0.16; f.from = this.ankle(leftFoot).flat(); f.to = this.idealFoot(leftFoot);
          f.fromYaw = f.curYaw; f.toYaw = this.idealFootYaw(leftFoot); f.lift = 0.03;
        }
        const yawF = f.curYaw + (isLead ? pivotLead : pivotRear) * L;
        let hl = heel;
        if (isLead && sRearLeg) hl = 0.35;
        if (!isLead && sRearHand) hl = Math.max(hl, 0.45 * sRearHand.activation);
        this.heelCur[i] = MU.damp(this.heelCur[i], hl, 18, dt); hl = this.heelCur[i];
        const footDir = MU.dirFromYaw(yawF);
        const fr = Q.rotY(yawF).mul(Q.rotX(hl));
        const ank = f.cur.add(up.mul(this.ankleH + Math.sin(hl) * 0.10 * S));
        const kneePole = footDir.add(leadDir.mul(isLead ? 0.15 : -0.15)).add(up.mul(0.1));
        this.solveLeg(leftFoot, ank, kneePole, fr, legDrive);
      }
    }
    this.recordTrails(dt);
  }

  guardTargets(hp, fwd, lead, up, fatigue) {
    const s = this.S;
    const drop = fatigue * 0.10 * s + (this.rocked ? 0.07 * s : 0) + (this.guardBroken ? 0.08 * s : 0);
    const fl = this.flinch * 0.04 * s;
    const pt = (l, u, f) => hp.add(lead.mul(l)).add(up.mul(u)).add(fwd.mul(f));
    if (this.blocking && !this.lowBlock) {
      if (this.style.guard === GuardType.PhillyShell)
        return { gLead: pt(0.02 * s, -0.30 * s, 0.14 * s), gRear: pt(-0.08 * s, -0.02 * s, 0.09 * s), pLead: lead.sub(up.mul(0.4)), pRear: lead.mul(-0.3).sub(up).add(fwd.mul(0.4)) };
      return { gLead: pt(0.085 * s, 0.02 * s, 0.12 * s), gRear: pt(-0.085 * s, 0.02 * s, 0.11 * s), pLead: lead.mul(0.15).sub(up).add(fwd.mul(0.7)), pRear: lead.mul(-0.15).sub(up).add(fwd.mul(0.7)) };
    }
    if (this.lowBlock)
      return { gLead: pt(0.08 * s, -0.13 * s, 0.10 * s), gRear: pt(-0.08 * s, -0.13 * s, 0.10 * s), pLead: lead.mul(0.2).sub(up), pRear: lead.mul(-0.2).sub(up) };
    switch (this.style.guard) {
      case GuardType.PhillyShell:
        return { gLead: pt(-0.02 * s, -(0.40 * s + drop * 0.3), 0.20 * s), gRear: pt(-0.10 * s, -(0.03 * s + drop), 0.10 * s), pLead: lead.sub(up.mul(0.4)), pRear: lead.mul(-0.5).sub(up) };
      case GuardType.Peekaboo:
        return { gLead: pt(0.06 * s, -(0.03 * s + drop - fl), 0.16 * s), gRear: pt(-0.06 * s, -(0.03 * s + drop - fl), 0.15 * s), pLead: lead.mul(0.3).sub(up).add(fwd.mul(0.2)), pRear: lead.mul(-0.3).sub(up).add(fwd.mul(0.2)) };
      case GuardType.LongGuard:
        return { gLead: pt(0.07 * s, -(0.12 * s + drop), 0.50 * s), gRear: pt(-0.08 * s, -(0.10 * s + drop - fl), 0.12 * s), pLead: lead.mul(0.6).sub(up), pRear: lead.mul(-0.6).sub(up) };
      default:
        return { gLead: pt(0.10 * s, -(0.08 * s + drop - fl), 0.27 * s), gRear: pt(-0.09 * s, -(0.10 * s + drop - fl), 0.14 * s), pLead: lead.mul(0.7).sub(up).add(fwd.mul(0.1)), pRear: lead.mul(-0.7).sub(up) };
    }
  }

  handPath(a, guard, guardPole, leadHand, fwd, leadDir, up) {
    const s = this.S, side = leadHand ? leadDir : leadDir.neg();
    const imp = a.locked ? a.impact : this.impactPoint(a);
    let chamber, ctrl, sp;
    switch (a.d.type) {
      case StrikeType.Hook:
        chamber = guard.add(side.mul(0.10 * s)).sub(fwd.mul(0.03 * s)).add(up.mul(0.01 * s));
        ctrl = imp.add(side.mul(0.34 * s)).sub(fwd.mul(0.10 * s));
        sp = side.add(up.mul(0.35)).sub(fwd.mul(0.2));
        break;
      case StrikeType.Uppercut:
        chamber = guard.sub(up.mul(0.17 * s)).add(fwd.mul(0.03 * s)).add(side.mul(0.03 * s));
        ctrl = imp.sub(up.mul(0.26 * s)).sub(fwd.mul(0.04 * s));
        sp = up.neg().add(side.mul(0.35)).sub(fwd.mul(0.4));
        break;
      case StrikeType.Overhand:
        chamber = guard.add(up.mul(0.05 * s)).add(side.mul(0.06 * s)).sub(fwd.mul(0.08 * s));
        ctrl = imp.add(up.mul(0.25 * s)).add(side.mul(0.18 * s));
        sp = side.mul(0.8).add(up.mul(0.6));
        break;
      case StrikeType.GroundPunch:
        chamber = guard.add(up.mul(0.20 * s)).sub(fwd.mul(0.04 * s));
        ctrl = V3.lerp(chamber, imp, 0.5).add(up.mul(0.05 * s));
        sp = side.mul(0.8).add(up.mul(0.3));
        break;
      default:
        chamber = guard.sub(fwd.mul(0.03 * s)).sub(up.mul(0.01 * s));
        ctrl = V3.lerp(chamber, imp, 0.5).add(up.mul(0.02 * s));
        sp = side.mul(0.5).sub(up);
        break;
    }
    if (a.phase === 0) { const k = MU.smoothStep(a.t / a.d.wind); return { pole: V3.lerp(guardPole, sp, k), target: V3.lerp(guard, chamber, k) }; }
    if (a.phase === 1) { const k = a.extProgress, kk = k * k * (3 - 2 * k); return { pole: sp, target: MU.bezier(chamber, ctrl, imp, kk) }; }
    const r = MU.smoothStep((a.t - a.d.wind - a.d.ext) / a.d.rec);
    return { pole: V3.lerp(sp, guardPole, r), target: V3.lerp(imp, guard, r) };
  }

  kickPath(a, footIdx, fwd, left, up) {
    const s = this.S, leftLeg = footIdx === 0, kickSide = leftLeg ? left : left.neg();
    let imp = a.locked ? a.impact : this.impactPoint(a);
    const standAnkle = this.feet[footIdx].plant.add(up.mul(this.ankleH));
    const landing = this.idealFoot(leftLeg).add(up.mul(this.ankleH));
    const sweep = kickSide.neg().add(fwd.mul(0.35)).norm();
    let chamber, ctrl, kp, fr;
    switch (a.d.type) {
      case StrikeType.Teep:
        chamber = this.root.add(kickSide.mul(0.08 * s)).add(fwd.mul(0.20 * s)).add(up.mul(0.52 * s));
        ctrl = V3.lerp(chamber, imp, 0.5).add(up.mul(0.04 * s));
        kp = fwd.add(up.mul(0.8)); fr = Q.rotY(this.yaw).mul(Q.rotX(-0.35));
        break;
      case StrikeType.Knee:
        chamber = this.root.add(kickSide.mul(0.10 * s)).sub(fwd.mul(0.12 * s)).add(up.mul(0.32 * s));
        imp = imp.sub(up.mul(0.36 * s)).sub(fwd.mul(0.13 * s));
        ctrl = V3.lerp(chamber, imp, 0.5);
        kp = fwd.add(up.mul(0.6)); fr = Q.rotY(this.yaw).mul(Q.rotX(0.7));
        break;
      case StrikeType.Check:
        chamber = this.root.add(kickSide.mul(0.20 * s)).add(fwd.mul(0.15 * s)).add(up.mul(0.40 * s));
        imp = chamber; ctrl = chamber;
        kp = fwd.mul(0.5).add(kickSide.mul(0.7)).add(up.mul(0.3)); fr = Q.rotY(this.yaw + (leftLeg ? 0.6 : -0.6)).mul(Q.rotX(0.2));
        break;
      default: {
        const lvl = a.d.zone === Zone.Head ? 2 : (a.d.zone === Zone.Body ? 1 : 0);
        chamber = this.root.add(kickSide.mul(0.34 * s)).add(fwd.mul(0.06 * s)).add(up.mul(0.40 * s + lvl * 0.28 * s));
        ctrl = imp.sub(sweep.mul(0.55 * s)).add(up.mul(0.10 * s));
        kp = fwd.mul(0.3).add(up.mul(0.9)).add(sweep.mul(0.4)); fr = Q.rotY(MU.yawOf(sweep)).mul(Q.rotX(0.6));
      }
    }
    let p, kneePole;
    if (a.phase === 0) { const k = MU.smoothStep(a.t / a.d.wind); p = V3.lerp(standAnkle, chamber, k); kneePole = V3.lerp(fwd, kp, k); }
    else if (a.phase === 1) { const k = a.extProgress; p = MU.bezier(chamber, ctrl, imp, k * k * (3 - 2 * k)); kneePole = kp; }
    else {
      const r = (a.t - a.d.wind - a.d.ext) / a.d.rec;
      p = r < 0.5 ? V3.lerp(imp, chamber, MU.smoothStep(r * 2)) : V3.lerp(chamber, landing, MU.smoothStep((r - 0.5) * 2));
      kneePole = V3.lerp(kp, fwd, MU.smoothStep(r));
      this.feet[footIdx].plant = landing.flat();
    }
    return { pos: p, kneePole: kneePole, footRot: fr };
  }

  impactPoint(a) {
    const o = this.opp, up = V3.Y, D = a.d;
    let p;
    const origin = D.isHand ? this.B[Part.Chest].worldPoint((D.limb === 0) === this.leadIsLeft ? this.shoulderL : this.shoulderR) : this.pelvisPos;
    if (D.zone === Zone.Body) {
      if (D.type === StrikeType.Straight || D.type === StrikeType.Teep || D.type === StrikeType.Knee) p = V3.lerp(o.P(Part.Chest).pos, o.P(Part.Abdomen).pos, 0.65);
      else p = o.P(Part.Abdomen).pos.add(up.mul(0.04 * o.S));
    } else if (D.zone === Zone.Legs) p = o.leadThigh.pos.sub(up.mul(0.07 * o.S));
    else { p = o.headPos; if (D.type === StrikeType.Uppercut) p = p.sub(up.mul(0.04 * o.S)); }
    let dir;
    if (D.type === StrikeType.Roundhouse || D.type === StrikeType.Hook) {
      const side = (D.isLead === this.leadIsLeft) ? this.leftDir : this.leftDir.neg();
      dir = side.neg().add(this.forward.mul(0.35)).norm();
    } else dir = p.sub(origin).norm();
    return p.add(dir.mul(D.reach * this.S));
  }

  updateFeet(dt, moving, forcePlant) {
    for (let i = 0; i < 2; i++) {
      const f = this.feet[i];
      if (f.override) continue;
      if (f.stepping) {
        f.t += dt / f.dur;
        const k = MU.smoothStep(f.t);
        f.cur = V3.lerp(f.from, f.to, k).add(V3.Y.mul(f.lift * Math.sin(Math.min(1, f.t) * Math.PI)));
        f.curYaw = f.fromYaw + MU.wrapAngle(f.toYaw - f.fromYaw) * k;
        if (f.t >= 1) { f.stepping = false; f.plant = f.to; f.yaw = f.toYaw; f.cur = f.plant; f.curYaw = f.yaw; }
      } else { f.cur = f.plant; f.curYaw = f.yaw; }
      const phys = this.ankle(i === 0).flat();
      if (!f.stepping && V3.flatDist(phys, f.plant) > 0.22 * this.S) { f.plant = phys; f.cur = phys; }
    }
    const F = this.feet;
    const any = F[0].stepping || F[1].stepping || F[0].override || F[1].override;
    const allowSecond = moving && ((F[0].stepping && F[0].t > 0.55) || (F[1].stepping && F[1].t > 0.55));
    if (any && !allowSecond) return;
    const thr = (moving ? 0.06 : 0.095) * this.S;
    const err = [0, 0], yerr = [0, 0];
    for (let i = 0; i < 2; i++) {
      if (F[i].stepping || F[i].override) { err[i] = -1; continue; }
      err[i] = V3.flatDist(this.idealFoot(i === 0), F[i].plant);
      yerr[i] = Math.abs(MU.wrapAngle(this.idealFootYaw(i === 0) - F[i].yaw));
    }
    let pick = -1, best = 0;
    const vf = this.rootVel.dot(this.forward), vl = this.rootVel.dot(this.leftDir);
    for (let i = 0; i < 2; i++) {
      if (err[i] < 0) continue;
      if (!(err[i] > thr || yerr[i] > 0.45 || (forcePlant && err[i] > 0.04))) continue;
      let score = err[i] + yerr[i] * 0.1;
      const isLead = (i === 0) === this.leadIsLeft;
      if (vf > 0.2 && isLead) score += 0.05;
      if (vf < -0.2 && !isLead) score += 0.05;
      if (vl > 0.2 && i === 0) score += 0.05;
      if (vl < -0.2 && i === 1) score += 0.05;
      if (score > best) { best = score; pick = i; }
    }
    if (pick < 0) return;
    const ft = F[pick], to = this.idealFoot(pick === 0), dist = V3.flatDist(to, ft.plant);
    ft.stepping = true; ft.t = 0;
    ft.dur = MU.clamp(0.13 + dist * 0.35, 0.15, 0.30) * (moving ? 0.85 : 1.08) / this.style.moveMult;
    if (this.rocked) ft.dur *= 1.3;
    ft.from = ft.plant; ft.to = to; ft.fromYaw = ft.yaw; ft.toYaw = this.idealFootYaw(pick === 0);
    ft.lift = Math.min(0.10, 0.035 + dist * 0.12) * this.S;
  }

  // ---------------- strikes ----------------
  handleStrikeInput(dt) {
    const i = this.in;
    let limb = -1;
    if (i.leadPunch) limb = 0; else if (i.rearPunch) limb = 1; else if (i.leadKick) limb = 2; else if (i.rearKick) limb = 3;
    if (limb >= 0) { this.bufLimb = limb; this.bufTime = 0.25; this.bufHook = i.hookMod; this.bufUpper = i.upperMod; this.bufBody = i.bodyMod; this.bufBlock = i.block; }
    if (this.bufLimb < 0) return;
    this.bufTime -= dt;
    if (this.bufTime <= 0) { this.bufLimb = -1; return; }
    if (!this.canStart(this.bufLimb)) return;
    const d = this.select(this.bufLimb, this.bufHook, this.bufUpper, this.bufBody, this.bufBlock);
    if (!d) { this.bufLimb = -1; return; }
    this.startStrike(d);
    this.bufLimb = -1;
  }
  canStart(limb) {
    if (this.state !== FState.Active || !this.conscious) return false;
    if (this.active.length >= 2) return false;
    if (this.stamina < Math.min(2.5 * FX.CostScale, this.maxStamina * 0.5)) return false;
    for (const a of this.active) {
      if (a.d.limb === limb) return false;
      if (a.d.isKick || limb >= 2) { if (a.phase < 2) return false; }
      else if (a.phase === 0 || (a.phase === 1 && a.extProgress < 0.65)) return false;
    }
    return true;
  }
  select(limb, hook, upper, body, block) {
    const z = body ? Zone.Body : Zone.Head, gp = this.gp;
    const ground = gp.active && gp.groundMode, close = gp.active && gp.allowKnees;
    if (limb < 2) {
      if (ground) return StrikeDef.get(limb, hook ? StrikeType.Hook : StrikeType.GroundPunch, z);
      let t = StrikeType.Straight;
      if (hook && upper && limb === 1) t = StrikeType.Overhand;
      else if (hook) t = StrikeType.Hook;
      else if (upper) t = StrikeType.Uppercut;
      if (gp.active && t === StrikeType.Straight) t = StrikeType.Uppercut;
      return StrikeDef.get(limb, t, z);
    }
    if (ground) return null;
    if (close) return StrikeDef.get(limb, StrikeType.Knee, hook ? Zone.Head : Zone.Body);
    if (block && limb === 2) return StrikeDef.get(limb, StrikeType.Check, Zone.Legs);
    if (upper) return StrikeDef.get(limb, StrikeType.Teep, Zone.Body);
    if (hook) return StrikeDef.get(limb, StrikeType.Roundhouse, Zone.Head);
    if (body) return StrikeDef.get(limb, StrikeType.Roundhouse, Zone.Body);
    return StrikeDef.get(limb, StrikeType.Roundhouse, Zone.Legs);
  }
  startStrike(d) {
    const a = new ActiveStrike(d);
    let spd = (d.isHand ? this.style.handSpeed : 1) * (0.78 + 0.22 * this.staminaFrac);
    if (this.rocked) spd *= 0.8;
    if (this.counterWindow > 0 && d.isHand) spd *= 1.15;
    a.speed = spd;
    this.active.push(a);
    this.spendStrike(d);
    this.useStamina(d.stamina);
    this.regenDelay = 0.6;
    this.lastStrikeTime = this.time;
    if (d.type !== StrikeType.Check) this.stats.thrown++;
    if (this.match) this.match.onStrikeStart(this, a);
  }
  updateStrikes(dt) {
    for (let i = this.active.length - 1; i >= 0; i--) {
      const a = this.active[i], D = a.d;
      let sp = a.speed;
      if (D.type === StrikeType.Check && this.blocking && a.t > D.wind + D.ext * 0.5 && a.t < D.wind + D.ext) sp *= 0.3;
      a.t += dt * sp;
      if (!a.locked && a.t >= D.wind * 0.8) { a.impact = this.impactPoint(a); a.locked = true; }
      else if (a.locked && a.phase === 1 && !a.landed) a.impact = V3.lerp(a.impact, this.impactPoint(a), 0.12);
      if (a.done) {
        if (!a.landed && D.type !== StrikeType.Check) this.useStamina(D.stamina * 0.35);   // whiffs cost extra
        this.active.splice(i, 1);
      }
    }
  }
  strikeUsing(b) {
    const p = b.part;
    for (const a of this.active) {
      const leftLimb = a.d.isLead === this.leadIsLeft;
      if (a.d.isHand) { if (p === (leftLimb ? Part.FArmL : Part.FArmR)) return a; }
      else {
        if (p === (leftLimb ? Part.ShinL : Part.ShinR) || p === (leftLimb ? Part.FootL : Part.FootR)) return a;
        if (a.d.type === StrikeType.Knee && p === (leftLimb ? Part.ThighL : Part.ThighR)) return a;
      }
    }
    return null;
  }

  // ---------------- grapple-driven control ----------------
  grappleControl(dt) {
    const g = this.gp, pelvis = this.B[Part.Pelvis], chest = this.B[Part.Chest], head = this.B[Part.Head];
    const canAct = this.conscious;
    if ((canAct && g.allowStrikes) || (canAct && g.allowKnees)) this.handleStrikeInput(dt);
    this.updateStrikes(dt);
    this.blocking = canAct && this.in.block && g.allowStrikes && !this.guardBroken;
    const muscle = (this.conscious ? 1 : 0.04) * (0.75 + 0.25 * this.staminaFrac) * g.drive;
    this.supV.target = g.pelvisPos; this.supH.target = g.pelvisPos; this.supRot.target = g.pelvisRot;
    this.supH.targetVel = V3.ZERO; this.supV.targetVel = V3.ZERO;
    this.legBase = g.pelvisPos;
    this.supV.strength = g.support * (this.conscious ? 1 : 0.3);
    this.supH.strength = g.horiz;
    this.supRot.strength = g.orient;
    this.jSpineLow.target = Q.rotY(g.twist * 0.4).mul(Q.rotX(g.lean * 0.45)).mul(Q.rotZ(-g.side * 0.45));
    this.jSpineUp.target = Q.rotY(g.twist * 0.6).mul(Q.rotX(g.lean * 0.55)).mul(Q.rotZ(-g.side * 0.55));
    this.supChest.target = g.pelvisRot.mul(this.jSpineLow.target).mul(this.jSpineUp.target);
    this.supChest.strength = 0.5 * g.chest;
    this.jSpineLow.drive = this.jSpineUp.drive = muscle;
    const up = V3.Y;
    let look = (g.look ? g.lookAt : this.opp.headPos).sub(head.pos);
    if (look.lenSq() < 1e-4) look = chest.rot.rotate(V3.Z);
    const headW = Q.lookRotation(look, Math.abs(look.norm().y) > 0.9 ? chest.rot.rotate(V3.Z) : up);
    let rel = chest.rot.conj().mul(headW);
    const rv = rel.toRotVec();
    if (rv.len() > 1.0) rel = Q.fromRotVec(rv.mul(1 / rv.len()));
    this.jNeck.target = rel; this.jNeck.drive = muscle;
    const fwd = this.forward, left = this.leftDir, leadDir = left.mul(this.leadSign);
    let sl = null, sr = null, kl = null, kr = null;
    for (const a of this.active) { if (a.d.limb === 0) sl = a; else if (a.d.limb === 1) sr = a; else if (a.d.limb === 2) kl = a; else kr = a; }
    for (let side = 0; side < 2; side++) {
      const leftArm = side === 0, isLead = leftArm === this.leadIsLeft;
      const st = isLead ? sl : sr;
      const set = leftArm ? g.handL : g.handR;
      let gp = leftArm ? g.handLPos : g.handRPos, pole = leftArm ? g.poleL : g.poleR;
      const sideV = leftArm ? left : left.neg();
      if (!set) {
        gp = this.headRef.add(sideV.mul(0.08 * this.S)).sub(up.mul(0.06 * this.S)).add(chest.rot.rotate(V3.Z).mul(0.14 * this.S));
        pole = sideV.mul(0.4).sub(up);
      }
      if (this.blocking && !set) gp = this.headRef.add(sideV.mul(0.08 * this.S)).add(chest.rot.rotate(V3.Z).mul(0.11 * this.S)).add(up.mul(0.02 * this.S));
      if (st) { const hp = this.handPath(st, gp, pole, isLead, fwd, leadDir, up); this.solveArm(leftArm, hp.target, hp.pole, muscle * g.armDrive * (1 + 0.75 * st.activation)); }
      else this.solveArm(leftArm, gp, pole, muscle * g.armDrive);
    }
    if (!g.footLSet || !g.footRSet) { this.root = g.pelvisPos.flat(); this.rootVel = V3.ZERO; this.updateFeet(dt, false, false); }
    for (let i = 0; i < 2; i++) {
      const leftLeg = i === 0, isLead = leftLeg === this.leadIsLeft;
      const ks = isLead ? kl : kr;
      if (ks && g.allowKnees) {
        const kp = this.kickPath(ks, i, fwd, left, up);
        this.solveLeg(leftLeg, kp.pos, kp.kneePole, kp.footRot, muscle * 1.4);
        this.feet[i].override = true;
        continue;
      }
      this.feet[i].override = false;
      const set = leftLeg ? g.footLSet : g.footRSet;
      if (set) {
        const fp = leftLeg ? g.footLPos : g.footRPos;
        this.solveLeg(leftLeg, fp, leftLeg ? g.kneeL : g.kneeR, leftLeg ? g.footLRot : g.footRRot, muscle * g.legDrive);
        const f = this.feet[i]; f.plant = fp.flat(); f.cur = f.plant; f.stepping = false;
      } else {
        const f = this.feet[i];
        this.solveLeg(leftLeg, f.cur.add(up.mul(this.ankleH + 0.015)), MU.dirFromYaw(f.curYaw).add(up.mul(0.1)), Q.rotY(f.curYaw).mul(Q.rotX(0.15)), muscle * g.legDrive);
      }
    }
    this.recordTrails(dt);
  }

  recordTrails(dt) {
    this.trailTimer += dt;
    if (this.trailTimer < 1 / 60) return;
    this.trailTimer = 0;
    for (let i = 0; i < 4; i++) {
      const tr = this.trails[i];
      let act = false;
      for (const a of this.active) if (a.d.limb === i && a.phase === 1) act = true;
      if (act) {
        const leftLimb = (i === 0 || i === 2) === this.leadIsLeft;
        tr.push(i < 2 ? this.fist(leftLimb) : this.B[leftLimb ? Part.ShinL : Part.ShinR].pos);
        if (tr.length > 9) tr.shift();
      } else if (tr.length > 0) tr.shift();
    }
  }

  // ---------------- post physics ----------------
  postStep(dt) {
    if (this.state === FState.Active && !this.gp.active && this.stateTime > 0.6) {
      const pelvis = this.B[Part.Pelvis], chest = this.B[Part.Chest], head = this.B[Part.Head];
      const tilt = Math.acos(MU.clamp(chest.rot.rotate(V3.Y).y, -1, 1));
      if (pelvis.pos.y < 0.40 * this.S || head.pos.y < 0.5 * this.S || (tilt > 1.25 && pelvis.pos.y < 0.62 * this.S)) {
        this.knockdown(this.conscious ? 0.9 + this.daze * 1.5 : 99, this.conscious);
        if (this.match) this.match.onFall(this);
      }
    }
    if (this.state === FState.GettingUp && this.stateTime > 3.0) this.state = FState.Active;
  }
  snapshotRender() { for (const b of this.B) { b.renderPos = b.pos; b.renderRot = b.rot; } }
}
