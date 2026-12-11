/* Rock Chompers: the stage and the playback of a round (v3: a 7x7 cluster slot with tumbles, stone-face CHOMPERS
 * and the TOTEM WHEEL). The shell (lz-core.js) owns the wallet, the amounts, the modes and settling. This file draws
 * the canyon, the board and everything on it, and plays back the events of the book it is given. Nothing here decides
 * a result: the boards, the wins, the meals and the wheel's stop all come from the book. */
(() => {
  'use strict';
  const R = window.RC, S = window.RCSound, A = window.RC_ASSETS || {};
  const TAU = Math.PI * 2, N = 7;
  const V4 = !!A.v4;                                     // Scrap Chompers (v4): the scrapyard world on the same math (tools/build-v4.mjs)
  const HERO_AR = A.hero ? A.hero[0] / A.hero[1] : .644;   // the hero's width / height
  if (V4) document.documentElement.classList.add('rc-v4');
  // v4: the board's frame as its picture was built (11.12, tools/build-frame.mjs): the clear edge around the iron (INK), the
  // foot rail's middle and height (HUDF: the win and the spins are written on it), where the top rail starts (BEAM), the
  // iron's foot (FOOT). The numbers after || are those of the frame of 7.12, for a manifest without them
  const INK = A.v4ink || { l: .0321, t: .0121, r: .0321, b: .0171 }, HUDF = A.v4hud || { y: .965, h: .067 };
  const BEAM = A.v4beam != null ? A.v4beam : .04, FOOT = A.v4ink ? 1 - INK.b : .985;
  let api = null, cv = null, c = null, W = 0, H = 0, DPR = 1, L = null, last = 0, T = 0;
  let cook = null, hurry = false, busy = false, roundCtx = null, quick = false;

  /* ---------- Values shown on screen and in the rules (the math is in math/game.mjs) ---------- */
  const TILE = { peb: 't-peb', tur: 't-tur', grn: 't-grn', rub: 't-rub', tooth: 't-tooth', idol: 't-idol', crown: 't-crown', W: 't-W', G: 't-G' };
  const SYMS = ['peb', 'tur', 'grn', 'rub', 'tooth', 'idol', 'crown'];
  const NAMES = V4 ? { peb: 'Bolt', tur: 'Spring', grn: 'Copper coil', rub: 'Fuse', tooth: 'Light bulb', idol: 'Circuit chip', crown: 'Motor' }
    : { peb: 'Pebbles', tur: 'Turquoise', grn: 'Green pepper', rub: 'Ruby', tooth: 'Pearl tooth', idol: 'Gold idol', crown: 'Emerald crown' };
  const PAY = {
    peb: [10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 250], tur: [15, 20, 25, 30, 40, 50, 75, 100, 150, 250, 500],
    grn: [15, 20, 25, 30, 40, 50, 75, 100, 150, 250, 500], rub: [20, 25, 30, 40, 50, 75, 100, 150, 250, 500, 750],
    tooth: [25, 30, 40, 50, 75, 100, 150, 250, 400, 750, 1000], idol: [25, 40, 50, 75, 100, 150, 250, 400, 500, 1000, 2000],
    crown: [50, 75, 100, 150, 250, 400, 500, 750, 1250, 2500, 5000] };
  const SCALE = 2.1;
  // the totem wheel: 20 prizes, two in each painted segment, clockwise from the top (the same list as math/game.mjs)
  const WHEEL = [{ k: 'win', x: 5000 }, { k: 'win', x: 100 }, { k: 'night', seed: 8 }, { k: 'win', x: 150 }, { k: 'win', x: 300 },
    { k: 'night', seed: 16 }, { k: 'win', x: 120 }, { k: 'win', x: 750 }, { k: 'win', x: 110 }, { k: 'night', seed: 12 },
    { k: 'win', x: 2500 }, { k: 'win', x: 140 }, { k: 'win', x: 200 }, { k: 'night', seed: 24 }, { k: 'win', x: 175 },
    { k: 'win', x: 400 }, { k: 'win', x: 1000 }, { k: 'night', seed: 32 }, { k: 'win', x: 250 }, { k: 'win', x: 500 }];
  const WSTEP = TAU / WHEEL.length, wAng = k => (k - .5) * WSTEP;
  const TIERS = [4, 12, 20, 40];                         // x the round's price: SPICY, SCORCHER, INFERNO, VOLCANIC
  const TITLES = ['t-spicy', 't-scorcher', 't-inferno', 't-volcanic'];
  // ASSEMBLY LINE (Lidor, 7.12): the robots' prizes (x the play amount, the same list as LINE in math/game.mjs), and the
  // metal each robot comes alive in. The clip is painted in copper; the other metals are the same frames recoloured
  const LINE_PRIZE = [25, 100, 500, 2500];
  const LINE_TINT = ['grayscale(.92) brightness(1.08) contrast(1.12)', 'none', 'hue-rotate(24deg) saturate(1.6) brightness(1.2)', 'hue-rotate(250deg) saturate(1.5) brightness(1.12)'];
  // where each part sits on the blueprint (ln-bp, read off its painting): its centre, and its width (w) or height (h), as
  // parts of the blueprint. 0 head, 1 body, 2 left arm, 3 right arm, 4 legs. Drawn arms first, the head last
  const PART_AT = [{ x: .5, y: .29, w: .62 }, { x: .5, y: .69, w: .47 }, { x: .14, y: .72, h: .42 }, { x: .86, y: .72, h: .42 }, { x: .5, y: .9, w: .6 }];
  const PART_ORDER = [2, 3, 4, 1, 0];

  /* ---------- Scene state ---------- */
  // cells[x][y]: { s: symbol | null, y: drawn row (falls), a: alpha, k: scale, hl: highlight } ; chomps: the faces on the board
  const cells = Array.from({ length: N }, () => Array.from({ length: N }, () => ({ s: null, y: 0, a: 1, k: 1, hl: 0, sx: 1, sy: 1, lift: 0, gl: Math.random() * 6 })));
  const mult = Array.from({ length: N }, () => Array(N).fill(0));
  const multPop = Array.from({ length: N }, () => Array(N).fill(1));
  let chomps = [];
  const faces = { forEach: f => chomps.forEach(f) };    // the celebrations make every face on the board jump
  const scene = { winDim: 0, antic: 0,
    night: 0, shake: 0, flash: 0, dark: 0, kick: 0,
    haul: 0, haulPop: 1, haulShow: false, total: 0, totalShow: false, totalPop: 1, spins: 0, spinNow: 0,
    title: null, labels: [], flyers: [], reaper: null, cartLevel: 0, cartPop: 1, chili: null, bird: null,
    wheel: null, win: 0, winA: 0, winPop: 1,
    fire: 0, frenzy: 0, leaving: [], anticCol: {},       // v4: the furnace's light, the press's heat, the old board falling out, a tense column
  };
  const pop = (o, k = 1.15, key = 'sx', key2 = 'sy') => { o[key] = k; o[key2] = 2 - k; R.tween(o, { [key]: 1, [key2]: 1 }, 380, R.E.elastic); };
  // ---------- v4 motion (Lidor, 7.12: "take a lot of inspiration from ANVIL HEART", he approved all 8 points) ----------
  // scrap metal falls under gravity, stretches with its speed and leaves a short smear; it lands with weight: squashes from its
  // feet, springs back, hops a hair and settles. A hard landing (the press) flashes it white-hot for an instant
  function land4(t, hard = .8) {
    if (api.reduced) return;
    t.sq = hard; R.tween(t, { sq: 0 }, hurry ? 220 : 460, R.E.elastic);
    if (!hurry) { t.hb = .05 * hard; t.hop = 1; R.tween(t, { hop: 0 }, 200, R.E.lin); }
    if (hard >= 1) { t.heat = Math.min(1, hard - .3); R.tween(t, { heat: 0 }, 300, R.E.out); }
  }
  const calm = t => { t.sq = 0; t.hop = 0; t.heat = 0; };
  const flare = k => { scene.fire = Math.max(scene.fire, k); };   // the furnace on the left flares up

  /* ---------- Layout ---------- */
  function layout() {
    const r = cv.parentElement.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height); DPR = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const land = W / H >= 1.15, tiny = H < 260;
    if (V4) return layout4(land, tiny);
    let gs, gx, gy;
    if (land) {
      gs = Math.min(H * .9, W * .5); gx = W * .45 - gs / 2; gy = Math.max(H * .045, (H - gs) / 2);   // Lidor, 28.11: the board sits in the middle of the screen (29.11: "no, put it back up")
      L = { land, tiny, cook: { x: W * .84, y: H * .99, h: H * .64 }, cart: { x: W * .83, y: H * .97, w: W * .1 },
        logo: { x: W * .1, y: H * .115, w: Math.min(W * .19, H * .34) }, title: { x: gx + gs / 2, y: H * .45, w: Math.min(W * .56, H * 1.05) },
        winHud: { x: gx + gs * .24, y: gy + gs * HUDF.y, h: Math.min(H * .06, gs * HUDF.h * .92) }, nightHud: { x: gx + gs * .76, y: gy + gs * HUDF.y, h: Math.min(H * .05, gs * HUDF.h * .8) },
        meter: { x: W * .1, y: H * .6, h: H * .66 } };
    } else {
      const S2 = Math.max(44, Math.min(52, innerHeight * .06)), feet = H - Math.max(0, 1.15 * S2 - 34) - 4;
      const logoW = Math.min(W * .42, 200), logoH = logoW * .551, logoTop = 4 + S2 + 2;
      const signW = Math.min(W * .45, 210), signH = signW / 2.45, signTop = logoTop + logoH * .9 + 2;
      const top = signTop + signH + 4, avail = feet - top;
      // two ways to lay it out; the one with the bigger board wins: the two beside the board, or above it
      const gsSide = Math.min(W * .985, avail), gsAbove = Math.min(W * .985, avail - 90), side = gsSide > gsAbove + 8;
      gs = side ? gsSide : gsAbove; gx = (W - gs) / 2;
      gy = feet - gs;
      const row = gy - top;
      const mh = side ? Math.min(gs * .85, gx * 1.6 / .403) : row * 1.04, ch = side ? Math.min(gs * .7, gx * 1.9 / HERO_AR) : row * (V4 ? .95 : 1.12) + gs * .07;
      L = { land, tiny, signW, signTop,
        cook: side ? { x: W - ch * HERO_AR * .42, y: gy + gs, h: ch } : { x: W * .8, y: gy + gs * .07, h: ch }, cart: { x: W * .8, y: feet, w: W * .26 },
        logo: { x: W * .5, y: logoTop + logoH * .3, w: logoW }, title: { x: W / 2, y: gy + gs * .45, w: W * .92 },
        winHud: { x: gx + gs * .3, y: gy + gs * HUDF.y, h: Math.min(gs * .07, gs * HUDF.h * .92) }, nightHud: { x: gx + gs * .74, y: gy + gs * HUDF.y, h: Math.min(gs * .055, gs * HUDF.h * .8) },
        meter: side ? { x: Math.max(mh * .403 * .5 + 2, gx * .45), y: gy + gs * .55, h: mh } : { x: W * .2, y: top + row * .52 + gs * .02, h: mh } };
    }
    const pad = gs * .125;                                   // the carved frame around the 7x7 floor
    const gp = V4 && A.v4pad;                              // v4: the iron frame's opening, measured by tools/build-v4.mjs
    L.grid = gp ? { x: gx, y: gy, s: gs, ix: gx + gs * gp.l, iy: gy + gs * gp.t, cs: gs * (1 - gp.l - gp.r) / N }
      : { x: gx, y: gy, s: gs, ix: gx + pad, iy: gy + pad, cs: (gs - pad * 2) / N };
    L.board = { x: gx, y: gy, w: gs, h: gs };
    L.fw = L.grid.cs * 1.6;                                   // the size the effects scale with
    place();
  }
  // Lidor, 28.11: "give them a place of honour, bigger and more dignified". On a phone the bar is two rows: BALANCE and WIN
  // as two big carved plaques on the two sides of the round button, and under the button the - / amount / + row.
  // The pieces are moved into that layout on a phone and back to the bar's own layout on a wide screen.
  let pbar = null, home = null, socialWords = () => {};
  // 8.12, the compactor's windows on a wide screen: each amount as big as the window's height allows, shrunk (--fit) only
  // when a long one would run past the window's sides; again whenever an amount changes
  const fitObs = new WeakSet();
  function fitBar(boxes) {
    const fit = (box) => { const b = box && box.querySelector('b'); if (!b) return; b.style.setProperty('--fit', '1');
      const room = box.clientWidth - 4, need = b.scrollWidth; if (need > room && room > 0) b.style.setProperty('--fit', (room / need * .97).toFixed(3)); };
    for (const box of boxes) { if (!box) continue; fit(box);
      const b = box.querySelector('b'); if (b && !fitObs.has(b)) { fitObs.add(b); new MutationObserver(() => { if (!pbar) fit(box); }).observe(b, { childList: true, characterData: true, subtree: true }); } }
  }
  function placeBar() {
    const panel = document.querySelector('.lz-panel'), wallet = document.getElementById('lzWallet'), win = document.getElementById('lzWinBox');
    const spin = document.querySelector('.rc-spin'), minus = document.getElementById('lzMinus'), plus = document.getElementById('lzPlus');
    const amt = document.querySelector('.lz-amount');
    if (!L || !panel || !wallet || !win || !spin) return;
    if (!home) home = { wallet: wallet.parentElement, win: win.parentElement, spinw: spin.parentElement, bc: minus && minus.parentElement };
    const phone = !L.land || !!L.tinyBar;                    // a phone, and the small popout (11.12): the plates
    if (phone && !pbar) {
      pbar = document.createElement('div'); pbar.className = 'rc-pbar'; pbar.style.setProperty('display', 'flex', 'important');
      const r1 = document.createElement('div'); r1.className = 'rc-pbar-top';
      const r2 = document.createElement('div'); r2.className = 'rc-pbar-bet';
      wallet.classList.add('rc-plaque'); win.classList.add('rc-plaque');
      r1.append(wallet, spin, win);
      if (minus && amt && plus) r2.append(minus, amt, plus);
      pbar.append(r1, r2); panel.append(pbar);
      document.documentElement.classList.add('rc-phonebar');
    } else if (!phone && pbar) {
      wallet.classList.remove('rc-plaque'); win.classList.remove('rc-plaque');
      home.wallet.prepend(wallet); home.win.prepend(win); home.spinw.prepend(spin);
      if (home.bc && minus && amt && plus) { home.bc.prepend(minus); home.spinw.append(amt); home.bc.append(plus); }
      pbar.remove(); pbar = null;
      document.documentElement.classList.remove('rc-phonebar');
    }
    if (!pbar) { fitBar([wallet, win, amt]); return; }
    // the amounts: as big as fits (up to 22px), the same size on both plaques
    const nums = [wallet, win].map(b => b.querySelector('b')).filter(Boolean);
    // 11.12: measured against the plate's window (its box without the padding): on a 360px phone the balance ran over the rim
    const room = b => { const cs = getComputedStyle(b); return b.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); };
    for (let f = L.tinyBar ? 13 : 22; f >= (L.tinyBar ? 10 : 12); f--) { nums.forEach(n => n.style.fontSize = f + 'px'); if (nums.every(n => n.offsetWidth <= room(n.closest('.rc-plaque') || n.parentElement) + 1)) break; }
    const ab = amt && amt.querySelector('b');
    if (ab) { if (L.tinyBar) { for (let f = 12; f >= 9; f--) { ab.style.fontSize = f + 'px'; if (ab.offsetWidth <= room(amt) + 1) break; } } else ab.style.fontSize = ''; }
  }
  addEventListener('resize', () => requestAnimationFrame(placeBar));
  function place() {
    const st = document.querySelector('.rc-stagebox');
    requestAnimationFrame(placeBar); setTimeout(placeBar, 300);
    socialWords();
    if (st) { st.dataset.land = L.land ? '1' : '0'; st.dataset.tiny = L.tiny ? '1' : '0'; st.dataset.one = L.one ? '1' : '0'; if (!L.one && L.land) document.documentElement.classList.remove('rc-buyopen'); }
    // Lidor, 28.11: the two buy signs bigger, centred in the space right of the board
    if (st && L.buy && (!L.land || L.one)) { st.style.setProperty('--rc-buyx', L.buy.x + 'px'); st.style.setProperty('--rc-buyy', L.buy.y + 'px'); st.style.setProperty('--rc-buyw', L.buy.w + 'px'); }
    if (st && L.land && L.signs) { st.style.setProperty('--rc-signx', L.signs.x + 'px'); st.style.setProperty('--rc-signw', L.signs.w + 'px'); }
    else if (st && L.land) { const right = L.grid.x + L.grid.s, space = (L.stage ? L.stage.x + L.stage.w : W) - right, sw = Math.min(space * .78, H * (L.side ? .42 : .36), L.side ? 380 : 330); st.style.setProperty('--rc-signx', (right + space / 2) + 'px'); st.style.setProperty('--rc-signw', sw + 'px'); }
    const cb = document.querySelector('.rc-cookbox');
    if (cb) { const h = L.cook.h, w = h * .6; Object.assign(cb.style, { left: (L.cook.x - w * .5) + 'px', top: (L.cook.y - h) + 'px', width: w + 'px', height: Math.min(h, H - (L.cook.y - h)) + 'px' }); }
  }
  const cellXY = (x, y) => [L.grid.ix + (x + .5) * L.grid.cs, L.grid.iy + (y + .5) * L.grid.cs];

  /* ---------- Drawing ---------- */
  /* ---------- The waterfalls flow (standard 5.7: continuous motion in code, 60fps) ----------
     Each fall's own shape is read once from the painting (its bright water pixels), and streaks of light run down
     through that shape every frame. Same places by day and by night (the night picture was painted from the day one). */
  const FALLS = [[.05, .31, .18, .86], [.80, .32, .94, .88]];        // x0, y0, x1, y1 of each fall, as parts of bg-mid
  const falls = {};
  function fallMasks(name, night) {
    const im = R.img(name); if (!im || falls[name]) return falls[name];
    const iw = im.width, ih = im.height, out = [];
    for (const [x0, y0, x1, y1] of FALLS) {
      const sx = Math.round(x0 * iw), sy = Math.round(y0 * ih), sw = Math.round((x1 - x0) * iw), sh = Math.round((y1 - y0) * ih);
      const w = Math.round(sw / 3), h = Math.round(sh / 3);           // a third of the picture's size is plenty for a soft mask
      const m = document.createElement('canvas'); m.width = w; m.height = h;
      const mc = m.getContext('2d', { willReadFrequently: true }); mc.drawImage(im, sx, sy, sw, sh, 0, 0, w, h);
      let d; try { d = mc.getImageData(0, 0, w, h); } catch (x) { return (falls[name] = []); }
      const p = d.data, t0 = night ? .42 : .74, t1 = night ? .66 : .9;
      for (let i = 0; i < p.length; i += 4) {
        const r = p[i], gg = p[i + 1], b = p[i + 2], l = (r * .3 + gg * .55 + b * .15) / 255;
        let a = Math.max(0, Math.min(1, (l - t0) / (t1 - t0)));
        if (b < r - 6 || b < gg - 20) a = 0;                            // water is white-blue: not the sky, sun or moss
        p[i] = p[i + 1] = p[i + 2] = 255; p[i + 3] = a * 255;
      }
      mc.putImageData(d, 0, 0);
      // the streaks: thin vertical lines of light, a texture twice the fall's height that scrolls down
      const st = document.createElement('canvas'); st.width = w; st.height = h * 2;
      const sc = st.getContext('2d');
      for (let q = 0; q < w * 2.6; q++) {
        const x = Math.random() * w, y = Math.random() * h, len = h * (.08 + Math.random() * .25), a = .25 + Math.random() * .55;
        const gr = sc.createLinearGradient(0, y, 0, y + len);   // station:ok: a streak of falling water, the waterfall's own art in motion gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(.5, 'rgba(255,255,255,' + a + ')'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        sc.fillStyle = gr; sc.fillRect(x, y, .6 + Math.random() * 1.4, len); sc.fillRect(x, y + h, .6 + Math.random() * 1.4, len); if (y + len > h) sc.fillRect(x, y - h, .6 + Math.random() * 1.4, len);
      }
      const work = document.createElement('canvas'); work.width = w; work.height = h;
      out.push({ m, st, work, w, h, x0, y0, x1, y1, sp: .9 + Math.random() * .25 });
    }
    return (falls[name] = out);
  }
  function drawFalls(name, alpha) {
    const im = R.img(name), fs = fallMasks(name, name !== 'bg-mid'); if (!im || !fs || alpha <= .01) return;
    const iw = im.width, ih = im.height, k = Math.max(W / iw, H / ih) * 1.06, w = iw * k, h = ih * k;
    const ox = (W - w) / 2 + Math.sin(T * .05) * W * .012, oy = (H - h) / 2 + Math.cos(T * .07) * H * .004;
    for (const f of fs) {
      const wc = f.work.getContext('2d'), off = (T * f.sp * f.h) % f.h;
      wc.globalCompositeOperation = 'copy'; wc.drawImage(f.st, 0, off - f.h);
      wc.globalCompositeOperation = 'destination-in'; wc.drawImage(f.m, 0, 0);
      c.globalAlpha = alpha * .9; c.globalCompositeOperation = 'lighter';
      c.drawImage(f.work, ox + f.x0 * w, oy + f.y0 * h, (f.x1 - f.x0) * w, (f.y1 - f.y0) * h);
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    }
    // the night's painted lanterns glow and flicker
    if (name !== 'bg-mid') {
      const gl = R.img('fx-flash');
      if (gl) for (const [lx, ly, ph] of [[.044, .30, 0], [.065, .545, 1.7], [.92, .29, 3.1], [.944, .54, 4.4]]) {
        c.globalCompositeOperation = 'lighter'; c.globalAlpha = alpha * (.35 + .15 * Math.sin(T * 7 + ph) + .08 * Math.sin(T * 17 + ph * 2));
        const s = h * .09; c.drawImage(gl, ox + lx * w - s / 2, oy + ly * h - s / 2, s, s);
      }
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
    }
  }
  function bg() {
    const n = scene.night, drift = Math.sin(T * .05) * W * .012;
    const cover = (name, par, alpha = 1) => {
      const im = typeof name === 'string' ? R.img(name) : name; if (!im) return;
      const iw = im.videoWidth || im.width, ih = im.videoHeight || im.height;
      const k = Math.max(W / iw, H / ih) * 1.06, w = iw * k, h = ih * k;
      c.globalAlpha = alpha; c.drawImage(im, (W - w) / 2 + drift * par, (H - h) / 2 + Math.cos(T * .07) * H * .004 * par, w, h); c.globalAlpha = 1;
    };
    cover('bg-far', .4, 1); if (n > 0) cover('bg-far-night', .4, n);
    cover('bg-mid', 1, 1);
    if (n > 0) cover('bg-mid-night', 1, n);
    c.globalAlpha = .05; c.fillStyle = '#0f1a0c'; c.fillRect(0, 0, W, H); c.globalAlpha = 1;   // the canyon steps back
    if (scene.dark > 0) { c.globalAlpha = scene.dark; c.fillStyle = '#120a12'; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
    if (scene.tint && scene.title) { c.globalAlpha = scene.tintA * (.8 + .2 * Math.sin(T * 6)); c.globalCompositeOperation = 'lighter'; c.fillStyle = scene.tint; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
  }
  function fg() {
    const im = R.img('fg'); if (!im) return;
    const k = Math.max(W / im.width, H / im.height) * 1.04, w = im.width * k, h = im.height * k;
    c.save(); c.translate(W / 2, H / 2); c.rotate(Math.sin(T * .6) * .004); c.drawImage(im, -w / 2 + Math.sin(T * .4) * 4, -h / 2 + Math.sin(T * .5) * 3, w, h); c.restore();
  }
  function nine(im, x, y, w, h, cut, d) {
    const W0 = im.width, H0 = im.height, sx = [0, cut, W0 - cut, W0], sy = [0, cut, H0 - cut, H0];
    const dx = [x, x + d, x + w - d, x + w], dy = [y, y + d, y + h - d, y + h];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) c.drawImage(im, sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], dx[i], dy[j], dx[i + 1] - dx[i], dy[j + 1] - dy[j]);
  }
  function drawGrid() {
    const g = L.grid, im = R.img('grid');
    if (scene.antic) R.draw(c, 'fx-flash', g.x + g.s / 2, g.y + g.s / 2, g.s * (1.5 + .08 * Math.sin(T * 9)), { alpha: .35 + .2 * Math.sin(T * 9), add: true });
    R.draw(c, 'grid-halo', g.x + g.s / 2, g.y + g.s / 2 + g.s * .02, g.s * 1.33);   // a soft dark halo, so the board sits in the night
    if (im) c.drawImage(im, g.x, g.y, g.s, g.s);
    const cs = g.cs;
    // multipliers left by the faces sit under the stones
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if (mult[x][y]) {
      const [px, py] = cellXY(x, y), p = multPop[x][y];
      R.draw(c, 'fx-flash', px, py, cs * 1.6 * p, { alpha: .45 + .2 * Math.sin(T * 5 + x + y), add: true });
      R.draw(c, 'mplate', px, py, cs * 1.12 * p, { alpha: 1 });
    }
    // the stones and gems
    c.save(); c.beginPath(); c.rect(g.ix, g.iy - cs * .02, cs * N, cs * N + cs * .04); c.clip();
    if (V4) {
      furnaceLight(false);
      for (const q of scene.leaving) R.draw(c, TILE[q.s], g.ix + (q.x + .5) * cs, g.iy + (q.y + .5) * cs, cs * .94, { sx: .92, sy: 1.12 });   // the old board falls out below
      for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) drawCell4(x, cells[x][y], cs);
      furnaceLight(true);
    } else
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
      const t = cells[x][y];
      if (t.old) { const oy = t.y + N; if (oy >= N) t.old = null; else R.draw(c, TILE[t.old], g.ix + (x + .5) * cs, g.iy + (oy + .5) * cs, cs * .94); }
      if (!t.s || t.a <= .01) continue;
      // at rest the stones breathe and glint a little (nothing on the stage stands still)
      const px = g.ix + (x + .5) * cs, py = g.iy + (t.y + .5) * cs + (busy ? 0 : Math.sin(T * 1.6 + x * .8 + y * 1.1) * cs * .02);
      const k = t.k, w = cs * .94 * k, foot = (1 - (t.sy || 1)) * w * .5, ly = py + foot + (t.lift || 0) * cs;
      if (t.hl > .01) R.draw(c, 'fx-flash', px, ly, cs * 1.75 * k, { alpha: t.hl * (.6 + .25 * Math.sin(T * 9)), add: true });
      const dim = scene.winDim > .01 && t.hl <= .01 ? 1 - .5 * scene.winDim : 1;
      if (t.s === 'G') R.draw(c, 'fx-flash', px, ly, cs * (1.3 + .15 * Math.sin(T * 4 + x)), { alpha: (.3 + .15 * Math.sin(T * 4 + x)) * dim, add: true });
      R.draw(c, TILE[t.s], px, ly, w, { alpha: t.a * dim, sx: t.sx || 1, sy: t.sy || 1, rot: t.s === 'G' ? Math.sin(T * 3 + x + y) * .06 : 0 });
      if (t.a > .9 && !api.reduced) stoneLife(t, px, ly, w, dim);
    }
    c.restore();
    // the numbers on the multipliers, above the stones
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if (mult[x][y]) {
      const [px, py] = cellXY(x, y), p = multPop[x][y];
      R.number(c, 'x' + mult[x][y], px + cs * .2, py - cs * .26, cs * .46 * p, { alpha: 1 });
    }
    // the chompers: 2x2 stone faces, hotter with every meal
    const clipped = f => { c.save(); c.beginPath(); c.rect(g.ix, g.iy, cs * N, cs * N); c.clip(); f(); c.restore(); };
    for (const ch of oldChomps) {                 // the faces of the last board slide out below with their column
      if (ch.gone || ch.fy >= N) continue;
      clipped(() => drawNiche(ch, 'face' + ch.face + '-idle', g.ix + (ch.x + 1) * cs, g.iy + (ch.fy + 1) * cs, cs, 0));
    }
    for (const ch of chomps) {
      if (ch.gone && ch.a <= .01) continue;
      if (ch.fy < ch.y - .001 && !ch.erupt) {                  // still sliding in from above: only inside the board
        clipped(() => drawNiche(ch, 'face' + ch.face + '-idle', g.ix + (ch.x + 1) * cs, g.iy + (ch.fy + 1) * cs, cs, 0));
        continue;
      }
      const cx = g.ix + (ch.x + 1) * cs, cy = g.iy + (ch.fy + 1) * cs, hot = ch.meals / Math.max(1, ch.need);
      const img = hot >= .99 && ch.face === 0 && R.img('face0-lava') ? 'face0-lava' : hot > 0 ? 'face' + ch.face + '-red' : 'face' + ch.face + '-idle';
      if (hot > 0) R.draw(c, 'fx-flash', cx, cy, cs * 2.6 * (1 + hot * .2), { alpha: .2 + hot * .3, add: true, rot: T * .6 });
      drawNiche(ch, img, cx, cy, cs, hot);
    }
  }
  // a stone face set into a carved niche of exactly 2x2 cells: a dark recess, the face inside it, a gold rim that heats with every meal
  // ---------- painted clips (tools/build-clips.mjs): sheets of frames at 30 fps ----------
  const CLIP = n => A['clip-' + n];
  function clipFrame(n, t0) {
    const m = CLIP(n); if (!m || !R.img('clip-' + n)) return -1;
    let k = Math.floor((performance.now() - t0) / 1000 * m.fps);
    if (m.loop) { if (m.pingpong) { const p = 2 * (m.n - 1); k %= p; if (k >= m.n) k = p - k; } else k %= m.n; }
    else if (k >= m.n) return -1;
    return k;
  }
  function drawClip(n, k, x, y, w, h, o = {}) {
    const m = CLIP(n), im = R.img('clip-' + n); if (!m || !im || k < 0) return false;
    c.save(); if (o.alpha != null) c.globalAlpha *= o.alpha; if (o.add) c.globalCompositeOperation = 'lighter';
    c.translate(x, y); if (o.flip) c.scale(-1, 1); if (o.rot) c.rotate(o.rot);
    c.drawImage(im, (k % m.cols) * m.w, Math.floor(k / m.cols) * m.h, m.w, m.h, -w / 2, -h / 2, w, h);
    c.restore(); return true;
  }
  // one-shot clips on the board (the symbol bursts), drawn over the stones
  const shots = [];
  function shot(n, x, y, w, add) { if (CLIP(n) && R.img('clip-' + n)) shots.push({ n, x, y, w, add, t0: performance.now() }); }
  function drawShots() {
    for (let i = shots.length - 1; i >= 0; i--) { const s = shots[i], k = clipFrame(s.n, s.t0); if (k < 0) { shots.splice(i, 1); continue; } drawClip(s.n, k, s.x, s.y, s.w, s.w, { add: s.add }); }
  }
  function drawNiche(ch, img, cx, cy, cs, hot) {
    const im = R.img(img); if (!im) return;
    const a = ch.a ?? 1, s = cs * 2 - cs * .06, r = cs * .08, shake = hot * cs * .025;
    c.save(); c.globalAlpha = a;
    c.translate(cx + (Math.random() - .5) * shake, cy + (Math.random() - .5) * shake + (V4 ? (1 - (ch.sy || 1)) * cs : 0)); c.scale(ch.sx || 1, ch.sy || 1);   // v4: it squashes from its feet
    const box = () => { c.beginPath(); c.roundRect(-s / 2, -s / 2, s, s, r); };
    // the recess
    box(); c.fillStyle = hot > 0 ? '#2a0f07' : '#150d09'; c.fill();
    // the face, whole, inside the niche: the painted clip while it chews or erupts, the picture otherwise
    c.save(); box(); c.clip();
    const clipName = ch.erupt ? 'erupt' + ch.face : ch.chew ? 'chew' + ch.face : null;
    const ck = clipName ? clipFrame(clipName, ch.erupt || ch.chew) : -1;
    if (ck >= 0) drawClip(clipName, ck, 0, s * .02, s * 1.08, s * 1.08);
    else if (!ch.erupt) {
      if (ch.chew && (!V4 || performance.now() - ch.chew > 650)) ch.chew = 0;
      const fh = s * (V4 ? 1.02 : 1.1), fw = fh * im.width / im.height;
      c.rotate(Math.sin(T * 2 + ch.id) * .015);
      if (V4) { const jaw = ch.chew ? Math.sin((performance.now() - ch.chew) / 1000 * 26) * .035 : 0; c.scale(1 + jaw * .5, 1 - jaw); }   // no chew clip yet: the plate bites in code
      c.drawImage(im, -fw / 2, -fh / 2 + s * (V4 ? 0 : .04), fw, fh);
    }
    c.restore();
    // the painted carved frame; it glows hotter with every meal
    if (hot > 0) R.draw(c, 'fx-flash', 0, 0, s * 1.35, { alpha: .25 + hot * .35, add: true });
    R.draw(c, 'niche', 0, 0, s * 1.08);
    // the meals still to go, as chili marks on a small painted plaque at the bottom of the niche
    if (!ch.gone) {
      const n = ch.need, pw = cs * (.36 + n * .34), ph = pw / 2.4, py = s / 2 - ph * .5;
      const pl = !V4 && R.img('plaque'); if (pl) c.drawImage(pl, -pw / 2, py - ph / 2, pw, ph);
      for (let m = 0; m < n; m++) R.draw(c, 'it-chili', (m - (n - 1) / 2) * cs * .32, py, cs * .28, { alpha: m < ch.meals ? 1 : .3, rot: -.5 });
    }
    c.restore();
  }
  let cheerAt = 0;
  // her cheer: one sheet, loaded with the rest after the first round and kept (loading and freeing it on every win stalled
  // autoplay, Lidor 29.11)
  const cheerName = V4 ? 'hero-cheer' : 'chef-cheer';
  let idleT0 = 0;                                                 // v4: the robot's calm loop starts over when a cheer ends
  // v4 (7.12, the lessons of Anvil Heart): the robot is in every size, as big as the space gives, and faces the board; nothing
  // painted sits under a button; the play button never covers a part on the board.
  //  - wide (1.15 and up): the logo top-left under the round buttons, the punch-card counter under it filling the left column,
  //    the board in the middle, the buy signs top-right and the robot bottom-right on the bar. Where the robot would reach over
  //    the board's frame it stands behind it. Where the play button rises into the board's last row (a phone on its side,
  //    tiny screens) the board grows smaller and moves up, until its last row clears the button.
  //  - tall (a phone): the logo in the middle under the round buttons; under it the two buy signs one over the other on the
  //    left and the robot on the right, standing behind the board with the frame cutting it at the waist; the board under
  //    them, as wide as the screen. The counter is not shown there (the cards on the board say it).
  const domBox = sel => { const e = document.querySelector(sel), st = cv.parentElement; if (!e || !st) return null; const b = e.getBoundingClientRect(), o = st.getBoundingClientRect(); if (!b.width) return null; return { l: b.left - o.left, t: b.top - o.top, r: b.right - o.left, b: b.bottom - o.top }; };
  let relaid = false;
  // a buy sign on a phone: the steel crate without its chains (7.12, tools/build-signs.mjs; 820x413, chains the top 22.7%)
  const SIGN_AR = 820 / (413 * (1 - .2269));
  function layout4(land, tiny) {
    const sp = domBox('.rc-spin'), btn = domBox('#lzSound') || domBox('#lzInfo'), btnB = btn ? btn.b : 4 + Math.max(44, Math.min(52, innerHeight * .06));
    if ((!sp || !btn) && !relaid) { relaid = true; setTimeout(layout, 250); }       // the bar is built a moment after the stage
    const LOGO_AR = A.logo ? A.logo[1] / A.logo[0] : .48, pb = A.v4pad ? A.v4pad.b : .125;
    let gs, gx, gy;
    // Lidor, 7.12 ("fix the resolution", a wide short window): the narrower landscape layout below is laid out in a stage no
    // wider than 16:9, centred; on a wider screen only the background runs on to the sides
    const SW = land ? Math.min(W, H * 16 / 9) : W, OX = (W - SW) / 2;
    // The wide layouts before this one, for the record. 7.12: the console beside the board, so the board takes the height.
    // 8.12, Lidor's B of two mock-ups: the logo over the meter, the board, the robot on the floor beside it, the signs over
    // the console, with the robot and the console as big as the room let them. 11.12 (v10, after the review of v9: "UI
    // elements and the main character take up a lot of the screen on the right side"): the board first, the robot small.
    // All three kept the robot and the console on the board's right, so the board never stood in the middle.
    //
    // Lidor, 11.12 ("the arrangement is still not good enough for Stake ... build it on how Stake shows the game, they have
    // a very rectangular screen"). On Stake the game sits in a frame as wide as the page and only as tall as the window
    // lets it be: 16:9 on a tall window, 2:1 to 2.4:1 on a laptop (1140x470 on his). So every landscape frame that has the
    // room is a board with two wings: the board in the very middle of the screen; in the left wing the logo and the robot,
    // beside the board and facing it, and where the wing is wide enough the card reader on the floor at its outer side; in
    // the right wing the buy signs over the console, and nothing else. The wings are equal, as wide as the room beside the
    // board (.78 of the height at most; on a wider screen the background runs on).
    //  - cwT: the console and the signs are as wide as their words need and no wider: 215px (the amounts are 13px there),
    //    .3 of the height once that is more, never over half the height.
    //  - the room is shared out in turns: the board to 82% of the height (the console at its least, .34 of the height), the
    //    console to cwT, the board on to 93%. Used whenever the board gets at least 72% (with the console under the board it
    //    gets about 62%). The gaps are measured from the board's frame, not from its picture's clear edge (3.3% each side).
    //  - 8.12: turbo and auto stand in a second row under info and sound (html.rc-side in game.css), not beside the console.
    // Lidor, 11.12, on that layout ("the board itself is still rather small, I want it perfect in the arrangement and in the
    // sizes of all the assets"): the board is as big as the frame can hold. Its picture has a clear edge (INK, from the
    // manifest), so the iron itself runs from the top of the screen to the bottom (GSX, where the picture was 93% of the
    // height); and from v13 the frame itself is slim (tools/build-frame.mjs). Everything beside it is sized under it: the logo .46 of the height wide
    // at most, the card reader .6 of it tall, the robot .4 of it wide, and the three crates only where each is at least
    // 188px wide (their words 12px): in a shorter frame the one crate stands in for them, as on a phone
    const VT = INK.t, VB = INK.b, GSX = H * .984 / (1 - VT - VB);
    const cwT = Math.min(H * .5, Math.max(H * .3, 215)), PADB = (INK.l + INK.r) / 2, M = H * .015, gap = H * .025;
    // 11.12, the sizes Stake's reviewers use (1024x576, 800x450): the room is shared out so that the board comes first even
    // in a small 16:9 window. The right wing needs the console (192px at least: its amounts are 12px there); the left wing
    // needs the robot (.27 of the height). The board takes the height (GSX) as long as those two fit; then the console
    // grows to cwT; then the left wing grows up to the right one, which brings the board to the middle of the screen; then
    // both grow alike (.78 of the height at most), and the rest is margin on both sides. So in 800x450 the board is as tall
    // as the window (it was 82%) and stands a little left of the middle; from about 1100 wide in 16:9 it is in the middle
    const cwLeg = Math.min(cwT, Math.max(192, H * .25)), LM = H * .27, side2 = 2 * (gap + M);   // in a tall window the console keeps a quarter of the height
    const boardFor = cw => (W - LM - cw / .96 - side2) / (1 - 2 * PADB);
    let gsW = Math.min(GSX, boardFor(cwLeg)), cwW = 0, wL = 0, wR = 0;
    const wings = land && !tiny && gsW >= H * .72;
    if (wings) {
      let spare = W - gsW * (1 - 2 * PADB) - side2 - LM - cwLeg / .96;
      const cGrow = Math.max(0, Math.min(spare, (cwT - cwLeg) / .96)); spare -= cGrow; cwW = cwLeg + cGrow * .96; wR = cwW / .96; wL = LM;
      const lGrow = Math.max(0, Math.min(spare, wR - wL)); wL += lGrow; spare -= lGrow;
      const both = Math.max(0, Math.min(spare / 2, H * .78 - Math.max(wL, wR))); wL += both; wR += both;
      cwW = Math.min(Math.max(cwW, Math.min(H * .34, wR * .96)), H * .75);
    }
    if (wings) document.documentElement.style.setProperty('--cw', cwW.toFixed(1) + 'px'); else document.documentElement.style.removeProperty('--cw');
    document.documentElement.classList.toggle('rc-side', wings);
    // The small popout (400x225, one of the four sizes Stake's reviewers use; 11.12). The compactor is too small there for
    // its amounts (they were cut off), the board was half the window's height and the three crates could not be read. So a
    // short landscape window (tiny) is three columns: the corner buttons, the logo and the robot in a narrow one on the
    // left; the board, as tall as the window; and on the right the one crate over the bar, which there is the phone's
    // plates in a column (BALANCE, WIN, - amount +, PLAY), where 12px amounts fit (game.css: html.rc-tinybar)
    const tinyBar = land && tiny;
    document.documentElement.classList.toggle('rc-tinybar', tinyBar);
    if (tinyBar) {
      const m = Math.max(3, H * .016), bs = btn ? btn.b - btn.t : 28, colL = Math.max(bs * 2 + 10, W * .165), colR = Math.max(100, Math.min(W * .285, 130));
      const room = W - colL - colR - m * 4, feet = H * .985, rx = W - m - colR, bh = colR / SIGN_AR;
      gs = Math.max(20, Math.min(GSX, room / (1 - 2 * PADB))); gx = colL + m * 2 + (room - gs * (1 - 2 * PADB)) / 2 - gs * PADB; gy = H / 2 - gs * (VT + (1 - VT - VB) / 2);
      const ds = document.documentElement.style;
      ds.setProperty('--tb-x', rx.toFixed(1) + 'px'); ds.setProperty('--tb-w', colR.toFixed(1) + 'px'); ds.setProperty('--tb-y', (m * 2 + bh).toFixed(1) + 'px'); ds.setProperty('--tb-h', (H - m * 3 - bh).toFixed(1) + 'px');
      const row2 = btnB + 4 + bs + 4, lw = colL - 4, lh = lw * LOGO_AR, rw = Math.max(20, Math.min(colL - 2, (feet - row2 - lh - 6) * HERO_AR)), rh = rw / HERO_AR;
      L = { land, tiny, tinyBar: true, one: true, cookLeft: true, cookBehind: false, cook: { x: m + colL / 2, y: feet, h: rh / .66 },
        logo: { x: m + colL / 2, y: row2 + lh * .3, w: lw }, title: { x: gx + gs / 2, y: H * .45, w: Math.min(gs * 1.15, H * 1.05) },
        winHud: { x: gx + gs * .24, y: gy + gs * HUDF.y, h: Math.min(H * .06, gs * HUDF.h * .92) }, nightHud: { x: gx + gs * .76, y: gy + gs * HUDF.y, h: Math.min(H * .05, gs * HUDF.h * .8) },
        meter: null, buy: { x: rx, y: m, w: colR }, signs: { x: rx + colR / 2, w: colR }, tb: { cx: m + colL / 2, w: colL - 2, bot: feet } };
    } else if (wings) {
      const g2 = H * .02, feet = H * .985, cw = cwW, conTop = H - cw * .98 - 6;
      const ink = gsW * (1 - 2 * PADB), X0 = (W - wL - wR - ink - gap * 2) / 2, wing = wL;   // wing: the left one, which the logo, the reader and the robot share
      const LX0 = X0, LX1 = X0 + wL, bl = LX1 + gap, br = bl + ink, RX0 = br + gap, rcx = RX0 + wR / 2;
      gs = gsW; gx = bl - gs * PADB; gy = H / 2 - gs * (VT + (1 - VT - VB) / 2);   // the iron (not its picture) in the middle of the height
      document.documentElement.style.setProperty('--rc-cx', rcx.toFixed(1) + 'px');   // the console in the middle of the right wing, under the signs
      // the left wing. The logo at its top: right of the corner buttons where it has the room there (a wide frame), under
      // them and as wide as the wing otherwise (16:9)
      const qa = domBox('#lzAuto') || btn, btnR = qa ? qa.r : 110, row2 = btnB + 6 + (btn ? btn.b - btn.t + 6 : 46), corner = LX0 < btnR + 4;
      const beside = !corner || (LX1 - btnR - 10) * .98 >= H * .32;
      const lgL = corner && beside ? btnR + 10 : LX0, lgRoom = Math.max(40, LX1 - lgL);
      const ltop = corner && !beside ? row2 : Math.max(M, H * .02), lw = Math.min(lgRoom * .98, H * .46), lh = lw * LOGO_AR, under = ltop + lh + H * .012;
      // the card reader stands on the floor at the wing's outer side, the robot between it and the board. The robot takes a
      // good half of the wing (.28 to .4 of the height wide); the reader takes what is left, .6 of the height tall at most,
      // and stays under the logo. Where that leaves it under .4 of the height tall (16:9), it is not shown (as on a phone:
      // the cards on the board say it), and the robot stands alone, a little clear of the wing's two sides
      const robT = Math.max(H * .28, Math.min(wing * .56, H * .4));
      const mh = Math.max(0, Math.min(H * .6, feet - under, (wing - robT - g2) / .417)), mw = mh * .417, meterOn = mh >= Math.max(70, H * .4);
      const robW2 = Math.max(20, Math.min(meterOn ? wing - mw - g2 : wing * .9, H * .4, (feet - under) * HERO_AR)), rh = robW2 / HERO_AR;
      const sw = Math.min(cw, 330, (conTop - 10) / 1.511);
      L = { land, tiny, side: true, wings: true, cookLeft: true, cook: { x: LX1 - (meterOn ? 0 : wing * .05) - robW2 / 2, y: feet, h: rh / .66 }, cookBehind: false,
        logo: { x: lgL + lgRoom / 2, y: ltop + lh * .3, w: lw }, title: { x: gx + gs / 2, y: H * .45, w: Math.min(gs * 1.15, H * 1.05) },
        winHud: { x: gx + gs * .24, y: gy + gs * HUDF.y, h: Math.min(H * .06, gs * HUDF.h * .92) }, nightHud: { x: gx + gs * .76, y: gy + gs * HUDF.y, h: Math.min(H * .05, gs * HUDF.h * .8) },
        meter: meterOn ? { x: LX0 + mw / 2, y: feet - mh / 2, h: mh } : null,
        sideCol: { x: RX0, w: wR, conTop }, signs: { x: rcx, w: sw } };
      // in a short frame (Stake on a small laptop, a phone on its side) the three crates over the console come out under 188px
      // wide and their words under 12px: there the one crate of the phone stands in for them, as wide as the console, and
      // opens the three in the middle of the screen
      if (sw < 188) { const bw = Math.min(cw, 330); L.one = true; L.buy = { x: rcx - bw / 2, y: Math.max(4, H * .015), w: bw }; }
    } else if (land) {
      gs = Math.min(H * .9, SW * .5); gx = OX + SW * .45 - gs / 2; gy = Math.max(H * .045, (H - gs) / 2);
      // the bar's console (7.12) rises a little into the stage with its pipes: the board's frame stays above it
      const cn = domBox('.rc-con');
      if (cn && gy + gs > cn.t + 4) { const top = Math.max(4, H * .03); gs = Math.min(gs, cn.t + 4 - top); gx = OX + SW * .45 - gs / 2; gy = Math.max(top, Math.min((H - gs) / 2, cn.t + 4 - gs)); }
      // the play button rises out of the bar: if it would reach the board's frame, the board shrinks and moves up (8.12: the
      // compactor's button stands clear of the frame, not over its foot)
      if (sp && sp.l < gx + gs && sp.r > gx && gy + gs * FOOT > sp.t - 4) {
        const top = Math.max(4, H * .03);
        gs = Math.min(gs, (sp.t - 4 - top) / FOOT); gx = OX + SW * .45 - gs / 2; gy = Math.max(top, Math.min((H - gs) / 2, sp.t - 4 - gs * FOOT));
      }
      document.documentElement.style.setProperty('--rc-cx', (gx + gs / 2).toFixed(1) + 'px');   // the console sits centred under the board
      const gl = gx - OX;                                  // the room left of the board, inside the stage
      const lw = Math.min(SW * .19, H * .34, gl * .92), lh = lw * LOGO_AR, ltop = Math.max(H * .02, btnB + 6);
      // the meter stays above the bar (on wide screens the stage runs on under it, 7.12)
      // 11.12 (the review of v9): the robot is a small figure here too (.28 of the height, where it was .42), so the buy
      // signs above its head keep a size their words can be read at
      const RH = .42;
      const pn = domBox('#lzPanel'), mTop = ltop + lh + 10, mBot = (pn && pn.t > H * .5 ? pn.t : H) - 8, mh = Math.min(H * .56, mBot - mTop, gl * .8 / .417), rh = H * RH * .66;
      // Lidor, 7.12: the robot always close to the board (it stands on the board's floor, right beside its frame, facing
      // it), and the buy signs all the way at the right edge, above its head
      const crw = rh * HERO_AR, cook = { x: Math.min(gx + gs + crw * .42, OX + SW - crw * .52), y: gy + gs * FOOT, h: H * RH };
      const mS = Math.max(10, H * .015), sx1 = OX + SW - mS, rTop = cook.y - rh, rL = cook.x - crw / 2;
      let sw = Math.min(H * .36, 330, sx1 - (gx + gs) - 8);
      if (sx1 - sw < cook.x + crw / 2) sw = Math.max(H * .16, Math.min(sw, (rTop - 8) / 1.511));
      const signs = { x: sx1 - sw / 2, w: sw };
      L = { land, tiny, cook, signs, cookBehind: false,
        logo: { x: OX + Math.max(lw / 2 + 6, gl / 2), y: ltop + lh * .3, w: lw }, title: { x: gx + gs / 2, y: H * .45, w: Math.min(SW * .56, H * 1.05) },
        winHud: { x: gx + gs * .24, y: gy + gs * HUDF.y, h: Math.min(H * .06, gs * HUDF.h * .92) }, nightHud: { x: gx + gs * .76, y: gy + gs * HUDF.y, h: Math.min(H * .05, gs * HUDF.h * .8) },
        meter: tiny || mh < 70 ? null : { x: OX + gl / 2, y: mTop + (mBot - mTop) / 2, h: mh } };
    } else {
      // Lidor, 8.12 ("on the phone the layout is awful ... all the special features in one part that opens them ... higher
      // up ... most important that the board is big all the time"): the board takes the whole width, always, standing on
      // the bar. Above it only two rows: the corner buttons with the one buy crate at the top right (it opens the three
      // features), then the logo with the robot peeking over the board's top-right corner
      const feet = H - 4, bs = btn ? btn.b - btn.t : 40, qa = domBox('#lzAuto'), iconsR = qa ? qa.r : 6 + 4 * (bs + 6);
      const bw = Math.max(96, Math.min(W - iconsR - 12, 200)), bh = bw / SIGN_AR, bTop = 5;
      const band = Math.max(btnB, bTop + bh) + 4;                  // the top row: corner buttons and the buy crate
      gs = Math.min(W * .985, feet - band - 50); gx = (W - gs) / 2; gy = feet - gs;
      const head = gy + gs * BEAM - band;                           // the room between the top row and the board's frame
      // the robot: behind the board's top-right corner, the frame cutting it at the waist (58% of it shows)
      const rh = Math.max(40, Math.min((head + 2) / .58, W * .55 / HERO_AR)), rw = rh * HERO_AR, top = gy + gs * BEAM - rh * .58;
      const cx = Math.min(W - 4 - rw / 2, gx + gs - rw * .36), robL = cx - rw / 2;
      const lw = Math.max(60, Math.min(W * .62, (robL - 10) * .96, head * .94 / LOGO_AR)), lh = lw * LOGO_AR;
      L = { land, tiny, signW: rw, signTop: band, cookBehind: true, buy: { x: W - 6 - bw, y: bTop, w: bw },
        cook: { x: cx, y: top + rh, h: rh / .66 },   // its body behind the board, not standing in the air beside it
        logo: { x: Math.max(lw / 2 + 6, robL / 2), y: band + Math.max(0, head - lh) / 2 + lh * .3, w: lw }, title: { x: W / 2, y: gy + gs * .45, w: W * .92 },
        winHud: { x: gx + gs * .3, y: gy + gs * HUDF.y, h: Math.min(gs * .07, gs * HUDF.h * .92) }, nightHud: { x: gx + gs * .74, y: gy + gs * HUDF.y, h: Math.min(gs * .055, gs * HUDF.h * .8) },
        meter: null };
    }
    if (!(gs > 4)) gs = 4;                         // a stage with no height yet (the first moments of loading): never a negative board
    L.cart = { x: OX + SW * .8, y: H, w: SW * .1 }; L.stage = L.side ? { x: gx - H * .37, w: L.sideCol.x + L.sideCol.w - (gx - H * .37) } : { x: OX, w: SW };
    const gp = A.v4pad;
    L.grid = gp ? { x: gx, y: gy, s: gs, ix: gx + gs * gp.l, iy: gy + gs * gp.t, cs: gs * (1 - gp.l - gp.r) / N }
      : { x: gx, y: gy, s: gs, ix: gx + gs * .125, iy: gy + gs * .125, cs: gs * .75 / N };
    L.board = { x: gx, y: gy, w: gs, h: gs };
    L.fw = L.grid.cs * 1.6;
    // ASSEMBLY LINE: the cradle stands where the robot stands (the robot steps aside for the feature). Wide: right of the
    // board, on the board's floor, the buy signs hidden; the belt runs out of the board's side to its platform. Tall: in
    // the robot's place right of the signs, its platform on the board's top edge
    { const AR = A['ln-cradle'] ? A['ln-cradle'][0] / A['ln-cradle'][1] : 1.14;
      if (L.tinyBar) L.line = { cx: L.tb.cx, bot: L.tb.bot, w: L.tb.w, belt: false };
      else if (L.side) { const x0 = gx + gs + H * .01, x1 = L.sideCol.x + L.sideCol.w, top = H * .04, bot = L.sideCol.conTop, cw = Math.min(x1 - x0, (bot - top) * AR); L.line = { cx: (x0 + x1) / 2, bot, w: cw, belt: true }; }
      else if (land) { const x0 = gx + gs + SW * .006, x1 = OX + SW - SW * .012, top = H * .04, bot = gy + gs * FOOT, cw = Math.min(x1 - x0, (bot - top) * AR); L.line = { cx: (x0 + x1) / 2, bot, w: cw, belt: true }; }
      else { const room = W * .5, top = L.signTop, bot = gy + gs * (BEAM - .005), cw = Math.max(60, Math.min(room, (bot - top) * AR)); L.line = { cx: W - 4 - cw / 2, bot, w: cw, belt: false }; } }
    place();
  }
  function cheer() { if (R.img('clip-' + cheerName) && clipFrame(cheerName, cheerAt) < 0) cheerAt = performance.now(); }
  // ---------- the life of a stone at rest (Lidor, 3.12: "the board is static") ----------
  // a light sweep crosses the gems and the gold, each stone on its own clock, so the board is never still at once
  const SHINE = { tur: 1, rub: 1, grn: .7, tooth: .9, idol: 1, crown: 1, G: 1, W: .6 };
  let shineCv = null, shineCx = null;
  function sweep(img, px, py, w, p, a) {
    const im = R.img(img); if (!im) return;
    const s = Math.ceil(w); if (!shineCv) { shineCv = document.createElement('canvas'); shineCx = shineCv.getContext('2d'); }
    if (shineCv.width < s) { shineCv.width = shineCv.height = s; }
    const h = w * im.height / im.width;
    shineCx.globalCompositeOperation = 'source-over'; shineCx.clearRect(0, 0, s, s);
    shineCx.drawImage(im, 0, 0, w, h);
    shineCx.globalCompositeOperation = 'source-in';        // the band is cut to the stone's own shape
    R.draw(shineCx, 'fx-flash', -w * .4 + p * w * 1.8, h / 2, w * .5, { sx: .55, sy: 3.4, rot: .55, alpha: 1 });
    c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = a;
    c.drawImage(shineCv, 0, 0, w, h, px - w / 2, py - h / 2, w, h);
    c.restore();
  }
  function stoneLife(t, px, py, w, dim) {
    if (V4) return;                                   // Lidor, 7.12: "the light moving over every part is cheap": the v4 board has no code shine or twinkle
    const sh = SHINE[t.s]; if (!sh) return;
    const period = 4.2 + (t.gl % 2.5), p = ((T + t.gl * 1.7) % period) / .75;   // a sweep of 0.75 s every ~4-7 s
    if (p < 1) sweep(TILE[t.s], px, py, w, p, .55 * sh * dim);
    if (p > .55 && p < 1.25) R.draw(c, 'fx-spark', px + w * .26, py - w * .26, w * .45 * Math.sin(Math.min(1, (p - .55) / .7) * Math.PI), { alpha: .9 * dim, add: true, rot: T * 2 });
    if (t.s === 'W' && V4) { if (Math.sin(T * 13 + t.gl * 5) > .7) R.draw(c, 'fx-spark', px + Math.sin(T * 31 + t.gl) * w * .3, py - w * .2, w * .4, { alpha: .8 * dim, add: true, rot: T * 9 }); }   // the magnet crackles
    else if (t.s === 'W') R.draw(c, 'fx-flames', px, py - w * .38, w * .55, { alpha: (.28 + .14 * Math.sin(T * 11 + t.gl)) * dim, add: true, sy: 1 + .12 * Math.sin(T * 7 + t.gl) });
  }
  // v4: one part on the board. No bob and no wobble at rest (Lidor in Anvil Heart, 29.11: a bob looks like floating). While it
  // falls it stretches with its speed and two faint copies trail behind it; on landing it squashes from its feet (land4)
  function drawCell4(x, t, cs) {
    if (!t.s || t.a <= .01) return;
    const g = L.grid;
    if (T > (t.pT ?? -1)) { t.vy = t.pT == null ? 0 : (t.y - t.py) / Math.max(1e-3, T - t.pT); t.py = t.y; t.pT = T; }   // rows per second
    const moving = !api.reduced && Math.abs(t.vy || 0) > 2, st = moving ? Math.min(.22, Math.abs(t.vy) * .0038) : 0;
    const hop = t.hop ? -t.hb * Math.sin(Math.PI * t.hop) : 0;
    const k = t.k, w = cs * .94 * k, px = g.ix + (x + .5) * cs, py = g.iy + (t.y + hop + .5) * cs + (t.lift || 0) * cs;
    const dim = scene.winDim > .01 && t.hl <= .01 ? 1 - .5 * scene.winDim : 1, alpha = t.a * dim;
    if (t.hl > .01) R.draw(c, 'fx-flash', px, py, cs * 1.45 * k, { alpha: t.hl * ((TIER4[t.s] ? .5 : .38) + .18 * Math.sin(T * 9)), add: true });   // 7.12: softer, a big cluster was one white blob
    if (t.s === 'G') R.draw(c, 'fx-flash', px, py, cs * (1.3 + .15 * Math.sin(T * 4 + x)), { alpha: (.3 + .15 * Math.sin(T * 4 + x)) * dim, add: true });
    if (st > .07) for (let i = 2; i >= 1; i--) R.draw(c, TILE[t.s], px, g.iy + (t.y - t.vy * .011 * i + .5) * cs, w, { alpha: alpha * (st / .22) * (.3 / i) * .8 });
    const sq = t.sq || 0, sx = (t.sx || 1) * (1 - st * .42) * (1 + .17 * sq), sy = (t.sy || 1) * (1 + st) * (1 - .21 * sq);
    if (!sq && !st && !t.heat) R.draw(c, TILE[t.s], px, py, w, { alpha, sx, sy });
    else {
      const foot = py + w * .47;
      c.save(); c.translate(px, foot); c.scale(sx, sy); c.translate(-px, -foot);
      R.draw(c, TILE[t.s], px, py, w, { alpha });
      if (t.heat > .01) R.draw(c, TILE[t.s], px, py, w, { alpha: t.heat * .65 * alpha, add: true });   // white-hot on a hard landing
      c.restore();
    }
    if (t.a > .9 && !moving && !sq && !api.reduced) stoneLife(t, px, py, w, dim);
  }
  // v4: the furnace on the left of the yard lights the board: a warm glow from the bottom-left corner that breathes and flares
  // on every landing, win, meal and eruption. Before the press slams, the board heats red from its edges (scene.frenzy), and a
  // tense column (two golden cards down) burns while it holds back. over: a fainter wash over the parts when it flares
  function furnaceLight(over) {
    const g = L.grid, cs = g.cs, bw = Math.max(1, cs * N), fire = Math.min(1.4, Math.max(0, scene.fire || 0)), fl = .85 + .1 * Math.sin(T * 5.3) + .05 * Math.sin(T * 13.1);
    c.save(); c.globalCompositeOperation = 'lighter';
    const wx = g.ix - cs * .3, wy = g.iy + bw * .8;
    if (over) {
      if (fire > .02) { const gw = c.createRadialGradient(wx, wy, 0, wx, wy, bw * (.6 + fire * .3)); gw.addColorStop(0, 'rgba(255,130,50,' + (.1 * fire).toFixed(3) + ')'); gw.addColorStop(1, 'rgba(255,130,50,0)'); c.fillStyle = gw; c.fillRect(g.ix, g.iy, bw, bw); }
      c.restore(); return;
    }
    const gw = c.createRadialGradient(wx, wy, 0, wx, wy, bw * (.6 + fire * .25));
    gw.addColorStop(0, 'rgba(255,120,40,' + (.08 * fl + .2 * fire).toFixed(3) + ')'); gw.addColorStop(1, 'rgba(255,120,40,0)'); c.fillStyle = gw; c.fillRect(g.ix, g.iy, bw, bw);
    const fz = scene.frenzy || 0;
    if (fz > .01) {
      const th = .8 + .2 * Math.sin(T * 9), e = bw * .3;
      for (const [x0, y0, x1, y1] of [[g.ix, 0, g.ix + e, 0], [g.ix + bw, 0, g.ix + bw - e, 0], [0, g.iy + bw, 0, g.iy + bw - e], [0, g.iy, 0, g.iy + e]]) {
        const ge = c.createLinearGradient(x0, y0, x1, y1);
        ge.addColorStop(0, 'rgba(255,70,20,' + (.38 * fz * th).toFixed(3) + ')'); ge.addColorStop(1, 'rgba(255,70,20,0)'); c.fillStyle = ge; c.fillRect(g.ix, g.iy, bw, bw);
      }
      if (!api.reduced && fz > .3 && Math.random() < .5) R.spawn({ img: 'fx-spark', x: g.ix + Math.random() * bw, y: g.iy + bw, vx: (Math.random() - .5) * 60, vy: -120 - Math.random() * 260, g: -40, w: cs * (.1 + Math.random() * .12), life: 1, fade: .5, add: true, layer: 1 });
    }
    for (const k in scene.anticCol) {
      const x0 = g.ix + (+k) * cs, a = scene.anticCol[k] * (.22 + .1 * Math.sin(T * 10)), gc = c.createLinearGradient(0, g.iy + bw, 0, g.iy);
      gc.addColorStop(0, 'rgba(255,150,50,' + a.toFixed(3) + ')'); gc.addColorStop(1, 'rgba(255,150,50,' + (a * .35).toFixed(3) + ')'); c.fillStyle = gc; c.fillRect(x0, g.iy, cs, bw);
    }
    c.restore();
  }
  // a stone lands: squash, spring back, a puff of dust
  function land(t, px, py, power, dust) {
    const p = Math.min(1, power);
    t.sx = 1 + .16 * p; t.sy = 1 - .2 * p;
    tw(t, { sx: 1, sy: 1 }, 380, R.E.elastic);
    if (dust && p > .35 && !api.reduced) R.spawn({ img: 'fx-smoke', x: px, y: py + L.grid.cs * .4, vx: 0, vy: -20, w: L.grid.cs * (.7 + .5 * p), s: .5, vs: 1.4, life: .45, fade: .3, alpha: .45, layer: 2 });
  }
  const FALL = t => t * t;                                        // gravity: slow at the top, fast at the floor
  // 8.12: the compactor (the bar on a wide screen) breathes steam out of the pipe on its top-left now and then (the
  // painted puff was taken off the picture: tools/build-bar.mjs). Drawn on the stage, behind the bar, rising above it
  function barSteam() {
    if (api.reduced || !L.land || Math.random() > .009) return;
    const b = domBox('.rc-con'); if (!b) return; const w = b.r - b.l;
    R.spawn({ img: 'fx-smoke', x: b.l + w * .186, y: b.t + (b.b - b.t) * .07, vx: 5, vy: -34, w: w * .085, s: .4, vs: 1.7, life: 1.5, fade: .8, alpha: .42, layer: 2 });
  }
  function drawCook() {
    const k0 = L.cook, im = R.img('hero'); if (!im) return;
    const k = { x: k0.x, y: k0.y, h: k0.h * (V4 ? .66 : .85) };                        // Lidor, 29.11: "she can be a little smaller": sharper, never stretched
    const ck = cheerAt ? clipFrame(cheerName, cheerAt) : -1;
    // in the clip she stands in 90% of the frame, 5% above its bottom: the frame is drawn so she is as tall as her picture
    // the clip is cropped around her: box says where she stands in the frame, so she is drawn as tall as her picture, on her feet
    if (ck >= 0 && !V4) { const m = CLIP(cheerName), bx = m.box || { cx: .5, feet: .95, h: .9 }, fh = k.h / bx.h, fw = fh * m.w / m.h; drawClip(cheerName, ck, k.x + (.5 - bx.cx) * fw, k.y - bx.feet * fh + fh / 2, fw, fh); return; }
    const h = k.h, w = h * im.width / im.height;
    if (V4) {
      // the robot stands to the right of the board and faces it (Lidor, 7.12: mirrored). It stands still: no sway and no
      // breathing in code (Lidor in Anvil Heart: a character moves only in a real clip). Its eyes glow with the furnace,
      // and its chimney puffs now and then
      // Lidor, 7.12: "I want the character to move a bit more". Two real clips (tools/build-hero.mjs): a calm loop all the
      // time, and its joy on a win. Each is sized so the robot is exactly as wide as in its still picture, on the same feet,
      // so the still (shown until the clips load, and with reduced motion) and the clips swap without a jump
      if (cheerAt && ck < 0) { cheerAt = 0; idleT0 = performance.now(); }
      const cn = ck >= 0 ? cheerName : 'hero-idle', ik = ck >= 0 ? ck : api.reduced ? -1 : clipFrame('hero-idle', idleT0);
      // 11.12: in the wide frame's left wing it stands left of the board and faces right, as it was painted; on the right it is mirrored
      const d = L.cookLeft ? -1 : 1;
      if (ik >= 0) {
        const m = CLIP(cn), bx = m.box, fw = w * .988 / bx.rw, fh = fw * m.h / m.w;          // .988: the robot's width in hero.webp
        drawClip(cn, ik, k.x - d * (.5 - bx.cx) * fw, k.y - bx.feet * fh + fh / 2, fw, fh, { flip: d > 0 });
      } else {
        c.save(); c.translate(k.x, k.y); c.scale(-d, 1); c.drawImage(im, -w / 2, -h, w, h); c.restore();
        const f2 = .55 + .25 * Math.sin(T * 3.1) + .1 * Math.sin(T * 13);
        R.draw(c, 'fx-flash', k.x - d * w * .08, k.y - h * .66, h * .34, { alpha: f2 * .45, add: true });
      }
      if (!api.reduced && Math.random() < .012) R.spawn({ img: 'fx-smoke', x: k.x + d * w * .23, y: k.y - h * .9, vx: 10 * d, vy: -40, w: h * .16, s: .4, vs: 1.6, life: 1.6, fade: .8, alpha: .5, layer: 2 });
      return;
    }
    const br = Math.sin(T * 1.9) * .01, sway = Math.sin(T * .8) * .012;
    c.save(); c.translate(k.x, k.y); c.rotate(sway); c.scale(1 - br * .4, 1 + br);
    c.drawImage(im, -w / 2, -h, w, h);
    c.restore();
    // the lantern's light breathes and flickers
    const lx = k.x + w * .2, ly = k.y - h * .4, f = .55 + .2 * Math.sin(T * 7) + .1 * Math.sin(T * 17);
    R.draw(c, 'fx-flash', lx, ly, h * .32, { alpha: f * .55, add: true });
  }
  // the totem on the left: five sockets that fill with the golden peppers on the board
  function drawMeter() {
    const m = L.meter, im = R.img('meter'); if (!im || !m) return;
    const h = m.h, w = h * im.width / im.height;
    R.draw(c, 'meter', m.x, m.y, w);
    const sockY = i => m.y - h / 2 + h * (A.cardSlots ? A.cardSlots[i] : .226 + i * .099);   // v4: the card reader's slots, read off its painting
    const golds = []; if (model) for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if (model[x][y] === 'G') golds.push([x, y]);
    const n = Math.min(5, golds.length), mt = scene.meterFx || (scene.meterFx = { in: 0, fly: 0, pop: [1, 1, 1, 1, 1] });
    if (n < mt.in + mt.fly) { mt.in = Math.min(mt.in, n); mt.fly = 0; }
    else if (n > mt.in + mt.fly) {                     // a new golden pepper: it flies from its cell into the next socket
      const k = mt.in + mt.fly, [gx2, gy2] = cellXY(...golds[k]); mt.fly++;
      fly('t-G', gx2, gy2, m.x, sockY(k), L.grid.cs * .9, 520, .15, TAU).then(() => {
        if (mt.fly > 0) { mt.fly--; mt.in++; }
        mt.pop[k] = 1.9; tw(mt.pop, { [k]: 1 }, 480, R.E.elastic); S.emit('tick');
        R.spawn({ img: 'fx-flash', x: m.x, y: sockY(k), w: w * .9, s: .4, vs: 1.6, life: .6, fade: .4, add: true, layer: 2 });
        for (let q = 0; q < 8; q++) R.spawn({ img: 'fx-spark', x: m.x, y: sockY(k), vx: (Math.random() - .5) * 400, vy: -100 - Math.random() * 300, g: 500, w: w * .12, life: .7, add: true, layer: 2 });
      });
    }
    for (let i = 0; i < 5; i++) {
      const sy = sockY(i), on = i < mt.in, p = mt.pop[i];
      if (on) { R.draw(c, 'fx-flash', m.x, sy, w * .75 * p, { alpha: .55 + .2 * Math.sin(T * 6 + i), add: true }); R.draw(c, 't-G', m.x, sy, w * .3 * p, { rot: Math.sin(T * 3 + i) * .08 }); }
      else R.draw(c, 'fx-flash', m.x, sy, w * .4, { alpha: .08 + .06 * Math.sin(T * 2 + i * 1.3), add: true });   // the empty socket glows faintly, waiting
    }
    // what the sockets open: 3 lights LANTERN NIGHT, 4 spin the TOTEM WHEEL (Lidor, 28.11: "yes, from 4")
    if (!scene.night && !V4) for (const [i, t] of [[2, 'tag-night'], [3, 'tag-wheel']]) { if (mt.in > i) continue; R.draw(c, t, m.x, sockY(i), w * .62); }
  }
  // v4, 11.12: the win and the spins are written on the foot rail's hazard stripes: gold on yellow. A dark plate under the
  // words (the rail's own dark, not an effect) makes them read
  function hudPlate(x, y, w, h, a = 1) { c.save(); c.globalAlpha *= .72 * a; c.fillStyle = '#170d07'; c.beginPath(); c.roundRect(x - w / 2, y - h / 2, w, h, h * .28); c.fill(); c.restore(); }
  function drawWin() {
    if (scene.winA <= .01 || !scene.win) return;
    const k = L.winHud, txt = money(scene.win);
    if (V4) hudPlate(k.x, k.y, R.textWidth(txt, k.h) + k.h * .9, k.h * 1.08, scene.winA);
    R.number(c, txt, k.x, k.y, k.h * scene.winPop, { alpha: scene.winA });
  }
  const NIGHT_ICON = V4 ? 't-G' : 'lantern', SEED_ICON = V4 ? 'mplate' : 'lantern';   // v4: the night is the golden punch card, a seeded multiplier the gold gear
  function drawNight() {
    if (!scene.spins) return;
    const k = L.nightHud, txt = scene.spinNow + '/' + scene.spins;
    if (V4) { const tw2 = R.textWidth(txt, k.h), x0 = k.x - k.h * 2.15, x1 = k.x + k.h * .4 + tw2 / 2 + k.h * .45; hudPlate((x0 + x1) / 2, k.y, x1 - x0, k.h * 1.2); }
    R.draw(c, scene.line ? 'lp-0' : NIGHT_ICON, k.x - k.h * 1.6, k.y, k.h * .9, { rot: V4 ? 0 : Math.sin(T * 2) * .08 });
    R.number(c, txt, k.x + k.h * .4, k.y, k.h);
  }
  // ---------- ASSEMBLY LINE: the cradle, its blueprint, the parts in it, the scrap bin, and the robot that comes alive ----------
  // scene.line: { a, q: [{ have: Set, done }], bin, binParts, built, pop: [5], alive: { t0, tier }, robotA, badge }
  // q[0] is the robot on the cradle; a part that arrives while it waits to come alive goes to the next one (q[1])
  function lineBox() {
    const k = L.line, ar = A['ln-cradle'] ? A['ln-cradle'][0] / A['ln-cradle'][1] : 1.14, cw = k.w, ch = cw / ar, x = k.cx - cw / 2, y = k.bot - ch;
    const bar = A['ln-bp'] ? A['ln-bp'][0] / A['ln-bp'][1] : 1.1, bw = Math.min(cw * .67 * .9, ch * .69 * .94 * bar), bh = bw / bar;
    const binW = cw * .36;
    return { x, y, w: cw, h: ch, bp: { x: x + cw * .505 - bw / 2, y: y + ch * .785 - bh, w: bw, h: bh },
      torch: [[x + cw * .34, y + ch * .34], [x + cw * .66, y + ch * .34]], bin: { x: x + cw * .8, y: y + ch * .87, w: binW } };
  }
  function partBox(p, bp) {
    const at = PART_AT[p], d = A['lp-' + p] || [1, 1], w = at.w ? at.w * bp.w : at.h * bp.h * d[0] / d[1];
    return { x: bp.x + at.x * bp.w, y: bp.y + at.y * bp.h, w };
  }
  const binSlot = (b, i) => { const d = A['ln-bin'] || [520, 306], h = b.w * d[1] / d[0]; return [b.x + (i - 1) * .23 * b.w, b.y + (.6 - .5) * h, b.w * .17]; };
  function drawLine() {
    const ln = scene.line; if (!ln || !L.line || ln.a <= .01 || !R.img('ln-cradle')) return;
    const B = lineBox(), bp = B.bp; ln.box = B;
    c.save(); c.globalAlpha = ln.a;
    if (L.line.belt && R.img('ln-belt')) {        // the belt: out of the board's right side to the cradle's platform
      const im = R.img('ln-belt'), x0 = L.grid.x + L.grid.s * (1 - ((A.v4pad ? A.v4pad.r : .1014) + INK.r) / 2), x1 = B.x + B.w * .5, bh = B.h * .12, by = B.y + B.h * .8 - bh / 2, len = x1 - x0;
      if (len > 4) { const sw = Math.min(im.width, len / bh * im.height); c.drawImage(im, 0, 0, sw, im.height, x0, by, len, bh); }
    }
    c.drawImage(R.img('ln-cradle'), B.x, B.y, B.w, B.h);
    const al = ln.alive, m = CLIP('line-alive');
    if (al && m && R.img('clip-line-alive')) {
      // the robot comes alive: it is drawn as wide as its blueprint, its feet on the platform, in its metal
      let k = clipFrame('line-alive', al.t0); if (k < 0) k = m.n - 1;
      const fw = bp.w * .98 / m.box.rw, fh = fw * m.h / m.w;
      c.save(); c.globalAlpha = ln.a * (ln.robotA ?? 1); if (LINE_TINT[al.tier] !== 'none') c.filter = LINE_TINT[al.tier];
      drawClip('line-alive', k, bp.x + bp.w / 2 - (.5 - m.box.cx) * fw, bp.y + bp.h - m.box.feet * fh + fh / 2, fw, fh);
      c.restore();
    } else {
      const have = ln.q[0].have, full = have.size === 5;
      c.save(); c.globalAlpha = ln.a * (full ? .25 : .85 + .1 * Math.sin(T * 3)); if (R.img('ln-bp')) c.drawImage(R.img('ln-bp'), bp.x, bp.y, bp.w, bp.h); c.restore();
      for (const p of PART_ORDER) if (have.has(p)) { const pb = partBox(p, bp), s = ln.pop[p] || 1; R.draw(c, 'lp-' + p, pb.x, pb.y, pb.w * s, { alpha: ln.a }); if (full) R.draw(c, 'lp-' + p, pb.x, pb.y, pb.w * s, { alpha: ln.a * (.25 + .2 * Math.sin(T * 9)), add: true }); }
    }
    // the next robot to build (its badge on the cradle's top), and on a robot that came alive its own badge, big
    const bd = ln.badge, tier = bd ? bd.tier : Math.min(ln.built, 3), bwid = B.w * .4 * (bd ? 1.25 * bd.s : 1);
    R.draw(c, 'lb-' + tier, B.x + B.w / 2, B.y + B.h * .06, bwid, { alpha: ln.a });
    if (bd) R.draw(c, 'fx-flash', B.x + B.w / 2, B.y + B.h * .06, bwid * 1.4, { alpha: ln.a * (.35 + .2 * Math.sin(T * 8)), add: true });
    // the scrap bin, with the spare parts in its three slots
    const bn = B.bin; R.draw(c, 'ln-bin', bn.x, bn.y, bn.w * (ln.binPop || 1), { alpha: ln.a });
    ln.binParts.forEach((p, i) => { const [sx, sy, sw] = binSlot(bn, i); R.draw(c, 'lp-' + p, sx, sy, sw, { alpha: ln.a }); });
    if (ln.melt > .01) R.draw(c, 'fx-flash', bn.x, bn.y, bn.w * 1.3, { alpha: ln.melt, add: true });
    c.restore();
  }
  function drawBird() {
    const b = scene.bird; if (!b) return;
    const beat = Math.sin(T * 15);
    const bw = L.grid.cs * 2.8; R.draw(c, 'fx-flash', b.x, b.y, bw * 1.4, { alpha: .35, add: true });
    // the wings flap: wings up and wings down, with a short blend at each turn, the body bobbing with each stroke
    if (CLIP('bird-fly') && R.img('clip-bird-fly')) { drawClip('bird-fly', clipFrame('bird-fly', b.t0 || (b.t0 = performance.now())), b.x, b.y - beat * bw * .02, bw * 1.25, bw * 1.25, { flip: !b.flip, rot: b.rot || 0 }); return; }
    const up = Math.max(0, Math.min(1, (beat + .08) / .16)), o = { flip: b.flip, rot: (b.rot || 0) + beat * .04 }, by = b.y - beat * bw * .04;
    if (up > .01) R.draw(c, 'bird1', b.x, by, bw, { ...o, alpha: up });
    if (up < .99) R.draw(c, R.img('bird2') ? 'bird2' : 'bird1', b.x, by + (R.img('bird2') ? bw * .1 : 0), bw, { ...o, alpha: 1 - up });   // that frame is drawn a little higher: line the bodies up
  }
  // the totem wheel, over a dark canyon: the pedestal, the wheel (turning), the prizes on it, the cook's spoon on top
  function drawWheel() {
    const wh = scene.wheel; if (!wh || wh.a <= .01) return;
    c.globalAlpha = wh.a * .7; c.fillStyle = '#0c0712'; c.fillRect(0, 0, W, H); c.globalAlpha = 1;
    let r = Math.min(W * .4, H * .38), cy0 = H * .47;
    if (V4 && !L.land) {                          // phone (8.12): the dial, its pointer and its base stand over the board, under the logo
      const top = Math.max(L.signTop + 8, L.grid.y - L.grid.s * .02); r = Math.min(r, (H - top) / 2.74); cy0 = top + r * 1.22;
    }
    const cx = L.land ? L.grid.x + L.grid.s / 2 : W / 2, cy = cy0 + (1 - wh.a) * H * .4;
    R.draw(c, 'pedestal', cx, cy + r * 1.02, r * 2.3, { alpha: wh.a });
    c.save(); c.translate(cx, cy); c.rotate(wh.rot);
    R.draw(c, 'wheel', 0, 0, r * 2, { alpha: wh.a });
    // a carved gold line splits every painted segment in two
    c.save(); c.globalAlpha = wh.a; c.strokeStyle = '#e8b85a'; c.lineWidth = r * .012;
    for (let j = 0; j < 10; j++) { const a = j * TAU / 10 - TAU / 4; c.beginPath(); c.moveTo(Math.cos(a) * r * .5, Math.sin(a) * r * .5); c.lineTo(Math.cos(a) * r * .83, Math.sin(a) * r * .83); c.stroke(); }
    c.restore();
    // the prizes read along the spokes, from the rim inwards; the x5000 burns
    for (let k = 0; k < WHEEL.length; k++) {
      const a = wAng(k), seg = WHEEL[k], mega = seg.k === 'win' && seg.x >= 5000;
      c.save(); c.rotate(a); c.translate(0, -r * .665);
      if (mega) { R.draw(c, 'fx-flash', 0, 0, r * .5, { alpha: wh.a * (.7 + .3 * Math.sin(T * 8)), add: true, rot: T }); R.draw(c, 'fx-flames', 0, r * .02, r * .26, { alpha: wh.a * .9, add: true }); }
      c.rotate(-Math.PI / 2);
      if (seg.k === 'win') R.number(c, 'x' + seg.x, 0, 0, r * (mega ? .1 : .075), { alpha: wh.a });
      else if (V4) { R.draw(c, SEED_ICON, -r * .07, 0, r * .11, { alpha: wh.a }); R.number(c, String(seg.seed), r * .06, 0, r * .075, { alpha: wh.a }); }   // the gold digits have no '+': the gear and how many
      else { R.draw(c, SEED_ICON, -r * .08, 0, r * .085, { alpha: wh.a, rot: Math.PI / 2 }); R.number(c, '+' + seg.seed, r * .05, 0, r * .07, { alpha: wh.a }); }
      c.restore();
    }
    c.restore();
    if (wh.hit) R.draw(c, 'fx-flash', cx, cy - r * .62, r * .9, { alpha: wh.hit * (.6 + .3 * Math.sin(T * 10)), add: true });
    if (V4) R.draw(c, 'spoon', cx, cy - r * .8, r * .16, { ay: .96, alpha: wh.a, rot: wh.tick || 0 });   // the iron pointer, its tip in the ring of prizes
    else R.draw(c, 'spoon', cx, cy - r * 1.06, r * .3, { ay: .85, alpha: wh.a, rot: wh.tick || 0 });
    if (wh.card) drawPrizeCard(wh.card, cx, cy, r);
  }

  // the wheel's prize, big, on a dark carved panel: a win (xN) or LANTERN NIGHT with its multipliers
  function drawPrizeCard(card, cx, cy, r) {
    const s = card.s, w = r * 2.1 * s, im = R.img('ledge');
    if (im) c.drawImage(im, cx - w / 2, cy - r * .32 * s, w, r * .64 * s);
    R.draw(c, 'fx-flash', cx, cy, r * 2.2 * s, { alpha: .35, add: true, rot: T * .4 });
    if (card.k === 'win') R.number(c, 'x' + card.x, cx, cy, r * .34 * s);
    else if (V4) { R.draw(c, SEED_ICON, cx - r * .3 * s, cy, r * .42 * s); R.number(c, String(card.seed), cx + r * .2 * s, cy, r * .3 * s); }
    else { R.draw(c, SEED_ICON, cx - r * .55 * s, cy, r * .3 * s); R.number(c, '+' + card.seed + ' x2', cx + r * .1 * s, cy, r * .26 * s); }
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(60, now - (last || now)); last = now; T += dt / 1000;
    R.stepTweens(dt); R.stepParts(dt);
    if (cook && cook.rig) cook.rig.update(dt / 1000);
    if (!api.reduced && Math.random() < dt / 1000 * (scene.night ? 3 : 1.2)) ambientMote();
    if (!V4 && !api.reduced && !busy && Math.random() < dt / 1000 * 2.5 && L) { const x = Math.floor(Math.random() * N), y = Math.floor(Math.random() * N), [px, py] = cellXY(x, y); if (cells[x][y].s && cells[x][y].s !== 'peb') R.spawn({ img: 'fx-spark', x: px + (Math.random() - .5) * L.grid.cs * .4, y: py - L.grid.cs * .2, w: L.grid.cs * .45, s: .2, vs: 2.2, life: .55, fade: .35, add: true, rot: Math.random() * 6, layer: 2 }); }
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.clearRect(0, 0, W, H);
    const sh = api.reduced ? 0 : scene.shake;
    c.save();
    if (sh > .3) c.translate((Math.random() - .5) * sh, (Math.random() - .5) * sh);
    if (scene.kick > .01) { const z = 1 + scene.kick * .04; c.translate(W / 2, H / 2); c.scale(z, z); c.translate(-W / 2, -H / 2); }
    bg();
    R.drawParts(c, 0);
    const la = scene.line && !L.wings ? scene.line.a : 0, hero = () => { if (la >= .99) return; c.globalAlpha = 1 - la; drawCook(); c.globalAlpha = 1; };   // the robot steps aside for the assembly line
    if (L.cookBehind) hero();                     // v4: where the robot stands behind the board, the frame covers it
    drawGrid();
    R.drawParts(c, 1);
    drawShots(); if (V4) drawArcs();
    drawMeter(); if (!L.cookBehind) hero(); barSteam(); drawLine(); drawWin(); drawNight();
    drawFlyers(); drawBird();
    R.drawParts(c, 2);
    drawLabels();
    drawWheel();
    c.restore();
    drawLogo();   // Lidor, 28.11: nothing disappears during a round or autoplay
    if (scene.flash > .01 && !api.reduced) { c.globalAlpha = scene.flash; c.fillStyle = '#fff6dc'; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
    drawTitle();
    scene.shake *= Math.pow(.86, dt / 16); scene.flash *= Math.pow(.84, dt / 16); scene.fire *= Math.pow(.95, dt / 16);
  }
  function money(units) { return roundCtx ? roundCtx.winMoney(units) : api.winMoney(units); }
  function drawCart() {
    const k = L.cart, lvl = scene.cartLevel, name = 'cart' + lvl;
    const h = R.draw(c, name, k.x, k.y, k.w, { ay: 1, sx: scene.cartPop, sy: 2 - scene.cartPop });
    scene.cartH = h;
  }
  function drawHaul() {
    const k = L.cart, h = scene.cartH;
    if (scene.haulShow) {
      const nh = Math.max(L.tiny ? 13 : 20, Math.min(k.w * .3, L.land ? H * .085 : H * .05)) * scene.haulPop;
      const txt = money(scene.haul);
      const y = k.y - (h || k.w * .6) - nh * .55;
      const pw = R.textWidth(txt, nh) + nh * 1.2;
      R.draw(c, 'plank', k.x, y, Math.max(pw, k.w * .9), { sy: nh * 1.6 / (Math.max(pw, k.w * .9) * (R.img('plank') ? R.img('plank').height / R.img('plank').width : .4)) });
      R.number(c, txt, k.x, y, nh);
    }
  }
  function drawFlyers() {
    for (const f of scene.flyers) R.draw(c, f.img, f.x, f.y, f.w * f.s, { rot: f.rot, alpha: f.a });
  }
  function drawLabels() {
    for (const l of scene.labels) {
      if (l.a <= .01) continue;
      if (l.img) R.draw(c, l.img, l.x, l.y, l.w * l.s, { alpha: l.a });
      else R.number(c, l.text, l.x, l.y, l.h * l.s, { alpha: l.a });
    }
  }
  function drawReaper() {
    const r = scene.reaper; if (!r) return;
    R.draw(c, 'reaper', r.x, r.y, L.fw * .9 * r.s, { rot: r.rot, alpha: r.a });
  }
  function drawTitle() {
    const t = scene.title; if (!t || t.a <= .01) return;
    if (t.live) {                                                     // the tier title never stands still: it beats and sways, and glows
      const k = t.tier || 0, beat = 1 + Math.sin(T * (5 + k)) * (.025 + k * .008), sway = Math.sin(T * 2.3) * (.02 + k * .006);
      const glow = .25 + .2 * Math.sin(T * 7);
      R.draw(c, t.img, L.title.x, L.title.y + t.oy, L.title.w * t.s * beat * 1.04, { alpha: t.a * glow, rot: (t.rot || 0) + sway, add: true });
      R.draw(c, t.img, L.title.x, L.title.y + t.oy, L.title.w * t.s * beat, { alpha: t.a, rot: (t.rot || 0) + sway });
    } else R.draw(c, t.img, L.title.x, L.title.y + t.oy, L.title.w * t.s * (t.wk || 1), { alpha: t.a, rot: t.rot || 0 });
    if (t.amount != null) {
      const nh = (L.land ? H * .17 : H * .1) * (t.ns || 1);
      if (t.amount > 0) R.number(c, t.exact === false ? api.money(t.amount) : money(t.amount), L.title.x, L.title.y + t.oy + L.title.w * .2 * Math.min(t.s, 1.1) + nh * .4, nh, { alpha: t.a });
    }
  }
  function drawLogo() {
    if (L.tiny && !L.tinyBar) return;
    R.draw(c, 'logo', L.logo.x, L.logo.y, L.logo.w, { ay: .3, rot: V4 ? 0 : Math.sin(T * .8) * .01 });
  }
  function ambientMote() {
    if (scene.night) R.spawn({ img: 'fx-spark', x: Math.random() * W, y: H * (.3 + Math.random() * .6), vx: (Math.random() - .5) * 20, vy: -10 - Math.random() * 20, w: 14 + Math.random() * 10, life: 2.5, fade: 1, alpha: .8, add: true, layer: 0 });
    else R.spawn({ img: 'fx-spark', x: Math.random() * W, y: H * (.2 + Math.random() * .6), vx: (Math.random() - .5) * 10, vy: -6, w: 10, life: 2, fade: 1, alpha: .5, add: true, layer: 0 });
  }

  /* ---------- Small effects ---------- */
  // a skip: the spin button or Space bumps it (standard 1.5: a tap on the screen does nothing); waitSkip resolves early (true) when it moves
  let skipReq = 0;
  // the shell does not hand the jurisdiction flags to the game; it rewrites its hint when the space bar is switched off
  const spaceOK = () => { const h = document.getElementById('lzHint'); return !h || /Space/.test(h.textContent); };
  function waitSkip(ms) {
    const s0 = skipReq, sp = roundCtx ? roundCtx.speed() : 1, t0 = performance.now();
    return new Promise(res => { const id = setInterval(() => { if (skipReq !== s0) { clearInterval(id); res(true); } else if (performance.now() - t0 >= ms * sp) { clearInterval(id); res(false); } }, 16); });
  }
  const wait = ms => roundCtx ? roundCtx.sleep(hurry ? ms * .25 : ms) : new Promise(r => setTimeout(r, ms));
  const tw = (o, to, ms, e, d) => R.tween(o, to, hurry ? ms * .3 : ms, e, d);
  function boomAt(x, y, big = 1) {
    const s = L.fw * big;
    // the painted night explosions (the cartoon sequences of v1 are gone)
    R.spawn({ img: Math.random() < .5 ? 'fx-boom1' : 'fx-boom2', x, y, w: s * 1.25, s: .4, vs: 2.2, life: .42, fade: .2, rot: (Math.random() - .5) * .6, layer: 2 });
    R.spawn({ img: 'fx-flash', x, y, w: s * 1.1, s: .3, vs: 3, life: .22, fade: .15, add: true, layer: 2 });
    for (let k = 0; k < 2; k++) R.spawn({ img: 'fx-smoke', x: x + (Math.random() - .5) * s * .4, y: y + (Math.random() - .5) * s * .3, vx: (Math.random() - .5) * 60, vy: -40 - Math.random() * 40, w: s * .7, s: .6, vs: .8, life: .9, fade: .6, alpha: .85, layer: 2 });
    for (let k = 0; k < 6; k++) { const a = Math.random() * TAU, v = 250 + Math.random() * 350; R.spawn({ img: V4 ? (k % 2 ? 'it-tur1' : 'it-gold') : 'fx-rocks', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 200, g: 1400, w: s * (.12 + Math.random() * .12), rot: Math.random() * TAU, vr: (Math.random() - .5) * 12, life: .9, fade: .3, layer: 2 }); }
    scene.shake = Math.max(scene.shake, 10 * big); scene.flash = Math.max(scene.flash, .12 * big);
  }
  function steam(x, y) {
    for (const dir of [-1, 1]) R.spawn({ img: 'fx-steam', x: x + dir * L.fw * .45, y: y - L.fw * .05, vx: dir * 120, vy: -40, w: L.fw * .45, s: .5, vs: 1.4, life: .45, fade: .3, alpha: .9, rot: dir > 0 ? 0 : Math.PI, layer: 2 });
  }
  function label(text, x, y, h, o = {}) {
    const l = { text, img: o.img, w: o.w || 0, x, y, h, s: .4, a: 1 };
    scene.labels.push(l);
    tw(l, { s: 1 }, 220, R.E.back).then(() => tw(l, { y: y - h * 1.2, a: 0 }, o.hold || 700, R.E.in, 250)).then(() => { scene.labels = scene.labels.filter(q => q !== l); });
  }
  // an object flies on an arc from (x0, y0) to (x1, y1)
  async function fly(img, x0, y0, x1, y1, w, ms, arc = .25, spin = 0) {
    const f = { img, x: x0, y: y0, w, s: 1, rot: 0, a: 1 };
    scene.flyers.push(f);
    const p = { t: 0 }, hgt = Math.abs(x1 - x0) * arc + H * .08;
    const run = () => { const t = p.t; f.x = x0 + (x1 - x0) * t; f.y = y0 + (y1 - y0) * t - Math.sin(Math.PI * t) * hgt; f.rot = spin * t; };
    const loop = () => { run(); if (p.t < 1 && scene.flyers.includes(f)) requestAnimationFrame(loop); };
    loop();
    await tw(p, { t: 1 }, ms, R.E.inOut);
    run();
    scene.flyers = scene.flyers.filter(q => q !== f);
    return f;
  }

  /* ---------- The cart and the win so far ---------- */
  function setHaul(units, bump = true) {
    scene.haul = units; scene.haulShow = units > 0;
    const x = roundCtx ? units / Math.max(1, roundCtx.amount) : 0;
    const lvl = x >= 10 ? 2 : x >= 1 ? 1 : 0;
    if (lvl !== scene.cartLevel) { scene.cartLevel = lvl; pop(scene, 1.12, 'cartPop', 'cartPopY'); }
    if (bump) { scene.haulPop = 1.25; tw(scene, { haulPop: 1 }, 300, R.E.back); }
  }
  const cartTop = () => [L.grid.x + L.grid.s / 2, L.grid.y + L.grid.s * .82];   // the win rises from the board's floor (not from the chef, 29.11)
  // 11.12: the bar's WIN shows the same running win as the board's own counter. It stood at 0.00 until the round was over,
  // right next to the counter on the board (two win counters with two amounts; the rules say WIN shows the win so far)
  function setWin(units) { scene.win = units; scene.winA = units > 0 ? 1 : 0; scene.winPop = 1.3; tw(scene, { winPop: 1 }, 320, R.E.back); if (roundCtx && roundCtx.setWin) roundCtx.setWin(units); }

  /* ---------- The board: its model follows the book exactly (the same tumble rule as the math) ---------- */
  let model = null;                                       // model[x][y]: symbol | 'C' (a chomper cell) | null
  let oldChomps = [];
  async function boardIn(e, night) {
    if (V4) return boardIn4(e, night);
    model = e.g.map(col => col.map(v => (v && typeof v === 'object' ? 'C' : v)));
    // the new board slides in from above, column by column, and pushes the old one out below: the floor is never empty
    const dur = hurry ? 200 : 460, step = hurry ? 10 : 34;
    oldChomps = chomps.filter(ch => !ch.gone).map(ch => ({ ...ch, fy: ch.y, sx: 1, sy: 1, a: 1 }));
    for (const ch of oldChomps) tw(ch, { fy: ch.y + N }, dur, R.E.inOut, step * ch.x);
    chomps = e.chomps.map(ch => ({ ...ch, fy: ch.y - N, meals: 0, need: night ? 1 : 2, a: 1, sx: 1, sy: 1, gone: false }));
    // anticipation: once two golden peppers are down and columns are left, each next column holds back a little longer
    const colG = Array.from({ length: N }, (_, x) => model[x].filter(v => v === 'G').length);
    let seen = 0, held = -1; const hold = [];
    for (let x = 0; x < N; x++) { hold.push(held >= 0 && !hurry ? (x - held) * 380 : 0); seen += colG[x]; if (seen >= 2 && held < 0 && x < N - 1) held = x; }
    const at = x => step * x + hold[x];
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
      const t = cells[x][y], v = model[x][y];
      R.killTweens(t);
      t.old = t.s && t.a > .01 ? t.s : null;
      t.s = v === 'C' ? null : v; t.a = 1; t.k = 1; t.hl = 0; t.sx = 1; t.sy = 1; t.lift = 0; t.y = y - N;
      const [px, py] = cellXY(x, y), d = hold[x] ? dur * 1.25 : dur;
      tw(t, { y }, d, R.E.inOut, at(x)).then(() => { if (t.s) land(t, px, py, .75, y === N - 1); });
    }
    if (held >= 0 && !hurry) {
      setTimeout(() => { scene.antic = 1; S.tension(true); S.emit('goldPep2'); }, at(held) + dur);
      setTimeout(() => { scene.antic = 0; }, at(N - 1) + dur * 1.25 + 120);
    }
    for (const ch of chomps) tw(ch, { fy: ch.y }, dur, R.E.inOut, at(ch.x));
    S.emit('throw');
    await wait(dur * (held >= 0 ? 1.25 : 1) + at(N - 1) + (hurry ? 20 : 60));
    oldChomps = [];
    if (chomps.length) { S.emit('chomp'); chomps.forEach(ch => pop(ch, 1.12)); }
    const golds = model.flat().filter(v => v === 'G').length;
    if (golds) { S.emit(golds >= 3 ? 'goldPep3' : golds === 2 ? 'goldPep2' : 'goldPep'); if (golds >= 2 && !api.reduced) S.tension(golds >= 2); }
  }
  // v4 (from Anvil Heart, Lidor 7.12): the old board falls out through the floor, and the new one drops in under gravity, each
  // column stacking from the bottom up. The tempo changes with the board itself: mostly a conveyor roll left to right, sometimes
  // from the middle out, row after row, or part after part as from a hopper; the last column holds back a beat and lands
  // heavier. THE PRESS: only when the spin really brings something (a robot erupts, three golden cards, a long chain: e.hot from
  // play(), about 1 spin in 14), the board heats red and the whole board slams down in one blow. Two golden cards down: the
  // columns after them burn, wait longer and longer and come down slowly (always left to right)
  async function boardIn4(e, night) {
    model = e.g.map(col => col.map(v => (v && typeof v === 'object' ? 'C' : v)));
    const g = L.grid;
    scene.leaving = []; scene.anticCol = {};
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
      const t = cells[x][y]; R.killTweens(t); calm(t); t.old = null;
      if (!t.s || t.a <= .01 || t.y < -.9 || t.y > N - .1) continue;
      const q = { s: t.s, x, y: t.y }; scene.leaving.push(q);
      tw(q, { y: q.y + N + 1.4 }, hurry ? 90 : 170, R.E.in, x * 16 + (N - 1 - y) * (hurry ? 0 : 8)).then(() => { scene.leaving = scene.leaving.filter(o => o !== q); });
    }
    oldChomps = chomps.filter(ch => !ch.gone).map(ch => ({ ...ch, fy: ch.y, sx: 1, sy: 1, a: 1 }));
    for (const ch of oldChomps) tw(ch, { fy: ch.y + N + 1.4 }, hurry ? 90 : 170, R.E.in, ch.x * 16);
    S.emit('throw');
    await wait(hurry ? 70 : 120);
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) {
      const t = cells[x][y], v = model[x][y];
      t.s = v === 'C' ? null : v; t.a = 1; t.k = 1; t.hl = 0; t.sx = 1; t.sy = 1; t.lift = 0; t.y = y - N - 1; t.pT = null;
    }
    chomps = e.chomps.map(ch => ({ ...ch, fy: ch.y - N - 1, meals: 0, need: night ? 1 : 2, a: 1, sx: 1, sy: 1, gone: false }));
    // what falls in each column, bottom first: a part, or a robot (2x2: it falls with its left column, its foot on its lower row)
    const cols = Array.from({ length: N }, () => []);
    for (let x = 0; x < N; x++) for (let y = N - 1; y >= 0; y--) {
      if (model[x][y] !== 'C') { if (cells[x][y].s) cols[x].push({ o: cells[x][y], key: 'y', to: y, foot: y }); continue; }
      const ch = chomps.find(q => q.x === x && q.y + 1 === y); if (ch) cols[x].push({ o: ch, key: 'fy', to: ch.y, foot: y, ch: true });
    }
    if (oldChomps.length) { const gone = oldChomps; setTimeout(() => { if (oldChomps === gone) oldChomps = []; }, 400); }
    const hitU = (u, hard) => {
      if (u.ch) { if (!api.reduced) { u.o.sx = 1 + .12 * hard; u.o.sy = 1 - .16 * hard; R.tween(u.o, { sx: 1, sy: 1 }, 420, R.E.elastic); } }
      else land4(u.o, hard);
    };
    const fallU = (u, ms, delay, hard, ease = FALL) => tw(u.o, { [u.key]: u.to }, ms, ease, delay).then(() => { if (Math.abs(u.o[u.key] - u.to) < .02) hitU(u, hard); });
    const foot = (x, y) => [g.ix + (x + .5) * g.cs, g.iy + (y + 1) * g.cs];
    const spark = (x, y, n, sp = 1) => { if (api.reduced) return; const [px, py] = foot(x, y); for (let q = 0; q < n; q++) R.spawn({ img: 'fx-spark', x: px + (Math.random() - .5) * g.cs * .8, y: py, vx: (Math.random() - .5) * 420 * sp, vy: -120 - Math.random() * 260 * sp, g: 900, w: g.cs * (.12 + Math.random() * .1), life: .5, fade: .3, add: true, layer: 2 }); };
    // a column is down: the clang, sparks from its foot, and a golden card or a magnet in it lights up on its own
    const landCol = (x, loud, quiet) => {
      delete scene.anticCol[x];
      if (quiet) return;
      spark(x, N - 1, loud ? 7 : 3);
      model[x].forEach((v, y) => {
        if (v !== 'G' && v !== 'W') return;
        const [px, py] = cellXY(x, y), t = cells[x][y];
        if (v === 'G') { R.spawn({ img: 'fx-flash', x: px, y: py, w: g.cs * 2, s: .4, vs: 1.6, life: .45, fade: .3, add: true, layer: 2 }); pop(t, 1.3, 'k', 'kk'); flare(.35); }
        if (!api.reduced) for (let q = 0; q < (v === 'G' ? 10 : 4); q++) { const a = Math.random() * TAU, sp = 120 + Math.random() * 240; R.spawn({ img: 'fx-spark', x: px, y: py, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, g: 600, w: g.cs * (.14 + Math.random() * .12), life: .6, fade: .35, add: true, layer: 2 }); }
      });
    };
    let hh = 0; for (const col of model) for (const v of col) for (const ch of String(v)) hh = (hh * 31 + ch.charCodeAt(0)) >>> 0;   // the tempo comes from the board itself
    const gAt = x => model[x].filter(v => v === 'G').length;
    let acc = 0, teases = false;
    for (let x = 0; x < N - 1 && !teases; x++) { acc += gAt(x); teases = acc >= 2; }
    const hot = !!e.hot && !hurry, slam = hot && !teases;
    const PATS = ['roll', 'drip', 'rows', 'roll', 'wave', 'roll', 'drip', 'rows', 'roll', 'wave'];
    const pat = hurry || teases ? 'roll' : PATS[hh % PATS.length];
    if (hot) await pressIn();
    else if (scene.frenzy > .01) tw(scene, { frenzy: 0 }, 300, R.E.out);
    if (slam) {
      const F = 190;
      for (let x = 0; x < N; x++) cols[x].forEach((u, i) => fallU(u, F, i * 10, 1.35));
      await wait(F + (N - 1) * 10);
      S.emit('peb'); S.emit('chomp');
      scene.shake = 18; scene.flash = .22; scene.kick = 1; tw(scene, { kick: 0 }, 380, R.E.out); flare(.9);
      for (let x = 0; x < N; x++) landCol(x, true);
      tw(scene, { frenzy: .2 }, 700, R.E.out, 250);   // after the blow the press simmers while the spin plays out
      await wait(260);
    } else if (pat === 'drip') {
      // a hopper: part after part in a scattered order, each column still stacking from the bottom up; a column clangs when its
      // last part lands
      const order = []; for (let x = 0; x < N; x++) for (let i = 0; i < cols[x].length; i++) order.push(x);
      let s = hh; for (let i = order.length - 1; i > 0; i--) { s = Math.imul(s ^ 0x9e3779b9, 16777619) >>> 0; const j = s % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
      const next = new Array(N).fill(0), pend = [], F = 160, GAP = Math.max(12, Math.round(620 / order.length));
      for (const x of order) {
        const u = cols[x][next[x]++], last = next[x] === cols[x].length;
        fallU(u, F, 0, u.ch ? 1 : .7);
        pend.push(wait(F).then(() => { if (last) landCol(x, false); else spark(x, u.foot, 1, .6); }));
        await wait(GAP);
      }
      await Promise.all(pend);
      await wait(30);
    } else if (pat === 'rows') {
      // row after row from the floor up: the bottom row of all seven columns comes down at once, then the next one onto it
      const pend = [], F = 150, GAP = 80;
      for (let n = 0; n < N; n++) {
        const y = N - 1 - n, line = [];
        for (let x = 0; x < N; x++) for (const u of cols[x]) if (u.foot === y) { fallU(u, F, x * 5, u.ch ? 1.15 : 1); line.push(u); }
        if (line.length) pend.push(wait(F + 25).then(() => { scene.shake = Math.max(scene.shake, 3.5); for (let x = 0; x < N; x++) if (cols[x].some(u => u.foot === y)) spark(x, y, 1, .8); }));
        await wait(n < N - 1 ? GAP : 0);
      }
      await Promise.all(pend);
      for (let x = 0; x < N; x++) landCol(x, false);
      await wait(30);
    } else {
      // the conveyor roll: columns one after another without waiting for each other (the next starts while the one before is still
      // in the air), so the board lands as one quick drum roll; 'wave' starts in the middle and spreads out
      const pend = [], STEP = hurry ? 25 : 62, F = hurry ? 70 : 150;
      const order = pat === 'wave' ? [3, 2, 4, 1, 5, 0, 6] : [0, 1, 2, 3, 4, 5, 6];
      let sAcc = 0, tense = false, tenseN = 0;
      for (const x of order) {
        const lastG = x === order[order.length - 1];
        if (sAcc >= 2) {   // one golden card short of the night shift
          await Promise.all(pend); pend.length = 0;
          if (!tense) { tense = true; scene.antic = 1; S.tension(true); S.emit('goldPep2'); }
          const slow = hurry ? 150 : Math.min(1100, 520 + 220 * tenseN++), fall = hurry ? 70 : 300 + slow * .5;
          scene.anticCol[x] = 1;
          if (!api.reduced) for (let y = 0; y < N; y++) { const [px, py] = cellXY(x, y); R.spawn({ img: 'fx-spark', x: px, y: py, w: g.cs * .6, s: .2, vs: 1.6, life: .5, fade: .3, add: true, layer: 2 }); }
          cols[x].forEach((u, i) => fallU(u, fall, i * 10, .55, R.E.out));
          await wait(fall + slow * .5);
          landCol(x, false);
        } else {
          const heavy = lastG && !hurry, fall = heavy ? 200 : F;
          if (heavy) await wait(150);
          cols[x].forEach((u, i) => fallU(u, fall, i * (hurry ? 0 : 10), heavy ? 1.15 : .9));
          pend.push(wait(fall).then(() => { landCol(x, heavy); if (!hurry && !api.reduced) scene.shake = Math.max(scene.shake, heavy ? 6 : 2.5); if (heavy) { flare(.5); S.emit('peb'); } }));
          if (!lastG) await wait(STEP);
        }
        sAcc += gAt(x);
      }
      await Promise.all(pend);
      await wait(hurry ? 0 : 30);
      if (tense) scene.antic = 0;
    }
    if (chomps.length) S.emit('chomp');
    const golds = model.flat().filter(v => v === 'G').length;
    if (golds) { S.emit(golds >= 3 ? 'goldPep3' : golds === 2 ? 'goldPep2' : 'goldPep'); if (golds >= 2 && !api.reduced) S.tension(true); }
  }
  // the press's build-up: the board heats red from its edges, sparks rise from its floor, the yard rumbles, then the slam
  async function pressIn() {
    tw(scene, { frenzy: 1 }, 380, R.E.out); flare(1.1);
    const g = L.grid;
    if (!api.reduced) for (let q = 0; q < 26; q++) R.spawn({ img: 'fx-spark', x: g.ix + Math.random() * g.cs * N, y: g.iy + g.cs * N, vx: (Math.random() - .5) * 90, vy: -260 - Math.random() * 520, g: -60, w: g.cs * (.1 + Math.random() * .12), life: .9, fade: .5, add: true, layer: 2 });
    for (let q = 0; q < 4; q++) { scene.shake = Math.max(scene.shake, 3 + q * 1.5); await wait(95); }
  }
  async function birdIn(e) {
    await ensure(['bird1', 'bird2']);
    const g = L.grid, b = { x: W + g.cs * 3, y: g.y + g.s * .2, flip: false, rot: -.15 };
    scene.bird = b; S.emit('thief');
    await tw(b, { x: g.ix + g.cs * 3.5, y: g.iy + g.cs * 3 }, hurry ? 160 : 420, R.E.out);
    for (const [x, y] of e.cells) { model[x][y] = 'W'; const t = cells[x][y]; t.s = 'W'; pop(t, 1.25, 'k', 'kk'); const [px, py] = cellXY(x, y); R.spawn({ img: 'fx-flames', x: px, y: py, w: g.cs, s: .5, vs: 1.2, life: .5, fade: .3, add: true, layer: 2 }); }
    await tw(b, { x: -g.cs * 3, y: g.y - g.cs * 3, rot: .2 }, hurry ? 160 : 520, R.E.in);
    scene.bird = null;
  }
  async function winsIn(e) {
    const g = L.grid;
    S.tension(false);
    for (const w of e.wins) for (const [x, y] of w.cells) cells[x][y].hl = 1;
    lastWinCells = e.wins.flatMap(w => w.cells.map(([x, y]) => [x, y, w.sym]));
    S.emit(e.wins.some(w => w.sym === 'crown' || w.sym === 'idol') ? 'crown' : e.wins.some(w => w.sym === 'tooth' || w.sym === 'rub') ? 'gold' : 'gem');
    // every cluster shows what it won, at its middle
    for (const w of e.wins) {
      const mx = w.cells.reduce((s, [x]) => s + x, 0) / w.cells.length, my = w.cells.reduce((s, [, y]) => s + y, 0) / w.cells.length;
      const [px, py] = cellXY(mx, my), units = roundCtx ? roundCtx.units(w.pay) : 0;
      label((w.m > 1 ? 'x' + w.m + ' ' : '') + money(units), px, py, g.cs * (w.m > 1 ? .5 : .42), { hold: 650 });
    }
    setWin(roundCtx ? roundCtx.units((scene.base || 0) + e.win) : 0);
    // stage 1: the rest of the board steps back, the winners rise
    const winners = e.wins.flatMap(w => w.cells.map(([x, y]) => ({ x, y, w })));
    tw(scene, { winDim: 1 }, 160, R.E.out);
    const rise = hurry ? 90 : quick ? 110 : 200;
    for (const q of winners) { const t = cells[q.x][q.y]; R.killTweens(t); t.sx = 1; t.sy = 1; if (V4) calm(t); tw(t, { k: 1.16, lift: -.06 }, rise, R.E.back); }
    // v4 (from Anvil Heart): the worth of what won shows. Bolts, springs, coils and fuses just light up; the bulb and the chip
    // burst into sparks and shake the yard; the motor flashes the screen. The furnace flares with every win
    if (V4) {
      arcChain(e.wins);
      let top = 0;
      for (const w of e.wins) {
        const tier = TIER4[w.sym] || 0; top = Math.max(top, tier); if (!tier) continue;
        for (const [x, y] of w.cells) { if (model[x][y] !== w.sym) continue; const [px, py] = cellXY(x, y); R.spawn({ img: 'fx-flash', x: px, y: py, w: g.cs * (tier > 1 ? 1.7 : 1.3), s: .4, vs: 1.6, life: .4, fade: .3, alpha: tier > 1 ? .8 : .55, add: true, layer: 2 }); if (!api.reduced) for (let q = 0; q < (tier > 1 ? 14 : 8); q++) { const a = Math.random() * TAU, sp = 160 + Math.random() * 300 * tier; R.spawn({ img: 'fx-spark', x: px, y: py, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 140, g: 700, w: g.cs * (.14 + Math.random() * .14), life: .65, fade: .35, add: true, layer: 2 }); } }
      }
      scene.shake = Math.max(scene.shake, top > 1 ? 14 : top ? 7 : 2); if (top > 1) scene.flash = Math.max(scene.flash, .3);
      flare(.35 + top * .3);
    }
    await wait(rise);
    // stage 2: they pulse twice, in time (skipped in a hurry)
    if (!hurry) for (let b = 0; b < (quick ? 1 : 2); b++) {
      for (const q of winners) { const t = cells[q.x][q.y]; t.k = 1.26; tw(t, { k: 1.16 }, 150, R.E.out); }
      await wait(quick ? 110 : 150);
    }
    // stage 3: they burst one after another, from the middle of each cluster outwards
    let last = 0;
    for (const w of e.wins) {
      const mx = w.cells.reduce((s, [x]) => s + x, 0) / w.cells.length, my = w.cells.reduce((s, [, y]) => s + y, 0) / w.cells.length;
      for (const [x, y] of w.cells) {
        const t = cells[x][y], [px, py] = cellXY(x, y), dly = hurry ? 0 : Math.hypot(x - mx, y - my) * (quick ? 14 : 28);
        last = Math.max(last, dly);
        setTimeout(() => {
          tw(t, { k: 1.3, a: 0 }, hurry ? 80 : 140, R.E.in).then(() => { if (t.a <= .01) { t.s = null; t.hl = 0; t.k = 1; t.lift = 0; } });
          shot('burst-' + BURST[w.sym], px, py + t.lift * g.cs, g.cs * 1.45, false);   // a real transparent burst (Lidor, 29.11)
          if (V4 && !CLIP('burst-' + BURST[w.sym])) {   // no painted crush clip yet: a hot flash, and the part breaks into sparks and little gears
            R.spawn({ img: 'fx-flash', x: px, y: py, w: g.cs * 1.5, s: .5, vs: 1.8, life: .35, fade: .3, alpha: .55 + .2 * (TIER4[w.sym] || 0), add: true, layer: 2 });   // 7.12: a cluster of full flashes was one white blob
            const tier = TIER4[w.sym] || 0;
            for (let q = 0; q < 3 + tier * 2; q++) R.spawn({ img: tier && q % 2 ? 'it-gold' : 'it-tur1', x: px, y: py, vx: (Math.random() - .5) * (420 + tier * 160), vy: -260 - Math.random() * (260 + tier * 120), g: 1300, w: g.cs * (.16 + Math.random() * .1), rot: Math.random() * 6, vr: (Math.random() - .5) * 14, life: .8, fade: .3, layer: 2 });
          }
          R.spawn({ img: 'fx-spark', x: px, y: py, vx: (Math.random() - .5) * 300, vy: -200 - Math.random() * 200, g: 700, w: g.cs * .4, life: .6, add: true, layer: 2 });
        }, dly);
        model[x][y] = null;
      }
    }
    await wait(last);
    tw(scene, { winDim: 0 }, 220, R.E.out);
    scene.shake = Math.max(scene.shake, 3 + e.wins.length);
    await wait(hurry ? 90 : quick ? 80 : 200);
  }
  let lastWinCells = [];
  const TIER4 = { tooth: 1, idol: 1, crown: 2 };          // v4: the bulb, the chip and the motor are worth more and show it
  // v4 (Lidor, 7.12: "yes, both", after Anvil Heart's molten bolt): an electric welding arc runs through every winning cluster.
  // It starts at the part nearest the cluster's middle and jumps from part to touching part outwards (a breadth-first tree of
  // the cluster), and every part it strikes bursts in a blue-white flash and gold sparks. Both are painted clips on black
  // (seq-arc, seq-archit, tools/build-arc.mjs), drawn added, at 30 fps: every frame two refreshes of a 60 Hz screen
  const arcs = [];
  function arcFlip(img, x, y, w, h, rot, at, alpha = .95) { arcs.push({ img, x, y, w, h, rot, alpha, t0: performance.now() + at * 1000 }); }
  function drawArcs() {
    const now = performance.now(), fps = hurry ? 75 : 30;
    for (let i = arcs.length - 1; i >= 0; i--) {
      const f = arcs[i], im = R.img(f.img), m = A[f.img]; if (!im || !m) { arcs.splice(i, 1); continue; }
      const k = Math.floor((now - f.t0) / 1000 * fps); if (k < 0) continue; if (k >= m[2]) { arcs.splice(i, 1); continue; }
      const fw = im.width / m[2];
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = f.alpha; c.translate(f.x, f.y); c.rotate(f.rot);
      c.drawImage(im, k * fw, 0, fw, im.height, -f.w / 2, -f.h / 2, f.w, f.h); c.restore();
    }
  }
  function arcChain(wins) {
    if (api.reduced || !R.img('seq-arc') || !R.img('seq-archit')) return;
    S.emit('arc');
    const cs = L.grid.cs, step = hurry ? .03 : quick ? .05 : .075;
    let n = 0;
    const hit = (x, y, at) => { const [px, py] = cellXY(x, y); arcFlip('seq-archit', px, py, cs * 1.3, cs * 1.3, Math.random() * TAU, at, .8); };
    for (const w of wins) {
      const key = (x, y) => x * 16 + y, inW = new Set(w.cells.map(([x, y]) => key(x, y)));
      const mx = w.cells.reduce((s, [x]) => s + x, 0) / w.cells.length, my = w.cells.reduce((s, [, y]) => s + y, 0) / w.cells.length;
      const root = w.cells.reduce((b, q) => Math.hypot(q[0] - mx, q[1] - my) < Math.hypot(b[0] - mx, b[1] - my) ? q : b, w.cells[0]);
      const seen = new Map([[key(...root), 0]]), queue = [root];
      hit(root[0], root[1], 0);
      while (queue.length) {
        const [x, y] = queue.shift(), d = seen.get(key(x, y));
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx, ny = y + dy, k = key(nx, ny);
          if (!inW.has(k) || seen.has(k)) continue;
          seen.set(k, d + 1); queue.push([nx, ny]);
          const at = d * step, [ax, ay] = cellXY(x, y), [bx, by] = cellXY(nx, ny), dist = Math.hypot(bx - ax, by - ay);
          if (n++ < 48) arcFlip('seq-arc', (ax + bx) / 2, (ay + by) / 2, dist * 1.12, Math.max(cs * .5, dist * .3), Math.atan2(by - ay, bx - ax), at);
          hit(nx, ny, at + step * .8);
        }
      }
    }
  }
  const BURST = { peb: 'peb', tur: 'tur', grn: 'grn', rub: 'gem', tooth: 'gold', idol: 'gold', crown: 'gold', W: 'wild', G: 'gold' };
  function chew(ch) {                            // the painted chew clip, and a little weight in the squash
    ch.chew = performance.now(); pop(ch, .94);
  }
  async function feedIn(e) {
    // v4 (from Anvil Heart's specials, one at a time): the board steps back and the robot eats alone in the furnace's light
    if (V4) { tw(scene, { winDim: 1 }, 140, R.E.out); flare(.5); }
    for (const f of e.feeds) {
      const ch = chomps.find(q => q.id === f.id); if (!ch) continue;
      ch.meals = f.meals; S.emit('chomp');
      const cx = L.grid.ix + (ch.x + 1) * L.grid.cs, cy = L.grid.iy + (ch.y + 1) * L.grid.cs;
      // up to three of the eaten stones, the ones nearest the face, fly into its mouth
      const near = lastWinCells.slice().sort((a, b) => (Math.abs(a[0] - ch.x - .5) + Math.abs(a[1] - ch.y - .5)) - (Math.abs(b[0] - ch.x - .5) + Math.abs(b[1] - ch.y - .5))).slice(0, 3);
      near.forEach(([x, y, s], k) => { const [px, py] = cellXY(x, y); setTimeout(() => fly(TILE[s], px, py, cx, cy + L.grid.cs * .35, L.grid.cs * .7, 260, .2, 3).then(() => {}), k * 50); });
      setTimeout(() => chew(ch), 200);
      for (const s of [-1, 1]) R.spawn({ img: 'fx-steam', x: cx + s * L.grid.cs * .8, y: cy - L.grid.cs * .3, vx: s * 60, vy: -80, w: L.grid.cs * .9, s: .5, vs: 1, life: .8, fade: .5, alpha: .8, layer: 2 });
      if (V4) setTimeout(() => {   // the bite: the jaws crush the parts, sparks spit from the mouth, the yard jolts
        R.spawn({ img: 'fx-flash', x: cx, y: cy + L.grid.cs * .35, w: L.grid.cs * 2.6, s: .5, vs: 1.4, life: .4, fade: .3, add: true, layer: 2 });
        if (!api.reduced) for (let q = 0; q < 9; q++) { const a = -Math.PI / 2 + (Math.random() - .5) * 2.4, sp = 200 + Math.random() * 320; R.spawn({ img: 'fx-spark', x: cx + (Math.random() - .5) * L.grid.cs * .8, y: cy + L.grid.cs * .4, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 800, w: L.grid.cs * (.14 + Math.random() * .12), life: .6, fade: .35, add: true, layer: 2 }); }
        scene.shake = Math.max(scene.shake, 5); flare(.6);
      }, hurry ? 60 : 230);
    }
    await wait(hurry ? 120 : 520);
    if (V4) tw(scene, { winDim: 0 }, 220, R.E.out);
  }
  async function eruptIn(e) {
    const ch = chomps.find(q => q.id === e.id); if (!ch) return;
    const g = L.grid, cx = g.ix + (ch.x + 1) * g.cs, cy = g.iy + (ch.y + 1) * g.cs;
    S.emit('boom'); boomAt(cx, cy, 1.6); scene.flash = Math.max(scene.flash, .3); scene.shake = Math.max(scene.shake, 12);
    ch.erupt = performance.now(); ch.gone = true;
    const em = CLIP('erupt' + ch.face); setTimeout(() => tw(ch, { a: 0 }, 220, R.E.in), em && R.img('clip-erupt' + ch.face) ? em.n / em.fps * 1000 - 200 : 0);
    if (V4) {   // from Anvil Heart's slam: the stage kicks in, the furnace flares, the board steps back for a beat, and the robot's
      // gears and plates fly out under gravity, turning as they fall
      scene.kick = 1; tw(scene, { kick: 0 }, 420, R.E.out); flare(1.2);
      tw(scene, { winDim: 1 }, 100, R.E.out).then(() => tw(scene, { winDim: 0 }, 420, R.E.out, 240));
      const BITS = ['it-gold', 'it-idol1', 'it-tooth', 'it-tur1', 'it-tur2', 'it-rub1'];
      if (!api.reduced) for (let q = 0; q < 18; q++) { const a = -Math.PI / 2 + (Math.random() - .5) * 2.8, sp = 380 + Math.random() * 520; R.spawn({ img: BITS[q % BITS.length], x: cx + (Math.random() - .5) * g.cs, y: cy + (Math.random() - .5) * g.cs, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 1500, w: g.cs * (.2 + Math.random() * .22), rot: Math.random() * 6, vr: (Math.random() - .5) * 12, life: 1.1, fade: .4, layer: 2 }); }
      if (!api.reduced) for (let q = 0; q < 16; q++) { const a = Math.random() * TAU, sp = 220 + Math.random() * 480; R.spawn({ img: 'fx-spark', x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 160, g: 900, w: g.cs * (.14 + Math.random() * .14), life: .7, fade: .35, add: true, layer: 2 }); }
    } else
    for (let q = 0; q < 14; q++) R.spawn({ img: q % 2 ? 'fx-flames' : V4 ? 'it-gold' : 'fx-rocks', x: cx, y: cy, vx: (Math.random() - .5) * 600, vy: -300 - Math.random() * 400, g: 1200, w: g.cs * (.4 + Math.random() * .4), rot: Math.random() * 6, vr: 6, life: .9, fade: .4, add: q % 2 === 0, layer: 2 });
    for (let k = 0; k < e.cells.length; k++) { const [x, y] = e.cells[k]; mult[x][y] = e.m[k]; multPop[x][y] = 1.8; const p = multPop[x]; tw(p, { [y]: 1 }, 420, R.E.elastic); model[x][y] = null; }
    S.emit('tooth', 3);
    await wait(hurry ? 180 : 500);
  }
  // v4 (from Anvil Heart's cascade): the survivors drop to the floor and the new parts fall in on top, each new one a little after
  // the one below it, and every column at its own speed, a little before or after its neighbours: never one even slide
  async function tumbleIn4(e) {
    for (let x = 0; x < N; x++) {
      const sp = hurry ? 1 : .8 + Math.random() * .45, cd = hurry ? 0 : Math.random() * 70;
      const slots = []; for (let y = 0; y < N; y++) if (model[x][y] !== 'C') slots.push(y);
      const keep = slots.filter(y => model[x][y] !== null).map(y => ({ y, s: model[x][y] }));
      const add = e.fill[x], col = add.map(s => ({ y: null, s })).concat(keep);
      let lowest = -1;
      slots.forEach((y, i) => { const it = col[i]; if (it.y !== y) lowest = Math.max(lowest, y); });
      slots.forEach((y, i) => {
        const it = col[i]; model[x][y] = it.s;
        const t = cells[x][y]; R.killTweens(t); calm(t); t.s = it.s; t.a = 1; t.k = 1; t.hl = 0; t.lift = 0; t.sx = 1; t.sy = 1;
        t.y = it.y === null ? y - add.length - 1 : it.y; t.pT = null;
        if (t.y === y) return;
        const dist = Math.abs(y - t.y), dur = (hurry ? 80 : quick ? 105 : 130) * Math.sqrt(dist) * sp + 40;
        const dly = cd + (it.y === null ? (add.length - 1 - i) * (hurry ? 0 : 18) : 0);
        tw(t, { y }, dur, FALL, dly).then(() => {
          if (Math.abs(t.y - y) > .02 || !t.s) return;
          land4(t, hurry ? .5 : .75);
          if (y === lowest && !api.reduced) { const [px, py] = cellXY(x, y); R.spawn({ img: 'fx-spark', x: px, y: py + L.grid.cs * .45, vx: (Math.random() - .5) * 260, vy: -80 - Math.random() * 160, g: 900, w: L.grid.cs * .12, life: .4, fade: .25, add: true, layer: 2 }); }
        });
      });
    }
    S.emit('peb');
    await wait(hurry ? 200 : quick ? 210 : 400);
  }
  async function tumbleIn(e) {
    if (V4) return tumbleIn4(e);
    for (let x = 0; x < N; x++) {
      const slots = []; for (let y = 0; y < N; y++) if (model[x][y] !== 'C') slots.push(y);
      const keep = slots.filter(y => model[x][y] !== null).map(y => ({ y, s: model[x][y] }));
      const add = e.fill[x], col = add.map(s => ({ y: null, s })).concat(keep);
      const newS = []; slots.forEach((y, i) => { newS.push([y, col[i]]); });
      const lowest = Math.max(-1, ...newS.filter(([y, it]) => it.y === null || it.y !== y).map(([y]) => y));
      for (const [y, it] of newS) {
        model[x][y] = it.s;
        const t = cells[x][y]; R.killTweens(t); t.s = it.s; t.a = 1; t.k = 1; t.hl = 0;
        const from = it.y === null ? -1 - (add.length - add.indexOf(it.s) ) : it.y;
        t.y = it.y === null ? y - add.length - 1 : it.y;
        if (t.y !== y) {
          const dist = Math.abs(y - t.y), dur = (hurry ? 90 : quick ? 120 : 170) * Math.sqrt(dist) + 60;
          const bottom = y === lowest, [px, py] = cellXY(x, y);
          tw(t, { y }, dur, FALL).then(() => { if (t.s) land(t, px, py, dist / 4, bottom); });
        }
        void from;
      }
    }
    S.emit('peb');
    await wait(hurry ? 200 : quick ? 190 : 380);
  }
  async function triggerMoment(n) {
    const g = L.grid;
    S.emit('goldPep3'); scene.flash = .4; scene.shake = 8;
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if (model[x][y] === 'G') { const t = cells[x][y]; t.hl = 1; pop(t, 1.35, 'k', 'kk'); const [px, py] = cellXY(x, y); for (let q = 0; q < 6; q++) R.spawn({ img: 'fx-spark', x: px, y: py, vx: (Math.random() - .5) * 300, vy: -200 - Math.random() * 200, g: 400, w: g.cs * .4, life: .9, add: true, layer: 2 }); }
    const m = L.meter; if (m) R.spawn({ img: 'fx-flash', x: m.x, y: m.y, w: m.h * .7, s: .4, vs: 1.4, life: .8, fade: .5, add: true, layer: 2 });
    await waitSkip(1500);
    void n;
  }
  async function spinEnd(e) {
    S.tension(false); scene.baseBook = e.win;
    if (e.golds >= 3) await triggerMoment(e.golds);
    if (e.win > 0 && roundCtx) setHaul(roundCtx.units(e.win));
  }

  /* ---------- LANTERN NIGHT: free spins, the multipliers stay ---------- */
  async function nightStart(e) {
    await settle(); await ensure(['bg-mid-night', 'bg-far-night', 'w-night', NIGHT_ICON]);
    S.emit('nightIn'); scene.flash = .8; S.playMusic('night', 0); S.ambience('amb_night');
    cheer();
    // the golden peppers on the board glow and fly up
    for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) if (model && model[x][y] === 'G') { const [px, py] = cellXY(x, y); R.spawn({ img: 'it-gold', x: px, y: py, vy: -500, g: -200, w: L.grid.cs, life: .9, fade: .4, layer: 2 }); }
    await tw(scene, { night: 1 }, 1000, R.E.inOut);
    for (let q = 0; q < 12; q++) R.spawn({ img: NIGHT_ICON, x: W * (.08 + q / 12 * .84), y: -L.fw, vy: 150 + Math.random() * 90, w: L.fw * .6, rot: (Math.random() - .5) * .3, vr: (Math.random() - .5) * .6, life: 2.6, fade: 1.4, alpha: .9, layer: 0 });
    for (let x = 0; x < N; x++) mult[x].fill(0);
    for (const [x, y, m] of e.seeded) { mult[x][y] = m; multPop[x][y] = 1.8; const p = multPop[x]; tw(p, { [y]: 1 }, 420, R.E.elastic); }
    // the night counts on from the base spin's win, in the book's units (never the money shown on the cart)
    scene.spins = e.spins; scene.spinNow = 0; scene.total = scene.baseBook || 0; scene.totalShow = false; scene.base = 0;
    await nightCard(e);
  }
  async function wheelIn(e) {
    await ensure(['wheel', 'spoon', 'pedestal']);
    const wh = { a: 0, rot: 0, tick: 0, hit: 0 }; scene.wheel = wh;
    S.emit('nightIn'); S.tension(true);
    await tw(wh, { a: 1 }, 600, R.E.out);
    wh.hit = .6; await waitSkip(500); wh.hit = 0;
    // the cook spins it: several turns, slowing down onto the segment of the book
    const target = -wAng(e.seg) + (Math.random() - .5) * WSTEP * .6 - TAU * (5 + Math.floor(Math.random() * 2));
    const spin = { t: 0 }, r0 = wh.rot, dur = hurry ? 1600 : 4800;
    let lastTick = 0;
    const run = () => { const t = spin.t, ease = 1 - Math.pow(1 - t, 3.2); wh.rot = r0 + (target - r0) * ease;
      const seg = Math.floor(-wh.rot / WSTEP); if (seg !== lastTick) { lastTick = seg; wh.tick = .35; tw(wh, { tick: 0 }, 140, R.E.out); S.emit('tick'); }
      if (spin.t < 1) requestAnimationFrame(run); };
    run();
    await tw(spin, { t: 1 }, dur, R.E.lin);
    S.tension(false); wh.hit = 1; scene.flash = .5; S.emit('tier2');
    // the prize card
    const seg = WHEEL[e.seg]; wh.card = { ...seg, s: .3 }; tw(wh.card, { s: 1 }, 420, R.E.back); scene.shake = seg.x >= 5000 ? 28 : 10;
    if (seg.x >= 5000) { scene.flash = 1; S.emit('tier3'); for (let q = 0; q < 40; q++) { const a2 = Math.random() * TAU, v = 300 + Math.random() * 700; R.spawn({ img: 'fx-spark', x: W / 2, y: H * .47, vx: Math.cos(a2) * v, vy: Math.sin(a2) * v, g: 300, w: H * .03, life: 1.4, add: true, layer: 2 }); } }
    await waitSkip(1900);
    await tw(wh, { a: 0 }, 400, R.E.in); scene.wheel = null;
  }
  /* ---------- ASSEMBLY LINE: free spins on the night board; every chomper that blows spits out a robot part ---------- */
  const LINE_ASSETS = ['ln-belt', 'ln-cradle', 'ln-bp', 'ln-bin', 'lp-0', 'lp-1', 'lp-2', 'lp-3', 'lp-4', 'lb-0', 'lb-1', 'lb-2', 'lb-3', 'w-line', 'w-robot', 'w-mega', 'clip-line-alive'];
  async function lineStart(e) {
    await settle(); await ensure(['bg-mid-night', 'bg-far-night', 'w-total'].concat(LINE_ASSETS));
    S.emit('nightIn'); scene.flash = .8; S.playMusic('night', 0); S.ambience('amb_night');
    document.body.classList.add('rc-line');
    scene.line = { a: 0, q: [{ have: new Set(), done: false }], bin: 0, binParts: [], built: 0, pop: [1, 1, 1, 1, 1], alive: null, robotA: 1, badge: null, binPop: 1, melt: 0 };
    tw(scene, { night: 1 }, 1000, R.E.inOut); await tw(scene.line, { a: 1 }, 700, R.E.out);
    for (let x = 0; x < N; x++) mult[x].fill(0);
    scene.spins = e.spins; scene.spinNow = 0; scene.total = 0; scene.totalShow = false; scene.base = 0;
    await lineCard(e);
  }
  async function lineCard(e) {
    const st = document.getElementById('lzStage'); if (!st) return;
    const card = document.createElement('div'); card.className = 'rc-ncard'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Assembly line');
    const im = document.createElement('img'); im.src = 'assets/w-line.webp'; im.alt = 'ASSEMBLY LINE';
    const big = document.createElement('b'); big.textContent = e.spins + ' FREE SPINS';
    const p = document.createElement('p'); p.textContent = 'Every chomper that blows spits out a robot part. Five parts build a robot that pays up to 2,500×.';
    card.append(im, big, p, document.createElement('i')); st.append(card);
    requestAnimationFrame(() => card.classList.add('on'));
    S.emit('tier1');
    await waitSkip(3600);
    card.classList.remove('on'); setTimeout(() => card.remove(), 400);
  }
  // sparks from the cradle's welding torches onto a spot
  function weld(x, y, big = 1) {
    const ln = scene.line, B = ln && ln.box; if (!B) return;
    flare(.4 * big); S.emit('tooth', 1);
    if (api.reduced) return;
    for (const [tx, ty] of B.torch) for (let q = 0; q < 5 * big; q++) { const a = Math.atan2(y - ty, x - tx) + (Math.random() - .5) * .9, sp = 260 + Math.random() * 320; R.spawn({ img: 'fx-spark', x: tx, y: ty, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 700, w: B.w * (.025 + Math.random() * .025), life: .5, fade: .3, add: true, layer: 2 }); }
    R.spawn({ img: 'fx-flash', x, y, w: B.w * .3 * big, s: .4, vs: 1.6, life: .35, fade: .25, add: true, layer: 2 });
  }
  async function partIn(e) {
    const ln = scene.line; if (!ln || !ln.box) return;
    const B = ln.box, g = L.grid, ch = chomps.find(q => q.id === e.id);
    const sx = ch ? g.ix + (ch.x + 1) * g.cs : g.x + g.s / 2, sy = ch ? g.iy + (ch.y + 1) * g.cs : g.y + g.s / 2;
    let cur = ln.q[ln.q.length - 1]; if (cur.done) { cur = { have: new Set(), done: false }; ln.q.push(cur); }
    const front = cur === ln.q[0], ms = hurry ? 260 : 620, into = p => { const pb = partBox(p, B.bp); return front ? pb : { x: B.bp.x + B.bp.w / 2, y: B.bp.y + B.bp.h / 2, w: pb.w * .6 }; };
    const seat = p => { cur.have.add(p); S.emit('weld'); if (!front) return; ln.pop[p] = 1.3; tw(ln.pop, { [p]: 1 }, 420, R.E.elastic); const pb = partBox(p, B.bp); weld(pb.x, pb.y); };
    S.emit('partFly');
    if (e.dup) {                                   // the robot has it already: into the scrap bin
      const [bx, by, bw] = binSlot(B.bin, Math.min(2, ln.binParts.length));
      await fly('lp-' + e.part, sx, sy, bx, by, bw * 1.4, ms, .35, 3);
      ln.binParts.push(e.part); ln.binPop = 1.15; tw(ln, { binPop: 1 }, 320, R.E.elastic); S.emit('bin');
    } else { const t = into(e.part); await fly('lp-' + e.part, sx, sy, t.x, t.y, t.w, ms, .3, 0); seat(e.part); }
    if (e.forge !== undefined) {                   // three in the bin: they melt into the part the robot is missing
      await wait(hurry ? 80 : 240);
      ln.melt = .9; tw(ln, { melt: 0 }, 600, R.E.out); flare(.8); S.emit('forge'); scene.shake = Math.max(scene.shake, 6);
      ln.binParts = [];
      const t = into(e.forge); await fly('lp-' + e.forge, B.bin.x, B.bin.y, t.x, t.y, t.w, hurry ? 240 : 520, .4, 0); seat(e.forge);
    }
    if (e.built !== undefined) {                   // the fifth part: the robot is whole, and waits for the end of the spin
      cur.done = true;
      if (front) { weld(B.bp.x + B.bp.w / 2, B.bp.y + B.bp.h / 2, 2.2); scene.flash = Math.max(scene.flash, .35); S.emit('goldPep3'); }
      await wait(hurry ? 100 : 380);
    }
  }
  // a whole robot comes alive: it pays its prize (the spin's win is already counted), then walks off and a new one starts
  async function robotIn(e) {
    const ln = scene.line; if (!ln) return;
    await ensure(['clip-line-alive', e.tier >= 3 ? 'w-mega' : 'w-robot', 'lb-' + e.tier]);
    const B = ln.box, units = roundCtx ? roundCtx.units(e.x * 100) : 0;
    ln.alive = { t0: performance.now(), tier: e.tier }; ln.robotA = 1; ln.badge = { tier: e.tier, s: .3 }; tw(ln.badge, { s: 1 }, 420, R.E.back);
    S.emit('robot'); scene.flash = .6; scene.shake = 14 + e.tier * 5; scene.kick = 1; tw(scene, { kick: 0 }, 420, R.E.out); flare(1.3);
    if (B) weld(B.bp.x + B.bp.w / 2, B.bp.y + B.bp.h * .4, 3);
    await waitSkip(hurry ? 250 : 700);
    const t = { img: e.tier >= 3 ? 'w-mega' : 'w-robot', s: .3, a: 1, oy: -H * .06, amount: units, exact: true, ns: .85 };
    scene.title = t; scene.dark = .35; tw(t, { s: 1 }, 420, R.E.back); S.emit('tier' + Math.min(3, e.tier + 1));
    if (e.tier >= 2 && !api.reduced) for (let q = 0; q < 30; q++) setTimeout(() => R.spawn({ img: q % 3 ? 'it-gold' : 'fx-spark', x: Math.random() * W, y: -L.fw * .3, vx: (Math.random() - .5) * 80, vy: 200 + Math.random() * 300, g: 900, w: L.fw * (.16 + Math.random() * .12), rot: Math.random() * 6, vr: (Math.random() - .5) * 8, life: 2.2, fade: .5, add: q % 3 === 0, layer: 2 }), q * 50);
    await waitSkip(hurry ? 700 : 2200);
    await tw(t, { a: 0 }, 300); if (scene.title === t) { scene.title = null; scene.dark = 0; }
    if (roundCtx) { setHaul(roundCtx.units(e.total)); scene.total = e.total; }
    await tw(ln, { robotA: 0 }, hurry ? 150 : 400, R.E.in);
    ln.alive = null; ln.robotA = 1; ln.badge = null; ln.built++;
    ln.q.shift(); if (!ln.q.length) ln.q.push({ have: new Set(), done: false });
  }
  async function wheelWin(e) {
    const units = roundCtx ? roundCtx.units(e.w) : 0;
    setHaul(roundCtx ? roundCtx.units(e.total) : 0); setWin(roundCtx ? roundCtx.units(e.total) : 0);
    void units;
  }

  /* ---------- The round ---------- */
  let chain = Promise.resolve();
  const settle = async () => { await chain; };
  function resetStage(soft) {
    R.clearParts(); scene.flyers = []; scene.labels = []; scene.title = null; scene.bird = null; scene.wheel = null;
    scene.haul = 0; scene.haulShow = false; scene.cartLevel = 0; scene.dark = 0; scene.flash = 0; scene.spins = 0; scene.spinNow = 0;
    scene.totalShow = false; scene.total = 0; scene.win = 0; scene.winDim = 0; scene.antic = 0; scene.winA = 0; scene.base = 0; scene.baseBook = 0;
    scene.frenzy = 0; scene.anticCol = {}; arcs.length = 0;
    scene.line = null; document.body.classList.remove('rc-line');
    if (!soft) scene.night = 0;
    for (let x = 0; x < N; x++) mult[x].fill(0);
    chain = Promise.resolve();
  }
  async function play(events, ctx) {
    roundCtx = ctx; busy = true; hurry = false; resetStage();
    document.body.classList.add('rc-busy');
    S.wake(); S.setLevel(0);
    const need = [];
    if (events.some(q => q.type === 'night')) need.push('bg-mid-night', 'bg-far-night', 'w-night', NIGHT_ICON, 'w-total');
    if (events.some(q => q.type === 'wheel')) need.push('wheel', 'spoon', 'pedestal');
    if (events.some(q => q.type === 'line')) need.push('bg-mid-night', 'bg-far-night', 'w-total', ...LINE_ASSETS);
    if (events.some(q => q.type === 'bird')) need.push('bird1');
    ensure(need).then(() => { if (!V4 && need.includes('bg-mid-night')) setTimeout(() => fallMasks('bg-mid-night', true), 0); });
    const cost = ctx.cost;
    let feature = false, inNight = false;
    // a round under the price keeps its motion (the stones always fall like stones); only its pauses get shorter
    quick = ctx.winX / cost < 1 && !events.some(q => q.type === 'night' || q.type === 'wheel' || q.type === 'line');
    // v4 THE PRESS (boardIn4): a spin that really brings something slams in at once. From the book: a robot erupts, three golden
    // cards, or a chain of 3 wins and more (about 1 spin in 14, measured in the base books). In the night shift a robot erupts on
    // almost every spin, so there only a chain of 4 and more or three cards (about 1 in 30)
    if (V4) events.forEach((e, k) => {
      if (!e || e.type !== 'board') return;
      let wins = 0, er = 0;
      for (let j = k + 1; j < events.length && events[j] && events[j].type !== 'board'; j++) { if (events[j].type === 'wins') wins++; if (events[j].type === 'erupt') er++; }
      const golds = e.g.flat().filter(v => v === 'G').length, night = events.slice(0, k).some(q => q && (q.type === 'night' || q.type === 'line'));
      e.hot = night ? wins >= 4 || golds >= 3 : er > 0 || wins >= 3 || golds >= 3;
    });
    for (const e of events) {
      if (!e || !e.type) continue;
      if (e.type === 'board') await boardIn(e, inNight);
      else if (e.type === 'bird') await birdIn(e);
      else if (e.type === 'wins') await winsIn(e);
      else if (e.type === 'feed') await feedIn(e);
      else if (e.type === 'erupt') await eruptIn(e);
      else if (e.type === 'tumble') await tumbleIn(e);
      else if (e.type === 'spinEnd') {
        await spinEnd(e);
        if (!events.some(q => q.type === 'night' || q.type === 'wheel')) await celebrate(ctx.winUnits, ctx.winX, cost, ctx.capped);
      } else if (e.type === 'wheel') { feature = true; await wheelIn(e); }
      else if (e.type === 'wheelWin') { await wheelWin(e); if (!events.some(q => q.type === 'night')) await celebrate(ctx.winUnits, ctx.winX, cost, ctx.capped); }
      else if (e.type === 'night') { feature = true; inNight = true; await nightStart(e); }
      else if (e.type === 'line') { feature = true; inNight = true; await lineStart(e); }
      else if (e.type === 'part') await partIn(e);
      else if (e.type === 'robot') await robotIn(e);
      else if (e.type === 'fs') { scene.spinNow = e.n; scene.spins = e.of; scene.base = roundCtx ? scene.total : 0; }
      else if (e.type === 'more' && scene.line && scene.line.box) { const B = scene.line.box; S.emit('goldPep3'); scene.spins = e.of; label('+3', B.x + B.w / 2, B.y + B.h * .3, B.w * .16, { hold: 900 }); scene.flash = .25; await waitSkip(900); }
      else if (e.type === 'more') {
        // the +5 of a retrigger: at the card reader, and where the reader is not shown (a phone, a 16:9 window, the small
        // popout: 11.12, that case stopped the round with an error) over the spin counter on the board's foot
        S.emit('goldPep3'); scene.spins = e.of; const m = L.meter, nh = L.nightHud, cs = L.grid.cs;
        const px = m ? m.x : nh.x, py = m ? m.y - m.h * .55 : nh.y - cs * .5, ph = m ? m.h * .1 : Math.max(18, cs * .55);
        label('+5', px, py, ph, { hold: 900 });
        R.spawn({ img: 'fx-flash', x: m ? m.x : nh.x, y: m ? m.y : nh.y, w: m ? m.h * .7 : cs * 2.4, s: .4, vs: 1.4, life: .8, fade: .5, add: true, layer: 2 }); scene.flash = .3; await waitSkip(1100);
      }
      else if (e.type === 'fsEnd') { scene.total = e.total; if (e.win > 0) { setHaul(roundCtx.units(e.total)); } await wait(hurry ? 60 : 200); }
      else if (e.type === 'nightEnd' || e.type === 'lineEnd') {
        const big = ctx.capped || ctx.winX / cost >= TIERS[0];
        if (big) { await settle(); await celebrate(ctx.winUnits, ctx.winX, cost, ctx.capped); await nightEnd(e, true); }
        else { await nightEnd(e); await celebrate(ctx.winUnits, ctx.winX, cost, ctx.capped); }
      }
    }
    await settle();
    ctx.setWin(ctx.winUnits);
    if (scene.frenzy > .01) tw(scene, { frenzy: 0 }, 600, R.E.out);   // the press cools down when the round is over
    busy = false; document.body.classList.remove('rc-busy');
    return { feature };
  }

  /* ---------- 2x and up, below the first title (standard 7.2): the cart bursts, the cook cheers, the amount
     rises over the board, holds, and drops back into the cart sign. About 1.9s, the spin button or Space skips it ---------- */
  async function midWin(units) {
    S.emit('winSmall'); cheer();
    const [cx, cy] = cartTop(), b = L.board || { x: W * .3, y: H * .1, w: W * .4, h: H * .5 };
    scene.flash = Math.max(scene.flash, .3); scene.shake = Math.max(scene.shake, 6);
    R.spawn({ img: 'fx-spark', s: .4, vs: 2.6, add: true, seqOff: true, x: cx, y: cy - L.fw * .2, w: L.fw * 1.9, life: .6, fade: .1, add: true, layer: 2 });
    const gems = ['it-tur1', 'it-rub1', 'it-tur2', 'it-rub2', 'fx-spark'];
    for (let q = 0; q < 18; q++) setTimeout(() => R.spawn({ img: gems[q % 5], x: cx + (Math.random() - .5) * L.fw * .4, y: cy, vx: (Math.random() - .5) * 560, vy: -560 - Math.random() * 400, g: 1300, w: L.fw * (q % 5 === 4 ? .3 : .15 + Math.random() * .08), rot: Math.random() * 6, vr: (Math.random() - .5) * 10, life: 1.15, fade: .3, add: q % 5 === 4, layer: 2 }), (hurry ? 10 : 40) * q);
    scene.haulPop = 1.4; tw(scene, { haulPop: 1 }, 600, R.E.elastic);
    faces.forEach((f, j) => setTimeout(() => pop(f, 1.14), j * 70));
    for (let q = 0; q < 16; q++) setTimeout(() => R.spawn({ img: q % 2 ? 'it-gold' : 'it-tur1', x: b.x + Math.random() * b.w, y: b.y - L.fw * .3, vx: (Math.random() - .5) * 60, vy: 120 + Math.random() * 200, g: 900, w: L.fw * (.14 + Math.random() * .08), rot: Math.random() * 6, vr: (Math.random() - .5) * 8, life: 1.3, fade: .4, layer: 2 }), q * 45);
    const l = { text: money(units), x: cx, y: cy - L.fw * .3, h: L.fw * .36, s: .4, a: 1 };
    scene.labels.push(l);
    const mx = b.x + b.w / 2, my = b.y + b.h * .42;
    await tw(l, { x: mx, y: my, s: 1.9 }, 480, R.E.back);
    S.emit('tooth', 3); scene.shake = Math.max(scene.shake, 4);
    R.spawn({ img: 'fx-flash', x: mx, y: my, w: L.fw * 2.2, s: .4, vs: 2.4, life: .3, fade: .2, add: true, layer: 2 });
    for (let q = 0; q < 8; q++) { const a = q / 8 * TAU; R.spawn({ img: 'fx-spark', x: mx, y: my, vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, drag: .06, w: L.fw * .28, life: .7, fade: .4, add: true, layer: 2 }); }
    l.s = 2.2; tw(l, { s: 1.9 }, 300, R.E.elastic);
    await wait(650);
    await tw(l, { x: cx, y: cy - L.fw * .1, s: .5, a: .3 }, 380, R.E.in);
    scene.labels = scene.labels.filter(q => q !== l);
    scene.haulPop = 1.5; tw(scene, { haulPop: 1 }, 420, R.E.elastic); S.emit('peb', 8);
    await wait(250);
  }

  /* ---------- The win moment (from the round's price, standard 7.1 and fix #3) ---------- */
  async function celebrate(units, x, cost, capped) {
    const ratio = x / cost;
    if (ratio < 1) { await wait(420); return; }                       // below the price: quiet, half a second
    let tier = -1; TIERS.forEach((t, k) => { if (ratio >= t) tier = k; });
    if (capped) tier = 3;
    if (tier < 0 && ratio >= 2) { await midWin(units); return; }       // 2x and up, below SPICY: a moment of its own (standard 7.2, 1.2)
    if (tier < 0) {                                                    // above the price, below SPICY: a short moment
      S.emit('winSmall'); cheer();
      const [cx, cy] = cartTop();
      for (let q = 0; q < 10; q++) R.spawn({ img: q % 2 ? 'fx-spark' : 'it-tur1', x: cx, y: cy, vx: (Math.random() - .5) * 500, vy: -300 - Math.random() * 300, g: 1100, w: L.fw * (q % 2 ? .3 : .14), rot: Math.random() * 6, vr: 6, life: .9, add: q % 2 === 1, layer: 2 });
      scene.haulPop = 1.4; tw(scene, { haulPop: 1 }, 600, R.E.elastic);
      await wait(1400);
      return;
    }
    // the big moment (standard 7.1): the light is pulled in, the count climbs THROUGH the tiers (each lands with its own
    // IMPACT: flash, shake, a camera kick, a 260 ms freeze, a second wave), the title lives the whole time (pulse, wobble,
    // its own fire), the count grows and beats from 65%, a world fountain speeds up. The spin button / Space
    // ends the current stage at once: first to the next tier, then to the end.
    const top = tier, steps = TITLES.slice(0, top + 1), hadHaul = scene.haulShow, hadTotal = scene.totalShow;
    scene.haulShow = false; scene.totalShow = false;
    await ensure(steps.concat(capped ? ['w-max'] : []));
    const sp = roundCtx ? roundCtx.speed() : 1, skip0 = skipReq;
    S.hold(.06); cheer();
    const pre = 650;
    scene.dark = 0; R.spawn({ img: 'fx-flash', x: L.title.x, y: L.title.y, w: L.fw * 3, s: 1.6, vs: -2.2, life: pre / 1000 * sp, fade: .2, add: true, alpha: .6, layer: 2 });
    await Promise.race([tw(scene, { dark: .5 }, pre, R.E.in), waitSkip(pre)]); scene.dark = .5;
    const cel = document.querySelector('.rc-celeb');
    const t = { img: steps[0], s: .3, a: 1, oy: -H * .05, amount: 0, ns: 1, rot: -.05, exact: false, tier: 0, live: true };
    scene.title = t;
    const NAMES = ['SPICY', 'SCORCHER', 'INFERNO', 'VOLCANIC'];
    const land = async k => {                                           // one tier lands: IMPACT
      t.img = steps[k]; t.tier = k; t.s = .55; t.rot = (k % 2 ? .06 : -.06);
      tw(t, { s: 1, rot: 0 }, 380, R.E.back);
      scene.flash = .85; scene.shake = 16 + k * 7; scene.kick = 1; tw(scene, { kick: 0 }, 420, R.E.out);
      S.emit('tier' + k); S.emit('boom');
      if (cel) { cel.textContent = NAMES[k] + ' ' + money(units); cel.classList.add('on'); }
      tierFx(k, true);
      cheer();
      faces.forEach((f, j) => { setTimeout(() => pop(f, 1.12 + k * .04), j * 60); if (k >= 2) f.st = 'hot'; });
      await waitSkip(260);                                              // the freeze
      tierFx(k, false);                                                 // the second wave
    };
    await land(0);
    // the count, in one segment per tier: each ends exactly on the next tier's threshold
    const ends = [];
    for (let k = 0; k < top; k++) ends.push(Math.round(units * TIERS[k + 1] / ratio));
    ends.push(units);
    const SEG = capped ? [1000, 1000, 1000, 7000] : [2100, 1500, 1500, 1800];
    const p = { v: 0 }, total = ends.length;
    const stop = S.count(SEG.slice(0, total).reduce((s, v) => s + v, 0) / 1000 * sp, top);
    const grow = Math.sqrt(Math.min(ratio, 50) / 50);                   // the count's size follows the win (7.2)
    let fountainAt = 0;
    const tick = () => {
      if (scene.title !== t) return;
      t.amount = Math.min(units, Math.round(p.v));
      const prog = p.v / Math.max(1, units);
      t.ns = .75 + .55 * grow * Math.min(1, prog * 1.4) + (prog > .65 && prog < 1 ? Math.sin(T * 18) * .05 : 0);
      if (T > fountainAt && !api.reduced && prog < 1) {                // a fountain from the cart, faster and faster
        fountainAt = T + Math.max(.015, .09 - .075 * prog * prog * prog);
        const [cx, cy] = cartTop(), imgs = ['it-tur1', 'it-rub1', 'it-gold', 'it-tur2', 'it-rub2', 'it-idol1'];
        R.spawn({ img: imgs[(Math.random() * imgs.length) | 0], x: cx, y: cy, vx: (Math.random() - .5) * 700, vy: -700 - Math.random() * 500, g: 1500, w: L.fw * (.14 + Math.random() * .12), rot: Math.random() * 6, vr: (Math.random() - .5) * 12, life: 1.4, fade: .4, layer: 2 });
      }
      if (t.amount < units) requestAnimationFrame(tick);
    };
    tick();
    for (let k = 0; k < total; k++) {
      const done = tw(p, { v: ends[k] }, SEG[k], k === total - 1 ? R.E.out : R.E.lin);
      const skipped = await Promise.race([done.then(() => false), waitSkip(SEG[k] + 50)]);
      if (skipped) { if (R.killTweens) R.killTweens(p); p.v = ends[k]; }
      if (k < total - 1) await land(k + 1);
    }
    stop(); p.v = units; t.amount = units; t.exact = true;
    t.ns = 1.35 * (.75 + .55 * grow); tw(t, { ns: .75 + .55 * grow }, 420, R.E.elastic); scene.shake = 14; S.emit('boom');
    if (capped) {                                                       // the max win: its own screen
      t.img = 'w-max'; t.s = .6; t.oy = -H * .04; const ms = L.land ? 1.5 : 1.05; tw(t, { s: ms }, 500, R.E.back); scene.flash = 1; scene.shake = 34; S.emit('tier3');
      for (let q = 0; q < 3; q++) R.spawn({ img: 'fx-flash', x: L.title.x, y: L.title.y, w: W * .9, s: .3 + q * .2, vs: 1.2, life: 1.6, fade: .8, add: true, alpha: .7, rot: q, vr: .4, layer: 2 });
      if (cel) cel.textContent = 'MAX WIN ' + money(units);
      for (let q = 0; q < 40; q++) setTimeout(() => R.spawn({ img: q % 3 ? 'it-gold' : 'it-tooth', x: Math.random() * W, y: -L.fw * .3, vx: (Math.random() - .5) * 80, vy: 200 + Math.random() * 300, g: 900, w: L.fw * (.18 + Math.random() * .12), rot: Math.random() * 6, vr: (Math.random() - .5) * 8, life: 2.4, fade: .5, layer: 2 }), q * 60);
      faces.forEach(f => { f.st = 'hot'; pop(f, 1.2); });
      for (let q = 0; q < 8; q++) { if (await waitSkip(250)) break; t.s = (L.land ? 1.5 : 1.05) * 1.06; tw(t, { s: L.land ? 1.5 : 1.05 }, 220, R.E.out); }
    }
    await waitSkip(skipReq !== skip0 ? 500 : [2100, 2300, 2600, 3000][top]);
    await tw(t, { a: 0, s: .9 }, 300, R.E.in);
    scene.title = null; tw(scene, { dark: 0 }, 300); scene.tint = null; scene.haulShow = hadHaul; scene.totalShow = hadTotal;
    faces.forEach(f => { if (f.st === 'hot') f.st = 'idle'; });
    const cel2 = document.querySelector('.rc-celeb'); if (cel2) cel2.classList.remove('on');
    S.hold(1);
  }
  // each tier its own fire: SPICY sparks, SCORCHER rising flames, INFERNO a ring of fire and embers, VOLCANIC falling rocks
  // and lava light. first = the hit, else = the second wave
  function tierFx(k, first) {
    const x = L.title.x, y = L.title.y, w = L.title.w;
    scene.tint = ['#ff7a1a', '#ff5a00', '#ff2a00', '#d80c00'][k]; scene.tintA = .06 + k * .04;
    if (first) for (let q = 0; q < 3 + k * 2; q++) R.spawn({ img: 'fx-spark', s: .4, vs: 2.6, add: true, seqOff: true, x: x + (Math.random() - .5) * w * .8, y: y + (Math.random() - .5) * w * .3, w: L.fw * (1.2 + Math.random() * (1 + k * .3)), life: .6, fade: .1, add: true, layer: 2 });
    if (k >= 1) for (let q = 0; q < (first ? 6 : 10) + k * 3; q++) R.spawn({ img: 'fx-flames', x: x + (Math.random() - .5) * w * .9, y: y + w * .12, vx: (Math.random() - .5) * 60, vy: -160 - Math.random() * 220, w: L.fw * (.4 + Math.random() * .4), s: .6, vs: .8, life: .9 + Math.random() * .4, fade: .5, add: true, layer: 2 });
    if (k >= 2) for (let q = 0; q < 24; q++) { const a = q / 24 * TAU; R.spawn({ img: 'fx-spark', x, y, vx: Math.cos(a) * (first ? 700 : 420), vy: Math.sin(a) * (first ? 700 : 420), drag: .04, w: L.fw * .35, life: 1, fade: .5, add: true, layer: 2 }); }
    if (k >= 3) for (let q = 0; q < 14; q++) R.spawn({ img: V4 ? 'it-gold' : 'fx-rocks', x: Math.random() * W, y: -L.fw * .4, vx: (Math.random() - .5) * 100, vy: 300 + Math.random() * 400, g: 1600, w: L.fw * (.2 + Math.random() * .25), rot: Math.random() * 6, vr: (Math.random() - .5) * 10, life: 1.5, fade: .3, layer: 2 });
    if (!first) for (let q = 0; q < 6; q++) R.spawn({ img: 'fx-smoke', x: x + (Math.random() - .5) * w, y: y + w * .1, vx: (Math.random() - .5) * 120, vy: -60 - Math.random() * 80, w: L.fw * .9, s: .5, vs: .9, life: 1.2, fade: .8, alpha: .5, layer: 2 });
  }

  // the opening card of the night (it goes on its own after a while, so autoplay never stops on it)
  async function nightCard(e) {
    const st = document.getElementById('lzStage'); if (!st) return;
    const card = document.createElement('div'); card.className = 'rc-ncard'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', 'Lantern night');
    const im = document.createElement('img'); im.src = 'assets/w-night.webp'; im.alt = 'LANTERN NIGHT';
    const big = document.createElement('b'); big.textContent = e.spins + ' FREE SPINS';
    const p = document.createElement('p'); p.textContent = v4t('Every stone face erupts at its first meal, and the multipliers stay all night' + (e.seeded && e.seeded.length ? '. ' + e.seeded.length + ' already on the board' : '') + '.');
    const go = document.createElement('i'); go.textContent = '';
    card.append(im, big, p, go); st.append(card);
    requestAnimationFrame(() => card.classList.add('on'));
    S.emit('tier1');
    const s0 = skipReq;
    await waitSkip(skipReq === s0 ? 3600 : 0);
    card.classList.remove('on'); setTimeout(() => card.remove(), 400);
  }
  async function nightEnd(e, counted) {
    await settle(); await ensure(['w-total']);
    S.emit('nightOut');
    const units = roundCtx.units(e.total);
    const t = { img: 'w-total', s: .3, a: 1, oy: 0, amount: counted ? units : 0, exact: !!counted };
    scene.haulShow = false; scene.totalShow = false;
    scene.title = t; scene.dark = .35;
    await tw(t, { s: 1 }, 420, R.E.back);
    if (counted) await waitSkip(1600);
    else {
      const p = { v: 0 }, stop = S.count(1.6 * roundCtx.speed(), 2);
      const tick = () => { t.amount = Math.round(p.v); if (scene.title === t && p.v < units) requestAnimationFrame(tick); };
      tick(); await Promise.race([tw(p, { v: units }, 1600), waitSkip(1600)]); stop(); p.v = units; t.amount = units; t.exact = true;
      await waitSkip(1400);
    }
    await tw(t, { a: 0 }, 300); scene.title = null; scene.dark = 0;
    setHaul(units, false);
    scene.spins = 0; scene.totalShow = false; for (let x = 0; x < N; x++) mult[x].fill(0);
    if (scene.line) { const ln = scene.line; document.body.classList.remove('rc-line'); tw(ln, { a: 0 }, 600, R.E.in).then(() => { if (scene.line === ln) scene.line = null; }); }
    await tw(scene, { night: 0 }, 800, R.E.inOut);
    S.playMusic('day', 0); S.ambience('amb_day');
  }

  /* ---------- The bar: one low row in the world's own stone (fix #1) ---------- */
  function buildBar() {
    const $ = id => document.getElementById(id), panel = $('lzPanel'), app = $('lzApp'), stage = $('lzStage');
    const box = (cls, kids) => { const d = document.createElement('div'); d.className = cls; kids.forEach(k => k && d.append(k)); return d; };
    const replay = !!(window.LZ && LZ.params && LZ.params.replay);
    const L1 = box('rc-bl', [$('lzWallet')]);
    const corner = box('rc-corner', [$('lzInfo'), $('lzSound')]);
    const hurryBtn = document.createElement('button');
    hurryBtn.type = 'button'; hurryBtn.className = 'rc-hurry'; hurryBtn.setAttribute('aria-label', 'Skip');
    hurryBtn.addEventListener('click', () => { skipReq++; S.emit('click'); });   // standard 1.5: skips a celebration, never speeds up the round (only TURBO does)
    const spin = box('rc-spin', [$('lzAction'), hurryBtn]);
    const amt = document.querySelector('#lzField .lz-amount');
    let C;
    if (!replay) C = box('rc-bc', [$('lzMinus'), box('rc-spinw', [spin, amt]), $('lzPlus')]);
    else C = box('rc-bc', [spin]);
    const R1 = box('rc-br', [$('lzWinBox'), box('rc-quick', [$('lzFast'), $('lzAuto')])]);
    { const am = document.querySelector('#lzField .lz-amount'), ab = am && am.querySelector('b'); let lastA = ab ? ab.textContent : '';
      if (ab) new MutationObserver(() => { if (ab.textContent !== lastA) { lastA = ab.textContent; am.classList.remove('rc-pop'); void am.offsetWidth; am.classList.add('rc-pop'); } }).observe(ab, { childList: true, characterData: true, subtree: true }); }
    // the win panel pops each time a new win lands in it
    { const wb = R1.querySelector('.lz-win'), wn = wb && wb.querySelector('b'); let last = wn ? wn.textContent : ''; if (wn)
      new MutationObserver(() => { const t = wn.textContent; if (t !== last) { last = t; clearTimeout(wb._pt); wb._pt = setTimeout(() => { if (wb.classList.contains('has')) { wb.classList.remove('rc-pop'); void wb.offsetWidth; wb.classList.add('rc-pop'); } }, 90); } }).observe(wn, { childList: true, characterData: true, subtree: true }); }
    // Lidor, 7.12 (the bar again, "much prettier"): on wide screens the painted console under the board holds the bar (game.css)
    panel.prepend(box('rc-con', []), L1, C, R1);
    app.classList.add('rc-app');
    // the two features hang on the stage as wooden signs; the pepper switch stands by the cook
    const signs = box('rc-signs', []);
    document.querySelectorAll('.lz-feat').forEach(b => { b.classList.add('rc-sign'); signs.append(b); });
    // 7.12: the price is stamped on the crate's brass tag; a longer price (a higher bet) gets smaller letters to stay on it
    { const fit = () => signs.querySelectorAll('small').forEach(e => e.style.setProperty('--pfit', (.21 / (Math.max(1, e.textContent.trim().length) * .52)).toFixed(4)));
      signs.querySelectorAll('small').forEach(e => new MutationObserver(fit).observe(e, { childList: true, characterData: true, subtree: true })); fit(); }
    // Lidor, 8.12 ("all the special features in one part that opens them"): on a phone one crate at the top right opens
    // the three hanging crates over the game; a crate bought, the backdrop or the close button shuts them again
    const buyAll = document.createElement('button'); buyAll.type = 'button'; buyAll.className = 'rc-buyall';
    buyAll.innerHTML = '<span>BONUS BUY</span><small>×' + signs.querySelectorAll('.rc-sign').length + '</small>';
    // 11.12: "bonus buy" is on Stake's social list: there the crate reads GET BONUS (their own word for it). The flag can
    // arrive with the session, after the bar is built, so the words are set again when the game starts
    socialWords = () => { const so = !!(api && api.social), one = !!(L && L.tinyBar); buyAll.firstChild.textContent = one ? 'BONUS' : so ? 'GET BONUS' : 'BONUS BUY'; buyAll.setAttribute('aria-label', so ? 'Get bonus' : 'Bonus buy'); };
    socialWords();
    const buyBack = document.createElement('div'); buyBack.className = 'rc-buyback';
    const buyClose = document.createElement('button'); buyClose.type = 'button'; buyClose.className = 'rc-buyclose'; buyClose.setAttribute('aria-label', 'Close');
    const buyShut = () => document.documentElement.classList.remove('rc-buyopen');
    buyAll.addEventListener('click', () => { S.emit('click'); document.documentElement.classList.add('rc-buyopen'); });
    buyBack.addEventListener('click', buyShut); buyClose.addEventListener('click', () => { S.emit('click'); buyShut(); });
    signs.querySelectorAll('.rc-sign').forEach(b => b.addEventListener('click', buyShut));
    addEventListener('keydown', e => { if (e.key === 'Escape') buyShut(); });
    const modes = $('lzModes');
    const holder = box('rc-stagebox', [buyBack, signs, buyAll, buyClose, modes, corner]);
    stage.append(holder);
    if (modes) modes.querySelectorAll('button').forEach(b => b.addEventListener('click', () => {
      S.emit('click');
      if (matchMedia('(max-aspect-ratio:3/4) and (max-width:370px)').matches && b.getAttribute('aria-pressed') === 'true' && !busy) {
        const other = Array.from(modes.querySelectorAll('button')).find(x => x !== b); if (other) setTimeout(() => other.click(), 0);
      }
    }));
    ['lzMinus', 'lzPlus', 'lzFast', 'lzAuto', 'lzInfo', 'lzSound'].forEach(id => $(id) && $(id).addEventListener('click', () => S.emit('click')));
    amountPicker(amt);
    if (amt) {
      const cost = document.createElement('small'); cost.className = 'rc-cost'; amt.append(cost);
      const sync = () => { const m = app.dataset.mode, sub = $('lzActionSub'); cost.textContent = m === 'reaper' && sub ? '5× · ' + sub.textContent.trim() : ''; amt.classList.toggle('x5', m === 'reaper'); };
      new MutationObserver(sync).observe(app, { attributes: true, attributeFilter: ['data-mode'] });
      if ($('lzActionSub')) new MutationObserver(sync).observe($('lzActionSub'), { childList: true, characterData: true, subtree: true });
      sync();
    }
    replayCard();
    // the old field box keeps nothing visible
    if ($('lzField')) $('lzField').classList.add('rc-gone');
  }
  // the amount opens the game's own picker over the amount (fix #14): reads the hidden <select>'s options
  function amountPicker(amt) {
    if (!amt) return;
    const sel = document.getElementById('lzAmtSel'), pop = document.createElement('div');
    pop.className = 'rc-amtpop'; pop.hidden = true; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Choose the play amount');
    document.getElementById('lzApp').append(pop);
    const open = () => {
      if (sel.disabled || busy) return;
      pop.replaceChildren(...Array.from(sel.options).map(o => {
        const b = document.createElement('button'); b.type = 'button'; b.textContent = o.textContent; if (o.value === sel.value) b.className = 'on';
        b.addEventListener('click', ev => { ev.stopPropagation(); sel.value = o.value; sel.dispatchEvent(new Event('change')); pop.hidden = true; S.emit('tick'); });
        return b;
      }));
      pop.hidden = false; S.emit('click');
    };
    amt.setAttribute('role', 'button'); amt.tabIndex = 0; amt.setAttribute('aria-label', 'Play amount: choose');
    amt.addEventListener('click', e => { e.stopPropagation(); if (pop.hidden) open(); else pop.hidden = true; });
    amt.addEventListener('keydown', e => { if (e.key === 'Enter') open(); });
    document.addEventListener('pointerdown', e => { if (!pop.hidden && !pop.contains(e.target) && !amt.contains(e.target)) pop.hidden = true; });
  }

  function replayCard() {
    const P = (window.LZ && LZ.params) || {}; if (!P.replay) return;
    const box = document.getElementById('lzReplay'); if (!box) return;
    const social = !!(api && api.social) || /^(XSC|XGC|XEC|XRC|WRW)$/.test(String(P.currency || ''));
    const L0 = social ? ['Mode', 'Base Play', 'Feature Multiplier', 'Total Play Worth', 'Final Multiplier', 'Total Win'] : ['Mode', 'Base Bet', 'Cost Multiplier', 'Total Bet Cost', 'Payout Multiplier', 'Total Win'];
    const card = document.createElement('dl'); card.className = 'lz-facts rc-replay';
    const dd = L0.map(l => { const t = document.createElement('dt'); t.textContent = l; const d = document.createElement('dd'); d.textContent = '–'; const w = document.createElement('span'); w.className = 'rc-fact'; w.append(t, d); card.append(w); return d; });
    const g = id => (document.getElementById(id) || {}).textContent || '–';
    const sync = () => {
      dd[0].textContent = g('lzRpMode'); dd[1].textContent = g('lzRpAmount'); dd[2].textContent = g('lzRpX'); dd[3].textContent = g('lzRpCost'); dd[4].textContent = g('lzRpMult');
      const a = LZ.state.amount, x = parseFloat(g('lzRpMult').replace(/[^0-9.]/g, ''));
      dd[5].textContent = Number.isFinite(x) && a ? api.winMoney(Math.round(a * x)) : '–';
    };
    box.querySelector('dl') && (box.querySelector('dl').hidden = true);
    box.append(card);
    const mo = new MutationObserver(sync);
    ['lzRpMode', 'lzRpAmount', 'lzRpX', 'lzRpCost', 'lzRpMult'].forEach(id => { const el = document.getElementById(id); if (el) mo.observe(el, { childList: true, characterData: true, subtree: true }); });
    sync();
  }

  /* ---------- The intro: the cliff asleep, three faces talk in their sleep (fix #5) ---------- */
  function buildIntro(cards) {
    const intro = document.getElementById('lzIntro'), box = document.getElementById('lzIntroCards');
    if (!intro || !box) return;
    intro.classList.add('rc-intro');
    box.hidden = false;
    const row = document.createElement('div'); row.className = 'rc-ifaces';
    [0, 1, 2, 3, 4].forEach(i => {
      const d = document.createElement('div'); d.className = 'rc-iface f' + i;
      const im = document.createElement('img'); im.src = 'assets/face' + i + '-idle.webp'; im.alt = ''; im.dataset.i = i;
      d.append(im);
      const card = cards[[0, 2, 4].indexOf(i)];
      if (card) {
        const b = document.createElement('div'); b.className = 'rc-bubble';
        b.innerHTML = `<b>${card.title}</b><span>${card.text}</span>`;
        d.append(b);
      }
      row.append(d);
    });
    box.replaceChildren(row);
    const talkers = Array.from(row.querySelectorAll('.rc-iface')).filter(d => d.querySelector('.rc-bubble'));
    let who = 0; talkers[0].classList.add('talk');
    const talk = talkers.length && setInterval(() => { if (intro.classList.contains('out')) return clearInterval(talk); talkers[who].classList.remove('talk'); who = (who + 1) % talkers.length; talkers[who].classList.add('talk'); }, 3400);
    // "do not show again": remembered in this browser only
    const keep = document.createElement('label'); keep.className = 'rc-skip';
    keep.innerHTML = '<input type="checkbox" id="rcSkip"> Do not show this again';
    document.querySelector('.lz-intro-in').append(keep);
    let skip = false; try { skip = localStorage.getItem('rc-skip-intro') === '1'; } catch (e) { /* private mode */ }
    document.getElementById('rcSkip').checked = skip;
    document.getElementById('rcSkip').addEventListener('change', e => { try { localStorage.setItem('rc-skip-intro', e.target.checked ? '1' : '0'); } catch (er) { /* ignore */ } });
    if (skip) intro.classList.add('rc-short');
    // the loading bar is the burning fuse
    const bar = document.getElementById('lzIntroBar'), load = document.querySelector('.lz-intro-load');
    if (load) { load.classList.add('rc-fuse'); const sp = document.createElement('i'); sp.className = 'rc-spark'; load.append(sp); }
    const sync = () => { const m = /scaleX\(([\d.]+)\)/.exec(bar.style.transform || ''); const k = m ? +m[1] : 0; load.style.setProperty('--k', k.toFixed(3)); };
    new MutationObserver(sync).observe(bar, { attributes: true, attributeFilter: ['style'] }); sync();
    // PLAY: the faces wake up, then the cliff takes over
    const play = document.getElementById('lzIntroPlay');
    play.addEventListener('click', () => {
      row.querySelectorAll('img').forEach((im, k) => setTimeout(() => { im.src = 'assets/face' + im.dataset.i + '-idle.webp'; im.parentElement.classList.add('awake'); }, k * 60));
    }, { capture: true });
  }

  /* ---------- Boot ---------- */
  const LATER = Object.keys(A).filter(n => n.startsWith('clip-') && n !== 'clip-chef-cheer-hd').concat(['bg-far-night', 'bg-mid-night', 't-spicy', 't-scorcher', 't-inferno', 't-volcanic', 'w-night', 'w-total', 'w-max', 'bird1', 'bird2', 'lantern', 'tablet', 'sign', 'bubble', 'fuse', 'b-yes', 'b-no', 'b-stop', 'b-mute', 'wheel', 'spoon', 'pedestal', 'fx-boom1', 'fx-boom2']);
  const USED = /^(bg-(far|mid)$|hero|meter|t-|mplate|grid|grid-halo|face\d-(idle|red)|face0-lava|fx-|seq-arc|it-|logo|digits|b-|ledge|niche|plaque|tag-)/;
  const ASSET_NAMES = Object.keys(A).filter(n => USED.test(n) && !LATER.includes(n) && n !== 'fg' && n !== 'digits').concat(['digits']);
  let laterP = null;
  const later = () => laterP || (laterP = (S.loadMusic(), R.load(LATER.filter(n => A[n]))));
  const ensure = names => { const miss = names.filter(n => !R.img(n) && A[n]); return miss.length ? R.load(miss) : Promise.resolve(); };
  const xs = n => (n / 100).toFixed(2).replace(/\.?0+$/, '') + '×';
  // v4 (Scrap Chompers): the same rules in the scrapyard's words
  const WORDS = [[/The cook spins the great stone wheel/g, 'The chomper cracks the great vault dial'], [/LANTERN NIGHT/g, 'NIGHT SHIFT'], [/TOTEM WHEEL/g, 'THE VAULT'],
    [/Light the lanterns\?/g, 'Start the night shift?'], [/Light them/g, 'Start it'], [/Spin the totem wheel\?/g, 'Crack the vault?'], [/Spin it/g, 'Crack it'],
    [/great stone wheel/g, 'great vault dial'], [/[Ww]ild chili/g, m => m[0] === 'W' ? 'Wild magnet' : 'wild magnet'],
    [/[Gg]olden peppers/g, m => m[0] === 'G' ? 'Golden punch cards' : 'golden punch cards'], [/GOLDEN PEPPERS/g, 'GOLDEN PUNCH CARDS'],
    [/FEED THE FACES/g, 'FEED THE CHOMPERS'], [/Stone faces/g, 'Chompers'], [/A stone face/g, 'A chomper'], [/a stone face/g, 'a chomper'], [/stone faces/g, 'chompers'], [/stone face/g, 'chomper'],
    [/it erupts/g, 'it blows'], [/erupts/g, 'blows'], [/The thief bird/g, 'The drone'], [/low kind/g, 'low part'],
    [/stones/g, 'parts'], [/same stone/g, 'same part'], [/stone/g, 'scrap']];
  const v4t = str => V4 ? WORDS.reduce((t, [a, b]) => t.replace(a, b), str) : str;
  const introCards = [
    { title: 'CLUSTERS OF 5', text: 'Five or more of the same stone, touching side by side, win. They burst and the stones above tumble down: it goes on until nothing wins.' },
    { title: 'FEED THE FACES', text: 'A stone face can land on the board. Every win touching it is a meal; after 2 meals it erupts and leaves a multiplier on its spot. It doubles every time.' },
    { title: 'GOLDEN PEPPERS', text: '3 golden peppers light LANTERN NIGHT: free spins, and the multipliers stay all night. 4 spin the TOTEM WHEEL.' },
  ].map(k => ({ title: v4t(k.title), text: v4t(k.text) }));
  // v4, 11.12: the three cards in the scrapyard's own words (the swapped text read "spin the THE VAULT")
  if (V4) introCards.splice(0, 3,
    { title: 'CLUSTERS OF 5', text: 'Five or more of the same part, touching side by side, win. They are crushed and the parts above tumble down: it goes on until nothing wins.' },
    { title: 'FEED THE CHOMPERS', text: 'A chomper can land on the board. Every win touching it is a meal; after 2 meals it blows and leaves a multiplier on its spot. It doubles every time.' },
    { title: 'GOLDEN PUNCH CARDS', text: '3 golden punch cards start NIGHT SHIFT: free spins, and the multipliers stay all night. 4 crack THE VAULT.' });
  const payRows = SYMS.slice().reverse().map(s => '<tr><td>' + NAMES[s] + '</td>' + [0, 2, 5, 10].map(i => '<td>' + xs(PAY[s][i] * SCALE) + '</td>').join('') + '</tr>').join('');
  const RULES = v4t(`
    <h3>How to play</h3>
    <p>Choose a play amount and press PLAY. The board is 7 × 7. <b>A cluster of 5 or more of the same stone, touching side by side (not diagonally), wins</b> the play amount × its value. All the clusters on the board win. Then they burst, the stones above tumble down into the gaps and new stones fall in from the top; this goes on until nothing wins. The round is decided by the game server when you press PLAY.</p>
    <table><thead><tr><th>Cluster of</th><th>5</th><th>7</th><th>10</th><th>15+</th></tr></thead><tbody>${payRows}</tbody></table>
    <p><b>Wild chili</b> joins any cluster it touches.</p>
    <h3>Stone faces</h3>
    <p>A stone face can land on the board as a 2 × 2 block. Every winning cluster that touches it is a meal. <b>After 2 meals it erupts</b>: it leaves the board and leaves a <b>multiplier</b> on its four spots: ×2, or double what was already there, up to ×128. A winning cluster is multiplied by the <b>sum</b> of the multipliers under it. In an ordinary round the multipliers are gone at the end of the round.</p>
    <p><b>The thief bird</b> can swoop in before the tumbles: every stone of one low kind turns into a wild chili.</p>
    <h3>Golden peppers</h3>
    <p>Golden peppers stay where they land. At the end of the round, <b>3 golden peppers start LANTERN NIGHT</b> (15 free spins), and <b>4 or more spin the TOTEM WHEEL</b>.</p>
    <h3>LANTERN NIGHT</h3>
    <p>15 free spins. At night up to three stone faces land on every spin and <b>each one erupts after a single meal</b>, and <b>the multipliers stay on the board for the whole night</b>. 3 golden peppers on a free spin give 5 more spins (up to 30).</p>
    <h3>TOTEM WHEEL</h3>
    <p>The cook spins the great stone wheel. Its prize is a win straight away of 20 prizes: a win straight away (from ×100 up to ×1,000, ×2,500 and the burning <b>×5,000</b> the play amount), or LANTERN NIGHT that starts with multipliers already on the board (+8, +12, +16, +24 or +32 ×2 spots).</p>
    <h3>ASSEMBLY LINE</h3>
    <p>10 free spins on the night board, without golden punch cards. Up to three chompers land on every spin, <b>each one blows after a single meal</b>, and the multipliers stay on the board for the whole feature. <b>Every chomper that blows spits out a robot part</b>: a head, a body, a left arm, a right arm or legs.</p>
    <p>A part the robot already has drops into the scrap bin, and <b>3 parts in the bin melt into a part the robot is missing</b>. <b>Five different parts build a robot</b>: at the end of the spin it comes alive, gives its prize and adds 3 free spins (up to 30), and a new robot starts. The first robot is IRON (×${LINE_PRIZE[0]} the play amount), the second COPPER (×${LINE_PRIZE[1]}), the third GOLD (×${LINE_PRIZE[2]}), and every robot after that is MEGA (×${LINE_PRIZE[3].toLocaleString('en-US')}).</p>
    <p><b>LANTERN NIGHT feature</b> (${130}× the play amount), <b>TOTEM WHEEL feature</b> (${200}× the play amount) and <b>ASSEMBLY LINE feature</b> (${170}× the play amount) start the feature straight away. All three ask for confirmation and show the price first.</p>
    <h3>Win cap</h3>
    <p>The most a single round can win is 10,000× the play amount. When the total reaches it, the round ends at 10,000×.</p>`);

  /* ---------- v4: the game info (11.12, after the review of v9: "The Game Info could be more polished") ----------
   * Four tabs under a head that stays put, so the close button never scrolls away: the symbols with the whole win table
   * (every cluster size, rounded as math/game.mjs rounds it), the features and the three bonuses with their pictures,
   * and the rules (the shell's own controls and general text move into that tab). Written in the scrapyard's own words
   * (the swapped text of v3 had broken sentences), and with no word of Stake's social list. */
  const payAll = sym => PAY[sym].map(v => Math.round(v * SCALE));
  const px = n => (n / 100).toFixed(2).replace(/\.?0+$/, '') + '×';
  const pic = (n, alt = '') => '<img src="assets/' + n + '.webp" alt="' + alt + '" decoding="async">';
  const card = (img, title, text, cls = '') => '<div class="rc-card ' + cls + '"><div class="rc-art">' + img + '</div><div><h4>' + title + '</h4>' + text + '</div></div>';
  const COSTS = { night: 130, line: 170, wheel: 200 };
  const RULES4 = () => {
    const order = SYMS.slice().reverse(), sizes = ['5', '6', '7', '8', '9', '10', '11', '12', '13', '14', '15+'];
    const head = order.map(sy => '<th scope="col">' + pic(TILE[sy], NAMES[sy]) + '<i>' + NAMES[sy] + '</i></th>').join('');
    const rows = sizes.map((z, i) => '<tr><th scope="row">' + z + '</th>' + order.map(sy => '<td>' + px(payAll(sy)[i]) + '</td>').join('') + '</tr>').join('');
    const chip = m => '<span class="rc-chip">' + COSTS[m] + '× the play amount</span>';
    const fact = 'RTP 96.30% · max win 10,000×';
    const tiers = ['IRON', 'COPPER', 'GOLD', 'MEGA'].map((n, i) => '<li>' + pic('lb-' + i, n) + '<b>×' + LINE_PRIZE[i].toLocaleString('en-US') + '</b></li>').join('');
    const modeRows = [['PLAY', 1], ['NIGHT SHIFT', COSTS.night], ['ASSEMBLY LINE', COSTS.line], ['THE VAULT', COSTS.wheel]]
      .map(([n, x]) => '<tr><th scope="row">' + n + '</th><td>' + x + '× the play amount</td><td>96.30%</td><td>10,000×</td></tr>').join('');
    return `
    <section class="rc-pane" data-tab="SYMBOLS">
      <p class="rc-lead"><b>5 or more of the same part, touching side by side, win</b> the play amount × the value below.</p>
      <table class="rc-pay"><thead><tr><th scope="col"><span>Cluster of</span></th>${head}</tr></thead><tbody>${rows}</tbody></table>
      <div class="rc-cards rc-two">
        ${card(pic('t-W', 'Wild magnet'), 'Wild magnet', '<p>Joins every cluster it touches.</p>')}
        ${card(pic('t-G', 'Golden punch card'), 'Golden punch card', '<p>Stays where it lands. <b>3</b> on the board when the round ends start NIGHT SHIFT, <b>4 or more</b> crack THE VAULT.</p>')}
      </div>
    </section>
    <section class="rc-pane" data-tab="FEATURES">
      <div class="rc-cards">
        ${card(pic('face0-idle', 'A chomper'), 'Chompers', '<p>A chomper can land on the board as a 2 × 2 block. Every winning cluster that touches it is a meal. <b>After 2 meals it blows</b>: it leaves the board and leaves a multiplier on each of its four spots.</p>')}
        ${card('<span class="rc-gear">' + pic('mplate') + '<b>×2</b></span>', 'Multipliers', '<p>A spot starts at ×2 and doubles every time a chomper blows on it, up to ×128. <b>A winning cluster is multiplied by the sum of the multipliers under it.</b> In an ordinary round the multipliers are cleared when the round ends.</p>')}
        ${card(pic('bird1', 'The drone'), 'The drone', '<p>The drone can fly over the board before the tumbles. It picks one low part (Bolt, Spring, Copper coil or Fuse) and <b>turns every one of them into a wild magnet</b>.</p>')}
      </div>
    </section>
    <section class="rc-pane" data-tab="BONUSES">
      <p class="rc-lead">Golden punch cards start NIGHT SHIFT and THE VAULT. Every bonus can also be started straight away from its sign: the sign shows the price and asks you to confirm first.</p>
      <div class="rc-cards rc-three">
        ${card(pic('w-night', 'Night shift'), 'Night shift', chip('night') + '<p><b>15 free spins.</b> Up to three chompers land on every spin and <b>each one blows after a single meal</b>. <b>The multipliers stay on the board all night</b> and keep doubling. 3 golden punch cards on a free spin add 5 spins (up to 30).</p><small>' + fact + '</small>', 'rc-bonus')}
        ${card(pic('wheel', 'The vault dial'), 'The vault', chip('wheel') + '<p>The chomper cracks the great vault dial: <b>one spin, 20 prizes</b>. A win straight away, from ×100 up to ×1,000, ×2,500 and the top prize of <b>×5,000</b> the play amount, or NIGHT SHIFT that starts with 8, 12, 16, 24 or 32 ×2 multipliers already on the board.</p><small>' + fact + '</small>', 'rc-bonus')}
        ${card(pic('ln-bp', 'The robot on the blueprint'), 'Assembly line', chip('line') + '<p><b>10 free spins</b>, with no golden punch cards. Up to three chompers land on every spin, each one blows after a single meal, and the multipliers stay for the whole bonus. <b>Every chomper that blows spits out a robot part.</b> A part the robot already has drops into the scrap bin, and 3 parts in the bin melt into a missing part. <b>Five different parts build a robot</b>: it comes alive, gives its prize and adds 3 free spins (up to 30).</p><ul class="rc-tiers">' + tiers + '</ul><small>' + fact + '</small>', 'rc-bonus')}
      </div>
    </section>
    <section class="rc-pane" data-tab="RULES">
      <h3>How to play</h3>
      <p>Choose a play amount and press PLAY. The board is 7 × 7. A cluster of 5 or more of the same part, touching side by side (not diagonally), wins the play amount × its value in the SYMBOLS tab. All the clusters on the board win. Then they are crushed, the parts above tumble down into the gaps and new parts fall in from the top; this goes on until nothing wins.</p>
      <h3>Game modes</h3>
      <table class="rc-modes"><thead><tr><th scope="col">Mode</th><th scope="col">Price</th><th scope="col">RTP</th><th scope="col">Max win</th></tr></thead><tbody>${modeRows}</tbody></table>
      <h3>Win cap</h3>
      <p>The most a single round can win is 10,000× the play amount. When the total reaches it, the round ends at 10,000×.</p>
    </section>`;
  };
  // the tabs: built once over the shell's rules sheet. The shell's own facts are in the RULES tab's table (so its list goes),
  // and its controls and general text move in under them
  function buildInfo() {
    const body = document.getElementById('lzRulesBody'), sheet = body && body.parentElement; if (!body || body.dataset.rc) return;
    const panes = Array.from(body.querySelectorAll(':scope > section.rc-pane')); if (!panes.length) return;
    body.dataset.rc = '1'; sheet.classList.add('rc-info');
    const facts = body.querySelector(':scope > .lz-facts'); if (facts) facts.remove();
    const tail = Array.from(body.children).filter(el => !el.matches('section.rc-pane')), last = panes[panes.length - 1];
    // this bar has no MIN and MAX buttons and shows no session counters: the shell's lines about them go
    tail.forEach(el => el.querySelectorAll('li').forEach(li => {
      if (/<b>MIN<\/b>/.test(li.innerHTML)) li.innerHTML = '<b>− / +</b> change the play amount one step at a time. Press the amount itself to choose from the whole list.';
      const st = document.getElementById('lzStats'); if (/count your plays since/.test(li.textContent) && (!st || getComputedStyle(st).display === 'none' || !st.offsetParent)) li.remove();
    }));
    tail.forEach(el => last.append(el));
    const tabs = document.createElement('div'); tabs.className = 'rc-tabs'; tabs.setAttribute('role', 'tablist');
    const wrap = document.createElement('div'); wrap.className = 'rc-panes';
    const show = i => { panes.forEach((p, k) => { p.classList.toggle('on', k === i); tabs.children[k].classList.toggle('on', k === i); tabs.children[k].setAttribute('aria-selected', k === i ? 'true' : 'false'); }); wrap.scrollTop = 0; };
    panes.forEach((p, i) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'rc-tab'; b.setAttribute('role', 'tab'); b.textContent = p.dataset.tab;
      b.addEventListener('click', () => { S.emit('click'); show(i); });
      tabs.append(b); p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-label', p.dataset.tab); wrap.append(p);
    });
    body.replaceChildren(tabs, wrap);
    const h2 = document.getElementById('lzRulesTitle');
    if (h2) h2.innerHTML = '<img src="assets/logo.webp" alt="Scrap Chompers"><span>Game info</span>';
    show(0);
    const info = document.getElementById('lzInfo'); if (info) info.addEventListener('click', () => show(0));   // it always opens on the symbols
  }

  LZ.boot({
    id: 'rock-chompers', title: V4 ? 'Scrap Chompers' : 'Rock Chompers', tagline: v4t('Feed the stone faces. Every one that erupts leaves a multiplier.'), rtp: '96.30',
    layout: 'bar', shell: 2, celebrate: false,
    logo: '<img src="assets/logo.webp" alt="' + (V4 ? 'Scrap Chompers' : 'Rock Chompers') + '">',
    modes: [
      { name: 'base', label: 'PLAY', cost: 1, maxWin: 10000, note: '1×' },
      { name: 'night', kind: 'feature', label: v4t('LANTERN NIGHT'), cost: 130, maxWin: 10000, blurb: v4t('LANTERN NIGHT starts right away: 15 free spins, and the multipliers stay all night.'), confirmTitle: v4t('Light the lanterns?'), confirmLabel: v4t('Light them') },
      { name: 'line', kind: 'feature', label: 'ASSEMBLY LINE', cost: 170, maxWin: 10000, blurb: 'ASSEMBLY LINE starts right away: 10 free spins. Every chomper that blows spits out a robot part, and five parts build a robot worth up to 2,500×.', confirmTitle: 'Start the assembly line?', confirmLabel: 'Start it' },
      { name: 'wheel', kind: 'feature', label: v4t('TOTEM WHEEL'), cost: 200, maxWin: 10000, blurb: v4t('One spin of the great stone wheel: a big win, or LANTERN NIGHT with multipliers already on the board.'), confirmTitle: v4t('Spin the totem wheel?'), confirmLabel: v4t('Spin it') },
    ],
    featureName: v4t('LANTERN NIGHT'), statLabel: V4 ? 'Night shifts' : 'Nights',
    playLabel: 'PLAY', busyLabel: 'PLAYING',
    introCards, rules: V4 ? RULES4() : RULES,
    preload: ['assets/logo.webp', 'assets/bg-mid.jpg', 'assets/grid.webp', 'assets/digits.webp', 'assets/hero.webp'],
    async mount(stage, a) {
      api = a; S.init(a);
      R.setSpeed(() => (roundCtx ? roundCtx.speed() : 1));
      cv = document.createElement('canvas'); cv.className = 'rc-canvas';
      stage.append(cv); c = cv.getContext('2d');
      document.addEventListener('keydown', e => { if (e.code === 'Space' && busy && !e.repeat && spaceOK()) { skipReq++; } });
      const cb = document.createElement('div'); cb.className = 'rc-cookbox'; cb.setAttribute('aria-hidden', 'true'); stage.append(cb);
      const cel = document.createElement('div'); cel.className = 'rc-celeb'; cel.setAttribute('role', 'status'); cel.setAttribute('aria-live', 'polite'); stage.append(cel);
      buildBar(); buildIntro(introCards); if (V4) buildInfo();
      await R.load(ASSET_NAMES);
      // the first board: a calm one to look at before the first PLAY
      const g0 = Array.from({ length: N }, (_, x) => Array.from({ length: N }, (_, y) => SYMS[(x * 2 + y * 3 + (x * y) % 3) % 7]));
      model = g0; for (let x = 0; x < N; x++) for (let y = 0; y < N; y++) { cells[x][y].s = g0[x][y]; cells[x][y].y = y; }
      new ResizeObserver(() => layout()).observe(stage);
      layout(); requestAnimationFrame(frame);
      // v4: the robot's two clips come a moment after the stage (not in the first load, and not only after the first round):
      // until they are in, it stands as its still picture
      if (V4) setTimeout(() => ensure(['clip-hero-idle', 'clip-hero-cheer']), 1200);
    },
    play,
    reset() { busy = false; document.body.classList.remove('rc-busy'); resetStage(); },
    idle() { setTimeout(later, 8000); roundCtx = null; },
    onStart() { socialWords(); S.wake(); S.ambience('amb_day'); S.playMusic('day', 0); },
    onSound(on) { if (on) { S.wake(); S.ambience('amb_day'); S.playMusic(scene.night ? 'night' : 'day', 0); } },
    onMode() {},
  });
})();
