/* Slingbug: picture-by-picture animations from sheets of frames (front/sprites.js, tools/build-sprites.mjs), v6.
 * The clock: a screen can only hold a picture for a whole number of its refreshes. At a rate that does not divide into
 * the screen's rate one picture stays 2 refreshes and the next one 3, and even motion limps (Lidor, in three games:
 * "24 does not divide into the screen's refresh rate"). So these animations count REFRESHES, not milliseconds: the
 * screen's rate is measured from the game's own ticks, and every picture is held for the whole number of refreshes
 * nearest to its rate (30 a second: 2 refreshes at 60 Hz, 4 at 120, 6 at 180). The same clock as Tonic Boom's. */
window.SBAnim = PIX => {
  'use strict';
  const RATES = [30, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240, 360], gaps = [];
  let hz = 60, beat = 1, gapN = 0;
  // once a tick, with the tick's length: finds the screen's rate and how many refreshes went by in this tick
  function step(ms) {
    if (!(ms > 0)) { beat = 0; return; }
    gaps[gapN++ % 60] = ms;
    if (gapN >= 20 && gapN % 20 === 0) {                        // the middle one of the last ticks: a few late ticks do not count as a slow screen
      const srt = gaps.slice().sort((x, y) => x - y), raw = 1000 / Math.max(1, srt[srt.length >> 1]);
      hz = RATES.reduce((x, y) => (Math.abs(y - raw) < Math.abs(x - raw) ? y : x));
    }
    beat = Math.max(1, Math.min(12, Math.round(ms * hz / 1000)));
  }
  // flip(30) gives a counter: call it once a tick, it returns the picture's number (with a fraction). A faster game
  // (speed 2 = TURBO) changes the hold by whole refreshes too, or lets a whole number of pictures go by in one refresh.
  function flip(fps) {
    let n = 0;
    return sp => { const want = fps * (sp || 1) / hz; n += beat * (want <= 1 ? 1 / Math.round(1 / want) : Math.round(want)); return n + 1e-6; };
  }
  const SH = {}, live = new Set();
  // the sheets become textures (one picture per sheet, a frame rectangle per picture)
  async function load() {
    const S = window.SB_SPR || {};
    await Promise.all(Object.entries(S).map(async ([name, o]) => {
      const img = new Image(); img.src = o.src; await img.decode();
      const base = PIX.Texture.from(img), frames = [];
      for (let i = 0; i < o.n; i++) frames.push(new PIX.Texture({ source: base.source, frame: new PIX.Rectangle((i % o.cols) * o.fw, Math.floor(i / o.cols) * o.fh, o.fw, o.fh) }));
      SH[name] = { ...o, base, frames };
    }));
    return Object.values(SH).map(s => s.base);
  }
  const has = name => !!SH[name];
  // An effect that plays once: size = its width in the layer's units. It fades out over its last pictures (the sheet's
  // own fade), grows a little while it plays, and removes itself. speed() = the game's speed (1, or 2 in TURBO).
  function play(name, layer, x, y, size, o = {}) {
    const F = SH[name]; if (!F || !layer) return null;
    const s = new PIX.Sprite(F.frames[0]); s.anchor.set(o.ax == null ? 0.5 : o.ax, o.ay == null ? 0.5 : o.ay);
    const k0 = size / F.fw, a0 = o.alpha == null ? 1 : o.alpha, hold = o.hold || 0, total = F.n + hold, fadeAt = total * (1 - (o.fade == null ? F.fade : o.fade));
    s.x = x; s.y = y; s.scale.set(k0 * (o.flip ? -1 : 1), k0); s.alpha = a0; if (o.rot) s.rotation = o.rot; if (o.tint != null) s.tint = o.tint;
    if (o.at != null) layer.addChildAt(s, Math.min(o.at, layer.children.length)); else layer.addChild(s);
    const at = flip(F.fps);
    const a = { step(sp) {
      if (s.destroyed) return false;
      const f = at(sp), i = Math.floor(f);
      if (i >= total) { s.destroy(); return false; }
      s.texture = F.frames[Math.min(i, F.n - 1)];
      const g = 1 + (o.grow || 0) * f / total; s.scale.set(k0 * g * (o.flip ? -1 : 1), k0 * g);
      s.alpha = f > fadeAt ? a0 * Math.max(0, 1 - (f - fadeAt) / Math.max(1, total - fadeAt)) : a0;
      if (o.vy) s.y += o.vy * beat; if (o.vx) s.x += o.vx * beat;
      return true;
    } };
    live.add(a); return s;
  }
  // A creature that loops: returns its sprite and a tick to call once a frame (speed 0 freezes it).
  function loop(name, o = {}) {
    const F = SH[name]; if (!F) return null;
    const s = new PIX.Sprite(F.frames[0]); s.anchor.set(o.ax == null ? 0.5 : o.ax, o.ay == null ? 0.5 : o.ay);
    const at = flip(F.fps), f0 = o.phase ? Math.floor(Math.random() * F.n) : 0;
    return { sp: s, n: F.n, fw: F.fw, fh: F.fh, tick(sp = 1) { if (s.destroyed) return; s.texture = F.frames[(f0 + Math.floor(at(sp))) % F.n]; } };
  }
  // A creature at rest on its sheet's first picture. start() plays its one action through, and at the end it is back on
  // that picture (the sheet's last picture leads straight back to its first: the ladybug, v6.1).
  function act(name, o = {}) {
    const F = SH[name]; if (!F) return null;
    const s = new PIX.Sprite(F.frames[0]); s.anchor.set(o.ax == null ? 0.5 : o.ax, o.ay == null ? 0.5 : o.ay);
    let at = null;
    return { sp: s, n: F.n, fw: F.fw, fh: F.fh, get busy() { return !!at; },
      start() { if (!at && !s.destroyed) at = flip(F.fps); },
      tick(sp = 1) { if (s.destroyed || !at) return; const i = Math.floor(at(sp)); if (i >= F.n) { at = null; s.texture = F.frames[0]; } else s.texture = F.frames[i]; } };
  }
  // once a tick, after step(): moves every playing effect on
  function update(speed = 1) { for (const a of live) if (!a.step(speed)) live.delete(a); }
  return { step, flip, load, has, play, loop, act, update, get hz() { return hz; }, get beat() { return beat; } };
};
