'use strict';
// KINETIC CAGE mobile - match: rules, damage model, rounds, judges, effects, replay (port of Match.cs)

const MatchPhase = { Intro: 0, Fighting: 1, RoundOver: 2, Between: 3, Finished: 4, Replay: 5, Results: 6 };
const WinMethod = { None: 0, KO: 1, TKO: 2, Submission: 3, Decision: 4, Draw: 5, GasOut: 6 };

class ReplayBuffer {
  constructor(bodies) { this.nb = bodies; this.data = new Float32Array(ReplayBuffer.Cap * bodies * 7); this.count = 0; this.head = 0; }
  record(F) {
    const D = this.data;
    let o = this.head * this.nb * 7;
    for (let k = 0; k < 2; k++)
      for (const b of F[k].B) {
        D[o++] = b.pos.x; D[o++] = b.pos.y; D[o++] = b.pos.z;
        D[o++] = b.rot.x; D[o++] = b.rot.y; D[o++] = b.rot.z; D[o++] = b.rot.w;
      }
    this.head = (this.head + 1) % ReplayBuffer.Cap;
    if (this.count < ReplayBuffer.Cap) this.count++;
  }
  // idx 0 = oldest
  apply(F, idx) {
    if (this.count < 2) return;
    const Cap = ReplayBuffer.Cap, D = this.data;
    idx = MU.clamp(idx, 0, this.count - 1.001);
    const i0 = Math.floor(idx), t = idx - i0;
    const start = (this.head - this.count + Cap) % Cap;
    const f0 = (start + i0) % Cap, f1 = (start + i0 + 1) % Cap;
    let o0 = f0 * this.nb * 7, o1 = f1 * this.nb * 7;
    for (let k = 0; k < 2; k++)
      for (const b of F[k].B) {
        const p0 = new V3(D[o0], D[o0 + 1], D[o0 + 2]), p1 = new V3(D[o1], D[o1 + 1], D[o1 + 2]);
        const q0 = new Q(D[o0 + 3], D[o0 + 4], D[o0 + 5], D[o0 + 6]), q1 = new Q(D[o1 + 3], D[o1 + 4], D[o1 + 5], D[o1 + 6]);
        b.pos = V3.lerp(p0, p1, t); b.rot = Q.slerp(q0, q1, t);
        b.renderPos = b.pos; b.renderRot = b.rot;
        o0 += 7; o1 += 7;
      }
  }
}
ReplayBuffer.Cap = 760;

class Match {
  constructor(game, settings, p1, p2, human1, human2, demo, training) {
    this.G = game; this.settings = settings; this.demo = demo; this.training = training;
    this.versus = human1 && human2;
    this.world = new PhysicsWorld();
    this.rounds = settings.rounds; this.roundLength = settings.roundSeconds; this.roundTime = this.roundLength;
    this.round = 1; this.time = 0; this.phaseTime = 0;
    this.F = [new Fighter(0, p1, this.world, new V3(-1.4, 0, 0), Math.PI / 2), new Fighter(1, p2, this.world, new V3(1.4, 0, 0), -Math.PI / 2)];
    this.F[0].opp = this.F[1]; this.F[1].opp = this.F[0];
    this.F[0].match = this; this.F[1].match = this;
    this.world.groupA = this.F[0].B; this.world.groupB = this.F[1].B;
    this.human = [human1, human2];
    this.spectate = !human1 && !human2 && !demo && !training;   // AI vs AI: nobody is controlled by a player
    this.spectateFocus = 0;   // which fighter the third/first person camera follows when spectating
    this.AI = [null, null];
    for (let i = 0; i < 2; i++) {
      this.F[i].isCpu = !this.human[i];
      if (!this.human[i]) {
        const diff = demo ? 2 : (this.spectate && i === 0 ? settings.difficulty1 : settings.difficulty);
        this.AI[i] = new AIController(this.F[i], this, diff, training && i === 1);
      }
    }
    // pads: -2 = any connected controller (single player), 0 / 1 = first / second controller (versus)
    if (this.versus) { this.F[0].pad = 0; this.F[1].pad = 1; } else { this.F[0].pad = -2; this.F[1].pad = -2; }
    this.grapple = new GrappleSystem(this, this.world);
    this.replay = new ReplayBuffer(28);
    this.phase = demo || training ? MatchPhase.Fighting : MatchPhase.Intro;
    this.notices = [];
    this.method = WinMethod.None; this.winner = null; this.loser = null; this.methodDetail = '';
    this.endRound = 0; this.endClock = 0;
    this.cards = []; for (let j = 0; j < 3; j++) { this.cards.push([]); for (let r = 0; r < 6; r++) this.cards[j].push([0, 0]); }
    this.judgeTotals = [0, 0, 0, 0, 0, 0];
    this.decisionText = '';
    this.cam = new CameraRig(); this.cam.snap = true;
    this.hype = 0; this.effects = [];
    this.replayPos = 0; this.replayEnd = 0; this.replayCamAngle = 0; this.replayDone = false;
    this.timeScale = 1; this.shake = 0; this.hitFlash = [0, 0];
    this.pendingShockJ = [0, 0]; this.pendingShockMult = [0, 0]; this.headHitThisTick = [false, false];
    this.recentSig = [[], []]; this.groundHits = [[], []]; this.roundKD = [0, 0];
    this.koSide = -1; this.lastStrikeName = ''; this.lastImpulse = 0;
    this.lastDamageBase = 0; this.lastDamageDealt = 0;   // last landed strike's damage before / after the workout bonus
    this.debugMaxShock = 0; this.testInput = null;
    this.lastThud = [0, 0]; this.recordCounter = 0; this.koRecord = 0;
    if (!demo && this.G && this.G.audio) this.G.audio.crowdLevel = 0.5;
  }

  get playerIndex() { return this.human[0] ? 0 : (this.human[1] ? 1 : this.spectateFocus); }
  // seconds of fighting left in the whole fight (the CPU paces its fight max against this)
  get fightTimeLeft() { return Math.max(0, this.rounds - this.round) * this.roundLength + this.roundTime; }

  koLabel() { return this.lastStrikeName ? 'KO (' + this.lastStrikeName + ')' : 'KO'; }
  notify(f, text, prio) {
    this.notices.push({ text: text, time: 0, priority: prio, side: f ? f.index : -1 });
    if (this.notices.length > 5) this.notices.shift();
  }
  rumble(f, low, high) {
    if (!f || f.isCpu || !this.G || !this.G.input) return;
    this.G.input.rumble(f.pad, low, high, this.settings.vibrationScale);
  }
  canGetUp(f) { return !this.grapple.onGround; }
  sound(s, v, p) { if (this.G && this.G.audio) this.G.audio.play(s, v, p); }

  // ------------------------------------------------------------
  tick(dt, input) {
    this.time += dt; this.phaseTime += dt;
    for (let i = this.notices.length - 1; i >= 0; i--) { this.notices[i].time += dt; if (this.notices[i].time > 2.4) this.notices.splice(i, 1); }
    this.hitFlash[0] = Math.max(0, this.hitFlash[0] - dt * 3); this.hitFlash[1] = Math.max(0, this.hitFlash[1] - dt * 3);
    this.shake = Math.max(0, this.shake - dt * 4);
    this.hype = Math.max(0.08, this.hype - dt * 0.12);
    if (this.phase === MatchPhase.Replay) { this.tickReplay(dt); return; }
    const inputsOn = this.phase === MatchPhase.Fighting;
    const F = this.F;
    // ---- inputs ----
    for (let i = 0; i < 2; i++) {
      const f = F[i];
      if (this.human[i] && input) {
        input.readFighter(f.in, f.pad, this.settings.bindings, this.settings);
        if (!inputsOn) { const cam = f.in.cameraToggle; f.in.clear(); f.in.cameraToggle = cam; }
        let cf = this.cam.rot.rotate(V3.Z).flat();
        if (cf.lenSq() < 1e-4) cf = f.forward;
        cf = cf.norm();
        const cr = V3.cross(cf, V3.Y);
        f.moveWorld = cr.mul(f.in.move.x).add(cf.mul(f.in.move.y)).clampLen(1);
      } else if (this.AI[i]) {
        f.in.clear();
        if (inputsOn || this.demo) this.AI[i].think(dt);
        f.moveWorld = f.in.moveIsWorld ? new V3(f.in.move.x, 0, f.in.move.y) : V3.ZERO;
      } else { f.in.clear(); f.moveWorld = V3.ZERO; }
    }
    if (this.testInput) this.testInput(this);
    // ---- simulation ----
    this.grapple.tick(dt);
    for (let i = 0; i < 2; i++) F[i].snapshotRender();
    for (let i = 0; i < 2; i++) F[i].preStep(dt);
    this.headHitThisTick[0] = this.headHitThisTick[1] = false;
    this.pendingShockJ[0] = this.pendingShockJ[1] = 0;
    this.world.step(dt, this.settings.substeps);
    this.processHits();
    this.evaluateShock(0); this.evaluateShock(1);
    for (let i = 0; i < 2; i++) F[i].postStep(dt);
    this.updateEffects(dt);
    this.replay.record(F);
    this.recordCounter++;
    // falls into the canvas
    for (let i = 0; i < 2; i++) {
      const h = F[i].P(Part.Head);
      if (h.grounded && h.prevPos.y - h.pos.y > 0.004 && this.time - this.lastThud[i] > 0.4) {
        this.lastThud[i] = this.time;
        this.sound(Snd.Thud, 0.8, 1);
        this.spawnDust(h.pos);
      }
    }
    // ---- rules ----
    switch (this.phase) {
      case MatchPhase.Intro:
        if (this.phaseTime > 3.2) { this.phase = MatchPhase.Fighting; this.phaseTime = 0; this.bell(); this.notify(null, 'FIGHT!', 2); }
        break;
      case MatchPhase.Fighting:
        if (!this.demo && !this.training) {
          this.roundTime -= dt;
          if (this.roundTime <= 0) { this.roundTime = 0; this.endRoundByTime(); }
        }
        this.checkFinish();
        if (this.training) this.trainingRecover(dt);
        if (this.demo && (F[0].state === FState.KO || F[1].state === FState.KO) && this.phaseTime > 4) this.resetPositions(true);
        break;
      case MatchPhase.RoundOver:
        if (this.phaseTime > 2.5) { this.phase = MatchPhase.Between; this.phaseTime = 0; }
        break;
      case MatchPhase.Finished:
        this.timeScale = this.phaseTime < 2.2 ? 0.45 : 1;
        if (this.phaseTime > 3.4) {
          this.timeScale = 1;
          if (this.settings.replays && (this.method === WinMethod.KO || this.method === WinMethod.TKO) && this.replay.count > 200) {
            this.phase = MatchPhase.Replay; this.phaseTime = 0;
            const since = this.recordCounter - this.koRecord;
            const koIdx = this.replay.count - 1 - since;
            this.replayPos = Math.max(0, koIdx - 1.1 / dt);
            this.replayEnd = Math.min(this.replay.count - 1, koIdx + 1.6 / dt);
            this.replayCamAngle = MU.randRange(0, 6.28);
            this.replayDone = false;
          } else { this.phase = MatchPhase.Results; this.phaseTime = 0; }
        }
        break;
    }
  }

  tickReplay(dt) {
    this.replayPos += 0.45;
    this.replay.apply(this.F, this.replayPos);
    this.replayCamAngle += dt * 0.22;
    if (this.replayPos >= this.replayEnd || this.replayDone) {
      this.replay.apply(this.F, this.replay.count - 1);
      this.phase = MatchPhase.Results; this.phaseTime = 0;
    }
  }
  skipReplay() { this.replayDone = true; }

  trainingRecover(dt) {
    for (let i = 0; i < 2; i++) {
      const f = this.F[i];
      if (this.time - f.lastHitTime > 3) {
        f.headHP = Math.min(100, f.headHP + 8 * dt); f.bodyHP = Math.min(100, f.bodyHP + 8 * dt);
        f.legHPL = Math.min(100, f.legHPL + 8 * dt); f.legHPR = Math.min(100, f.legHPR + 8 * dt);
      }
      if (f.state === FState.KO && f.stateTime > 3) { this.resetPositions(true); return; }
      // training never ends: gassing out just refills the tank so the rule can be practised
      if (f.maxStamina <= 0) { this.notify(f, 'GASSED OUT - TANK REFILLED', 1); f.maxStamina = f.startMax; f.stamina = f.startMax; }
    }
  }

  bell() { this.sound(Snd.Bell, 1, 1); }

  // ------------------------------------------------------------
  processHits() {
    for (const h of this.world.hits) {
      const fa = h.a.owner, fb = h.b.owner;
      let sa = fa.strikeUsing(h.a), sb = fb.strikeUsing(h.b);
      if (sa && !sa.live) sa = null;
      if (sb && !sb.live) sb = null;
      if (!sa && !sb) continue;
      if (sa && sb) { if (h.velA.len() >= h.velB.len()) sb = null; else sa = null; }
      if (sa) this.resolve(fa, sa, h.a, fb, h.b, h);
      else this.resolve(fb, sb, h.b, fa, h.a, h);
    }
  }

  resolve(att, st, sBody, def, tBody, h) {
    if (st.landed) return;
    const speed = h.speed;
    if (speed < (st.d.isKick ? 1.6 : 1.4)) return;
    const tp = tBody.part;
    const J = h.effMass * speed * 1.25;
    let region = 1;
    if (st.d.isHand) {
      const a0 = sBody.segA, ab = sBody.segB.sub(a0);
      const t = MU.clamp01(h.point.sub(a0).dot(ab) / Math.max(1e-6, ab.lenSq()));
      if (t < 0.55) region = 0.3;
    }
    let pw = st.d.power * (st.d.isKick ? att.style.kickPower : att.style.power) * (0.7 + 0.3 * att.staminaFrac) * region;
    let counter = false;
    for (const d2 of def.active) if (d2.phase === 1 && d2.d.type !== StrikeType.Check) counter = true;
    if (counter) pw *= 1.2;
    let dmg = J * pw;
    st.landed = true;
    this.lastStrikeName = st.d.name;
    this.lastImpulse = J;
    let zone;
    if (tp === Part.Head) zone = 0;
    else if (tp === Part.Chest || tp === Part.Abdomen || tp === Part.Pelvis) zone = 1;
    else if (tp === Part.UArmL || tp === Part.UArmR || tp === Part.FArmL || tp === Part.FArmR) zone = 3;
    else zone = 2;
    // leg check: kick lands on the checking shin
    if (zone === 2) {
      for (const d2 of def.active)
        if (d2.d.type === StrikeType.Check && (tp === Part.ShinL || tp === Part.ShinR || tp === Part.ThighL || tp === Part.ThighR)) {
          const kickLeft = st.d.isLead === att.leadIsLeft;
          if (kickLeft) att.legHPL -= dmg * 0.35; else att.legHPR -= dmg * 0.35;
          this.notify(def, 'CHECKED!', 1);
          this.sound(Snd.Block, 0.8, 0.9);
          this.spawnImpact(h.point, 0.5, new V3(1, 0.9, 0.6));
          def.stats.blocked++;
          def.blockedHit();
          return;
        }
    }
    att.stats.landed++;
    this.lastDamageBase = dmg;
    dmg *= att.style.damageMult;   // workout: weights +20%, mixed +10% damage to head, body and legs
    this.lastDamageDealt = dmg;
    if (zone === 3) {
      // absorbed by the guard: costs a point of the guard meter
      def.useStamina(J * 0.22);
      def.stats.blocked++;
      def.blockedHit();
      st.blocked = true;
      if (def.style.guard === GuardType.PhillyShell && def.blocking) { def.counterWindow = 0.55; if (st.d.type === StrikeType.Straight) this.notify(def, 'SHOULDER ROLL', 0); }
      if (st.d.type === StrikeType.Roundhouse && st.d.zone === Zone.Body && def.blocking && def.lowBlock && !this.grapple.busy) this.grapple.catchKick(def, att);
      this.sound(Snd.Block, MU.clamp(J / 25, 0.25, 1), 1);
      this.spawnImpact(h.point, 0.35, new V3(0.7, 0.8, 1));
      this.rumble(def, 0.25, 0.2);
      this.rumble(att, 0.05, 0.15);
      this.hype += 0.01;
      return;
    }
    const sig = J > 6 * region;
    if (sig && this.grapple.busy && zone <= 1) this.grapple.stall = 0;   // head/body damage keeps the referee from standing them up
    if (sig) {
      att.stats.significant++;
      att.stats.rSig[Math.min(5, this.round - 1)]++;
      this.recentSig[def.index].push(this.time);
    }
    att.stats.damage += dmg;
    att.stats.rDamage[Math.min(5, this.round - 1)] += dmg;
    def.lastHitTime = this.time;
    def.flinch = 1;
    def.damageFlash = Math.min(1, J / 20);
    def.stagger = Math.max(def.stagger, Math.min(0.9, J * 0.022));
    if (this.grapple.onGround && def === this.grapple.def && !def.blocking) this.groundHits[def.index].push(this.time);
    if (zone === 0) {
      att.stats.head++;
      let block = 1;
      const toAtt = att.pelvisPos.sub(def.pelvisPos).flat().norm();
      if (def.blocking && !def.lowBlock && toAtt.dot(def.forward) > 0.5) block = 0.4;
      const rel = h.point.sub(tBody.pos), hr = tBody.rot;
      const lowFront = rel.dot(hr.rotate(V3.Z)) * 0.5 - rel.dot(hr.rotate(V3.Y));
      const sideHit = Math.abs(rel.norm().dot(hr.rotate(V3.X)));
      let loc = 1;
      if (lowFront > 0.04) loc = 1.35;            // chin
      else if (sideHit > 0.75) loc = 1.15;        // temple / jaw side
      const hd = dmg * 0.55 * block * loc / def.style.chin;
      const headBefore = def.headHP;
      def.headHP = Math.max(0, def.headHP - hd);
      this.pendingShockJ[def.index] += J * pw;
      this.pendingShockMult[def.index] = Math.max(this.pendingShockMult[def.index], block * loc * (counter ? 1.25 : 1) * region);
      this.headHitThisTick[def.index] = true;
      this.sound(J > 14 ? Snd.PunchHeavy : Snd.Punch, MU.clamp(J / 18, 0.3, 1.2), 1 + MU.randRange(-0.08, 0.08));
      this.spawnImpact(h.point, MU.clamp(J / 16, 0.4, 1.6), new V3(1, 0.95, 0.85));
      this.spawnSweat(h.point, h.normal, Math.floor(MU.clamp(J / 2, 3, 18)));
      if (counter) this.notify(att, 'COUNTER!', 0);
      if (headBefore <= 0) this.injuryStrike(att, def, 3);   // head already out of health: the third strike is a KO
    } else if (zone === 1) {
      att.stats.bodyShots++;
      const lb = def.lowBlock ? 0.35 : 1;
      const bd = dmg * 0.45 * lb;
      this.bodyHit(att, def, bd);
      // liver (fighter's right side, lower ribs)
      const rel = h.point.sub(def.P(Part.Abdomen).pos);
      const rightSide = rel.dot(def.leftDir.neg());
      const t = st.d.type;
      if (rightSide > 0.03 && J > 11 && lb > 0.5 && (t === StrikeType.Hook || t === StrikeType.Roundhouse || t === StrikeType.Knee || t === StrikeType.Uppercut)) {
        const chance = 0.12 + (80 - def.bodyHP) / 120 + (J - 11) * 0.02;
        if (def.liverTimer < 0 && MU.rand() < chance && def.state === FState.Active) def.liverTimer = 0.45;
      }
      this.sound(Snd.Body, MU.clamp(J / 18, 0.3, 1.2), 0.85 + MU.randRange(-0.05, 0.05));
      this.spawnImpact(h.point, MU.clamp(J / 18, 0.4, 1.4), new V3(1, 0.9, 0.8));
      this.spawnSweat(h.point, h.normal, Math.floor(MU.clamp(J / 2.5, 2, 14)));
    } else {
      const leftLeg = tp === Part.ThighL || tp === Part.ShinL || tp === Part.FootL;
      this.sound(Snd.Kick, MU.clamp(J / 22, 0.3, 1.2), 1);
      this.spawnImpact(h.point, MU.clamp(J / 20, 0.4, 1.3), new V3(1, 0.9, 0.8));
      this.legHit(att, def, leftLeg, dmg, J, st.d.type);
    }
    const big = MU.clamp01(J / 25);
    this.hype += 0.03 + 0.12 * big;
    const pi = this.playerIndex;
    if (this.human[def.index]) { this.hitFlash[def.index] = Math.max(this.hitFlash[def.index], 0.25 + 0.5 * big); if (def.index === pi || this.versus) this.shake = Math.max(this.shake, 0.3 + big); }
    if (this.human[att.index]) this.shake = Math.max(this.shake, 0.15 * big);
    this.rumble(def, 0.35 + 0.6 * big, 0.5 + 0.5 * big);
    this.rumble(att, 0.1 + 0.25 * big, 0.3 * big + 0.1);
    if (this.G && this.G.audio && big > 0.55) this.G.audio.crowdReact(big);
  }

  // A leg, the body or the head that is already at 0 health and gets struck counts toward a stoppage:
  // the third such strike on the same part ends it - TKO for a leg or the body, KO for the head.
  injuryStrike(att, def, part) {
    if (this.demo || def.state === FState.KO) return;
    const n = ++def.stats.injuryHits[part];
    const name = Match.InjuryPart[part], head = part === 3;
    if (n < Match.InjuryHitsToStop) { this.notify(def, name + Match.injuryWarn[part] + n + '/' + Match.InjuryHitsToStop, 1); return; }
    if (this.training || this.phase !== MatchPhase.Fighting) {
      // training never ends: show what would have happened and reset the count
      this.notify(def, name + (head ? ': KO IN A REAL FIGHT' : ': TKO IN A REAL FIGHT'), 1);
      def.stats.injuryHits[part] = 0;
      return;
    }
    this.grapple.abort();
    if (head) {
      def.knockOut();
      this.finish(att, def, WinMethod.KO, this.koLabel());
      return;
    }
    def.knockdown(99, true);
    this.finish(att, def, WinMethod.TKO, part === 2 ? 'TKO (body shots)' : 'TKO (' + name.toLowerCase() + ' injury)');
  }

  // a strike landing on a leg
  legHit(att, def, leftLeg, dmg, J, type) {
    att.stats.legs++;
    const before = leftLeg ? def.legHPL : def.legHPR;
    const ld = dmg * 0.6;
    if (leftLeg) def.legHPL = Math.max(0, def.legHPL - ld); else def.legHPR = Math.max(0, def.legHPR - ld);
    const hp = leftLeg ? def.legHPL : def.legHPR;
    if (type === StrikeType.Roundhouse && J > 13 && hp < 40) {
      def.stagger = 1;
      if (hp < 22 && def.state === FState.Active && !this.grapple.busy) {
        def.knockdown(1.1, true);
        this.notify(att, 'LEG KICK DOWN!', 1);
        att.stats.knockdowns++;
      }
    }
    if (before <= 0) this.injuryStrike(att, def, leftLeg ? 0 : 1);   // only a leg that was already out of health counts
  }

  // a strike landing on the body (chest, abdomen, pelvis)
  bodyHit(att, def, bd) {
    const before = def.bodyHP;
    def.bodyHP = Math.max(0, def.bodyHP - bd);
    def.useStamina(bd * 1.25);
    if (before <= 0) this.injuryStrike(att, def, 2);
  }

  evaluateShock(i) {
    if (!this.headHitThisTick[i]) return;
    const f = this.F[i], head = f.P(Part.Head);
    const dw = head.angVel.sub(f.headAngVelBefore).len();
    const dv = head.vel.sub(f.headVelBefore).len();
    const shock = (this.pendingShockJ[i] * 0.006 + dw * 0.012 + dv * 0.03) * this.pendingShockMult[i];
    this.pendingShockMult[i] = 0;
    const chin = f.style.chin;
    let vuln = 1 + (100 - f.headHP) / 70;
    if (f.rocked) vuln *= 1.25;
    f.daze += shock * vuln / chin;
    this.debugMaxShock = Math.max(this.debugMaxShock, shock);
    if (!f.conscious || f.state === FState.KO) return;
    let koT = 1.15 * chin * (0.55 + 0.45 * f.headHP / 100);
    const att = f.opp;
    if (this.training) { if (f.daze > 1.0) f.daze = 0.9; koT = 99; }
    if (shock > koT || f.daze > 1.5) {   // (0 head health no longer KOs by itself: three more head strikes do)
      f.knockOut();
      this.finish(att, f, WinMethod.KO, this.koLabel());
      return;
    }
    if (f.daze > 1.0 && f.state === FState.Active) {
      f.knockdown(1.4 + f.daze, true);
      f.daze = 0.75; f.rocked = true;
      this.roundKD[f.index]++;
      att.stats.knockdowns++;
      att.stats.rKD[Math.min(5, this.round - 1)]++;
      this.notify(att, 'KNOCKDOWN!', 2);
      this.hype = 1;
      if (this.G && this.G.audio) this.G.audio.crowdReact(1);
      if (this.grapple.busy) this.grapple.refereeReset();
      return;
    }
    if (f.daze > 0.55 && !f.rocked) {
      f.rocked = true;
      this.notify(att, 'ROCKED!', 1);
      this.hype = Math.max(this.hype, 0.8);
    }
  }

  checkFinish() {
    if (this.phase !== MatchPhase.Fighting || this.training || this.demo) return;
    for (let i = 0; i < 2; i++) {
      const f = this.F[i];
      if (f.maxStamina <= 0 && f.state !== FState.KO) { this.gasOut(f); return; }
      const now = this.time;
      this.recentSig[i] = this.recentSig[i].filter(t => now - t <= 4);
      this.groundHits[i] = this.groundHits[i].filter(t => now - t <= 6);
      const hurt = f.rocked || f.state === FState.Down;
      if (hurt && this.recentSig[i].length >= 4) { this.finish(f.opp, f, WinMethod.TKO, 'TKO (strikes)'); return; }
      if (this.groundHits[i].length >= 7 && (f.daze > 0.3 || f.headHP < 60)) { this.finish(f.opp, f, WinMethod.TKO, 'TKO (ground and pound)'); return; }
      if (this.roundKD[i] >= 3) { this.finish(f.opp, f, WinMethod.TKO, 'TKO (three knockdowns)'); return; }
      if (f.state === FState.Down && f.stateTime > 9 && !f.conscious) { this.finish(f.opp, f, WinMethod.KO, 'KO'); return; }
    }
  }

  finish(winner, loser, m, detail) {
    if (this.phase === MatchPhase.Finished || this.phase === MatchPhase.Replay || this.phase === MatchPhase.Results) return;
    if (this.demo || this.training) return;
    this.winner = winner; this.loser = loser; this.method = m; this.methodDetail = detail;
    this.endRound = this.round; this.endClock = this.roundLength - this.roundTime;
    this.koRecord = this.recordCounter;
    this.phase = MatchPhase.Finished; this.phaseTime = 0;
    this.koSide = loser ? loser.index : -1;
    if (m === WinMethod.TKO && loser.state === FState.Active) loser.knockdown(99, true);
    this.bell();
    const big = m === WinMethod.KO ? 'KNOCKOUT!' : (m === WinMethod.TKO ? 'TKO!' : (m === WinMethod.Submission ? 'TAP OUT!' : (m === WinMethod.GasOut ? 'GASSED OUT!' : 'DECISION')));
    this.notify(winner, big, 3);
    this.hype = 1;
    if (this.G && this.G.audio) this.G.audio.crowdReact(1.2);
    if (this.G && this.G.input) this.G.input.stopRumble();
  }

  // the fight max hit 0: the fighter is spent, sinks to the canvas and loses
  gasOut(f) {
    this.grapple.abort();
    f.stamina = 0;
    f.knockdown(99, true);
    this.finish(f.opp, f, WinMethod.GasOut, 'Gassed out (stamina max reached 0)');
  }

  endBySubmission(winner, loser, sub) {
    loser.stamina = 0;
    this.finish(winner, loser, WinMethod.Submission, 'Submission (' + sub + ')');
  }

  endRoundByTime() {
    this.bell();
    this.scoreRound(this.round);
    if (this.round >= this.rounds) {
      this.decide();
      this.phase = MatchPhase.Results; this.phaseTime = 0;
      this.endRound = this.round; this.endClock = this.roundLength;
      this.grapple.refereeReset();
      return;
    }
    this.phase = MatchPhase.RoundOver; this.phaseTime = 0;
    this.notify(null, 'END OF ROUND ' + this.round, 2);
    this.grapple.refereeReset();
  }

  nextRound() {
    this.round++;
    this.roundTime = this.roundLength;
    this.roundKD[0] = this.roundKD[1] = 0;
    for (const f of this.F) {
      f.headHP = Math.min(100, f.headHP + 18); f.bodyHP = Math.min(100, f.bodyHP + 12);
      f.legHPL = Math.min(100, f.legHPL + 15); f.legHPR = Math.min(100, f.legHPR + 15);
      // the 60 s corner rest refills stamina at the (slower) regen rate, but only up to what is left of the
      // fight max: the max itself never comes back
      f.stamina = Math.min(f.maxStamina, f.stamina + f.regenPerSec * 60);
      f.guard = FX.GuardMax; f.guardBroken = false;
      f.daze = 0; f.rocked = false; f.liverTimer = -1;
    }
    this.resetPositions(false);
    this.phase = MatchPhase.Intro; this.phaseTime = 0;
    this.recentSig[0].length = 0; this.recentSig[1].length = 0;
  }

  resetPositions(heal) {
    // rebuild the fighters in their corners
    const F = this.F;
    const s0 = F[0].style, s1 = F[1].style, st0 = F[0].stats, st1 = F[1].stats;
    const keep = F.map(f => ({ headHP: f.headHP, bodyHP: f.bodyHP, legHPL: f.legHPL, legHPR: f.legHPR, maxStamina: f.maxStamina, stamina: f.stamina, guard: f.guard, guardBroken: f.guardBroken, pad: f.pad, leadSign: f.leadSign }));
    this.world = new PhysicsWorld();
    this.F = [new Fighter(0, s0, this.world, new V3(-1.4, 0, 0), Math.PI / 2), new Fighter(1, s1, this.world, new V3(1.4, 0, 0), -Math.PI / 2)];
    const N = this.F;
    N[0].opp = N[1]; N[1].opp = N[0];
    N[0].match = this; N[1].match = this;
    N[0].stats = st0; N[1].stats = st1;
    for (let k = 0; k < 2; k++) {
      N[k].pad = keep[k].pad;
      if (!heal) {
        N[k].headHP = keep[k].headHP; N[k].bodyHP = keep[k].bodyHP; N[k].legHPL = keep[k].legHPL; N[k].legHPR = keep[k].legHPR;
        // the fight max carries through the whole fight
        N[k].maxStamina = keep[k].maxStamina; N[k].stamina = keep[k].stamina; N[k].guard = keep[k].guard; N[k].guardBroken = keep[k].guardBroken;
      }
    }
    this.world.groupA = N[0].B; this.world.groupB = N[1].B;
    for (let i = 0; i < 2; i++) { N[i].isCpu = !this.human[i]; if (this.AI[i]) this.AI[i].f = N[i]; }
    this.grapple = new GrappleSystem(this, this.world);
    this.replay = new ReplayBuffer(28);
    this.effects.length = 0;
    this.cam.snap = true;
    this.phaseTime = 0;
  }

  // judges: 10-point must
  scoreRound(r) {
    const ri = Math.min(5, r - 1), sc = [0, 0];
    for (let i = 0; i < 2; i++) {
      const s = this.F[i].stats;
      sc[i] = s.rSig[ri] * 1.0 + s.rDamage[ri] * 0.06 + s.rKD[ri] * 9 + s.rTD[ri] * 3 + s.rControl[ri] * 0.06;
    }
    for (let j = 0; j < 3; j++) {
      const a = sc[0] + MU.randRange(-2.2, 2.2), b = sc[1] + MU.randRange(-2.2, 2.2);
      let s0 = 10, s1 = 10;
      if (Math.abs(a - b) > 0.6) {
        if (a > b) { s1 = 9; if (a - b > 28 || this.F[0].stats.rKD[ri] - this.F[1].stats.rKD[ri] >= 2) s1 = 8; }
        else { s0 = 9; if (b - a > 28 || this.F[1].stats.rKD[ri] - this.F[0].stats.rKD[ri] >= 2) s0 = 8; }
      }
      this.cards[j][ri][0] = s0; this.cards[j][ri][1] = s1;
    }
  }

  decide() {
    let w0 = 0, w1 = 0;
    for (let j = 0; j < 3; j++) {
      let t0 = 0, t1 = 0;
      for (let r = 0; r < Math.min(this.round, 6); r++) { t0 += this.cards[j][r][0]; t1 += this.cards[j][r][1]; }
      this.judgeTotals[j * 2] = t0; this.judgeTotals[j * 2 + 1] = t1;
      if (t0 > t1) w0++; else if (t1 > t0) w1++;
    }
    if (w0 === w1) { this.method = WinMethod.Draw; this.winner = null; this.loser = null; this.decisionText = w0 === 0 ? 'UNANIMOUS DRAW' : 'SPLIT DRAW'; this.methodDetail = 'Draw'; }
    else {
      this.winner = w0 > w1 ? this.F[0] : this.F[1]; this.loser = this.winner.opp;
      const wins = Math.max(w0, w1), losses = Math.min(w0, w1);
      this.method = WinMethod.Decision;
      this.decisionText = wins === 3 ? 'UNANIMOUS DECISION' : (losses === 1 ? 'SPLIT DECISION' : 'MAJORITY DECISION');
      this.methodDetail = 'Decision (' + this.decisionText.toLowerCase() + ')';
    }
    this.hype = 0.9;
    if (this.G && this.G.audio) this.G.audio.crowdReact(0.8);
  }

  // ------------------------------------------------------------
  onStrikeStart(f, a) {
    if (a.d.type !== StrikeType.Check) this.sound(Snd.Whoosh, a.d.isKick ? 0.55 : 0.3, a.d.isKick ? 0.8 : 1.1);
    const ai = this.AI[1 - f.index];
    if (ai) ai.onOpponentStrike(a);
  }
  onFall(f) { this.sound(Snd.Thud, 1, 0.9); this.spawnDust(f.pelvisPos); }
  onStruggleStart(s) { this.sound(Snd.Grapple, 0.7, 1); this.hype = Math.max(this.hype, 0.4); }
  onStruggleEnd(s) { this.sound(s.attWon ? Snd.Thud : Snd.Grapple, 0.6, 1.1); this.hype = Math.max(this.hype, 0.6); }
  onTakedown(att, def) {
    att.stats.rTD[Math.min(5, this.round - 1)]++;
    this.hype = Math.max(this.hype, 0.85);
    if (this.G && this.G.audio) this.G.audio.crowdReact(0.7);
    this.rumble(def, 0.8, 0.4);
    this.rumble(att, 0.4, 0.2);
    this.shake = Math.max(this.shake, 0.6);
  }

  // ------------------------------------------------------------ effects (kind 0 impact flash, 1 sweat, 2 dust)
  spawnImpact(p, size, col) { this.effects.push({ kind: 0, pos: p, vel: V3.ZERO, t: 0, life: 0.16, size: 0.05 + 0.08 * size, color: col }); }
  spawnSweat(p, n, count) {
    if (this.effects.length > 160) return;
    for (let i = 0; i < count; i++) {
      const r = new V3(MU.randRange(-1, 1), MU.randRange(-0.3, 1), MU.randRange(-1, 1));
      this.effects.push({ kind: 1, pos: p, vel: n.mul(1.6).add(r.mul(1.3)).mul(MU.randRange(0.6, 1.6)), t: 0, life: MU.randRange(0.35, 0.7), size: MU.randRange(0.006, 0.013), color: new V3(0.8, 0.85, 0.9) });
    }
  }
  spawnDust(p) {
    if (this.effects.length > 160) return;
    for (let i = 0; i < 10; i++) {
      const a = MU.randRange(0, 6.28);
      this.effects.push({ kind: 2, pos: new V3(p.x, 0.02, p.z), vel: new V3(Math.cos(a), MU.randRange(0.1, 0.5), Math.sin(a)).mul(MU.randRange(0.4, 1.0)), t: 0, life: MU.randRange(0.5, 0.9), size: MU.randRange(0.02, 0.05), color: new V3(0.75, 0.74, 0.7) });
    }
  }
  updateEffects(dt) {
    for (let i = this.effects.length - 1; i >= 0; i--) {
      const e = this.effects[i];
      e.t += dt;
      if (e.kind === 1) { e.vel = e.vel.add(new V3(0, -9.8 * dt, 0)); e.pos = e.pos.addScaled(e.vel, dt); if (e.pos.y < 0.005) e.t = e.life; }
      if (e.kind === 2) { e.vel = e.vel.mul(1 - dt * 2.5); e.pos = e.pos.addScaled(e.vel, dt); }
      if (e.t >= e.life) this.effects.splice(i, 1);
    }
  }
}
Match.InjuryHitsToStop = 3;
Match.InjuryPart = ['LEFT LEG', 'RIGHT LEG', 'BODY', 'HEAD'];
Match.injuryWarn = [' GIVING OUT  ', ' GIVING OUT  ', ' BREAKING DOWN  ', ' HURT  '];
