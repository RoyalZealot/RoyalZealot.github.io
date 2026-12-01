'use strict';
// KINETIC CAGE mobile - math (port of MathLib.cs). Vectors and quaternions are immutable values:
// every operation returns a new object, so sharing references is always safe.

class V2 {
  constructor(x = 0, y = 0) { this.x = x; this.y = y; }
  add(b) { return new V2(this.x + b.x, this.y + b.y); }
  sub(b) { return new V2(this.x - b.x, this.y - b.y); }
  mul(s) { return new V2(this.x * s, this.y * s); }
  len() { return Math.sqrt(this.x * this.x + this.y * this.y); }
  clampLen(max) { const l = this.len(); return (l > max && l > 1e-6) ? this.mul(max / l) : this; }
}
V2.ZERO = new V2(0, 0);

class V3 {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; }
  add(b) { return new V3(this.x + b.x, this.y + b.y, this.z + b.z); }
  sub(b) { return new V3(this.x - b.x, this.y - b.y, this.z - b.z); }
  neg() { return new V3(-this.x, -this.y, -this.z); }
  mul(s) { return new V3(this.x * s, this.y * s, this.z * s); }
  div(s) { const i = 1 / s; return new V3(this.x * i, this.y * i, this.z * i); }
  addScaled(b, s) { return new V3(this.x + b.x * s, this.y + b.y * s, this.z + b.z * s); }
  dot(b) { return this.x * b.x + this.y * b.y + this.z * b.z; }
  cross(b) { return new V3(this.y * b.z - this.z * b.y, this.z * b.x - this.x * b.z, this.x * b.y - this.y * b.x); }
  len() { return Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z); }
  lenSq() { return this.x * this.x + this.y * this.y + this.z * this.z; }
  norm() { const l = this.len(); if (l > 1e-9) { const i = 1 / l; return new V3(this.x * i, this.y * i, this.z * i); } return V3.ZERO; }
  flat() { return new V3(this.x, 0, this.z); }
  withY(y) { return new V3(this.x, y, this.z); }
  clampLen(max) { const l = this.len(); return (l > max && l > 1e-9) ? this.mul(max / l) : this; }
  static dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z; }
  static cross(a, b) { return a.cross(b); }
  static lerp(a, b, t) { return new V3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t); }
  static dist(a, b) { const dx = a.x - b.x, dy = a.y - b.y, dz = a.z - b.z; return Math.sqrt(dx * dx + dy * dy + dz * dz); }
  static flatDist(a, b) { const dx = a.x - b.x, dz = a.z - b.z; return Math.sqrt(dx * dx + dz * dz); }
  static mulv(a, b) { return new V3(a.x * b.x, a.y * b.y, a.z * b.z); }
}
V3.ZERO = new V3(0, 0, 0);
V3.ONE = new V3(1, 1, 1);
V3.X = new V3(1, 0, 0);
V3.Y = new V3(0, 1, 0);
V3.Z = new V3(0, 0, 1);

class Q {
  constructor(x = 0, y = 0, z = 0, w = 1) { this.x = x; this.y = y; this.z = z; this.w = w; }
  static axisAngle(axis, a) { axis = axis.norm(); const s = Math.sin(a * 0.5); return new Q(axis.x * s, axis.y * s, axis.z * s, Math.cos(a * 0.5)); }
  static rotY(a) { return new Q(0, Math.sin(a * 0.5), 0, Math.cos(a * 0.5)); }
  static rotX(a) { return new Q(Math.sin(a * 0.5), 0, 0, Math.cos(a * 0.5)); }
  static rotZ(a) { return new Q(0, 0, Math.sin(a * 0.5), Math.cos(a * 0.5)); }
  mul(b) {
    const a = this;
    return new Q(
      a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
      a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
      a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
      a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z);
  }
  conj() { return new Q(-this.x, -this.y, -this.z, this.w); }
  norm() { const l = Math.sqrt(this.x * this.x + this.y * this.y + this.z * this.z + this.w * this.w); if (l < 1e-9) return Q.ID; const i = 1 / l; return new Q(this.x * i, this.y * i, this.z * i, this.w * i); }
  rotate(v) {
    const X = this.x, Y = this.y, Z = this.z, W = this.w;
    const tx = Y * v.z - Z * v.y + W * v.x, ty = Z * v.x - X * v.z + W * v.y, tz = X * v.y - Y * v.x + W * v.z;
    return new V3(v.x + 2 * (Y * tz - Z * ty), v.y + 2 * (Z * tx - X * tz), v.z + 2 * (X * ty - Y * tx));
  }
  invRotate(v) { return this.conj().rotate(v); }
  static dot(a, b) { return a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w; }
  toRotVec() {
    let x = this.x, y = this.y, z = this.z, w = this.w;
    if (w < 0) { x = -x; y = -y; z = -z; w = -w; }
    const s = Math.sqrt(x * x + y * y + z * z);
    if (s < 1e-7) return new V3(2 * x, 2 * y, 2 * z);
    const k = 2 * Math.atan2(s, w) / s;
    return new V3(x * k, y * k, z * k);
  }
  static fromRotVec(rv) {
    const a = rv.len();
    if (a < 1e-8) return new Q(rv.x * 0.5, rv.y * 0.5, rv.z * 0.5, 1).norm();
    const s = Math.sin(a * 0.5) / a;
    return new Q(rv.x * s, rv.y * s, rv.z * s, Math.cos(a * 0.5));
  }
  static slerp(a, b, t) {
    let d = Q.dot(a, b);
    if (d < 0) { b = new Q(-b.x, -b.y, -b.z, -b.w); d = -d; }
    if (d > 0.9995) return new Q(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t, a.w + (b.w - a.w) * t).norm();
    const th = Math.acos(d), sn = Math.sin(th), wa = Math.sin((1 - t) * th) / sn, wb = Math.sin(t * th) / sn;
    return new Q(a.x * wa + b.x * wb, a.y * wa + b.y * wb, a.z * wa + b.z * wb, a.w * wa + b.w * wb);
  }
  // columns x, y, z of a rotation matrix
  static fromBasis(x, y, z) {
    const m00 = x.x, m01 = y.x, m02 = z.x, m10 = x.y, m11 = y.y, m12 = z.y, m20 = x.z, m21 = y.z, m22 = z.z;
    const tr = m00 + m11 + m22;
    let q;
    if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = new Q((m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s); }
    else if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; q = new Q(0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s); }
    else if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; q = new Q((m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s); }
    else { const s = Math.sqrt(1 + m22 - m00 - m11) * 2; q = new Q((m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s); }
    return q.norm();
  }
  // local +Z -> forward, local +Y -> up
  static lookRotation(forward, up) {
    const z = forward.norm();
    if (z.lenSq() < 1e-8) return Q.ID;
    let x = up.cross(z);
    if (x.lenSq() < 1e-8) x = (Math.abs(z.y) < 0.9 ? V3.Y : V3.X).cross(z);
    x = x.norm();
    return Q.fromBasis(x, z.cross(x), z);
  }
  static fromTo(a, b) {
    a = a.norm(); b = b.norm();
    const d = a.dot(b);
    if (d < -0.99999) { let ax = V3.X.cross(a); if (ax.lenSq() < 1e-6) ax = V3.Y.cross(a); return Q.axisAngle(ax, Math.PI); }
    const c = a.cross(b);
    return new Q(c.x, c.y, c.z, 1 + d).norm();
  }
}
Q.ID = new Q(0, 0, 0, 1);

// column-major 4x4 matrices in Float32Arrays (WebGL layout)
const M4 = {
  identity() { const m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; },
  perspective(fovY, aspect, n, f) {
    const m = new Float32Array(16), t = 1 / Math.tan(fovY * 0.5);
    m[0] = t / aspect; m[5] = t; m[10] = (f + n) / (n - f); m[11] = -1; m[14] = 2 * f * n / (n - f);
    return m;
  },
  ortho(l, r, b, t, n, f) {
    const m = new Float32Array(16);
    m[0] = 2 / (r - l); m[5] = 2 / (t - b); m[10] = -2 / (f - n);
    m[12] = -(r + l) / (r - l); m[13] = -(t + b) / (t - b); m[14] = -(f + n) / (f - n); m[15] = 1;
    return m;
  },
  lookAt(eye, target, up) {
    const f = target.sub(eye).norm();
    let s = f.cross(up).norm();
    if (s.lenSq() < 1e-8) s = f.cross(V3.Z).norm();
    const u = s.cross(f), m = new Float32Array(16);
    m[0] = s.x; m[4] = s.y; m[8] = s.z;
    m[1] = u.x; m[5] = u.y; m[9] = u.z;
    m[2] = -f.x; m[6] = -f.y; m[10] = -f.z;
    m[12] = -s.dot(eye); m[13] = -u.dot(eye); m[14] = f.dot(eye); m[15] = 1;
    return m;
  },
  viewFrom(eye, rot) { return M4.lookAt(eye, eye.add(rot.rotate(V3.Z)), rot.rotate(V3.Y)); },
  mul(a, b) {
    const r = new Float32Array(16);
    for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) {
      let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + rr] * b[c * 4 + k];
      r[c * 4 + rr] = s;
    }
    return r;
  },
  // model matrix from position, rotation and scale
  trs(p, q, s) {
    const x = q.x, y = q.y, z = q.z, w = q.w, m = new Float32Array(16);
    const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    m[0] = (1 - 2 * (yy + zz)) * s.x; m[1] = 2 * (xy + wz) * s.x; m[2] = 2 * (xz - wy) * s.x;
    m[4] = 2 * (xy - wz) * s.y; m[5] = (1 - 2 * (xx + zz)) * s.y; m[6] = 2 * (yz + wx) * s.y;
    m[8] = 2 * (xz + wy) * s.z; m[9] = 2 * (yz - wx) * s.z; m[10] = (1 - 2 * (xx + yy)) * s.z;
    m[12] = p.x; m[13] = p.y; m[14] = p.z; m[15] = 1;
    return m;
  },
  project(m, p) {
    const x = m[0] * p.x + m[4] * p.y + m[8] * p.z + m[12], y = m[1] * p.x + m[5] * p.y + m[9] * p.z + m[13];
    const z = m[2] * p.x + m[6] * p.y + m[10] * p.z + m[14], w = m[3] * p.x + m[7] * p.y + m[11] * p.z + m[15];
    if (Math.abs(w) < 1e-6) return { p: V3.ZERO, w: w };
    return { p: new V3(x / w, y / w, z / w), w: w };
  }
};

const MU = {
  PI: Math.PI,
  Deg: Math.PI / 180,
  clamp(v, a, b) { return v < a ? a : (v > b ? b : v); },
  clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); },
  lerp(a, b, t) { return a + (b - a) * t; },
  smoothStep(t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return t * t * (3 - 2 * t); },
  easeOut(t) { t = t < 0 ? 0 : (t > 1 ? 1 : t); return 1 - (1 - t) * (1 - t); },
  approach(v, target, d) { return v < target ? Math.min(v + d, target) : Math.max(v - d, target); },
  wrapAngle(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; },
  approachAngle(a, target, d) { let x = MU.wrapAngle(target - a); if (x > d) x = d; if (x < -d) x = -d; return MU.wrapAngle(a + x); },
  damp(cur, target, lambda, dt) { return MU.lerp(cur, target, 1 - Math.exp(-lambda * dt)); },
  dampV(cur, target, lambda, dt) { return V3.lerp(cur, target, 1 - Math.exp(-lambda * dt)); },
  yawOf(d) { return Math.atan2(d.x, d.z); },
  dirFromYaw(y) { return new V3(Math.sin(y), 0, Math.cos(y)); },
  bezier(a, c, b, t) { const u = 1 - t; return a.mul(u * u).add(c.mul(2 * u * t)).add(b.mul(t * t)); },
  // seeded PRNG (mulberry32) so tests can be reproducible
  _s: 1234,
  seed(s) { MU._s = s >>> 0; },
  rand() {
    let t = (MU._s = (MU._s + 0x6D2B79F5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  },
  randRange(a, b) { return a + (b - a) * MU.rand(); },
  randInt(a, bExcl) { return a + Math.floor(MU.rand() * (bExcl - a)); }
};
