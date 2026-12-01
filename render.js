'use strict';
// KINETIC CAGE mobile - WebGL2 renderer (port of Render.cs + Arena.cs).
// Forward lighting with a shadow map and MSAA like the PC build; tone mapping happens in the lit pass because many
// phones cannot render to float targets, then a post pass adds daze blur, desaturation, vignette and hit flash.

class Mesh { constructor(vao, buffers, count) { this.vao = vao; this.buffers = buffers; this.count = count; } }

class MeshBuilder {
  constructor() { this.v = []; this.i = []; }
  get vertexCount() { return this.v.length / 11; }
  add(p, n, c, u, v) { const idx = this.vertexCount; this.v.push(p.x, p.y, p.z, n.x, n.y, n.z, c.x, c.y, c.z, u, v); return idx; }
  tri(a, b, c) { this.i.push(a, b, c); }
  build(gl) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(this.v), gl.STATIC_DRAW);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(this.i), gl.STATIC_DRAW);
    const stride = 44;
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3); gl.vertexAttribPointer(3, 2, gl.FLOAT, false, stride, 36);
    gl.bindVertexArray(null);
    return new Mesh(vao, [vbo, ibo], this.i.length);
  }
}

const MeshGen = {
  // rounded cone along local Y: sphere r0 at y=-halfLen, sphere r1 at y=+halfLen
  roundedCone(b, r0, r1, halfLen, segs, rings, pos, rot, col, u = 0, v = 0) {
    const prR = [], prY = [], prNR = [], prNY = [];
    if (halfLen < 1e-5) {
      const n = rings * 2;
      for (let i = 0; i <= n; i++) { const th = -Math.PI / 2 + Math.PI * i / n, c = Math.cos(th), s = Math.sin(th); prR.push(r0 * c); prY.push(r0 * s); prNR.push(c); prNY.push(s); }
    } else {
      const phi = Math.asin(MU.clamp((r0 - r1) / (2 * halfLen), -0.99, 0.99));
      for (let i = 0; i <= rings; i++) { const th = -Math.PI / 2 + (phi + Math.PI / 2) * i / rings, c = Math.cos(th), s = Math.sin(th); prR.push(r0 * c); prY.push(-halfLen + r0 * s); prNR.push(c); prNY.push(s); }
      for (let i = 0; i <= rings; i++) { const th = phi + (Math.PI / 2 - phi) * i / rings, c = Math.cos(th), s = Math.sin(th); prR.push(r1 * c); prY.push(halfLen + r1 * s); prNR.push(c); prNY.push(s); }
    }
    const pc = prR.length, start = b.vertexCount, row = segs + 1;
    for (let i = 0; i < pc; i++)
      for (let j = 0; j <= segs; j++) {
        const a = 2 * Math.PI * j / segs, ca = Math.cos(a), sa = Math.sin(a);
        b.add(pos.add(rot.rotate(new V3(prR[i] * ca, prY[i], prR[i] * sa))), rot.rotate(new V3(prNR[i] * ca, prNY[i], prNR[i] * sa)), col, u, v);
      }
    for (let i = 0; i < pc - 1; i++)
      for (let j = 0; j < segs; j++) {
        const a0 = start + i * row + j, b0 = a0 + 1, c0 = start + (i + 1) * row + j + 1, d0 = start + (i + 1) * row + j;
        b.tri(a0, d0, c0); b.tri(a0, c0, b0);
      }
  },
  sphere(b, r, segs, rings, pos, col) { MeshGen.roundedCone(b, r, r, 0, segs, rings, pos, Q.ID, col); },
  bone(b, p0, p1, r0, r1, segs, rings, col) {
    const d = p1.sub(p0), len = d.len();
    const rot = len > 1e-6 ? Q.fromTo(V3.Y, d.div(len)) : Q.ID;
    MeshGen.roundedCone(b, r0, r1, len * 0.5, segs, rings, p0.add(p1).mul(0.5), rot, col);
  },
  box(b, half, pos, rot, col, u = 0, v = 0) {
    const ns = [new V3(1, 0, 0), new V3(-1, 0, 0), new V3(0, 1, 0), new V3(0, -1, 0), new V3(0, 0, 1), new V3(0, 0, -1)];
    const us = [new V3(0, 0, -1), new V3(0, 0, 1), new V3(1, 0, 0), new V3(1, 0, 0), new V3(1, 0, 0), new V3(-1, 0, 0)];
    const vs = [new V3(0, 1, 0), new V3(0, 1, 0), new V3(0, 0, -1), new V3(0, 0, 1), new V3(0, 1, 0), new V3(0, 1, 0)];
    const ext = d => Math.abs(d.x) * half.x + Math.abs(d.y) * half.y + Math.abs(d.z) * half.z;
    for (let f = 0; f < 6; f++) {
      const n = ns[f], uu = us[f], vv = vs[f], hn = ext(n), hu = ext(uu), hv = ext(vv);
      const c = n.mul(hn), wn = rot.rotate(n);
      const i0 = b.add(pos.add(rot.rotate(c.sub(uu.mul(hu)).sub(vv.mul(hv)))), wn, col, u, v);
      const i1 = b.add(pos.add(rot.rotate(c.add(uu.mul(hu)).sub(vv.mul(hv)))), wn, col, u, v);
      const i2 = b.add(pos.add(rot.rotate(c.add(uu.mul(hu)).add(vv.mul(hv)))), wn, col, u, v);
      const i3 = b.add(pos.add(rot.rotate(c.sub(uu.mul(hu)).add(vv.mul(hv)))), wn, col, u, v);
      b.tri(i0, i1, i2); b.tri(i0, i2, i3);
    }
  },
  cylinder(b, r, h, segs, pos, rot, col, caps) {
    const start = b.vertexCount;
    for (let j = 0; j <= segs; j++) {
      const a = 2 * Math.PI * j / segs, ca = Math.cos(a), sa = Math.sin(a), n = rot.rotate(new V3(ca, 0, sa));
      b.add(pos.add(rot.rotate(new V3(r * ca, -h / 2, r * sa))), n, col, 0, 0);
      b.add(pos.add(rot.rotate(new V3(r * ca, h / 2, r * sa))), n, col, 0, 0);
    }
    for (let j = 0; j < segs; j++) { const a0 = start + j * 2, a1 = a0 + 1, b0 = a0 + 2, b1 = a0 + 3; b.tri(a0, a1, b1); b.tri(a0, b1, b0); }
    if (!caps) return;
    for (let side = 0; side < 2; side++) {
      const y = side === 0 ? h / 2 : -h / 2, n = rot.rotate(new V3(0, side === 0 ? 1 : -1, 0));
      const c = b.add(pos.add(rot.rotate(new V3(0, y, 0))), n, col, 0, 0), first = b.vertexCount;
      for (let j = 0; j <= segs; j++) { const a = 2 * Math.PI * j / segs; b.add(pos.add(rot.rotate(new V3(r * Math.cos(a), y, r * Math.sin(a)))), n, col, 0, 0); }
      for (let j = 0; j < segs; j++) { if (side === 0) b.tri(c, first + j + 1, first + j); else b.tri(c, first + j, first + j + 1); }
    }
  },
  // quad with corners p0..p3 (CCW seen from the normal side); uv = (metres along, metres up)
  quad(b, p0, p1, p2, p3, n, col, u0, v0, u1, v1) {
    const a = b.add(p0, n, col, u0, v0), bb = b.add(p1, n, col, u1, v0), c = b.add(p2, n, col, u1, v1), d = b.add(p3, n, col, u0, v1);
    b.tri(a, bb, c); b.tri(a, c, d);
  }
};

const LIT_VS = `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNrm;
layout(location=2) in vec3 aCol;
layout(location=3) in vec2 aUV;
uniform mat4 uViewProj; uniform mat4 uLightVP;
uniform vec3 uPos; uniform vec4 uRot; uniform vec3 uScale;
uniform int uMode; uniform float uTime; uniform float uHype;
out vec3 vWorld; out vec3 vNrm; out vec3 vCol; out vec2 vUV; out vec4 vLightPos; out float vFlash;
vec3 qrot(vec4 q, vec3 v){ return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
void main(){
  vec3 p = aPos * uScale;
  vec3 n = aNrm / uScale;
  vFlash = 0.0;
  if (uMode == 3) {
    float ph = aUV.x;
    float sp = 2.0 + fract(ph*7.31)*3.0;
    float bob = max(0.0, sin(uTime*sp + ph*61.0));
    p.y += bob * (0.01 + 0.10*uHype) * aUV.y;
    float f = fract(sin(floor(uTime*9.0 + ph*3.0)*12.9898 + ph*78.233)*43758.5453);
    vFlash = step(0.9992 - uHype*0.004, f) * aUV.y;
  }
  vec3 w = uPos + qrot(uRot, p);
  vWorld = w;
  vNrm = qrot(uRot, normalize(n));
  vCol = aCol; vUV = aUV;
  vLightPos = uLightVP * vec4(w, 1.0);
  gl_Position = uViewProj * vec4(w, 1.0);
}`;

const LIT_FS = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DShadow;
in vec3 vWorld; in vec3 vNrm; in vec3 vCol; in vec2 vUV; in vec4 vLightPos; in float vFlash;
uniform vec3 uColor; uniform float uSpec; uniform float uGloss; uniform float uWrap; uniform float uRim;
uniform vec3 uEmissive; uniform float uAlpha; uniform int uMode; uniform vec4 uTint;
uniform vec3 uCamPos; uniform vec3 uLightDir; uniform vec3 uLightCol; uniform float uExposure;
uniform sampler2DShadow uShadow; uniform float uShadowTexel; uniform int uShadowTaps; uniform float uTime;
out vec4 fragColor;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x), mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x), f.y); }
float octDist(vec2 p){
  const float c = 0.7071068;
  return max(max(max(abs(p.x), abs(p.y)), max(abs(p.x*c + p.y*c), abs(p.x*c - p.y*c))), 0.0);
}
vec3 matColor(vec2 p){
  vec3 c = vec3(0.80,0.80,0.78);
  c *= 0.93 + 0.07*noise(p*38.0);
  c *= 0.95 + 0.05*noise(p*2.5);
  float r = length(p);
  float ring = 1.0 - smoothstep(0.0, 0.025, abs(r-1.05));
  float ring2 = 1.0 - smoothstep(0.0, 0.012, abs(r-0.93));
  c = mix(c, vec3(0.50,0.05,0.04), max(ring, ring2*0.85));
  float inside = 1.0 - smoothstep(0.90, 0.92, r);
  float k1 = 1.0 - smoothstep(0.05, 0.065, abs(p.x + 0.18));
  float k2 = 1.0 - smoothstep(0.05, 0.065, abs((p.x + 0.12) - abs(p.y)*0.9));
  float kmask = step(abs(p.y), 0.55) * max(k1, k2 * step(-0.18, p.x));
  c = mix(c, vec3(0.08,0.08,0.09), inside * kmask * 0.85);
  float band = smoothstep(3.80, 3.83, octDist(p));
  c = mix(c, vec3(0.05,0.05,0.06), band);
  float red = 1.0 - smoothstep(0.30, 0.32, length(p - vec2(-3.35, 0.0)));
  float blue = 1.0 - smoothstep(0.30, 0.32, length(p - vec2(3.35, 0.0)));
  c = mix(c, vec3(0.55,0.06,0.05), red*0.85);
  c = mix(c, vec3(0.06,0.16,0.55), blue*0.85);
  c *= 1.0 - 0.10*smoothstep(0.55, 0.9, noise(p*1.7)) * (1.0 - smoothstep(2.5, 4.0, r));
  return c;
}
float shadowAt(vec4 lp, float ndl){
  if (uShadowTaps == 0) return 1.0;
  vec3 p = lp.xyz / lp.w * 0.5 + 0.5;
  if (p.x<=0.0||p.x>=1.0||p.y<=0.0||p.y>=1.0||p.z>=1.0) return 1.0;
  float bias = 0.0006 + 0.0025*(1.0 - ndl);
  float z = p.z - bias;
  float t = uShadowTexel * 1.25;
  if (uShadowTaps == 1) {
    float s = texture(uShadow, vec3(p.xy + vec2(-0.5,-0.5)*t, z)) + texture(uShadow, vec3(p.xy + vec2(0.5,-0.5)*t, z))
            + texture(uShadow, vec3(p.xy + vec2(-0.5,0.5)*t, z)) + texture(uShadow, vec3(p.xy + vec2(0.5,0.5)*t, z));
    return s * 0.25;
  }
  float s = 0.0;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) s += texture(uShadow, vec3(p.xy + vec2(float(x),float(y))*t, z));
  return s/9.0;
}
vec3 aces(vec3 x){ return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0); }
void main(){
  vec3 n = normalize(vNrm);
  vec3 base = uColor * mix(vCol, uTint.rgb, uTint.a);
  float alpha = uAlpha;
  if (uMode == 1) base = matColor(vWorld.xz);
  if (uMode == 2) {
    if (!gl_FrontFacing) n = -n;
    vec2 g = vec2(vUV.x + vUV.y, vUV.x - vUV.y) / 0.075;
    vec2 d = abs(fract(g + 0.5) - 0.5);
    float w = min(d.x, d.y);
    float fw = max(fwidth(g.x), fwidth(g.y));
    float wire = 1.0 - smoothstep(0.07, 0.07 + fw*1.2, w);
    float lod = clamp((fw - 0.25) * 2.5, 0.0, 1.0);
    alpha = mix(wire, 0.26, lod) * uAlpha;
    if (alpha < 0.01) discard;
  }
  vec3 L = -uLightDir;
  float ndl = dot(n, L);
  float diff = max((ndl + uWrap) / (1.0 + uWrap), 0.0);
  float sh = shadowAt(vLightPos, max(ndl, 0.0));
  float rr = length(vWorld.xz);
  float spot = 1.0 - smoothstep(5.2, 10.0, rr);
  vec3 V = normalize(uCamPos - vWorld);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(n, H), 0.0), uGloss) * uSpec * step(0.0, ndl);
  vec3 key = uLightCol * spot * sh;
  vec3 col = base * key * diff + key * spec;
  vec3 F1 = normalize(vec3(-0.6, 0.45, 0.65));
  vec3 F2 = normalize(vec3(0.65, 0.35, -0.6));
  col += base * (max(dot(n, F1), 0.0) * vec3(0.20, 0.23, 0.30) + max(dot(n, F2), 0.0) * vec3(0.18, 0.16, 0.14)) * (0.35 + 0.65*spot);
  float up = n.y * 0.5 + 0.5;
  col += base * mix(vec3(0.17, 0.16, 0.15) * (0.25 + 0.9*spot), vec3(0.05, 0.055, 0.07), up);
  float rim = pow(1.0 - max(dot(n, V), 0.0), 3.0);
  col += rim * uRim * vec3(0.55, 0.65, 0.9) * (0.3 + 0.7*spot);
  col += uEmissive + vFlash * vec3(8.0);
  float dist = length(uCamPos - vWorld);
  col = mix(col, vec3(0.010, 0.012, 0.018), 1.0 - exp(-dist * 0.016));
  col = pow(aces(col * uExposure), vec3(1.0/2.2));
  fragColor = vec4(col, alpha);
}`;

const DEPTH_VS = `#version 300 es
layout(location=0) in vec3 aPos;
uniform mat4 uViewProj; uniform vec3 uPos; uniform vec4 uRot; uniform vec3 uScale;
vec3 qrot(vec4 q, vec3 v){ return v + 2.0*cross(q.xyz, cross(q.xyz, v) + q.w*v); }
void main(){ gl_Position = uViewProj * vec4(uPos + qrot(uRot, aPos*uScale), 1.0); }`;
const DEPTH_FS = `#version 300 es
precision mediump float;
void main(){}`;

const POST_VS = `#version 300 es
out vec2 vUV;
void main(){ vec2 p = vec2((gl_VertexID==1)?3.0:-1.0, (gl_VertexID==2)?3.0:-1.0); vUV = p*0.5+0.5; gl_Position = vec4(p,0.0,1.0); }`;
const POST_FS = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 fragColor;
uniform sampler2D uScene; uniform float uVignette; uniform float uFlash; uniform vec3 uFlashCol;
uniform float uBlur; uniform float uDesat; uniform float uTime;
void main(){
  vec2 uv = vUV;
  vec3 c = texture(uScene, uv).rgb;
  if (uBlur > 0.001) {
    vec2 off = vec2(sin(uTime*1.7), cos(uTime*1.3)*0.5) * uBlur * 0.014;
    vec3 g = texture(uScene, uv + off).rgb + texture(uScene, uv - off).rgb;
    vec3 bl = (texture(uScene, uv + vec2(0.003,0.0)*uBlur).rgb + texture(uScene, uv - vec2(0.003,0.0)*uBlur).rgb
             + texture(uScene, uv + vec2(0.0,0.004)*uBlur).rgb + texture(uScene, uv - vec2(0.0,0.004)*uBlur).rgb) * 0.25;
    c = mix(c, mix(g*0.5, bl, 0.5), clamp(uBlur, 0.0, 0.75));
  }
  float l = dot(c, vec3(0.299,0.587,0.114));
  c = mix(c, vec3(l), uDesat);
  vec2 q = uv - 0.5;
  c *= pow(clamp(1.0 - dot(q,q) * uVignette, 0.0, 1.0), 0.4545);
  c = mix(c, uFlashCol, uFlash);
  float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453);
  c += (n - 0.5)/255.0;
  fragColor = vec4(c, 1.0);
}`;

class Shader {
  constructor(gl, vs, fs, name) {
    this.gl = gl; this.locs = new Map();
    const v = Shader.compile(gl, gl.VERTEX_SHADER, vs, name + '.vs'), f = Shader.compile(gl, gl.FRAGMENT_SHADER, fs, name + '.fs');
    this.id = gl.createProgram();
    gl.attachShader(this.id, v); gl.attachShader(this.id, f);
    gl.linkProgram(this.id);
    if (!gl.getProgramParameter(this.id, gl.LINK_STATUS)) throw new Error('Shader link failed (' + name + '): ' + gl.getProgramInfoLog(this.id));
    gl.deleteShader(v); gl.deleteShader(f);
  }
  static compile(gl, type, src, name) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('Shader compile failed (' + name + '): ' + gl.getShaderInfoLog(s));
    return s;
  }
  loc(n) { let l = this.locs.get(n); if (l === undefined) { l = this.gl.getUniformLocation(this.id, n); this.locs.set(n, l); } return l; }
  use() { this.gl.useProgram(this.id); }
  i(n, v) { const l = this.loc(n); if (l) this.gl.uniform1i(l, v); }
  f(n, v) { const l = this.loc(n); if (l) this.gl.uniform1f(l, v); }
  v3(n, v) { const l = this.loc(n); if (l) this.gl.uniform3f(l, v.x, v.y, v.z); }
  v4(n, x, y, z, w) { const l = this.loc(n); if (l) this.gl.uniform4f(l, x, y, z, w); }
  q(n, q) { const l = this.loc(n); if (l) this.gl.uniform4f(l, q.x, q.y, q.z, q.w); }
  m(n, m) { const l = this.loc(n); if (l) this.gl.uniformMatrix4fv(l, false, m); }
}

class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) throw new Error('This device does not support WebGL 2, which the game needs.');
    this.gl = gl;
    this.items = []; this.n = 0;
    this.camPos = V3.ZERO; this.time = 0; this.hype = 0;
    this.lightDir = new V3(-0.22, -1, -0.12).norm();
    this.lightColor = new V3(2.9, 2.75, 2.55);
    this.clearColor = new V3(0.012, 0.014, 0.02);
    this.viewProj = M4.identity(); this.lightVP = M4.identity();
    this.fbW = 0; this.fbH = 0; this.samples = -1; this.shadowSize = 0; this.shadowTaps = 2;
    this.lit = new Shader(gl, LIT_VS, LIT_FS, 'lit');
    this.depth = new Shader(gl, DEPTH_VS, DEPTH_FS, 'depth');
    this.post = new Shader(gl, POST_VS, POST_FS, 'post');
    this.emptyVao = gl.createVertexArray();
    this.maxSamples = gl.getParameter(gl.MAX_SAMPLES) || 0;
    let b = new MeshBuilder(); MeshGen.sphere(b, 1, 18, 8, V3.ZERO, V3.ONE); this.unitSphere = b.build(gl);
    this.fighterCache = new Map();
    this.lost = false;
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
  }

  // quality: 0 low (no shadows, no MSAA), 1 medium, 2 high
  configure(quality) {
    const shadow = [0, 1024, 2048][quality], samples = quality === 0 ? 0 : Math.min(4, this.maxSamples);
    this.shadowTaps = [0, 1, 2][quality];
    if (shadow !== this.shadowSize) this.createShadow(shadow);
    this.wantSamples = samples;
  }
  createShadow(res) {
    const gl = this.gl;
    if (this.shadowTex) { gl.deleteTexture(this.shadowTex); gl.deleteFramebuffer(this.shadowFbo); this.shadowTex = null; }
    this.shadowSize = res;
    if (res <= 0) return;
    this.shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, res, res, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    this.shadowFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowTex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  ensureTargets(w, h) {
    const gl = this.gl, samples = this.wantSamples || 0;
    w = Math.max(1, w | 0); h = Math.max(1, h | 0);
    if (w === this.fbW && h === this.fbH && samples === this.samples) return;
    const del = (f, o) => { if (o) gl[f](o); };
    del('deleteFramebuffer', this.msaaFbo); del('deleteRenderbuffer', this.msaaColor); del('deleteRenderbuffer', this.msaaDepth);
    del('deleteFramebuffer', this.sceneFbo); del('deleteTexture', this.sceneTex); del('deleteRenderbuffer', this.sceneDepth);
    this.msaaFbo = this.msaaColor = this.msaaDepth = null;
    this.fbW = w; this.fbH = h; this.samples = samples;
    // resolved scene texture (+ its own depth when there is no MSAA)
    this.sceneTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.sceneFbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sceneFbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.sceneTex, 0);
    this.sceneDepth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, this.sceneDepth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.sceneDepth);
    if (samples > 1) {
      this.msaaFbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaaFbo);
      this.msaaColor = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.msaaColor);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.RGBA8, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, this.msaaColor);
      this.msaaDepth = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.msaaDepth);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.msaaDepth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
        gl.deleteFramebuffer(this.msaaFbo); gl.deleteRenderbuffer(this.msaaColor); gl.deleteRenderbuffer(this.msaaDepth);
        this.msaaFbo = this.msaaColor = this.msaaDepth = null; this.samples = 0;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  next() { if (this.n >= this.items.length) this.items.push({}); return this.items[this.n++]; }
  add(mesh, pos, rot, scale, color, spec, gloss, wrap, rim, mode, shadow, tint) {
    const d = this.next();
    d.mesh = mesh; d.pos = pos; d.rot = rot; d.scale = scale; d.color = color; d.spec = spec; d.gloss = gloss; d.wrap = wrap; d.rim = rim;
    d.mode = mode; d.shadow = shadow; d.alpha = 1; d.transparent = false; d.emissive = V3.ZERO; d.sort = 0; d.tint = tint || null;
  }
  addTransparent(mesh, pos, rot, scale, color, alpha, mode, emissive, sortDist) {
    const d = this.next();
    d.mesh = mesh; d.pos = pos; d.rot = rot; d.scale = scale; d.color = color; d.alpha = alpha; d.spec = 0.4; d.gloss = 40; d.wrap = 0; d.rim = 0;
    d.mode = mode; d.transparent = true; d.emissive = emissive; d.sort = sortDist; d.shadow = false; d.tint = null;
  }
  addEmissive(mesh, pos, rot, scale, emissive) {
    const d = this.next();
    d.mesh = mesh; d.pos = pos; d.rot = rot; d.scale = scale; d.color = V3.ZERO; d.alpha = 1; d.emissive = emissive; d.spec = 0; d.gloss = 8; d.wrap = 0; d.rim = 0;
    d.mode = 0; d.transparent = false; d.shadow = false; d.sort = 0; d.tint = null;
  }

  setCamera(pos, rot, fovY, aspect, near, far) {
    this.camPos = pos;
    this.viewProj = M4.mul(M4.perspective(fovY, aspect, near, far), M4.viewFrom(pos, rot));
  }
  setupLight() {
    const lv = M4.lookAt(this.lightDir.mul(-18), V3.ZERO, V3.Z);
    this.lightVP = M4.mul(M4.ortho(-6.2, 6.2, -6.2, 6.2, 4, 32), lv);
  }
  drawMesh(s, d) {
    const gl = this.gl;
    s.v3('uPos', d.pos); s.q('uRot', d.rot); s.v3('uScale', d.scale);
    gl.bindVertexArray(d.mesh.vao);
    gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
  }
  setMaterial(d) {
    const s = this.lit;
    s.v3('uColor', d.color); s.f('uSpec', d.spec); s.f('uGloss', Math.max(1, d.gloss)); s.f('uWrap', d.wrap); s.f('uRim', d.rim);
    s.v3('uEmissive', d.emissive); s.f('uAlpha', d.alpha); s.i('uMode', d.mode);
    if (d.tint) s.v4('uTint', d.tint.x, d.tint.y, d.tint.z, d.tint.w); else s.v4('uTint', 0, 0, 0, 0);
  }

  renderScene() {
    const gl = this.gl;
    this.setupLight();
    gl.disable(gl.CULL_FACE); gl.disable(gl.BLEND); gl.disable(gl.SCISSOR_TEST);
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL);
    // shadow pass
    if (this.shadowSize > 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFbo);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.colorMask(false, false, false, false);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      this.depth.use();
      this.depth.m('uViewProj', this.lightVP);
      for (let i = 0; i < this.n; i++) { const d = this.items[i]; if (d.shadow && !d.transparent) this.drawMesh(this.depth, d); }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.colorMask(true, true, true, true);
    }
    // main pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.msaaFbo || this.sceneFbo);
    gl.viewport(0, 0, this.fbW, this.fbH);
    const cc = this.clearColor;
    gl.clearColor(Math.pow(cc.x, 0.4545), Math.pow(cc.y, 0.4545), Math.pow(cc.z, 0.4545), 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const s = this.lit;
    s.use();
    s.m('uViewProj', this.viewProj); s.m('uLightVP', this.lightVP);
    s.v3('uCamPos', this.camPos); s.v3('uLightDir', this.lightDir); s.v3('uLightCol', this.lightColor);
    s.f('uTime', this.time); s.f('uHype', this.hype); s.f('uExposure', 1.0);
    s.i('uShadowTaps', this.shadowSize > 0 ? this.shadowTaps : 0);
    s.f('uShadowTexel', 1 / Math.max(1, this.shadowSize));
    s.i('uShadow', 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowSize > 0 ? this.shadowTex : null);
    for (let i = 0; i < this.n; i++) { const d = this.items[i]; if (d.transparent) continue; this.setMaterial(d); this.drawMesh(s, d); }
    // transparent, back to front
    const tr = [];
    for (let i = 0; i < this.n; i++) if (this.items[i].transparent) tr.push(this.items[i]);
    tr.sort((a, b) => b.sort - a.sort);
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    for (const d of tr) { this.setMaterial(d); this.drawMesh(s, d); }
    gl.depthMask(true); gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    if (this.msaaFbo) {
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.msaaFbo);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.sceneFbo);
      gl.blitFramebuffer(0, 0, this.fbW, this.fbH, 0, 0, this.fbW, this.fbH, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.n = 0;
  }

  // post pass straight onto the canvas
  postProcess(pp) {
    const gl = this.gl, s = this.post;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND);
    s.use();
    s.i('uScene', 0); s.f('uVignette', pp.vignette); s.f('uFlash', pp.flash); s.v3('uFlashCol', pp.flashColor);
    s.f('uBlur', pp.blur); s.f('uDesat', pp.desat); s.f('uTime', pp.time);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.sceneTex);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
  }
  clearScreen(c) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(c.x, c.y, c.z, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  }

  // ---------------- fighters ----------------
  fighterMeshes(f) {
    const st = f.style;
    const key = [st.heightCm, st.reachCm, st.bodyColor, st.gloveColor, st.accentColor].join('|');
    let g = this.fighterCache.get(key);
    if (g) { this.fighterCache.delete(key); this.fighterCache.set(key, g); return g; }
    // group each body part's visuals by material so a part needs only a few draws
    const groups = [];
    for (let p = 0; p < Part.Count; p++) {
      const byMat = new Map();
      for (const v of f.visuals) {
        if (v.part !== p) continue;
        const k = v.kind + '/' + v.spec + '/' + v.gloss;
        let e = byMat.get(k);
        if (!e) { e = { b: new MeshBuilder(), kind: v.kind, spec: v.spec, gloss: v.gloss }; byMat.set(k, e); }
        if (v.type === 0) MeshGen.bone(e.b, v.a, v.b, v.ra, v.rb, 12, 3, v.color);
        else MeshGen.sphere(e.b, v.r, v.r > 0.06 ? 20 : (v.r > 0.03 ? 14 : 8), v.r > 0.06 ? 8 : (v.r > 0.03 ? 6 : 3), v.a, v.color);
      }
      groups.push(Array.from(byMat.values()).map(e => ({ mesh: e.b.build(this.gl), kind: e.kind, spec: e.spec, gloss: e.gloss })));
    }
    this.fighterCache.set(key, groups);
    while (this.fighterCache.size > 6) {
      const oldest = this.fighterCache.keys().next().value, old = this.fighterCache.get(oldest);
      for (const part of old) for (const e of part) { this.gl.deleteVertexArray(e.mesh.vao); for (const b of e.mesh.buffers) this.gl.deleteBuffer(b); }
      this.fighterCache.delete(oldest);
    }
    return groups;
  }
  drawFighter(f, alpha, hideHead) {
    const groups = this.fighterMeshes(f);
    const headDmg = MU.clamp01((100 - f.headHP) / 140 + f.damageFlash * 0.5);
    const tint = new Q(0.9, 0.15, 0.12, headDmg * 0.6);   // (rgb, amount) toward bruised red on the head
    for (let p = 0; p < Part.Count; p++) {
      const b = f.B[p], pos = b.interpPos(alpha), rot = b.interpRot(alpha);
      for (const e of groups[p]) {
        if (hideHead && e.kind === 1) continue;
        const t = (e.kind === 1 && p === Part.Head && e.gloss < 60) ? tint : null;
        this.add(e.mesh, pos, rot, V3.ONE, V3.ONE, e.spec, e.gloss, 0.25, 0.55, 0, true, t);
      }
    }
  }
  drawTrails(f) {
    for (let i = 0; i < 4; i++) {
      const tr = f.trails[i];
      for (let k = 0; k < tr.length; k++) {
        const a = (k + 1) / (tr.length + 1), s = (i < 2 ? 0.045 : 0.05) * f.S * a;
        const c = f.style.gloveRGB.mul(0.5).add(new V3(0.5, 0.5, 0.5));
        this.addTransparent(this.unitSphere, tr[k], Q.ID, new V3(s, s, s), c, 0.22 * a, 0, c.mul(0.6 * a), tr[k].sub(this.camPos).len());
      }
    }
  }
  drawEffects(m) {
    for (const e of m.effects) {
      const k = e.t / e.life, d = e.pos.sub(this.camPos).len();
      if (e.kind === 0) { const s = e.size * (0.6 + 2.2 * k); this.addTransparent(this.unitSphere, e.pos, Q.ID, new V3(s, s, s), e.color, 0.55 * (1 - k), 0, e.color.mul(5 * (1 - k)), d); }
      else if (e.kind === 1) this.addTransparent(this.unitSphere, e.pos, Q.ID, new V3(e.size, e.size, e.size), e.color, 0.7 * (1 - k), 0, e.color.mul(0.4), d);
      else { const s = e.size * (1 + k * 2); this.addTransparent(this.unitSphere, e.pos, Q.ID, new V3(s, s * 0.5, s), e.color, 0.25 * (1 - k), 0, V3.ZERO, d); }
    }
  }
}

// ------------------------------------------------------------------ the cage, platform, crowd and lighting rig
class Arena {
  build(gl, quality) {
    const Ap = Arena.Apothem, rv = Ap / Math.cos(Math.PI / 8), Y = V3.Y;
    // canvas
    let b = new MeshBuilder();
    const matR = (Ap + 0.55) / Math.cos(Math.PI / 8);
    const c = b.add(V3.ZERO, Y, V3.ONE, 0, 0);
    for (let i = 0; i <= 32; i++) {
      const a = i * Math.PI * 2 / 32, sector = Math.floor((a + Math.PI / 8) / (Math.PI / 4)), faceA = sector * Math.PI / 4;
      const rr = (Ap + 0.55) / Math.cos(a - faceA);
      b.add(new V3(Math.cos(a) * rr, 0, Math.sin(a) * rr), Y, V3.ONE, 0, 0);
    }
    for (let i = 0; i < 32; i++) b.tri(c, c + i + 2, c + i + 1);
    this.mat = b.build(gl);
    // platform skirt
    b = new MeshBuilder();
    for (let i = 0; i < 8; i++) {
      const a0 = i * Math.PI / 4 - Math.PI / 8, a1 = a0 + Math.PI / 4;
      const p0 = new V3(Math.cos(a0) * matR, 0, Math.sin(a0) * matR), p1 = new V3(Math.cos(a1) * matR, 0, Math.sin(a1) * matR);
      const n = new V3(Math.cos(i * Math.PI / 4), 0, Math.sin(i * Math.PI / 4)), o = n.mul(0.002);
      MeshGen.quad(b, p0.sub(Y.mul(1.15)), p1.sub(Y.mul(1.15)), p1, p0, n, new V3(0.05, 0.05, 0.06), 0, 0, 1, 1);
      MeshGen.quad(b, p0.sub(Y.mul(0.12)).add(o), p1.sub(Y.mul(0.12)).add(o), p1.sub(Y.mul(0.04)).add(o), p0.sub(Y.mul(0.04)).add(o), n, new V3(0.6, 0.05, 0.04), 0, 0, 1, 1);
    }
    this.skirt = b.build(gl);
    // posts + rails + pads + chain-link panels
    b = new MeshBuilder();
    const br = new MeshBuilder(), bp = new MeshBuilder(), pb = new MeshBuilder();
    const dark = new V3(0.045, 0.045, 0.05), verts = [];
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4 + Math.PI / 8; verts.push(new V3(Math.cos(a) * (rv + 0.06), 0, Math.sin(a) * (rv + 0.06))); }
    for (let i = 0; i < 8; i++) {
      const v = verts[i], w = verts[(i + 1) % 8];
      MeshGen.cylinder(b, 0.11, 1.92, 14, v.add(Y.mul(0.96)), Q.ID, dark, true);
      MeshGen.sphere(b, 0.11, 12, 5, v.add(Y.mul(1.92)), dark);
      const mid = v.add(w).mul(0.5), d = w.sub(v), len = d.len();
      MeshGen.cylinder(br, 0.065, len, 10, mid.add(Y.mul(1.86)), Q.fromTo(V3.Y, d.norm()), dark, false);
      const n = new V3(Math.cos(i * Math.PI / 4 + Math.PI / 4), 0, Math.sin(i * Math.PI / 4 + Math.PI / 4));
      MeshGen.box(bp, new V3(len * 0.5, 0.07, 0.06), mid.add(Y.mul(0.07)).sub(n.mul(0.02)), Q.lookRotation(n, Y), dark);
      MeshGen.quad(pb, v.add(Y.mul(0.13)), w.add(Y.mul(0.13)), w.add(Y.mul(1.84)), v.add(Y.mul(1.84)), n.neg(), V3.ONE, 0, 0.13, len, 1.84);
    }
    this.posts = b.build(gl); this.rails = br.build(gl); this.pads = bp.build(gl); this.fence = pb.build(gl);
    // arena floor + aisle ring
    b = new MeshBuilder();
    MeshGen.cylinder(b, 30, 0.1, 48, new V3(0, -1.2, 0), Q.ID, new V3(0.035, 0.035, 0.04), true);
    this.floor = b.build(gl);
    b = new MeshBuilder();
    for (let i = 0; i < 64; i++) {
      const a0 = i * Math.PI * 2 / 64, a1 = (i + 1) * Math.PI * 2 / 64;
      const p0 = new V3(Math.cos(a0), 0, Math.sin(a0)), p1 = new V3(Math.cos(a1), 0, Math.sin(a1)), dn = Y.mul(1.14);
      MeshGen.quad(b, p0.mul(6.2).sub(dn), p0.mul(6.5).sub(dn), p1.mul(6.5).sub(dn), p1.mul(6.2).sub(dn), Y, new V3(0.5, 0.04, 0.03), 0, 0, 1, 1);
    }
    this.aisle = b.build(gl);
    this.buildCrowd(gl, quality);
    // lighting rig
    b = new MeshBuilder();
    const bl = new MeshBuilder(), metal = new V3(0.08, 0.08, 0.09), half = 4.2, ty = 7.6;
    MeshGen.box(b, new V3(half, 0.12, 0.12), new V3(0, ty, half), Q.ID, metal);
    MeshGen.box(b, new V3(half, 0.12, 0.12), new V3(0, ty, -half), Q.ID, metal);
    MeshGen.box(b, new V3(0.12, 0.12, half), new V3(half, ty, 0), Q.ID, metal);
    MeshGen.box(b, new V3(0.12, 0.12, half), new V3(-half, ty, 0), Q.ID, metal);
    for (let i = -3; i <= 3; i++) {
      const x = i * 1.15, L = new V3(0.22, 0.06, 0.22);
      MeshGen.box(bl, L, new V3(x, ty - 0.18, half), Q.ID, V3.ONE); MeshGen.box(bl, L, new V3(x, ty - 0.18, -half), Q.ID, V3.ONE);
      MeshGen.box(bl, L, new V3(half, ty - 0.18, x), Q.ID, V3.ONE); MeshGen.box(bl, L, new V3(-half, ty - 0.18, x), Q.ID, V3.ONE);
    }
    this.truss = b.build(gl); this.lamps = bl.build(gl);
  }
  buildCrowd(gl, quality) {
    const b = new MeshBuilder(), bs = new MeshBuilder(), Y = V3.Y;
    let s = 77 >>> 0;
    const rnd = () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const shirts = [new V3(0.5, 0.5, 0.52), new V3(0.1, 0.1, 0.12), new V3(0.55, 0.1, 0.08), new V3(0.1, 0.2, 0.5), new V3(0.7, 0.7, 0.68), new V3(0.25, 0.3, 0.2), new V3(0.6, 0.45, 0.15), new V3(0.2, 0.2, 0.22)];
    const skin = [new V3(0.75, 0.58, 0.45), new V3(0.55, 0.38, 0.26), new V3(0.35, 0.24, 0.17), new V3(0.85, 0.68, 0.55)];
    const rows = quality === 0 ? 7 : 13, skip = quality === 0 ? 0.35 : 0.12;
    for (let row = 0; row < rows; row++) {
      const r = 7.4 + row * 0.9, y = -1.15 + row * 0.42, n = Math.floor(2 * Math.PI * r / 0.62), sc = new V3(0.06, 0.06, 0.07);
      for (let k = 0; k < 48; k++) {
        const a0 = k * Math.PI * 2 / 48, a1 = (k + 1) * Math.PI * 2 / 48;
        const d0 = new V3(Math.cos(a0), 0, Math.sin(a0)), d1 = new V3(Math.cos(a1), 0, Math.sin(a1)), yy = Y.mul(y), yl = Y.mul(y - 0.42);
        MeshGen.quad(bs, d0.mul(r - 0.45).add(yy), d1.mul(r - 0.45).add(yy), d1.mul(r + 0.45).add(yy), d0.mul(r + 0.45).add(yy), Y, sc, 0, 0, 0, 0);
        MeshGen.quad(bs, d1.mul(r - 0.45).add(yl), d0.mul(r - 0.45).add(yl), d0.mul(r - 0.45).add(yy), d1.mul(r - 0.45).add(yy), d0.neg(), sc.mul(0.7), 0, 0, 0, 0);
      }
      for (let k = 0; k < n; k++) {
        if (rnd() < skip) continue;
        const a = (k + rnd() * 0.3) * Math.PI * 2 / n;
        if (a % (Math.PI / 4) < 0.05) continue;   // aisles
        const d = new V3(Math.cos(a), 0, Math.sin(a)), basePos = d.mul(r).add(Y.mul(y)), q = Q.lookRotation(d.neg(), Y);
        const shirt = shirts[Math.floor(rnd() * shirts.length)].mul(0.6 + rnd() * 0.5), sk = skin[Math.floor(rnd() * skin.length)];
        const ph = rnd(), hgt = 0.95 + rnd() * 0.12;
        MeshGen.box(b, new V3(0.19, 0.27 * hgt, 0.12), basePos.add(Y.mul(0.45 * hgt)), q, shirt, ph, 1);
        MeshGen.box(b, new V3(0.085, 0.1, 0.09), basePos.add(Y.mul(0.83 * hgt)), q, sk, ph, 1);
      }
    }
    this.crowd = b.build(gl); this.seats = bs.build(gl);
  }
  dispose(gl) {
    for (const k of Object.keys(this)) {
      const m = this[k];
      if (m instanceof Mesh) { gl.deleteVertexArray(m.vao); for (const b of m.buffers) gl.deleteBuffer(b); this[k] = null; }
    }
  }
  draw(r, drawFence) {
    const Z = V3.ZERO, I = Q.ID, O = V3.ONE;
    r.add(this.floor, Z, I, O, O, 0.1, 8, 0, 0, 0, false);
    r.add(this.aisle, Z, I, O, O, 0.1, 8, 0, 0, 0, false);
    r.add(this.seats, Z, I, O, O, 0.05, 8, 0, 0, 0, false);
    r.add(this.crowd, Z, I, O, O, 0.05, 8, 0.3, 0, 3, false);
    r.add(this.mat, Z, I, O, O, 0.12, 12, 0, 0, 1, false);
    r.add(this.skirt, Z, I, O, O, 0.2, 20, 0, 0, 0, false);
    r.add(this.posts, Z, I, O, O, 0.25, 18, 0, 0.2, 0, true);
    r.add(this.rails, Z, I, O, O, 0.25, 18, 0, 0.2, 0, true);
    r.add(this.pads, Z, I, O, O, 0.2, 18, 0, 0, 0, false);
    r.add(this.truss, Z, I, O, O, 0.3, 30, 0, 0, 0, false);
    r.addEmissive(this.lamps, Z, I, O, new V3(9, 8.6, 8));
    // one merged fence mesh, drawn first among the transparent items (the action is almost always inside it)
    if (drawFence) r.addTransparent(this.fence, Z, I, O, new V3(0.16, 0.16, 0.17), 0.95, 2, Z, 100);
  }
}
Arena.Apothem = 4.5;
