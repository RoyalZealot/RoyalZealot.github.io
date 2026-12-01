'use strict';
// KINETIC CAGE mobile - XPBD rigid body physics (port of Physics.cs): substepped articulated ragdolls with
// joint limits, torque-limited muscle drives, balance supports, grips and contacts with friction.

class Body {
  constructor() {
    this.pos = V3.ZERO; this.prevPos = V3.ZERO; this.vel = V3.ZERO; this.angVel = V3.ZERO;
    this.rot = Q.ID; this.prevRot = Q.ID;
    this.mass = 1; this.invMass = 1; this.invInertia = V3.ONE;
    this.capA = V3.ZERO; this.capB = V3.ZERO; this.radius = 0.05; this.boundR = 0.1;
    this.friction = 0.6; this.staticFriction = 0.9;
    this.owner = null; this.part = 0;
    this.renderPos = V3.ZERO; this.renderRot = Q.ID;
    this.grounded = false;
    this.linDamping = 0.05; this.angDamping = 0.8;
    this.collide = true;
  }
  setup(mass, capA, capB, radius, inertiaScale) {
    this.mass = mass; this.invMass = 1 / mass; this.capA = capA; this.capB = capB; this.radius = radius;
    const axis = capB.sub(capA), len = axis.len();
    this.boundR = Math.max(capA.len(), capB.len()) + radius;
    const L = len + radius * 1.2;
    let ia = 0.5 * mass * radius * radius, ip = mass * (3 * radius * radius + L * L) / 12;
    if (len < 1e-5) ia = ip = 0.4 * mass * radius * radius;
    const ad = len > 1e-5 ? axis.div(len) : V3.Y;
    let I;
    if (Math.abs(ad.x) > 0.7) I = new V3(ia, ip, ip);
    else if (Math.abs(ad.z) > 0.7) I = new V3(ip, ip, ia);
    else I = new V3(ip, ia, ip);
    I = I.mul(inertiaScale);
    this.invInertia = new V3(1 / I.x, 1 / I.y, 1 / I.z);
  }
  mulInvInertiaWorld(v) {
    const l = this.rot.invRotate(v);
    return this.rot.rotate(new V3(l.x * this.invInertia.x, l.y * this.invInertia.y, l.z * this.invInertia.z));
  }
  genInvMassPos(r, n) { const rn = r.cross(n); return this.invMass + rn.dot(this.mulInvInertiaWorld(rn)); }
  genInvMassRot(n) { return n.dot(this.mulInvInertiaWorld(n)); }
  applyRotation(dw) {
    const R = this.rot;
    const q = new Q(dw.x, dw.y, dw.z, 0).mul(R);
    this.rot = new Q(R.x + 0.5 * q.x, R.y + 0.5 * q.y, R.z + 0.5 * q.z, R.w + 0.5 * q.w).norm();
  }
  applyPosImpulse(p, r) { this.pos = this.pos.addScaled(p, this.invMass); this.applyRotation(this.mulInvInertiaWorld(r.cross(p))); }
  applyVelImpulse(p, r) { this.vel = this.vel.addScaled(p, this.invMass); this.angVel = this.angVel.add(this.mulInvInertiaWorld(r.cross(p))); }
  worldPoint(local) { return this.pos.add(this.rot.rotate(local)); }
  pointVel(wp) { return this.vel.add(this.angVel.cross(wp.sub(this.pos))); }
  get segA() { return this.pos.add(this.rot.rotate(this.capA)); }
  get segB() { return this.pos.add(this.rot.rotate(this.capB)); }
  interpPos(a) { return V3.lerp(this.renderPos, this.pos, a); }
  interpRot(a) { return Q.slerp(this.renderRot, this.rot, a); }
}

const XPBD = {
  // move body b's point by +corr relative to a's point (a may be null = static world)
  solvePos(a, ra, b, rb, corr, compliance, h, maxLambda) {
    const c = corr.len();
    if (c < 1e-9) return 0;
    const n = corr.div(c);
    const w = (a ? a.genInvMassPos(ra, n) : 0) + (b ? b.genInvMassPos(rb, n) : 0);
    if (w < 1e-12) return 0;
    let dl = c / (w + compliance / (h * h));
    if (maxLambda > 0 && dl > maxLambda) dl = maxLambda;
    const p = n.mul(dl);
    if (b) b.applyPosImpulse(p, rb);
    if (a) a.applyPosImpulse(p.neg(), ra);
    return dl;
  },
  // rotate b by +dq (world rotation vector) relative to a
  solveRot(a, b, dq, compliance, h, maxLambda) {
    const th = dq.len();
    if (th < 1e-9) return 0;
    const n = dq.div(th);
    const w = (a ? a.genInvMassRot(n) : 0) + (b ? b.genInvMassRot(n) : 0);
    if (w < 1e-12) return 0;
    let dl = th / (w + compliance / (h * h));
    if (maxLambda > 0 && dl > maxLambda) dl = maxLambda;
    const p = n.mul(dl);
    if (b) b.applyRotation(b.mulInvInertiaWorld(p));
    if (a) a.applyRotation(a.mulInvInertiaWorld(p).neg());
    return dl;
  }
};

class Joint {
  constructor() {
    this.a = null; this.b = null; this.la = V3.ZERO; this.lb = V3.ZERO;
    this.hinge = false; this.hingeMin = 0; this.hingeMax = 0;
    this.boneAxisB = new V3(0, -1, 0); this.coneAxisA = new V3(0, -1, 0);
    this.swingMax = 1.5; this.twistMin = -1; this.twistMax = 1;
    this.target = Q.ID;
    this.compliance = 1e-5; this.maxTorque = 200; this.damping = 10;
    this.drive = 1;
    this.name = '';
  }
  solveAnchor(h) {
    const A = this.a, B = this.b;
    const ra = A.rot.rotate(this.la), rb = B.rot.rotate(this.lb);
    XPBD.solvePos(A, ra, B, rb, A.pos.add(ra).sub(B.pos.add(rb)), 0, h, 0);
  }
  solveLimits(h) {
    const A = this.a, B = this.b;
    if (this.hinge) {
      const a1 = A.rot.rotate(V3.X), a2 = B.rot.rotate(V3.X);
      XPBD.solveRot(A, B, a2.cross(a1), 0, h, 0);
      const rel = A.rot.conj().mul(B.rot);
      const ang = MU.wrapAngle(2 * Math.atan2(rel.x, rel.w));
      if (ang < this.hingeMin || ang > this.hingeMax) {
        const t = MU.clamp(ang, this.hingeMin, this.hingeMax);
        XPBD.solveRot(A, B, A.rot.rotate(V3.X).mul(t - ang), 0, h, 0);
      }
    } else {
      const cw = A.rot.rotate(this.coneAxisA), bw = B.rot.rotate(this.boneAxisB);
      const ang = Math.acos(MU.clamp(cw.dot(bw), -1, 1));
      if (ang > this.swingMax) {
        const n = bw.cross(cw), l = n.len();
        if (l > 1e-6) XPBD.solveRot(A, B, n.mul((ang - this.swingMax) / l), 0, h, 0);
      }
      const rel = A.rot.conj().mul(B.rot), t = this.boneAxisB;
      const proj = rel.x * t.x + rel.y * t.y + rel.z * t.z;
      const tw = MU.wrapAngle(2 * Math.atan2(proj, rel.w));
      if (tw < this.twistMin || tw > this.twistMax) {
        const target = MU.clamp(tw, this.twistMin, this.twistMax);
        XPBD.solveRot(A, B, B.rot.rotate(t).mul(target - tw), 0, h, 0);
      }
    }
  }
  solveDrive(h) {
    const s = this.drive;
    if (s <= 0.002) return;
    const desired = this.a.rot.mul(this.target);
    const rv = desired.mul(this.b.rot.conj()).toRotVec();
    XPBD.solveRot(this.a, this.b, rv, this.compliance / s, h, this.maxTorque * s * h * h);
  }
  solveDamping(h) {
    const s = Math.max(this.drive, 0.15);
    if (this.damping <= 0) return;
    const A = this.a, B = this.b;
    const dw = B.angVel.sub(A.angVel), m = dw.len();
    if (m < 1e-5) return;
    const n = dw.div(m), w = A.genInvMassRot(n) + B.genInvMassRot(n);
    if (w < 1e-9) return;
    const k = Math.min(this.damping * s * h, 1);
    const p = n.mul(m * k / w);
    B.angVel = B.angVel.sub(B.mulInvInertiaWorld(p));
    A.angVel = A.angVel.add(A.mulInvInertiaWorld(p));
  }
}

// pulls a body point toward a world target (balance / locomotion assist)
class PointTarget {
  constructor() {
    this.b = null; this.local = V3.ZERO; this.target = V3.ZERO;
    this.compliance = 1e-4; this.maxForce = 800; this.strength = 1; this.maxDownForce = 300;
    this.mode = 0;   // 0 full, 1 vertical (strong up, weak down), 2 horizontal only
    this.enabled = true; this.damping = 0; this.targetVel = V3.ZERO;
  }
  solve(h) {
    if (!this.enabled || this.strength <= 0.002) return;
    const B = this.b, r = B.rot.rotate(this.local);
    let d = this.target.sub(B.pos.add(r)), maxF = this.maxForce;
    if (this.mode === 1) { if (d.y < 0) maxF = this.maxDownForce; d = new V3(0, d.y, 0); }
    else if (this.mode === 2) d = new V3(d.x, 0, d.z);
    XPBD.solvePos(null, V3.ZERO, B, r, d, this.compliance / this.strength, h, maxF * this.strength * h * h);
  }
  damp(h) {
    if (!this.enabled || this.strength <= 0.002 || this.damping <= 0) return;
    const B = this.b;
    let v = B.vel.sub(this.targetVel);
    if (this.mode === 1) v = new V3(0, v.y, 0); else if (this.mode === 2) v = new V3(v.x, 0, v.z);
    const k = Math.min(0.85, this.damping * this.strength * h * B.invMass);
    let dv = v.mul(-k);
    const maxDv = this.maxForce * this.strength * h * B.invMass, l = dv.len();
    if (l > maxDv && l > 1e-9) dv = dv.mul(maxDv / l);
    B.vel = B.vel.add(dv);
  }
}

class OrientTarget {
  constructor() { this.b = null; this.target = Q.ID; this.compliance = 1e-5; this.maxTorque = 300; this.strength = 1; this.enabled = true; this.noYaw = false; this.damping = 0; }
  solve(h) {
    if (!this.enabled || this.strength <= 0.002) return;
    let rv = this.target.mul(this.b.rot.conj()).toRotVec();
    if (this.noYaw) rv = new V3(rv.x, 0, rv.z);
    XPBD.solveRot(null, this.b, rv, this.compliance / this.strength, h, this.maxTorque * this.strength * h * h);
  }
  damp(h) {
    if (!this.enabled || this.strength <= 0.002 || this.damping <= 0) return;
    const w = this.b.angVel, m = w.len();
    if (m < 1e-5) return;
    const k = Math.min(0.8, this.damping * this.strength * h * this.b.genInvMassRot(w.div(m)));
    this.b.angVel = w.mul(1 - k);
  }
}

// soft tether between two bodies (grips in clinch / grappling)
class Tether {
  constructor() { this.a = null; this.b = null; this.la = V3.ZERO; this.lb = V3.ZERO; this.rest = 0; this.compliance = 2e-5; this.maxForce = 500; this.strength = 1; this.enabled = true; }
  solve(h) {
    if (!this.enabled || this.strength <= 0.002 || !this.a || !this.b) return;
    const ra = this.a.rot.rotate(this.la), rb = this.b.rot.rotate(this.lb);
    const d = this.a.pos.add(ra).sub(this.b.pos.add(rb)), len = d.len();
    if (len <= this.rest || len < 1e-6) return;
    XPBD.solvePos(this.a, ra, this.b, rb, d.mul((len - this.rest) / len), this.compliance / this.strength, h, this.maxForce * this.strength * h * h);
  }
}

class PhysicsWorld {
  constructor() {
    this.bodies = []; this.joints = []; this.pointTargets = []; this.orientTargets = []; this.tethers = [];
    this.gravity = new V3(0, -9.81, 0);
    this.apothem = 4.5;
    this.wallN = [];
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; this.wallN.push(new V3(Math.cos(a), 0, Math.sin(a))); }
    this.contacts = []; this.nc = 0;
    this.hits = [];
    this.groupA = null; this.groupB = null;
    this.touching = new Uint8Array(32 * 32); this.touchingNow = new Uint8Array(32 * 32);
  }

  step(dt, substeps) {
    const h = dt / substeps;
    this.hits.length = 0;
    for (const b of this.bodies) b.grounded = false;
    for (let s = 0; s < substeps; s++) {
      this.integrate(h);
      this.detect();
      const J = this.joints;
      for (let i = 0; i < J.length; i++) J[i].solveAnchor(h);
      for (let i = 0; i < J.length; i++) J[i].solveLimits(h);
      for (let i = 0; i < J.length; i++) J[i].solveDrive(h);
      for (const p of this.pointTargets) p.solve(h);
      for (const o of this.orientTargets) o.solve(h);
      for (const t of this.tethers) t.solve(h);
      this.solveContactsPos(h);
      for (let i = 0; i < J.length; i++) J[i].solveAnchor(h);
      this.updateVelocities(h);
      this.solveContactsVel(h);
      for (let i = 0; i < J.length; i++) J[i].solveDamping(h);
      for (const p of this.pointTargets) p.damp(h);
      for (const o of this.orientTargets) o.damp(h);
    }
    for (const b of this.bodies) {
      if (!isFinite(b.pos.x) || !isFinite(b.pos.y) || !isFinite(b.rot.w)) {
        b.pos = isFinite(b.prevPos.x) ? b.prevPos : new V3(0, 1, 0);
        b.rot = Q.ID; b.vel = V3.ZERO; b.angVel = V3.ZERO;
      }
    }
  }

  integrate(h) {
    for (const b of this.bodies) {
      b.prevPos = b.pos; b.prevRot = b.rot;
      if (b.invMass === 0) continue;
      let v = b.vel.add(this.gravity.mul(h)).mul(1 / (1 + h * b.linDamping));
      const vl = v.len(); if (vl > 30) v = v.mul(30 / vl);
      b.vel = v;
      b.pos = b.pos.addScaled(v, h);
      let w = b.angVel.mul(1 / (1 + h * b.angDamping));
      const wl = w.len(); if (wl > 60) w = w.mul(60 / wl);
      b.angVel = w;
      b.applyRotation(w.mul(h));
    }
  }

  updateVelocities(h) {
    const ih = 1 / h;
    for (const b of this.bodies) {
      if (b.invMass === 0) continue;
      b.vel = b.pos.sub(b.prevPos).mul(ih);
      const dq = b.rot.mul(b.prevRot.conj());
      let w = new V3(dq.x, dq.y, dq.z).mul(2 * ih);
      if (dq.w < 0) w = w.neg();
      b.angVel = w;
    }
  }

  addContact(a, b, n, pa, pb, fric, rest, stat) {
    if (this.nc >= 1024) return;
    let c = this.contacts[this.nc];
    if (!c) { c = {}; this.contacts[this.nc] = c; }
    c.a = a; c.b = b; c.n = n;
    c.la = a ? a.rot.invRotate(pa.sub(a.pos)) : pa;
    c.lb = b.rot.invRotate(pb.sub(b.pos));
    const va = a ? a.pointVel(pa) : V3.ZERO;
    c.vnPre = n.dot(b.pointVel(pb).sub(va));
    c.fric = fric; c.rest = rest; c.staticFric = stat; c.lambda = 0;
    this.nc++;
  }

  detect() {
    this.nc = 0;
    for (const b of this.bodies) {
      if (!b.collide || b.invMass === 0) continue;
      const pa = b.segA, pb = b.segB;
      const sphere = b.capA.sub(b.capB).lenSq() < 1e-8;
      for (let e = 0; e < (sphere ? 1 : 2); e++) {
        const p = e === 0 ? pa : pb, r = b.radius;
        if (p.y < r) {
          this.addContact(null, b, V3.Y, new V3(p.x, 0, p.z), new V3(p.x, p.y - r, p.z), b.friction, 0, true);
          b.grounded = true;
        }
        for (let w = 0; w < 8; w++) {
          const W = this.wallN[w];
          const s = p.x * W.x + p.z * W.z + r - this.apothem;
          if (s > 0) { const cp = p.addScaled(W, r); this.addContact(null, b, W.neg(), cp.addScaled(W, -s), cp, 0.35, 0.1, false); }
        }
      }
    }
    if (!this.groupA || !this.groupB) return;
    this.touchingNow.fill(0);
    const GA = this.groupA, GB = this.groupB;
    for (let i = 0; i < GA.length; i++) {
      const a = GA[i];
      if (!a.collide) continue;
      for (let j = 0; j < GB.length; j++) {
        const b = GB[j];
        if (!b.collide) continue;
        const br = a.boundR + b.boundR;
        if (a.pos.sub(b.pos).lenSq() > br * br) continue;
        const cc = PhysicsWorld.closestSegSeg(a.segA, a.segB, b.segA, b.segB);
        const d = cc[1].sub(cc[0]), dist = d.len(), rr = a.radius + b.radius;
        if (dist >= rr) continue;
        let n = dist > 1e-6 ? d.div(dist) : b.pos.sub(a.pos).norm();
        if (n.lenSq() < 0.5) n = V3.Y;
        const pa = cc[0].addScaled(n, a.radius), pb = cc[1].addScaled(n, -b.radius);
        this.addContact(a, b, n, pa, pb, 0.35, 0.2, false);
        const key = i * 32 + j;
        this.touchingNow[key] = 1;
        if (!this.touching[key]) {
          const va = a.pointVel(pa), vb = b.pointVel(pb), vn = n.dot(vb.sub(va));
          if (vn < -0.6) {
            const w = a.genInvMassPos(pa.sub(a.pos), n) + b.genInvMassPos(pb.sub(b.pos), n);
            this.hits.push({ a: a, b: b, point: pa.add(pb).mul(0.5), normal: n, speed: -vn, effMass: w > 1e-6 ? 1 / w : 0, velA: va, velB: vb });
          }
        }
      }
    }
    const t = this.touching; this.touching = this.touchingNow; this.touchingNow = t;
  }

  solveContactsPos(h) {
    for (let i = 0; i < this.nc; i++) {
      const c = this.contacts[i];
      const ra = c.a ? c.a.rot.rotate(c.la) : V3.ZERO;
      const pa = c.a ? c.a.pos.add(ra) : c.la;
      let rb = c.b.rot.rotate(c.lb), pb = c.b.pos.add(rb);
      const d = pa.sub(pb).dot(c.n);
      if (d <= 0) continue;
      c.lambda += XPBD.solvePos(c.a, ra, c.b, rb, c.n.mul(d), c.a ? 2e-7 : 0, h, 0);
      if (c.staticFric) {
        rb = c.b.rot.rotate(c.lb); pb = c.b.pos.add(rb);
        const pbPrev = c.b.prevPos.add(c.b.prevRot.rotate(c.lb));
        const dp = pb.sub(pbPrev), dpt = dp.sub(c.n.mul(dp.dot(c.n))), lt = dpt.len();
        if (lt > 1e-7) {
          const wt = c.b.genInvMassPos(rb, dpt.div(lt));
          if (lt / Math.max(wt, 1e-6) < c.b.staticFriction * c.lambda) XPBD.solvePos(null, V3.ZERO, c.b, rb, dpt.neg(), 0, h, 0);
        }
      }
    }
  }

  solveContactsVel(h) {
    for (let i = 0; i < this.nc; i++) {
      const c = this.contacts[i];
      if (c.lambda <= 0) continue;
      const ra = c.a ? c.a.rot.rotate(c.la) : V3.ZERO, rb = c.b.rot.rotate(c.lb), pb = c.b.pos.add(rb);
      const va = c.a ? c.a.pointVel(c.a.pos.add(ra)) : V3.ZERO;
      const v = c.b.pointVel(pb).sub(va), vn = c.n.dot(v), vt = v.sub(c.n.mul(vn));
      let dv = V3.ZERO;
      const lt = vt.len();
      if (lt > 1e-6) dv = dv.add(vt.mul(-Math.min(c.fric * c.lambda / h, lt) / lt));
      const e = Math.abs(c.vnPre) > 1.0 ? c.rest : 0;
      dv = dv.add(c.n.mul(-vn + Math.max(-e * c.vnPre, 0)));
      const dl = dv.len();
      if (dl < 1e-6) continue;
      const dir = dv.div(dl);
      const w = (c.a ? c.a.genInvMassPos(ra, dir) : 0) + c.b.genInvMassPos(rb, dir);
      if (w < 1e-9) continue;
      const p = dv.div(w);
      c.b.applyVelImpulse(p, rb);
      if (c.a) c.a.applyVelImpulse(p.neg(), ra);
    }
  }

  static closestSegSeg(p1, q1, p2, q2) {
    const d1 = q1.sub(p1), d2 = q2.sub(p2), r = p1.sub(p2);
    const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r), eps = 1e-8;
    let s, t;
    if (a <= eps && e <= eps) { s = t = 0; }
    else if (a <= eps) { s = 0; t = MU.clamp(f / e, 0, 1); }
    else {
      const c = d1.dot(r);
      if (e <= eps) { t = 0; s = MU.clamp(-c / a, 0, 1); }
      else {
        const b = d1.dot(d2), denom = a * e - b * b;
        s = denom > eps ? MU.clamp((b * f - c * e) / denom, 0, 1) : 0;
        t = (b * s + f) / e;
        if (t < 0) { t = 0; s = MU.clamp(-c / a, 0, 1); }
        else if (t > 1) { t = 1; s = MU.clamp((b - c) / a, 0, 1); }
      }
    }
    return [p1.addScaled(d1, s), p2.addScaled(d2, t)];
  }
}
