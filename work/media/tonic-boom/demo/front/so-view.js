/* Snake Oil: the picture. Builds the scene on Pixi and gives game.js the moves it plays a round with.
 * Nothing in this file decides a result: it only shows what the round's events say. */
(() => {
  'use strict';
  const PIX = window.PIXI, A = window.SO_ASSETS;
  const COLS = 6, ROWS = 5, WAG = A.wagon, HOLE = WAG.hole;
  const CW = HOLE.w / COLS, CH = HOLE.h / ROWS;           // one cell, in wagon units (the wagon is 1600 wide)
  const LOWS = 'CHDA';
  const V = { speed: 1, ready: false, cols: COLS, rows: ROWS };
  let app, host, T = {};
  let bg, world, boardBack, frames, board, wagon, fxBoard, signC, docC, fxTop, popC, logo;
  let L = { s: 1, sd: 1, land: true, W: 0, H: 0 };
  const cells = [];                                        // cells[col][row] = symbol view or null
  const rnd = (a, b) => a + Math.random() * (b - a);
  V.sfx = () => {};                                        // game.js plugs the sound in here: V.sfx(event, argument)
  const drop = { cols: new Set(), n: [], tickets: 0 };     // what is falling now: which columns have landed, how many fall in each, tickets so far

  /* ---------- loading ---------- */
  async function image(src) { const i = new Image(); i.src = src; await i.decode(); return i; }
  // Every picture of the game is loaded before PLAY is offered, and sent to the graphics card right away (warm):
  // the first time a picture is drawn in a round must never cost a long frame. Only Doc's clips come in the background.
  const atlas = (a, img) => { const base = PIX.Texture.from(img); for (const [n, f] of Object.entries(a.frames)) { T[n] = new PIX.Texture({ source: base.source, frame: new PIX.Rectangle(f.x, f.y, f.w, f.h) }); T[n].meta = f; } };
  const maybe = src => image(src).catch(() => null);
  async function load() {
    const fxs = Object.entries(window.SO_FX || {});
    const [bgI, nightI, wagI, logoI, stillI, ats, sheets] = await Promise.all([image('assets/bg-day.webp'), image('assets/bg-night.webp'), image('assets/wagon.webp'), image('assets/logo.webp'), maybe('assets/doc-still.webp'),
      Promise.all(A.atlases.map(a => image('assets/' + a.file))), Promise.all(fxs.map(([, f]) => maybe('assets/' + f.file)))]);
    T.bg = PIX.Texture.from(bgI); T.bgNight = PIX.Texture.from(nightI); T.wagon = PIX.Texture.from(wagI); T.logo = PIX.Texture.from(logoI); if (stillI) T.docStill = PIX.Texture.from(stillI);
    A.atlases.forEach((a, k) => atlas(a, ats[k]));
    fxs.forEach(([n, f], k) => {                                   // the animated effects: one sheet of frames each
      if (!sheets[k]) return;
      const base = PIX.Texture.from(sheets[k]); FX[n] = { ...f, frames: [] };
      for (let i = 0; i < f.n; i++) FX[n].frames.push(new PIX.Texture({ source: base.source, frame: new PIX.Rectangle((i % f.cols) * f.size, Math.floor(i / f.cols) * f.size, f.size, f.size) }));
    });
  }
  function warm() {
    const ts = app.renderer.texture, seen = new Set(); if (!ts || !ts.initSource) return;
    for (const t of [...Object.values(T), ...Object.values(FX).flatMap(f => f.frames)]) {
      const s = t && t.source; if (!s || seen.has(s)) continue;
      seen.add(s); try { ts.initSource(s); } catch (e) { /* it is sent on its first draw instead */ }
    }
  }
  let restDone; V.rest = new Promise(r => { restDone = r; });       // resolves a moment after the game is up: Doc's other clips start loading then
  const spr = (name, ax = 0.5, ay = 0.5) => { const s = new PIX.Sprite(T[name]); s.anchor.set(ax, ay); return s; };
  const FX = {};
  // The clock of a picture-by-picture animation. A screen can only hold a picture for a whole number of its refreshes:
  // at a rate that does not divide into the screen's rate one picture stays 2 refreshes and the next one 3, and even
  // motion limps (Lidor, 2026-12-11: "24 does not divide into the screen's refresh rate"). So these animations count
  // REFRESHES, not milliseconds. The screen's rate is measured from the game's own ticks, and every picture is held for
  // the whole number of refreshes nearest to its rate (30 a second: 2 refreshes at 60 Hz, 4 at 120, 6 at 180). A faster
  // game changes the hold by whole refreshes too, or lets a whole number of pictures go by in one refresh.
  const RATES = [30, 50, 60, 72, 75, 90, 100, 120, 144, 165, 180, 240, 360], gaps = [];
  let hz = 60, beat = 1, gapN = 0;                              // the screen's rate, and the refreshes that went by in this tick
  function stepClock(ms) {
    gaps[gapN++ % 60] = ms;
    if (gapN >= 20 && gapN % 20 === 0) {                        // the middle one of the last ticks: a few late ticks do not count as a slow screen
      const srt = gaps.slice().sort((x, y) => x - y), raw = 1000 / Math.max(1, srt[srt.length >> 1]);
      hz = RATES.reduce((x, y) => (Math.abs(y - raw) < Math.abs(x - raw) ? y : x));
    }
    beat = Math.max(1, Math.min(12, Math.round(ms * hz / 1000)));
  }
  // flip(30) gives a counter: call it once a tick with the game's speed, it returns the picture's number (with a fraction).
  function flip(fps) {
    let n = 0;
    return sp => { const want = fps / (sp || 1) / hz; n += beat * (want <= 1 ? 1 / Math.round(1 / want) : Math.round(want)); return n + 1e-6; };
  }
  // An animated effect from its sheet of frames. size = its width, in the layer's units. An effect that plays once fades
  // out over its last frames. A looping effect returns its sprite: destroy it to stop it.
  function fx(name, x, y, size, layer, o = {}) {
    const F = FX[name]; if (!F) return null;
    const s = new PIX.Sprite(F.frames[0]); s.anchor.set(o.ax == null ? 0.5 : o.ax, o.ay == null ? 0.5 : o.ay); if (F.add) s.blendMode = 'add';
    const a0 = o.alpha == null ? 1 : o.alpha, k0 = size / F.size, fadeAt = F.n * (1 - F.fade);
    s.x = x; s.y = y; s.scale.set(k0); s.alpha = a0; if (o.tint != null) s.tint = o.tint; if (o.rot) s.rotation = o.rot;
    if (o.at != null) layer.addChildAt(s, o.at); else layer.addChild(s);
    const at = flip(F.fps), f0 = o.phase ? Math.floor(Math.random() * F.n) : 0;
    parts.push({ step(dt) {
      if (s.destroyed) return false;
      const f = f0 + at(F.loop ? 1 : V.speed); let i = Math.floor(f);
      if (F.loop) i %= F.n;
      else {
        if (i >= F.n) { s.destroy(); return false; }
        const u = F.fade && f > fadeAt ? Math.min(1, (f - fadeAt) / (F.n - fadeAt)) : 0;      // 0 -> 1 over its way out
        if (u && F.out !== 'shrink') s.alpha = a0 * (1 - u);
        s.scale.set(k0 * (1 + (o.grow || 0) * f / F.n) * (F.out === 'shrink' ? 1 - u * u : 1));
        if (F.out === 'shrink') s.rotation = (o.rot || 0) + u * 0.5;
      }
      s.texture = F.frames[i]; return true;
    } });
    return s;
  }
  V.fx = fx;

  /* ---------- tweens ---------- */
  const tweens = [];
  const EASE = {
    lin: t => t, out: t => 1 - (1 - t) ** 3, in: t => t * t, in3: t => t * t * t, io: t => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t)),
    back: t => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
    spring: t => 1 - Math.cos(t * Math.PI * 3.2) * Math.exp(-t * 5.2),
  };
  const getP = (o, k) => (k === 'sx' ? o.scale.x : k === 'sy' ? o.scale.y : k === 's' ? o.scale.x : o[k]);
  const setP = (o, k, v) => { if (k === 'sx') o.scale.x = v; else if (k === 'sy') o.scale.y = v; else if (k === 's') o.scale.set(v); else o[k] = v; };
  // tw(object, { x, y, rotation, alpha, s, sx, sy }, ms, ease, delay): resolves when it is done. Follows the round's speed.
  function tw(o, to, ms, ease = 'out', delay = 0) {
    return new Promise(res => tweens.push({ o, to, from: null, t: -delay * V.speed, d: Math.max(1, ms * V.speed), e: EASE[ease] || EASE.out, res }));
  }
  const pause = ms => tw({ a: 0 }, { a: 1 }, ms, 'lin');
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

  /* ---------- gold digits ---------- */
  // A row of the drawn gold glyphs. `h` is the height of a digit.
  function digits(text, h) {
    const c = new PIX.Container(), k = h / A.digitHeight; let x = 0;
    for (const ch of String(text)) {
      const t = T['d_' + ch]; if (!t) { x += h * 0.3; continue; }
      const s = new PIX.Sprite(t); s.anchor.set(0, 1); s.scale.set(k); s.x = x; s.y = (t.meta.dy || 0) * k; c.addChild(s);
      x += t.width * k * (ch === '.' || ch === ',' ? 0.92 : 0.9);
    }
    c.pivot.set(x / 2, -h / 2); c.textW = x;
    return c;
  }

  // a label's number: the same glyphs, printed in dark ink
  const ink = c => c.children.forEach(g => { g.tint = 0x6b2410; });

  /* ---------- symbols ---------- */
  // Every symbol is a small rig of its own parts, so it can move like the thing it is.
  const fit = (name, share) => Math.min(CW * share / T[name].width, CH * share / T[name].height);
  function makeSym(code, val) {
    const c = new PIX.Container(), b = new PIX.Container(); c.addChild(b);
    Object.assign(c, { code, val: val || 0, body: b, ph: Math.random() * 6.283, act: null, actT: 0, rest: true });
    const add = (name, k, x = 0, y = 0, ax = 0.5, ay = 0.5) => { const s = spr(name, ax, ay); s.scale.set(k); s.x = x; s.y = y; b.addChild(s); return s; };
    if (code === 'T') {
      const k = fit('teeth_up', 0.76);
      c.key = add('key', k * 0.8, CW * 0.26, CH * 0.01, 0.1, 0.5);
      c.low = add('teeth_low', k, -CW * 0.07, CH * 0.14);
      c.up = add('teeth_up', k, -CW * 0.07, -CH * 0.13);
    } else if (code === 'E') {
      const k = fit('eye_ball', 0.86);
      add('eye_ball', k); c.iris = add('eye_iris', k, CW * 0.06, -CH * 0.03); c.irisR = CW * 0.1;
    } else if (code === 'W') {
      const k = fit('watch', 0.94);
      add('watch', k); c.hands = add('watch_hands', k * 0.92, 0, CH * 0.075, 0.5, 0.86);
    } else if (code === 'B') {
      const name = val >= 100 ? 'bottle_y' : val >= 10 ? 'bottle_p' : 'bottle_g', k = fit(name, 0.84);
      c.glass = add(name, k, 0, CH * 0.06);
      c.cork = add('cork', k * 0.86, 0, CH * 0.06 - T[name].height * k * 0.5 + T.cork.height * k * 0.1, 0.5, 0.78);
      c.label = digits('x' + val, CH * 0.27); c.label.y = CH * 0.2; b.addChild(c.label); ink(c.label);
      const maxW = T[name].width * k * 0.66; if (c.label.textW > maxW) c.label.scale.set(maxW / c.label.textW);
      c.aura = fx('aura', 0, CH * 0.02, CW * (val >= 100 ? 1.75 : val >= 10 ? 1.5 : 1.3), b, { at: 0, phase: true, alpha: val >= 100 ? 1 : val >= 10 ? 0.8 : 0.6, tint: val >= 100 ? 0xffffff : val >= 10 ? 0xe9a0ff : 0xa8ff9a });
    } else if (code === 'X') {
      const k = fit('X', 0.86); add('X', k);
      c.label = digits('x2', CH * 0.2); c.label.y = CH * 0.15; b.addChild(c.label); ink(c.label);
      c.aura = fx('aura', 0, 0, CW * 1.5, b, { at: 0, phase: true, alpha: 0.85, tint: 0xff9a8a });
    } else if (code === 'M') { add('M', fit('M', 0.86)); c.star = add('star', fit('star', 0.3), 0, CH * 0.1); c.aura = fx('aura', 0, 0, CW * 1.5, b, { at: 0, phase: true, alpha: 0.85, tint: 0x9ad8ff }); }
    else if (code === 'H') { const s = add('H', fit('H', 0.86), 0, -CH * 0.39, 0.5, 0.04); c.swing = s; }
    else if (code === 'R') { const s = add('R', fit('R', 0.9), CW * 0.26, -CH * 0.37, 0.86, 0.06); c.swing = s; }
    else if (code === 'C') { const s = add('C', fit('C', 0.88), CW * 0.05, CH * 0.39, 0.58, 0.96); c.sway = s; }
    else { add(code, fit(code, code === 'S' ? 0.92 : 0.86)); if (code === 'S') c.aura = fx('aura', 0, 0, CW * 1.45, b, { at: 0, phase: true, alpha: 0.7 }); }
    return c;
  }
  // The small move a symbol makes: now and then at rest (amount 1), and louder when it wins (amount 2).
  function symAct(s, amount = 1) { s.act = amount; s.actT = 0; }
  function symStep(s, now, dt) {
    const b = s.body, t = now / 1000 + s.ph;
    if (s.rest) { b.y = Math.sin(t * 1.3) * CH * 0.012; b.rotation = Math.sin(t * 0.9) * 0.018; }
    const a = s.act; if (!a) return;
    s.actT += dt / (V.speed < 1 ? 0.7 : 1);
    const u = s.actT / (a > 1 ? 900 : 620), w = Math.sin(Math.min(1, u) * Math.PI);       // 0 -> 1 -> 0 over the move
    if (s.code === 'T') { const o = Math.abs(Math.sin(u * Math.PI * (a > 1 ? 7 : 4))) * w * CH * 0.09; s.up.y = -CH * 0.13 - o; s.low.y = CH * 0.14 + o * 0.5; s.key.rotation = u * 9; }
    else if (s.code === 'E') { const ang = u * Math.PI * (a > 1 ? 4 : 2); s.iris.x = CW * 0.06 + Math.cos(ang) * s.irisR * w; s.iris.y = -CH * 0.03 + Math.sin(ang) * s.irisR * 0.7 * w; }
    else if (s.code === 'W') s.hands.rotation = u * Math.PI * (a > 1 ? 6 : 2);
    else if (s.swing) s.swing.rotation = Math.sin(u * Math.PI * (a > 1 ? 5 : 3)) * 0.3 * w;
    else if (s.sway) { s.sway.rotation = Math.sin(u * Math.PI * (a > 1 ? 6 : 3)) * 0.16 * w; s.sway.scale.y = s.sway.scale.x * (1 + 0.05 * w); }
    else if (s.code === 'D') { b.y = -Math.abs(Math.sin(u * Math.PI * (a > 1 ? 3 : 1))) * CH * 0.13 * (a > 1 ? 1 : 0.6); b.rotation = Math.sin(u * Math.PI * 2) * 0.22 * w; }
    else if (s.code === 'A') { b.scale.x = Math.cos(u * Math.PI * (a > 1 ? 4 : 2)); b.rotation = Math.sin(u * Math.PI) * 0.1; }
    else if (s.code === 'S') { b.rotation = Math.sin(u * Math.PI * 4) * 0.16 * w; b.scale.set(1 + 0.12 * w); }
    else if (s.code === 'B' || s.code === 'X' || s.code === 'M') { b.rotation = Math.sin(u * Math.PI * (a > 1 ? 8 : 5)) * 0.11 * w; if (s.star) s.star.rotation = u * 3; }
    if (u >= 1) {
      s.act = null; b.rotation = 0; b.scale.set(1); b.y = 0;
      if (s.swing) s.swing.rotation = 0; if (s.sway) { s.sway.rotation = 0; s.sway.scale.y = s.sway.scale.x; }
      if (s.up) { s.up.y = -CH * 0.13; s.low.y = CH * 0.14; } if (s.iris) { s.iris.x = CW * 0.06; s.iris.y = -CH * 0.03; }
    }
  }
  const cx = c => (c + 0.5) * CW, cy = r => (r + 0.5) * CH;
  function eachSym(fn) { for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (cells[c][r]) fn(cells[c][r], c, r); }
  // "CHDB..." (column by column, top to bottom) + the tonic values in the same order -> [[code, value], ...]
  function parse(str, vals) { let k = 0; return [...str].map(ch => [ch, ch === 'B' ? vals[k++] : 0]); }

  /* ---------- the board ---------- */
  function clearBoard() { eachSym(s => s.destroy({ children: true })); for (let c = 0; c < COLS; c++) cells[c] = new Array(ROWS).fill(null); frames.removeChildren(); }
  function place(c, r, code, val) { const s = makeSym(code, val); s.x = cx(c); s.y = cy(r); board.addChild(s); cells[c][r] = s; return s; }
  V.setBoard = (str, vals = []) => { clearBoard(); parse(str, vals).forEach(([code, v], i) => place(Math.floor(i / ROWS), i % ROWS, code, v)); };
  // The old board falls out of the wagon, column by column.
  V.dropOut = async () => {
    const all = [];
    eachSym((s, c, r) => { s.rest = false; all.push(tw(s, { y: HOLE.h + CH * (1 + r * 0.25) }, 230 + (ROWS - r) * 18, 'in', c * 28)); });
    await Promise.all(all);
    clearBoard();
  };
  function land(s, heavy) {
    s.rest = true;
    const b = s.body, k = heavy ? 1.25 : 1;
    b.scale.set(1 + 0.13 * k, 1 - 0.16 * k);
    tw(b, { sx: 1, sy: 1 }, 300, 'spring');
    // sound: one landing per column, and every special symbol by itself
    const col = Math.max(0, Math.min(COLS - 1, Math.floor(s.x / CW)));
    if (s.code === 'B') V.sfx('tonicLand', { col, value: s.val });
    else if (s.code === 'X' || s.code === 'M') V.sfx('specialLand', { col, kind: s.code === 'X' ? 'dose' : 'cure' });
    else if (s.code === 'S') V.sfx('ticketLand', { col, count: ++drop.tickets });
    if (!drop.cols.has(col)) { drop.cols.add(col); V.sfx('land', { col, n: drop.n[col] || 1 }); }
  }
  async function fall(s, toRow, fromY, delay, onLand) {
    s.rest = false; s.y = fromY;
    const dist = cy(toRow) - fromY;
    await tw(s, { y: cy(toRow) }, 190 + Math.sqrt(Math.max(0, dist)) * 7.5, 'in', delay);
    if (s.destroyed) return;                                   // the board was cleared while it fell
    land(s, 'BXMS'.includes(s.code)); if (onLand) onLand(s);
  }
  // A new board drops in. Rows land from the bottom up, columns one after the other.
  // opt.need: how many tickets open the show. Once need-1 tickets are on the board, every column that is left waits
  // a moment longer (the same wait whether the next ticket comes or not). opt.onTease is called when that starts.
  V.dropIn = async (str, vals = [], opt = {}) => {
    clearBoard();
    drop.cols.clear(); drop.n = new Array(COLS).fill(ROWS); drop.tickets = 0;
    const grid = parse(str, vals), all = [];
    let seen = 0, extra = 0, teased = false;
    for (let c = 0; c < COLS; c++) {
      if (opt.need && seen >= opt.need - 1) {
        extra += 430;
        if (!teased) { teased = true; if (opt.onTease) pause(c * 62 + 120).then(opt.onTease); }
      }
      for (let r = ROWS - 1; r >= 0; r--) {
        const [code, v] = grid[c * ROWS + r], s = place(c, r, code, v);
        if (code === 'S') seen++;
        all.push(fall(s, r, -CH * (0.6 + (ROWS - 1 - r) * 1.15), c * 62 + extra + (ROWS - 1 - r) * 26, code === 'S' && opt.onTicket ? opt.onTicket : null));
      }
    }
    await Promise.all(all);
  };
  V.find = code => { const out = []; eachSym((s, c, r) => { if (s.code === code) out.push({ s, c, r }); }); return out; };
  V.count = code => V.find(code).length;
  // The winners light up: a gold frame behind each, and each one does its move. Returns where the win sits.
  V.showWins = async codes => {
    let sx = 0, sy = 0, n = 0; const all = [];
    eachSym((s, c, r) => {
      if (!codes.includes(s.code)) return;
      const f = spr('frame'); f.x = cx(c); f.y = cy(r); f.scale.set(0.3); f.alpha = 0; frames.addChild(f);
      const k = Math.min(CW, CH) * 1.0 / T.frame.width;
      all.push(tw(f, { s: k, alpha: 1 }, 170, 'back', n * 14));
      symAct(s, 2); s.rest = false; all.push(tw(s, { s: 1.14 }, 180, 'back', n * 14));
      sx += cx(c); sy += cy(r); n++;
    });
    await Promise.all(all);
    return { x: sx / n, y: sy / n, n };
  };
  function burst(x, y, name = 'puff', scale = 1, layer = fxBoard) {
    const s = spr(name + '1'); s.x = x; s.y = y; s.scale.set(scale); layer.addChild(s);
    const f = [1, 2, 3, 4].map(i => T[name + i]), at = flip(15);
    parts.push({ step() { const i = Math.floor(at(V.speed)); if (i >= 4) { s.destroy(); return false; } s.texture = f[i]; s.alpha = [1, 0.85, 0.5, 0.25][i]; return true; } });
  }
  // The winners (and a used cure bottle) leave, what is above them falls, and new symbols come in from the top.
  // refill: "AB|C||DD|E|" (new symbols per column, top to bottom). nb: the values of the new tonics, in that order.
  V.collapse = async (codes, refill, nb = [], curedAt = -1, onLand) => {
    const out = [];
    eachSym((s, c, r) => {
      if (!(codes.includes(s.code) || c * ROWS + r === curedAt)) return;
      cells[c][r] = null;
      // every winner pops in a drawn burst of its own: the burst grows over the symbol while the symbol swells and goes
      const pop = fx('burst', s.x, s.y, CW * 1.7, fxBoard, { rot: rnd(0, 6.283), grow: 0.3 });
      out.push(tw(s, { s: 1.3 }, 100, 'out').then(() => tw(s, { s: 0.6, alpha: 0 }, 90, 'in')).then(() => { if (!pop) burst(s.x, s.y, 'puff', Math.min(CW, CH) * 0.9 / T.puff1.width); s.destroy({ children: true }); }));
    });
    frames.children.slice().forEach(f => out.push(tw(f, { alpha: 0, s: f.scale.x * 1.25 }, 150).then(() => f.destroy())));
    await Promise.all(out);
    drop.cols.clear(); drop.n = new Array(COLS).fill(0); drop.tickets = V.count('S');
    const cols = refill.split('|'), all = []; let bi = 0;
    for (let c = 0; c < COLS; c++) {
      const keep = cells[c].filter(Boolean), fresh = [...cols[c]], n = fresh.length;
      const col = new Array(ROWS).fill(null);
      keep.forEach((s, i) => { const row = n + i; col[row] = s; if (Math.abs(s.y - cy(row)) > 1) { drop.n[c]++; all.push(fall(s, row, s.y, c * 34 + (ROWS - row) * 12, onLand)); } });
      for (let i = n - 1; i >= 0; i--) {
        const code = fresh[i], v = code === 'B' ? nb[bi + fresh.slice(0, i).filter(x => x === 'B').length] : 0;
        const s = makeSym(code, v); s.x = cx(c); board.addChild(s); col[i] = s; drop.n[c]++;
        all.push(fall(s, i, -CH * (0.6 + (n - 1 - i) * 1.15), c * 34 + (n - 1 - i) * 40 + 60, onLand));
      }
      bi += fresh.filter(x => x === 'B').length;
      cells[c] = col;
    }
    await Promise.all(all);
  };
  // The miracle cure: the first cure bottle on the board is poured, and every charm turns into one charm.
  V.cure = async to => {
    let used = -1, bottle = null;
    for (let c = 0; c < COLS && used < 0; c++) for (let r = 0; r < ROWS; r++) if (cells[c][r] && cells[c][r].code === 'M') { used = c * ROWS + r; bottle = cells[c][r]; break; }
    if (bottle) { symAct(bottle, 2); await tw(bottle, { s: 1.3 }, 260, 'back'); burst(bottle.x, bottle.y, 'fizz', CW * 1.3 / T.fizz4.width); }
    const all = [];
    eachSym((s, c, r) => {
      if (!LOWS.includes(s.code) || s.code === to) return;
      all.push(tw(s, { s: 0.2, rotation: 1.2 }, 170, 'in', (c + r) * 22).then(() => {
        const n = makeSym(to, 0); n.x = s.x; n.y = s.y; n.scale.set(0.2); board.addChild(n); cells[c][r] = n; s.destroy({ children: true });
        const sw = spr('swirl'); sw.x = n.x; sw.y = n.y; sw.scale.set(CW * 0.9 / T.swirl.width); fxBoard.addChild(sw);
        tw(sw, { alpha: 0, rotation: -1.5, s: sw.scale.x * 1.4 }, 380).then(() => sw.destroy());
        return tw(n, { s: 1 }, 260, 'back');
      }));
    });
    await Promise.all(all);
    return used;
  };

  /* ---------- particles ---------- */
  const parts = [];
  function stepParts(dt) { for (let i = parts.length - 1; i >= 0; i--) if (!parts[i].step(dt)) parts.splice(i, 1); }
  function fling(s, vx, vy, { g = 0.0034, spin = 0, life = 1400, fade = 300 } = {}) {
    let t = 0;
    parts.push({ step(dt) { const d = dt / V.speed; t += d; vy += g * d; s.x += vx * d; s.y += vy * d; s.rotation += spin * d; if (t > life - fade) s.alpha = Math.max(0, (life - t) / fade); if (t >= life) { s.destroy(); return false; } return true; } });
  }
  // board coordinates -> screen coordinates
  const toTop = (x, y) => ({ x: world.x + (HOLE.x + x) * L.s, y: world.y + (HOLE.y + y) * L.s });
  V.coins = (n, x, y) => {
    const p = x == null ? { x: L.W / 2, y: L.H * 0.55 } : toTop(x, y), f = [T.coin1, T.coin2, T.coin3, T.coin4, T.coin3, T.coin2];
    for (let i = 0; i < n; i++) {
      const s = new PIX.Sprite(f[0]); s.anchor.set(0.5); s.x = p.x; s.y = p.y; s.scale.set(L.s * rnd(0.34, 0.6)); fxTop.addChild(s);
      const at = flip(20), f0 = Math.floor(rnd(0, 6)); let vx = rnd(-0.55, 0.55) * L.s * 1.6, vy = rnd(-1.5, -0.7) * L.s * 1.6;
      parts.push({ step(dt) { const d = dt / V.speed; vy += 0.0036 * L.s * 1.6 * d; s.x += vx * d; s.y += vy * d; s.texture = f[(f0 + Math.floor(at(V.speed))) % 6]; if (s.y > L.H + 80) { s.destroy(); return false; } return true; } });
    }
  };

  /* ---------- the tonics ---------- */
  V.tonics = () => { const out = []; eachSym((s, c, r) => { if (s.code === 'B' || s.code === 'X') out.push({ s, c, r }); }); return out.sort((a, b) => (a.s.code === 'X') - (b.s.code === 'X') || a.s.val - b.s.val); };
  // One bottle is opened: it shakes, the cork flies, the tonic sprays, and its number flies up to the sign.
  V.popTonic = async ({ s }, big) => {
    s.rest = false; symAct(s, 2);
    await tw(s, { s: big ? 1.34 : 1.2 }, big ? 520 : 200, 'back');
    const at = toTop(s.x, s.y - CH * 0.3);
    V.shake(big ? 1 : s.val >= 10 ? 0.45 : 0.2);
    V.sfx(s.code === 'X' ? 'dosePop' : 'tonicPop', { value: s.val, col: Math.max(0, Math.min(COLS - 1, Math.floor(s.x / CW))) });
    if (s.cork) {
      const k = fxTop.addChild(spr('cork')); k.x = at.x; k.y = at.y; k.scale.set(s.cork.scale.x * L.s); s.cork.visible = false;
      fling(k, rnd(-0.25, 0.25) * L.s, -1.25 * L.s, { g: 0.0035 * L.s, spin: rnd(-0.02, 0.02), life: 1300 });
    }
    if (!fx('fizz', s.x, s.y - CH * 0.2, CW * (big ? 3.2 : 2.3), fxBoard, { ay: 1 })) burst(s.x, s.y - CH * 0.42, 'fizz', CW * (big ? 1.7 : 1.2) / T.fizz4.width);
    if (s.aura && !s.aura.destroyed) s.aura.destroy();
    const fly = digits(s.code === 'X' ? 'x2' : 'x' + s.val, CH * 0.3 * L.s); fly.x = at.x; fly.y = at.y + CH * 0.3 * L.s; fxTop.addChild(fly);
    const to = signPos();
    tw(fly, { y: fly.y - CH * 0.35 * L.s, s: 1.5 }, 160, 'back');
    await tw(fly, { x: to.x, y: to.y, s: 0.75 }, 330, 'io', 150);
    fly.destroy({ children: true });
    tw(s, { s: 1 }, 200);
  };
  V.fizzle = () => eachSym(s => { if (s.code === 'B' || s.code === 'X') { symAct(s, 1); tw(s, { alpha: 0.72 }, 300); } });

  /* ---------- the sign over the wagon ---------- */
  const SIGN = { x: 803, y: 97, w: 180, h: 84 };
  const signPos = () => ({ x: world.x + SIGN.x * L.s, y: world.y + SIGN.y * L.s });
  let signNow = '';
  V.sign = (text, pop = true) => {
    if (text === signNow) return; signNow = text;
    signC.removeChildren().forEach(c => c.destroy({ children: true }));
    if (!text) return;
    const d = digits(text, SIGN.h); if (d.textW > SIGN.w) d.scale.set(SIGN.w / d.textW);
    signC.addChild(d);
    if (pop) { const k = d.scale.x; d.scale.set(k * 1.5); tw(d, { s: k }, 250, 'back'); }
  };

  /* ---------- win numbers on the board ---------- */
  // The spin's win, counting from what the symbols won up to what the tonics made of it.
  V.countUp = async (from, to, fmt, x, y, onLand) => {
    const h = CH * 0.6; let d = null;
    const show = v => { if (d) d.destroy({ children: true }); d = digits(fmt(v), h); d.x = x; d.y = y; if (d.textW > HOLE.w * 0.9) d.scale.set(HOLE.w * 0.9 / d.textW); popC.addChild(d); };
    const o = { v: from }; show(from);
    let last = -1;
    const run = tw(o, { v: to }, 620, 'io');
    const tick = { step() { const v = Math.round(o.v); if (v !== last) { last = v; show(v); } return o.v < to; } };
    parts.push(tick);
    await run; show(to); if (onLand) onLand();
    const k = d.scale.x; d.scale.set(k * 1.35); V.shake(0.5);
    fx('burst', x, y, CW * 3.6, fxBoard, { grow: 0.3 });
    await tw(d, { s: k }, 260, 'back');
    await pause(520);
    await tw(d, { alpha: 0, y: d.y - CH * 0.2 }, 220);
    d.destroy({ children: true });
  };
  V.popup = async (text, x, y, big) => {
    const d = digits(text, CH * (big ? 0.52 : 0.36)); d.x = Math.max(d.textW / 2 + 8, Math.min(HOLE.w - d.textW / 2 - 8, x)); d.y = y; d.scale.set(0.3); popC.addChild(d);
    await tw(d, { s: 1 }, 220, 'back');
    await tw(d, { y: d.y - CH * 0.25 }, 520, 'lin');
    await tw(d, { alpha: 0, y: d.y - CH * 0.2 }, 200);
    d.destroy({ children: true });
  };

  /* ---------- Doc ---------- */
  /* Doc is drawn and animated: alpha-packed video clips (the studio's method, from Sling Plane).
   * One MP4 per clip: the colour on top, the alpha as grey below. A small WebGL canvas joins the two halves and Pixi
   * shows that canvas. Every clip starts and ends on the same picture, and a change of clip fades over 160 ms.
   * Until the first clip plays (or if video is blocked) his still picture stands there: the same first frame.
   * The idle clip is part of the first load. His other clips come in the background. */
  const VID = window.SO_VID && window.SO_VID.group ? window.SO_VID : null, VIDS = {};
  V.loadClips = () => {};
  let vidBlocked = !VID, docV = null, docStill = null;
  function buildDoc() {
    docC = new PIX.Container();
    const sh = spr('dust'); sh.tint = 0x1c0710; sh.alpha = 0.5; sh.width = 640; sh.height = 86; sh.y = -8; docC.addChild(sh);      // the shade he sits on: the drawn dust cloud, pressed flat
    if (!VID) return;
    const G = VID.group, k = 1150 / (G.box[3] - G.box[1]);
    if (T.docStill) { docStill = new PIX.Sprite(T.docStill); docStill.anchor.set(G.feet[0] / G.w, G.feet[1] / G.h); docStill.scale.set(k * G.w / T.docStill.width); docC.addChild(docStill); }
    docV = vidPlayer();
    if (docV) { docV.sp.scale.set(k); docV.ghost.scale.set(k); docC.addChild(docV.sp, docV.ghost); vidStart(); }
  }
  function vidLoad(n, src) {
    if (vidBlocked || VIDS[n] || !src) return;
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
    v.addEventListener('error', () => { v.failed = true; });
    // When the clip has arrived its decoder is started once and its first picture is sent to the graphics card, so
    // the first time Doc really plays it costs no long frame.
    v.addEventListener('loadeddata', () => {
      if (docV && docV.warm) docV.warm(v);
      const p = v.play(); if (p && p.then) p.then(() => { if (!docV || docV.vid !== v) { v.pause(); try { v.currentTime = 0; } catch (e) { /* not seekable yet */ } } }).catch(() => {});
    }, { once: true });
    v.src = src; document.body.append(v); v.load(); VIDS[n] = v;
  }
  function vidStart() {
    const names = Object.keys(VID.clips), disk = location.protocol === 'file:';
    const src = n => (disk ? (window.SO_VID_LOCAL || {})[n] : VID.clips[n].src);
    // The first load carries his idle clip and, a moment later, the clip of his most common move. The other four come
    // when the game asks for them (V.loadClips): after the first round, or at once when a show opens.
    V.loadClips = () => names.forEach((n, i) => setTimeout(() => vidLoad(n, src(n)), i * 1500));      // one at a time
    const go = () => { vidLoad('doc-idle', src('doc-idle')); V.rest.then(() => vidLoad('doc-act', src('doc-act'))); };
    if (!disk || window.SO_VID_LOCAL) return go();
    // opened from the disk: WebGL cannot read a file:// video, so the clips come as data URIs (not published)
    const sc = document.createElement('script'); sc.src = '../build/video-local.js';
    sc.onload = () => { if (window.SO_VID_LOCAL) go(); else vidBlocked = true; }; sc.onerror = () => { vidBlocked = true; };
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
    sp.anchor.set(G.feet[0] / G.w, G.feet[1] / G.h);
    const gcv = document.createElement('canvas'); gcv.width = G.w; gcv.height = G.h; const gctx = gcv.getContext('2d');
    const gtex = PIX.Texture.from(gcv), ghost = new PIX.Sprite(gtex); ghost.visible = false; ghost.anchor.copyFrom(sp.anchor); let fadeT = 0;
    const FADE = 160;
    const P = { G, sp, ghost, name: '', vid: null, then: null, fresh: false, shown: false, live: false };
    P.ready = n => !vidBlocked && VIDS[n] && !VIDS[n].failed && VIDS[n].readyState >= 2;
    P.warm = v => { if (P.vid === v) return; try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); } catch (e) { /* it is sent on its first play instead */ } };
    P.play = (n, o = {}) => {
      if (!P.ready(n)) return false;
      const v = VIDS[n];
      if (P.shown) { gctx.clearRect(0, 0, G.w, G.h); gctx.drawImage(cv, 0, 0); gtex.source.update(); fadeT = performance.now(); ghost.visible = true; }
      if (P.vid && P.vid !== v) P.vid.pause();
      P.vid = v; P.name = n; P.then = o.then || null; P.fresh = true;
      try { v.currentTime = 0; } catch (e) { /* not seekable yet */ }
      v.loop = false; v.play().catch(() => {});
      return true;
    };
    P.update = () => {
      if (ghost.visible) {
        const k = (performance.now() - fadeT) / FADE;
        if (k >= 1) ghost.visible = false; else { ghost.scale.copyFrom(sp.scale); ghost.position.copyFrom(sp.position); ghost.alpha = (1 - k) * (1 - k); }
      }
      const v = P.vid; if (!v) return;
      // His clips always play at speed 1, also when the game is sped up: they are 60 pictures a second, one picture
      // for every refresh of a 60 Hz screen (two at 120 Hz, three at 180 Hz). Any other speed would break that.
      if (v.ended || v.currentTime >= VID.clips[P.name].dur - 0.05) { const t = P.then; P.vid = null; if (t) P.play(t, { then: t }); return; }
      if (v.readyState >= 2 && !v.seeking && (P.fresh || !v.paused)) {
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); }
        catch (e) { vidBlocked = true; P.vid = null; P.live = false; sp.visible = false; ghost.visible = false; if (docStill) docStill.visible = true; return; }
        gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); texture.source.update();
        P.fresh = false; P.shown = true;
        if (!P.live) { P.live = true; sp.visible = true; if (docStill) docStill.visible = false; }
      }
    };
    return P;
  }
  const CLIP_OF = { laugh: 'doc-laugh', shock: 'doc-shock', sigh: 'doc-sigh', act: 'doc-act', show: 'doc-show' };
  const PRIO = { 'doc-act': 1, 'doc-sigh': 1, 'doc-laugh': 2, 'doc-shock': 2, 'doc-show': 3 };
  // Doc plays one of his clips (act, laugh, sigh, shock, show) and goes back to idling.
  // A clip in its first 60% is not cut by one of the same weight.
  V.doc = what => {
    const name = CLIP_OF[what];
    if (!docV || !docV.live || !name || !docV.ready(name)) return false;
    const cur = docV.name, v = docV.vid;
    if (cur && cur !== 'doc-idle' && v) { const k = v.currentTime / VID.clips[cur].dur; if ((PRIO[name] || 1) <= (PRIO[cur] || 1) && k < 0.6) return false; }
    if (!docV.play(name, { then: 'doc-idle' })) return false;
    V.sfx({ act: 'docRattle', laugh: 'docLaugh', sigh: 'docSigh', shock: 'docShock', show: 'docBow' }[what]);
    return true;
  };
  function stepDoc() {
    if (!docV) return;
    if (!docV.vid && docV.ready('doc-idle')) docV.play('doc-idle', { then: 'doc-idle' });
    docV.update();
  }

  /* ---------- scene ---------- */
  let shakeK = 0, bgScale = 1, bgN = null, nightK = 0;
  const bulbs = [], glows = [], motes = [];
  V.shake = k => { if (!V.reduced) shakeK = Math.max(shakeK, k); };
  // The place breathes: the bulbs on the strings twinkle, the lanterns flicker, dust drifts by, the view sways a little.
  function stepWorld(now, dt) {
    const t = now / 1000;
    for (const b of bulbs) { const w = 0.5 + 0.5 * Math.sin(t * b.sp + b.ph); b.alpha = 0.1 + (0.42 + 0.3 * nightK) * w; b.scale.set(b.base * (0.8 + 0.4 * w) * (1 + 0.5 * nightK)); }
    for (const g of glows) { const w = 0.5 + 0.5 * Math.sin(t * 7.3 + g.ph) * Math.sin(t * 3.1 + g.ph * 2); g.alpha = 0.3 + 0.22 * w; g.scale.set(g.base * (0.94 + 0.1 * w)); }
    for (const m of motes) {
      m.x += m.vx * dt; m.y += Math.sin(t * m.sp + m.ph) * 0.02 * dt; m.rotation += m.vr * dt;
      if (m.x > T.bg.width / 2 + 80) { m.x = -T.bg.width / 2 - 80; m.y = -rnd(60, 420); }
    }
    bg.x = L.W / 2 + Math.sin(t * 0.11) * 9 * bgScale; bg.scale.set(bgScale * (1.012 + Math.sin(t * 0.07) * 0.006));
    if (shakeK > 0.01) { const a = shakeK * 11 * Math.max(0.5, L.s); app.stage.x = (Math.random() * 2 - 1) * a; app.stage.y = (Math.random() * 2 - 1) * a; shakeK *= Math.pow(0.5, dt / 80); }
    else if (app.stage.x || app.stage.y) { app.stage.x = 0; app.stage.y = 0; }
  }
  function build() {
    bg = spr('bg', 0.5, 1); app.stage.addChild(bg);
    bgN = spr('bgNight', 0.5, 1); bgN.alpha = 0; bg.addChild(bgN);       // the same place at night, for the show
    for (const [x, y, r] of A.bulbs || []) {
      const b = spr('star'); b.blendMode = 'add'; b.x = x - T.bg.width / 2; b.y = y - T.bg.height;
      b.base = Math.max(0.08, Math.min(0.34, r / 48)); b.ph = Math.random() * 6.283; b.sp = rnd(1.4, 3.4); bg.addChild(b); bulbs.push(b);
    }
    for (let i = 0; i < 7; i++) {
      const m = spr('dust'); m.alpha = rnd(0.1, 0.22); m.scale.set(rnd(0.16, 0.4)); m.x = rnd(-T.bg.width / 2, T.bg.width / 2); m.y = -rnd(60, 420);
      m.vx = rnd(0.008, 0.03); m.vr = rnd(-0.0002, 0.0002); m.sp = rnd(0.3, 0.9); m.ph = Math.random() * 6.283; bg.addChild(m); motes.push(m);
    }
    world = new PIX.Container(); app.stage.addChild(world);
    boardBack = new PIX.Graphics().rect(HOLE.x - 30, HOLE.y - 30, HOLE.w + 60, HOLE.h + 60).fill({ color: 0x150a0e });
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) boardBack.roundRect(HOLE.x + c * CW + 4, HOLE.y + r * CH + 4, CW - 8, CH - 8, 10).fill({ color: 0x23121a });
    world.addChild(boardBack);
    const inner = new PIX.Container(); inner.x = HOLE.x; inner.y = HOLE.y; world.addChild(inner);
    frames = new PIX.Container(); board = new PIX.Container(); fxBoard = new PIX.Container(); popC = new PIX.Container();
    inner.addChild(frames, board, fxBoard);
    const mask = new PIX.Graphics().rect(0, 0, HOLE.w, HOLE.h).fill({ color: 0xffffff }); inner.addChild(mask); board.mask = mask;
    wagon = new PIX.Sprite(T.wagon); world.addChild(wagon);
    for (const [x, y] of [[219, 394], [1384, 394]]) {              // the two lanterns' light
      const g = spr('star'); g.blendMode = 'add'; g.x = x; g.y = y; g.base = 1.15; g.ph = Math.random() * 6.283; g.tint = 0xffc070; world.addChild(g); glows.push(g);
    }
    signC = new PIX.Container(); signC.x = SIGN.x; signC.y = SIGN.y; world.addChild(signC);
    popC.x = HOLE.x; popC.y = HOLE.y; world.addChild(popC);
    buildDoc(); app.stage.addChild(docC);
    logo = new PIX.Sprite(T.logo); app.stage.addChild(logo);
    fxTop = new PIX.Container(); app.stage.addChild(fxTop);
    for (let c = 0; c < COLS; c++) cells[c] = new Array(ROWS).fill(null);
  }
  const marks = {};
  const put = (e, x, y, w, h) => { if (e) e.style.cssText = 'position:absolute;pointer-events:none;left:' + x.toFixed(1) + 'px;top:' + y.toFixed(1) + 'px;width:' + w.toFixed(1) + 'px;height:' + h.toFixed(1) + 'px'; };
  // Where everything sits for this window. The bar's strip at the bottom (and its side column) stays free.
  V.layout = () => {
    if (!app) return;
    const W = host.clientWidth, H = host.clientHeight; if (!W || !H) return;
    app.renderer.resize(W, H);
    const css = getComputedStyle(document.documentElement), strip = parseFloat(css.getPropertyValue('--lzb-strip')) || 0, side = parseFloat(css.getPropertyValue('--lzb-side')) || 0;
    const uw = W - side, uh = H - strip, land = uw > uh * 1.12;
    const bs = Math.max(W / T.bg.width, H / T.bg.height) * 1.02; bgScale = bs; bg.scale.set(bs); bg.x = W / 2; bg.y = H + H * 0.012;
    let s, sd;
    if (land) {
      // the board is the hero: it takes most of the height. The wagon's wheels run under the bar, as in the key picture.
      s = Math.min((uh - 20) * 0.775 / HOLE.h, uw * 0.45 / HOLE.w);
      world.x = uw * 0.47 - (HOLE.x + HOLE.w / 2) * s;
      world.y = Math.max(6 - 37 * s, uh * 0.5 - (HOLE.y + HOLE.h / 2) * s);
      sd = s * 0.72;
      docC.x = Math.min(uw - 372 * sd, world.x + WAG.w * s + 10 * s); docC.y = uh - Math.max(8, uh * 0.012);
    } else {
      // a phone held upright: the board takes the width and the wagon's sides run off the screen.
      // Over the wagon: the bonus sign on the left, the logo in the middle, and Doc sitting on the right of the roof.
      s = uw * 0.965 / HOLE.w;
      world.x = uw / 2 - (HOLE.x + HOLE.w / 2) * s;
      world.y = uh - (HOLE.y + HOLE.h + 112) * s;
      const hD = Math.max(60, Math.min(world.y + 112 * s - 6, uw * 0.6));      // Doc's height on the screen
      sd = hD / 1150;
      docC.x = uw - hD * 0.27 - 4; docC.y = world.y + 116 * s;
    }
    // the logo: the top-left corner on a wide window, the top middle on a phone held upright
    if (land) { const k = Math.min(uw * 0.19, uh * 0.42) / T.logo.width; logo.scale.set(k); logo.x = uw * 0.006; logo.y = uh * 0.008; }
    else {
      const signW = Math.min(88, uw * 0.22), left = signW + 4, room = uw - left - 1150 * sd * 0.52 - 6, top = Math.max(40, world.y + 6);
      const k = Math.min(room / T.logo.width, top / T.logo.height); logo.scale.set(k);
      logo.x = left + (room - T.logo.width * k) / 2; logo.y = Math.max(2, (top - T.logo.height * k) / 2);
    }
    world.scale.set(s); docC.scale.set(sd);
    L = { s, sd, land, W, H, uw, uh };
    // where the board and Doc are, as two empty elements over the canvas (the studio's checks measure the page, not the canvas)
    put(marks.board, world.x + HOLE.x * s, world.y + HOLE.y * s, HOLE.w * s, HOLE.h * s);
    if (VID) { const G = VID.group, k = 1150 / (G.box[3] - G.box[1]) * sd; put(marks.doc, docC.x - (G.feet[0] - G.box[0]) * k, docC.y - 1150 * sd, (G.box[2] - G.box[0]) * k, 1150 * sd); }
  };
  /* ---------- the show: night falls, title cards, the big-win celebration ---------- */
  const mix = (a, b, k) => { const c = i => Math.round(((a >> i) & 255) + (((b >> i) & 255) - ((a >> i) & 255)) * k); return (c(16) << 16) | (c(8) << 8) | c(0); };
  V.night = async on => {
    if (nightK === (on ? 1 : 0)) return;
    const o = { k: nightK }, run = tw(o, { k: on ? 1 : 0 }, 900, 'io');
    parts.push({ step() { nightK = o.k; if (bgN) bgN.alpha = o.k; wagon.tint = mix(0xffffff, 0xb9b6ee, o.k); docC.tint = mix(0xffffff, 0xc4c2f2, o.k); return o.k !== (on ? 1 : 0); } });
    await run; nightK = on ? 1 : 0; if (bgN) bgN.alpha = nightK;
  };
  // A row for a card: strings are written in the gold digits, names starting with cap_ are drawn captions.
  V.row = (items, h) => {
    const c = new PIX.Container(); let x = 0;
    for (const it of items) {
      let o;
      if (String(it).startsWith('cap_')) { o = spr(it, 0, 0.5); o.scale.set(h / o.texture.height); o.x = x; x += o.texture.width * o.scale.x; }
      else { o = digits(it, h * 0.9); o.pivot.set(0, -h * 0.45); o.x = x; x += o.textW; }
      c.addChild(o); x += h * 0.28;
    }
    c.pivot.set((x - h * 0.28) / 2, 0); c.rowW = x - h * 0.28;
    return c;
  };
  const dimmer = () => { const g = new PIX.Graphics().rect(-40, -40, L.W + 80, L.H + 80).fill({ color: 0x14060c }); g.alpha = 0; return g; };
  // A title card: a drawn caption (or none) and under it a row of numbers and captions.
  V.card = async (cap, items, ms = 1700) => {
    if (cap && !T[cap]) return;
    const c = new PIX.Container(); fxTop.addChild(c);
    const dim = dimmer(); c.addChild(dim); tw(dim, { alpha: 0.66 }, 220);
    let y = L.uh * 0.45, h = Math.min(L.H * 0.13, L.W * 0.09);
    if (cap) {
      const t = spr(cap), k = Math.min(L.W * 0.78 / t.texture.width, L.H * 0.2 / t.texture.height); t.x = L.W / 2; t.y = L.uh * 0.4; t.scale.set(k * 0.3); c.addChild(t);
      await tw(t, { s: k }, 420, 'back');
      h = Math.min(L.H * 0.1, t.texture.height * k * 0.62); y = t.y + t.texture.height * k * 0.95;
    }
    if (items) {
      const r = V.row(items, h); r.x = L.W / 2; r.y = y;
      if (r.rowW > L.W * 0.9) r.scale.set(L.W * 0.9 / r.rowW);
      const rk = r.scale.x; r.scale.set(rk * 0.4); c.addChild(r); await tw(r, { s: rk }, 300, 'back');
    }
    await pause(V.rush ? ms * 0.3 : ms);
    await tw(c, { alpha: 0 }, 240); c.destroy({ children: true });
  };
  // A tap: what is playing hurries up, and a celebration goes to its end.
  let celebEnd = null;
  V.tap = () => { V.rush = true; if (celebEnd) celebEnd(); };
  V.BIG_MS = [1700, 2600, 3600, 5200];                         // how long each tier counts: the same lengths are baked into the big-win music
  // tier 0-2: the three big wins, 3: the maximum win. Counts the win up under Doc's medallion while coins fly.
  V.celebrate = async (tier, to, fmt, hooks = {}) => {
    const cap = ['cap_good', 'cap_strong', 'cap_miracle', 'cap_max'][tier], dur = V.BIG_MS[tier] * (V.rush ? 0.3 : 1);
    if (!T[cap] || !T.medal) return;
    marks.celeb.classList.add('on');
    const c = new PIX.Container(); fxTop.addChild(c);
    const dim = dimmer(); c.addChild(dim);
    const m = spr('medal'), mk = Math.min(L.uh * 0.5 / m.texture.height, L.W * 0.62 / m.texture.width); m.x = L.W / 2; m.y = L.uh * 0.3; m.scale.set(mk * 0.2); m.rotation = -0.3; c.addChild(m);
    const t = spr(cap), k = Math.min(L.W * 0.8 / t.texture.width, L.uh * 0.15 / t.texture.height); t.x = L.W / 2; t.y = L.uh * 0.64; t.scale.set(k * 0.3); c.addChild(t);
    V.shake(0.7 + tier * 0.2);
    tw(dim, { alpha: 0.7 }, 220); tw(m, { s: mk, rotation: 0 }, 520, 'back'); await tw(t, { s: k }, 420, 'back', 140);
    const o = { v: 0 }, h = L.uh * 0.13; let d = null, last = -1, coinT = 0, live = true;
    const show = v => { if (d) d.destroy({ children: true }); d = digits(fmt(v), h); d.x = L.W / 2; d.y = L.uh * 0.82; if (d.textW > L.W * 0.9) d.scale.set(L.W * 0.9 / d.textW); c.addChild(d); };
    parts.push({ step(dt) {
      if (!live) return false;
      const v = Math.round(o.v); if (v !== last) { last = v; show(v); }
      m.rotation = Math.sin(performance.now() / 260) * 0.035; coinT -= dt;
      if (coinT <= 0) { coinT = 150 - tier * 25; const before = fxTop.children.length; V.coins(2 + tier, null); for (let i = before; i < fxTop.children.length; i++) { fxTop.children[i].x = L.W / 2 + rnd(-0.3, 0.3) * L.W; fxTop.children[i].y = L.uh * 0.34; } }
      return true;
    } });
    let counted = false; celebEnd = () => { if (!counted) { counted = true; killTweens(o); } };
    if (hooks.onCount) hooks.onCount(dur * V.speed);            // the count starts now and takes this long
    await tw(o, { v: to }, dur, 'io'); counted = true; celebEnd = null; show(to);
    if (hooks.onLand) hooks.onLand();
    const dk = d.scale.x; d.scale.set(dk * 1.4); V.shake(0.6 + tier * 0.2); await tw(d, { s: dk }, 300, 'back');
    await pause(V.rush ? 450 : 1300 + tier * 300);
    live = false;
    await tw(c, { alpha: 0 }, 260); c.destroy({ children: true });
    marks.celeb.classList.remove('on');
  };

  V.init = async (el, opts = {}) => {
    host = el;
    await load();
    app = new PIX.Application();
    // gcActive off: Pixi would take a picture off the graphics card after a minute without it (the night scene, the
    // big-win art, an effect not seen yet) and send it again in the middle of the round that needs it: a long frame.
    // Every picture of this game is needed for as long as it runs, and they all fit.
    await app.init({ backgroundAlpha: 0, antialias: true, resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true, preference: 'webgl', gcActive: false, width: el.clientWidth || 800, height: el.clientHeight || 450 });
    el.appendChild(app.canvas); app.canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;touch-action:none';
    for (const n of ['board', 'doc', 'celeb']) { marks[n] = document.createElement('div'); marks[n].className = 'so-mark-' + n; el.appendChild(marks[n]); }
    build(); V.layout(); warm();
    setTimeout(restDone, 1200);
    el.addEventListener('pointerdown', () => { if (V.busy && V.onTap) V.onTap(); });
    let quirk = 0;
    app.ticker.add(tk => {
      const dt = Math.min(50, tk.deltaMS), now = performance.now();
      stepClock(tk.elapsedMS);
      stepTweens(dt); stepParts(dt); stepDoc(); stepWorld(now, dt);
      eachSym(s => symStep(s, now, dt));
      // at rest, one symbol at a time does its small move
      quirk -= dt;
      if (quirk <= 0 && !V.busy) { quirk = rnd(500, 1100); const all = []; eachSym(s => { if (s.rest && !s.act) all.push(s); }); if (all.length) symAct(all[Math.floor(Math.random() * all.length)], 1); }
    });
    new ResizeObserver(() => V.layout()).observe(el);
    V.ready = true;
    if (opts.debug) window.SOV = V;
  };
  V.pause = pause; V.tw = tw; V.digits = digits; V.toTop = toTop; V.signPos = signPos;
  V.cellXY = (c, r) => ({ x: cx(c), y: cy(r) });
  V.CH = CH; V.CW = CW; V.HOLE = HOLE;
  window.SOView = V;
})();
