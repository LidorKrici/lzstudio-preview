/* Lazy Haze: the picture. Builds the scene on Pixi and gives game.js the moves it plays a round with.
 * Nothing in this file decides a result: it only shows what the round's events say.
 * Every picture comes from the asset manifest (assets/assets.js, assets/fx.js, lh-video.js): nothing is drawn here. */
(() => {
  'use strict';
  const PIX = window.PIXI, A = window.LH_ASSETS, FXM = window.LH_FX || {};
  const COLS = 7, ROWS = 5, CELLS = COLS * ROWS;
  // The board is exactly 7 to 5: square cells. The world is measured in the drawn frame's own pixels, top to bottom; a frame
  // whose opening is not 7 to 5 is fitted to the board sideways (SQ; 1 for a frame drawn at 7 to 5).
  const FR = A.images.frame, DRAWN = FR.hole, CH = DRAWN.h / ROWS, CW = CH, SQ = CW * COLS / DRAWN.w;
  const HOLE = { x: DRAWN.x * SQ, y: DRAWN.y, w: CW * COLS, h: DRAWN.h };                   // the opening, in the world's units
  const RAIL = Math.round(DRAWN.w * 0.05 * SQ), RAILB = FR.h - HOLE.y - HOLE.h, ROOF = HOLE.y, ROOF_MIN = Math.round(ROOF * 0.2);
  const V = { speed: 1, ready: false, busy: false, rush: false, cols: COLS, rows: ROWS, CW, CH, HOLE };
  V.reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  V.sfx = () => {};                                          // game.js plugs the sound in here: V.sfx(event, data)
  let app, host, T = {};
  let L = { s: 1, W: 0, H: 0, uh: 0, tall: false, wide: false, left: false };
  let ambC, slothC, slothMask, world, inner, over, tilesC, spotsC, underC, board, restC, outlineC, tagsC, fxBoard, popC, frameS, hudC, logoS, fxTop;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const cxOf = c => (c + 0.5) * CW, cyOf = r => (r + 0.5) * CH, colOf = i => Math.floor(i / ROWS), rowOf = i => i % ROWS;
  const at = i => ({ x: cxOf(colOf(i)), y: cyOf(rowOf(i)) });

  /* ---------- loading ---------- */
  async function image(src) { const i = new Image(); i.src = src; await i.decode(); return i; }
  const maybe = src => image(src).catch(() => null);
  const FX = {}, ANIMS = {}, GROW = {};
  // the frames of a sheet: `cols` to a row, w x h each, `gap` clear pixels between them
  const tiles = (img, w, cols, n, h = w, gap = 0) => { const base = PIX.Texture.from(img), out = []; for (let i = 0; i < n; i++) out.push(new PIX.Texture({ source: base.source, frame: new PIX.Rectangle((i % cols) * (w + gap), Math.floor(i / cols) * (h + gap), w, h) })); return out; };
  const isFx = ([n, f]) => f && f.file && f.size;
  // What the first screen and the first spin need is loaded before PLAY is offered and sent to the graphics card at
  // once (warm): the first time a picture is drawn in a round must never cost a long frame. What a first spin can do
  // without for its first seconds comes right after the first screen (V.loadLater, a moment after PLAY is offered): the
  // PUFF's cloud (a PUFF waits for it, see V.puff), the plants' growth (until it is in, a spot shows its drawn plant),
  // the pots' growth and the two bonus rooms. Measured with tools/load-size.mjs.
  const LATER = ['haze'];
  async function load() {
    const fxs = Object.entries(FXM).filter(isFx).filter(([n]) => !LATER.includes(n)), grows = [];
    const [frameI, logoI, stillI, ats, sheets, gs] = await Promise.all([image('assets/' + FR.file), image('assets/' + A.images.logo.file), maybe(window.LH_VID && window.LH_VID.group ? window.LH_VID.group.still : 'assets/' + A.images['sloth-still'].file),
      Promise.all(A.atlases.map(a => image('assets/' + a.file))), Promise.all(fxs.map(([, f]) => maybe('assets/' + f.file))), Promise.all(grows.map(k => maybe('assets/' + FXM[k].file)))]);
    T.frame = PIX.Texture.from(frameI); T.logo = PIX.Texture.from(logoI); if (stillI) T.still = PIX.Texture.from(stillI);
    A.atlases.forEach((a, k) => { const base = PIX.Texture.from(ats[k]); for (const [n, f] of Object.entries(a.frames)) { T[n] = new PIX.Texture({ source: base.source, frame: new PIX.Rectangle(f.x, f.y, f.w, f.h) }); T[n].meta = f; } });
    fxs.forEach(([n, f], k) => { if (sheets[k]) FX[n] = { ...f, frames: tiles(sheets[k], f.size, f.cols, f.n) }; });
    grows.forEach((k, i) => { if (gs[i]) GROW[k] = { ...FXM[k], frames: tiles(gs[i], FXM[k].tile, FXM[k].cols, FXM[k].n) }; });
  }
  function warmOne(t) { const ts = app && app.renderer.texture, s = t && t.source; if (ts && ts.initSource && s) try { ts.initSource(s); } catch (e) { /* it is sent on its first draw instead */ } }
  function warm() { const seen = new Set(); for (const t of [...Object.values(T), ...Object.values(FX).flatMap(f => f.frames), ...Object.values(GROW).flatMap(f => f.frames)]) { const s = t && t.source; if (!s || seen.has(s)) continue; seen.add(s); warmOne(t); } }
  // The symbols' win motion: one sheet a symbol, fetched one after the other. A symbol whose sheet is not here yet
  // simply stays on its still picture.
  let animsAsked = null;
  V.loadAnims = () => animsAsked || (animsAsked = (async () => {
    for (const [code, f] of Object.entries(FXM.sym || {})) {
      const img = await maybe('assets/' + f.file); if (!img) continue;
      ANIMS[code] = { ...f, frames: tiles(img, f.tw, f.cols, f.n, f.th, f.gap || 0) }; warmOne(ANIMS[code].frames[0]);
    }
  })());
  const spr = (name, ax = 0.5, ay = 0.5) => { const s = new PIX.Sprite(T[name] || PIX.Texture.EMPTY); s.anchor.set(ax, ay); return s; };

  /* ---------- the clock of picture-by-picture animations ----------
   * A screen can only hold a picture for a whole number of its refreshes: at a rate that does not divide into the
   * screen's rate one picture stays 2 refreshes and the next one 3, and even motion limps. So these animations count
   * REFRESHES, not milliseconds. The screen's rate is measured from the game's own ticks, and every picture is held
   * for the whole number of refreshes nearest to its rate (30 a second: 2 refreshes at 60 Hz, 4 at 120, 6 at 180). */
  const RATES = [30, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240, 360], gaps = [];
  let hz = 60, beat = 1, gapN = 0;
  function stepClock(ms) {
    gaps[gapN++ % 60] = ms;
    if (gapN >= 20 && gapN % 20 === 0) { const srt = gaps.slice().sort((x, y) => x - y), raw = 1000 / Math.max(1, srt[srt.length >> 1]); hz = RATES.reduce((x, y) => (Math.abs(y - raw) < Math.abs(x - raw) ? y : x)); }
    beat = Math.max(1, Math.min(12, Math.round(ms * hz / 1000)));
  }
  // flip(30) gives a counter: call it once a tick with the game's speed, it returns the picture's number (with a fraction).
  function flip(fps) { let n = 0; return sp => { const want = fps / (sp || 1) / hz; n += beat * (want <= 1 ? 1 / Math.round(1 / want) : Math.round(want)); return n + 1e-6; }; }
  let dbgN = 0, DBG = null;                                  // with ?lhdebug=1: every picture every animation shows, tick by tick (for tools/measure.mjs)
  const parts = [];
  function stepParts(dt) { for (let i = parts.length - 1; i >= 0; i--) if (!parts[i].step(dt)) parts.splice(i, 1); }
  // An animated effect from its sheet. size = its width in the layer's units. One that plays once fades out over its
  // last frames and is gone; a looping one returns its sprite: destroy it to stop it.
  // A drawn animation always plays at its own rate (30 a second for the effects), also in TURBO and when a spin is
  // hurried: a faster game only starts the next thing sooner. o.cues: [[n, fn], ...] calls fn when frame n is on the
  // screen (the PUFF changes the symbols when its cloud really covers them); a cue never left behind: if the effect is
  // gone first, it is called then. o.done: called when it is gone.
  function fx(name, x, y, size, layer, o = {}) {
    let cues = (o.cues || []).slice();
    const F = FX[name]; if (!F) { cues.forEach(c => c[1]()); if (o.done) o.done(); return null; }
    const s = new PIX.Sprite(F.frames[0]); s.anchor.set(o.ax == null ? 0.5 : o.ax, o.ay == null ? 0.5 : o.ay); if (F.add) s.blendMode = 'add';
    const a0 = o.alpha == null ? 1 : o.alpha, k0 = size / F.size, fadeAt = F.n * (1 - F.fade), flipX = o.flipX ? -1 : 1;
    s.x = x; s.y = y; s.scale.set(k0 * flipX, k0); s.alpha = a0; if (o.tint != null) s.tint = o.tint; if (o.rot) s.rotation = o.rot;
    if (o.at != null) layer.addChildAt(s, o.at); else layer.addChild(s);
    const tick = flip(F.fps), f0 = o.phase ? Math.floor(Math.random() * F.n) : 0, dbg = DBG ? 'fx-' + name + '#' + (++dbgN) : '';
    const fire = i => { if (!cues.length) return; const due = cues.filter(c => i >= c[0]); cues = cues.filter(c => i < c[0]); due.forEach(c => c[1]()); };
    parts.push({ step() {
      if (s.destroyed) { fire(Infinity); return false; }
      const f = f0 + tick(1); let i = Math.floor(f);
      fire(i);
      if (F.loop) i %= F.n;
      else {
        if (i >= F.n) { s.destroy(); fire(Infinity); if (o.done) o.done(); return false; }
        const u = F.fade && f > fadeAt ? Math.min(1, (f - fadeAt) / (F.n - fadeAt)) : 0;
        if (u && F.out !== 'shrink') s.alpha = a0 * (1 - u);
        const k = k0 * (1 + (o.grow || 0) * f / F.n) * (F.out === 'shrink' ? 1 - u * u : 1); s.scale.set(k * flipX, k);
      }
      s.texture = F.frames[i]; if (DBG) DBG.push([dbg, i]); return true;
    } });
    return s;
  }
  V.fx = fx; V.fxLen = name => (FX[name] ? FX[name].n / FX[name].fps * 1000 : 0);

  /* ---------- tweens ---------- */
  const tweens = [];
  const EASE = {
    lin: t => t, out: t => 1 - (1 - t) ** 3, in: t => t * t, in3: t => t * t * t, io: t => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)),
    back: t => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
    spring: t => 1 - Math.cos(t * Math.PI * 3.2) * Math.exp(-t * 5.2),
  };
  const getP = (o, k) => (k === 'sx' ? o.scale.x : k === 'sy' ? o.scale.y : k === 's' ? o.scale.y : o[k]);
  const setP = (o, k, v) => { if (k === 'sx') o.scale.x = v; else if (k === 'sy') o.scale.y = v; else if (k === 's') o.scale.set(o.scale.x < 0 ? -v : v, v); else o[k] = v; };
  // tw(object, { x, y, rotation, alpha, s, sx, sy }, ms, ease, delay): resolves when it is done. Follows the round's speed.
  function tw(o, to, ms, ease = 'out', delay = 0) { return new Promise(res => tweens.push({ o, to, from: null, t: -delay * V.speed, d: Math.max(1, ms * V.speed), e: EASE[ease] || EASE.out, res })); }
  const pause = ms => tw({ a: 0 }, { a: 1 }, ms, 'lin');
  // the same on the pictures' own clock, whatever the round's speed: what has to keep step with a clip (the sloth's breath)
  function twReal(o, to, ms, ease = 'out', delay = 0) { return new Promise(res => tweens.push({ o, to, from: null, t: -delay, d: Math.max(1, ms), e: EASE[ease] || EASE.out, res })); }
  const hold = ms => twReal({ a: 0 }, { a: 1 }, ms, 'lin');
  function stepTweens(dt) {
    for (let i = tweens.length - 1; i >= 0; i--) {
      const w = tweens[i];
      if (w.o.destroyed) { tweens.splice(i, 1); w.res(); continue; }
      w.t += dt; if (w.t < 0) continue;
      if (!w.from) { w.from = {}; for (const k in w.to) w.from[k] = getP(w.o, k); }
      const u = Math.min(1, w.t / w.d), e = w.e(u);
      for (const k in w.to) setP(w.o, k, w.from[k] + (w.to[k] - w.from[k]) * e);
      if (u >= 1) { tweens.splice(i, 1); w.res(); }
    }
  }
  function killTweens(o) { for (let i = tweens.length - 1; i >= 0; i--) if (tweens[i].o === o) { const w = tweens[i]; tweens.splice(i, 1); w.res(); } }

  /* ---------- the golden digits ---------- */
  // A row of the drawn glyphs (0-9 x + . , $). `h` is the height of a digit. tint: a darker ink for numbers on a gold plate.
  function digits(text, h, tint) {
    const c = new PIX.Container(), k = h / A.digitHeight; let x = 0;
    for (const ch of String(text)) {
      const t = T['d-' + ch]; if (!t) { x += h * 0.26; continue; }
      const s = new PIX.Sprite(t); s.anchor.set(0, 1); s.scale.set(k); s.x = x; s.y = (t.meta.dy || 0) * k; if (tint != null) s.tint = tint; c.addChild(s);
      x += t.width * k * (ch === '.' || ch === ',' ? 0.78 : 0.86);
    }
    c.pivot.set(x / 2, -h / 2); c.textW = x; c.textH = h;
    return c;
  }
  const fitW = (d, max) => { if (d.textW > max) d.scale.set(max / d.textW); return d; };
  // A number on the dark glass plate with the lime outline (win amounts, totals).
  function plated(text, h) {
    const c = new PIX.Container(), d = digits(text, h), p = spr('plate'), w = d.textW + h * 0.9, ph = h * 1.5;
    if (T.plate) { p.width = w; p.height = ph; c.addChild(p); }
    c.addChild(d); c.textW = w; c.num = d;
    return c;
  }

  /* ---------- symbols ---------- */
  // The box a symbol is fitted into, as a share of its cell: the symbol fills the cell and leans a little over its edge,
  // so the board reads dense and from far away.
  const SHARE = { S: 1.06, G: 1.04, Y: 1.04 }, SHARE0 = 1.02;
  function makeSym(code, val) {
    const c = new PIX.Container(), b = new PIX.Container(), t = T['sym-' + code] || PIX.Texture.EMPTY;
    const k = CH * (SHARE[code] || SHARE0) / Math.max(t.width, t.height), pic = new PIX.Sprite(t);
    pic.anchor.set(0.5); pic.scale.set(k); b.addChild(pic); c.addChild(b);
    c.$ = { code, val: val || 0, body: b, pic, side: Math.max(t.width, t.height) * k, anim: null, lab: null };
    if (code === 'G' && val) {                               // a golden seed carries its value until it has planted it
      const d = fitW(digits('x' + val, CH * 0.3), CW * 0.6); d.x = -CW * 0.46 + d.textW * d.scale.x / 2; d.y = -CH * 0.32; b.addChild(d); c.$.lab = d;
    }
    return c;
  }
  // A symbol's own win motion, from its sheet: it plays in place of the still picture. Without a sheet it only swells.
  // The motion begins and ends on the still picture: the sheet's first frame is the symbol at rest, the last frame
  // leads back into it, and the change between the still picture and the sheet is softened over three refreshes.
  // Where the symbol at rest sits in a tile and how large it is there (rest, cx, cy) comes with the sheet (assets/fx.js), not from here.
  const SOFT = 3;
  function symPlay(s, loops = 1) {
    const d = s.$, an = ANIMS[d.code]; if (!an || V.reduced || s.destroyed) return 0;
    if (!d.anim) { d.anim = new PIX.Sprite(an.frames[0]); d.anim.anchor.set(an.cx / an.tw, an.cy / an.th); d.anim.scale.set(d.side / an.rest); d.anim.visible = false; d.body.addChildAt(d.anim, 1); }
    const tick = flip(an.fps), a = d.anim, total = an.n * loops, dbg = DBG ? 'sym-' + d.code + '#' + (++dbgN) : ''; d.playing = (d.playing || 0) + 1; const me = d.playing; let n = 0, out = 0;
    a.texture = an.frames[0]; a.alpha = a.visible ? a.alpha : 0; a.visible = true; d.pic.visible = true; d.on = true;
    parts.push({ step() {
      if (s.destroyed) return false;
      if (d.playing !== me) return false;                     // a new play of the same symbol has taken over
      if (out) { out++; a.alpha = Math.max(0, 1 - out / SOFT); if (out >= SOFT) { a.visible = false; d.on = false; return false; } return true; }
      const i = Math.floor(tick(1)); n++;
      if (n <= SOFT) { a.alpha = n / SOFT; if (n === SOFT) d.pic.visible = false; }
      if (i >= total) { a.texture = an.frames[0]; d.pic.visible = true; out = 1; a.alpha = 1 - 1 / SOFT; return true; }
      a.texture = an.frames[i % an.n]; if (DBG) DBG.push([dbg, i]);
      return true;
    } });
    return an.n / an.fps * 1000 * loops;
  }
  V.animLen = code => (ANIMS[code] ? ANIMS[code].n / ANIMS[code].fps * 1000 : 0);

  /* ---------- the board ---------- */
  const cells = new Array(CELLS).fill(null);                 // the symbol in every pane, or null
  const gvMap = gv => new Map((gv || []).map(([c, v]) => [c, v]));
  function clearBoard() { for (let i = 0; i < CELLS; i++) if (cells[i]) { cells[i].destroy({ children: true }); cells[i] = null; } }
  function place(i, code, val, layer) { const s = makeSym(code, val), p = at(i); s.x = p.x; s.y = p.y; (layer || board).addChild(s); cells[i] = s; return s; }
  V.setBoard = (str, gv) => { clearBoard(); const m = gvMap(gv); [...str].forEach((ch, i) => place(i, ch, m.get(i), restC)); };
  V.count = code => cells.filter(s => s && s.$.code === code).length;
  V.find = code => { const out = []; cells.forEach((s, i) => { if (s && s.$.code === code) out.push(i); }); return out; };
  V.symAt = i => cells[i];
  // A pane's symbol turns into another (under the sloth's cloud).
  V.swap = (i, code) => { const old = cells[i]; if (old) old.destroy({ children: true }); const s = place(i, code, 0, restC); s.scale.set(0.55); tw(s, { s: 1 }, 280, 'back'); };
  // The old board falls out through the floor, column after column. The new one is already on its way down.
  V.dropOut = async () => {
    const all = [];
    for (let i = 0; i < CELLS; i++) { const s = cells[i]; if (!s) continue; cells[i] = null; board.addChild(s); all.push(tw(s, { y: HOLE.h + CH * (0.8 + rowOf(i) * 0.22) }, 190 + (ROWS - rowOf(i)) * 16, 'in', colOf(i) * 22).then(() => s.destroy({ children: true }))); }
    await Promise.all(all);
  };
  function land(s, i, st) {
    restC.addChild(s);                                        // at rest a symbol is over the frame: nothing cuts it, or its motion
    const b = s.$.body, code = s.$.code, k = 'SYG'.includes(code) ? 1.35 : 1;
    b.scale.set(1 + 0.11 * k, 1 - 0.13 * k); tw(b, { sx: 1, sy: 1 }, 280, 'spring');
    if (code === 'S') { V.sfx('scatter', ++st.badges); symPlay(s); } else if (code === 'Y') V.sfx('joint-land', colOf(i)); else if (code === 'G') V.sfx('seed-land', colOf(i));
    if (!st.cols.has(colOf(i))) { st.cols.add(colOf(i)); V.sfx('land', colOf(i)); }
    if (st.onLand) st.onLand(s, i);
  }
  async function fall(s, i, fromY, delay, st) {
    if (s.parent !== board) board.addChild(s);                // while it falls a symbol is under the frame: it comes in from behind the top beam
    s.y = fromY; const y1 = cyOf(rowOf(i));
    await tw(s, { y: y1 }, 165 + Math.sqrt(Math.max(0, y1 - fromY)) * 7, 'in', delay);
    if (s.destroyed) return;                                 // the board was cleared while it fell
    land(s, i, st);
  }
  // A new board drops in. Rows land from the bottom up, columns one after the other.
  // opt.need: how many badges open a bonus. Once need-1 badges are down, every column that is left waits a moment
  // longer (the same wait whether another badge comes or not). opt.onTease is called when that starts.
  V.dropIn = async (str, gv, opt = {}) => {
    const m = gvMap(gv), st = { cols: new Set(), badges: 0, onLand: opt.onLand }, all = [];
    let seen = 0, extra = 0, teased = false;
    for (let c = 0; c < COLS; c++) {
      if (opt.need && seen >= opt.need - 1) { extra += 400; if (!teased) { teased = true; if (opt.onTease) pause(c * 56 + 90).then(opt.onTease); } }
      for (let r = ROWS - 1; r >= 0; r--) {
        const i = c * ROWS + r, s = place(i, str[i], m.get(i));
        if (str[i] === 'S') seen++;
        all.push(fall(s, i, -CH * (0.6 + (ROWS - 1 - r) * 1.12), c * 56 + extra + (ROWS - 1 - r) * 24, st));
      }
    }
    await Promise.all(all);
    return teased;
  };
  // The winners go, each in a drawn burst of its own.
  V.pop = async list => {
    const out = [];
    list.forEach((i, n) => {
      const s = cells[i]; if (!s) return; cells[i] = null;
      out.push(pause(n * 9).then(() => { if (s.destroyed) return; fx('burst', s.x, s.y, CW * 1.55, fxBoard, { rot: rnd(0, 6.283), grow: 0.25 }); return tw(s, { s: 1.24 }, 90, 'out'); }).then(() => (s.destroyed ? 0 : tw(s, { s: 0.5, alpha: 0 }, 90, 'in'))).then(() => { if (!s.destroyed) s.destroy({ children: true }); }));
    });
    await Promise.all(out);
  };
  // What is left slides down, and the new symbols ("xx|x||xxx|x|x|": per column, top to bottom) drop in above it.
  // gv: the values of the new seeds, by the pane they land in.
  V.refill = async (refill, gv, onLand) => {
    const m = gvMap(gv), st = { cols: new Set(), badges: V.count('S'), onLand }, cols = String(refill || '').split('|'), all = [];
    for (let c = 0; c < COLS; c++) {
      const keep = []; for (let r = 0; r < ROWS; r++) { const s = cells[c * ROWS + r]; if (s) keep.push(s); cells[c * ROWS + r] = null; }
      const fresh = [...(cols[c] || '')].slice(0, ROWS - keep.length), n = ROWS - keep.length;
      keep.forEach((s, k) => { const i = c * ROWS + n + k; cells[i] = s; if (Math.abs(s.y - cyOf(n + k)) > 1) all.push(fall(s, i, s.y, c * 28 + (ROWS - n - k) * 10, st)); });
      for (let r = fresh.length - 1; r >= 0; r--) {
        const i = c * ROWS + r + (n - fresh.length), s = makeSym(fresh[r], m.get(i)); s.x = cxOf(c); board.addChild(s); cells[i] = s;
        all.push(fall(s, i, -CH * (0.6 + (fresh.length - 1 - r) * 1.12), c * 28 + (fresh.length - 1 - r) * 34 + 50, st));
      }
    }
    await Promise.all(all);
  };

  /* ---------- grow spots: what grows behind the glass ---------- */
  const lvl = new Array(CELLS).fill(0), spot = Array.from({ length: CELLS }, () => ({ tile: null, plant: null, tag: null }));
  const mulOf = lv => (lv >= 2 ? 2 ** (lv - 1) : 0);
  const stillOf = lv => (lv >= 8 ? 'plant-3' : lv >= 5 ? 'plant-2' : 'plant-1'), STILL_H = { 'plant-1': 0.6, 'plant-2': 0.78, 'plant-3': 0.96 };
  const growFrame = (G, lv) => Math.round((Math.min(11, lv) - 2) * (G.n - 1) / 9);
  // the multiplier sits in the bottom right corner of its cell, in front of the symbol
  const cornerTag = (i, d) => { const p = at(i); d.x = p.x + CW * 0.47 - d.textW * d.scale.x / 2; d.y = p.y + CH * 0.47 - d.textH * d.scale.y / 2; return d; };
  const tagOf = lv => fitW(digits('x' + mulOf(lv), CH * 0.3), CW * 0.74);
  const tagAt = i => { const v = spot[i].tag; return v ? { x: v.x, y: v.y } : { x: at(i).x + CW * 0.2, y: at(i).y + CH * 0.32 }; };
  let garden = false;                                        // SLOW GROW has its own board: no spots there
  function paneLook(i) { const on = lvl[i] >= 1 && !garden, t = spot[i].tile; if (t.visible !== on) { t.visible = on; if (on && !V.reduced) { t.alpha = 0; tw(t, { alpha: 0.92 }, 220); } } }
  // Shows pane i at spot level lv. grow: it has just gained the level (the plant shoots up, the number lands).
  V.setSpot = (i, lv, grow) => {
    const v = spot[i], was = lvl[i], p = at(i), G = GROW.plant; lvl[i] = lv; paneLook(i);
    if (lv < 2) { if (v.plant) { v.plant.destroy(); v.plant = null; } }
    else {
      if (!v.plant) { v.plant = new PIX.Sprite(PIX.Texture.EMPTY); v.plant.x = p.x; spotsC.addChild(v.plant); v.from = -1; }
      const pl = v.plant;
      if (G) {                                               // one drawn growth, from small to large: the level picks the frame
        const f1 = growFrame(G, lv), f0 = grow && v.from >= 0 ? v.from : (grow ? Math.max(0, f1 - 3) : f1), k = CH * 1.12 / G.tile;
        pl.anchor.set(0.5, G.ground); pl.y = p.y + CH * 0.49; pl.scale.set(k); v.from = f1; v.k = k;
        if (grow && f0 < f1 && !V.reduced) { const tick = flip(30); parts.push({ step() { if (pl.destroyed || v.from !== f1) return false; const f = Math.min(f1, f0 + Math.floor(tick(1))); pl.texture = G.frames[f]; return f < f1; } }); pl.texture = G.frames[f0]; }
        else pl.texture = G.frames[f1];
      } else {
        const name = stillOf(lv), t = T[name], k = Math.min(CH * STILL_H[name] / t.height, CW * 0.96 / t.width);
        pl.texture = t; pl.anchor.set(0.5, 1); pl.y = p.y + CH * 0.47; pl.scale.set(k); v.k = k;
      }
    }
    if (v.tag) { v.tag.destroy({ children: true }); v.tag = null; }
    if (lv >= 2) { const d = cornerTag(i, tagOf(lv)); tagsC.addChild(d); v.tag = d; }
    if (grow && lv > was) {
      fx('grow', p.x, p.y + CH * 0.5, CW * (lv === 1 ? 0.95 : 1.4), underC, { ay: 0.92 });
      if (lv === 1) V.sfx('spot-plant'); else V.sfx('spot-up', lv);
      if (v.plant && !GROW.plant) { v.plant.scale.set(v.k * 0.5); tw(v.plant, { s: v.k }, 300, 'back'); }
      if (v.tag) { const k = v.tag.scale.x; v.tag.scale.set(k * 1.8); tw(v.tag, { s: k }, 280, 'back'); }
    }
  };
  V.levelOf = i => lvl[i];
  V.clearSpots = () => { for (let i = 0; i < CELLS; i++) if (lvl[i] || spot[i].plant || spot[i].tag) V.setSpot(i, 0); };
  // A golden seed plants its value: the number leaves the seed and drops behind the glass.
  V.plantSeed = async (i, lv) => {
    const s = cells[i], d = s && s.$.lab; V.sfx('seed-value', s ? s.$.val : 0);
    if (d) { const c = fitW(digits('x' + s.$.val, CH * 0.3), CW * 0.6), q = { x: at(i).x + CW * 0.2, y: at(i).y + CH * 0.32 }; popC.addChild(c); c.x = s.x + d.x; c.y = s.y + d.y; tw(c, { s: c.scale.x * 1.35 }, 110, 'out'); await tw(c, { x: q.x, y: q.y }, 230, 'in', 90); c.destroy({ children: true }); }
    if (lv > lvl[i]) V.setSpot(i, lv, true);
  };

  /* ---------- a winning cluster: its outline, its symbols, its amount ---------- */
  const OD = Math.min(CW, CH) * 0.075;                       // how far inside the pane's edge the lit tube runs
  // The tube around a group of panes, put together from two drawn pieces: a straight run and a quarter turn.
  function outlineOf(list) {
    const set = new Set(list), g = new PIX.Container(), T2 = OD * 2, has = (c, r) => c >= 0 && r >= 0 && c < COLS && r < ROWS && set.has(c * ROWS + r);
    const run = (x, y, len, vert) => { if (len <= 0) return; const s = spr('ol-edge', 0, 0.5); s.x = x; s.y = y; s.width = len; s.height = T2; if (vert) s.rotation = Math.PI / 2; g.addChild(s); };
    const turn = (x, y, q) => { const s = spr('ol-corner'); s.x = x; s.y = y; s.width = T2; s.height = T2; s.rotation = q * Math.PI / 2; g.addChild(s); };
    for (const i of list) {
      const c = colOf(i), r = rowOf(i), x0 = c * CW, y0 = r * CH, x1 = x0 + CW, y1 = y0 + CH;
      const up = has(c, r - 1), dn = has(c, r + 1), lf = has(c - 1, r), rt = has(c + 1, r);
      if (!up) run(x0 + T2, y0 + OD, CW - 2 * T2); if (!dn) run(x0 + T2, y1 - OD, CW - 2 * T2);
      if (!lf) run(x0 + OD, y0 + T2, CH - 2 * T2, true); if (!rt) run(x1 - OD, y0 + T2, CH - 2 * T2, true);
      // the four corners: [a side across, a side along, the pane on the diagonal, where the corner is, the turns]
      for (const [a, b, d, px, py, out, inn] of [[up, rt, has(c + 1, r - 1), x1 - OD, y0 + OD, 0, 2], [dn, rt, has(c + 1, r + 1), x1 - OD, y1 - OD, 1, 3], [dn, lf, has(c - 1, r + 1), x0 + OD, y1 - OD, 2, 0], [up, lf, has(c - 1, r - 1), x0 + OD, y0 + OD, 3, 1]]) {
        if (!a && !b) turn(px, py, out);
        else if (a && b) { if (!d) turn(px, py, inn); }
        else if (!a) run(px - OD, py, T2);                   // the run along the top or the bottom goes on into the next pane
        else run(px, py - OD, T2, true);
      }
    }
    return g;
  }
  let lit = [];                                              // what a win has lit: outlines and amounts
  // The clusters of one step light up: an outline around each, its symbols play their motion, the rest step back.
  V.showClusters = async list => {
    const win = new Set(list.flatMap(c => c.cells)), all = []; let hold = 0;
    for (let i = 0; i < CELLS; i++) {
      const s = cells[i]; if (!s) continue;
      if (win.has(i)) { restC.addChild(s); hold = Math.max(hold, symPlay(s)); all.push(tw(s, { s: 1.1 }, 170, 'back')); }
      else s.$.pic.tint = 0x7d6f96;
    }
    for (const c of list) { const g = outlineOf(c.cells); g.alpha = 0; outlineC.addChild(g); lit.push(g); all.push(tw(g, { alpha: 1 }, 130)); }
    await Promise.all(all);
    return hold;
  };
  // The amount a cluster wins, on its glass plate, where the cluster is. With multipliers under it: the plain amount
  // first, then every multiplier of the cluster flies into it and it becomes the full win.
  V.clusterWin = async (c, fmt) => {
    let x = 0, y = 0; for (const i of c.cells) { x += at(i).x; y += at(i).y; } x /= c.cells.length; y /= c.cells.length;
    const h = CH * 0.34, show = (v, pop) => { const p = fitW(plated(fmt(v), h), HOLE.w * 0.6); p.x = Math.max(p.textW * p.scale.x / 2 + 6, Math.min(HOLE.w - p.textW * p.scale.x / 2 - 6, x)); p.y = Math.max(h, Math.min(HOLE.h - h, y)); popC.addChild(p); lit.push(p); const k = p.scale.x; p.scale.set(k * pop); tw(p, { s: k }, 230, 'back'); return p; };
    let p = show(c.mult > 1 ? c.base : c.win, 0.3);
    if (!(c.mult > 1)) return;
    await pause(240);
    const tags = c.cells.filter(i => lvl[i] >= 2), fly = [];
    tags.forEach((i, n) => {
      const d = tagOf(lvl[i]), q = tagAt(i); d.x = q.x; d.y = q.y; popC.addChild(d);
      const v = spot[i].tag; if (v) { const k = v.scale.x; v.scale.set(k * 1.5); tw(v, { s: k }, 300, 'out'); }
      fly.push(tw(d, { y: q.y - CH * 0.16, s: d.scale.x * 1.4 }, 130, 'out', n * 55).then(() => tw(d, { x: p.x, y: p.y, s: d.scale.x * 0.7 }, 250, 'in')).then(() => d.destroy({ children: true })));
    });
    await Promise.all(fly);
    V.sfx('count', true);
    const i0 = lit.indexOf(p); p.destroy({ children: true }); p = show(c.win, 1.5); if (i0 >= 0) lit.splice(i0, 1);
    fx('burst', p.x, p.y, CW * 2.3, fxBoard, { grow: 0.2, at: 0 }); V.shake(0.25);
    const m = fitW(digits('x' + c.mult, CH * 0.3), CW * 1.4); m.x = p.x; m.y = p.y - h * 1.25; popC.addChild(m); lit.push(m); const k = m.scale.x; m.scale.set(k * 0.4); tw(m, { s: k }, 220, 'back');
    V.sfx('count', false);
    await pause(260);
  };
  // The lit things of a win go out (as the winners pop).
  V.clearClusters = () => {
    for (const g of lit) { if (g.destroyed) continue; tw(g, { alpha: 0, y: g.y - (g.num || g.textW ? CH * 0.18 : 0) }, 170).then(() => { if (!g.destroyed) g.destroy({ children: true }); }); }
    lit = [];
    for (const s of cells) if (s) { s.$.pic.tint = 0xffffff; if (Math.abs(s.scale.y - 1) > 0.01) tw(s, { s: 1 }, 120); }
  };
  // A number that pops over the board and floats away (the spin's total).
  V.popup = async (text, big) => {
    const p = fitW(plated(text, CH * (big ? 0.62 : 0.44)), HOLE.w * 0.86); p.x = HOLE.w / 2; p.y = HOLE.h * 0.5; popC.addChild(p);
    const k = p.scale.x; p.scale.set(k * 0.3); await tw(p, { s: k }, 240, 'back'); await pause(big ? 620 : 380);
    await tw(p, { alpha: 0, y: p.y - CH * 0.25 }, 200); p.destroy({ children: true });
  };
  // The spin's win counts up in the middle of the board, from `from` to `to`.
  V.countUp = async (from, to, fmt, ms, onLand) => {
    const h = CH * 0.6, o = { v: from }; let p = null, last = -1;
    const show = v => { if (p) p.destroy({ children: true }); p = fitW(plated(fmt(v), h), HOLE.w * 0.88); p.x = HOLE.w / 2; p.y = HOLE.h * 0.5; popC.addChild(p); };
    show(from); const k0 = p.scale.x; p.scale.set(k0 * 0.3); tw(p, { s: k0 }, 200, 'back');
    const run = tw(o, { v: to }, ms, 'io');
    parts.push({ step() { const v = Math.round(o.v); if (v !== last && o.v < to) { last = v; show(v); } return o.v < to; } });
    await run; show(to); if (onLand) onLand();
    const k = p.scale.x; p.scale.set(k * 1.3); V.shake(0.4); fx('burst', p.x, p.y, CW * 3.4, fxBoard, { grow: 0.25 });
    await tw(p, { s: k }, 260, 'back'); await pause(V.rush ? 200 : 520);
    await tw(p, { alpha: 0, y: p.y - CH * 0.2 }, 200); p.destroy({ children: true });
  };

  /* ---------- the PUFF ---------- */
  // board coordinates -> screen coordinates
  const toTop = (x, y) => ({ x: world.x + (HOLE.x + x) * L.s, y: world.y + (HOLE.y + y) * L.s });
  // The sloth takes his drag, the breath crosses to the board, and the cloud rolls over the nine panes.
  // hooks.onCover is called while the panes are hidden: that is when their symbols change.
  // The PUFF is timed by the pictures themselves, not by the game's speed: the breath leaves when the sloth's clip blows
  // (its cue), and the symbols change on the frame where the cloud really covers them. hooks.quick (TURBO): he does not
  // take his long drag, the breath comes from his mouth at once.
  V.puff = async (joint, area, hooks = {}) => {
    const s = cells[joint], cs = area.map(at), ax = cs.reduce((t, p) => t + p.x, 0) / cs.length, ay = cs.reduce((t, p) => t + p.y, 0) / cs.length, quick = !!hooks.quick;
    if (s) { restC.addChild(s); symPlay(s, quick ? 1 : 2); tw(s, { s: 1.28 }, 320, 'back'); }
    const veil = new PIX.Graphics().rect(0, 0, HOLE.w, HOLE.h).fill({ color: 0x0c0418 }); veil.alpha = 0; fxBoard.addChildAt(veil, 0); tw(veil, { alpha: 0.42 }, 300);
    const lead = quick ? 0 : V.sloth('puff'), wait = lead ? V.slothWait : 0;
    if (lead) { await hold(wait); V.sfx('puff-in'); await hold(Math.max(300, lead - wait - 320)); }     // the long drag
    else await hold(quick ? 140 : 620);
    V.sfx('puff-out');
    const from = mouth(), to = toTop(ax, ay), fly = quick ? 0.7 : 1;
    for (let k = 0; k < 6; k++) {                            // the breath: puffs that swell on their way to the board
      const p = spr(k % 2 ? 'haze-big' : 'puff-small'), d = k * 48 * fly; p.x = from.x; p.y = from.y; p.alpha = 0; const k0 = CW * L.s * 0.5 / Math.max(1, p.texture.width); p.scale.set(k0 * 0.4); fxTop.addChild(p);
      twReal(p, { alpha: 0.95 }, 80, 'out', d);
      twReal(p, { x: to.x + rnd(-0.6, 0.6) * CW * L.s, y: to.y + rnd(-0.5, 0.5) * CH * L.s, s: k0 * (2.2 + k * 0.3) }, 330 * fly, 'io', d)
        .then(() => (p.destroyed ? 0 : twReal(p, { alpha: 0 }, 200 * fly))).then(() => { if (!p.destroyed) p.destroy(); });
    }
    await hold(300 * fly);
    // the cloud's own frames decide: the symbols change under it, and the round goes on as it thins out
    if (!FX.haze) await V.loadLater();
    const F = FX.haze, n = F ? F.n : 1;
    let covered, cleared; const onCover = new Promise(r => { covered = r; }), onClear = new Promise(r => { cleared = r; });
    fx('haze', ax, ay, CW * 4.3, fxBoard, { flipX: L.left, cues: [[Math.round(n * ((F && F.cover) || 0.42)), covered], [Math.round(n * ((F && F.clear) || 0.8)), cleared]] });
    V.shake(0.35);
    await onCover;
    V.sfx('transform'); if (hooks.onCover) hooks.onCover();
    twReal(veil, { alpha: 0 }, (F ? n / F.fps * 1000 : 1200) * 0.4).then(() => veil.destroy());
    await onClear;
  };

  /* ---------- the sloth ----------
   * He is drawn and animated: alpha-packed video clips (the studio's method). One MP4 a clip: the colour on top, the
   * alpha as grey below. A small WebGL canvas joins the two halves and Pixi shows that canvas. Every clip starts and
   * ends on the same picture. Until the first clip plays (or if video is blocked) his still picture hangs there.
   * The idle clip is part of the first load; the other clips come in the background (V.loadClips). */
  const VID = window.LH_VID && window.LH_VID.group ? window.LH_VID : null, VIDS = {};
  const STILL = A.images['sloth-still'];
  // the box he is laid out by: his body at rest, and the points on it the game needs, in the box's own units
  const SL = VID ? { w: VID.group.box[2] - VID.group.box[0], h: VID.group.box[3] - VID.group.box[1], ox: VID.group.box[0], oy: VID.group.box[1], mouth: VID.group.mouth, bar: VID.group.bar, knee: VID.group.knee }
    : { w: STILL.w, h: STILL.h, ox: 0, oy: 0, knee: null, mouth: [STILL.mouth[0] * STILL.w, STILL.mouth[1] * STILL.h], bar: [[STILL.hang[0] * STILL.w - STILL.w * 0.2, STILL.hang[1] * STILL.h], [STILL.hang[0] * STILL.w + STILL.w * 0.2, STILL.hang[1] * STILL.h]] };
  V.loadClips = () => {};
  let vidBlocked = !VID, slothV = null, slothStill = null, chains = [], kneeHaze = null;
  const mouth = () => ({ x: slothC.x + (SL.mouth[0] - SL.ox - SL.w / 2) * slothC.scale.x, y: slothC.y + (SL.mouth[1] - SL.oy) * slothC.scale.y });
  function buildSloth() {
    slothC = new PIX.Container();                            // its origin: the top middle of his box
    for (const b of SL.bar) { const col = new PIX.Container(); col.x = b[0] - SL.ox - SL.w / 2; col.y = b[1] - SL.oy; slothC.addChild(col); chains.push(col); }
    if (T.still) { slothStill = new PIX.Sprite(T.still); slothStill.x = -SL.ox - SL.w / 2; slothStill.y = -SL.oy; slothC.addChild(slothStill); }
    if (!VID) return;
    slothV = vidPlayer();
    if (slothV) { for (const sp of [slothV.sp, slothV.ghost]) { sp.x = -SL.ox - SL.w / 2; sp.y = -SL.oy; } slothC.addChild(slothV.sp, slothV.ghost); vidStart(); }
    // His clips show him down to the knees, where his legs fade out (VID.group.fade, the rows of the clip). Beside the
    // board a cloud of his own haze hangs there: its dense middle lies over those rows across all he does with his legs,
    // so the end of his legs is never seen (Lidor: what is below it is always hidden behind something).
    if (SL.knee && T['haze-big']) {
      const f = VID.group.fade || [SL.oy + SL.h - 20, SL.oy + SL.h + 20];
      kneeHaze = new PIX.Container(); kneeHaze.x = (SL.knee[0] + SL.knee[1]) / 2 - SL.ox - SL.w / 2; kneeHaze.y = (f[0] + f[1]) / 2 - SL.oy;
      const w = (SL.knee[1] - SL.knee[0]) * 1.75;
      for (const [n, dx, dy, kx] of [['haze-big', -0.27, 0.0, 0.9], ['puff-small', 0.3, 0.02, 0.8], ['haze-big', 0.02, 0.07, -1], ['puff-small', -0.05, -0.03, 0.7]]) { const p = spr(n); p.x = dx * w; p.y = dy * w; p.base = [p.x, p.y]; const k = w * 0.72 / p.texture.width; p.scale.set(k * kx, k * Math.abs(kx) * 0.95); p.ph = Math.random() * 6.283; kneeHaze.addChild(p); }
      slothC.addChild(kneeHaze);
    }
  }
  // the chains his bar hangs from: links from the bar's ends up to the top of the window
  function hangChains() {
    const t = T.chain; if (!t) return;
    const k = SL.w * 0.06 / t.width, lh = t.height * k;
    for (const col of chains) { const need = slothC.y / Math.abs(slothC.scale.y || 1) + col.y + 8, n = Math.max(1, Math.min(40, Math.ceil(need / (lh * 0.96)))); while (col.children.length < n) { const s = spr('chain', 0.5, 1); s.scale.set(k); s.y = -col.children.length * lh * 0.96 + lh * 0.06; col.addChild(s); } col.children.forEach((s, i) => { s.visible = i < n; }); }
  }
  function vidLoad(n, src) {
    if (vidBlocked || VIDS[n] || !src) return;
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none';
    v.addEventListener('error', () => { v.failed = true; });
    // When the clip has arrived its decoder is started once and its first picture is sent to the graphics card, so the
    // first time he really plays it costs no long frame.
    v.addEventListener('loadeddata', () => {
      if (slothV && slothV.warm) slothV.warm(v);
      const p = v.play(); if (p && p.then) p.then(() => { if (!slothV || slothV.vid !== v) { v.pause(); try { v.currentTime = 0; } catch (e) { /* not seekable yet */ } } }).catch(() => {});
    }, { once: true });
    v.dataset.clip = n; v.src = src; document.body.append(v); v.load(); VIDS[n] = v;
  }
  function vidStart() {
    const names = Object.keys(VID.clips), disk = location.protocol === 'file:';
    const src = n => (disk ? (window.LH_VID_LOCAL || {})[n] : VID.clips[n].src);
    V.loadClips = () => names.forEach((n, i) => setTimeout(() => vidLoad(n, src(n)), i * 1200));      // one at a time
    const go = () => { vidLoad('sloth-idle', src('sloth-idle')); V.rest.then(() => vidLoad('sloth-puff', src('sloth-puff'))); };
    if (!disk || window.LH_VID_LOCAL) return go();
    // opened from the disk: WebGL cannot read a file:// video, so the clips come as data URIs (qa/build, not published)
    const sc = document.createElement('script'); sc.src = '../qa/build/video-local.js';
    sc.onload = () => { if (window.LH_VID_LOCAL) go(); else vidBlocked = true; }; sc.onerror = () => { vidBlocked = true; };
    document.head.append(sc);
  }
  function vidPlayer() {
    const G = VID.group, cv = document.createElement('canvas'); cv.width = G.w; cv.height = G.h;
    const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true }); if (!gl) return null;
    const sh = (t, src) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 uv;void main(){uv=p;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 uv;uniform sampler2D t;void main(){vec3 c=texture2D(t,vec2(uv.x,uv.y*.5)).rgb;float a=texture2D(t,vec2(uv.x,.5+uv.y*.5)).r;gl_FragColor=vec4(min(c,vec3(a)),a);}'));
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const lp = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0);
    const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.viewport(0, 0, G.w, G.h); gl.clearColor(0, 0, 0, 0);
    const texture = PIX.Texture.from(cv), sp = new PIX.Sprite(texture); sp.visible = false;
    const gcv = document.createElement('canvas'); gcv.width = G.w; gcv.height = G.h; const gctx = gcv.getContext('2d');
    const gtex = PIX.Texture.from(gcv), ghost = new PIX.Sprite(gtex); ghost.visible = false;
    const P = { G, sp, ghost, name: '', vid: null, then: null, next: null, fresh: false, shown: false, live: false, fadeN: -1 };
    P.ready = n => !vidBlocked && VIDS[n] && !VIDS[n].failed && VIDS[n].readyState >= 2;
    P.warm = v => { if (P.vid === v) return; try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); } catch (e) { /* it is sent on its first play instead */ } };
    // Every clip starts and ends on the same picture, the idle loop's first (tools/sloth-60.mjs). The change from one
    // clip to the next is still softened, over 2 refreshes of the screen counted from the first picture of the new clip
    // (Lidor: a soft change of 2 to 3 refreshes): when the idle loop is left in its middle, that hides its small sway.
    const FADE_N = 3;
    P.play = (n, o = {}) => {
      if (!P.ready(n)) return false;
      const v = VIDS[n], old = P.vid;
      if (P.shown && P.name) { gctx.clearRect(0, 0, G.w, G.h); gctx.drawImage(cv, 0, 0); gtex.source.update(); ghost.alpha = 1; ghost.visible = true; P.fadeN = -1; if (DBG) DBG.push(['sloth-cut', P.name + '>' + n]); }
      P.vid = v; P.name = n; P.then = o.then || null; P.fresh = true;
      if (old && old !== v) { old.pause(); try { old.currentTime = 0; } catch (e) { /* not seekable yet */ } }     // ready for its next time
      if (v.currentTime > 0.001) try { v.currentTime = 0; } catch (e) { /* not seekable yet */ }
      v.loop = n === 'sloth-idle';                             // the idle loop closes on itself: the browser loops it without a seek
      v.play().catch(() => {});
      return true;
    };
    P.left = () => (P.vid && P.name ? Math.max(0, VID.clips[P.name].dur - P.vid.currentTime) * 1000 : 0);
    P.update = () => {
      const v = P.vid; if (!v) return;
      // His clips always play at speed 1, also when the game is sped up: they are 60 pictures a second, one picture
      // for every refresh of a 60 Hz screen (two at 120 Hz, three at 180 Hz). Any other speed would break that.
      // A clip that ends hands over on its very last picture (the next one starts on the picture that follows it).
      if (!v.loop && (v.ended || v.currentTime >= VID.clips[P.name].dur - 0.004)) { const t = P.next || P.then; P.next = null; P.vid = null; if (t) P.play(t, { then: 'sloth-idle' }); return; }
      if (v.readyState >= 2 && !v.seeking && (P.fresh || !v.paused)) {
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); }
        catch (e) { vidBlocked = true; P.vid = null; P.live = false; sp.visible = false; ghost.visible = false; if (slothStill) slothStill.visible = true; return; }
        gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); texture.source.update();
        if (P.fresh && ghost.visible) P.fadeN = 0;           // the new clip's first picture is on: the old one fades from here
        P.fresh = false; P.shown = true;
        if (!P.live) { P.live = true; sp.visible = true; if (slothStill) slothStill.visible = false; }
      }
      if (ghost.visible && P.fadeN >= 0) { P.fadeN += 1; if (P.fadeN >= FADE_N) ghost.visible = false; else ghost.alpha = 1 - P.fadeN / FADE_N; if (DBG) DBG.push(['sloth-ghost', ghost.visible ? +ghost.alpha.toFixed(2) : 0]); }
    };
    return P;
  }
  const CLIP_OF = { puff: 'sloth-puff', cheer: 'sloth-cheer', sigh: 'sloth-sigh', shock: 'sloth-shock', bonus: 'sloth-bonus', rings: 'sloth-rings' };
  const PRIO = { 'sloth-sigh': 1, 'sloth-shock': 1, 'sloth-rings': 1, 'sloth-cheer': 2, 'sloth-puff': 3, 'sloth-bonus': 3 };
  // How long a clip may wait for the one that is playing to end (ms): every clip ends on the picture the next one starts
  // on, so a clip that waits its turn comes in without any jump. A reaction that would come later than its wait is left
  // out; the PUFF and the bonus never are: past their wait they cut in (softened like every change of clip).
  const WAIT = { 'sloth-sigh': 700, 'sloth-shock': 500, 'sloth-rings': 700, 'sloth-cheer': 1600, 'sloth-puff': 1600, 'sloth-bonus': 2600 };
  V.slothWait = 0;                                           // after V.sloth(): in how many ms the clip starts
  // The sloth plays one of his clips and goes back to idling. Returns when its action happens, in ms from now (the cue,
  // plus the wait for the clip before it), or 0 when he will not play it.
  V.sloth = what => {
    V.slothWait = 0;
    let name = CLIP_OF[what];
    if (name === 'sloth-bonus' && L.tall) name = slothV && slothV.ready('sloth-rings') ? 'sloth-rings' : 'sloth-cheer';   // his wide swing needs the frame's edge to hide behind
    if (!slothV || !slothV.live || !name || !slothV.ready(name)) return 0;
    const cue = (VID.clips[name].cue || 0.5) * 1000, cur = slothV.name, P = PRIO[name] || 1;
    if (!slothV.vid || !cur || cur === 'sloth-idle') { slothV.next = null; return slothV.play(name, { then: 'sloth-idle' }) ? cue : 0; }
    if (cur === name || slothV.next === name) return 0;      // he is doing it already
    if (slothV.next && (PRIO[slothV.next] || 1) > P) return 0;                  // something stronger is waiting its turn
    const left = slothV.left();
    if (left <= WAIT[name]) { slothV.next = name; V.slothWait = left; return left + cue; }
    if (P > (PRIO[cur] || 1)) { slothV.next = null; return slothV.play(name, { then: 'sloth-idle' }) ? cue : 0; }
    return 0;
  };
  V.slothOn = () => !!(slothV && slothV.live);
  function stepSloth(now) {
    if (kneeHaze && kneeHaze.visible) for (const p of kneeHaze.children) { p.x = p.base[0] + Math.sin(now / 2300 + p.ph) * SL.w * 0.02; p.y = p.base[1] + Math.sin(now / 1700 + p.ph * 2) * SL.w * 0.012; }
    if (!slothV) return;
    if (!slothV.vid && slothV.ready('sloth-idle')) slothV.play('sloth-idle', { then: 'sloth-idle' });
    slothV.update();
  }

  /* ---------- the room behind the board ----------
   * The three moods of the greenhouse are plain page elements under the canvas (game.css): the still picture, and over
   * it a short living loop of the same picture once it really plays. The still stays underneath as the fallback. */
  let bgBox = null, sceneNow = 'base'; const LIVE = (window.LH_VID && window.LH_VID.live) || {}, liveEl = {};
  function buildBg() {
    bgBox = document.createElement('div'); bgBox.className = 'lh-bg';
    for (const n of ['base', 'hotbox', 'slowgrow']) { const d = document.createElement('div'); d.className = 'lh-bg-' + n + (n === 'base' ? ' on' : ''); d.dataset.n = n; bgBox.append(d); }
    host.prepend(bgBox);
  }
  // A mood's living loop is fetched when the mood is first wanted (the base one a moment after the first screen).
  V.liveBg = n => {
    if (liveEl[n] || !LIVE[n] || V.reduced) return;
    const v = liveEl[n] = document.createElement('video'), box = bgBox.querySelector('.lh-bg-' + n);
    v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto';
    const shown = () => { v.classList.add('on'); };
    v.addEventListener('canplay', () => { if (sceneNow === n) { const p = v.play(); if (p && p.catch) p.catch(() => {}); } if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(shown); else v.addEventListener('playing', shown, { once: true }); }, { once: true });
    v.dataset.room = n; v.src = LIVE[n]; box.append(v);
  };
  // what only a bonus needs (its room's picture, the pots' growth) is fetched after the first screen, in the background
  let laterP = null;
  V.loadLater = () => laterP || (laterP = (async () => {
    for (const d of bgBox.children) d.classList.add('ld');
    const fxs = LATER.filter(n => FXM[n] && !FX[n]), grows = ['plant', 'pot'].filter(k => FXM[k] && !GROW[k]);
    const [sheets, gs] = await Promise.all([Promise.all(fxs.map(n => maybe('assets/' + FXM[n].file))), Promise.all(grows.map(k => maybe('assets/' + FXM[k].file)))]);
    fxs.forEach((n, k) => { const f = FXM[n]; if (sheets[k]) { FX[n] = { ...f, frames: tiles(sheets[k], f.size, f.cols, f.n) }; warmOne(FX[n].frames[0]); } });
    grows.forEach((k, i) => { if (gs[i]) { GROW[k] = { ...FXM[k], frames: tiles(gs[i], FXM[k].tile, FXM[k].cols, FXM[k].n) }; warmOne(GROW[k].frames[0]); } });
  })());
  V.scene = async n => {
    if (n === sceneNow) return; sceneNow = n; V.liveBg(n); V.loadLater();
    for (const d of bgBox.children) d.classList.toggle('on', d.dataset.n === n);
    for (const [k, v] of Object.entries(liveEl)) { if (k === n) { const p = v.play(); if (p && p.catch) p.catch(() => {}); } else setTimeout(() => { if (sceneNow !== k) v.pause(); }, 900); }
    if (ambC) ambC.visible = n === 'base';
    await pause(650);
  };
  document.addEventListener('visibilitychange', () => { const v = liveEl[sceneNow]; if (v && !document.hidden && v.paused) { const p = v.play(); if (p && p.catch) p.catch(() => {}); } });
  // Until its loop plays, the still room breathes a little: the bulbs of the string lights glimmer and haze drifts by.
  const bulbs = [], wisps = [];
  function buildAmbient() {
    ambC = new PIX.Container();
    for (const [x, y, r] of A.bulbs || []) { const b = spr('glow'); b.blendMode = 'add'; b.x = x; b.y = y; b.base = Math.max(0.25, Math.min(0.9, r / 26)); b.ph = Math.random() * 6.283; b.sp = rnd(1.2, 3); ambC.addChild(b); bulbs.push(b); }
    for (let i = 0; i < 5; i++) { const w = spr(i % 2 ? 'haze-big' : 'puff-small'); w.alpha = rnd(0.1, 0.2); w.scale.set(rnd(1.1, 2.4)); w.x = rnd(0, 1920); w.y = rnd(560, 980); w.vx = rnd(0.006, 0.02) * (i % 2 ? 1 : -1); w.ph = Math.random() * 6.283; ambC.addChild(w); wisps.push(w); }
  }
  let shakeK = 0;
  V.shake = k => { if (!V.reduced) shakeK = Math.max(shakeK, k); };
  function stepWorld(now, dt) {
    const t = now / 1000, live = liveEl[sceneNow] && liveEl[sceneNow].classList.contains('on');
    if (ambC.visible) {
      for (const b of bulbs) { b.visible = !live; if (live) continue; const w = 0.5 + 0.5 * Math.sin(t * b.sp + b.ph); b.alpha = 0.2 + 0.5 * w; b.scale.set(b.base * (0.85 + 0.3 * w)); }
      for (const w of wisps) { w.visible = !live; if (live) continue; w.x += w.vx * dt; w.y += Math.sin(t * 0.4 + w.ph) * 0.01 * dt; if (w.x > 2100) w.x = -180; if (w.x < -200) w.x = 2080; }
    }
    if (shakeK > 0.01) { const a = shakeK * 9 * Math.max(0.5, L.s * 1.6); world.pivot.set((Math.random() * 2 - 1) * a / L.s, (Math.random() * 2 - 1) * a / L.s); shakeK *= Math.pow(0.5, dt / 80); }
    else if (world.pivot.x || world.pivot.y) world.pivot.set(0, 0);
  }

  /* ---------- the scene ---------- */
  function build() {
    buildAmbient(); app.stage.addChild(ambC);
    buildSloth(); app.stage.addChild(slothC); slothMask = new PIX.Graphics(); app.stage.addChild(slothMask); slothC.mask = slothMask;
    world = new PIX.Container(); app.stage.addChild(world);
    inner = new PIX.Container(); inner.x = HOLE.x; inner.y = HOLE.y; world.addChild(inner);
    tilesC = new PIX.Container(); spotsC = new PIX.Container(); underC = new PIX.Container(); board = new PIX.Container(); outlineC = new PIX.Container(); tagsC = new PIX.Container(); fxBoard = new PIX.Container(); popC = new PIX.Container();
    // one dark surface, half see-through: the room shows through it. The grid is only a hint.
    const face = new PIX.Graphics().rect(-6, -6, HOLE.w + 12, HOLE.h + 12).fill({ color: 0x0b0416, alpha: 0.66 });
    for (let c = 1; c < COLS; c++) face.rect(c * CW - 1, 0, 2, HOLE.h).fill({ color: 0xd9b8ff, alpha: 0.07 });
    for (let r = 1; r < ROWS; r++) face.rect(0, r * CH - 1, HOLE.w, 2).fill({ color: 0xd9b8ff, alpha: 0.07 });
    restC = new PIX.Container(); over = new PIX.Container(); over.x = HOLE.x; over.y = HOLE.y;
    inner.addChild(face, tilesC, spotsC, underC, board);
    // a grow spot's lit tile: the glass of the marked pane without its steel edge, under the symbol
    const tm = T['pane-marked'], tf = tm.frame, lit = new PIX.Texture({ source: tm.source, frame: new PIX.Rectangle(tf.x + tf.width * 0.115, tf.y + tf.height * 0.115, tf.width * 0.77, tf.height * 0.77) });
    for (let i = 0; i < CELLS; i++) { const p = new PIX.Sprite(lit), q = at(i); p.anchor.set(0.5); p.x = q.x; p.y = q.y; p.width = CW - 4; p.height = CH - 4; p.visible = false; tilesC.addChild(p); spot[i].tile = p; }
    // Falling symbols are under the frame and only hidden where the frame is not (above its beam): they come in from
    // behind the beam and leave behind the bottom rail. No mask cuts a symbol inside the board.
    const mask = new PIX.Graphics().rect(-RAIL * 0.9, -ROOF_MIN * 0.8, HOLE.w + RAIL * 1.8, HOLE.h + ROOF_MIN * 0.8 + RAILB * 0.9).fill({ color: 0xffffff }); inner.addChild(mask); board.mask = mask;
    frameS = new PIX.Sprite(T.frame); frameS.scale.x = SQ; world.addChild(frameS);
    // over the frame: the symbols at rest and in motion, a win's outline, the multipliers, the effects, the amounts.
    // Nothing here is masked: every effect fades out toward the edges of its own frames, so none is ever cut by a line.
    over.addChild(restC, outlineC, tagsC, fxBoard); world.addChild(over);
    hudC = new PIX.Container(); hudC.x = HOLE.x + HOLE.w / 2; hudC.y = HOLE.y; world.addChild(hudC);
    popC.x = HOLE.x; popC.y = HOLE.y; world.addChild(popC);
    logoS = new PIX.Sprite(T.logo); app.stage.addChild(logoS);
    fxTop = new PIX.Container(); app.stage.addChild(fxTop);
  }
  const marks = {};
  const put = (e, x, y, w, h) => { if (e) e.style.cssText = 'position:absolute;pointer-events:none;left:' + x.toFixed(1) + 'px;top:' + y.toFixed(1) + 'px;width:' + w.toFixed(1) + 'px;height:' + h.toFixed(1) + 'px'; };
  // Where everything sits for this window. The bar's strip at the bottom (and its column of buttons) stays free.
  // A wide window (the 16:9 frame of a casino site): the board in the very middle, as tall as the window allows, the
  // logo in the top left corner, the sloth a side figure on the right. Closer to a square: the whole greenhouse gable
  // with the logo on it. A phone held upright: the board takes the width, logo and sloth share the room above it.
  V.layout = () => {
    if (!app) return;
    const W = host.clientWidth, H = host.clientHeight; if (!W || !H) return;
    app.renderer.resize(W, H);
    const css = getComputedStyle(document.documentElement), num = k => parseFloat(css.getPropertyValue(k)) || 0;
    const strip = num('--lzb-strip'), side = num('--lzb-side'), over = num('--lzb-over'), uhS = H - strip;
    // On a wide window the bar is one row of low plates with the tall spin button in the right corner. The board is in
    // the middle, so it may come down to the plates; only what stands in the corner (the sloth) stays above the button.
    const barEl = document.querySelector('.lzb'), plate = barEl && barEl.dataset.size === 'desk' ? barEl.querySelector('.lzb-main') : null;
    const uh = plate ? Math.max(uhS, plate.getBoundingClientRect().top - host.getBoundingClientRect().top - 4) : uhS, pad = Math.max(3, Math.round(uh * 0.012));
    const tall = W < H * 0.92, wide = W / H > 1.6, FWID = HOLE.w + 2 * RAIL, slothAsp = SL.w / SL.h;
    let s, cx, holeTop, onRoof, sb, lb, left = false, share = 1;   // sb: the sloth's box, lb: the logo's box, share: the board against the largest it could be
    if (!tall) {
      const colMin = Math.max(46, W * (wide ? 0.1 : 0.15)), frameH = (wide ? ROOF_MIN : ROOF * 0.86) + HOLE.h + RAILB;
      const sTall = (uh - 2 * pad) / frameH, sMax = Math.min(sTall, (W - 2 * colMin) / FWID);
      cx = W / 2;
      const sideR = side && H - strip - over < uh * 0.5 ? side : 0;                 // the bar's column of buttons takes the right edge on a small window
      const room = k => W / 2 - FWID / 2 * k;                                       // the free width beside the frame, on each side
      left = room(sMax) - sideR < Math.min(room(sMax), 36);   // no room on the right: he hangs on the left, mirrored, and leaves the foot of the column to the features button
      const hr = host.getBoundingClientRect(), sp = !left && barEl ? barEl.querySelector('.lzb-spin') : null, spr = sp && sp.getBoundingClientRect();
      const spin = spr && spr.width ? { x: spr.left - hr.left, y: spr.top - hr.top, w: spr.width, h: spr.height } : null;
      // HIS SIZE (Lidor, 2026-12-11: "the sloth is a central part of the game"). On a wide window the part of him that is
      // seen is at least 55% of the window's height and at most 28% of its width. If his column beside the frame is too
      // narrow for that, the board steps back a little, never under 84% of the height it could have. He hangs behind the
      // frame with his left edge at its outer edge: the joint in his hand is never behind the steel.
      // The share of his box that is seen: down to where his legs start to fade out (the clips end at his knees).
      const fade = VID && VID.group.fade, vis = fade ? (fade[0] - SL.oy) / SL.h : 0.96;
      // (closer to a square the board is the hero: it steps back at most to 92% for him, and he aims at 46% of the height)
      const wantH = (wide ? (left ? 0.565 : 0.575) : 0.46) * H / vis, wantW = Math.min(W * 0.28, wantH * slothAsp);
      s = Math.max(sTall * (wide ? 0.84 : 0.92), Math.min(sMax, (W / 2 - (left ? 0 : sideR) - wantW - 3) * 2 / FWID));
      share = s / sTall;
      const fl = cx - FWID / 2 * s, fr = cx + FWID / 2 * s, colL = fl, colR = W - fr - sideR;
      const holeBottom = uh - pad - RAILB * s; holeTop = holeBottom - HOLE.h * s;
      const spare = holeTop - ROOF * s - pad;                 // room above the whole gable
      onRoof = !wide && spare > -ROOF * s * 0.2;
      if (spare > 0) holeTop -= Math.min(spare * 0.3, uh * 0.03);
      // His legs fade out at his knees. On the right that line sinks behind the top of the spin button, with his haze around
      // it; on the left (the smallest window) the features button stands under him.
      const col = left ? colL : colR, fadeMid = fade ? (fade[0] + fade[1]) / 2 - SL.oy : SL.h;
      const knees = left ? 0 : spin ? spin.y + spin.h * 0.32 : uhS + (H - uhS) * 0.3;
      let sw = Math.max(20, Math.min(col - 3, W * 0.28, wantW)), shh = sw / slothAsp;
      if (!left && knees - fadeMid * shh / SL.h < pad) { shh = (knees - pad) / (fadeMid / SL.h); sw = shh * slothAsp; }   // his hand stays under the top edge
      if (left) { shh = Math.min(shh, (uhS - pad * 2 - 48) / vis); sw = shh * slothAsp; }   // the features button (44 px at least) stands under where his legs end
      let sx = left ? colL - 3 - sw : fr + 1;
      // with room to spare he moves out from the frame until his knees are over the spin button
      if (spin && SL.knee) sx = Math.max(fr + 1, Math.min(W - sw - 2, spin.x + spin.w / 2 - ((SL.knee[0] + SL.knee[1]) / 2 - SL.ox) / SL.w * sw));
      sb = { x: sx, y: left ? pad * 2 : knees - fadeMid * shh / SL.h, w: sw, h: shh };
      // the sign on the gable: it hangs on the roof's glass, clear of the steel beam over the board (a third of the roof)
      if (onRoof) { const lift = ROOF * s * 0.34, lw = Math.min(HOLE.w * s * 0.46, (holeTop - lift - pad) * T.logo.width / T.logo.height, W * 0.4), lh = lw * T.logo.height / T.logo.width; lb = { w: lw, h: lh, x: cx - lw / 2, y: Math.max(pad, holeTop - lift - lh) }; }
      else if (left) lb = { w: 0, h: 0, x: 0, y: 0 };        // the smallest window: the sloth and the features button take the one free column, the logo steps out
      else { const room2 = cx - (HOLE.x + HOLE.w / 2) * s - pad - 6, lw = Math.max(40, Math.min(room2, W * 0.23, uh * 0.34 * T.logo.width / T.logo.height)), lh = lw * T.logo.height / T.logo.width; lb = { w: lw, h: lh, x: pad, y: pad }; }
    } else {
      s = W * 0.965 / HOLE.w; cx = W / 2;
      const holeBottom = uh - pad - RAILB * s * 0.7; holeTop = holeBottom - HOLE.h * s;
      const top = holeTop - ROOF * s * 0.45;                  // logo and sloth share what is above the gable's shoulders
      // he hangs over the board's right shoulder, and his knees end behind the frame's top beam
      const bottom = holeTop - 22 * s, shh = Math.max(60, Math.min(bottom - pad * 4, W * 0.34 / slothAsp)), sw = shh * slothAsp;
      sb = { x: W - sw - pad * 2, y: bottom - shh, w: sw, h: shh };
      const room = W - sw - pad * 5, lw = Math.min(room, top * 0.5 * T.logo.width / T.logo.height), lh = lw * T.logo.height / T.logo.width;
      lb = { w: lw, h: lh, x: pad * 2 + (room - lw) / 2, y: Math.max(pad, top * 0.26 - lh / 2) }; onRoof = false;
    }
    world.scale.set(s); world.x = cx - (HOLE.x + HOLE.w / 2) * s; world.y = holeTop - HOLE.y * s;
    // the sloth is drawn under the frame: an arm he swings past his own clip goes behind its edge, and over a phone's board his knees end behind its gable
    const k = sb.h / SL.h; slothC.scale.set(left ? -k : k, k); slothC.x = sb.x + sb.w / 2; slothC.y = sb.y; if (kneeHaze) kneeHaze.visible = !tall;
    // beside the board he is cut at the frame's outer edge: an arm he swings past it goes behind the frame, not over the board
    slothMask.clear(); if (tall) slothMask.rect(0, 0, W, holeTop); else if (left) slothMask.rect(0, 0, cx - FWID / 2 * s + RAIL * s * 0.5, H); else slothMask.rect(cx + FWID / 2 * s - RAIL * s * 0.5, 0, W, H);
    slothMask.fill({ color: 0xffffff });
    hangChains();
    logoS.visible = lb.w > 30; logoS.scale.set(Math.max(0.01, lb.w / T.logo.width)); logoS.x = lb.x; logoS.y = lb.y;
    // the room's own layer follows the page's picture (cover, centred)
    const bk = Math.max(W / 1920, H / 1086); ambC.scale.set(bk); ambC.x = (W - 1920 * bk) / 2; ambC.y = (H - 1086 * bk) / 2;
    L = { s, W, H, uh, uhS, tall, wide, left, onRoof, pad, strip, hole: { x: cx - HOLE.w / 2 * s, y: holeTop, w: HOLE.w * s, h: HOLE.h * s }, sloth: sb, logo: lb, colL: cx - FWID / 2 * s, frameR: cx + FWID / 2 * s, share, frameImg: { x: cx - (HOLE.x + HOLE.w / 2) * s, y: holeTop - HOLE.y * s, w: FR.w * SQ * s, h: FR.h * s },
      seen: sb.y + ((VID && VID.group.fade ? VID.group.fade[0] : SL.oy + SL.h) - SL.oy) * k };   // seen: down to where his legs start to fade out
    V.L = L;
    // where the board, the sloth and the logo are, as empty elements over the canvas (the studio's checks measure the page)
    put(marks.board, L.hole.x, L.hole.y, L.hole.w, L.hole.h); put(marks.sloth, sb.x, sb.y, sb.w, sb.h); put(marks.logo, lb.x, lb.y, lb.w, lb.h);
    host.style.setProperty('--lh-hole-x', L.hole.x.toFixed(1) + 'px'); host.style.setProperty('--lh-hole-y', L.hole.y.toFixed(1) + 'px'); host.style.setProperty('--lh-hole-w', L.hole.w.toFixed(1) + 'px'); host.style.setProperty('--lh-hole-h', L.hole.h.toFixed(1) + 'px');
    host.style.setProperty('--lh-col', Math.max(0, L.colL).toFixed(1) + 'px'); host.style.setProperty('--lh-logo-b', (lb.y + lb.h).toFixed(1) + 'px');
    host.classList.toggle('lh-tall', tall); host.classList.toggle('lh-wide', wide); host.classList.toggle('lh-left', left); host.classList.toggle('lh-roof', !!onRoof);
    if (V.onLayout) V.onLayout(L);
  };

  /* ---------- title cards and the big-win celebration ---------- */
  // A row for a card: strings are written in the golden digits, names starting with cap- are drawn captions.
  V.row = (items, h) => {
    const c = new PIX.Container(); let x = 0;
    for (const it of items) {
      let o;
      if (String(it).startsWith('cap-')) { o = spr(it, 0, 0.5); o.scale.set(h / o.texture.height); o.x = x; x += o.texture.width * o.scale.x; }
      else if (String(it).startsWith('ico:')) { o = spr(it.slice(4), 0, 0.5); o.scale.set(h * 1.2 / o.texture.height); o.x = x; x += o.texture.width * o.scale.x; }
      else { o = digits(it, h * 0.86); o.pivot.set(0, -h * 0.43); o.x = x; x += o.textW; }
      c.addChild(o); x += h * 0.26;
    }
    c.pivot.set((x - h * 0.26) / 2, 0); c.rowW = x - h * 0.26;
    return c;
  };
  const dimmer = a => { const g = new PIX.Graphics().rect(-60, -60, L.W + 120, L.H + 120).fill({ color: 0x0c0418 }); g.alpha = 0; tw(g, { alpha: a }, 220); return g; };
  // A title card: a drawn caption (or none) and under it a row of numbers and captions. opt.hold: stays until V.cardOff().
  V.card = async (cap, items, ms = 1600, opt = {}) => {
    const c = new PIX.Container(); fxTop.addChild(c); c.addChild(dimmer(opt.dim == null ? 0.7 : opt.dim));
    let y = L.uh * 0.47, h = Math.min(L.H * 0.13, L.W * 0.1);
    if (cap && T[cap]) {
      const t = spr(cap), k = Math.min(L.W * 0.8 / t.texture.width, L.uh * 0.22 / t.texture.height); t.x = L.W / 2; t.y = L.uh * (items ? 0.38 : 0.46); t.scale.set(k * 0.3); c.addChild(t);
      await tw(t, { s: k }, 400, 'back');
      h = Math.min(L.H * 0.11, t.texture.height * k * 0.6); y = t.y + t.texture.height * k * 0.92;
    }
    if (items) { const r = V.row(items, h); r.x = L.W / 2; r.y = y; if (r.rowW > L.W * 0.9) r.scale.set(L.W * 0.9 / r.rowW); const rk = r.scale.x; r.scale.set(rk * 0.4); c.addChild(r); await tw(r, { s: rk }, 280, 'back'); }
    if (opt.onShown) opt.onShown(c);
    await pause(V.rush ? ms * 0.3 : ms);
    await tw(c, { alpha: 0 }, 220); c.destroy({ children: true });
  };
  // Coins fly up from a point of the screen and fall away (the drawn coin, in its three views).
  const COIN = ['coin-front', 'coin-angle', 'coin-edge', 'coin-angle'];
  V.coins = (n, x, y, spread = 0.5, layer = fxTop, at = -1) => {
    if (!T['coin-front'] || V.reduced) return;
    for (let i = 0; i < n; i++) {
      const s = spr(COIN[0]); s.x = x + rnd(-1, 1) * L.W * spread * 0.5; s.y = y; const k = Math.min(L.W, L.H * 1.5) * rnd(0.036, 0.06) / T['coin-front'].width; s.scale.set(k); if (at >= 0) layer.addChildAt(s, Math.min(at, layer.children.length)); else layer.addChild(s);
      const tick = flip(20), f0 = Math.floor(rnd(0, 4)); let vx = rnd(-0.45, 0.45) * L.H / 700, vy = rnd(-1.5, -0.8) * L.H / 700;
      parts.push({ step(dt) { if (s.destroyed) return false; const d = dt / Math.max(0.5, V.speed); vy += 0.0034 * L.H / 700 * d; s.x += vx * d; s.y += vy * d; const f = (f0 + Math.floor(tick(1))) % 4; s.texture = T[COIN[f]]; s.scale.x = f === 3 ? -k : k; if (s.y > L.H + 80) { s.destroy(); return false; } return true; } });
    }
  };
  // A tap: what is playing hurries up, and a celebration goes to its end.
  let celebEnd = null;
  V.tap = () => { V.rush = true; if (celebEnd) celebEnd(); };
  V.BIG_MS = [1900, 1700, 1700, 2600];                      // how long the count takes in each tier it climbs through
  // tier 0-2: the three big wins, 3: the maximum win. The win counts up under the sloth's medallion while coins fly, and
  // it climbs the tiers one by one: NICE AND EASY, then PURE FIRE when the count passes its line, then SKY HIGH (and MAX
  // WIN at the cap). Every tier reached gets its moment: its caption, the medallion's swing, a burst and the band.
  // hooks.lines: the amounts (same unit as `to`) where tiers 1 and 2 begin. hooks.onTier(k): a tier is reached.
  // A tap goes straight to the end of the count (the last tier's caption, the full amount).
  V.celebrate = async (tier, to, fmt, hooks = {}) => {
    const CAPS = ['cap-nice', 'cap-fire', 'cap-sky', 'cap-max'], lines = hooks.lines || [];
    marks.celeb.classList.add('on');
    const c = new PIX.Container(); fxTop.addChild(c); c.addChild(dimmer(0.74));
    const m = spr('medallion'), mk = Math.min(L.uh * 0.46 / m.texture.height, L.W * 0.56 / m.texture.width); m.x = L.W / 2; m.y = L.uh * 0.29; m.scale.set(mk * 0.2); m.rotation = -0.3; c.addChild(m);
    let t = null, now = -1;
    // a tier's caption comes in: the one before it is thrown off, the medallion swings, the band plays the tier
    const reach = async k => {
      if (k <= now) return; now = k;
      const old = t; if (old) twReal(old, { s: old.scale.y * 1.3, alpha: 0 }, 160).then(() => old.destroy());
      t = spr(CAPS[k]); const kk = Math.min(L.W * 0.82 / t.texture.width, L.uh * 0.17 / t.texture.height); t.x = L.W / 2; t.y = L.uh * 0.62; t.scale.set(kk * 0.3); c.addChild(t);
      if (hooks.onTier) hooks.onTier(k);
      V.shake(0.6 + k * 0.2); fx('burst', L.W / 2, L.uh * 0.3, Math.min(L.W, L.uh) * (1 + k * 0.12), c, { at: 1, grow: 0.4 });
      if (k > 0) { const s0 = m.scale.y; twReal(m, { s: s0 * 1.16 }, 140, 'out').then(() => twReal(m, { s: s0 }, 320, 'back')); }
      await twReal(t, { s: kk }, 380, 'back');
    };
    tw(m, { s: mk, rotation: 0 }, 500, 'back'); await reach(0);
    const o = { v: 0 }, h = Math.min(L.uh * 0.14, L.W * 0.12); let d = null, last = -1, coinT = 0, live = true;
    const show = v => { if (d) d.destroy({ children: true }); d = fitW(plated(fmt(v), h), L.W * 0.92); d.x = L.W / 2; d.y = L.uh * 0.83; c.addChild(d); };
    parts.push({ step(dt) {
      if (!live) return false;
      const v = Math.round(o.v); if (v !== last) { last = v; show(v); }
      m.rotation = Math.sin(performance.now() / 260) * 0.035; coinT -= dt;
      if (coinT <= 0) { coinT = 150 - Math.max(0, now) * 26; V.coins(2 + Math.max(0, now), L.W / 2, L.uh * 0.36, 0.6, c, 1); }   // behind the medallion and the amount: the number is never covered
      return true;
    } });
    // the stops of the count: every tier line under the amount, then the amount (the cap is a tier of its own)
    const stops = []; for (let k = 1; k <= Math.min(2, tier); k++) if (lines[k] > 0 && lines[k] < to) stops.push([k, lines[k]]);
    stops.push([tier, to]);
    let skip = false; celebEnd = () => { skip = true; killTweens(o); };
    const durs = stops.map(([k], i) => V.BIG_MS[i === 0 ? 0 : Math.min(3, k)]);
    if (hooks.onCount) hooks.onCount(durs.reduce((a, b) => a + b, 0) * V.speed);   // the count starts now and takes this long
    for (let i = 0; i < stops.length && !skip; i++) {
      const [k, v] = stops[i];
      await tw(o, { v }, durs[i] * (V.rush ? 0.3 : 1), i === stops.length - 1 ? 'out' : 'lin');
      if (skip) break;
      if (k > now && (k < 3 || i === stops.length - 1)) await reach(k);
    }
    celebEnd = null; o.v = to; show(to); if (tier > now) await reach(tier);
    if (hooks.onLand) hooks.onLand();
    const dk = d.scale.x; d.scale.set(dk * 1.4); V.shake(0.6 + tier * 0.2); fx('burst', L.W / 2, L.uh * 0.83, Math.min(L.W, L.uh) * 0.9, c, { at: 1, grow: 0.3 }); await tw(d, { s: dk }, 300, 'back');
    await pause(V.rush ? 450 : 1300 + tier * 300);
    live = false;
    await tw(c, { alpha: 0 }, 260); c.destroy({ children: true });
    marks.celeb.classList.remove('on');
  };
  // In a bonus the logo's place shows the bonus's own caption.
  V.banner = cap => { const t = cap && T[cap] ? T[cap] : T.logo; if (logoS.texture === t) return; logoS.texture = t; V.layoutBanner(); };
  V.layoutBanner = () => { const b = L.logo, t = logoS.texture, k = Math.min(b.w / t.width, b.h * 1.0 / t.height); logoS.scale.set(k); logoS.x = b.x + (b.w - t.width * k) / 2; logoS.y = b.y + (b.h - t.height * k) / 2; };

  /* ---------- SLOW GROW: a board of 35 pots ---------- */
  const pots = new Array(CELLS).fill(null);                  // what stands in every pot: { kind: 'p' | 'j', value, pic, lab }
  let potC = null, lifeC = null, lives = [];
  const potFrame = (G, v, lo, hi) => Math.max(0, Math.min(G.n - 1, Math.round((G.n - 1) * Math.log(Math.max(1, v / lo)) / Math.log(hi / lo))));
  V.gardenOn = async (lo, hi) => {
    garden = true; V.clearClusters(); V.potLo = lo; V.potHi = hi;
    await V.dropOut(); V.clearSpots(); for (let i = 0; i < CELLS; i++) paneLook(i);
    potC = new PIX.Container(); over.addChildAt(potC, 0);
    const all = [];
    for (let i = 0; i < CELLS; i++) { const p = spr('pot', 0.5, 1), q = at(i), k = Math.min(CW * 0.6 / p.texture.width, CH * 0.5 / p.texture.height); p.x = q.x; p.y = q.y + CH * 0.44; p.scale.set(k); p.alpha = 0; potC.addChild(p); pots[i] = { kind: '', value: 0, empty: p, k }; all.push(tw(p, { alpha: 1 }, 200, 'out', colOf(i) * 40 + rowOf(i) * 20)); }
    await Promise.all(all);
  };
  V.gardenOff = () => { garden = false; for (const o of pots) if (o && o.lab && !o.lab.destroyed) o.lab.destroy({ children: true }); if (potC) { potC.destroy({ children: true }); potC = null; } pots.fill(null); V.livesOff(); for (let i = 0; i < CELLS; i++) paneLook(i); };
  // SLOW GROW is over: the pots, their plants and their numbers sink away, column after column (the board's own symbols
  // drop back in after them)
  V.gardenOut = async () => {
    if (!potC) { V.gardenOff(); return; }
    const all = [];
    for (const p of potC.children) all.push(tw(p, { y: p.y + CH * 0.4, alpha: 0 }, 240, 'in', Math.floor(p.x / CW) * 34));
    for (const o of pots) if (o && o.lab && !o.lab.destroyed) all.push(tw(o.lab, { y: o.lab.y + CH * 0.4, alpha: 0 }, 240, 'in', Math.floor(o.lab.x / CW) * 34));
    if (lifeC) all.push(tw(lifeC, { alpha: 0 }, 220));
    await Promise.all(all);
    V.gardenOff();
  };
  // HOTBOX is over: what grew behind the glass withers away, the panes go dark
  V.fadeSpots = async () => {
    const all = [];
    for (let i = 0; i < CELLS; i++) {
      const v = spot[i]; if (!lvl[i] && !v.plant && !v.tag) continue;
      for (const o of [v.plant, v.tag, v.tile]) if (o && !o.destroyed && o.visible) all.push(tw(o, { alpha: 0 }, 300, 'out', colOf(i) * 30));
    }
    await Promise.all(all);
    V.clearSpots();
    for (let i = 0; i < CELLS; i++) if (spot[i].tile) spot[i].tile.alpha = 0.92;
  };
  const potLabel = (i, text) => { const o = pots[i], q = at(i), jar = o.kind === 'j'; if (o.lab) o.lab.destroy({ children: true }); const d = fitW(digits(text, CH * (jar ? 0.36 : 0.3)), CW * (jar ? 1.12 : 0.98)); d.x = q.x; d.y = q.y + CH * 0.31; tagsC.addChild(d); o.lab = d; return d; };
  function potPic(i, kind, v) {
    const o = pots[i], q = at(i), G = GROW.pot;
    if (o.pic) { o.pic.destroy(); o.pic = null; }
    let p;
    if (kind === 'p' && G) { p = new PIX.Sprite(G.frames[potFrame(G, v, V.potLo, V.potHi)]); p.anchor.set(0.5, G.ground); p.scale.set(CH * 1.02 / G.tile); p.y = q.y + CH * 0.47; }
    else { const name = kind === 'j' ? 'jar-pot' : kind === 'l' ? 'light' : kind === 'k' ? 'basket' : v >= V.potHi / 4 ? 'plant-pot-big' : 'plant-pot'; p = spr(name, 0.5, 1); p.scale.set(Math.min(CW * 0.9 / p.texture.width, CH * 0.94 / p.texture.height)); p.y = q.y + CH * 0.47; }
    p.x = q.x; potC.addChild(p); o.pic = p; o.empty.visible = false; o.kind = kind; o.value = v;
    return p;
  }
  // Every empty pot gives a little hop: a respin is on.
  V.potsHop = async () => { const all = []; for (let i = 0; i < CELLS; i++) { const o = pots[i]; if (!o || o.kind) continue; const p = o.empty, y = p.y; all.push(tw(p, { y: y - CH * 0.07, sy: o.k * 1.06 }, 110, 'out', colOf(i) * 26).then(() => tw(p, { y, sy: o.k }, 160, 'spring'))); } await Promise.all(all); };
  // An item lands in its pot: kind p (a plant with a value), l (a grow light), k (a basket).
  V.potLand = async (i, kind, v, text) => {
    const p = potPic(i, kind, v), k = p.scale.x, y = p.y; p.y = y - CH * 0.55; p.alpha = 0;
    tw(p, { alpha: 1 }, 90); await tw(p, { y }, 240, 'in');
    p.scale.set(k * 1.12, k * 0.86); tw(p, { sx: k, sy: k }, 260, 'spring'); fx('grow', p.x, y, CW * 1.2, underC, { ay: 0.92 });
    if (kind === 'p') { V.sfx('plant-land', v); const d = potLabel(i, text), dk = d.scale.x; d.scale.set(dk * 0.3); tw(d, { s: dk }, 220, 'back'); }
  };
  // A pot's value changes (it grew, a light doubled it): its number counts up and its plant follows.
  V.potValue = async (i, v, text, how) => {
    const o = pots[i]; if (!o) return; const G = GROW.pot, was = o.value; o.value = v;
    if (o.kind === 'p' && G && o.pic) { const f0 = potFrame(G, was, V.potLo, V.potHi), f1 = potFrame(G, v, V.potLo, V.potHi), pic = o.pic, tick = flip(30); if (f1 > f0) parts.push({ step() { if (pic.destroyed) return false; const f = Math.min(f1, f0 + Math.floor(tick(1))); pic.texture = G.frames[f]; return f < f1; } }); }
    if (how) fx('grow', at(i).x, at(i).y + CH * 0.47, CW * (how > 1 ? 1.5 : 1.15), underC, { ay: 0.92 });
    const d = potLabel(i, text), k = d.scale.x; d.scale.set(k * (how > 1 ? 1.7 : 1.35)); await tw(d, { s: k }, 240, 'back');
  };
  // A grow light shines down its column and leaves.
  V.potLight = async (i, hit) => {
    const o = pots[i], p = o.pic, c = colOf(i); V.sfx('light', c);
    const beam = new PIX.Graphics().rect(c * CW + CW * 0.08, 0, CW * 0.84, HOLE.h).fill({ color: 0xff5fe0 }); beam.alpha = 0; beam.blendMode = 'add'; underC.addChild(beam);
    if (p) tw(p, { s: p.scale.x * 1.18 }, 200, 'back');
    await tw(beam, { alpha: 0.34 }, 160);
    if (hit) await hit();
    await tw(beam, { alpha: 0 }, 260); beam.destroy();
    if (p) await tw(p, { alpha: 0, y: p.y - CH * 0.5 }, 220, 'in');
    if (o.pic) { o.pic.destroy(); o.pic = null; } o.kind = ''; o.value = 0; o.empty.visible = true;
  };
  // A basket gathers every value on the board and becomes a jar that holds the sum.
  V.potBasket = async (i, sources, text) => {
    const q = at(i), fly = []; V.sfx('basket');
    sources.forEach((j, n) => { const o = pots[j]; if (!o || !o.lab) return; const d = fitW(digits(o.labText || '', CH * 0.24), CW * 0.8), s = at(j); d.x = s.x; d.y = s.y + CH * 0.3; popC.addChild(d); fly.push(tw(d, { x: q.x, y: q.y, s: d.scale.x * 0.6 }, 300, 'in', n * 26).then(() => d.destroy({ children: true }))); });
    await Promise.all(fly);
    const p = potPic(i, 'j', 0), k = p.scale.x; p.scale.set(k * 0.4); fx('burst', q.x, q.y, CW * 2.1, fxBoard, { grow: 0.2 }); V.shake(0.3);
    tw(p, { s: k }, 300, 'back'); const d = potLabel(i, text), dk = d.scale.x; d.scale.set(dk * 1.9); await tw(d, { s: dk }, 300, 'back');
  };
  V.potText = (i, text) => { if (pots[i]) pots[i].labText = text; };
  V.potKind = i => (pots[i] ? pots[i].kind : '');
  // The lives of the bonus: three water drops on the frame's top beam.
  V.livesOn = n => { V.livesOff(); lifeC = new PIX.Container(); hudC.addChild(lifeC); const h = ROOF_MIN * 0.86; for (let k = 0; k < 3; k++) { const d = spr('drop-full'); d.scale.set(h / Math.max(1, d.texture.height)); d.x = (k - 1) * h * 0.95; d.y = -ROOF_MIN * 0.5; lifeC.addChild(d); lives.push(d); } V.lives(n, true); };
  V.livesOff = () => { if (lifeC) { lifeC.destroy({ children: true }); lifeC = null; } lives = []; };
  V.lives = (n, quiet) => { lives.forEach((d, k) => { const on = k < n, was = d.texture === T['drop-full']; d.texture = T[on ? 'drop-full' : 'drop-empty']; if (!quiet && on !== was) { const s = d.scale.y; d.scale.set(s * (on ? 1.6 : 0.6)); tw(d, { s }, 320, on ? 'back' : 'spring'); } }); };
  // The whole garden doubles: every number jumps.
  V.potsCheer = async () => { const all = []; for (let i = 0; i < CELLS; i++) { const o = pots[i]; if (o && o.lab) { const k = o.lab.scale.x; all.push(tw(o.lab, { s: k * 1.5 }, 160, 'out', i * 12).then(() => tw(o.lab, { s: k }, 200, 'back'))); } } await Promise.all(all); };

  V.init = async (el, opts = {}) => {
    host = el;
    await load();
    app = new PIX.Application();
    // gcActive off: Pixi would take a picture off the graphics card after a minute without it (a bonus's art, an effect
    // not seen yet) and send it again in the middle of the round that needs it: a long frame.
    await app.init({ backgroundAlpha: 0, antialias: true, resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true, preference: 'webgl', gcActive: false, width: el.clientWidth || 800, height: el.clientHeight || 450 });
    buildBg();
    el.appendChild(app.canvas); app.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
    for (const n of ['board', 'sloth', 'logo', 'celeb']) { marks[n] = document.createElement('div'); marks[n].className = 'lh-mark-' + n; el.appendChild(marks[n]); }
    build(); V.layout(); warm();
    setTimeout(restDone, 1200); V.rest.then(() => V.loadLater());
    el.addEventListener('pointerdown', e => { if (V.busy && V.onTap && !(e.target.closest && e.target.closest('button'))) V.onTap(); });
    let quirk = 1500;
    app.ticker.add(tk => {
      const dt = Math.min(50, tk.deltaMS), now = performance.now();
      stepClock(tk.elapsedMS); stepTweens(dt); stepParts(dt); stepSloth(now); stepWorld(now, dt);
      // at rest the board is not a frozen picture: now and then one symbol plays its own motion
      quirk -= dt;
      if (quirk <= 0 && !V.busy && !garden) { quirk = rnd(1300, 2100); const all = cells.filter(s => s && !s.$.on); if (all.length) symPlay(all[Math.floor(Math.random() * all.length)]); }
    });
    new ResizeObserver(() => V.layout()).observe(el);
    V.ready = true;
    if (opts.debug) {
      window.LHV = V; DBG = []; DBG.ticks = 0; app.ticker.add(() => { DBG.push(['tick', beat]); if (DBG.length > 60000) DBG.splice(0, 20000); });
      // what the self-checks read: the screen's rate as the clock sees it, the pictures shown tick by tick, what is still
      // running, and whether any symbol is in the masked layer while it rests or plays (it would be cut)
      V.debug = () => ({ hz, log: DBG.splice(0), parts: parts.length, tweens: tweens.length, fx: fxBoard.children.length, top: fxTop.children.length, pop: popC.children.length, lit: lit.length,
        stuck: cells.filter(s => s && s.$.anim && s.$.anim.visible && !s.$.on).length, hiddenStill: cells.filter(s => s && !s.$.pic.visible && !(s.$.anim && s.$.anim.visible)).length,
        masked: cells.filter(s => s && s.parent === board).length, resting: cells.filter(Boolean).length,
        sloth: slothV ? { live: slothV.live, clip: slothV.name, t: slothV.vid ? slothV.vid.currentTime : -1, frames: slothV.vid && slothV.vid.getVideoPlaybackQuality ? slothV.vid.getVideoPlaybackQuality().totalVideoFrames : -1 } : null,
        room: liveEl[sceneNow] ? { on: liveEl[sceneNow].classList.contains('on'), t: liveEl[sceneNow].currentTime, frames: liveEl[sceneNow].getVideoPlaybackQuality ? liveEl[sceneNow].getVideoPlaybackQuality().totalVideoFrames : -1 } : null });
      // the self-checks' hands (tools/measure.mjs): freeze the picture, hide his clip, and measure what the eye sees
      V.dbg = {
        freeze(on) {
          if (on) { app.ticker.stop(); for (const v of document.querySelectorAll('video')) v.pause(); }
          else { app.ticker.start(); if (slothV && slothV.vid) slothV.vid.play().catch(() => {}); const v = liveEl[sceneNow]; if (v) v.play().catch(() => {}); }
          app.render();
        },
        clip(on) { if (slothV) { slothV.sp.visible = on && slothV.live; slothV.ghost.visible = false; } if (slothStill) slothStill.visible = on && !(slothV && slothV.live); app.render(); },
        play: what => V.sloth(what), clipNow: () => (slothV ? { name: slothV.name, t: slothV.vid ? slothV.vid.currentTime : -1, next: slothV.next } : null),
        // what is on the screen now (for the pictures of tools/final-shots.mjs)
        state: () => ({ lit: lit.length, fx: fxBoard.children.map(s => (s.texture && s.texture.source && s.texture.source.label) || '').length, haze: !!(FX.haze && fxBoard.children.some(s => FX.haze.frames.includes(s.texture))), top: fxTop.children.length,
          celeb: marks.celeb.classList.contains('on'), garden, scene: sceneNow, seeds: cells.filter(s => s && s.$.code === 'G').length, spots: lvl.filter(x => x >= 2).length, pots: pots.filter(o => o && o.kind).length, clip: slothV ? slothV.name : '' }),
        // the rows over which his legs fade out, across his whole box (screen pixels)
        kneeZone() { const k = L.sloth.h / SL.h, f = VID && VID.group.fade; if (!f) return null; return { x0: L.sloth.x, x1: L.sloth.x + L.sloth.w, y0: L.sloth.y + (f[0] - SL.oy) * k, y1: L.sloth.y + (f[1] - SL.oy) * k }; },
        mask() { const b = slothMask.getBounds(); return { x: b.x, y: b.y, w: b.width, h: b.height }; },
        // the edges of the mask falling symbols pass: each must lie in the frame's solid steel, over the whole width
        // of the board (min alpha 0..255 along the edge, read from the frame's own picture)
        steel() {
          const img = T.frame.source.resource, cv = document.createElement('canvas'); cv.width = img.width; cv.height = img.height;
          const g = cv.getContext('2d'); g.drawImage(img, 0, 0); const d = g.getImageData(0, 0, cv.width, cv.height).data;
          const a = (wx, wy) => { const x = Math.round(wx / SQ), y = Math.round(wy); return x < 0 || y < 0 || x >= cv.width || y >= cv.height ? 0 : d[(y * cv.width + x) * 4 + 3]; };
          let top = 255, bot = 255; const yT = HOLE.y - ROOF_MIN * 0.8, yB = HOLE.y + HOLE.h + RAILB * 0.9;
          for (let x = HOLE.x; x <= HOLE.x + HOLE.w; x += 2) { top = Math.min(top, a(x, yT)); bot = Math.min(bot, a(x, yB)); }
          return { top, bottom: bot };
        },
        // a symbol's still picture against the first and the last frame of its motion, as the game draws them: the box
        // of what is solid in each (alpha over half), in screen pixels at this window's size
        fit() {
          const out = {}, res = Math.max(0.2, L.s), box = new PIX.Rectangle(-CW * 1.6, -CH * 2.4, CW * 3.2, CH * 4.8);
          const solid = c => {
            const r = app.renderer.extract.pixels({ target: c, frame: box, resolution: res }), px = r.pixels, w = r.width, h = r.height; let x0 = w, y0 = h, x1 = -1, y1 = -1;
            for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px[(y * w + x) * 4 + 3] > 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
            c.destroy({ children: true }); return { cx: (x0 + x1 + 1) / 2, cy: (y0 + y1 + 1) / 2, w: x1 - x0 + 1, h: y1 - y0 + 1, edge: x0 <= 0 || y0 <= 0 || x1 >= w - 1 || y1 >= h - 1 };
          };
          for (const code of Object.keys(ANIMS)) {
            const an = ANIMS[code], t = T['sym-' + code]; if (!t) continue;
            const side = CH * (SHARE[code] || SHARE0), k = side / Math.max(t.width, t.height);
            const still = new PIX.Container(), p = new PIX.Sprite(t); p.anchor.set(0.5); p.scale.set(k); still.addChild(p);
            const frame = i => { const c = new PIX.Container(), q = new PIX.Sprite(an.frames[i]); q.anchor.set(an.cx / an.tw, an.cy / an.th); q.scale.set(side / an.rest); c.addChild(q); return c; };
            const S = solid(still), A = solid(frame(0)), Z = solid(frame(an.n - 1));
            const d = (P, Q) => ({ dx: +(Q.cx - P.cx).toFixed(1), dy: +(Q.cy - P.cy).toFixed(1), dw: Q.w - P.w, dh: Q.h - P.h });
            out[code] = { cell: Math.round(CH * res), still: d(S, A), last: d(A, Z), edge: S.edge || A.edge || Z.edge };
          }
          return out;
        },
      };
    }
  };
  let restDone; V.rest = new Promise(r => { restDone = r; });       // resolves a moment after the game is up: what can wait starts loading then
  V.pause = pause; V.tw = tw; V.digits = digits; V.toTop = toTop; V.at = at; V.mulOf = mulOf;
  window.LHView = V;
})();
