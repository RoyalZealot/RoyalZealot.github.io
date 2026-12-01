'use strict';
// KINETIC CAGE mobile - rules self-test (port of SimTest.Rules from the PC build). Open the game with ?selftest=1.
// Returns { pass, fail, lines }.

const SelfTest = {
  rules() {
    const lines = [];
    let fails = 0, passes = 0;
    const check = (what, ok) => { lines.push((ok ? 'PASS ' : 'FAIL ') + what); if (ok) passes++; else fails++; };
    const near = (a, b) => Math.abs(a - b) < 0.01;
    const f2 = v => (Math.round(v * 100) / 100).toString();
    MU.seed(3);
    const s = new Settings();
    s.roundSeconds = 300;
    const dt = 1 / 120;

    // cardio sets the bonus above the 425 base
    const B = FighterStyle.BaseFightStamina;
    const ar = FighterStyle.defaultPlayer(); ar.base = FightBase.AllRounder; ar.weightKg = 77; ar.workout = WorkoutType.Weights;
    const wr = FighterStyle.defaultPlayer(); wr.base = FightBase.Wrestler; wr.weightKg = 77;
    const bx = FighterStyle.defaultPlayer(); bx.base = FightBase.Boxer; bx.weightKg = 66;
    const hv = FighterStyle.defaultPlayer(); hv.base = FightBase.AllRounder; hv.weightKg = 120;
    check('base fight stamina is 425 (' + B + ')', B === 425);
    check('all-rounder 77 kg starts at ' + B + ' (' + ar.fightStamina + ')', ar.fightStamina === B);
    check('wrestler 77 kg starts above ' + B + ' (' + wr.fightStamina + ')', wr.fightStamina > B);
    check('featherweight boxer starts above ' + B + ' (' + bx.fightStamina + ')', bx.fightStamina > B);
    check('super heavyweight never drops below ' + B + ' (' + hv.fightStamina + ')', hv.fightStamina === B);

    const m = new Match(null, s, ar, FighterStyle.defaultCpu(), false, false, false, false);
    m.phase = MatchPhase.Fighting; m.AI[0] = null; m.AI[1] = null;
    let f = m.F[0];
    const o = m.F[1];
    let holdBlock = false;
    m.testInput = mm => { mm.F[0].in.block = holdBlock; };
    let run = secs => { const n = Math.round(secs / dt); for (let i = 0; i < n; i++) m.tick(dt, null); };
    run(2);
    f = m.F[0];
    check('fight max starts at ' + f.startMax + ' for the all-rounder', near(f.maxStamina, B) && near(f.startMax, B));
    {
      const was = [4.2, 6.0, 7.8, 9.4];
      let got = '', ok = true;
      for (let lv = 0; lv < 4; lv++) { const rate = new AIController(o, m, lv, false).mashRate; got += (lv > 0 ? ' / ' : '') + rate; ok = ok && Math.abs(rate - was[lv] * 0.5) < 0.001; }
      check('CPU mash rates per level ' + got + ' presses/s (half of 4.2 / 6.0 / 7.8 / 9.4)', ok);
    }
    { const s0 = f.stamina; f.useStamina(StrikeDef.get(0, StrikeType.Straight, Zone.Head).stamina); check('a jab costs ' + f2(s0 - f.stamina) + ' stamina points (want 6.6)', Math.abs(s0 - f.stamina - 6.6) < 0.01); f.stamina = s0; }

    const jab = StrikeDef.get(0, StrikeType.Straight, Zone.Head), cross = StrikeDef.get(1, StrikeType.Straight, Zone.Head);
    const throwAt = (d, frac) => { f.active.length = 0; f.stamina = f.maxStamina * frac; const before = f.maxStamina; f.startStrike(d); return before - f.maxStamina; };
    check('a move at full stamina burns 1 point of the fight max (' + f2(throwAt(jab, 1)) + ')', near(f.lastMoveCost, 1));
    check('a move under 50% stamina burns 5 (' + f2(throwAt(cross, 0.45)) + ')', near(f.lastMoveCost, 5));
    check('a move at exactly 50% still burns 1 (' + f2(throwAt(jab, 0.5)) + ')', near(f.lastMoveCost, 1));
    const want = [1, 1, 1, 1, 1, 2, 3, 4, 5], c = [];
    throwAt(cross, 1);
    let same = true, seq = '';
    for (let k = 0; k < 9; k++) { c[k] = throwAt(jab, 1); seq += (k > 0 ? '/' : '') + f2(c[k]); same = same && near(c[k], want[k]); }
    check('same strike 9x in a row costs ' + seq + ' (want 1/1/1/1/1/2/3/4/5: the spam rule starts after 5)', same);
    check('a different strike breaks the streak (' + f2(throwAt(cross, 1)) + ')', near(f.lastMoveCost, 1));
    for (let k = 0; k < 5; k++) throwAt(jab, 1);
    f.spendMove();
    check('a grappling move in between breaks the streak too (' + f2(throwAt(jab, 1)) + ')', near(f.lastMoveCost, 1));
    throwAt(cross, 1);
    for (let k = 0; k < 6; k++) c[k] = throwAt(jab, 0.3);
    check('6th identical strike under 50% costs 5 + 1 = ' + f2(c[5]), near(c[5], 6) && near(c[4], 5));
    check('moves are counted (' + f.stats.moves + ')', f.stats.moves >= 20);
    {
      const movesBefore = f.stats.moves;
      f.stamina = f.maxStamina; let b0 = f.maxStamina; f.mashBurn(10);
      check('10 mash presses at full stamina burn ' + f2(b0 - f.maxStamina) + ' (want 10)', near(b0 - f.maxStamina, 10));
      f.stamina = f.maxStamina * 0.3; b0 = f.maxStamina;
      for (let k = 0; k < 8; k++) f.mashBurn(1);
      check('8 presses one by one under half stamina burn ' + f2(b0 - f.maxStamina) + ' (want 8: no x5, no escalation)', near(b0 - f.maxStamina, 8));
      check('mash presses are not counted as moves (' + movesBefore + ' -> ' + f.stats.moves + ')', f.stats.moves === movesBefore);
      for (let k = 0; k < 5; k++) throwAt(jab, 1);
      f.mashBurn(1);
      check('mashing in between breaks a run of identical strikes (' + f2(throwAt(jab, 1)) + ')', near(f.lastMoveCost, 1));
    }
    // regen: 65% slower than the original 30 points/s at rest
    f.active.length = 0; run(1.2);
    f.active.length = 0; f.regenDelay = 0; f.stamina = f.maxStamina * 0.2;
    let st0 = f.stamina; run(1);
    const expect = 30 * 0.35 * f.style.cardio * (0.5 + 0.5 * f.bodyHP / 100);
    check('regen at rest under half stamina ' + f2(f.stamina - st0) + ' pts/s (want ' + f2(expect) + ')', Math.abs((f.stamina - st0) - expect) < expect * 0.05);
    f.active.length = 0; f.regenDelay = 0; f.stamina = f.maxStamina * 0.6;
    st0 = f.stamina; run(1);
    check('regen at rest above half stamina ' + f2(f.stamina - st0) + ' pts/s (50% faster = ' + f2(expect * 1.5) + ')', Math.abs((f.stamina - st0) - expect * 1.5) < expect * 0.075);
    // guard meter
    f.active.length = 0; f.stamina = f.maxStamina;
    const g0 = f.guard;
    holdBlock = true; run(3);
    check('holding block for 3 s drains the guard ' + f2(g0) + ' -> ' + f2(f.guard) + ' (1 pt/s)', Math.abs((g0 - f.guard) - 3) < 0.15);
    const g1 = f.guard; f.blockedHit();
    check('a blocked hit costs 1 guard point (' + f2(g1) + ' -> ' + f2(f.guard) + ')', near(g1 - f.guard, 1));
    run(7);
    check('an empty guard breaks: cannot block (broken=' + f.guardBroken + ', blocking=' + f.blocking + ')', f.guardBroken && !f.blocking);
    holdBlock = false; run(6);
    check('released, the guard regenerates and comes back (' + f2(f.guard) + ', broken=' + f.guardBroken + ')', !f.guardBroken && f.guard >= FX.GuardRecover);
    run(8);
    check('guard refills to max (' + f2(f.guard) + ')', near(f.guard, FX.GuardMax));
    // gas out
    f.active.length = 0; f.maxStamina = 1; f.stamina = 1;
    f.startStrike(cross);
    run(0.1);
    check('fight max reaching 0 ends the fight: method=' + m.method + ' phase=' + m.phase, m.method === WinMethod.GasOut && m.winner === o && m.loser === f && m.phase === MatchPhase.Finished);
    run(2);
    check('the gassed fighter is down (state ' + f.state + ')', f.state === FState.Down);
    // training: gassing out refills instead of ending
    {
      const t = new Match(null, s, ar, FighterStyle.defaultCpu(), true, false, false, true);
      t.AI[1] = null;
      run = secs => { const n = Math.round(secs / dt); for (let i = 0; i < n; i++) t.tick(dt, null); };
      run(1);
      t.F[0].maxStamina = 1; t.F[0].stamina = 1; t.F[0].startStrike(cross);
      run(0.2);
      check('training: gassing out refills the tank (' + f2(t.F[0].maxStamina) + ') and play continues', near(t.F[0].maxStamina, t.F[0].startMax) && t.phase === MatchPhase.Fighting);
    }
    // the fight max survives the round break
    {
      const r = new Match(null, s, wr, FighterStyle.defaultCpu(), false, false, false, false);
      r.AI[0] = null; r.AI[1] = null; r.phase = MatchPhase.Fighting;
      r.F[0].maxStamina = 211; r.F[0].stamina = 20;
      r.nextRound();
      check('round break: fight max stays ' + f2(r.F[0].maxStamina) + ' (want 211), stamina refills to it (' + f2(r.F[0].stamina) + ')', near(r.F[0].maxStamina, 211) && near(r.F[0].stamina, 211));
    }
    // injury stoppages: strikes on a part already at 0 health; the 3rd ends it (TKO legs/body, KO head)
    {
      const fresh = training => {
        const mm = new Match(null, s, ar, FighterStyle.defaultCpu(), training, false, false, training);
        mm.phase = MatchPhase.Fighting; mm.AI[0] = null; mm.AI[1] = null;
        for (let i = 0; i < 60; i++) mm.tick(dt, null);
        return mm;
      };
      const lm = fresh(false), la = lm.F[0], ld = lm.F[1];
      ld.legHPL = 5;
      lm.legHit(la, ld, true, 30, 8, StrikeType.Roundhouse);
      check('the strike that takes a leg to 0 does not count (hp ' + f2(ld.legHPL) + ', count ' + ld.stats.injuryHits[0] + ')', ld.legHPL <= 0 && ld.stats.injuryHits[0] === 0);
      lm.legHit(la, ld, true, 10, 8, StrikeType.Roundhouse);
      lm.legHit(la, ld, true, 10, 8, StrikeType.Roundhouse);
      check('two strikes on a leg at 0 health: warned, fight goes on (' + ld.stats.injuryHits[0] + '/3)', ld.stats.injuryHits[0] === 2 && lm.phase === MatchPhase.Fighting);
      lm.legHit(la, ld, true, 10, 8, StrikeType.Roundhouse);
      check('third strike on the injured leg is a TKO: ' + lm.methodDetail, lm.method === WinMethod.TKO && lm.loser === ld && lm.methodDetail.indexOf('left leg') >= 0);
      const bm = fresh(false), ba = bm.F[0], bdf = bm.F[1];
      bdf.bodyHP = 0;
      bm.bodyHit(ba, bdf, 5); bm.bodyHit(ba, bdf, 5);
      const goesOn = bm.phase === MatchPhase.Fighting;
      bm.bodyHit(ba, bdf, 5);
      check('three strikes on a body at 0 health: TKO on the third (' + bm.methodDetail + ')', goesOn && bm.method === WinMethod.TKO && bm.methodDetail.indexOf('body') >= 0);
      const hm = fresh(false), ha = hm.F[0], hdf = hm.F[1];
      hdf.headHP = 0;
      for (let i = 0; i < 120; i++) hm.tick(dt, null);
      check('0 head health on its own no longer stops the fight', hm.phase === MatchPhase.Fighting && hdf.state !== FState.KO);
      hm.injuryStrike(ha, hdf, 3); hm.injuryStrike(ha, hdf, 3);
      const headGoesOn = hm.phase === MatchPhase.Fighting;
      hm.injuryStrike(ha, hdf, 3);
      check('three strikes on a head at 0 health: KO, not TKO (' + hm.methodDetail + ')', headGoesOn && hm.method === WinMethod.KO && hdf.state === FState.KO && hm.loser === hdf);
      const tm = fresh(true), ta = tm.F[0], tdf = tm.F[1];
      tdf.legHPR = 0;
      for (let i = 0; i < 3; i++) tm.legHit(ta, tdf, false, 5, 5, StrikeType.Straight);
      check('training: an injury stoppage only shows a notice and resets (count ' + tdf.stats.injuryHits[1] + ')', tm.phase === MatchPhase.Fighting && tdf.stats.injuryHits[1] === 0);
    }
    // a real power struggle: every press the struggle counts burns 1 point of that fighter's max
    {
      const sm = new Match(null, s, ar, FighterStyle.defaultCpu(), false, false, false, false);
      sm.phase = MatchPhase.Fighting; sm.AI[0] = null; sm.AI[1] = null;
      sm.testInput = mm => { mm.F[1].in.mash = 1; };
      for (let i = 0; i < 120; i++) sm.tick(dt, null);
      const att = sm.F[0], def = sm.F[1], a0 = att.maxStamina, d0 = def.maxStamina;
      sm.grapple.debugClinch(att, def);
      let ticks = 0;
      while (sm.grapple.cur && !sm.grapple.cur.done && ticks < 600) { sm.tick(dt, null); ticks++; }
      check('real struggle: the defender\'s ' + def.stats.mashPresses + ' presses burned ' + f2(d0 - def.maxStamina) + ' of its max; the idle attacker lost ' + f2(a0 - att.maxStamina),
        def.stats.mashPresses > 0 && near(d0 - def.maxStamina, def.stats.mashPresses * def.style.burnMult) && near(a0 - att.maxStamina, 0));
    }
    // workout method
    {
      const w = FighterStyle.defaultPlayer(), cal = FighterStyle.defaultPlayer(), mix = FighterStyle.defaultPlayer();
      w.workout = WorkoutType.Weights; cal.workout = WorkoutType.Calisthenics; mix.workout = WorkoutType.Mixed;
      check('multipliers: weights dmg x' + w.damageMult + ' burn x' + w.burnMult + ', calisthenics dmg x' + cal.damageMult + ' burn x' + cal.burnMult + ', mixed dmg x' + mix.damageMult + ' burn x' + mix.burnMult,
        near(w.damageMult, 1.2) && near(w.burnMult, 1) && near(cal.damageMult, 1) && near(cal.burnMult, 0.8) && near(mix.damageMult, 1.1) && near(mix.burnMult, 0.9));
      const moveCost = (st, frac) => {
        const wm = new Match(null, s, st, FighterStyle.defaultCpu(), false, false, false, false);
        wm.phase = MatchPhase.Fighting; wm.AI[0] = null; wm.AI[1] = null;
        const wf = wm.F[0]; wf.stamina = wf.maxStamina * frac;
        const m0 = wf.maxStamina; wf.startStrike(cross); return m0 - wf.maxStamina;
      };
      const c1 = moveCost(cal, 1), c5 = moveCost(cal, 0.3), m1 = moveCost(mix, 1);
      check('calisthenics: a move burns ' + f2(c1) + ' (want 0.8), under half ' + f2(c5) + ' (want 4); mixed burns ' + f2(m1) + ' (want 0.9)', near(c1, 0.8) && near(c5, 4) && near(m1, 0.9));
      { const wm = new Match(null, s, cal, FighterStyle.defaultCpu(), false, false, false, false); const wf = wm.F[0], m0 = wf.maxStamina; wf.mashBurn(10); check('calisthenics: 10 mash presses burn ' + f2(m0 - wf.maxStamina) + ' (want 8)', near(m0 - wf.maxStamina, 8)); }
      const firstHit = wt => {
        MU.seed(11);
        const sa = FighterStyle.defaultPlayer(); sa.workout = wt;
        const sb = FighterStyle.defaultCpu(); sb.guard = GuardType.LongGuard;
        const dm = new Match(null, s, sa, sb, false, false, true, false);
        dm.phase = MatchPhase.Fighting; dm.AI[0] = null; dm.AI[1] = null;
        let tick = 0;
        dm.testInput = mm => {
          const a = mm.F[0];
          a.maxStamina = a.startMax; a.stamina = a.startMax;
          const to = mm.F[1].pelvisPos.sub(a.pelvisPos).flat();
          if (to.len() > 0.9) a.moveWorld = to.norm().mul(0.7);
          else if (tick % 45 === 0) { a.in.rearPunch = true; a.in.bodyMod = true; }
        };
        for (; tick < 2400 && dm.F[0].stats.damage <= 0; tick++) dm.tick(dt, null);
        return dm.lastDamageBase > 0 ? dm.lastDamageDealt / dm.lastDamageBase : 0;
      };
      const rW = firstHit(WorkoutType.Weights), rM = firstHit(WorkoutType.Mixed), rC = firstHit(WorkoutType.Calisthenics);
      check('landed hits deal x' + rW.toFixed(3) + ' (weights), x' + rM.toFixed(3) + ' (mixed), x' + rC.toFixed(3) + ' (calisthenics) of the base damage (want 1.2 / 1.1 / 1.0)',
        Math.abs(rW - 1.2) < 0.001 && Math.abs(rM - 1.1) < 0.001 && Math.abs(rC - 1) < 0.001);
      check('struggle multipliers: weights x' + w.struggleMult + ', mixed x' + mix.struggleMult + ', calisthenics x' + cal.struggleMult, near(w.struggleMult, 1.1) && near(mix.struggleMult, 1.05) && near(cal.struggleMult, 1));
      const pressPower = st => {
        const other = FighterStyle.defaultCpu(); other.workout = WorkoutType.Calisthenics;
        const sm = new Match(null, s, st, other, false, false, false, false);
        sm.grapple.debugClinch(sm.F[0], sm.F[1]);
        return sm.grapple.cur.attPow;
      };
      const pW = pressPower(w), pC = pressPower(cal);
      check('a weights fighter\'s struggle presses are ' + (pW / pC).toFixed(3) + 'x a calisthenics fighter\'s (want 1.100)', Math.abs(pW / pC - 1.1) < 0.001);
      check('movement multipliers: calisthenics x' + cal.moveMult + ', mixed x' + mix.moveMult + ', weights x' + w.moveMult, near(cal.moveMult, 1.08) && near(mix.moveMult, 1.04) && near(w.moveMult, 1));
      const walk = st => {
        MU.seed(21);
        const wm = new Match(null, s, st, FighterStyle.defaultCpu(), false, false, true, false);
        wm.phase = MatchPhase.Fighting; wm.AI[0] = null; wm.AI[1] = null;
        for (let i = 0; i < 120; i++) wm.tick(dt, null);
        const p0 = wm.F[0].pelvisPos;
        wm.testInput = mm => { mm.F[0].moveWorld = mm.F[0].leftDir; };
        for (let i = 0; i < 180; i++) wm.tick(dt, null);
        return V3.flatDist(p0, wm.F[0].pelvisPos);
      };
      const wkC = walk(cal), wkW = walk(w);
      check('calisthenics walks ' + f2(wkC) + ' m vs weights ' + f2(wkW) + ' m in 1.5 s (ratio ' + f2(wkC / wkW) + ', want about 1.08)', wkC / wkW > 1.04 && wkC / wkW < 1.12);
    }
    lines.push(fails === 0 ? 'ALL ' + passes + ' RULE CHECKS PASSED' : fails + ' RULE CHECK(S) FAILED, ' + passes + ' passed');
    return { pass: passes, fail: fails, lines: lines };
  },

  // a short CPU-vs-CPU fight: everything stays finite and both fighters keep their feet most of the time
  fight(seconds, seed) {
    MU.seed(seed || 100);
    const s = new Settings();
    const a = FighterStyle.randomCpu(), b = FighterStyle.randomCpu();
    const m = new Match(null, s, a, b, false, false, false, false);
    m.phase = MatchPhase.Fighting;
    const dt = 1 / 120, n = Math.round(seconds / dt);
    let finite = true, standing = 0, samples = 0;
    const t0 = performance.now();
    for (let i = 0; i < n; i++) {
      m.tick(dt, null);
      if (m.phase === MatchPhase.Between && m.phaseTime > 1) m.nextRound();
      if (i % 12 === 0) {
        for (const f of m.F) for (const bd of f.B) if (!isFinite(bd.pos.x + bd.pos.y + bd.pos.z)) finite = false;
        samples++; if (m.F[0].pelvisPos.y > 0.6 && m.F[1].pelvisPos.y > 0.6) standing++;
      }
      if (m.phase === MatchPhase.Results || m.phase === MatchPhase.Replay) break;
    }
    const ms = performance.now() - t0;
    return { finite: finite, standingPct: Math.round(100 * standing / Math.max(1, samples)), msPerSimSecond: ms / seconds, method: m.methodDetail || 'still fighting', thrown: [m.F[0].stats.thrown, m.F[1].stats.thrown], landed: [m.F[0].stats.landed, m.F[1].stats.landed] };
  }
};
