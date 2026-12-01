'use strict';
// KINETIC CAGE mobile - CPU opponent (port of AI.cs). Uses the same input interface as a human player.

class AIController {
  constructor(f, m, difficulty, dummy) {
    this.f = f; this.M = m; this.diff = difficulty; this.dummy = dummy;
    const re = [0.42, 0.30, 0.22, 0.15];
    const de = [0.25, 0.45, 0.62, 0.78];
    const ag = [0.45, 0.6, 0.72, 0.82];
    const co = [0.3, 0.55, 0.75, 0.9];
    const ma = [2.1, 3.0, 3.9, 4.7];        // presses per second in mash struggles (halved: was 4.2 / 6.0 / 7.8 / 9.4)
    const di = [0.6, 0.85, 0.95, 1.0];      // how strictly it sticks to its fight-max budget
    const tr = [0.35, 0.15, 0.08, 0.05];    // how often it still attacks while under half stamina (5x cost)
    const fm = [-0.06, 0.02, 0.06, 0.09];   // stamina kept above the 50% line before starting offense
    const d = MU.clamp(difficulty, 0, 3);
    this.reaction = re[d]; this.defense = de[d]; this.aggression = ag[d]; this.comboSkill = co[d]; this.mashRate = ma[d];
    this.discipline = di[d]; this.tiredRestraint = tr[d]; this.floorMargin = fm[d];
    switch (f.style.base) {
      case FightBase.Boxer: this.desiredRange = 1.05; break;
      case FightBase.MuayThai: this.desiredRange = 1.22; break;
      case FightBase.Wrestler: this.desiredRange = 1.1; break;
      default: this.desiredRange = 1.15; break;
    }
    if (f.style.guard === GuardType.LongGuard) this.desiredRange += 0.08;
    if (f.style.guard === GuardType.Peekaboo) this.desiredRange -= 0.05;
    this.circleDir = 1; this.circleTimer = 0; this.attackCooldown = 0;
    this.combo = []; this.comboWait = 0;
    this.blockTimer = 0; this.slipTimer = 0; this.retreatTimer = 0; this.slipDir = V2.ZERO; this.lowBlock = false;
    this.reactAt = -1; this.threat = null; this.mashAcc = 0; this.grappleCooldown = 2; this.time = 0;
    this.checkTimer = 0; this.feintTimer = 0;
    this.burnRate = -1; this.lastBurned = -1; this.escapeCooldown = 0; this.stanceCooldown = 0;
  }

  onOpponentStrike(a) {
    if (this.dummy && this.diff < 1) return;
    if (MU.rand() > this.defense) return;
    this.threat = a;
    this.reactAt = this.time + this.reaction * MU.randRange(0.8, 1.25);
  }

  press(limb, hook, upper, body) {
    const i = this.f.in;
    if (limb === 0) i.leadPunch = true; else if (limb === 1) i.rearPunch = true; else if (limb === 2) i.leadKick = true; else i.rearKick = true;
    i.hookMod = hook; i.upperMod = upper; i.bodyMod = body;
  }
  static S(limb, mods) { return [limb, mods]; }   // mods: 1 hook, 2 upper, 4 body
  sel(s) { return this.f.select(s[0], (s[1] & 1) !== 0, (s[1] & 2) !== 0, (s[1] & 4) !== 0, false); }

  // 0..~1.5: how much offense the remaining fight max can afford (1 = on budget)
  pace() {
    const M = this.M, F = this.f;
    if (M.training || M.demo || this.dummy) return 1;
    const left = M.fightTimeLeft;
    if (left <= 0) return 1;
    const reserve = 15 + 0.05 * F.startMax;
    const budget = (F.maxStamina - reserve) / Math.max(15, left);   // fight-max points per second it can spend
    if (budget <= 0) return MU.lerp(1, 0.06, this.discipline);
    const k = MU.clamp(budget / Math.max(0.05, this.burnRate), 0.1, 1.5);
    return MU.lerp(1, k, this.discipline);
  }
  // under half stamina every move costs 5: hold back unless the opponent is hurt
  tiredGate(o) {
    if (this.f.staminaFrac >= 0.5) return 1;
    if (o.rocked || o.state === FState.Down || o.guardBroken) return Math.max(this.tiredRestraint, 0.45);
    return this.tiredRestraint;
  }
  opening(o) { return o.rocked || o.state === FState.Down || o.guardBroken; }
  // stamina (points) it may spend before it would drop under its comfort line
  spare(o) { const line = this.opening(o) ? 0.5 : 0.5 + this.floorMargin; return this.f.stamina - line * this.f.maxStamina; }
  static cost(d) { return d ? d.stamina * FX.CostScale * 1.2 : 0; }
  // keep only as much of the combo as it can throw while each strike still starts above half stamina
  trimCombo(o) {
    const spare = this.spare(o);
    let acc = 0, keep = 0;
    for (let i = 0; i < this.combo.length; i++) {
      if (acc > spare) break;   // this strike would start under the line
      keep++;
      acc += AIController.cost(this.sel(this.combo[i]));
    }
    if (spare < 0 && !(this.opening(o) && MU.rand() < this.tiredRestraint * 4)) keep = 0;
    if (keep < this.combo.length) this.combo.length = keep;
  }
  // would this strike pay the repeated-strike surcharge?
  repeats(s) { const d = this.sel(s); return d !== null && this.f.nextRepeatPenalty(d) > 0; }

  pickCombo() {
    for (let tries = 0; tries < 4; tries++) {
      this.pickComboOnce();
      if (this.combo.length === 0 || !this.repeats(this.combo[0]) || MU.rand() > this.comboSkill) break;
    }
    this.trimCombo(this.f.opp);
  }

  pickComboOnce() {
    const S = AIController.S, b = this.f.style.base, pool = [];
    this.combo = [];
    // generic boxing
    pool.push([S(0, 0)], [S(0, 0), S(1, 0)], [S(0, 0), S(1, 0), S(0, 1)], [S(1, 0), S(0, 1), S(1, 0)],
      [S(0, 0), S(0, 0), S(1, 0)], [S(0, 5), S(0, 1)], [S(0, 0), S(1, 2), S(0, 1)], [S(1, 4), S(0, 1)]);
    if (b !== FightBase.Boxer) pool.push([S(3, 0)], [S(0, 0), S(1, 0), S(3, 0)], [S(3, 4)], [S(0, 0), S(3, 1)], [S(2, 2)], [S(2, 0)]);
    if (b === FightBase.MuayThai) pool.push([S(1, 0), S(0, 1), S(3, 0)], [S(3, 4)], [S(3, 1)], [S(0, 0), S(3, 4)]);
    if (b === FightBase.Boxer) pool.push([S(0, 0), S(1, 0), S(0, 1), S(1, 0)], [S(0, 1), S(1, 2), S(0, 1)], [S(0, 4), S(0, 0), S(1, 0)]);
    // go after whatever is already out of health: every strike there counts toward the stoppage
    const o = this.f.opp;
    const oLead = o.leadIsLeft ? o.legHPL : o.legHPR;   // leg kicks land on the lead leg
    if (oLead <= 0 && b !== FightBase.Boxer) for (let k = 0; k < 4; k++) pool.push([S(2, 0)], [S(0, 0), S(3, 0)]);
    if (o.bodyHP <= 0) for (let k = 0; k < 3; k++) { pool.push([S(0, 4), S(1, 4)], [S(0, 5)]); if (b !== FightBase.Boxer) pool.push([S(3, 4)]); }
    if (o.headHP <= 0) for (let k = 0; k < 3; k++) pool.push([S(0, 0), S(1, 0)], [S(1, 0), S(0, 1)]);
    const c = pool[MU.randInt(0, pool.length)];
    let len = c.length;
    if (MU.rand() > this.comboSkill) len = Math.min(len, 1 + MU.randInt(0, 2));
    for (let i = 0; i < len; i++) this.combo.push(c[i]);
    this.comboWait = 0;
  }

  think(dt) {
    const F = this.f, M = this.M, In = F.in, o = F.opp, g = M.grapple, S = AIController.S;
    this.time += dt;
    In.moveIsWorld = true;
    const me = F.pelvisPos.flat(), op = o.pelvisPos.flat(), to = op.sub(me), dist = to.len();
    const dir = dist > 0.01 ? to.div(dist) : F.forward;
    const lat = V3.cross(V3.Y, dir);
    let move = V3.ZERO;
    this.grappleCooldown -= dt; this.attackCooldown -= dt; this.escapeCooldown -= dt;
    // ~12 s running average of how fast it is burning its fight max (points per second)
    const burned = F.stats.maxBurned;
    if (this.lastBurned < 0 || burned < this.lastBurned) { this.lastBurned = burned; if (this.burnRate < 0) this.burnRate = 0.5; }
    this.burnRate = this.burnRate * (1 - dt / 12) + (burned - this.lastBurned) / 12;
    this.lastBurned = burned;

    // ---- struggles: mash ----
    if (g.cur && !g.cur.done && (g.cur.att === F || g.cur.def === F)) {
      const losing = g.cur.att === F ? g.cur.value < 0 : g.cur.value > 0;
      let rate = this.mashRate * (losing ? 1.15 : 0.95) * MU.randRange(0.75, 1.25) * (0.6 + 0.4 * F.staminaFrac);
      if (this.dummy) rate *= 0.5;
      // every press burns 1 point of the fight max: only a submission (win or lose the fight) gets full effort
      // regardless of budget; other struggles are mashed in proportion to what the tank can afford
      if (!M.training && g.cur.kind !== StruggleKind.Submission) {
        rate *= Math.max(0.35, Math.min(1, this.pace()));
        if (F.maxStamina < 40) rate *= 0.4;
      }
      this.mashAcc += rate * dt;
      In.mash = Math.floor(this.mashAcc);
      this.mashAcc -= In.mash;
      this.setMove(V3.ZERO);
      return;
    }
    if (!F.canAct && F.state !== FState.GettingUp) { this.setMove(V3.ZERO); return; }

    // ---- dummy (training) ----
    if (this.dummy) {
      if (this.blockTimer > 0) { this.blockTimer -= dt; In.block = true; In.bodyMod = this.lowBlock; }
      if (this.reactAt > 0 && this.time >= this.reactAt && this.threat) { this.reactAt = -1; this.blockTimer = 0.5; this.lowBlock = this.threat.d.zone === Zone.Body; }
      if (me.len() > 2.5) move = me.neg().norm().mul(0.5);
      this.setMove(move);
      return;
    }

    const pace = this.pace(), tired = this.tiredGate(o), pt = pace * tired;

    // ---- grappling decisions ----
    if (g.busy) { this.thinkGrapple(dt, g, pt); return; }

    // ---- opponent down ----
    if (o.state === FState.Down || o.state === FState.GettingUp) {
      const pounce = F.style.base === FightBase.Wrestler || F.style.base === FightBase.Jiujitsu ? 0.9 : 0.45;
      if (o.state === FState.Down && o.conscious && this.grappleCooldown < 0) {
        this.grappleCooldown = 1.0;
        if (F.staminaFrac >= 0.55 && MU.rand() < pounce * this.aggression * Math.min(1, pt + 0.3)) {
          if (dist < 1.6) In.clinch = true; else move = dir;
        }
      } else if (dist < 1.3) move = dir.mul(-0.6);
      this.setMove(move);
      return;
    }

    // ---- defense reactions ----
    if (this.reactAt > 0 && this.time >= this.reactAt && this.threat) {
      this.reactAt = -1;
      const t = this.threat, r = MU.rand();
      if (t.d.zone === Zone.Legs && F.style.base === FightBase.MuayThai && r < 0.6 && this.diff >= 1 && F.staminaFrac >= 0.5) this.checkTimer = 0.35;
      else if (t.d.isHand && t.d.type === StrikeType.Straight && r < 0.45) { this.slipTimer = 0.32; this.slipDir = new V2(MU.rand() < 0.5 ? -1 : 1, -0.3); }
      else if (t.d.type === StrikeType.Hook && r < 0.35) { this.slipTimer = 0.35; this.slipDir = new V2(0, -1); }
      else if (t.d.isKick && r < 0.4) this.retreatTimer = 0.35;
      else if (F.guardBroken || F.guard < 2.5) {
        // guard meter nearly empty: don't lean on the block, move the head or get out
        if (t.d.isHand && MU.rand() < 0.6) { this.slipTimer = 0.34; this.slipDir = new V2(MU.rand() < 0.5 ? -1 : 1, -0.4); }
        else this.retreatTimer = 0.4;
      } else { this.blockTimer = 0.42 + MU.randRange(0, 0.2); this.lowBlock = t.d.zone === Zone.Body; }
      // counter
      if (MU.rand() < this.comboSkill * 0.6 * pt && this.spare(o) > 0) { this.pickCombo(); this.comboWait = 0.32 + this.reaction * 0.5; }
    }
    if (this.checkTimer > 0) { this.checkTimer -= dt; In.block = true; In.leadKick = this.checkTimer > 0.3; }
    if (this.blockTimer > 0) { this.blockTimer -= dt; In.block = true; In.bodyMod = this.lowBlock; }
    if (this.slipTimer > 0) { this.slipTimer -= dt; In.head = this.slipDir; }

    // ---- range management ----
    let range = this.desiredRange * F.S;
    const recovering = this.spare(o) < 0 && !this.opening(o);
    if (F.rocked || F.staminaFrac < 0.2) range += 0.5;
    else if (recovering) range += 0.45;                               // step out and breathe
    if (pace < 0.6) range += 0.25 * (0.6 - pace) / 0.6;               // over budget: fight at range
    this.circleTimer -= dt;
    if (this.circleTimer <= 0) { this.circleTimer = MU.randRange(1.0, 3.0); this.circleDir = MU.rand() < 0.5 ? -1 : 1; }
    const err = dist - range;
    move = move.add(dir.mul(MU.clamp(err * 2.2, -1, 1)));
    move = move.add(lat.mul(this.circleDir * (recovering ? 0.18 : 0.55)));   // slow feet regenerate faster
    if (this.retreatTimer > 0) { this.retreatTimer -= dt; move = dir.neg(); }
    // fence awareness: circle out
    if (me.len() > 3.2) {
      const c = me.norm().neg();
      move = move.add(c.mul(0.9));
      this.circleDir = lat.dot(c) >= 0 ? 1 : -1;
    }
    // rocked: tie up or run
    if (F.rocked && dist < 1.0 && this.grappleCooldown < 0 && MU.rand() < 0.3 * this.defense) { In.clinch = true; this.grappleCooldown = 3; }

    // ---- offense ----
    const inRange = dist < range + 0.3;
    if (this.combo.length > 0) {
      this.comboWait -= dt;
      let s = this.combo[0];
      if (this.comboWait <= 0 && F.canStart(s[0])) {
        // dropped under half stamina mid-combo: every further strike costs 5, so usually stop
        if (F.staminaFrac < 0.5 && MU.rand() > tired) { this.combo = []; this.attackCooldown = MU.randRange(0.8, 1.6); }
        else {
          // avoid the repeated-strike surcharge by switching hands / legs
          if (this.repeats(s) && MU.rand() < this.comboSkill) s = S(s[0] ^ 1, s[1]);
          this.press(s[0], (s[1] & 1) !== 0, (s[1] & 2) !== 0, (s[1] & 4) !== 0);
          this.combo.shift();
          this.comboWait = MU.randRange(0.02, 0.12) + (1 - this.comboSkill) * 0.1;
          if (this.combo.length === 0) this.attackCooldown = MU.randRange(0.5, 1.5) / (this.aggression * Math.max(0.2, pace));
        }
      }
      move = move.add(dir.mul(0.3));
    } else if (inRange && this.attackCooldown <= 0 && (this.spare(o) > 0 || this.opening(o)) && F.staminaFrac > 0.18 && this.blockTimer <= 0) {
      const want = this.aggression * (o.rocked ? 1.5 : 1) * (o.guardBroken ? 1.5 : 1) * (0.4 + 0.6 * F.staminaFrac) * pt;
      if (MU.rand() < want * dt * 6) this.pickCombo();
    }
    // grappling entries (expensive: shots, mashing and failed attempts all drain stamina)
    if (this.grappleCooldown < 0 && F.staminaFrac > (this.opening(o) ? 0.55 : 0.72) && this.combo.length === 0) {
      const b = F.style.base;
      let wrest = b === FightBase.Wrestler ? 0.5 : (b === FightBase.Jiujitsu ? 0.35 : (b === FightBase.AllRounder ? 0.12 : 0.04));
      let clinch = b === FightBase.MuayThai ? 0.35 : (b === FightBase.Wrestler ? 0.15 : 0.06);
      wrest *= pt; clinch *= pt;
      const roll = MU.rand();
      if (dist > 1.0 && dist < 1.8 && roll < wrest * this.aggression * dt * 1.2) { In.takedown = true; this.grappleCooldown = 4; }
      else if (dist < 0.95 && roll < clinch * this.aggression * dt * 2) { In.clinch = true; this.grappleCooldown = 4; }
      // punish kicks with takedowns
      for (const a of o.active)
        if (a.d.isKick && a.phase >= 1 && dist < 1.6 && MU.rand() < wrest * 0.5 * dt * 10) { In.takedown = true; this.grappleCooldown = 4; }
    }
    // a ruined lead leg eats every leg kick: switch stance to put it at the back
    this.stanceCooldown -= dt;
    const myLead = F.leadIsLeft ? F.legHPL : F.legHPR, myRear = F.leadIsLeft ? F.legHPR : F.legHPL;
    if (this.diff >= 1 && this.stanceCooldown <= 0 && myLead < 15 && myRear > myLead + 25 && F.active.length === 0) { In.switchStance = true; this.stanceCooldown = 10; }
    // stance switch occasionally for all-rounders
    this.feintTimer -= dt;
    if (this.feintTimer < 0) { this.feintTimer = MU.randRange(6, 14); if (F.style.base === FightBase.AllRounder && this.diff >= 2 && MU.rand() < 0.3) In.switchStance = true; }
    this.setMove(move.clampLen(1));
  }

  setMove(m) { this.f.in.move = new V2(m.x, m.z); this.f.in.moveIsWorld = true; }

  thinkGrapple(dt, g, pt) {
    const F = this.f, In = F.in, o = F.opp, S = AIController.S;
    const r = MU.rand(), p = dt;   // per-second probabilities
    const att = g.att === F;
    // escape / sweep / pummel attempts are moves too: space them out, and when under half stamina (5x cost)
    // only try when it is urgent (eating strikes) - otherwise wait for the referee to break it up
    const urgent = o.active.length > 0 || F.rocked;
    const tryTech = this.escapeCooldown <= 0 && (F.staminaFrac >= 0.5 || (urgent && MU.rand() < 0.5));
    let started = false;
    if (g.phase === GPhase.Clinch) {
      if (att) {
        if (this.combo.length === 0 && r < 1.6 * p * this.aggression * pt) { this.combo.push(S(MU.rand() < 0.6 ? 3 : 2, MU.rand() < 0.3 ? 1 : 0)); this.comboWait = 0.05; this.trimCombo(o); }
        if (F.style.base === FightBase.Wrestler && F.staminaFrac > 0.65 && r > 1 - 0.4 * p * pt) In.takedown = true;
        if (F.staminaFrac < 0.3 && tryTech && r > 1 - 0.5 * p) { In.escape = true; started = true; }
      } else if (tryTech) {
        const afford = Math.max(0.3, Math.min(1, pt));   // every attempt starts a mash battle that costs the max
        if (r < (0.6 * p * this.defense + (F.rocked ? 0 : 0.2 * p)) * afford) { In.escape = true; started = true; }
        else if (r < 0.9 * p * afford) { In.clinch = true; started = true; }
      }
      if (!att && this.combo.length === 0 && r > 1 - 1.0 * p * pt) { this.combo.push(S(MU.rand() < 0.5 ? 0 : 1, 2)); this.comboWait = 0.05; this.trimCombo(o); }
    } else if (g.phase === GPhase.Ground) {
      if (att) {
        // ground and pound
        if (this.combo.length === 0 && r < 2.2 * p * this.aggression * pt) {
          this.combo.push(S(MU.rand() < 0.5 ? 0 : 1, MU.rand() < 0.25 ? 1 : 0));
          if (MU.rand() < this.comboSkill) this.combo.push(S(this.combo[0][0] ^ 1, 0));
          this.comboWait = 0.1;
          this.trimCombo(o);
        }
        if (F.staminaFrac > 0.6 && g.pos === GroundPos.Guard && r > 1 - 0.25 * p * F.style.grappling * pt) In.clinch = true;
        if (F.staminaFrac > 0.6 && g.pos === GroundPos.Mount && F.style.grappling > 1.0 && r > 1 - 0.18 * p * F.style.grappling * pt) In.takedown = true;
        if (F.staminaFrac < 0.15 && r < 0.2 * p) In.escape = true;
      } else {
        if (o.active.length > 0 && MU.rand() < this.defense) In.block = true;
        if (tryTech) {
          const urg = (urgent ? 1.6 : 1) * Math.max(0.3, Math.min(1, pt));
          if (r < 0.35 * p * urg) { In.escape = true; started = true; }
          else if (r < 0.5 * p * urg) { In.clinch = true; started = true; }
          else if (g.pos === GroundPos.Guard && F.style.grappling > 1.0 && r < 0.65 * p) { In.takedown = true; started = true; }
        }
        if (this.combo.length === 0 && r > 1 - 0.6 * p * pt) { this.combo.push(S(MU.rand() < 0.5 ? 0 : 1, 0)); this.comboWait = 0.05; this.trimCombo(o); }
      }
    }
    if (started) this.escapeCooldown = MU.randRange(2.0, 3.5) - this.defense;
    if (this.combo.length > 0) {
      this.comboWait -= dt;
      let s = this.combo[0];
      if (this.comboWait <= 0 && F.canStart(s[0])) {
        if (F.staminaFrac < 0.5 && MU.rand() > this.tiredGate(o)) this.combo = [];
        else {
          if (this.repeats(s) && MU.rand() < this.comboSkill) s = S(s[0] ^ 1, s[1]);   // alternate hands / knees
          this.press(s[0], (s[1] & 1) !== 0, (s[1] & 2) !== 0, (s[1] & 4) !== 0);
          this.combo.shift();
          this.comboWait = 0.15;
        }
      }
    }
    this.setMove(V3.ZERO);
  }
}
