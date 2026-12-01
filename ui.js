'use strict';
// KINETIC CAGE mobile - 2D overlay (menus + HUD) drawn with Canvas2D in a virtual space 720 units tall.
// The width follows the screen's shape (a 19.5:9 phone is about 1560 wide), so layouts use ui.VW, ui.L and ui.R.

class Col {
  constructor(r, g, b, a = 1) { this.r = r; this.g = g; this.b = b; this.a = a; }
  withA(a) { return new Col(this.r, this.g, this.b, a); }
  mul(k) { return new Col(this.r * k, this.g * k, this.b * k, this.a); }
  static lerp(a, b, t) { return new Col(a.r + (b.r - a.r) * t, a.g + (b.g - a.g) * t, a.b + (b.b - a.b) * t, a.a + (b.a - a.a) * t); }
  static fromVec(v) { return new Col(v.x, v.y, v.z, 1); }
  css() {
    const c = v => Math.max(0, Math.min(255, Math.round(v * 255)));
    return 'rgba(' + c(this.r) + ',' + c(this.g) + ',' + c(this.b) + ',' + Math.max(0, Math.min(1, this.a)).toFixed(3) + ')';
  }
}
Col.White = new Col(1, 1, 1); Col.Black = new Col(0, 0, 0);
Col.Accent = new Col(1, 0.32, 0.16); Col.Accent2 = new Col(0.25, 0.6, 1);
Col.Dim = new Col(0.62, 0.64, 0.68); Col.Panel = new Col(0.05, 0.055, 0.07, 0.86);

class UI {
  constructor(canvas) {
    this.c = canvas; this.ctx = canvas.getContext('2d');
    this.VH = 720; this.VW = 1280; this.scale = 1; this.L = 60; this.R = 1220; this.time = 0;
    this.family = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
    this.curFont = ''; this.measureCache = new Map();
  }
  // cssW/cssH: canvas size in CSS pixels; safe: safe-area insets in CSS pixels (notches)
  resize(cssW, cssH, dpr, safe) {
    const pxW = Math.max(1, Math.round(cssW * dpr)), pxH = Math.max(1, Math.round(cssH * dpr));
    if (this.c.width !== pxW || this.c.height !== pxH) { this.c.width = pxW; this.c.height = pxH; this.curFont = ''; }
    this.scale = pxH / this.VH; this.VW = pxW / this.scale;
    const k = this.VH / Math.max(1, cssH);
    this.L = Math.max(44, (safe ? safe.l : 0) * k + 22);
    this.R = this.VW - Math.max(44, (safe ? safe.r : 0) * k + 22);
    this.B = this.VH - Math.max(0, (safe ? safe.b : 0) * k);
  }
  begin() {
    const x = this.ctx;
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.clearRect(0, 0, this.c.width, this.c.height);
    x.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    x.textBaseline = 'top';
  }
  font(size, title) {
    const f = (title ? '900 ' : '600 ') + Math.round(size * 10) / 10 + 'px ' + this.family;
    if (f !== this.curFont) { this.ctx.font = f; this.curFont = f; }
  }
  rect(x, y, w, h, c) { if (w <= 0 || h <= 0) return; this.ctx.fillStyle = c.css(); this.ctx.fillRect(x, y, w, h); }
  rectGrad(x, y, w, h, top, bottom) {
    const g = this.ctx.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, top.css()); g.addColorStop(1, bottom.css());
    this.ctx.fillStyle = g; this.ctx.fillRect(x, y, w, h);
  }
  rectGradH(x, y, w, h, left, right) {
    const g = this.ctx.createLinearGradient(x, 0, x + w, 0); g.addColorStop(0, left.css()); g.addColorStop(1, right.css());
    this.ctx.fillStyle = g; this.ctx.fillRect(x, y, w, h);
  }
  screenRect(c) { this.rect(0, 0, this.VW, this.VH, c); }
  border(x, y, w, h, t, c) { this.rect(x, y, w, t, c); this.rect(x, y + h - t, w, t, c); this.rect(x, y, t, h, c); this.rect(x + w - t, y, t, h, c); }
  measure(s, size, title) {
    const key = (title ? 'T' : 'U') + size + '|' + s;
    let w = this.measureCache.get(key);
    if (w === undefined) {
      this.font(size, title); w = this.ctx.measureText(s).width;
      if (this.measureCache.size > 4000) this.measureCache.clear();
      this.measureCache.set(key, w);
    }
    return w;
  }
  // align: 0 left, 1 centre, 2 right; y is the top of the text
  text(s, x, y, size, c, align = 0, title = false) {
    const ctx = this.ctx;
    this.font(size, title);
    ctx.textAlign = align === 1 ? 'center' : (align === 2 ? 'right' : 'left');
    ctx.fillStyle = c.css();
    ctx.fillText(s, x, y);
  }
  textShadow(s, x, y, size, c, align = 0, title = false) {
    const o = Math.max(1.5, size * 0.035);
    this.text(s, x + o, y + o, size, new Col(0, 0, 0, 0.6 * c.a), align, title);
    this.text(s, x, y, size, c, align, title);
  }
  // shrink the text until it fits maxW
  fit(s, size, maxW, title) { const w = this.measure(s, size, title); return w > maxW ? size * maxW / w : size; }
  textFit(s, x, y, size, c, align, maxW, title = false) { this.text(s, x, y, this.fit(s, size, maxW, title), c, align, title); }
  wrapped(s, x, y, w, size, c) {
    const words = s.split(' ');
    let line = '';
    for (const wd of words) {
      const test = line.length === 0 ? wd : line + ' ' + wd;
      if (this.measure(test, size, false) > w && line.length > 0) { this.text(line, x, y, size, c); y += size * 1.3; line = wd; }
      else line = test;
    }
    if (line.length > 0) { this.text(line, x, y, size, c); y += size * 1.3; }
    return y;
  }
}
