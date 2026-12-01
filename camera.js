'use strict';
// KINETIC CAGE mobile - cameras: third person, first person (head-mounted), broadcast, cinematic (port of Camera.cs)

class CameraRig {
  constructor() {
    this.pos = new V3(0, 1.6, -4); this.rot = Q.ID; this.fovDeg = 70; this.near = 0.05;
    this.snap = false; this.hideHeadOf0 = false; this.hideHeadOf1 = false;
    this.look = new V3(0, 1.2, 0); this.sideSign = 1; this.activeMode = 0; this.activeModeHint = -1; this.fpFallback = 0;
  }

  update(m, s, dt, focus, alpha, modeOverride) {
    this.hideHeadOf0 = this.hideHeadOf1 = false;
    const p = m.F[focus], o = m.F[1 - focus];
    const ph = p.P(Part.Head).interpPos(alpha), oh = o.P(Part.Head).interpPos(alpha);
    const pp = p.P(Part.Pelvis).interpPos(alpha), op = o.P(Part.Pelvis).interpPos(alpha);
    const up = V3.Y, mid = pp.add(op).mul(0.5);
    let mode = modeOverride >= 0 ? modeOverride : s.cameraMode;
    if (m.versus && mode !== 2) mode = 2;
    let desired = null, target = null, fov = s.fov, posLambda = 7, lookLambda = 10, gameplay = false;
    if (m.phase === MatchPhase.Replay) {
      const l = m.koSide >= 0 ? m.F[m.koSide] : o;
      const c = l.P(Part.Pelvis).pos.add(l.opp.P(Part.Pelvis).pos).mul(0.5), a = m.replayCamAngle;
      desired = c.add(new V3(Math.cos(a) * 2.9, 1.25, Math.sin(a) * 2.9));
      target = c.add(up.mul(0.85));
      fov = 52; posLambda = 4; lookLambda = 6; mode = -1;
    } else if (m.phase === MatchPhase.Finished && m.loser) {
      const c = m.loser.P(Part.Pelvis).interpPos(alpha), a = m.phaseTime * 0.35 + 0.8;
      desired = c.add(new V3(Math.cos(a) * 2.6, 1.4, Math.sin(a) * 2.6));
      target = c.add(up.mul(0.35));
      fov = 55; posLambda = 3; lookLambda = 5; mode = -1;
    } else if (m.demo || m.phase === MatchPhase.Intro || m.phase === MatchPhase.Between) {
      const a = m.time * (m.demo ? 0.09 : 0.35) + (m.demo ? 0.5 : -1.2), rad = m.demo ? 4.4 : 3.8;
      desired = mid.add(new V3(Math.cos(a) * rad, m.demo ? 1.9 : 1.6, Math.sin(a) * rad));
      target = mid.add(up.mul(1.05));
      fov = 55; posLambda = 2.5; mode = -1;
      if (m.phase === MatchPhase.Intro && m.phaseTime > 2.6) mode = s.cameraMode;
      if (mode >= 0) gameplay = true;
    } else gameplay = true;

    if (!gameplay) {
      this.activeModeHint = mode;
      this.finalize(desired, target, fov, posLambda, lookLambda, dt, s, m);
      this.activeMode = mode;
      return;
    }
    // ---- gameplay cameras ----
    if (mode === 1 && !p.down) this.fpFallback = 0;
    else if (mode === 1 && p.down) this.fpFallback += dt;
    if (mode === 1 && this.fpFallback < 1.2) {
      const head = p.P(Part.Head), hr = head.interpRot(alpha);
      const eye = head.interpPos(alpha).add(hr.rotate(p.eyeLocal));
      const lookDir = oh.sub(eye);
      const lr = Q.lookRotation(lookDir.lenSq() > 1e-4 ? lookDir : hr.rotate(V3.Z), up);
      let stab = s.fpStabilize / 100;
      if (p.down) stab *= 0.2;
      const headLevel = Q.lookRotation(hr.rotate(V3.Z), up);
      const hq = Q.slerp(hr, headLevel, 0.5);
      this.rot = Q.slerp(hq, lr, stab);
      this.pos = eye;
      this.fovDeg = s.fov + 14;
      this.near = 0.02;
      if (focus === 0) this.hideHeadOf0 = true; else this.hideHeadOf1 = true;
      this.look = eye.add(this.rot.rotate(V3.Z));
      this.applyShake(m, s, dt, 0.5);
      this.snap = false;
      this.activeMode = 1;
      return;
    }
    this.near = 0.05;
    let axis = oh.sub(ph).flat();
    const sep = axis.len();
    axis = sep > 0.05 ? axis.div(sep) : p.forward;
    if (mode === 2) {
      const side0 = V3.cross(up, axis), rel = this.pos.sub(mid).flat();
      if (!this.snap && rel.dot(side0) * this.sideSign < -0.3) this.sideSign = -this.sideSign;
      if (this.snap) this.sideSign = 1;
      const side = side0.mul(this.sideSign), dist = 3.1 + sep * 0.55;
      const ground = m.grapple.onGround || p.down || o.down;
      desired = mid.add(side.mul(dist)).add(up.mul(ground ? 2.0 : 1.45));
      target = mid.add(up.mul(ground ? 0.35 : 1.0));
      fov = s.fov - 8;
      posLambda = 4.5;
    } else {
      const right = V3.cross(axis, up);
      const ground = m.grapple.onGround || o.down || p.down;
      if (ground) {
        desired = mid.sub(axis.mul(2.3)).add(right.mul(1.4)).add(up.mul(1.7));
        target = mid.add(up.mul(0.3));
      } else {
        const back = 1.55 + sep * 0.38;
        desired = ph.sub(axis.mul(back)).add(right.mul(0.42)).add(up.mul(0.24));
        target = V3.lerp(ph, oh, 0.62).sub(up.mul(0.06));
      }
    }
    this.activeModeHint = mode;
    this.finalize(desired, target, fov, posLambda, lookLambda, dt, s, m);
    this.activeMode = mode;
  }

  // octagon "radius" (distance to the furthest face plane)
  static octR(p) {
    let d = 0;
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; d = Math.max(d, p.x * Math.cos(a) + p.z * Math.sin(a)); }
    return d;
  }
  // keep the camera inside the fence by orbiting around the target; if impossible, rise above the rail
  static insideCage(desired, target) {
    const R = 4.05;
    if (CameraRig.octR(desired) <= R) return desired;
    const off = desired.sub(target), hor = off.flat().len();
    if (hor > 0.05) {
      const baseYaw = Math.atan2(off.x, off.z);
      for (let i = 1; i <= 11; i++)
        for (let sgn = -1; sgn <= 1; sgn += 2) {
          const a = baseYaw + sgn * i * (Math.PI / 12);
          const c = target.add(new V3(Math.sin(a) * hor, off.y, Math.cos(a) * hor));
          if (CameraRig.octR(c) <= R) return c;
        }
    }
    const dir = hor > 0.05 ? off.flat().div(hor) : V3.X;
    return target.add(dir.mul(Math.min(hor, 1.0))).add(V3.Y.mul(off.y + 1.0));
  }
  static overRail(desired) {
    const r = CameraRig.octR(desired);
    if (r <= 4.05) return desired;
    const fr = desired.flat().len();
    if (fr > 5.8) desired = new V3(desired.x * 5.8 / fr, desired.y, desired.z * 5.8 / fr);
    return desired.withY(Math.max(desired.y, 2.45 + (r - 4.05) * 0.3));
  }

  finalize(desired, target, fov, posLambda, lookLambda, dt, s, m) {
    if (this.activeModeHint === 2) desired = CameraRig.overRail(desired);
    else if (this.activeModeHint >= 0 || m.phase === MatchPhase.Replay || m.phase === MatchPhase.Finished) desired = CameraRig.insideCage(desired, target);
    const r = desired.flat().len();
    if (r > 6.4) desired = new V3(desired.x * 6.4 / r, desired.y, desired.z * 6.4 / r);
    if (desired.y < 0.35) desired = desired.withY(0.35);
    if (this.snap) { this.pos = desired; this.look = target; this.snap = false; }
    else { this.pos = MU.dampV(this.pos, desired, posLambda, dt); this.look = MU.dampV(this.look, target, lookLambda, dt); }
    let d = this.look.sub(this.pos);
    if (d.lenSq() < 1e-6) d = V3.Z;
    this.rot = Q.lookRotation(d, V3.Y);
    this.fovDeg = MU.damp(this.fovDeg, fov, 4, dt);
    this.applyShake(m, s, dt, 1);
  }

  applyShake(m, s, dt, k) {
    const sh = m.shake * s.cameraShake / 3 * k;
    if (sh <= 0.001) return;
    const t = m.time * 40;
    this.pos = this.pos.add(new V3(Math.sin(t * 1.3), Math.sin(t * 1.7 + 1), Math.sin(t * 1.1 + 2)).mul(0.018 * sh));
    this.rot = this.rot.mul(Q.rotZ(Math.sin(t * 0.9) * 0.012 * sh));
  }
}
