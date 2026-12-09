/* HODL · the two wheels of fortune: FIRST FROST (a rule for this HODL) and WOODPECKER (a prize).
 * Kept out of game.js on purpose: game.js calls in at a few hook points (see docs/גלגל-מזל.md, "נקודות חיבור").
 *
 * Nothing here is drawn in code. Every piece is a painted picture from wheel-assets/ (cut by tools/cut-wheel.mjs):
 * the stump, 100 panels in a ring, 100 pegs, an icon or a number in the game's painted digits on every slice, the pointer,
 * the woodpecker, the titles and the captions. The code only places, turns and moves pictures.
 *
 * The wheel is far bigger than the screen: its centre sits below the stage, so the player sees the top of the stump
 * rising over the board, 6 to 10 big slices at a time, never 100 tiny ones.
 *
 * The slice order is fixed and must match math/game.mjs (FROST_WHEEL, STRONG_WHEEL, WOOD_WHEEL): a book stores only the
 * slice index. `HODLWheel.check(wheels)` compares them (tools can call it with the math module's arrays).
 *
 *   HODLWheel.mount(root)                  once, with the game's .hx element
 *   await HODLWheel.frost(e, ctx, o)        e = the book's {type:'frost', slice, rule, ...}; o.strong for the frost mode
 *   await HODLWheel.woodpecker(e, ctx, o)   e = the book's {type:'woodpecker', slice, prize, win, ...}
 *   HODLWheel.clear()                       the round was reset or skipped: the wheel goes at once
 *   HODLWheel.ruleIcon(rule)                the painted icon of a FIRST FROST rule (for a reminder beside the board)
 *   o = { sound: { rise, tick(k), peck, stop, land(big) }, reduced }   every field optional
 */
(function () {
  'use strict';
  const PIC = n => 'wheel-assets/' + n + '.webp';
  // the rim tiles' box in stump radii, from the centre, straight up (node tools/build-wheel-rim.mjs)
  const RIM = {"wood":{"n":24,"x":-0.13396,"y":-0.9934,"w":0.26792,"h":0.15117},"frost":{"n":24,"x":-0.13416,"y":-0.9949,"w":0.26833,"h":0.2468}};
  const GAME = n => 'assets/' + n + '.webp';                  // the game's own pictures: digits (dg-*, dw-*), t-hodl, bull-run

  // ---- the slice order: a copy of math/game.mjs `spread()` and its three wheels ----
  const spread = parts => parts.flatMap(([id, n]) => Array.from({ length: n }, (_, k) => [(k + 0.5) / n, id]))
    .sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1)).map(x => x[1]);
  const WHEELS = {
    frost: spread([['shroom1', 24], ['sprout', 18], ['moon5', 12], ['sun', 12], ['fat', 9], ['bag3', 9], ['moon10', 5], ['shroom2', 4], ['snow1', 4], ['bag5', 2], ['snow2', 1]]),
    strong: spread([['snow1', 30], ['sun', 25], ['fat', 15], ['moon10', 15], ['sprout', 10], ['snow2', 5]]),
    wood: spread([['x2', 30], ['x3', 20], ['x5', 14], ['x10', 10], ['hodl', 9], ['x25', 6], ['rush', 4], ['x50', 3], ['x100', 2], ['x250', 1], ['x1000', 1]]),
  };
  const N = 100, STEP = 360 / N;
  // the panel of each slice: plain wood for the common ones, then amber, ice and gold
  const TIER = {
    shroom1: 'wood', sprout: 'wood', bag3: 'wood', moon5: 'amber', sun: 'amber', fat: 'amber',
    snow1: 'ice', shroom2: 'ice', moon10: 'gold', bag5: 'gold', snow2: 'gold',
    x2: 'wood', x3: 'wood', x5: 'amber', x10: 'amber', x25: 'ice', hodl: 'ice', rush: 'ice', x50: 'gold', x100: 'gold', x250: 'gold', x1000: 'gold',
  };
  const PRIZE_ICON = { hodl: 'p-hodl', rush: 'p-rush', x1000: 'p-king' };
  const GLYPH = { '.': 'dot', ',': 'comma', '+': 'plus', x: 'x' };

  let root = null, box = null, ro = null, live = null, gen = 0;
  const now = () => performance.now();
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function el(tag, cls, src) {
    const e = document.createElement(tag); if (cls) e.className = cls;
    if (tag === 'img') { e.alt = ''; e.draggable = false; e.decoding = 'async'; if (src) e.src = src; }
    return e;
  }
  // a number as a row of the game's digit pictures
  function digits(text, set) {
    const row = el('span', 'hw-dg');
    for (const ch of String(text)) {
      const i = el('img', ch === '.' || ch === ',' ? 'sm' : ch === 'x' ? 'xx' : '', GAME((set || 'dg') + '-' + (GLYPH[ch] || ch)));
      row.append(i);
    }
    row.setAttribute('aria-label', text);
    return row;
  }
  function kick(e, cls) { e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls); }

  function mount(r) {
    root = r;
    // the pictures load in the background, a little after the game itself
    setTimeout(() => {
      for (const n of ['stump', 'stump-frost', 'panel-wood', 'panel-amber', 'panel-ice', 'panel-gold', 'peg', 'ptr-ice', 'ptr-acorn', 'wp-perch', 'wp-peck', 'wp-cheer', 't-frost', 't-woodpecker'])
        { const i = new Image(); i.src = PIC(n); }
    }, 2500);
  }

  /* ---------- building one wheel ---------- */
  function build(kind) {
    const order = WHEELS[kind], wood = kind === 'wood';
    const o = el('div', 'hw hw-' + (wood ? 'wood' : 'frost'));
    o.setAttribute('aria-hidden', 'true');
    const wheel = el('div', 'hw-wheel'), disc = el('div', 'hw-disc');
    disc.append(el('img', 'hw-stump', PIC(wood ? 'stump' : 'stump-frost')));
    // the bark rim is its own ring of pictures, drawn 1:1 like the panels (tools/build-wheel-rim.mjs prints RIM)
    const rk = wood ? 'wood' : 'frost', rb = RIM[rk];
    for (let i = 0; i < rb.n; i++) {
      const t = el('div', 'hw-s hw-rim'); t.style.transform = `rotate(${(i * 360 / rb.n).toFixed(3)}deg)`;
      const im = el('img', '', PIC('rim-' + rk + '-' + i)); t.append(im); disc.append(t);
    }
    const slices = order.map((id, i) => {
      const s = el('div', 'hw-s t-' + TIER[id]); s.style.transform = `rotate(${(i * STEP).toFixed(2)}deg)`;
      s.append(el('img', 'hw-panel', PIC('panel-' + TIER[id])));
      let mark;
      if (!wood) mark = el('img', 'hw-ic', PIC('r-' + id));
      else if (PRIZE_ICON[id]) mark = el('img', 'hw-ic', PIC(PRIZE_ICON[id]));
      else {
        const t = id.slice(1) + 'x';
        mark = el('div', 'hw-num'); mark.style.setProperty('--n', String(t.length));
        mark.append(digits(t, TIER[id] === 'ice' || TIER[id] === 'gold' ? 'dw' : 'dg'));
      }
      s.append(mark);
      const peg = el('img', 'hw-peg', PIC('peg')); s.append(peg);   // the peg on the leading edge of this slice
      disc.append(s);
      return { s, mark };
    });
    wheel.append(disc);
    const ptr = el('img', 'hw-ptr', PIC(wood ? 'ptr-acorn' : 'ptr-ice'));
    const bird = wood ? el('img', 'hw-bird', PIC('wp-perch')) : null;
    const title = el('img', 'hw-title', PIC(wood ? 't-woodpecker' : 't-frost'));
    const cap = el('div', 'hw-cap');
    const fx = el('div', 'hw-fx');
    o.append(wheel, ptr); if (bird) o.append(bird); o.append(title, cap, fx);
    return { o, wheel, disc, slices, ptr, bird, title, cap, fx, wood, order, rot: 0, g: {} };
  }

  /* The ring (Lidor, 2026-12-04: "קצת מכוערים"): 100 painted panels (wheel-assets/panel-*.webp, 217 x 520) stand side by
   * side inside the bark rim of the stump, their snow caps touching. The body of a panel starts 15% down the picture
   * (above it is the snow) and is 94.5% of the picture's width there; it narrows faster than a slice of 100 does, so a
   * thin V of bark shows between two panels, and the brass peg stands in it. Slices are big: 6 to 10 on screen. */
  const PANEL = { aspect: 520 / 217, body: 0.154, bodyW: 0.945, stretch: 1.1 };
  const RING = 0.93;                                           // where the bodies of the panels begin (fraction of R)
  function layout(w) {
    if (!w || !root) return;
    const W = root.clientWidth, H = root.clientHeight; if (W < 20 || H < 20) return;
    const tall = W / H < 1.1;
    const arc = r => 2 * Math.PI * r / N;                      // width of one slice at radius r (fraction of R), per unit R
    const pw = arc(RING) / PANEL.bodyW, ph = pw * PANEL.aspect * PANEL.stretch;   // per unit R
    const pTop = RING + PANEL.body * ph, pBot = pTop - ph, mid = (RING + pBot) / 2;
    const s = clamp(Math.min(W, H * 1.6) / 7.5, 46, 130);     // slice width at the middle of the panels, px
    const R = s / arc(mid);                                    // radius of the stump
    const top = H * (tall ? 0.38 : 0.34);                      // the rim's highest point
    const cx = W / 2, cy = top + R;
    w.g = { W, H, s, R, cx, cy, top };
    const st = w.wheel.style;
    st.left = (cx - R).toFixed(1) + 'px'; st.top = (cy - R).toFixed(1) + 'px'; st.width = st.height = (2 * R).toFixed(1) + 'px';
    const v = (k, x) => w.o.style.setProperty(k, x.toFixed(1) + 'px');
    const rb = RIM[w.wood ? 'wood' : 'frost']; v('--rx', rb.x * R); v('--ry', rb.y * R); v('--rw', rb.w * R); v('--rh', rb.h * R);
    v('--pw', pw * R); v('--ph', ph * R); v('--py', -pTop * R);
    v('--rimgap', (1 - pTop) * R);                             // from the rim down to the panels' tops (HODL hides the rim: game.css)
    v('--ic', s * 0.82); v('--ic-y', -(mid + 0.004) * R);
    v('--num-h', s * 0.42); v('--num-y', -(mid + 0.004) * R); v('--num-w', s * 0.8);
    const pegH = s * 0.5; v('--peg-w', pegH / 2.6); v('--peg-h', pegH); v('--peg-y', -(RING + 0.012) * R);
    // the title sits over the ring, the pointer hangs on the rim under it, the woodpecker stands on the rim beside the title
    const th = Math.max(24, top - s * 0.5 - H * 0.03), tw = Math.min(W * (tall ? 0.9 : 0.6), th * 3.6), ts = w.title.style;
    ts.width = tw.toFixed(1) + 'px'; ts.left = ((W - tw) / 2).toFixed(1) + 'px'; ts.top = (H * 0.03 + (th - tw / 3.6) / 2).toFixed(1) + 'px';
    const ptw = w.wood ? s * 0.62 : s * 1.35, ps = w.ptr.style;
    ps.width = ptw.toFixed(1) + 'px'; ps.left = (cx - ptw / 2).toFixed(1) + 'px'; ps.top = (top - s * (w.wood ? 0.3 : 0.38)).toFixed(1) + 'px';
    if (w.bird) {
      const bh = s * 1.7, bw = bh * 0.62, dx = Math.min(tw / 2 + s * 0.15, W / 2 - bw * 0.9), rim = cy - Math.sqrt(Math.max(0, R * R - dx * dx));
      w.g.peck = { x: cx + dx + bw * 0.05, y: rim };
      const bs = w.bird.style; bs.height = bh.toFixed(1) + 'px'; bs.left = (cx + dx - bw * 0.2).toFixed(1) + 'px'; bs.top = (rim - bh * 0.88).toFixed(1) + 'px';
    }
    const cs = w.cap.style; cs.left = '0px'; cs.width = W + 'px'; cs.top = (H * 0.02).toFixed(1) + 'px'; cs.height = Math.max(40, top - s * 0.45 - H * 0.02).toFixed(1) + 'px';
  }

  /* ---------- painted effects (one picture swelling, flying and fading) ---------- */
  function sprite(w, name, x, y, o = {}) {
    if (live && live.reduced) return;
    const im = el('img', 'hw-sp', PIC(name)); im.style.width = (o.size || w.g.s * 1.4).toFixed(1) + 'px';
    w.fx.append(im);
    const a = (o.dir ?? Math.random() * 6.283), d = (o.dist ?? w.g.s * 1.6) * (0.5 + Math.random() * 0.5), r0 = Math.random() * 360, r1 = r0 + (Math.random() - 0.5) * 240;
    const T = (px, py, r, sc) => `translate(${px.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-50%) rotate(${r.toFixed(0)}deg) scale(${sc})`;
    const an = im.animate([
      { transform: T(x, y, r0, 0.3), opacity: 0 },
      { transform: T(x + Math.cos(a) * d * 0.5, y + Math.sin(a) * d * 0.5, (r0 + r1) / 2, 1), opacity: 1, offset: 0.3 },
      { transform: T(x + Math.cos(a) * d, y + Math.sin(a) * d + (o.fall ?? 0), r1, 0.8), opacity: 0 }],
    { duration: (o.life || 700) * (0.8 + Math.random() * 0.4) * live.spd, easing: 'cubic-bezier(.25,.6,.45,1)', fill: 'both' });
    an.onfinish = an.oncancel = () => im.remove();
  }
  const burst = (w, names, n, x, y, o) => { for (let i = 0; i < n; i++) sprite(w, names[i % names.length], x, y, o); };

  /* ---------- the spin ---------- */
  // the turn that brings `slice` under the pointer, a few full turns on, landing somewhere inside the slice
  function target(w, slice, turns) {
    const jitter = (Math.random() - 0.5) * STEP * 0.6;
    const delta = (((-slice * STEP + jitter - w.rot) % 360) + 720) % 360;
    return w.rot + turns * 360 + delta;
  }
  function setRot(w, deg) {
    w.rot = deg; w.disc.style.transform = `rotate(${deg.toFixed(3)}deg)`;
    const k = Math.floor((deg - STEP / 2) / STEP);            // a peg passes the pointer each time this changes
    if (w.peg !== undefined && k !== w.peg) {
      const t = now();
      if (t - (w.lastTick || 0) > 45) { w.lastTick = t; kick(w.ptr, 'flick'); if (live.sound.tick) live.sound.tick(k); }
    }
    w.peg = k;
  }
  function spin(w, to, ms) {
    return new Promise(res => {
      const from = w.rot, over = STEP * 0.28, t0 = now(), dur = Math.max(1, ms * live.spd), g = gen;
      if (live.reduced || dur < 60) { setRot(w, to); res(); return; }
      const step = () => {
        if (g !== gen) { res(); return; }
        const p = clamp((now() - t0) / dur, 0, 1);
        // a long glide past the slice by a hair, then the peg pushes it back (the last 9%)
        let a;
        if (p < 0.91) { const q = p / 0.91; a = from + (to + over - from) * (1 - Math.pow(1 - q, 3.6)); }
        else { const q = (p - 0.91) / 0.09; a = to + over * (1 - q * q * (3 - 2 * q)); }
        setRot(w, a);
        if (p < 1) requestAnimationFrame(step); else { setRot(w, to); res(); }
      };
      requestAnimationFrame(step);
    });
  }
  async function rise(w, ctx) {
    root.append(w.o); root.classList.add('hw-on');
    layout(w); setRot(w, w.rot);
    if ('ResizeObserver' in window) { ro = new ResizeObserver(() => layout(w)); ro.observe(root); }
    if (live.sound.rise) live.sound.rise();
    kick(w.o, 'in');
    await ctx.sleep(720);
  }
  async function sink(w, ctx) {
    w.o.classList.add('out'); root.classList.remove('hw-on');
    await ctx.sleep(420);
    drop(w);
  }
  function drop(w) {
    if (ro) { ro.disconnect(); ro = null; }
    if (w && w.o.parentNode) w.o.remove();
    if (root) root.classList.remove('hw-on');
    if (box === w) box = null;
  }
  function start(ctx, o) {
    gen++;
    if (box) drop(box);
    live = { sound: (o && o.sound) || {}, reduced: !!(o && o.reduced) || matchMedia('(prefers-reduced-motion: reduce)').matches, spd: ctx.speed ? ctx.speed() : 1 };
    return gen;
  }
  const quick = () => live.reduced || live.spd < 0.12;

  /* ---------- FIRST FROST: a rule for this HODL ---------- */
  async function frost(e, ctx, o) {
    const g = start(ctx, o), kind = o && o.strong ? 'strong' : 'frost';
    if (!root) return;
    // a book from other math: never stop the round over it, just say so (the rule itself is still applied by game.js)
    if (WHEELS[kind][e.slice] !== e.rule) { console.error('FIRST FROST: slice ' + e.slice + ' is not ' + e.rule); return; }
    const w = box = build(kind);
    w.rot = Math.random() * 360;
    await rise(w, ctx); if (g !== gen) return;
    const to = target(w, e.slice, 3);
    if (!quick()) burst(w, ['fx-frost', 'fx-shards'], 6, w.g.cx, w.g.top, { size: w.g.s * 1.5, dist: w.g.s * 2.2, life: 800 });
    await Promise.all([spin(w, to, 5200), ctx.sleep(5200)]); if (g !== gen) return;
    setRot(w, to);
    await land(w, e.slice, ctx, false); if (g !== gen) return;
    // the rule: its icon, big, and its carved name
    w.title.classList.add('gone');
    w.cap.replaceChildren(el('img', 'hw-big', PIC('r-' + e.rule)), el('img', 'hw-name', PIC('c-' + e.rule)));
    kick(w.cap, 'show');
    if (!quick()) burst(w, ['fx-frost', 'fx-puff', 'fx-glints'], 12, w.g.W / 2, w.g.top * 0.5, { size: w.g.s * 1.6, dist: w.g.s * 4, life: 900 });
    await ctx.sleep(1500); if (g !== gen) return;
    await sink(w, ctx);
  }

  /* ---------- WOODPECKER: a prize ---------- */
  async function woodpecker(e, ctx, o) {
    const g = start(ctx, o);
    if (!root) return;
    if (WHEELS.wood[e.slice] !== e.prize) { console.error('WOODPECKER: slice ' + e.slice + ' is not ' + e.prize); return; }
    const w = box = build('wood');
    w.rot = Math.random() * 360;
    await rise(w, ctx); if (g !== gen) return;
    // three pecks wind the stump up, and on the last one it goes
    for (let k = 0; k < 3; k++) {
      w.bird.src = PIC('wp-peck'); kick(w.bird, 'peck');
      if (live.sound.peck) live.sound.peck(k);
      if (!quick()) burst(w, ['fx-chips', 'fx-dust'], 3 + k * 2, w.g.peck.x, w.g.peck.y, { size: w.g.s * 0.9, dist: w.g.s * 1.8, dir: -Math.PI / 2 + (Math.random() - 0.5) * 2, life: 600 });
      await ctx.sleep(k < 2 ? 260 : 120); if (g !== gen) return;
      w.bird.src = PIC('wp-perch');
      if (k < 2) await ctx.sleep(140); if (g !== gen) return;
    }
    const to = target(w, e.slice, 4);
    await Promise.all([spin(w, to, 6000), ctx.sleep(6000)]); if (g !== gen) return;
    setRot(w, to);
    const big = e.win >= 2500 || typeof e.round !== 'undefined';
    await land(w, e.slice, ctx, big); if (g !== gen) return;
    w.bird.src = PIC('wp-cheer'); kick(w.bird, 'cheer');
    // the prize: a win in painted digits, or the round it opens; the top prize is the WINTER KING
    w.title.classList.add('gone');
    const p = e.prize, kids = [];
    if (p === 'hodl') kids.push(el('img', 'hw-big', PIC('p-hodl')), el('img', 'hw-name', GAME('t-hodl')));
    else if (p === 'rush') kids.push(el('img', 'hw-big hw-sign', PIC('p-rush')), el('img', 'hw-name', GAME('bull-run')));
    else {
      if (p === 'x1000') kids.push(el('img', 'hw-name', PIC('t-king')));
      const d = digits(p.slice(1) + 'x', 'dg'); d.classList.add('hw-prize'); kids.push(d);
    }
    w.cap.replaceChildren(...kids); kick(w.cap, 'show');
    if (!quick()) {
      burst(w, ['fx-star', 'fx-glints', 'fx-feather'], big ? 18 : 10, w.g.W / 2, w.g.top * 0.5, { size: w.g.s * 1.4, dist: w.g.s * (big ? 5 : 3.5), life: 1000, fall: w.g.s });
      if (big) burst(w, ['fx-arc'], 4, w.g.W / 2, w.g.top * 0.5, { size: w.g.s * 3, dist: w.g.s * 2, life: 900 });
    }
    await ctx.sleep(big ? 2000 : 1500); if (g !== gen) return;
    await sink(w, ctx);
  }

  // the slice under the pointer lights up
  async function land(w, slice, ctx, big) {
    const sl = w.slices[slice];
    sl.s.classList.add('win'); kick(sl.mark, 'pop');
    if (live.sound.stop) live.sound.stop();
    if (live.sound.land) live.sound.land(!!big);
    if (!quick()) burst(w, w.wood ? ['fx-star', 'fx-chips'] : ['fx-frost', 'fx-glints'], 8, w.g.cx, w.g.top + w.g.s * 0.9, { size: w.g.s * 0.9, dist: w.g.s * 1.8, life: 650 });
    await ctx.sleep(big ? 700 : 500);
  }

  function clear() { gen++; if (box) drop(box); }
  const ruleIcon = rule => PIC('r-' + rule);
  // `wheels` = { frost, strong, wood } from math/game.mjs; returns the list of differences (empty when they match)
  function check(wheels) {
    const bad = [];
    for (const k of ['frost', 'strong', 'wood']) if (JSON.stringify(wheels[k]) !== JSON.stringify(WHEELS[k])) bad.push(k);
    return bad;
  }

  window.HODLWheel = { mount, frost, woodpecker, clear, ruleIcon, check, WHEELS };
})();
