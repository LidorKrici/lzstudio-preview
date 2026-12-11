/* HODL · Diamond Paws: front end. A hold-and-win round in a squirrel's hollow tree, in graphic-novel ink.
 * The shell (lz-core.js) owns the wallet, controls, rules sheet and settlement; the shared LZ.Bar is the bet bar.
 * This file places the painted pieces (front/assets, cut by tools/build-assets.mjs) and plays back the events of a
 * round. Nothing on screen is drawn in code: every token, number, title, frame and spark is a painted image
 * (Lidor, 2026-12-02). Nothing here decides a result: every token, value, effect and total comes from the book's
 * events (see math/game.mjs for the rules and their order). Everything random in this file is cosmetic. */
(() => {
  'use strict';
  const COLS = 5, ROWS = 4, CELLS = 20, CAP = 1000000;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const now = () => performance.now();
  const easeOut = t => 1 - Math.pow(1 - t, 3);

  let api, stage, root, bar = null, els = {}, cells = [], leds = [];
  let tokens = new Array(CELLS).fill(null);     // what is drawn: { c, k, v, el, val, pic, tier, grows }
  let model = new Array(CELLS).fill(0);         // the true value of every slot, straight from the events
  let gen = 0;                                  // round counter: late callbacks from an older round do nothing
  let SPD = 1, QUICK = false;                   // ctx.speed() of the round being played; QUICK = QA fast-forward
  let D = 60;                                   // token size in px (set by layout)
  let holdUntil = 0;                            // hit-stop: the picture holds until this time
  const hero = { shown: 0, from: 0, to: 0, t0: 0, dur: 0, live: false };
  const view = { w: 10, h: 10 };

  /* ---------- Painted pieces ---------- */
  const IMG = n => 'assets/' + n + '.webp';
  const img = (n, cls) => `<img class="${cls || ''}" src="${IMG(n)}" alt="" draggable="false">`;
  const TIER_ART = { copper: 'nut-copper', silver: 'nut-silver', gold: 'nut-gold', holo: 'nut-holo', candle: 'mushroom', whale: 'king' };
  const sproutArt = grows => 'sprout-' + (grows >= 3 ? 3 : grows >= 1 ? 2 : 1);

  /* ---------- Numbers, in the painted gold digits ---------- */
  const tierOf = v => (v < 30 ? 'copper' : v < 40 ? 'silver' : v < 100 ? 'gold' : 'holo');   // the picture only: which nut a value wears
  const group = n => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  // A token value (hundredths) as printed on the token. All values are multiples of 0.1x.
  function fmtVal(v) {
    const x = v / 100;
    if (x >= 1000) return group(Math.round(x));
    const s = x.toFixed(1);
    return s.endsWith('.0') ? s.slice(0, -2) : s;
  }
  function fmtHero(v) {
    const x = Math.min(v, CAP) / 100;
    return (x >= 1000 ? group(Math.round(x)) : x >= 100 ? x.toFixed(1) : x.toFixed(2)) + 'x';
  }
  const REEL = ['nut-gold', 'nut-copper', 'nut-holo', 'sprout-1', 'nut-silver', 'nut-gold'];   // what runs through an empty hollow while it spins
  const BLANKS = ['blank-cone', 'blank-shell', 'blank-leaf', 'blank-stone'];   // what an empty hollow stops on: worth nothing
  // an empty hollow shows a blank (anim: it drops in as the reel stops; otherwise it is just there)
  function setDud(c, anim) {
    const el = cells[c];
    el.dud.src = IMG(BLANKS[(Math.random() * BLANKS.length) | 0]);
    el.classList.toggle('still', !anim); el.classList.add('dud');
  }
  const GLYPH = { '.': 'dot', ',': 'comma', '+': 'plus', x: 'x' };
  // writes a number as a row of digit images; nothing is rebuilt while the text stays the same
  function digits(el, text, set) {
    text = String(text).replace(/[^0-9.,+x]/g, '');
    if (el._t === text) return;
    el._t = text;
    el.replaceChildren(...[...text].map(ch => {
      const i = new Image(); i.alt = ''; i.draggable = false;
      i.src = IMG((set || 'dg') + '-' + (GLYPH[ch] || ch));
      i.className = ch === '.' || ch === ',' ? 'sm' : ch === 'x' ? 'xx' : '';
      return i;
    }));
    el.setAttribute('aria-label', text);
  }
  const digitsEl = (text, cls) => { const d = api.h('span', { class: 'dg ' + (cls || '') }); digits(d, text); return d; };

  /* ---------- Sound: recorded instruments and real animals (sound/WIRING.md). Everything plays through window.HDSound. ---------- */
  const HS = window.HDSound || { emit() {}, level() {}, hold() {}, wake() {}, start() {}, ambience() {}, loadRest() {}, pause() {} };
  const sfx = (name, args) => HS.emit(name, args);
  const setMusic = lv => HS.level(lv);

  /* ---------- Stage: the hollow tree. Every piece is a painted image placed by layout(). ---------- */
  const FACES = ['idle', 'stuffed', 'panic', 'joy', 'big', 'sad'];
  const LATE = ['peek-look', 'peek-grab', 'peek-duck', 'peek-cheer', 't-hodl', 't-closed', 't-moon', 't-big', 't-mega', 't-ath', 'moon', 'beam', 'snow-on', 'snow-fall', 'sprout-2', 'sprout-3', 'nut-gold', 'nut-holo', 'mushroom', 'king'];
  /* ---------- The background: 4 painted gouache layers that drift at their own speed (fixed issue 6). They never follow
   * the mouse. During the last respin the whole scene darkens a little. ---------- */
  const BG = [{ f: 0.25, ext: 'jpg' }, { f: 0.5, ext: 'webp' }, { f: 0.78, ext: 'webp' }, { f: 1, ext: 'webp' }];
  let bgSet = '';
  function buildBg() {
    const app = document.querySelector('.lz-app');
    els.bg = api.h('div', { class: 'hx-bg', 'aria-hidden': 'true' });
    els.bgL = BG.map(() => { const i = new Image(); i.alt = ''; i.draggable = false; els.bg.append(i); return i; });
    els.bgL[1].addEventListener('load', () => { if (root) groundBg(); });
    if (app) { app.prepend(els.bg); app.classList.add('hx-layered'); }
  }
  function bgPick(tall) {
    const set = tall ? 't' : 'w';
    if (set === bgSet || !els.bgL) return;
    bgSet = set; els.bg.dataset.set = set; els.bgL.forEach((im, i) => { im.src = 'assets/bg-' + set + (i + 1) + '.' + BG[i].ext; });
    if (els.ground) els.ground.src = 'assets/bg-' + set + '4.webp';
    if (els.floor) els.floor.src = 'assets/floor-' + set + '.webp';
  }
  function moveBg(t) {
    if (!els.bgL) return;
    els.bg.classList.toggle('dim', root.classList.contains('last'));
    if (api.reduced) return;
    const s = t / 1000, ax = Math.sin(s * 0.13), ay = Math.sin(s * 0.09 + 1);
    els.bgL.forEach((im, i) => { const f = BG[i].f; im.style.transform = `translate(${(ax * f * 1.5).toFixed(3)}%,${(ay * f * 0.45).toFixed(3)}%)`; });
  }
  function build() {
    buildBg();
    root = api.h('div', { class: 'hx', 'data-phase': 'idle', 'data-shape': 'wide' });
    root.innerHTML = `
      ${img('logo', 'hx-logo')}
      <div class="hx-amb" id="hxAmb" aria-hidden="true"></div>
      <img class="hx-floor" alt="" draggable="false">
      <div class="hx-hero" id="hxHero"><img class="hx-face" src="${IMG('hero-miser3d')}" alt=""><img class="hx-face" alt="" style="opacity:0"><canvas class="hx-face hx-live" hidden></canvas></div>
      <div class="hx-total dg" id="hxValue" role="status" aria-live="off"></div>
      <div class="hx-snow" id="hxHud">${img('snow-off')}${img('snow-off')}${img('snow-off')}${img('snow-off')}${img('snow-off')}</div>
      <img class="hx-rule" id="hxRule" alt="" draggable="false" hidden>
      <div class="hx-book" id="hxBook">${img('trunk', 'hx-trunk')}<img class="hx-ground" alt="" draggable="false"><div class="hx-board" id="hxBoard"></div></div>
      <div class="hx-card" id="hxCard" hidden></div>
      <div class="hx-win" id="hxWin" hidden><img class="hx-wint" id="hxWinT" alt=""><span class="hx-winx dg" id="hxWinX"></span></div>
      <div class="hx-fx" id="hxFx" aria-hidden="true"></div>`;
    stage.append(root);
    for (const id of ['Amb', 'Hero', 'Value', 'Hud', 'Rule', 'Book', 'Board', 'Card', 'Win', 'WinT', 'WinX', 'Fx']) els[id[0].toLowerCase() + id.slice(1)] = root.querySelector('#hx' + id);
    leds = [...els.hud.children]; els.faces = [...els.hero.querySelectorAll('img.hx-face')]; els.trunk = root.querySelector('.hx-trunk'); els.ground = root.querySelector('.hx-ground'); els.floor = root.querySelector('.hx-floor');
    for (let c = 0; c < CELLS; c++) {
      const cell = api.h('div', { class: 'hx-cell', style: `--i:${(c % COLS) + Math.floor(c / COLS)}` });
      const sym = REEL.slice(c % REEL.length).concat(REEL.slice(0, c % REEL.length));
      cell.innerHTML = img('hole', 'hx-hole') + '<div class="hx-reel" aria-hidden="true"><div class="hx-strip">' + sym.concat(sym[0]).map(n => img(n)).join('') + '</div></div>' + img(BLANKS[c % BLANKS.length], 'hx-dud') + img('hole-lit', 'hx-holelit');
      cell.dud = cell.querySelector('.hx-dud'); cell.classList.add('dud', 'still');
      cells.push(cell); els.board.append(cell);
    }
    // One round BUY BONUS button beside the board (Lidor, 2026-12-04: as in Anvil Heart). It opens the painted panel
    // with the three signs: NUT RUSH, FIRST FROST and WOODPECKER (the shell's own buy buttons, dressed in their pictures)
    els.buys = [];
    els.buyBtn = api.h('button', { type: 'button', class: 'hx-buybtn', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': 'Buy a bonus' });
    els.buyBtn.innerHTML = img('hole', 'hx-buyring') + '<span><b>BUY</b><b>BONUS</b></span>';
    els.buyMenu = api.h('div', { class: 'hx-buymenu', role: 'dialog', 'aria-label': 'Buy a bonus', hidden: '' });
    const shut = api.h('button', { type: 'button', class: 'hx-buyx', 'aria-label': 'Close' }); shut.textContent = '×';
    els.buyMenu.append(shut);
    for (const [m, label] of [['bull', 'NUT RUSH, 50 times the play amount'], ['frost', 'FIRST FROST, 65 times the play amount'], ['woodpecker', 'WOODPECKER, 24 times the play amount']]) {
      const b = document.querySelector('.lz-feat[data-mode="' + m + '"]');
      if (b) { b.classList.add('hx-buy'); b.setAttribute('aria-label', label); els.buyMenu.append(b); els.buys.push(b); b.addEventListener('click', () => buyOpen(false)); }
    }
    root.append(els.buyBtn, els.buyMenu);
    els.buyBtn.addEventListener('click', () => buyOpen(els.buyMenu.hidden));
    shut.addEventListener('click', () => buyOpen(false));
    document.addEventListener('pointerdown', e => { if (!els.buyMenu.hidden && !els.buyMenu.contains(e.target) && !els.buyBtn.contains(e.target)) buyOpen(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') buyOpen(false); });
    // the shell turns the buy buttons off while a round runs: the round button follows them
    if (els.buys[0]) { const sync = () => { els.buyBtn.disabled = els.buys[0].disabled; if (els.buyBtn.disabled) buyOpen(false); }; new MutationObserver(sync).observe(els.buys[0], { attributes: true, attributeFilter: ['disabled'] }); sync(); }
    // the replay facts leave the hidden side panel and sit over the stage
    const rp = document.getElementById('lzReplay');
    if (rp) { rp.classList.add('hx-replay'); root.append(rp); }
    setTimeout(() => { for (const n of LATE) { const i = new Image(); i.src = IMG(n); } }, 600);
  }

  // The stage is not a fixed ratio: wide on desktop, tall on a phone, tiny in the popout. Every place is computed here.
  const FR = { l: 0.02, r: 0.98, t: 0.02, b: 0.98 };      // the board fills the face of the trunk, with a small margin
  // the trunk picture: its flat face runs from 12% to 86% of the width and is centred at 47% of the height (measured from its alpha)
  const TRUNK = { face: 0.7, cx: 0.49, cy: 0.47, ratio: 2048 / 1638 };
  function buyOpen(v) { if (!els.buyMenu) return; if (v && els.buyMenu.hidden) sfx('buyOpen'); els.buyMenu.hidden = !v; els.buyBtn.setAttribute('aria-expanded', v ? 'true' : 'false'); }
  // the miser's video box is wider than he is (his tail swings out when he turns to walk): the element gets as much wider,
  // so he keeps his size, and is placed by where he stands in the box (HD_VID.cx) so he stays where he was
  function placeHero(x, y, w, h) {
    const V = window.HD_VID, VA = V ? V.w / V.h : 646 / 820, HK = Math.max(1, VA / (646 / 820)), cx = V && V.cx != null ? V.cx : 0.5;
    const w1 = w * HK, pw = Math.min(w1, h * VA);
    // his feet stand 7% above the bottom of the picture (room for the joy hop and his shadow): he goes down by 6%, onto the
    // ground at the foot of the stage, instead of standing in the air above it (Lidor, 2026-12-09)
    place(els.hero, x + w / 2 - (w1 - pw) / 2 - cx * pw, y + pw / VA * 0.06, w1, h);
  }
  function place(el, x, y, w, h) { if (!el) return; const s = el.style; s.left = Math.round(x) + 'px'; s.top = Math.round(y) + 'px'; s.width = Math.max(0, Math.round(w)) + 'px'; s.height = Math.max(0, Math.round(h)) + 'px'; }
  function layout() {
    // on a phone on its side the bar keeps a column of buttons over the right edge: nothing is placed under it
    const SR = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--lzb-side")) || 0;
    const W = stage.clientWidth - SR, H = stage.clientHeight;
    if (W < 20 || H < 20) return;
    const tall = W / H < 1.1, xs = H < 260 || W < 300;
    bgPick(window.innerWidth / Math.max(1, window.innerHeight) < 1.1);
    root.dataset.shape = xs ? 'xs' : tall ? 'tall' : 'wide';
    view.w = W; view.h = H;
    let bw, bh, bx, by;
    const BUY = 700 / 498;                                   // the NUT RUSH sign with its BONUS BUY plank, height over width
    if (xs) {
      bh = Math.min(H * 0.96, W * 0.8 / 1.25); bw = bh * 1.25; bx = (W - bw) / 2; by = (H - bh) / 2;
      const s = Math.min(bh * 0.11, 40); place(els.hud, W / 2 - s * ledN * 0.57, Math.max(0, by - s * 0.2), s * ledN * 1.14, s); hudRule(s);
      const s2 = Math.min(W * 0.14, H * 0.24, 70); place(els.buyBtn, W - s2 - 4, H - s2 - 4, s2, s2);
    } else if (!tall) {
      bh = Math.min(H * 0.9, W * 0.56 / 1.25); bw = bh * 1.25; bx = (W - bw) / 2; by = Math.min(H - bh - 2, Math.max(H * 0.07, (H - bh) / 2 + H * 0.03));
      const side = bx;
      const lw = Math.min(side * 0.86, H * 0.36 * 1.5), lh = lw / 1.5;
      place(els.logo, (side - lw) / 2, H * 0.015, lw, lh);
      const th = clamp(H * 0.085, 20, 92), ty = H * 0.015 + lh;
      place(els.value, 0, ty, side, th);
      placeHero(side * 0.03, ty + th, side * 0.94, H - ty - th);
      const s = clamp(Math.min(by * 0.95, bh * 0.1), 26, 96); place(els.hud, W / 2 - s * ledN * 0.583, Math.max(2, by - s * 0.72), s * ledN * 1.167, s); hudRule(s);
      // the round BUY BONUS button beside the board, in the middle of its height
      const s2 = Math.min(side * 0.62, bh * 0.34, 190); place(els.buyBtn, bx + bw + (side - s2) / 2, by + (bh - s2) / 2, s2, s2);
    } else {
      const lh = H * 0.095, hr = clamp(H * 0.06, 26, 80);
      place(els.logo, (W - lh * 1.5) / 2, H * 0.005, lh * 1.5, lh);
      const hy = H * 0.005 + lh;
      place(els.hud, W / 2 - hr * ledN * 0.583, hy, hr * ledN * 1.167, hr); hudRule(hr);
      by = hy + hr + H * 0.008;
      bw = Math.min(W * 0.98, (H * 0.76 - by) * 1.25); bh = bw / 1.25; bx = (W - bw) / 2;
      // under the board: the miser stands bottom left, on the snow at the trunk's foot (Lidor, 2026-12-05: "במסך צר אפשר
      // לשים את הסנאי באיזור"), the total and BUY BONUS stay in the middle. Too little room: he is left out.
      const ry = by + bh, room = H - ry, VA = 646 / 820;   // the miser himself (his video box may be wider: placeHero)
      let hh = room * 0.97, hw = hh * VA; if (hw > W * 0.3) { hw = W * 0.3; hh = hw / VA; }
      if (hh < 64) hw = hh = 0;
      if (hw) placeHero(W * 0.03, H - hh, hw, hh); else place(els.hero, 0, 0, 0, 0);
      const full = W * 0.94, rx = W * 0.03 + (hw ? hw + W * 0.01 : 0), rw = W - 2 * rx, top = ry + room * 0.04;
      const th = Math.min(room * 0.26, rw * 0.3); place(els.value, rx, top, rw, th);
      // the round BUY BONUS button under the total
      const s2 = Math.min(full * 0.34, rw * 0.9, room - th - room * 0.12, 150); place(els.buyBtn, (W - s2) / 2, top + th + (H - top - th - s2) / 2, s2, s2);
    }
    place(els.book, bx, by, bw, bh);
    if (els.trunk) {
      const tw = bw / TRUNK.face, th = tw * TRUNK.ratio, ty = bh / 2 - th * TRUNK.cy;
      place(els.trunk, bw / 2 - tw * TRUNK.cx, ty, tw, th);
      // the shared bar sits on the scene, never on the trunk (Lidor, 2026-12-04): the trunk ends a little above the bar
      const lzb = document.querySelector('.lzb'), sr = stage.getBoundingClientRect();
      const cut = lzb ? lzb.getBoundingClientRect().top - (sr.top + by + ty) - 14 : th;
      const m = cut < th ? `linear-gradient(to bottom,#000 ${Math.max(0, cut - 46).toFixed(0)}px,transparent ${Math.max(1, cut).toFixed(0)}px)` : 'none';
      els.trunk.style.maskImage = m; els.trunk.style.webkitMaskImage = m;
    }
    // the trunk stops at the bottom of the stage, so the bet bar sits on snow: the painted drifts cover its foot
    // the drifts run from edge to edge of the window and down under the bar, so no seam shows at the stage's edges
    if (els.ground) { const sr = stage.getBoundingClientRect(), gw = window.innerWidth, gh = gw * (bgSet === 't' ? 1920 / 1086 : 1158 / 2048); place(els.ground, -bx - sr.left, window.innerHeight - sr.top - by - gh, gw, gh); }
    const cw = bw * (FR.r - FR.l) / COLS, ch = bh * (FR.b - FR.t) / ROWS;
    D = Math.floor(Math.min(cw, ch) * 0.86);
    const set = (k, v) => root.style.setProperty(k, v);
    set('--cw', cw.toFixed(1) + 'px'); set('--ch', ch.toFixed(1) + 'px'); set('--d', D + 'px');
    const vr = els.value.style; els.value._bw = parseFloat(vr.width) || 0; els.value._bh = parseFloat(vr.height) || 0; fitTotal();
    set('--u', (Math.min(W, H * 1.4) / 100).toFixed(2) + 'px');
    placeFloor(); groundBg();
  }
  // The painted snow floor (Lidor, 2026-12-09: "we have no real floor, only the snow of the background"): a layer in front
  // of the trunk's foot and behind the miser, spanning the window and reaching under the bar. Its snow line (FLOOR.pts, 33
  // points across the width, shares of the picture's height, from tools/cut-floor.mjs) is followed under each thing: it runs
  // just under the board (never over a hollow), so the trunk's roots sink into the snow, and the miser comes down until his
  // feet are a little in front of the line under him (never under the bar), so he stands in the snow, not on its back edge.
  const FLOOR = {"w":{"ratio":0.2321,"pts":[0.228,0.191,0.184,0.199,0.199,0.165,0.196,0.232,0.253,0.236,0.197,0.188,0.173,0.112,0.091,0.054,0.053,0.056,0.112,0.151,0.178,0.223,0.24,0.247,0.232,0.231,0.189,0.178,0.154,0.175,0.184,0.154,0.181]},"t":{"ratio":0.6013,"pts":[0.213,0.183,0.188,0.204,0.185,0.17,0.163,0.172,0.166,0.143,0.13,0.125,0.109,0.094,0.077,0.066,0.06,0.062,0.072,0.084,0.101,0.125,0.147,0.161,0.178,0.198,0.198,0.183,0.174,0.176,0.189,0.19,0.199]}};
  let floorY = Infinity;
  function placeFloor() {
    const f = els.floor; floorY = Infinity; if (!f || !bgSet) return;
    const F = FLOOR[bgSet], P = F.pts, n = P.length - 1, rr = root.getBoundingClientRect(), H = innerHeight, W = innerWidth;
    const lzb = document.querySelector('.lzb'), lt = lzb ? lzb.getBoundingClientRect().top : H, br = els.board.getBoundingClientRect();
    let fw = W, fh = W * F.ratio, left = 0, top = 0;
    const at = x => { const u = clamp((x - left) / fw, 0, 1) * n, i = Math.min(n - 1, Math.floor(u)); return P[i] + (P[i + 1] - P[i]) * (u - i); };
    const high = (x0, x1) => { let m = 1; for (let k = 0; k <= 16; k++) m = Math.min(m, at(x0 + (x1 - x0) * k / 16)); return m; };
    for (let pass = 0; pass < 3; pass++) {                  // the line just under the board; the picture grows until it reaches the bottom
      top = br.bottom + 2 - high(br.left, br.right) * fh;
      if (top + fh >= H) break;
      fh = (H - top) * 1.02; fw = fh / F.ratio; left = (W - fw) / 2;
    }
    place(f, left - rr.left, top - rr.top, fw, fh);
    const hr = els.hero.getBoundingClientRect();
    if (hr.width > 0) {
      // the picture sits at the bottom of the element (contain); his feet stand at 93% of its height (the rest is room for his shadow)
      const VA = window.HD_VID ? HD_VID.w / HD_VID.h : 1, ph = Math.min(hr.height, hr.width / VA), pw = ph * VA;
      const mx = hr.left + hr.width / 2, line = top + high(mx - pw * 0.3, mx + pw * 0.3) * fh;
      const feet = hr.bottom - ph * 0.07, dy = Math.max(0, Math.min(line + H * 0.035 - feet, lt + H * 0.015 - feet));
      if (dy > 0) els.hero.style.top = (parseFloat(els.hero.style.top) + dy).toFixed(0) + 'px';
    }
    floorY = top + high(br.left, br.right) * fh;
  }
  // The near snow of the hills layer comes up to the foot of the trunk and under the miser's feet, on every screen: in a short
  // or a tall window the far valley showed there, and the trunk and the miser stood in the air (Lidor, 2026-12-09). The layer
  // grows from the bottom of the window by as much as it takes (never shrinks), so the snow line meets the lowest of the two.
  const SNOW_LINE = { w: 0.74, t: 0.8 };                  // where the near snow starts in bg-w2 / bg-t2 (a share of the height)
  function groundBg() {
    const im = els.bgL && els.bgL[1]; if (!im || !im.naturalWidth || !bgSet) return;
    const r = els.bg.getBoundingClientRect(), ew = r.width * 1.06, eh = r.height * 1.06, et = r.top - r.height * 0.03;
    const c = Math.max(ew / im.naturalWidth, eh / im.naturalHeight), ih = im.naturalHeight * c;
    const yF = et + (eh - ih) / 2 + SNOW_LINE[bgSet] * ih, yb = et + eh;
    let G = Infinity;
    const lzb = document.querySelector('.lzb'), lt = lzb ? lzb.getBoundingClientRect().top : innerHeight;
    if (els.trunk) G = Math.min(G, els.trunk.getBoundingClientRect().bottom, lt - 14);
    const hr = els.hero && els.hero.getBoundingClientRect(); if (hr && hr.width > 0) G = Math.min(G, hr.bottom);
    G = Math.min(G, floorY);
    if (!isFinite(G)) return;
    G -= innerHeight * 0.03;                                // the snow line a little above the feet: they stand on the snow, not on its edge
    const k = clamp((yb - G) / Math.max(1, yb - yF), 1, 2.8);
    im.style.transformOrigin = '50% 100%'; im.style.scale = k.toFixed(3);
  }
  // the rule reminder sits just right of the snowflakes, the same height
  function hudRule(s) { const r = els.hud.style; place(els.rule, parseFloat(r.left) + parseFloat(r.width) + s * 0.25, parseFloat(r.top) - s * 0.05, s * 1.1, s * 1.1); }
  // the logo is the first image in the root
  const logoEl = () => root.querySelector('.hx-logo');

  /* ---------- Effects: painted pieces (wood chips, snow, leaves, glints, stars, shells, nuts) thrown around. Cosmetic. ---------- */
  const FXS = { chip: [1, 2, 3, 4, 5, 6, 7, 8, 44, 45], puff: [9, 10, 11, 12, 13, 14, 15], flake: [17, 18, 19, 20, 21, 22, 23], leaf: [24, 25, 26, 27, 28, 29, 30], glint: [31, 32, 33, 34], swirl: [35, 36], star: [38, 39, 40, 41], shell: [46, 47, 48], acorn: [49, 50, 51, 52, 53], hazel: [54, 55, 56, 57, 58, 59, 60] };
  const pick = a => a[(Math.random() * a.length) | 0];
  const fxName = k => 'fx-' + String(pick(FXS[k])).padStart(2, '0');
  let fxLive = 0;
  const T = (x, y, r, s) => `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) rotate(${r.toFixed(0)}deg) scale(${s})`;
  function sprite(kind, x, y, o = {}) {
    if (api.reduced || QUICK || fxLive > 90 || !root.animate) return;
    const im = new Image(); im.src = IMG(fxName(kind)); im.alt = ''; im.className = 'hx-sp';
    im.style.width = ((o.size || 0.3) * D * (0.7 + 0.6 * Math.random())).toFixed(1) + 'px';
    els.fx.append(im); fxLive++;
    const a = o.up ? -Math.PI / 2 + (Math.random() - 0.5) * (o.spread || 1.2) : Math.random() * 6.283, v = (o.power || D * 1.6) * (0.4 + 0.6 * Math.random());
    const dx = Math.cos(a) * v + (o.jx ? (Math.random() - 0.5) * o.jx : 0), dy = Math.sin(a) * v, fall = o.fall == null ? D * 0.9 : o.fall;
    const r0 = Math.random() * 360, r1 = r0 + (Math.random() - 0.5) * (o.spin || 300), x0 = x + (o.sx ? (Math.random() - 0.5) * o.sx : 0);
    const an = im.animate([
      { transform: T(x0, y, r0, 0.3), opacity: 0 },
      { transform: T(x0 + dx * 0.55, y + dy * 0.55, (r0 + r1) / 2, 1), opacity: 1, offset: 0.3 },
      { transform: T(x0 + dx, y + dy + fall, r1, 0.8), opacity: 0 }],
    { duration: Math.max(60, (o.life || 700) * (0.75 + 0.5 * Math.random()) * SPD), delay: (o.delay || 0) * Math.random() * SPD, easing: 'cubic-bezier(.25,.6,.45,1)', fill: 'both' });
    const done = () => { im.remove(); fxLive--; };
    an.onfinish = done; an.oncancel = done;
  }
  const burst = (x, y, kinds, n, o) => { for (let i = 0; i < n; i++) sprite(kinds[i % kinds.length], x, y, o); };
  // one piece swelling in place and fading: a star on a big landing
  function flare(x, y, kind, size, life) {
    if (api.reduced || QUICK || !root.animate) return;
    const im = new Image(); im.src = IMG(fxName(kind)); im.alt = ''; im.className = 'hx-sp'; im.style.width = (size * D).toFixed(1) + 'px';
    els.fx.append(im); fxLive++;
    const r = (Math.random() - 0.5) * 40;
    const an = im.animate([{ transform: T(x, y, r, 0.2), opacity: 0 }, { transform: T(x, y, r + 20, 1.1), opacity: 1, offset: 0.25 }, { transform: T(x, y, r + 45, 1.35), opacity: 0 }], { duration: Math.max(60, (life || 520) * SPD), easing: 'ease-out', fill: 'both' });
    const done = () => { im.remove(); fxLive--; };
    an.onfinish = done; an.oncancel = done;
  }
  // pieces falling from the top over the whole stage
  function rain(kinds, n, life) { for (let i = 0; i < n; i++) sprite(kinds[i % kinds.length], Math.random() * view.w, -D * 0.4, { power: D * 0.5, fall: view.h * 1.05, life: life || 1600, delay: (life || 1600) * 0.6, size: 0.34, spin: 500 }); }
  function fxClear() { els.fx.querySelectorAll('img').forEach(i => { if (i.getAnimations) i.getAnimations().forEach(a => a.cancel()); i.remove(); }); fxLive = 0; }
  function shake(px, ms) { if (!api.reduced && !QUICK && root.animate) root.animate([{ transform: 'translate(0,0)' }, { transform: `translate(${px}px,${-px * .6}px)` }, { transform: `translate(${-px * .7}px,${px * .5}px)` }, { transform: `translate(${px * .4}px,${px * .3}px)` }, { transform: 'translate(0,0)' }], { duration: Math.max(30, ms * SPD), easing: 'ease-out' }); }
  // hit-stop: the picture holds for a few frames on the biggest impacts
  function hold(ms) { if (api.reduced || QUICK || ms <= 0) return 0; const d = ms * Math.min(1, SPD * 1.4); holdUntil = now() + d; root.classList.add('hold'); return d; }
  const holdSleep = (ctx, ms, extra) => ctx.sleep(hold(ms) / Math.max(SPD, 0.05) + (extra || 0));
  const centre = c => { const r = cells[c].getBoundingClientRect(), b = root.getBoundingClientRect(); return { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2 }; };
  const heroAt = () => { const r = els.hero.getBoundingClientRect(), b = root.getBoundingClientRect(); return { x: r.left - b.left + r.width * (window.HD_VID && window.HD_VID.cx != null ? window.HD_VID.cx : 0.5), y: r.top - b.top + r.height * 0.4 }; };

  function frame(t) {
    requestAnimationFrame(frame);
    if (document.hidden) return;
    if (holdUntil && t >= holdUntil) { holdUntil = 0; root.classList.remove('hold'); }
    if (hero.live) {
      const p = clamp((t - hero.t0) / hero.dur, 0, 1);
      hero.shown = hero.from + (hero.to - hero.from) * easeOut(p);
      if (p >= 1) { hero.shown = hero.to; hero.live = false; }
      showTotal(Math.round(hero.shown / 10) * 10);
    }
    liveStep(t); moveHero(t); ambientSnow(t); moveBg(t); glint(t); idlePeek(t);
  }

  /* ---------- The squirrel: one drawing at a time, moved with weight (as Anvil Heart moves its smith) ----------
   * Every reaction is a move of the whole body from his feet: wind-up, action, settle. He breathes and sways all the time.
   * The drawing changes only with the mood of the round (6 faces), never on a single nut, and the change is hidden at
   * the deepest squash of a move with a 65 ms crossfade (standard 5.7: never a straight swap between two drawings). */
  const MOVE = { hop: 620, hug: 720, cheer: 1150, slump: 950, flinch: 560, settle: 440 };
  const SWAP_AT = { hop: 0.18, hug: 0.3, cheer: 0.16, slump: 0.35, flinch: 0.2, settle: 0.4 };
  let baseFace = 'idle', faceNow = 'idle', faceWant = 'idle', move = null;
  function swapFace(n) {
    faceNow = n;
    const [a, b] = els.faces, want = IMG('hero-miser3d');   // the first frame of the 3D miser's rest loop, until his video plays (Lidor, 2026-12-05)
    if (a.src.endsWith(want)) return;
    const go = () => {
      if (faceNow !== n) return;
      for (const [el, o] of [[b, '1'], [a, '0']]) { el.style.transition = api.reduced ? 'none' : 'opacity 65ms linear'; el.style.opacity = o; }
      els.faces = [b, a];
    };
    b.onload = null; b.style.transition = 'none'; b.style.opacity = '0';
    if (b.src.endsWith(want) && b.complete && b.naturalWidth) go(); else { b.onload = () => { b.onload = null; go(); }; b.src = want; }
  }
  function act(kind, rate) {
    if (live.on) { if (kind === 'hop' || kind === 'cheer' || kind === 'hug') liveReact('joy'); else if (kind === 'flinch') liveReact('panic'); }
    if (api.reduced || QUICK) { if (faceWant !== faceNow) swapFace(faceWant); return; }
    if (move && !move.swapped && faceWant !== faceNow) swapFace(faceWant);
    move = { kind, t0: now(), dur: MOVE[kind] * (rate || 1) * Math.max(0.55, SPD), swapped: false };
  }
  function setBase(n, kind) { baseFace = n; faceWant = n; if (kind) act(kind); else swapFace(n); }
  const hump = (p, a, b) => (p <= a || p >= b ? 0 : Math.sin(Math.PI * (p - a) / (b - a)));
  function moveHero(t) {
    if (live.on) { if (els.hero.style.transform) els.hero.style.transform = ''; return; }   // the 3D miser moves for real: no squash on top
    const s = t / 1000;
    let sy = 1 + Math.sin(s * 1.9) * 0.008, sx = 1 - Math.sin(s * 1.9) * 0.004, rot = Math.sin(s * 0.9) * 0.6, dy = 0;
    if (baseFace === 'panic') rot += Math.sin(s * 38) * 1.1;          // he trembles while the last respin runs
    if (move && !api.reduced) {
      const p = (t - move.t0) / move.dur, k = move.kind;
      if (!move.swapped && p >= SWAP_AT[k]) { move.swapped = true; if (faceWant !== faceNow) swapFace(faceWant); }
      if (p >= 1) move = null;
      else if (k === 'hop' || k === 'cheer') {
        const big = k === 'cheer' ? 1.8 : 1, crouch = hump(p, 0, 0.22), air = hump(p, 0.18, 0.72), land = hump(p, 0.7, 0.92);
        sy += -crouch * 0.09 * big + air * 0.05 * big - land * 0.07; sx += crouch * 0.06 * big - air * 0.03 + land * 0.05; dy = -air * 0.07 * big;
        if (k === 'cheer') rot += Math.sin(p * Math.PI * 4) * 3 * air;
      } else if (k === 'hug') {
        const d = hump(p, 0, 1); sy -= d * 0.06; sx += d * 0.05; rot += Math.sin(p * Math.PI * 6) * 1.5 * d;
      } else if (k === 'slump') {
        const d = Math.sin(Math.PI * Math.pow(p, 0.6)); sy -= d * 0.08; sx += d * 0.04; rot -= d * 4; dy = d * 0.03;
      } else if (k === 'flinch') {
        const d = hump(p, 0, 1); sy += d * 0.035; sx -= d * 0.02; rot += Math.sin(p * Math.PI * 5) * 3 * d; dy = -d * 0.02;
      } else {
        const d = hump(p, 0, 1); sy -= d * 0.04; sx += d * 0.03;
      }
    }
    els.hero.style.transform = `translateY(${(dy * 100).toFixed(2)}%) rotate(${rot.toFixed(2)}deg) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
  }

  /* ---------- The 3D miser (Lidor, 2026-12-05: "put it in"): real motion rendered in Blender (tools/blender/miser_rig.py),
   * played from alpha-packed video (tools/build-miser-video.mjs: colour on top, alpha below) on one WebGL canvas, like the
   * smith of Anvil Heart. The rest loop runs all the time; joy (a good nut, HODL, a win) and panic (the last respin, repeated
   * while it lasts) leave the first pose of the rest loop and end on it, so the bridges (bin, bout) take
   * him there and back from wherever he is (liveReact). Desktop only, like the drawing it replaces. Without WebGL or video (or on a file:// page, where the browser
   * will not hand the frame over) the still first frame stays, with the old gentle sway. */
  const MV = window.HD_VID, LIVE_FADE = 160;
  const live = { tried: false, on: false, gl: null, cur: '', a: 0, fadeAt: 0, fadeMs: LIVE_FADE, oldOK: false, newOK: false, upT: -1, vids: {},
    want: null, k: 0, seg: -1, prevF: -1 };
  const BRG = MV && MV.bridge && MV.clips.bin && MV.clips.bout ? MV.bridge : null;
  function liveInit() {
    live.tried = true;
    if (!MV || api.reduced) return;
    const cv = els.hero.querySelector('.hx-live'); cv.width = MV.w; cv.height = MV.h;
    const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false });
    if (!gl) return;
    const sh = (k, src) => { const x = gl.createShader(k); gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 uv;void main(){uv=p;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 uv;uniform sampler2D t;uniform float k;void main(){vec3 c=texture2D(t,vec2(uv.x,uv.y*.5)).rgb;float a=texture2D(t,vec2(uv.x,.5+uv.y*.5)).r;gl_FragColor=vec4(min(c,vec3(a)),a)*k;}'));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return;
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const lp = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0);
    live.tx = [0, 1].map(() => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [q, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, q, v); return t; });
    live.uk = gl.getUniformLocation(pr, 'k'); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.clearColor(0, 0, 0, 0);
    for (const [n, c] of Object.entries(MV.clips)) {
      const v = document.createElement('video');
      v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto'; v.loop = !!c.loop;
      v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1';   // not fully invisible: a browser may pause a video it cannot see
      v.addEventListener('error', () => { if (n === 'idle') liveOff(); });
      v.src = c.src; document.body.append(v); live.vids[n] = v;
    }
    Object.assign(live, { gl, cv });
    liveGo('idle', true);
  }
  function liveOff() { live.gl = null; live.on = false; if (live.cv) live.cv.hidden = true; els.faces.forEach(f => { f.hidden = false; }); }
  // switch clip; the last frame of the one before stays in the other texture and dissolves out once the new one shows
  // The rest loop walks: he side-steps a little right and left (Lidor, 2026-12-06). Its video stays in place and HD_VID gives,
  // per frame, how far he has walked (dx, a share of the video's width): the canvas moves by as much. An action plays where he
  // stands, and the rest loop then goes on from where it left off, so he never jumps back to the middle.
  function liveGo(n, cut, at) {
    const v = live.vids[n]; if (!live.gl || !v || live.cur === n) return;
    const old = live.vids[live.cur]; if (old) old.pause();
    if (live.cur === 'idle' && old) live.idleT = old.currentTime;
    live.oldOK = live.newOK; live.fadeMs = cut ? 0 : LIVE_FADE; live.a ^= 1; live.newOK = false; live.fadeAt = 0; live.cur = n; live.upT = -1;
    if (at == null) at = n === 'idle' && MV.clips.idle.dx ? (live.idleT || 0) : 0;
    try { if (Math.abs(v.currentTime - at) > 0.01) v.currentTime = at; } catch (e) { /* not seekable yet */ }
    v.play().catch(() => {});
  }
  /* The bridges (Lidor, 2026-12-09: "when he starts a move he does not end in the same place, and there is a jump or a smear").
   * Joy and panic start and end standing in the middle, facing us (the rest loop's first frame), but a win comes when he is
   * anywhere in the loop: mid-walk, turned, at the hug. Every MV.bridge.every frames of the loop is an entry, k: bin takes him
   * from the loop's frame k to that first pose, bout takes him back to frame k (tools/blender/miser_rig.py). A reaction waits
   * for the next entry (half a second on average), then bin, the reaction, bout, and the loop goes on from k+1, where it
   * stopped. Every change is a cut between equal poses: no dissolve, no second miser. Both bridge videos are seeked ahead of
   * time (bin to the next entry while the loop plays, bout to k while he reacts), so nothing waits for a seek. */
  const FT = f => (f + 0.3) / MV.fps;                  // a time inside frame f
  if (/\.test$/.test(location.hostname)) window.__hdLive = { react: n => liveReact(n), live };   // tools/miser-bridge-check.mjs only (its host is game.test)
  function liveReact(n) {
    if (!BRG) { liveGo(n); return; }                   // older videos: the dissolve as before
    live.want = n;
  }
  function liveSeek(n, f) { const v = live.vids[n]; if (!v || !v.paused) return; try { if (Math.abs(v.currentTime - FT(f)) > 0.5 / MV.fps) v.currentTime = FT(f); } catch (e) { /* not yet */ } }
  function liveNextEntry(f) { return BRG.entries.find(k => k > f) ?? MV.clips.idle.frames; }   // the frames count = the seam: frame 0, the first pose itself
  function liveBridge(v, f) {
    // the rest loop: when an entry comes with a reaction waiting, leave there
    const N = MV.clips.idle.frames, wrap = live.prevF >= 0 && f < live.prevF - N / 2, e = liveNextEntry(live.prevF < 0 ? f : live.prevF);
    live.prevF = f;
    const at = wrap ? 0 : f >= e ? e : -1;
    if (at < 0) { liveSeek('bin', BRG.entries.indexOf(liveNextEntry(f)) * MV.clips.bin.seg); return false; }
    if (!live.want) { liveSeek('bin', BRG.entries.indexOf(liveNextEntry(f)) * MV.clips.bin.seg); return false; }
    const n = live.want; live.want = null; live.k = at; live.react = n;
    if (at === 0) liveGo(n, true, 0);                  // the seam: he is in the first pose already
    else { live.seg = BRG.entries.indexOf(at); liveSeek(n, 0); liveGo('bin', true, FT(live.seg * MV.clips.bin.seg)); }   // the reaction waits at its start
    return true;
  }
  function liveWalk(v) {
    const dx = MV.clips.idle.dx; if (!dx || live.cur !== 'idle') return;
    // the canvas fills the hero's box and shows the video contained in it: dx is a share of the picture, not of the box
    const pw = Math.min(live.cv.clientWidth, live.cv.clientHeight * MV.w / MV.h);
    const i = Math.round(v.currentTime * MV.fps) % dx.length, x = (dx[i] * pw).toFixed(1) + 'px';
    if (live.cv.style.translate !== x) live.cv.style.translate = x;
  }
  function liveDraw(t) {
    const gl = live.gl, k = live.oldOK ? (live.fadeAt ? (live.fadeMs ? Math.min(1, (t - live.fadeAt) / live.fadeMs) : 1) : 0) : 1;
    gl.viewport(0, 0, MV.w, MV.h); gl.clear(gl.COLOR_BUFFER_BIT);
    if (k < 1) { gl.bindTexture(gl.TEXTURE_2D, live.tx[live.a ^ 1]); gl.uniform1f(live.uk, 1 - k); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    if (live.newOK) { gl.bindTexture(gl.TEXTURE_2D, live.tx[live.a]); gl.uniform1f(live.uk, k); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    if (k >= 1) live.oldOK = false;
  }
  function liveStep(t) {
    if (!live.tried && root.dataset.shape !== 'xs') liveInit();
    if (!live.gl) return;
    const v = live.vids[live.cur]; if (!v) return;
    if (root.dataset.shape === 'xs') { if (!v.paused) v.pause(); return; }
    if (v.paused && !v.ended && !document.hidden) v.play().catch(() => {});
    if (BRG) {
      const fi = Math.floor(v.currentTime * MV.fps + 0.01);
      if (live.cur === 'bin' || live.cur === 'bout') {     // a bridge plays only its own segment: if the seek did not land (a video
        const s0 = live.seg * MV.clips[live.cur].seg;      // not loaded yet), seek again and keep the last frame meanwhile
        if (fi < s0 || fi >= s0 + MV.clips[live.cur].seg) { if (!v.seeking) { try { v.currentTime = FT(s0); } catch (e) { /* not yet */ } } return; }
      }
      if (live.cur === 'idle') { if (v.readyState >= 2 && !v.seeking && liveBridge(v, fi)) return; }
      else if (live.cur === 'bin') {
        if (fi >= live.seg * MV.clips.bin.seg + BRG.in) { liveGo(live.react, true, FT(0)); return; }   // in the first pose: the reaction
      } else if (live.cur === 'bout') {
        if (fi >= live.seg * MV.clips.bout.seg + BRG.out) {   // back in the loop's frame k: on from k+1 (or straight into the next reaction)
          if (live.want) { const n = live.want; live.want = null; live.react = n; liveGo('bin', true, FT(live.seg * MV.clips.bin.seg)); return; }
          live.prevF = live.k; liveGo('idle', true, FT(live.k + 1)); return;
        }
      } else {
        if (live.cur === live.react && v.currentTime < 0.2) { liveSeek('bout', live.seg * MV.clips.bout.seg); liveSeek('idle', live.k + 1); }
        if (v.ended || v.currentTime >= MV.clips[live.cur].dur - 0.03) {   // a reaction ends in the first pose
          if (live.cur === 'panic' && baseFace === 'panic' && !live.want) { v.currentTime = 0; v.play().catch(() => {}); }
          else if (live.want) { const n = live.want; live.want = null; live.cur = ''; live.react = n; liveGo(n, true, 0); return; }   // first pose to first pose
          else if (live.k === 0) { live.prevF = 0; liveGo('idle', true, FT(1)); return; }
          else { liveGo('bout', true, FT(live.seg * MV.clips.bout.seg)); return; }
        }
      }
    } else if (live.cur !== 'idle' && (v.ended || v.currentTime >= MV.clips[live.cur].dur - 0.03)) {
      // older videos: an action that ended goes back to the rest loop
      if (live.cur === 'panic' && baseFace === 'panic') { v.currentTime = 0; v.play().catch(() => {}); }
      else { liveGo('idle', !MV.clips.idle.dx); return; }
    }
    const fresh = v.readyState >= 2 && !v.seeking && v.currentTime !== live.upT;
    if (fresh) {
      const gl = live.gl;
      try { gl.bindTexture(gl.TEXTURE_2D, live.tx[live.a]); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); }
      catch (e) { liveOff(); return; }
      live.upT = v.currentTime; if (!live.newOK) { live.newOK = true; live.fadeAt = t; }
      liveWalk(v);
      if (!live.on) { live.on = true; live.cv.hidden = false; els.faces.forEach(f => { f.hidden = true; }); }
    }
    if (fresh || live.oldOK) liveDraw(t);
  }

  /* ---------- Snow falling all the time behind the board (painted flakes). Cosmetic. ---------- */
  let snowNext = 0, snowLive = 0;
  function ambientSnow(t) {
    if (api.reduced || t < snowNext || snowLive > 26 || !root.animate) return;
    snowNext = t + 380 + Math.random() * 380;
    const im = new Image(); im.src = IMG(fxName('flake')); im.className = 'hx-sn'; im.alt = '';
    const sz = clamp(view.h * (0.012 + Math.random() * 0.018), 6, 28), x = Math.random() * view.w, sway = (Math.random() - 0.5) * view.w * 0.08;
    im.style.width = sz.toFixed(1) + 'px'; im.style.opacity = (0.55 + Math.random() * 0.4).toFixed(2);
    els.amb.append(im); snowLive++;
    const a = im.animate([
      { transform: `translate(${x.toFixed(0)}px,${-sz}px) rotate(0deg)` },
      { transform: `translate(${(x + sway).toFixed(0)}px,${(view.h * 0.5).toFixed(0)}px) rotate(${(180 * Math.random()).toFixed(0)}deg)` },
      { transform: `translate(${(x - sway * 0.4).toFixed(0)}px,${(view.h + sz).toFixed(0)}px) rotate(${(360 * Math.random()).toFixed(0)}deg)` }],
    { duration: 7000 + Math.random() * 6000, easing: 'linear' });
    const done = () => { im.remove(); snowLive--; };
    a.onfinish = done; a.oncancel = done;
  }
  const GW = { '.': 0.33, ',': 0.33, x: 0.58, '1': 0.52 };
  function fitTotal() {
    const el = els.value, s = el._t || '';
    if (!s || !el._bw) return;
    let u = 0; for (const ch of s) u += (GW[ch] ?? 0.65) - 0.09;
    const gh = Math.min(el._bh, el._bw * 0.96 / Math.max(u, 0.5));
    el.style.setProperty('--gh', gh.toFixed(1) + 'px'); el.style.paddingBottom = ((el._bh - gh) / 2).toFixed(1) + 'px';
  }
  const showTotal = v => { digits(els.value, v > 0 ? fmtHero(v) : ''); fitTotal(); };
  let heroOff = 0;
  function setHero(v, animate) {
    v += heroOff; hero.to = v;
    if (animate && !api.reduced) { hero.from = hero.shown; hero.t0 = now(); hero.dur = Math.max(30, 380 * SPD); hero.live = true; }
    else { hero.shown = v; hero.live = false; showTotal(v); }
  }
  const showWin = (ctx, st) => ctx.setWin(ctx.units(Math.min(st.total + heroOff, CAP)), true);
  function bump() { kick(els.value, 'bump'); }
  function setPhase(p) { root.dataset.phase = p; }
  // the FIRST FROST rule of this HODL, as a small painted reminder beside the snowflakes
  function setRule(rule) { const r = els.rule; if (!r) return; if (rule && window.HODLWheel) { r.src = HODLWheel.ruleIcon(rule); r.hidden = false; kick(r, 'pulse'); } else { r.hidden = true; r.removeAttribute('src'); } }
  // the snowflakes: the respins left (3, or 4 and 5 under a FIRST FROST rule). The one being used falls.
  let ledN = 0;
  function setLedMax(n) { n = clamp(n || 3, 3, 5); if (n === ledN) return; ledN = n; leds.forEach((l, i) => { l.hidden = i >= n; }); if (root) layout(); }
  function setLeds(n, using) { leds.forEach((l, i) => { const want = IMG(i === using ? 'snow-fall' : i < n ? 'snow-on' : 'snow-off'); if (!l.src.endsWith(want)) l.src = want; l.classList.toggle('use', i === using); }); }
  function setCount(n) {
    root.style.setProperty('--charge', (n / CELLS).toFixed(2));
    root.classList.toggle('charged', n >= 13); root.classList.toggle('full', n >= CELLS);
  }
  // a number popping out of a slot (+0.5x, x2), in the painted digits
  function pop(c, text, cls) {
    const p = digitsEl(text, 'hx-pop ' + (cls || ''));
    cells[c].append(p);
    p.addEventListener('animationend', () => p.remove());
  }
  // a painted title (and anything with it) over the board for a moment
  async function showCard(ctx, cls, html, ms) {
    const card = els.card, g = gen;
    card.className = 'hx-card ' + cls; card.innerHTML = html; card.hidden = false;
    await ctx.sleep(ms);
    if (g !== gen) return;
    card.classList.add('out'); await ctx.sleep(180);
    if (g === gen) card.hidden = true;
  }

  /* ---------- Tokens ---------- */
  const MOVES = ['strike', 'rise', 'pulse', 'flip', 'jump'];   // token moves share the transform, so only one at a time
  function kick(el, cls) {
    if (MOVES.includes(cls)) el.classList.remove(...MOVES); else el.classList.remove(cls);
    void el.offsetWidth; el.classList.add(cls);
  }
  const artOf = tok => (tok.k === 'diamond' ? sproutArt(tok.grows) : TIER_ART[tok.tier]);
  function txt(tok, v) {
    const s = tok.k === 'whale' && v === 0 ? '' : fmtVal(v), short = s.length && s.length <= 3, out = short ? s + 'x' : s;
    digits(tok.val, out);
    tok.val.style.setProperty('--vk', out.length <= 4 ? '.34' : out.length === 5 ? '.28' : out.length === 6 ? '.24' : '.2');
  }
  function setPic(tok) { const want = IMG(artOf(tok)); if (!tok.pic.src.endsWith(want)) tok.pic.src = want; }
  function setVal(tok, v) {
    tok.v = v;
    const tier = tok.k === 'coin' ? tierOf(v) : tok.k, up = tok.tier && tier !== tok.tier;
    if (tier !== tok.tier) {
      if (tok.tier) tok.el.classList.remove('t-' + tok.tier);
      tok.el.classList.add('t-' + tier); tok.tier = tier; setPic(tok);
    }
    txt(tok, v);
    return up;
  }
  function mint(c, k, v) {
    const el = api.h('div', { class: 'hx-tok k-' + k, style: `--sd:${-((c * 37) % 50) / 10}s` });
    el.innerHTML = '<img class="hx-art" alt="" draggable="false"><span class="hx-val dg"></span>';
    const tok = { c, k, v: 0, el, val: el.querySelector('.hx-val'), pic: el.querySelector('.hx-art'), tier: '', grows: 0 };
    setVal(tok, v);
    cells[c].append(el); cells[c].classList.add('full'); tokens[c] = tok;
    return tok;
  }
  // the printed number ticks from one value to another (the picture is already the final one)
  function countTo(tok, from, v, ms) {
    const g = gen, t0 = now(), dur = Math.max(30, ms * SPD);
    if (api.reduced || QUICK) { txt(tok, v); return; }
    const step = () => {
      if (g !== gen || tokens[tok.c] !== tok) return;
      if (now() < holdUntil) { requestAnimationFrame(step); return; }
      const p = clamp((now() - t0) / dur, 0, 1);
      txt(tok, p >= 1 ? v : Math.max(v > 0 && from === 0 ? 10 : 0, Math.round((from + (v - from) * easeOut(p)) / 10) * 10));
      if (p < 1) requestAnimationFrame(step);
    };
    step();
  }
  function clearBoard() {
    for (let c = 0; c < CELLS; c++) { if (tokens[c]) tokens[c].el.remove(); tokens[c] = null; model[c] = 0; cells[c].className = 'hx-cell'; setDud(c, false); }
    root.querySelectorAll('.hx-pop,.hx-fly,.hx-beam,.hx-tok,.hx-peek').forEach(e => e.remove()); peekAt = -1;
    els.board.className = 'hx-board';
  }
  function resetStage() {
    gen++; holdUntil = 0;
    clearBoard(); fxClear();
    els.card.hidden = true; els.win.hidden = true;
    heroOff = 0; setLedMax(3); setHero(0); setLeds(0); setCount(0); setRule(null);
    if (window.HODLWheel) HODLWheel.clear();
    setPhase('idle'); if (baseFace !== 'idle') setBase('idle', 'settle'); root.classList.remove('last', 'hold', 'winning');
  }
  const filled = () => tokens.reduce((s, t) => s + (t ? 1 : 0), 0);
  const WEIGHT = { copper: 0, silver: 1, gold: 2, holo: 3, whale: 2, candle: 1, diamond: 1 };
  // what flies off a token when it lands
  const BITS = { copper: ['chip', 'shell'], silver: ['chip', 'shell', 'leaf'], gold: ['acorn', 'glint', 'chip'], holo: ['star', 'glint', 'flake'], diamond: ['leaf', 'glint'], candle: ['glint', 'leaf'], whale: ['star', 'leaf', 'hazel'] };

  // One token drops into its hollow: squash, chips, a star on the big ones. Returns how hard it hit (0-3).
  function strike(t, st) {
    cells[t.c].classList.remove('roll', 'tense', 'dud');
    const tok = mint(t.c, t.k, t.v), p = centre(t.c), n = filled(), w = t.k === 'coin' ? (t.v >= 2500 ? 3 : t.v >= 500 ? 2 : t.v >= 100 ? 1 : 0) : WEIGHT[tok.tier];
    model[t.c] = t.v;
    kick(tok.el, t.k === 'whale' ? 'rise' : 'strike'); kick(cells[t.c], 'hit'); shove(t.c, w);
    tok.el.style.setProperty('--w', String(w));
    if (st.locked) tok.el.classList.add('locked');
    burst(p.x, p.y + D * 0.15, BITS[tok.tier], 4 + w * 3, { power: D * (1.3 + w * 0.5), life: 560 + w * 120, size: 0.26 + w * 0.03 });
    if (w >= 2) flare(p.x, p.y, 'star', 1.1 + w * 0.25, 520 + w * 80);
    if (t.k === 'whale') sfx('whaleRise');
    else { sfx('strike', { count: n, weight: w, col: t.c }); if (t.k === 'diamond') sfx('diamond', { step: 0 }); }
    if (w >= 2 && t.k !== 'whale') { shake(clamp(D * 0.03 * w, 1.5, 6), 240 + w * 60); bump(); act('hop'); }
    if (t.v > 0) { countTo(tok, 0, t.v, 200 + w * 70); st.total += t.v; }
    setCount(n);
    return t.k === 'whale' ? 0 : w;
  }
  function shove(c, w) {
    if (api.reduced || QUICK || !root.animate) return;
    const r0 = (c / COLS) | 0, c0 = c % COLS, amp = D * (0.05 + 0.035 * w);
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [1, -1], [1, 1]]) {
      const r = r0 + dr, col = c0 + dc; if (r < 0 || r >= ROWS || col < 0 || col >= COLS) continue;
      const n = r * COLS + col, el = tokens[n] ? tokens[n].el : cells[n].classList.contains('dud') ? cells[n].dud : null;
      if (!el || !el.animate) continue;
      const k = dr && dc ? 0.55 : 1, x = dc * amp * k, y = dr * amp * k - amp * 0.6 * k, rot = (dc || (Math.random() < 0.5 ? -1 : 1)) * (4 + w * 3) * k;
      el.animate([{ transform: 'none' }, { transform: `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) rotate(${rot.toFixed(1)}deg)`, offset: 0.3 }, { transform: 'none' }],
        { duration: Math.max(60, (300 + w * 60) * SPD), delay: 40 * SPD, easing: 'cubic-bezier(.3,.7,.4,1)', composite: 'add' });
    }
  }
  // every so often one nut on the board catches the light: gold and crystal often, copper now and then
  const SHINE = { copper: 0.2, silver: 0.4, gold: 0.85, holo: 1, whale: 0.7, candle: 0.6, diamond: 0.6 };
  let lastGlint = 0;
  function glint(t) {
    if (t - lastGlint < 520 || api.reduced || QUICK || root.classList.contains('hold')) return;
    lastGlint = t;
    const live = tokens.filter(Boolean); if (!live.length) return;
    const tok = live[(Math.random() * live.length) | 0];
    if (Math.random() > (SHINE[tok.tier] ?? 0.3)) return;
    const p = centre(tok.c);
    flare(p.x - D * (0.08 + Math.random() * 0.16), p.y - D * (0.1 + Math.random() * 0.18), tok.tier === 'holo' ? 'star' : 'glint', 0.34 + Math.random() * 0.16, 620);
  }
  // gold and crystal landings are events: the picture holds for a beat
  async function impact(w, ctx) { if (w >= 2) await holdSleep(ctx, w === 2 ? 70 : 130, w === 3 ? 160 : 60); }
  // A token turns over and shows a new value (the mushroom's doubling, the moon).
  function flipTo(tok, v, label, ctx, k) {
    const g = gen;
    kick(tok.el, 'flip'); pop(tok.c, label, 'x');
    sfx('double', { k: k || 0 });
    ctx.sleep(130).then(() => {
      if (g !== gen || tokens[tok.c] !== tok) return;
      const from = tok.v, up = setVal(tok, v); countTo(tok, from, v, 220);
      if (up) { const p = centre(tok.c); flare(p.x, p.y, 'star', 1.3, 520); burst(p.x, p.y, ['glint', 'acorn'], 6, { power: D * 1.8 }); sfx('upgrade'); }
    });
  }
  const sync = () => { for (let c = 0; c < CELLS; c++) if (tokens[c] && tokens[c].v !== model[c]) setVal(tokens[c], model[c]); };
  // empty hollows wait (a slow shiver) until they resolve
  const rollOn = () => { for (let c = 0; c < CELLS; c++) if (!tokens[c]) { cells[c].classList.remove('miss', 'dud'); cells[c].classList.add('roll'); } };
  const rollOff = c => { const el = cells[c]; if (el.classList.contains('roll')) { el.classList.remove('roll', 'tense'); kick(el, 'miss'); setDud(c, true); } };

  /* ---------- The squirrel peeking out of an empty hollow (Lidor, 2026-12-04: "גם וגם") ----------
   * He rises out of the board's own hollow (his picture is cut flat under the chest; the hollow's dark inside hides the rest),
   * then sinks back. Never two at once.
   * look: he checks the board. grab: a gold nut landed. duck: the last respin. cheer: a nut landed in HODL. */
  const PEEKS = true;    // redone 2026-12-04: he rises out of the hollow (the first peeks, each in its own hollow, were rejected)
  let peekAt = -1, peekNext = 0;
  function peek(kind, ms, prefer) {
    if (!PEEKS || peekAt >= 0 || QUICK) return;
    const free = []; for (let c = 0; c < CELLS; c++) if (!tokens[c] && !cells[c].classList.contains('roll')) free.push(c);
    if (!free.length) return;
    // nearest to the cell asked for (a neighbour of the nut that landed), or any
    const c = prefer == null ? pick(free) : free.reduce((a, b) => (dist(b, prefer) < dist(a, prefer) ? b : a));
    const im = api.h('div', { class: 'hx-peek' }), clip = api.h('div', { class: 'hx-peek-clip' });
    clip.append(api.h('img', { class: 'hx-peek-im', src: IMG('peek-' + kind), alt: '', draggable: 'false' }));
    im.append(clip, api.h('img', { class: 'hx-peek-rim', src: IMG('hole'), alt: '', draggable: 'false' }));   // the hollow's front rim, over him
    cells[c].append(im); peekAt = c; cells[c].classList.add('peeking'); sfx('peek', { mood: kind });
    { const q = centre(c); burst(q.x, q.y, ['glint', 'leaf', 'acorn'], 7, { up: true, power: D * 1.6, life: 650, size: 0.3 }); }
    const g = gen;
    setTimeout(() => { if (g !== gen || !im.isConnected) return; im.classList.add('out'); setTimeout(() => { im.remove(); cells[c].classList.remove('peeking'); if (peekAt === c) peekAt = -1; }, 360); }, Math.max(300, ms * Math.max(SPD, 0.5)));
  }
  const dist = (a, b) => Math.hypot(((a / COLS) | 0) - ((b / COLS) | 0), (a % COLS) - (b % COLS)) + (a === b ? 9 : 0);
  // now and then, between spins, he checks the board from a random hollow
  function idlePeek(t) {
    if (t < peekNext) return;
    peekNext = t + 7000 + Math.random() * 6000;
    if (root.dataset.phase === 'idle' && !api.reduced) peek('look', 1600);
  }

  /* ---------- Playback of each event ---------- */
  async function playOpen(e, ctx, st) {
    setPhase('open'); setMusic(1);
    rollOn(); sfx('roll');
    await ctx.sleep(760);
    let seen = 0;
    for (let col = 0; col < COLS; col++) {
      const tense = seen === 2;                     // one nut short of HODL with columns still to open
      if (tense) { for (let c = 0; c < CELLS; c++) if (c % COLS >= col && !tokens[c]) cells[c].classList.add('tense'); sfx('tense', { k: col }); act('flinch'); await ctx.sleep(560); }
      else sfx('scan', { col });
      for (let r = 0; r < ROWS; r++) {
        const c = r * COLS + col, t = e.coins.find(q => q.c === c);
        if (!t) { rollOff(c); continue; }
        const w = strike(t, st); seen++; setHero(st.total, true); if (w >= 2) peek('grab', 1100, c);
        if (seen >= 3 && baseFace !== 'stuffed') setBase('stuffed', 'hug');
        await impact(w, ctx); await ctx.sleep(80);
      }
      if (!tense) sfx('miss');
      await ctx.sleep(tense ? 220 : 170);
    }
    st.total = e.total; setHero(st.total, true);
    await ctx.sleep(240);
  }
  async function playClosed(ctx, st) {
    setPhase('closed'); setMusic(0); setBase('sad', 'slump');
    sfx('closed');
    tokens.forEach(t => { if (t) { t.el.classList.add('fade'); cells[t.c].classList.remove('full'); } });
    st.total = 0; setHero(0, true);
    await showCard(ctx, 'c-closed', img('t-closed', 'hx-title'), 900);
    if (st.g === gen) { const had = tokens.map(Boolean); clearBoard(); setCount(0); had.forEach((h, c) => { if (h) setDud(c, true); }); }
  }
  async function playHodl(e, ctx, st) {
    setPhase('hodl'); setMusic(2); setBase('stuffed', 'hug');
    st.locked = true; st.left = e.respins;
    let k = 0;
    for (const t of tokens) if (t) { const tok = t, idx = k; ctx.sleep(idx * 55).then(() => { if (st.g === gen) { tok.el.classList.add('locked'); kick(tok.el, 'pulse'); sfx('lock', { i: idx }); } }); k++; }
    sfx('hodl'); bump();
    showWin(ctx, st);
    for (let i = 0; i < 3; i++) ctx.sleep(560 + i * 120).then(() => { if (st.g === gen) { setLeds(i + 1); kick(leds[i], 'pulse'); } });
    // the title lands on the fourth slab of the signature
    ctx.sleep(520).then(() => {
      if (st.g !== gen) return;
      hold(90); shake(clamp(D * 0.08, 2, 7), 380); act('cheer');
      burst(view.w / 2, view.h * 0.5, ['puff', 'flake', 'leaf'], 26, { power: D * 4, life: 900, size: 0.4 });
    });
    await showCard(ctx, 'c-hodl', img('t-hodl', 'hx-title'), 1000);
    st.max = 3; setLeds(3);
    await ctx.sleep(100);
  }
  async function candleFx(f, ctx, st) {
    const col = f.c % COLS, tok = tokens[f.c];
    sfx('candle');
    const beam = api.h('img', { class: 'hx-beam', src: IMG('beam'), alt: '', style: `left:calc(${col} * var(--cw))` });
    els.board.append(beam);
    if (tok) kick(tok.el, 'pulse');
    const before = st.total, base = centre(15 + col);
    burst(base.x, base.y + D * 0.4, ['glint', 'leaf'], 10, { up: true, spread: 0.5, power: D * 3.5, fall: D * 0.3, life: 700 });
    for (let r = ROWS - 1; r >= 0; r--) {
      await ctx.sleep(80);
      const hit = f.cells.find(h => h.c === r * COLS + col);
      if (!hit || !tokens[hit.c]) continue;
      st.total += hit.v - model[hit.c]; model[hit.c] = hit.v;
      flipTo(tokens[hit.c], hit.v, 'x2', ctx, ROWS - 1 - r);
      const p = centre(hit.c); burst(p.x, p.y, ['glint'], 4, { power: D * 1.4 });
      setHero(st.total, true);
    }
    if (st.total > before) { bump(); act('hop'); await holdSleep(ctx, 60); }
    await ctx.sleep(330);
    beam.remove();
  }
  async function whaleFx(f, ctx, st) {
    const tok = tokens[f.c]; if (!tok) return;
    const to = centre(f.c), others = tokens.filter(t => t && t.c !== f.c && model[t.c] > 0);
    sfx('whale'); act('flinch');
    tok.el.classList.add('pull'); els.board.classList.add('deep');
    for (let k = 0; k < 3; k++) ctx.sleep(k * 260).then(() => { if (st.g === gen) flare(to.x, to.y, 'swirl', 1.6, 700); });
    others.forEach((t, i) => {
      const from = centre(t.c), dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy) || 1, delay = i * 38;
      t.el.style.setProperty('--tx', (dx / len * D * 0.13).toFixed(1) + 'px'); t.el.style.setProperty('--ty', (dy / len * D * 0.13).toFixed(1) + 'px');
      t.el.classList.add('tug');
      if (!api.reduced && !QUICK && root.animate) {  // a copy of the nut itself flies into the king's paws
        const fly = api.h('img', { class: 'hx-fly', src: t.pic.src, alt: '', style: `left:${from.x}px;top:${from.y}px;width:${(D * 0.6).toFixed(0)}px` });
        root.append(fly);
        const a = fly.animate([{ transform: 'translate(-50%,-50%) scale(1)', opacity: 0 }, { opacity: 1, offset: 0.15 }, { transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(.45)`, opacity: 0.9, offset: 0.92 }, { transform: `translate(calc(-50% + ${dx}px),calc(-50% + ${dy}px)) scale(.2)`, opacity: 0 }],
          { duration: Math.max(30, 560 * SPD), delay: delay * SPD, easing: 'cubic-bezier(.5,0,.9,.5)', fill: 'both' });
        a.onfinish = () => fly.remove();
      }
    });
    await ctx.sleep(430 + others.length * 30);
    countTo(tok, 0, f.v, 520);
    st.total += f.v; model[f.c] = f.v; tok.v = f.v;
    setHero(st.total, true);
    await ctx.sleep(540);
    others.forEach(t => t.el.classList.remove('tug'));
    tok.el.classList.remove('pull'); els.board.classList.remove('deep'); kick(tok.el, 'pulse');
    sfx('whaleHit'); shake(clamp(D * 0.07, 2, 7), 360); bump(); act('cheer');
    burst(to.x, to.y, ['star', 'acorn', 'hazel', 'leaf'], 18, { power: D * 3, life: 800, size: 0.34 }); flare(to.x, to.y, 'star', 2, 620);
    pop(f.c, '+' + fmtVal(f.v) + 'x', 'w');
    await holdSleep(ctx, 110, 320);
  }
  async function playRespin(e, ctx, st) {
    const pace = st.pace, was = st.left, last = was === 1;
    // down to the final respin: the squirrel panics until something lands (or the feature ends).
    // It depends only on the counter, never on what the respin will bring.
    root.classList.toggle('last', last);
    if (last) { sfx('heart'); setMusic(3); setBase('panic', 'flinch'); peek('duck', (last ? 1000 : 560) * pace); }
    else { setMusic(2); if (baseFace !== 'stuffed') setBase('stuffed', 'hug'); }
    setLeds(was, was - 1); sfx('tick', { left: was });
    rollOn();
    await ctx.sleep((last ? 1000 : 560) * pace);
    // 1. sprouts grow
    const grows = (e.fx || []).filter(f => f.k === 'grow');
    if (grows.length) {
      for (const f of grows) {
        const tok = tokens[f.c]; if (!tok) continue;
        const add = f.v - model[f.c], from = model[f.c]; st.total += add; model[f.c] = f.v; tok.grows++; tok.v = f.v;
        setPic(tok); countTo(tok, from, f.v, 180); kick(tok.el, 'pulse'); pop(f.c, '+' + fmtVal(add) + 'x', 'd');
        const p = centre(f.c); burst(p.x, p.y, ['leaf', 'glint'], 4, { up: true, power: D * 1.4 });
        sfx('diamond', { step: tok.grows });
        await ctx.sleep(60 * pace);
      }
      setHero(st.total, true);
      await ctx.sleep(110 * pace);
    }
    // 2. new tokens
    const landed = e.landed || [];
    if (!landed.length) sfx('miss');
    for (let col = 0; col < COLS; col++) {
      for (let r = 0; r < ROWS; r++) {
        const c = r * COLS + col; if (tokens[c]) continue;
        const t = landed.find(q => q.c === c);
        if (!t) { rollOff(c); continue; }
        const w = strike(t, st); setHero(st.total, true); peek(w >= 2 ? 'grab' : 'cheer', 1100, c); await impact(w, ctx); await ctx.sleep(120 * pace);
      }
      await ctx.sleep(60 * pace);
    }
    if (landed.length) {
      root.classList.remove('last'); setMusic(2); setLeds(st.max || 3); sfx('refill'); kick(els.hud, 'refill'); if (baseFace !== 'stuffed') setBase('stuffed', 'hop'); else act('hop');
      const h = els.hud.getBoundingClientRect(), b = root.getBoundingClientRect(); burst(h.left - b.left + h.width / 2, h.top - b.top + h.height / 2, ['flake', 'puff'], 8, { power: D * 1.6, life: 700 });
      await ctx.sleep(150 * pace);
    }
    // 3. mushrooms, 4. kings (in the order the book lists them)
    for (const f of e.fx || []) { if (f.k === 'candle') await candleFx(f, ctx, st); else if (f.k === 'whale') await whaleFx(f, ctx, st); }
    sync();
    st.total = e.total; st.left = e.left; st.respins = e.n;
    setHero(st.total, true); showWin(ctx, st);
    setLeds(e.left);
    if (e.left === 0) root.classList.remove('last');
    if (!landed.length) { if (e.left === 0) sfx('lastOut'); await ctx.sleep(190 * pace); }
    await ctx.sleep(130 * pace);
  }
  async function playMoon(e, ctx, st) {
    setPhase('moon'); setMusic(4); setBase('big', 'cheer');
    sfx('moon'); rain(['leaf', 'star', 'acorn', 'glint'], 40, 2400);
    els.board.classList.add('moon');
    for (let i = 0; i < CELLS; i++) ctx.sleep(i * 18).then(() => { if (st.g === gen) kick(tokens[i] ? tokens[i].el : cells[i], 'pulse'); });
    await ctx.sleep(420);
    ctx.sleep(120).then(() => { if (st.g !== gen) return; hold(110); shake(clamp(D * 0.09, 2, 8), 460); burst(view.w / 2, view.h * 0.45, ['star', 'acorn', 'leaf'], 30, { power: D * 5, life: 1100, size: 0.4 }); });
    const card = showCard(ctx, 'c-moon', img('moon', 'hx-bigmoon') + img('t-moon', 'hx-title') + `<span class="dg hx-mx" data-x="${e.x}" style="--mk:${String(e.x).length}"></span>`, 2050);
    const mx = els.card.querySelector('.hx-mx'); if (mx) digits(mx, 'x' + e.x);
    await ctx.sleep(640);
    for (let col = 0; col < COLS; col++) {
      for (let r = ROWS - 1; r >= 0; r--) { const c = r * COLS + col, tok = tokens[c]; if (!tok) continue; model[c] *= e.x; flipTo(tok, model[c], 'x' + e.x, ctx, col); }
      await ctx.sleep(130);
    }
    st.total = e.total;
    setHero(st.total, true); bump(); shake(clamp(D * 0.07, 2, 6), 420);
    showWin(ctx, st);
    await card;
    sync();
    await ctx.sleep(200);
  }

  /* ---------- FIRST FROST: a wheel of rules once HODL starts (front/wheel.js draws it) ---------- */
  async function playFrost(e, ctx, st) {
    setPhase('frost');
    if (window.HODLWheel) await HODLWheel.frost(e, ctx, { strong: ctx.mode === 'frost' && !st.inner, sound: { rise: () => sfx('wheelSpin', { kind: 'frost' }), tick: k => sfx('wheelTick', { kind: 'frost', k }), stop: () => sfx('wheelStop', { kind: 'frost' }), land: big => sfx('wheelLand', { big }) } });
    if (st.g !== gen) return;
    setPhase('hodl'); setRule(e.rule);
    // a snowflake rule: 4 or 5 respins, and the HUD grows to match
    st.max = e.respins; setLedMax(e.respins);
    let k = 0;
    for (const f of e.fx) if (f.k === 'sun') { for (const h of f.cells) { st.total += h.v - model[h.c]; model[h.c] = h.v; if (tokens[h.c]) flipTo(tokens[h.c], h.v, 'x2', ctx, k++); } bump(); await ctx.sleep(420); }
    for (const t of e.landed) { const w = strike(t, st); setHero(st.total, true); await impact(w, ctx); await ctx.sleep(120); }
    for (const f of e.fx) { if (f.k === 'candle') await candleFx(f, ctx, st); else if (f.k === 'whale') await whaleFx(f, ctx, st); }
    sync(); st.total = e.total; st.left = e.respins; setHero(st.total, true); showWin(ctx, st);
    for (let i = 0; i < e.respins; i++) ctx.sleep(i * 90).then(() => { if (st.g === gen) { setLeds(i + 1); kick(leds[i], 'pulse'); } });
    await ctx.sleep(e.respins * 90 + 200);
  }
  /* ---------- WOODPECKER: a wheel of prizes on a big board, or the whole round in the WOODPECKER buy ---------- */
  async function playWood(e, ctx, st) {
    st.hodl = true;                                   // the WOODPECKER buy has no board, but its end is still played
    setPhase('woodpecker'); setMusic(2);
    if (window.HODLWheel) await HODLWheel.woodpecker(e, ctx, { sound: { rise: () => sfx('wheelSpin', { kind: 'woodpecker' }), tick: k => sfx('wheelTick', { kind: 'woodpecker', k }), peck: k => sfx('wheelPeck', { k }), stop: () => sfx('wheelStop', { kind: 'woodpecker' }), land: big => sfx('wheelLand', { big }) } });
    if (st.g !== gen) return;
    const before = e.total - e.win;                  // the board this was won on
    if (Array.isArray(e.round)) {
      // 'hodl' or 'rush': a whole round inside this one, on a fresh board. The board it was won on comes back after.
      const keep = tokens.filter(Boolean).map(t => ({ c: t.c, k: t.k, v: model[t.c], grows: t.grows }));
      clearBoard(); setCount(0); setLeds(0); setLedMax(3); setRule(null);
      heroOff = before;
      const st2 = { g: st.g, total: 0, locked: false, left: 0, respins: 0, hodl: true, pace: st.pace, inner: true, max: 3 };
      await playEvents(e.round, ctx, st2);
      if (st.g !== gen) return;
      heroOff = 0;
      clearBoard();
      for (const k of keep) { const tok = mint(k.c, k.k, k.v); tok.grows = k.grows; if (k.k === 'diamond') setPic(tok); model[k.c] = k.v; tok.el.classList.add('locked'); }
      setCount(keep.length); setLeds(0); setLedMax(3); setPhase('hodl');
    } else {
      bump(); act('cheer');
    }
    st.total = e.total; setHero(st.total, true); showWin(ctx, st);
    await ctx.sleep(300);
  }

  /* ---------- The end of the round: the squirrel reacts; real wins of 10x and more climb through the painted titles ---------- */
  async function climb(e, ctx, st) {
    const g = st.g, w = els.win, titles = ['t-big', 't-mega', 't-ath'], marks = [1000, 5000, 25000];
    setMusic(4); HS.hold(0.05); root.classList.add('winning'); setBase('big', 'cheer');
    w.className = 'hx-win'; w.dataset.tier = '-1'; w.hidden = false; els.winT.removeAttribute('src'); digits(els.winX, '0.00x');
    await ctx.sleep(260);
    let cur = 0, tier = -1;
    const run = async (to, ms) => {                   // count from cur to `to`, ticking
      const from = cur, t0 = now(), dur = Math.max(30, ms * SPD); let lastTick = 0;
      const step = () => {
        if (g !== gen) return;
        const p = clamp((now() - t0) / dur, 0, 1), v = Math.round((from + (to - from) * (1 - Math.pow(1 - p, 2))) / 10) * 10;
        digits(els.winX, fmtHero(p >= 1 ? to : v));
        if (p < 1) { if (now() - lastTick > 62) { lastTick = now(); sfx('winTick', { p: Math.log10(1 + v / 100) / 4 }); } requestAnimationFrame(step); }
      };
      if (api.reduced || QUICK) digits(els.winX, fmtHero(to)); else step();
      cur = to; await ctx.sleep(ms);
    };
    const stampTier = async k => {
      if (g !== gen) return;
      tier = k; w.dataset.tier = String(k); els.winT.src = IMG(titles[Math.min(k, 2)]); kick(els.winT, 'slam'); kick(els.winX, 'bump');
      sfx('winHit', { k: Math.min(k, 3) });
      shake(clamp(D * (0.06 + k * 0.03), 2, 10), 380 + k * 80);
      rain(k >= 2 ? ['acorn', 'star', 'leaf', 'glint'] : ['acorn', 'leaf', 'hazel'], 22 + k * 10, 1500 + k * 200);
      burst(view.w / 2, view.h * 0.55, ['star', 'glint'], 10 + k * 4, { power: D * 4, life: 900, size: 0.4 });
      await holdSleep(ctx, 90 + k * 35, 380 + k * 120);
    };
    for (let k = 0; k < 3; k++) if (e.payout >= marks[k]) { await run(marks[k], [750, 950, 1100][k]); await stampTier(k); }
    if (e.payout > cur) await run(e.payout, 800 + tier * 150);
    if (e.capped) await stampTier(3);
    else { kick(els.winX, 'bump'); sfx('stamp', { ok: true }); burst(view.w / 2, view.h * 0.55, ['acorn', 'glint'], 12, { power: D * 3, life: 800 }); }
    w.classList.add('done');
    await ctx.sleep(1250 + Math.max(0, tier) * 200);
    if (g !== gen) return;
    w.classList.add('out'); await ctx.sleep(260);
    HS.hold(1);
    if (g === gen) { w.hidden = true; root.classList.remove('winning'); }
  }
  async function playFinal(e, ctx, st) {
    if (!st.hodl) return;
    if (st.inner) { setPhase('settled'); root.classList.remove('last'); setLeds(0); await ctx.sleep(500); return; }
    // A result below what the round was played for is shown plainly: no celebration, no climb.
    const x = e.payout / 100, won = x >= (ctx.cost || 1), big = won && (x >= 10 || e.capped), g = st.g;
    setPhase('settled'); root.classList.remove('last'); setLeds(0); setHero(e.payout, true); setMusic(won ? 1 : 0);
    setBase(won ? (big ? 'big' : 'joy') : 'sad', won ? 'cheer' : 'slump');
    ctx.setWin(ctx.units(e.payout), true);
    await ctx.sleep(200);
    let k = 0;
    if (won) {
      for (const t of tokens) if (t) { const tok = t, d = (tok.c % COLS) * 75 + ((tok.c / COLS) | 0) * 18; ctx.sleep(d).then(() => { if (g === gen) kick(tok.el, 'jump'); }); }
      await ctx.sleep(COLS * 75 + 160);
    } else {
      for (const t of tokens) if (t) { const tok = t; ctx.sleep(k * 24).then(() => { if (g === gen) kick(tok.el, 'pulse'); }); k++; }
      await ctx.sleep(k * 24 + 100);
    }
    // every payout is heard (Lidor 2026-12-04: "there is no win sound when I win a little"): the win chord grows with the win,
    // a payout under the bet still gets the small chord; only an empty result gets the soft stamp. A win under the big
    // counter plays its harp-and-bells sound alone (2026-12-05): the stamp's strum on top of it muddied it
    if (won) { bump(); const h = heroAt(); burst(h.x, h.y, ['acorn', 'glint', 'leaf'], 12, { up: true, power: D * 3, life: 900 }); if (big) sfx('stamp', { ok: true }); else sfx('winHit', { k: x >= 5 ? 2 : x >= 2 ? 1 : 0 }); }
    else if (e.payout > 0) sfx('winHit', { k: 0 });
    else sfx('stamp', { ok: false });
    await ctx.sleep(big ? 500 : won ? 1000 : 900);
    if (g !== gen) return;
    if (big) await climb(e, ctx, st);
    setMusic(0);
  }

  async function playEvents(events, ctx, st) {
    for (const e of events) {
      if (!e || st.g !== gen) continue;
      if (e.type === 'open') await playOpen(e, ctx, st);
      else if (e.type === 'closed') await playClosed(ctx, st);
      else if (e.type === 'hodl') { st.hodl = true; await playHodl(e, ctx, st); }
      else if (e.type === 'frost') await playFrost(e, ctx, st);
      else if (e.type === 'respin') await playRespin(e, ctx, st);
      else if (e.type === 'moon') await playMoon(e, ctx, st);
      else if (e.type === 'woodpecker') await playWood(e, ctx, st);
      else if (e.type === 'final') await playFinal(e, ctx, st);
    }
  }

  /* ---------- Rules text ---------- */
  const R = n => `<img src="${IMG(n)}" alt="">`;
  const tierRow = (id, name, range) => `<tr><td>${R(id)}${name}</td><td>${range}</td></tr>`;
  const RULES = `
    <h3>How to play</h3>
    <p>HODL is a hold-and-win game on a board of 20 hollows in a tree (5 columns by 4 rows). Choose a play amount and press PLAY. Every value in the game is a multiple of the play amount: 2x means two times the play amount.</p>
    <h3>The open</h3>
    <p>Each of the 20 hollows either stays empty or gets a nut (a Nut or a Sprouting Acorn). An empty hollow shows a pinecone, an empty shell, a leaf or a stone: these are worth nothing. With fewer than 3 nuts winter comes and the round wins nothing. With 3 or more nuts, HODL starts.</p>
    <h3>HODL</h3>
    <p>Every nut on the board stays in place and the round has 3 respins, shown by the 3 snowflakes. On each respin every empty hollow can get a new nut. If at least one nut lands, the respins go back to 3. If nothing lands, one respin is used up. HODL ends when no respins are left, when all 20 hollows are full, or when the total reaches 10,000x. The round wins the TOTAL: the sum of the values of every nut on the board. The total is shown above the squirrel.</p>
    <h3>Nuts</h3>
    <p>A Nut has one value. Its kind always shows its current value, so a Nut that is doubled can change kind.</p>
    <table class="hx-wt"><thead><tr><th>Nut</th><th>Values it can land with</th></tr></thead><tbody>
      ${tierRow('nut-copper', 'Hazelnut', '0.2x')}
      ${tierRow('nut-silver', 'Walnut', '0.3x')}
      ${tierRow('nut-gold', 'Golden Acorn', '0.4x, 0.5x, 0.6x, 0.8x')}
      ${tierRow('nut-holo', 'Crystal Acorn', '1x and above, up to 100x')}
    </tbody></table>
    <h3>Special nuts</h3>
    <table class="hx-wt"><thead><tr><th>Nut</th><th>What it does</th></tr></thead><tbody>
      <tr><td>${R('sprout-1')}Sprouting Acorn</td><td>Lands with 0.2x, 0.5x, 1x or 2x. At the start of every later respin it grows by the value it landed with.</td></tr>
      <tr><td>${R('mushroom')}Glowing Mushroom</td><td>Lands only during HODL, with 0.2x, 0.5x or 1x of its own. It doubles the value of every other nut in its column.</td></tr>
      <tr><td>${R('king')}Squirrel King</td><td>Lands only during HODL. He takes a value equal to the sum of every other nut on the board and keeps it as his own value.</td></tr>
      <tr><td>${R('moon')}Harvest Moon</td><td>If all 20 hollows are full, the total is multiplied by 3 before it is won (by 5 or 10 under a FIRST FROST rule).</td></tr>
    </tbody></table>
    <h3>Order of effects in one respin</h3>
    <ol>
      <li>Every Sprouting Acorn already on the board grows.</li>
      <li>New nuts land in the empty hollows.</li>
      <li>Each Glowing Mushroom that just landed doubles the other nuts in its column, including nuts that landed on the same respin. If several Mushrooms land together they act one after another, top row first, left to right.</li>
      <li>Each Squirrel King that just landed collects, in the same order. A King collects after the Mushrooms have doubled, and a second King also collects the first one.</li>
      <li>The respin counter is updated.</li>
    </ol>
    <h3>FIRST FROST</h3>
    <p>In a standard round, when HODL starts with 4 or more nuts, the FIRST FROST wheel spins once before the first respin. In NUT RUSH it spins every time HODL starts. The wheel has 100 slices and lands on one rule, which holds until the end of this HODL:</p>
    <table class="hx-wt"><thead><tr><th>Rule</th><th>Slices</th><th>What it does</th></tr></thead><tbody>
      <tr><td>Mushroom</td><td>24</td><td>A Glowing Mushroom lands at once in an empty hollow.</td></tr>
      <tr><td>Fast Sprouts</td><td>18</td><td>Every Sprouting Acorn grows by twice the value it landed with.</td></tr>
      <tr><td>Big Moon</td><td>12</td><td>The Harvest Moon multiplies a full board by 5 instead of 3.</td></tr>
      <tr><td>Winter Sun</td><td>12</td><td>Every nut on the board doubles at once.</td></tr>
      <tr><td>Fat Squirrel</td><td>9</td><td>A Squirrel King lands at once and collects.</td></tr>
      <tr><td>Nut Bag</td><td>9</td><td>3 Nuts land at once in empty hollows.</td></tr>
      <tr><td>Huge Moon</td><td>5</td><td>The Harvest Moon multiplies a full board by 10 instead of 3.</td></tr>
      <tr><td>Two Mushrooms</td><td>4</td><td>2 Glowing Mushrooms land at once.</td></tr>
      <tr><td>+1 Snowflake</td><td>4</td><td>HODL has 4 respins instead of 3.</td></tr>
      <tr><td>Big Nut Bag</td><td>2</td><td>5 Nuts land at once.</td></tr>
      <tr><td>+2 Snowflakes</td><td>1</td><td>HODL has 5 respins instead of 3.</td></tr>
    </tbody></table>
    <p>Nuts that land at once are placed in empty hollows chosen at random, Mushrooms then double their columns, and a King then collects. When a nut lands on a respin, the respins go back to the full count (3, 4 or 5).</p>
    <h3>WOODPECKER</h3>
    <p>In a standard round, when HODL ends with 15 or more nuts on the board, the woodpecker spins his wheel once. In NUT RUSH and FIRST FROST he comes when the board is full. His wheel has 100 slices and lands on one prize, added to the total:</p>
    <table class="hx-wt"><thead><tr><th>Prize</th><th>Slices</th></tr></thead><tbody>
      <tr><td>2x</td><td>30</td></tr><tr><td>3x</td><td>20</td></tr><tr><td>5x</td><td>14</td></tr><tr><td>10x</td><td>10</td></tr>
      <tr><td>A HODL that opens with 6 nuts</td><td>9</td></tr><tr><td>25x</td><td>6</td></tr><tr><td>A free NUT RUSH</td><td>4</td></tr>
      <tr><td>50x</td><td>3</td></tr><tr><td>100x</td><td>2</td></tr><tr><td>250x</td><td>1</td></tr><tr><td>1000x, the Winter King</td><td>1</td></tr>
    </tbody></table>
    <p>A HODL or a free NUT RUSH is played as a round of its own on a fresh board, with its own FIRST FROST wheel and no woodpecker. What it wins is added to the total, and then the board comes back.</p>
    <h3>Buy features</h3>
    <p><b>NUT RUSH</b> is played for 50x the play amount. The open lands at least 6 nuts, so HODL always starts and FIRST FROST always spins. The rules and the values are the same; nuts and special nuts land more often than in a standard round.</p>
    <p><b>FIRST FROST</b> is played for 65x the play amount. It is a NUT RUSH whose wheel holds only the strong rules: +1 Snowflake (30 slices), Winter Sun (25), Fat Squirrel (15), Huge Moon (15), Fast Sprouts (10) and +2 Snowflakes (5).</p>
    <p><b>WOODPECKER</b> is played for 24x the play amount. There is no board: the woodpecker spins his wheel once and the round wins the prize.</p>
    <h3>Max win</h3>
    <p>The most a round can win is 10,000x the play amount. If the total reaches 10,000x the round ends at once and wins 10,000x.</p>`;

  LZ.boot({
    id: 'hodl', title: 'HODL', tagline: 'Diamond Paws. Hold every nut.', rtp: '96.30',
    layout: 'bar', shell: 2, celebrate: false,
    logo: '<img src="assets/logo.webp" alt="HODL">',
    modes: [
      { name: 'base', label: 'Standard', cost: 1, maxWin: 10000 },
      { name: 'bull', kind: 'feature', label: 'NUT RUSH', cost: 50, maxWin: 10000, blurb: 'The open lands at least 6 nuts, so HODL always starts.', confirmTitle: 'Start a NUT RUSH?', confirmLabel: 'Start' },
      { name: 'frost', kind: 'feature', label: 'FIRST FROST', cost: 65, maxWin: 10000, blurb: 'HODL always starts, and FIRST FROST spins a wheel of strong rules only.', confirmTitle: 'Start a FIRST FROST?', confirmLabel: 'Start' },
      { name: 'woodpecker', kind: 'feature', label: 'WOODPECKER', cost: 24, maxWin: 10000, blurb: 'The woodpecker spins his wheel: 2x to 1000x, a HODL or a free NUT RUSH.', confirmTitle: 'Spin the WOODPECKER?', confirmLabel: 'Spin' }
    ],
    featureName: 'HODL', statLabel: 'HODLs',
    playLabel: 'PLAY', busyLabel: 'LIVE',
    rules: RULES,
    preload: ['assets/intro.jpg', 'assets/logo.webp', 'assets/floor-w.webp', 'assets/floor-t.webp', 'assets/bar-frame.webp', 'assets/bar-plaque.webp', 'assets/bar-plaque-sq.webp', 'assets/bar-spin.webp', 'assets/bar-btn.webp', 'assets/bar-i-spin.webp', 'assets/trunk.webp', 'assets/hole.webp', 'assets/hole-lit.webp', 'assets/hero-miser3d.webp', 'assets/nut-copper.webp', 'assets/nut-silver.webp', 'assets/sprout-1.webp', 'assets/snow-off.webp'],
    mount(st, a) {
      api = a; stage = st;
      const app = document.getElementById('lzApp'); if (app) app.classList.add('hx-app');
      const intro = document.getElementById('lzIntro'); if (intro) intro.classList.add('hx-intro');
      build(); els.logo = logoEl(); setLedMax(3); layout();
      if (window.HODLWheel) HODLWheel.mount(root);
      document.addEventListener('click', e => { if (e.target.closest && e.target.closest('button')) sfx('click'); }, true);
      { const y = document.getElementById('lzBuyYes'); if (y) y.addEventListener('click', () => { sfx('buyConfirm'); HS.loadRest(); }); }
      document.addEventListener('visibilitychange', () => HS.pause(document.hidden));
      if ('ResizeObserver' in window) new ResizeObserver(layout).observe(stage); else window.addEventListener('resize', layout);
      resetStage();
      requestAnimationFrame(frame);
    },
    reset: resetStage,
    onStart() { HS.wake(); HS.start(); HS.ambience(true); setTimeout(() => HS.loadRest(), 1500); },
    async play(events, ctx) {
      SPD = ctx.speed(); QUICK = SPD < 0.12; root.style.setProperty('--spd', String(SPD));
      resetStage();
      const st = { g: gen, total: 0, locked: false, left: 0, respins: 0, hodl: false, pace: 1, inner: false, max: 3 };
      const nResp = events.filter(e => e && e.type === 'respin').length;
      st.pace = nResp > 20 ? 0.7 : nResp > 13 ? 0.85 : 1;
      await playEvents(events, ctx, st);
      setMusic(0);
      return { feature: st.hodl };
    },
    idle() { setPhase('idle'); setMusic(0); HS.hold(1); root.classList.remove('last', 'winning'); if (baseFace !== 'idle') setBase('idle', 'settle'); }
  });
  // oneRow: a short wide screen keeps the one centred row of the desktop, not the column at the side (Lidor, 2026-12-09)
  // the studio's shared bet bar (LZ.Bar, approved for every game 2026-12-02): only the accent is ours, the acorn gold
  if (LZ.Bar) bar = LZ.Bar.attachShell({ accent: '#f2c14e', oneRow: 640, onLayout: () => { if (root) layout(); } });
})();
