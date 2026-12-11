/* Six for Gold: the picture. Pixi draws the board, the reels, the symbols, the wire with its birds, the magpie and the
 * celebrations. Nothing here decides a result: game.js tells it what the round's events say.
 * Lidor's rules for motion, all kept in this file:
 *  - every frame animation (symbols, coins) runs at 30 pictures a second and each picture is held a whole number of
 *    screen refreshes (the clock below counts refreshes, not milliseconds);
 *  - an animation that starts always plays to its end, and its end is the picture it started from;
 *  - a symbol that is animating is drawn above the board's mask, so nothing cuts it;
 *  - the magpie's clips are real drawn animation (alpha-packed video at 30 fps), played at speed 1 only. */
(() => {
  'use strict';
  const PIX = window.PIXI, A = window.SFG_ASSETS, VID = window.SFG_VID && window.SFG_VID.group ? window.SFG_VID : null;
  const COLS = 5, ROWS = 4, F = A.frame, HOLE = F.hole, CW = HOLE.w / COLS, CH = HOLE.h / ROWS;
  const WIRE_UP = 268;                                // room above the frame for the wire and its birds (frame units)
  const PAYERS = 'UMPTKOLRD';
  const V = { ready: false, busy: false, speed: 1, sfx() {}, onTap: null, HOLE, CW, CH, COLS, ROWS };
  const T = {}, TB = {}, ANIM = {};
  let app, host, root, bgEl, bgImg, bgVid, bgTint, boardC, cellsS, reelsC, topC, frameS, wireC, magC, logoS, fxC, overC, hudC;
  let L = { W: 800, H: 450, s: 0.3, bx: 0, by: 0, wide: true };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const tierOf = v => (v >= 2500 ? 'g' : v >= 500 ? 's' : 'c');

  /* ---------- loading: plain images, no workers and no blobs (Stake's security policy allows neither) ---------- */
  async function image(src) { const i = new Image(); i.src = src; await i.decode(); return i; }
  const atlas = (a, img, into) => { const base = PIX.Texture.from(img); for (const [n, f] of Object.entries(a.frames)) { into[n] = new PIX.Texture({ source: base.source, frame: new PIX.Rectangle(f.x, f.y, f.w, f.h) }); into[n].meta = f; } };
  const AT = n => A.atlases.find(a => a.file === n);
  async function load() {
    const [sym, blur, caps, frame, cells, logo, rays, still] = await Promise.all(['sym.webp', 'blur.webp', 'caps.webp', 'frame.webp', 'cells.webp', 'logo.webp', 'rays.webp', 'magpie-still.webp'].map(f => image('assets/' + f).catch(() => null)));
    atlas(AT('sym.webp'), sym, T); atlas(AT('blur.webp'), blur, TB); if (caps && AT('caps.webp')) atlas(AT('caps.webp'), caps, T);
    T.frame = PIX.Texture.from(frame); T.cells = PIX.Texture.from(cells); T.logo = PIX.Texture.from(logo);
    if (rays) T.rays = PIX.Texture.from(rays); if (still) T.still = PIX.Texture.from(still);
  }
  // The symbols' win animations: five sheets, fetched in the background after the first picture is up.
  let animAsked = null;
  V.loadAnims = () => {
    if (animAsked) return animAsked;
    const M = window.SFG_ANIM; if (!M) return (animAsked = Promise.resolve());
    animAsked = Promise.all(M.atlases.map(a => image('assets/' + a.file))).then(imgs => {
      const bases = imgs.map(i => PIX.Texture.from(i));
      for (const [n, s] of Object.entries(M.syms)) {
        const frames = s.f.map(([ai, x, y]) => new PIX.Texture({ source: bases[ai].source, frame: new PIX.Rectangle(x, y, s.w, s.h) }));
        ANIM[n] = { frames, order: s.o || frames.map((f, i) => i), w: s.w, h: s.h, box: s.box };
      }
      // every sheet goes to the graphics card now, not in the middle of the first win
      for (const b of bases) { try { app.renderer.texture.initSource(b.source); } catch (e) { /* drawn on first use instead */ } }
    }).catch(() => {});
    return animAsked;
  };

  /* ---------- the clock: frame animations count screen refreshes ---------- */
  let refreshes = 0, hz = 60, hold = 2;                // hold = refreshes per picture at 30 pictures a second
  const hzSeen = [];
  function stepClock(ms) {
    refreshes++;
    if (hzSeen.length < 90) { hzSeen.push(ms); if (hzSeen.length === 90) { const s = [...hzSeen].sort((a, b) => a - b), med = s[45], raw = 1000 / med; hz = [60, 75, 90, 100, 120, 144, 165, 180, 240].reduce((a, b) => (Math.abs(b - raw) < Math.abs(a - raw) ? b : a)); hold = Math.max(1, Math.round(hz / 30)); } }
  }
  const flips = []; let flipId = 0; V.flipLog = []; V.vidLog = []; V.frameLog = [];
  // Plays a list of textures on a sprite, one picture per `hold` refreshes. Resolves when the last picture has had its time.
  function flip(sprite, frames, order, loops = 1) {
    return new Promise(res => {
      let i = 0, left = hold, n = 0; sprite.texture = frames[order[0]];
      const id = ++flipId; if (V.debug) V.flipLog.push({ id, r: refreshes, k: order[0], at: 0 });
      flips.push(() => {
        if (sprite.destroyed) { res(); return false; }
        if (--left > 0) return true;
        left = hold; i++;
        if (i >= order.length) { n++; if (n >= loops) { if (V.debug) V.flipLog.push({ id, r: refreshes, end: true }); res(); return false; } i = 0; }
        sprite.texture = frames[order[i]]; if (V.debug) V.flipLog.push({ id, r: refreshes, k: order[i], at: i }); return true;
      });
    });
  }
  function stepFlips() { for (let k = flips.length - 1; k >= 0; k--) if (!flips[k]()) flips.splice(k, 1); }

  /* ---------- tweens and particles ---------- */
  const EASE = {
    lin: t => t, in: t => t * t, out: t => 1 - Math.pow(1 - t, 3), io: t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    back: t => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
    soft: t => { const c1 = 0.9, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  };
  const tweens = [];
  // tw(object, { x, y, rotation, alpha, s, sx, sy }, ms, ease, delay): resolves when it is done. Follows the round's speed.
  function tw(o, to, ms, ease = 'out', delay = 0) {
    return new Promise(res => {
      const from = {}; let t = -delay * V.speed, started = false; const dur = Math.max(1, ms * V.speed);
      tweens.push(dt => {
        if (o.destroyed) { res(); return false; }
        t += dt; if (t < 0) return true;
        if (!started) { started = true; for (const k of Object.keys(to)) from[k] = k === 's' ? o.scale.x : k === 'sx' ? o.scale.x : k === 'sy' ? o.scale.y : o[k]; }
        const u = Math.min(1, t / dur), e = EASE[ease](u);
        for (const k of Object.keys(to)) { const v = from[k] + (to[k] - from[k]) * e; if (k === 's') o.scale.set(v); else if (k === 'sx') o.scale.x = v; else if (k === 'sy') o.scale.y = v; else o[k] = v; }
        if (u >= 1) { res(); return false; }
        return true;
      });
    });
  }
  const parts = [];
  const stepList = (list, dt) => { for (let k = list.length - 1; k >= 0; k--) if (!list[k](dt)) list.splice(k, 1); };
  const pause = ms => new Promise(res => { let t = 0; const d = ms * V.speed; tweens.push(dt => { t += dt; if (t >= d) { res(); return false; } return true; }); });
  V.tw = tw; V.pause = pause;

  /* ---------- sprites, numerals, text ---------- */
  const spr = (name, ax = 0.5, ay = 0.5) => { const s = new PIX.Sprite(T[name]); s.anchor.set(ax, ay); return s; };
  // A number in the painted gold numerals ("25x", "x5"). Its origin is its middle.
  function digits(text, height) {
    const c = new PIX.Container(), k = height / A.digitHeight; let x = 0; const list = [];
    for (const ch of String(text)) {
      const t = T['d_' + ch]; if (!t) { x += 40 * k; continue; }
      const s = new PIX.Sprite(t); s.anchor.set(0, 1); s.scale.set(k); s.x = x; s.y = (t.meta.dy || 0) * k; x += (t.meta.w - 10) * k; list.push(s); c.addChild(s);
    }
    const w = x + 10 * k; for (const s of list) { s.x -= w / 2; s.y += height / 2; }
    c.textW = w; return c;
  }
  const FONT = '"Caprasimo","Outfit",serif';
  function label(text, size, color = 0xffd45a, strokeW = 0.16) {
    const t = new PIX.Text({ text, style: { fontFamily: FONT, fontSize: size, fill: color, stroke: { color: 0x241006, width: Math.max(2, size * strokeW), join: 'round' }, align: 'center', padding: Math.ceil(size * 0.3) } });
    t.anchor.set(0.5); return t;
  }
  V.digits = digits; V.label = label;

  /* ---------- the reels ---------- */
  const reels = [];
  const fit = name => { const t = T[name], k = name.startsWith('coin') || name === 's_W' || name === 's_N' ? 0.97 : 0.9; return Math.min(k * CW / t.meta.w, k * CH / t.meta.h); };
  function makeSlot() {
    const c = new PIX.Container(); c.sym = new PIX.Sprite(); c.sym.anchor.set(0.5); c.val = new PIX.Container(); c.addChild(c.sym, c.val);
    c.code = ''; c.v = -1; c.blurred = null; return c;
  }
  const texName = (code, v) => (code === 'C' ? 'coin_' + tierOf(v) : 's_' + code);
  function setSlot(slot, code, v, blurred) {
    if (slot.code === code && slot.v === v && slot.blurred === blurred) return;
    slot.code = code; slot.v = v; slot.blurred = blurred;
    const name = texName(code, v), k = fit(name);
    if (blurred) { slot.sym.texture = TB[name]; slot.sym.scale.set(k * 2); slot.sym.alpha = 0.92; }
    else { slot.sym.texture = T[name]; slot.sym.scale.set(k); slot.sym.alpha = 1; }
    slot.val.removeChildren().forEach(d => d.destroy({ children: true }));
    if (code === 'C' && !blurred && v > 0) slot.val.addChild(coinValue(v, T[name].meta.w * k));
    slot.val.visible = true; slot.sym.visible = true; slot.alpha = 1; slot.scale.set(1); slot.dim = false; slot.sym.tint = 0xffffff;
  }
  function coinValue(v, coinW) {
    const d = digits((v / 100) + 'x', CH * 0.34), k = Math.min(1, coinW * 0.66 / d.textW); d.scale.set(k); d.y = CH * 0.015; return d;
  }
  // The symbols a reel shows while it turns: paying symbols only (a special symbol drifting past slowly would look like a
  // near miss). Fixed by the reel and the position, so a symbol does not change while it is in view.
  const filler = (c, i) => { let h = (i * 2654435761 + c * 40503 + 12345) >>> 0; h ^= h >>> 13; h = Math.imul(h, 0x5bd1e995) >>> 0; h ^= h >>> 15; return PAYERS[(h >>> 0) % PAYERS.length]; };   // >>> 0: the xor gives a signed number
  function buildReels() {
    for (let c = 0; c < COLS; c++) {
      const box = new PIX.Container(); box.x = c * CW + CW / 2; reelsC.addChild(box);
      const r = { c, box, pos: 1000 + c * 37, vel: 0, fixed: new Map(), slots: [], state: 'rest', t: 0 };
      for (let k = 0; k < 6; k++) { const s = makeSlot(); s.index = null; box.addChild(s); r.slots.push(s); }
      reels.push(r);
    }
  }
  const symAt = (r, i) => r.fixed.get(i) || { code: filler(r.c, i), v: 0 };
  function drawReel(r) {
    const base = Math.floor(r.pos), fast = Math.abs(r.vel) > 13;
    for (let i = base - 4; i <= base + 1; i++) {
      const slot = r.slots[((i % 6) + 6) % 6], sy = symAt(r, i);
      if (slot.index !== i || slot.blurred !== fast || slot.code !== sy.code || slot.v !== sy.v) { if (!slot.lock) { setSlot(slot, sy.code, sy.v, fast); slot.index = i; } }
      slot.y = (r.pos - i) * CH + CH / 2;
    }
  }
  // the slot object that shows cell (c, row) while the reel is at rest
  const slotOf = (c, row) => { const r = reels[c], i = Math.round(r.pos) - row; return r.slots[((i % 6) + 6) % 6]; };
  const cellXY = (c, row) => ({ x: HOLE.x + c * CW + CW / 2, y: HOLE.y + row * CH + CH / 2 });
  V.cellXY = cellXY; V.slotOf = slotOf;
  // Puts a board on the reels at once (the first screen, a reset, a replay's start).
  V.setBoard = (g, cv = []) => {
    const vals = new Map(cv.map(([cell, v]) => [cell, v]));
    for (const r of reels) {
      r.pos = Math.round(r.pos); r.vel = 0; r.state = 'rest'; r.fixed.clear();
      for (let row = 0; row < ROWS; row++) { const cell = r.c * ROWS + row; r.fixed.set(r.pos - row, { code: g[cell], v: vals.get(cell) || 0 }); }
      for (const s of r.slots) { s.index = null; s.lock = false; }
      drawReel(r);
    }
    clearTop();
  };
  const SPIN_V = 27;                                   // cells a second at full speed
  // Starts every reel turning. Resolves at once; stopReel lands them one by one.
  V.spinStart = () => {
    clearTop();
    for (const r of reels) { r.state = 'up'; r.t = -r.c * 45 * V.speed; for (const s of r.slots) s.lock = false; }
  };
  // Lands one reel on its four symbols. `syms` = [{ code, v }] top to bottom. Resolves when it has settled.
  V.stopReel = (c, syms) => new Promise(res => {
    const r = reels[c], end = Math.ceil(r.pos) + 4;     // four cells of braking
    r.fixed.clear();
    for (let row = 0; row < ROWS; row++) r.fixed.set(end - row, syms[row]);
    const p0 = r.pos, dist = end - p0, v0 = Math.max(r.vel, SPIN_V * 0.9), dur = (3 * 1.9 - 2 * 0.9) * dist / v0 * 1000;    // the brake starts at the reel's own speed
    r.state = 'brake'; r.t = 0;
    r.brake = { p0, dist, dur, done: () => { r.pos = end; r.vel = 0; r.state = 'rest'; drawReel(r); res(); } };
  });
  function stepReels(dt) {
    for (const r of reels) {
      if (r.state === 'rest') continue;
      const before = r.pos;
      if (r.state === 'up') { r.t += dt; if (r.t > 0) { const k = Math.min(1, r.t / (160 * V.speed)); r.vel = SPIN_V * k * k; r.pos += r.vel * dt / 1000; if (k >= 1) r.state = 'turn'; } }
      else if (r.state === 'turn') { r.vel = SPIN_V; r.pos += r.vel * dt / 1000; }
      else if (r.state === 'brake') {
        r.t += dt; const b = r.brake, u = Math.min(1, r.t / b.dur);
        r.pos = b.p0 + b.dist * EASE.soft(u); r.vel = dt > 0 ? (r.pos - before) * 1000 / dt : 0;
        if (u >= 1) { b.done(); continue; }
      }
      drawReel(r);
    }
  }
  V.spinning = () => reels.some(r => r.state !== 'rest');

  /* ---------- symbols that act: drawn above the mask and the frame, so nothing cuts them ---------- */
  const tops = [];                                     // { cell, node } things standing in for a cell's symbol
  function clearTop() { for (const t of tops) { if (t.slot) { t.slot.sym.visible = true; t.slot.val.visible = true; } if (!t.node.destroyed) t.node.destroy({ children: true }); } tops.length = 0; for (const r of reels) for (const s of r.slots) { s.alpha = 1; s.sym.tint = 0xffffff; } }
  // Plays a symbol's own animation once, in place of the still symbol, and puts the still symbol back.
  // The animation's first and last picture are the still symbol, so it starts and ends without a jump.
  async function act(c, row, loops = 1) {
    const slot = slotOf(c, row), code = slot.code, key = code === 'C' ? (tierOf(slot.v) === 's' ? 'coin_s' : 'coin_g') : code, an = ANIM[key];
    const p = cellXY(c, row);
    if (!an || slot.acting) {                          // the sheets are not here yet (or it is already moving): a small hop instead
      if (slot.acting) return;
      slot.acting = true; await tw(slot, { s: 1.14 }, 150, 'out'); await tw(slot, { s: 1 }, 230, 'io'); slot.acting = false; return;
    }
    slot.acting = true;
    const name = texName(code, slot.v), k = fit(name) * T[name].meta.w / an.box[2];     // the animation's still-symbol box lies exactly on the still symbol
    const s = new PIX.Sprite(an.frames[an.order[0]]); s.scale.set(k);
    s.x = p.x - (an.box[0] + an.box[2] / 2) * k; s.y = p.y - (an.box[1] + an.box[3] / 2) * k;
    if (code === 'C' && tierOf(slot.v) === 'c') s.tint = 0xe39a6b;                        // the copper coin: the gold one, tinted
    topC.addChild(s); const rec = { node: s, slot }; tops.push(rec);
    slot.sym.visible = false; slot.val.visible = false;
    await flip(s, an.frames, an.order, loops);
    if (!s.destroyed) { slot.sym.visible = true; slot.val.visible = true; s.destroy(); const i = tops.indexOf(rec); if (i >= 0) tops.splice(i, 1); }
    slot.acting = false;
  }
  V.act = act;
  // the boxes (in window pixels) of the symbols that are acting right now (for the studio's checks)
  V.topBoxes = () => tops.filter(t => !t.node.destroyed).map(t => { const b = t.node.getBounds(); return { x: b.x, y: b.y, w: b.width, h: b.height }; });
  // The cells of a win act together; the others step back. Resolves when every animation has ended.
  V.showWins = async cells => {
    const on = new Set(cells.map(([c, r]) => c * ROWS + r));
    for (let c = 0; c < COLS; c++) for (let r = 0; r < ROWS; r++) if (!on.has(c * ROWS + r)) { const s = slotOf(c, r); s.sym.tint = 0x6f6f96; s.dim = true; }
    await Promise.all(cells.map(([c, r]) => act(c, r)));
  };
  V.undim = () => { for (const r of reels) for (const s of r.slots) { s.sym.tint = 0xffffff; s.dim = false; } };
  // A symbol lands with weight: a short squash and back. Used for coins, the magpie and the nest.
  V.land = (c, row) => { const s = slotOf(c, row); s.scale.set(1.18); return tw(s, { s: 1 }, 260, 'back'); };
  // A cell's symbol is swapped for another (the swooping magpie, the dropped coins) with a pop.
  V.swap = async (c, row, code, v = 0) => {
    const r = reels[c], i = Math.round(r.pos) - row; r.fixed.set(i, { code, v });
    const s = slotOf(c, row); await tw(s, { s: 0.2, alpha: 0 }, 110, 'in'); setSlot(s, code, v, false); s.scale.set(0.3); s.alpha = 1; await tw(s, { s: 1 }, 300, 'back');
  };

  /* ---------- things that fly ---------- */
  // from/to are in board (frame) coordinates
  function fly(node, from, to, ms, o = {}) {
    node.x = from.x; node.y = from.y; fxBoard.addChild(node);
    const lift = o.lift == null ? -Math.max(90, Math.hypot(to.x - from.x, to.y - from.y) * 0.28) : o.lift, mx = (from.x + to.x) / 2, my = Math.min(from.y, to.y) + lift;
    return new Promise(res => {
      let t = 0; const dur = ms * V.speed, s0 = node.scale.x, s1 = o.endScale == null ? s0 : o.endScale;
      parts.push(dt => {
        if (node.destroyed) { res(); return false; }
        t += dt; const u = Math.min(1, t / dur), e = o.ease ? EASE[o.ease](u) : u * u * (3 - 2 * u), a = 1 - e;
        node.x = a * a * from.x + 2 * a * e * mx + e * e * to.x; node.y = a * a * from.y + 2 * a * e * my + e * e * to.y;
        node.scale.set(s0 + (s1 - s0) * e); if (o.spin) node.rotation += o.spin * dt / 1000;
        if (u >= 1) { if (!o.keep) node.destroy({ children: true }); res(); return false; }
        return true;
      });
    });
  }
  let fxBoard;
  // feathers puff out of a point and drift down (the painted feather, turning as it falls)
  V.feathers = (at, n = 9) => {
    for (let i = 0; i < n; i++) {
      const f = spr('feather'); f.scale.set(rnd(0.22, 0.4)); f.rotation = rnd(0, 6.28); f.x = at.x; f.y = at.y; fxBoard.addChild(f);
      const a = rnd(0, 6.28), sp = rnd(160, 420); let vx = Math.cos(a) * sp, vy = Math.sin(a) * sp - 160, t = 0; const life = rnd(900, 1500), rot = rnd(-3, 3), sway = rnd(2, 5), ph = rnd(0, 6);
      parts.push(dt => { if (f.destroyed) return false; const d = dt / 1000; t += dt; vx *= Math.pow(0.12, d); vy = vy * Math.pow(0.2, d) + 190 * d; f.x += (vx + Math.sin(t / 1000 * sway + ph) * 46) * d; f.y += vy * d; f.rotation += rot * d; if (t > life * 0.6) f.alpha = Math.max(0, 1 - (t - life * 0.6) / (life * 0.4)); if (t >= life) { f.destroy(); return false; } return true; });
    }
  };
  // a fountain of turning coins (the real frames of the coin's turn), for collects and big wins
  function coinSprite(scale) {
    const an = ANIM.coin_g, s = an ? new PIX.Sprite(an.frames[0]) : spr('coin_g');
    s.anchor.set(0.5); s.scale.set(scale * (an ? CW * 0.9 / an.box[2] : fit('coin_g')));
    if (an) { let i = Math.floor(rnd(0, an.frames.length)), left = hold; s.texture = an.frames[i]; flips.push(() => { if (s.destroyed) return false; if (--left > 0) return true; left = hold; i = (i + 1) % an.frames.length; s.texture = an.frames[i]; return true; }); }
    return s;
  }
  V.coins = (at, n, into = fxBoard, spread = 1) => {
    for (let i = 0; i < n; i++) {
      const s = coinSprite(rnd(0.3, 0.5)); s.x = at.x; s.y = at.y; into.addChild(s);
      let vx = rnd(-520, 520) * spread, vy = rnd(-1250, -620) * spread, t = -i * 22; const g = 2300, life = rnd(1300, 1900);
      s.visible = false;
      parts.push(dt => { if (s.destroyed) return false; t += dt; if (t < 0) return true; s.visible = true; const d = dt / 1000; vy += g * d; s.x += vx * d; s.y += vy * d; if (t > life - 260) s.alpha = Math.max(0, (life - t) / 260); if (t >= life) { s.destroy(); return false; } return true; });
    }
  };
  // a number that rises from a cell and fades ("+12.50")
  V.popup = (text, at, size = CH * 0.42, color = 0xffe27a) => {
    const t = label(text, size, color); t.x = at.x; t.y = at.y; t.scale.set(0.4); fxBoard.addChild(t);
    return tw(t, { s: 1 }, 220, 'back').then(() => pause(520)).then(() => tw(t, { y: at.y - CH * 0.35, alpha: 0 }, 300, 'in')).then(() => { if (!t.destroyed) t.destroy(); });
  };

  /* ---------- the collect ---------- */
  // The magpie on `cell` takes every coin on the board. Each coin turns once and sends its value to her; the tally over
  // her head climbs, takes the multiplier, and becomes the money that goes to the win.
  V.collect = async (cell, coins, mult, moneyText, hooks = {}) => {
    const c = Math.floor(cell / ROWS), row = cell % ROWS, at = cellXY(c, row), head = { x: at.x, y: at.y - CH * 0.62 };
    act(c, row);                                       // the magpie in the tile turns her head and calls
    let sum = 0, tally = null;
    const show = (txt, size = CH * 0.4) => { if (tally && !tally.destroyed) tally.destroy({ children: true }); tally = digits(txt, size); tally.x = head.x; tally.y = head.y; fxBoard.addChild(tally); tally.scale.set(1.25); tw(tally, { s: 1 }, 160, 'out'); };
    let i = 0;
    for (const [cc, v] of coins) {
      const k = Math.floor(cc / ROWS), r = cc % ROWS, from = cellXY(k, r);
      act(k, r);                                       // the coin turns once on its spot
      const chip = spr('coin_' + tierOf(v)); chip.scale.set(fit('coin_' + tierOf(v)) * 0.5);
      if (hooks.onCoin) hooks.onCoin(i++);
      fly(chip, from, at, 330, { endScale: chip.scale.x * 0.45, spin: 9, ease: 'in' }).then(() => { sum += v; show((sum / 100) + 'x'); });
      await pause(Math.max(70, 150 - coins.length * 6));
    }
    await pause(380);
    if (mult > 1) {
      const m = digits('X' + mult, CH * 0.5); m.x = head.x; m.y = head.y - CH * 0.52; m.scale.set(0.2); fxBoard.addChild(m);
      if (hooks.onMult) hooks.onMult();
      await tw(m, { s: 1.15 }, 240, 'back'); await pause(260);
      await tw(m, { y: head.y, s: 0.5, alpha: 0 }, 200, 'in'); m.destroy({ children: true });
      show(((sum * mult) / 100) + 'x', CH * 0.5); await pause(340);
    }
    if (tally && !tally.destroyed) tally.destroy({ children: true });
    if (hooks.onTotal) hooks.onTotal();
    V.coins(at, Math.min(26, 6 + Math.floor((sum * mult) / 400)), fxBoard, 0.55);
    await V.popup(moneyText, { x: at.x, y: at.y - CH * 0.2 }, CH * 0.46);
  };

  /* ---------- the two random features ---------- */
  // SWOOP: the magpie leans out, feathers fly from her to a cell, and a magpie stands there.
  V.swoop = async cell => {
    const c = Math.floor(cell / ROWS), row = cell % ROWS, to = cellXY(c, row);
    V.mag('act');
    const from = toBoard(magHead());
    const fl = []; for (let i = 0; i < 3; i++) { const f = spr('feather'); f.scale.set(0.5 - i * 0.08); f.rotation = -0.6; fl.push(pause(i * 70).then(() => fly(f, from, to, 430, { spin: -7, endScale: 0.3, ease: 'in' }))); }
    await Promise.all(fl);
    V.feathers(to, 10);
    await V.swap(c, row, 'W');
  };
  // LOOSE CHANGE: the magpie shakes, and coins fall onto the board.
  V.drop = async coins => {
    V.mag('act');
    await pause(260);
    await Promise.all(coins.map(([cell, v], i) => (async () => {
      await pause(i * 110);
      const c = Math.floor(cell / ROWS), row = cell % ROWS, to = cellXY(c, row), chip = spr('coin_' + tierOf(v)); chip.scale.set(fit('coin_' + tierOf(v)));
      await fly(chip, { x: to.x + rnd(-40, 40), y: HOLE.y - CH * 1.2 }, to, 420, { lift: 0, ease: 'in', spin: 0 });
      const r = reels[c], idx = Math.round(r.pos) - row; r.fixed.set(idx, { code: 'C', v });
      const s = slotOf(c, row); setSlot(s, 'C', v, false); s.scale.set(1.25); V.sfx('land_coin'); await tw(s, { s: 1 }, 280, 'back');
    })()));
  };

  /* ---------- the wire: seven rings, the birds that sit in them, the multiplier each step gives ---------- */
  const wire = { rings: [], birds: [], tags: [], n: 0 };
  const STEPS = { 2: 2, 5: 3, 6: 5, 7: 10 };          // birds on the wire -> the collect multiplier (the same table as the math)
  V.multOf = n => (n >= 7 ? 10 : n >= 6 ? 5 : n >= 5 ? 3 : n >= 2 ? 2 : 1);
  function buildWire() {
    wireC = new PIX.Container(); boardC.addChild(wireC);
    const w = spr('wire', 0.5, 1), k = (F.w - 150) / T.wire.meta.w; w.scale.set(k); w.x = F.w / 2; w.y = 62; wireC.addChild(w);
    const span = T.wire.meta.w * k * 0.855, x0 = F.w / 2 - span / 2, lineY = w.y - T.wire.meta.h * k * 0.52;
    for (let i = 0; i < 7; i++) {
      const u = (i + 0.5) / 7, x = x0 + span * u, y = lineY + 30 * (1 - Math.pow(2 * u - 1, 2));     // the wire sags a little in the middle
      const ring = spr('ring', 0.5, 0.86); ring.scale.set(0.74); ring.x = x; ring.y = y + 6; wireC.addChild(ring);
      const lit = spr('ringOn', 0.5, 0.84); lit.scale.set(0.74); lit.x = x; lit.y = y + 6; lit.visible = false; wireC.addChild(lit);
      wire.rings.push({ x, y, ring, lit });
      const m = STEPS[i + 1];
      if (m) { const tag = digits('X' + m, 62); tag.x = x; tag.y = y + 66; tag.alpha = 0.55; wireC.addChild(tag); wire.tags[i] = tag; }
    }
  }
  const birdName = i => (i === 6 ? 'bird4' : i === 5 ? 'bird3' : i === 4 ? 'bird2' : 'bird1');
  function seatBird(i) {
    const r = wire.rings[i], b = spr(birdName(i), 0.36, 0.77); b.scale.set(0.8); b.x = r.x; b.y = r.y - 4; wireC.addChild(b); wire.birds[i] = b;
    r.lit.visible = true; r.ring.visible = false; if (wire.tags[i]) wire.tags[i].alpha = 1;
    return b;
  }
  // sets the wire at once (the start of a bonus that begins with birds, a reset)
  V.setWire = n => {
    for (const b of wire.birds) if (b && !b.destroyed) b.destroy(); wire.birds = [];
    wire.rings.forEach((r, i) => { r.lit.visible = false; r.ring.visible = true; if (wire.tags[i]) wire.tags[i].alpha = 0.5; });
    wire.n = Math.min(7, n); for (let i = 0; i < wire.n; i++) seatBird(i);
  };
  // one more bird: a feather flies from the magpie's tile to the next ring and a bird lands there
  V.perch = async (cell, n) => {
    const i = Math.min(7, n) - 1; if (i < 0 || wire.birds[i]) { wire.n = Math.min(7, n); return; }
    const c = Math.floor(cell / ROWS), row = cell % ROWS, from = cellXY(c, row), r = wire.rings[i];
    const f = spr('feather'); f.scale.set(0.5); f.rotation = -0.5;
    await fly(f, from, { x: r.x, y: r.y - 60 }, 420, { spin: 8, endScale: 0.32 });
    V.feathers({ x: r.x, y: r.y - 60 }, 6);
    const b = seatBird(i); b.scale.set(0.2); b.y = r.y - 60; wire.n = i + 1;
    tw(b, { y: r.y - 4 }, 240, 'out'); await tw(b, { s: 0.8 }, 320, 'back');
  };
  V.ringXY = i => ({ x: wire.rings[i].x, y: wire.rings[i].y });

  /* ---------- the magpie: alpha-packed video clips, one canvas, a short cross-fade between clips ---------- */
  const VIDS = {}; let vidBlocked = !VID, magV = null, magStill = null, magK = 1;
  function buildMag() {
    magC = new PIX.Container(); root.addChild(magC);
    if (!VID) return;
    const G = VID.group;
    if (T.still) { magStill = new PIX.Sprite(T.still); magStill.anchor.set(G.hang[0] / G.w, G.hang[1] / G.h); magStill.scale.set(G.w / T.still.width); magC.addChild(magStill); }
    magV = vidPlayer(); if (magV) { magC.addChild(magV.sp, magV.ghost); vidStart(); }
  }
  function vidLoad(n, src) {
    if (vidBlocked || VIDS[n] || !src) return;
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto';
    v.className = 'sfg-clip';
    v.addEventListener('error', () => { v.failed = true; });
    // when the clip has arrived its decoder is started once and its first picture goes to the graphics card, so the
    // first time she really plays it costs no long frame
    v.addEventListener('loadeddata', () => { if (magV && magV.warm) magV.warm(v); const p = v.play(); if (p && p.then) p.then(() => { if (!magV || magV.vid !== v) { v.pause(); try { v.currentTime = 0; } catch (e) { /* not seekable yet */ } } }).catch(() => {}); }, { once: true });
    v.src = src; document.body.append(v); v.load(); VIDS[n] = v;
  }
  V.loadClips = () => {};
  function vidStart() {
    const names = Object.keys(VID.clips), disk = location.protocol === 'file:';
    const src = n => (disk ? (window.SFG_VID_LOCAL || {})[n] : VID.clips[n].src);
    V.loadClips = () => names.forEach((n, i) => setTimeout(() => vidLoad(n, src(n)), i * 900));      // one at a time
    const go = () => vidLoad('mag-idle', src('mag-idle'));
    if (!disk || window.SFG_VID_LOCAL) return go();
    // opened from the disk: WebGL cannot read a file:// video, so the clips come as data URIs (not published)
    const sc = document.createElement('script'); sc.src = '../build/video-local.js';
    sc.onload = () => { if (window.SFG_VID_LOCAL) go(); else vidBlocked = true; }; sc.onerror = () => { vidBlocked = true; };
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
    const texture = PIX.Texture.from(cv), sp = new PIX.Sprite(texture); sp.visible = false; sp.anchor.set(G.hang[0] / G.w, G.hang[1] / G.h);
    const gcv = document.createElement('canvas'); gcv.width = G.w; gcv.height = G.h; const gctx = gcv.getContext('2d');
    const gtex = PIX.Texture.from(gcv), ghost = new PIX.Sprite(gtex); ghost.visible = false; ghost.anchor.copyFrom(sp.anchor); let fadeT = 0;
    const FADE = 130, P = { sp, ghost, name: '', vid: null, then: null, fresh: false, shown: false, live: false, last: -1 };
    P.ready = n => !vidBlocked && VIDS[n] && !VIDS[n].failed && VIDS[n].readyState >= 2;
    P.warm = v => { if (P.vid === v) return; try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); } catch (e) { /* sent on its first play instead */ } };
    P.play = (n, o = {}) => {
      if (!P.ready(n)) return false;
      const v = VIDS[n];
      // every clip starts and ends on the same picture; the short cross-fade covers the last trace of a seam
      if (P.shown) { gctx.clearRect(0, 0, G.w, G.h); gctx.drawImage(cv, 0, 0); gtex.source.update(); fadeT = performance.now(); ghost.visible = true; }
      if (P.vid && P.vid !== v) P.vid.pause();
      P.vid = v; P.name = n; P.then = o.then || null; P.fresh = true; P.last = -1; P.t0r = null; P.k = -1;
      try { v.currentTime = 0; } catch (e) { /* not seekable yet */ }
      v.loop = !!VID.clips[n].loop; v.playbackRate = 1; v.play().catch(() => {});
      return true;
    };
    P.update = () => {
      if (ghost.visible) { const k = (performance.now() - fadeT) / FADE; if (k >= 1) ghost.visible = false; else { ghost.scale.copyFrom(sp.scale); ghost.alpha = (1 - k) * (1 - k); } }
      const v = P.vid; if (!v) return;
      // Her clips always play at speed 1, also in turbo. The picture on the screen changes on the game's own clock, every
      // `hold` refreshes (30 pictures a second: 2 refreshes at 60 Hz, 6 at 180), and never in between: the video's own
      // timing does not set the pace. The first picture is taken in the middle of the video's first frame, and so every
      // later one too: a little jitter of the video's clock never lands on the edge between two frames.
      const meta = VID.clips[P.name], F30 = 1 / VID.fps;
      // a clip ends when its last picture has had its whole time on the screen (the last picture is her rest pose)
      if (!meta.loop && (v.ended || (P.t0r != null && Math.floor((refreshes - P.t0r) / hold) >= meta.frames))) { const t = P.then; P.vid = null; if (t) P.play(t, { then: t }); return; }
      if (v.readyState < 2 || v.seeking) return;
      let due;
      if (P.t0r == null) { if (v.currentTime < F30 * 0.5 && !v.paused) return; P.t0r = refreshes; due = 0; }
      else due = Math.floor((refreshes - P.t0r) / hold);
      if (due <= P.k && !P.fresh) return;                          // not time for a new picture yet
      try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); }
      catch (e) { vidBlocked = true; P.vid = null; P.live = false; sp.visible = false; ghost.visible = false; if (magStill) magStill.visible = true; return; }
      gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); texture.source.update();
      P.k = due; P.fresh = false; P.shown = true;
      if (V.debug) V.vidLog.push({ r: refreshes, clip: P.name, fi: Math.round(v.currentTime * VID.fps - 0.5), k: due });
      if (!P.live) { P.live = true; sp.visible = true; if (magStill) magStill.visible = false; }
    };
    return P;
  }
  const CLIP_OF = { act: 'mag-act', cheer: 'mag-cheer', peer: 'mag-peer' }, PRIO = { 'mag-act': 1, 'mag-peer': 1, 'mag-cheer': 2 };
  // She plays one of her clips and goes back to idling. A clip is never cut short by one of the same weight: an
  // animation that starts plays to its end.
  V.mag = what => {
    const name = CLIP_OF[what]; if (!magV || !magV.live || !name || !magV.ready(name)) return false;
    const cur = magV.name;
    if (cur && cur !== 'mag-idle' && magV.vid && (PRIO[name] || 1) <= (PRIO[cur] || 1)) return false;
    if (!magV.play(name, { then: 'mag-idle' })) return false;
    V.sfx({ act: 'mag_flap', cheer: 'mag_chatter', peer: 'mag_caw' }[what]);
    return true;
  };
  function stepMag() { if (!magV) return; if (!magV.vid && magV.ready('mag-idle')) magV.play('mag-idle', { then: 'mag-idle' }); magV.update(); }
  // where her head is, in stage pixels (feathers fly from here)
  function magHead() { const G = VID ? VID.group : { box: [0, 0, 100, 100], hang: [0, 50] }; return { x: magC.x + (G.box[0] + (G.box[2] - G.box[0]) * 0.4 - G.hang[0]) * magK, y: magC.y + (G.box[1] + (G.box[3] - G.box[1]) * 0.2 - G.hang[1]) * magK }; }
  const toBoard = p => ({ x: (p.x - boardC.x) / boardC.scale.x, y: (p.y - boardC.y) / boardC.scale.y });

  /* ---------- the background: plain page elements under the canvas (the browser plays the living street itself) ---------- */
  function buildBg() {
    bgEl = document.createElement('div'); bgEl.className = 'sfg-bg';
    bgImg = document.createElement('img'); bgImg.alt = ''; bgImg.className = 'sfg-bg-img'; bgImg.decoding = 'async';
    bgTint = document.createElement('div'); bgTint.className = 'sfg-bg-tint';
    bgEl.append(bgImg, bgTint); host.prepend(bgEl);
  }
  let bgWide = null;
  function layoutBg() {
    const wide = L.W >= L.H, src = 'assets/' + (wide ? 'bg-wide' : 'bg-tall') + '.webp';
    if (!bgImg.src.endsWith(src)) bgImg.src = src;
    if (bgVid) bgVid.hidden = !wide;
    bgWide = wide;
  }
  // The street comes alive: smoke, clouds, lamps, reflections. A 30 fps loop whose last frame leads into its first.
  V.liveBg = () => {
    if (bgVid || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const v = document.createElement('video'); v.className = 'sfg-bg-vid'; v.muted = true; v.defaultMuted = true; v.loop = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto';
    v.addEventListener('canplay', () => { v.classList.add('on'); v.play().catch(() => {}); }, { once: true });
    v.addEventListener('error', () => v.remove());
    v.src = 'video/bg-wide.mp4'; v.hidden = !bgWide; bgVid = v; bgEl.insertBefore(v, bgTint);
  };
  // the mood of the street: '' (night), 'hoard' (the bonus: warm violet) or 'gold' (six for gold: everything turns gold)
  V.mood = m => { bgEl.dataset.mood = m || ''; };

  /* ---------- cards and celebrations ---------- */
  let dimG = null, raysS = null;
  function dimOn(a = 0.62) { if (!dimG) { dimG = new PIX.Graphics().rect(0, 0, 10, 10).fill({ color: 0x0a0718 }); dimG.alpha = 0; overC.addChildAt(dimG, 0); } dimG.width = L.W + 40; dimG.height = L.Hfull + 40; dimG.x = -20; dimG.y = -20; return tw(dimG, { alpha: a }, 220); }
  function dimOff() { return dimG ? tw(dimG, { alpha: 0 }, 240) : Promise.resolve(); }
  function raysOn(x, y, size) { if (!T.rays) return null; const r = new PIX.Sprite(T.rays); r.anchor.set(0.5); r.x = x; r.y = y; r.width = r.height = size; r.alpha = 0; overC.addChild(r); tw(r, { alpha: 0.95 }, 300); parts.push(dt => { if (r.destroyed) return false; r.rotation += dt / 1000 * 0.22; return true; }); return r; }
  const capSpr = (name, width) => { const s = spr(name); s.scale.set(Math.min(width / T[name].meta.w, 1.6)); return s; };
  // A title card: one or two painted captions and an optional line under them. Stays `hold` ms.
  V.card = async (caps, sub, holdMs = 1400) => {
    const c = new PIX.Container(), w = Math.min(L.W * 0.82, 900); c.x = L.W / 2; c.y = L.H * 0.47;
    await dimOn();
    const rays = raysOn(c.x, c.y, Math.min(L.W, L.H) * 1.25);
    overC.addChild(c); let y = 0; const rowsH = [];
    for (const n of caps) { const s = capSpr(n, w * (caps.length > 1 && n !== caps[0] ? 0.62 : 1)); rowsH.push(s.height); c.addChild(s); s.y = y + s.height / 2; y += s.height * 1.08; }
    if (sub) { const t = typeof sub === 'string' ? label(sub, Math.max(18, w * 0.085)) : sub; c.addChild(t); t.y = y + t.height * 0.55; y += t.height * 1.1; }
    for (const ch of c.children) ch.y -= y / 2;
    c.scale.set(0.3); c.alpha = 0; tw(c, { alpha: 1 }, 160); await tw(c, { s: 1 }, 420, 'back');
    await pause(holdMs);
    tw(c, { alpha: 0, s: 1.12 }, 240, 'in'); if (rays) tw(rays, { alpha: 0 }, 240); await dimOff();
    c.destroy({ children: true }); if (rays) rays.destroy();
  };
  // A short painted call over the board when a feature happens (SWOOP!, LOOSE CHANGE!, COLLECT!, +1 SPIN). It does not
  // hold the round up: the feature plays under it.
  V.callout = async (cap, yShare = 0.2) => {
    if (!T[cap]) return;
    const s = capSpr(cap, Math.min(L.W * 0.46, 520)), k = s.scale.x;
    s.x = L.W / 2; s.y = L.by + (HOLE.y + HOLE.h * yShare) * L.s; s.scale.set(k * 0.3); s.alpha = 0; overC.addChild(s);
    tw(s, { alpha: 1 }, 110); await tw(s, { s: k }, 280, 'back'); await pause(620);
    await tw(s, { alpha: 0, y: s.y - 24 }, 220, 'in'); s.destroy();
  };
  // A level of the wire is reached: its caption and its multiplier, short, over the board.
  V.levelUp = async (cap, mult) => {
    const c = new PIX.Container(), w = Math.min(L.W * 0.8, 820); c.x = L.W / 2; c.y = L.by + (HOLE.y + HOLE.h * 0.5) * L.s;
    const rays = raysOn(c.x, c.y, Math.min(L.W, L.H) * 1.1); overC.addChild(c);
    const s = capSpr(cap, w), m = digits('X' + mult, s.height * 1.05); c.addChild(s, m); s.y = -s.height * 0.45; m.y = s.height * 0.75;
    c.scale.set(0.3); c.alpha = 0; tw(c, { alpha: 1 }, 140); await tw(c, { s: 1 }, 380, 'back'); await pause(900);
    tw(c, { alpha: 0, y: c.y - 30 }, 260, 'in'); if (rays) await tw(rays, { alpha: 0 }, 260); c.destroy({ children: true }); if (rays) rays.destroy();
  };
  // The big win: the tier's caption, the count, a fountain of coins. A tap takes the count to its end.
  V.celebrate = async (tier, amount, fmt, hooks = {}) => {
    const cap = ['cap_nice', 'cap_big', 'cap_grandhaul', 'cap_max'][tier], c = new PIX.Container(), w = Math.min(L.W * 0.86, 940);
    c.x = L.W / 2; c.y = L.H * 0.46; marks.celeb.classList.add('on');
    await dimOn(0.7);
    const rays = raysOn(c.x, c.y, Math.min(L.W, L.H) * 1.5); overC.addChild(c);
    const s = capSpr(cap, w), num = label(fmt(0), Math.max(26, Math.min(w * 0.17, L.H * 0.17))); c.addChild(s, num);
    s.y = -s.height * 0.62; num.y = s.height * 0.45;
    c.scale.set(0.3); c.alpha = 0; tw(c, { alpha: 1 }, 160); V.mag('cheer');
    await tw(c, { s: 1 }, 460, 'back');
    const ms = [2200, 3000, 3800, 4400][tier]; let skipped = false, t = 0; const skip = () => { skipped = true; };
    V.onSkip = skip; if (hooks.onCount) hooks.onCount(ms);
    const spout = { x: c.x, y: L.Hfull + 30 }; let nextCoins = 0;
    await new Promise(res => parts.push(dt => {
      t += dt; const u = skipped ? 1 : Math.min(1, t / (ms * V.speed)), e = 1 - Math.pow(1 - u, 2.2);
      num.text = fmt(Math.round(amount * e));
      if (t >= nextCoins && !skipped) { nextCoins = t + 170; V.coins(spout, 5 + tier * 2, overC, 1.25 + L.Hfull / 1100); }
      if (u >= 1) { res(); return false; } return true;
    }));
    V.onSkip = null; num.text = fmt(amount); if (hooks.onLand) hooks.onLand();
    num.scale.set(1.18); tw(num, { s: 1 }, 320, 'back'); V.coins(spout, 26 + tier * 10, overC, 1.3 + L.Hfull / 1100);
    await pause(1500);
    tw(c, { alpha: 0, s: 1.1 }, 260, 'in'); if (rays) tw(rays, { alpha: 0 }, 260); await dimOff();
    c.destroy({ children: true }); if (rays) rays.destroy(); marks.celeb.classList.remove('on');
  };

  /* ---------- the bonus's small display: free spins left and the multiplier (wide windows; the bar shows them too) ---------- */
  let hud = null;
  V.hud = o => {
    if (hud) { hud.destroy({ children: true }); hud = null; }
    if (!o) return;
    hud = new PIX.Container(); hudC.addChild(hud);
    const cap = capSpr('cap_free', 250), n = digits(String(o.left), 96); hud.addChild(cap, n); cap.y = -70; n.y = 30;
    if (o.mult > 1) { const m = digits('X' + o.mult, 70); hud.addChild(m); m.y = 132; }
    placeHud();
  };
  function placeHud() { if (!hud) return; hud.visible = L.wide && L.sideW > 150; const k = Math.min(1, L.sideW / 300, L.H / 620); hud.scale.set(k); hud.x = L.sideW / 2; hud.y = L.H * 0.74; }

  /* ---------- layout ---------- */
  const marks = {};
  V.reserve = { strip: 0, side: 0, over: 0 };
  V.layout = () => {
    if (!app) return;
    const W = host.clientWidth || 800, Hfull = host.clientHeight || 450, strip = V.reserve.strip || 0, H = Math.max(120, Hfull - strip);
    app.renderer.resize(W, Hfull);
    const FH = F.h + WIRE_UP, wide = W / H >= 1.12;
    let s, bx, by, sideW;
    if (wide) {
      s = Math.min(H * 0.985 / FH, W * 0.6 / F.w);
      bx = (W - F.w * s) / 2; by = (H - FH * s) / 2 + WIRE_UP * s; sideW = bx;
    } else {
      s = Math.min(W * 0.995 / F.w, H * 0.62 / FH);
      bx = (W - F.w * s) / 2; const top = Math.min(H * 0.25, 210); by = top + WIRE_UP * s + Math.max(0, (H - top - FH * s) * 0.3); sideW = 0;
    }
    L = { W, H, Hfull, s, bx, by, wide, sideW, strip };
    boardC.scale.set(s); boardC.x = bx; boardC.y = by;
    // the logo
    const lw = T.logo.width, lh = T.logo.height;
    if (wide) { const k = Math.min(sideW * 0.94 / lw, H * 0.4 / lh); logoS.scale.set(k); logoS.x = sideW / 2; logoS.y = Math.max(lh * k / 2 + 4, H * 0.03 + lh * k / 2); logoS.visible = sideW > 70; }
    else { const top = by - WIRE_UP * s, k = Math.min(W * 0.46 / lw, (top - 6) / lh); logoS.scale.set(k); logoS.x = W * 0.27; logoS.y = Math.max(lh * k / 2 + 2, top / 2); logoS.visible = top > 44; }
    // the magpie hangs from her bracket: at the right of the frame on a wide window, top right on an upright phone.
    // Her whole frame (with the wings spread) must stay inside the window, so she is never cut by its edge.
    if (VID) {
      const G = VID.group, restH = G.box[3] - G.box[1], right = G.w - G.hang[0], up = G.hang[1], down = G.h - G.hang[1];
      let k, hx, hy;
      if (wide) {
        const room = W - (bx + F.w * s) - (V.reserve.side || 0) * 0;                        // the space to the right of the frame
        k = Math.min(H * 0.44 / restH, (room - 4) / right, H * 0.5 / up);
        hx = bx + F.w * s - 6 * s; hy = by + F.h * s * 0.34;
        hy = Math.max(up * k + 2, Math.min(hy, H - down * k - (V.reserve.over || 0)));
      } else {
        const top = by - WIRE_UP * s; k = Math.min((top - 4) / (up + down) * 1.0, W * 0.5 / right, 0.9);
        hx = W - right * k - 2; hy = Math.max(up * k + 2, top - down * k);
      }
      magK = Math.max(0.05, k); magC.scale.set(magK); magC.x = hx; magC.y = hy; magC.visible = k > 0.09;
    }
    placeHud(); layoutBg();
    // empty markers over the canvas: where the board, the magpie and a celebration are (for the studio's checks)
    const put = (m, x, y, w, h) => { m.style.cssText = `left:${x}px;top:${y}px;width:${Math.max(0, w)}px;height:${Math.max(0, h)}px`; };
    put(marks.board, bx + HOLE.x * s, by + HOLE.y * s, HOLE.w * s, HOLE.h * s);
    if (VID) { const G = VID.group; put(marks.mag, magC.x + (G.box[0] - G.hang[0]) * magK, magC.y + (G.box[1] - G.hang[1]) * magK, (G.box[2] - G.box[0]) * magK, (G.box[3] - G.box[1]) * magK); }
    if (V.onLayout) V.onLayout(L);
  };
  V.L = () => L;

  /* ---------- build and run ---------- */
  function build() {
    root = new PIX.Container(); app.stage.addChild(root);
    boardC = new PIX.Container(); root.addChild(boardC);
    cellsS = new PIX.Sprite(T.cells); cellsS.x = HOLE.x - 8; cellsS.y = HOLE.y - 8; cellsS.width = HOLE.w + 16; cellsS.height = HOLE.h + 16; boardC.addChild(cellsS);
    reelsC = new PIX.Container(); reelsC.x = HOLE.x; reelsC.y = HOLE.y; boardC.addChild(reelsC);
    const mask = new PIX.Graphics().rect(0, 0, HOLE.w, HOLE.h).fill({ color: 0xffffff }); mask.x = HOLE.x; mask.y = HOLE.y; boardC.addChild(mask); reelsC.mask = mask;   // the mask is a sibling of the reels, not their child
    buildReels();
    frameS = new PIX.Sprite(T.frame); boardC.addChild(frameS);
    buildWire();
    topC = new PIX.Container(); boardC.addChild(topC);
    fxBoard = new PIX.Container(); boardC.addChild(fxBoard);
    logoS = new PIX.Sprite(T.logo); logoS.anchor.set(0.5); root.addChild(logoS);
    hudC = new PIX.Container(); root.addChild(hudC);
    buildMag();
    fxC = new PIX.Container(); root.addChild(fxC);
    overC = new PIX.Container(); root.addChild(overC);
  }
  V.init = async (el, opts = {}) => {
    host = el;
    await load();
    try { await document.fonts.load('40px "Caprasimo"'); } catch (e) { /* the fallback font draws the numbers */ }
    app = new PIX.Application();
    // gcActive off: every picture of this game is needed for as long as it runs, and taking one off the graphics card
    // only to send it back in the middle of a round would cost a long frame
    await app.init({ backgroundAlpha: 0, antialias: true, resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true, preference: 'webgl', gcActive: false, width: el.clientWidth || 800, height: el.clientHeight || 450 });
    buildBg();
    el.appendChild(app.canvas); app.canvas.className = 'sfg-canvas';
    for (const n of ['board', 'mag', 'celeb']) { marks[n] = document.createElement('div'); marks[n].className = 'sfg-mark sfg-mark-' + n; el.appendChild(marks[n]); }
    build(); V.layout();
    { const ts = app.renderer.texture, seen = new Set(); if (ts && ts.initSource) for (const t of [...Object.values(T), ...Object.values(TB)]) { const so = t && t.source; if (!so || seen.has(so)) continue; seen.add(so); try { ts.initSource(so); } catch (e) { /* sent on first draw instead */ } } }
    el.addEventListener('pointerdown', () => { if (V.onSkip) V.onSkip(); else if (V.busy && V.onTap) V.onTap(); });
    app.ticker.add(tk => {
      const dt = Math.min(50, tk.deltaMS);
      stepClock(tk.deltaMS); if (V.debug) V.frameLog.push(tk.deltaMS); stepFlips(); stepList(tweens, dt); stepList(parts, dt); stepReels(dt); stepMag();
    });
    new ResizeObserver(() => V.layout()).observe(el);
    document.addEventListener('visibilitychange', () => { if (bgVid) { if (document.hidden) bgVid.pause(); else bgVid.play().catch(() => {}); } });
    V.ready = true; V.debug = !!opts.debug;
    if (opts.debug) { window.SFGV = V; V.state = () => ({ hz, hold, refreshes, clips: Object.keys(VIDS).map(n => n + ':' + (VIDS[n].readyState || 0)), mag: magV ? magV.name : null }); }
  };
  V.hz = () => ({ hz, hold });
  window.SFGView = V;
})();
