/* Anvil Heart: the stage and the playback of a round (6 reels x 4 rows, 4,096 ways, cascades). The shell (lz-core.js)
 * owns the wallet, the amounts, the modes and settling. This file draws the forge, the board and everything on it, and
 * plays back the events of the book it is given (math/game.mjs writes them). Nothing here decides a result: the boards,
 * the wins, what falls in and every landing effect's choice come from the book; the effects that follow from the rules
 * (ice, northern lights, split, pour, spark, heat) are applied here exactly as the rules say, to animate them. */
(() => {
  'use strict';
  const R = window.AH, A = window.AH_ASSETS || {}, SX = window.AHSound;
  const TAU = Math.PI * 2, REELS = 6;
  // the mixer is optional: every call goes through here, so a missing or failing sound never stops a round
  const call = (f, ...a) => { try { return SX && typeof SX[f] === 'function' ? SX[f](...a) : undefined; } catch (e) { return undefined; } };
  const S = {
    init: a => call('init', a), wake: () => call('wake'), loadRest: () => call('loadRest'), loadFirst: () => call('loadFirst'), start: () => call('start'),
    emit: (n, a) => call('emit', n, a || {}), music: (set, l) => call('music', set, l), level: l => call('level', l),
    tension: on => call('tension', !!on), hold: v => call('hold', v), ambience: on => call('ambience', !!on), pause: p => call('pause', !!p),
    countEnd: r => call('countEnd', r),
    count: (sec, tier) => call('count', sec, tier) || (() => {}),
  };

  /* ---------- Rule values shown on screen and in the rules (the same numbers as math/game.mjs) ---------- */
  const LOWS = 'abcd', HIGHS = 'EFGHIJ', REG = LOWS + HIGHS;
  const DBL = { a: 'k', b: 'l', c: 'm', d: 'n', E: 'o', F: 'p', G: 'q', H: 'r', I: 's', J: 't' };
  const UNDBL = Object.fromEntries(Object.entries(DBL).map(([k, v]) => [v, k]));
  const PAY = {
    a: [2, 4, 6, 8], b: [2, 4, 6, 8], c: [4, 6, 8, 10], d: [4, 6, 8, 12],
    E: [10, 15, 20, 40], F: [10, 20, 40, 80], G: [10, 20, 40, 80],
    H: [20, 40, 100, 200], I: [40, 80, 200, 300], J: [100, 200, 400, 800],
  };
  const NAMES = { a: 'Star plaque', b: 'Knot plaque', c: 'Spiral plaque', d: 'Tree plaque', E: 'Bellows', F: 'Silver eagle', G: 'Forged sword', H: 'Silver moon', I: 'Golden sun', J: 'Anvil heart' };
  const HEAT = [12, 30, 55, 90], UPGRADE = [['a', 'E'], ['b', 'F'], ['c', 'G'], ['d', 'H']];
  const SONG_CAP = 1024, SPOT_CAP = 128, MAX_ROWS = 8, CAP_X = 25000;
  const KIND = {
    bellows: { title: 't-bellows', bg: 'bg-bellows', name: 'THE BELLOWS', text: 'Every win heats the forge. At each heat level an ornament is forged into a high symbol, for the rest of the bonus.' },
    song: { title: 't-song', bg: 'bg-song', name: 'RUNE SONG', text: 'Every symbol has its own multiplier. It doubles each time that symbol wins, and it stays.' },
    mountain: { title: 't-mountain', bg: 'bg-mountain', name: 'COPPER MOUNTAIN', text: 'Every win carves one reel a row higher, up to 8 rows. The reels stay tall.' },
    grinds: { title: 't-grinds', bg: 'bg-grinds', name: 'THE SAMPO GRINDS', text: 'Every spot that wins gets a x2 multiplier that doubles each time it wins again, and it stays.' },
  };
  const COST = { base: 1, stoke: 3, bellows: 100, runesong: 200, mountain: 500 };
  // big win tiers in x of the play amount, from the mode's price (standard 3.3: 10 x cost^0.588), and the music levels
  // (front/tuning.json, the 70th / 95th / 99.5th percentile of the winning rounds)
  const tiersFor = cost => { const b = 10 * Math.pow(cost, .588); return [1, 2.5, 5, 10].map(k => Math.round(b * k)); };
  const MUSIC = { base: [.48, 4.8, 80.78], stoke: [.56, 18, 253.32], bellows: [103.02, 299.3, 848.06], runesong: [128.8, 667.9, 3325.96], mountain: [151.9, 1010.4, 5000] };
  const TITLES = ['w-big', 'w-mega', 'w-epic', 'w-legend'], TITLE_WORDS = ['BIG WIN', 'MEGA WIN', 'EPIC WIN', 'LEGENDARY'];

  /* ---------- Tokens ---------- */
  const isReg = t => REG.includes(t);
  const isDbl = t => t.length === 1 && t in UNDBL;
  const symOf = t => (isReg(t) ? t : isDbl(t) ? UNDBL[t] : null);
  const isWild = t => t === 'W' || t === 'Z' || t[0] === 'R';
  const runeOf = t => (t[0] === 'R' ? Number(t.slice(1)) : 0);
  function dec(str) {
    return String(str).split('/').map(reel => {
      const out = [];
      for (let i = 0; i < reel.length; i++) {
        if (reel[i] === 'R') { let j = i + 1; while (j < reel.length && reel[j] >= '0' && reel[j] <= '9') j++; out.push(reel.slice(i, j)); i = j - 1; }
        else out.push(reel[i]);
      }
      return out;
    });
  }
  // 02.12, the redraw (style A, after the second rejection): no coloured tiles. The symbols carry their own frames, and their size
  // tells their worth: plain rune stones, iron rings, gold frames, and the Sampo lid the biggest (docs/תוכנית-ציור-מחדש.md)
  const TILE = {};
  // 04.12 the smith moves in real clips (tools/build-video.mjs 'hero'). A game moment -> his clip (the small ones have none: he keeps
  // breathing); HERO_HIT: seconds into a clip when the hammer lands; HIT: that spot on the anvil, from his feet, in figure heights
  const VH = () => window.AH_VID && AH_VID.chars && AH_VID.chars.hero;
  // 04.12 one real clip for every action: the strike (the old cheer clip pumped the hammer four times a second: Lidor 'moves horribly')
  // 06.12 the northern hero (art/prod-v6) does not strike (Lidor: "he does not need to hit the iron, just move a little, naturally,
  // like Hacksaw's games"): he only breathes in his idle loop, and the game's moments stay as the forge's light (smithAct)
  const HERO_CLIP = {};
  const HERO_HIT = { 'hero-strike': 1 };   // the hammer meets the anvil 1 s in (Kling's 1.25 s at 1.25x)
  const HIT = [-.099, -.519];   // 06.12 the northern hero's ingot: his anvil stands on a tall stone, at his waist (measured on hero-hd)
  const hero = { slide: 0, fx: 0, fy: 0, h: 0 };
  // 06.12 the northern hero is tall in his own drawing: no more stretching or sinking to hide a dwarf's legs (was 1.12, 1.08, .09)
  const HERO_BIG = 1.12, HERO_SY = 1, HERO_SINK = .02;
  // 04.12 the iron frame (direction B, art/world/frame.png at 2048x1360, tools/build-world.mjs): its see-through window, and where it
  // is cut. The corners (with their ice) and the Sampo emblem keep their shape; the bars between them stretch to the board
  const FRAME = { win: [226, 259, 1821, 1236], x: [124, 420, 850, 1195, 1630, 1917], y: [0, 420, 1100, 1326] };
  const TIER = { a: .84, b: .84, c: .84, d: .84, E: .9, F: .9, G: .9, H: .94, I: .94, J: .98, W: .98, Z: .96 };   // 02.12 the northern lights art (art/mockups/m2-aurora.png): sizes as in the mockup, of the cell's height; specials .92
  const ANIM = 'JIHGW';   // 06.12 (Lidor, round 33): new clips for the five treasures only, made from the forged art (art/prod-v7/anim). The other symbols keep their still picture. Was '' (02.12, the old clips showed the old art), before that 'JIHGFESZWabcdRPKQXTNM'
  const imgOf = t => { const s = symOf(t); if (s) return 's-' + s; if (t[0] === 'R') return 's-R'; if (t === 'Y' && !(window.AH_ASSETS || {})['s-Y']) return 's-K'; return 's-' + t; };   // Y: the forge blast (display only), the spark's art until its own is in
  // the cells a Spark (2x2) or Golden Spark (3x3) covers, kept inside the board (the same rule as math/game.mjs)
  function sparkBlocks(cols, rws) {
    const out = [];
    cols.forEach((col, c) => col.forEach((t, r) => {
      if (t !== 'K' && t !== 'Q') return;
      const size = t === 'K' ? 2 : 3;
      let c0 = t === 'K' ? c : c - 1; c0 = Math.max(0, Math.min(REELS - size, c0));
      const h = Math.min(...Array.from({ length: size }, (_, i) => rws[c0 + i]));
      let r0 = t === 'K' ? r : r - 1; r0 = Math.max(0, Math.min(h - size, r0));
      for (let i = 0; i < size; i++) for (let j = 0; j < size; j++) out.push([c0 + i, r0 + j]);
      out.push([c, r]);
    }));
    return out;
  }

  /* ---------- Scene state ---------- */
  let api = null, cv = null, c = null, W = 0, H = 0, DPR = 1, L = null, last = 0, T = 0;
  let busy = false, hurry = false, roundCtx = null, quick = false, smith = null, eagleA = null;
  const symA = {};                                                 // the symbols' win clips (alpha video), one player per symbol
  // clips that were cut short (the model's beam and rings) play slower, so they still last (Lidor 01.12: 'the purple one is too fast')
  const SLOW = {};   // (01.12: the cuts are off for now, Lidor wants to see the whole clips)
  // at most 4 symbol clips decode at once: on Copper Mountain's tall board many kinds win together, and with the smith's clip the
  // video decoder fell behind and the smith stuttered (Lidor 01.12)
  const symPlay = (k, rate = 1.5) => { const a = symA[k]; if (!a || a.busy()) return; if (Object.entries(symA).filter(([q, x]) => !LOOPK.includes(q) && x.busy() && x.vid && !x.vid.paused).length >= 4) return; /* only clips that really play count */ a.play('sym' + k + '-win', false, rate * (SLOW[k] || 1)); };
  // the winning cells' burst: one of three painted explosions, at random (Lidor 01.12); only those already loaded are picked
  const BURSTS_ALL = ['seq-burst', 'seq-burst2', 'seq-burst3'];
  let BURSTS = ['seq-burst'];
  let clipsAsked = false, restEnd = 0, slowAvg = 16, slowUntil = 0;
  function loadClips() { if (clipsAsked) return; clipsAsked = true; if (S.loadBase) S.loadBase(); if (eagleA && eagleA.loadLater) eagleA.loadLater(); if (smith && smith.loadLater) smith.loadLater();   /* the eagle first: before its clip loaded it flew as a stiff picture (Lidor 01.12) */ for (const k in symA) if (symA[k].loadLater) symA[k].loadLater(); R.load(['seq-burst', 'seq-burst2', 'seq-burst3', 'seq-molten', 'seq-spark', 'seq-steam', 'seq-ice', 'fx-steam', 'fx-aurora'].filter(n => A[n])).then(() => { BURSTS = BURSTS_ALL.filter(n => R.img(n)); }); }
  // a win: the clip starts at its peak and always plays, even over a rest clip (01.12, Lidor: 'they barely work'). The winning
  // cells melt about half a second after the win shows, and the new clips start from the still pose, so from the start of the
  // clip a win only ever showed its first, still, half second
  const symWin = k => { const a = symA[k], m = window.AH_VID && AH_VID.clips['sym' + k + '-win']; if (!a || !m || !R.vidOK('sym' + k + '-win')) return; if (!a.busy() && Object.values(symA).filter(x => x.busy() && x.vid && !x.vid.paused).length >= 5) return;   /* at most 5 symbol clips at once */ a.play('sym' + k + '-win', false, 1.4, m.dur * .28); };
  const LOOPK = 'JIHGFE';   // 02.12 "less, not more": only the high symbols move on their own; the grey rune stones rest until they win
  const LOOPGAP = { b: 0, d: 1200, a: 2500, c: 4000 };
  // the six high symbols: each starts again 10 s after its last start (Lidor 02.12: 6, then 10), so the gap is 6 s minus its clip
  for (const k of 'JIHGFE') { const m = window.AH_VID && AH_VID.clips['sym' + k + '-win']; LOOPGAP[k] = Math.max(600, 10000 - (m ? m.dur * 1000 : 4000)); }          // ms between the end of a clip and its next start: purple most, then red, blue, green
  const kOf = t => t && t[0] === 'R' ? 'R' : t;                    // the clip of a token (every rune shares one)
  const playing = t => { const a = symA[kOf(t)]; return !!(a && a.busy()); };
  let model = Array.from({ length: REELS }, () => []);              // model[reel][row], row 0 = bottom
  let rows = new Array(REELS).fill(4), viewRows = 4;
  let cells = Array.from({ length: REELS }, () => []);              // the drawn cells: { t, y, a, k, hl, rot }
  const st = { kind: null, heat: 0, lv: 0, song: null, spots: null, songPop: {} };
  const scene = {
    bg: 'bg-wide', bg2: null, bgA: 0, banner: {}, pour: {}, shake: 0, flash: 0, dark: 0, kick: 0, labels: [], flyers: [], flips: [], title: null,
    total: 0, totalShow: false, totalPop: 1, spins: 0, spinNow: 0, eagle: null, aurora: null, tint: null, tintA: 0, heatPop: 1, rock: null, antic: {},
    fire: 0,   // 02.12 "less, not more": the forge's light, flares on every strike and win and dies down
  };
  const pop = (o, k = 1.15, key = 'sx', key2 = 'sy') => { o[key] = k; o[key2] = 2 - k; R.tween(o, { [key]: 1, [key2]: 1 }, 380, R.E.elastic); };
  const newCell = (t, y) => ({ t, y, a: 1, k: 1, hl: 0, rot: 0, sq: 0, hop: 0, hb: 0, heat: 0 });
  // 05.12 (Lidor: "the symbols' drop is not at a high enough level"): forged metal falling. A symbol falls under gravity, stretches
  // with its speed and leaves a short smear behind it, and lands with weight: it squashes from its feet, springs back, hops a hair
  // and settles. A hard landing (the frenzy's slam) flashes it white-hot for an instant
  function land(cl, r, hard = .8) {
    if (api.reduced) return;
    cl.sq = hard; R.tween(cl, { sq: 0 }, hurry ? 220 : 460, R.E.elastic);
    if (!hurry) { cl.hb = .05 * hard; cl.hop = 1; R.tween(cl, { hop: 0 }, 200, R.E.lin); }
    if (hard >= 1) { cl.heat = Math.min(1, hard - .3); R.tween(cl, { heat: 0 }, 300, R.E.out); }
  }
  const fallTo = (cl, r, ms, delay = 0, hard = .8) => tw(cl, { y: r }, ms, R.E.in, delay).then(() => { if (Math.abs(cl.y - r) < .02) land(cl, r, hard); });
  const calm = cl => { cl.sq = 0; cl.hop = 0; cl.heat = 0; };

  /* ---------- Layout ---------- */
  // 02.12 "less, not more" (docs/השוואה-האקסו/מסקנות.md): no carved frame any more, a quiet dark board with square cells
  // four screens (Lidor, 28.11, after Waylanders Forge's): wide, square (the site's middle size), phone, and the small popout
  const LAY_VARS = ['--ah-s', '--ah-spin', '--ah-lift', '--ah-bx', '--ah-bw', '--ah-bar', '--ah-strip', '--ah-ph', '--ah-r1', '--ah-r2', '--ah-info', '--ah-cardw', '--ah-modew'];
  function layout() {
    const r = cv.parentElement.getBoundingClientRect();
    W = Math.max(1, r.width); H = Math.max(1, r.height); DPR = Math.min(2, window.devicePixelRatio || 1);
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    cv.style.width = W + 'px'; cv.style.height = H + 'px';
    const ratio = W / H, tiny = H < 260;
    const lay = tiny ? 'tiny' : ratio >= 1.15 ? 'land' : ratio < .8 ? 'phone' : 'square';
    const land = lay !== 'phone';   // the square screen is drawn like the wide one: the logo top left, the bar under the frame
    const app = document.getElementById('lzApp'); if (app) app.dataset.lay = lay;
    const root = document.documentElement.style, set = (k, v) => root.setProperty(k, v.toFixed(1) + 'px');
    LAY_VARS.forEach(k => root.removeProperty(k));
    // 02.12 (Lidor, after Odin's Vault): the scene runs under the shared bar, which floats over it; the board keeps clear of it
    const css = getComputedStyle(document.documentElement), strip = parseFloat(css.getPropertyValue('--lzb-strip')) || 84;
    // inner width IW -> cell size, inner height, and a thin margin around the board (its dark panel and steel edge)
    const geo = IW => { const cw = IW / 6, ch = cw / 1.12, IH = viewRows * ch, b = IW * .03; return { cw, ch, IH, bl: b, br: b, bt: b, bb: b }; };
    const g1 = geo(1), perIW = g1.IH + g1.bt + g1.bb, perOW = 1 + g1.bl + g1.br;
    let IW, x0, y0, ph = null, sq = null, heroOK = false, heroFH = 0, hd = null, heroSide = null, heroOv = 0;
    // 06.12 (Lidor: "the hero must not disappear", "the bonus button is gone", "arrange the whole game at every size"): every
    // screen that is not wide (the phone, the square, and a wide one under 1.3) gets one plan: the logo on top, under it a band
    // with the BUY BONUS button on the left and the smith on the right, standing behind the board (its frame cuts him at the
    // waist), the board as wide as fits, and the controls right under it
    const hdr = lay === 'phone' || lay === 'square' || (lay === 'land' && ratio < 1.3);
    if (hdr) {
      const phone = lay === 'phone', LA = A.logo ? A.logo[0] / A.logo[1] : 2.69, m = VH(), wr = m ? m.w / m.fig : .57;
      const top = H * .02, lift = Math.max(8, Math.min(26, H * .028)), bottom = H - strip - lift - 6;
      const logo0 = Math.min(H * .1, W * (phone ? .5 : .32) / LA), band0 = Math.max(90, H * (phone ? .2 : .22));
      IW = Math.max(60, Math.min(W * (phone ? .9 : lay === 'square' ? .86 : .8) / perOW, (bottom - top - logo0 - H * .02 - band0) / (perIW + .03)));
      const g = geo(IW), ow = IW * perOW, oh = IW * perIW, oy = bottom - IW * .03 - oh;
      x0 = (W - ow) / 2 + g.bl; y0 = oy + g.bt;
      const avail = oy - top - logo0 - H * .02, CUT = .56;   // CUT: how much of his figure shows over the frame
      const s = Math.max(56, Math.min(H * .17, 150, W * (phone ? .26 : .2), avail * .8));
      // the logo over the button's band (the smith is beside it, not under it, wherever there is room)
      const bandTop = oy - (s + IW * .1 + 8);
      const fl = (W - ow) / 2, fr = fl + ow, heroR = W * .985, lgMax = Math.min(W * (phone ? .62 : .42) / LA, H * .2);
      let fig = m ? Math.min(W * (phone ? .5 : .4) / wr, (oy - top) * .97 / CUT) : 0, logo;
      // a screen with room across (the square): the smith as tall as the screen gives, the button on the left, and the logo
      // big between them, over the frame's emblem
      const buyR = fl + W * .01 + s + 12, heroL = heroR - fig * wr - 12;
      const lhMid = Math.min(lgMax, (Math.min(W / 2 - buyR, heroL - W / 2) * 2) / LA, oy - IW * .15 - top - 6);
      if (m && lhMid >= Math.max(logo0, H * .1)) logo = { x: W / 2, y: top + (oy - IW * .15 - top) / 2, w: lhMid * LA, h: lhMid };
      else {
        // a narrow one (the phone): the logo over the button's band; the smith beside it if he fits, else under it
        const lh = Math.max(logo0, Math.min((bandTop - top) * .8, lgMax));
        logo = { x: W / 2, y: top + Math.max(lh / 2, (bandTop - top) / 2), w: lh * LA, h: lh };
        const lgB = logo.y + lh / 2 + 6, lgR = logo.x + logo.w / 2 + 10;
        if (m && oy - fig * CUT < lgB && heroR - fig * wr < lgR) fig = Math.max((heroR - lgR) / wr, (oy - lgB) / CUT);
      }
      const vis = fig * CUT;
      hd = { fig, vis, s, bandTop: Math.min(bandTop, oy - vis), oy, lift, logo,
        buy: { x: Math.max(6, fl + W * .01), y: oy - IW * .1 - s, s }, heroR: Math.min(heroR, fr + fig * wr * .12) };
      if (phone) {
        const k = Math.max(38, Math.min(W * .12, H * .07, 56));
        ph = { k, sp: k * 1.6, r1: k + 8, r2: k + 14, info: Math.max(30, Math.min(H * .052, 40)), barH: strip, oy, modeW: Math.min(W * .38, 190), cardW: Math.min(W * .3, 160) };
      } else if (lay === 'square') sq = { s: Math.max(26, Math.min(H * .1, ow / 11.5, 64)), barH: strip, lift, side: fl };
    } else if (lay === 'land' || lay === 'tiny') {
      // the board big in the middle (Odin's Vault: the board is the screen), the logo over it, the bar under it
      const side = parseFloat(css.getPropertyValue('--lzb-side')) || 0, WE = W - side;   // a phone on its side: the bar's button column on the right
      const room = Math.max(1, H - strip - H * (tiny ? .05 : .035));   // from the top edge to the bar
      // 04.12 the smith is back, BESIDE the board (Lidor: "it shouldn't sit on the board"): on a wide enough screen the board
      // narrows to 56% of the width and moves left, next to the logo column, and he gets the right column
      heroOK = lay === 'land' && W / H >= 1.3 && !!VH();
      if (heroOK) {
        // 04.12 (Lidor: "it doesn't look organised"): one block like the mockup s1: the board stands right on the bar, the smith
        // beside it as tall as fits (at most 90% of the screen, at most 30% of its width), his legs behind the bar
        // 06.12 a phone on its side (the bar's buttons in a column on the right, its row of money under all): the bar's real top
        const lift = Math.max(8, Math.min(26, H * .028)), barTop = WE < W ? H - strip - 8 : H - lift - Math.max(22, Math.min(84, H * .066)) * 1.62 - 6;
        // 04.12 later (Lidor: "it still doesn't sit in the middle"): the board in the middle of the screen, like the bar under it;
        // the logo and the buy button on its left, the smith on its right (a little of him may leave the screen's edge)
        IW = Math.min(WE * (W / H < 1.5 ? .5 : .54) / perOW, (barTop - H * .05) / perIW);   // a taller screen gives the smith and his anvil a little more room
        // 07.12 (Lidor, his phone-on-its-side shot: "this is the smith's size in every mode"; then "the board must stay very
        // dominant"): the board keeps its size. He is as tall as from the Sampo emblem over the frame to the screen's foot; to fit,
        // his anvil may slip behind the frame's right edge (a fifth of his picture, he is drawn under the board then) and the
        // board moves left by what the logo column can spare. Only then is he smaller
        const wrH = VH().w / VH().fig, g = geo(IW), oh = g.IH + g.bt + g.bb, ow = IW * perOW, side0 = WE / 2 - ow / 2;
        y0 = barTop - H * .02 - oh + g.bt;
        const visH = H * 1.01 - (y0 - g.bt - IW * .15), needW = visH * wrH, ovMax = needW * .2;
        const shift = WE === W ? Math.max(0, Math.min(needW - (side0 - W * .026 + ovMax), side0 - Math.max(W * .16, H * .3))) : 0;
        const side = side0 - shift; x0 = side + g.bl;
        const vm = VH(), roomR = W - side - ow - W * .026;   // from the frame's edge (and his gap) to the screen's edge
        heroFH = Math.min(visH, (roomR + ovMax) / wrH) / HERO_BIG; heroOv = Math.max(0, heroFH * HERO_BIG * wrH - roomR);
        if (WE < W) {
          // 06.12 (Lidor: he floated over the spin button, his head cut at the top): he stands ON the bar's row, between the
          // board and the button column, all of him on the screen
          // 06.12 later (Lidor: "the logo over BUY BONUS, and everything could be much bigger"): three columns, the logo and the
          // button on the left, the board as big as the rest allows, the smith before the bar's buttons
          const wr = vm.w / vm.fig, colL = Math.max(Math.min(H * .17, 150) + 24, W * .15), hw = W * .18, room2 = WE - colL - hw - W * .03;
          IW = Math.min(room2 / perOW, (barTop - H * .03) / (perIW + .15));   // .15: the Sampo emblem over the frame stays on the screen
          const g2 = geo(IW), ow2 = IW * perOW, oh2 = g2.IH + g2.bt + g2.bb;
          x0 = colL + Math.max(0, (room2 - ow2) / 2) + g2.bl; y0 = barTop - H * .01 - oh2 + g2.bt;
          const hx = x0 - g2.bl + ow2 + W * .015;
          heroFH = Math.min((WE - 6 - hx) / (HERO_BIG * wr), (barTop - H * .03) / HERO_BIG);
          heroSide = { x: hx, fy: barTop + 4 };
        } else if (W / H < 1.55) {
          // 06.12 (Lidor's 4:3 screenshot: the logo alone in the sky, BUY BONUS alone beside the board): the same three columns,
          // the logo over the button on the left, the board as big as fits, the smith on the right on the screen's bottom
          const wr = vm.w / vm.fig, colL = Math.max(Math.min(H * .17, 150) + 24, W * .15), hw = W * .21, room2 = W - colL - hw - W * .03;
          IW = Math.min(room2 / perOW, (barTop - H * .03) / (perIW + .15));
          const g2 = geo(IW), ow2 = IW * perOW, oh2 = g2.IH + g2.bt + g2.bb;
          x0 = colL + Math.max(0, (room2 - ow2) / 2) + g2.bl; y0 = barTop - H * .02 - oh2 + g2.bt;
          // 07.12 (Lidor: his size as on the phone on its side, the board as big as before): his head as high as the Sampo emblem,
          // his anvil may slip behind the frame (a fifth of his picture)
          const visH = H * 1.01 - (y0 - g2.bt - IW * .15), room = W * .99 - (x0 - g2.bl + ow2 + W * .015), ovM = visH * wr * .2;
          heroFH = Math.min((room + ovM) / (HERO_BIG * wr), visH / HERO_BIG);
          const ov = Math.max(0, heroFH * HERO_BIG * wr - room);
          heroSide = { x: x0 - g2.bl + ow2 + W * .015 - ov, fy: H * 1.01, under: ov > 2 };
        }
      } else {
      IW = Math.min(WE * (tiny ? .62 : .68) / perOW, room * (tiny ? .96 : .92) / perIW);   // the mockup: the board is about 68% of the width
      const g = geo(IW), oh = g.IH + g.bt + g.bb;
      const lh = 0;   // 02.12: the logo moved to the left column, small (Hacksaw): the board alone in the middle
      const block = lh + oh, y1 = H * .02 + Math.max(0, (room - block) / 2);
      x0 = WE / 2 - IW / 2; y0 = y1 + lh + g.bt;   // a little lower than the middle (Lidor, 28.11)
      const vm = VH();
      if (tiny && vm) {
        // 06.12 (Lidor: "let him stand here too, he can be behind the bet bar"): a tiny screen on its side: the buy button's
        // column on the left, the board, and the smith in a column of his own before the bar's buttons, his feet behind its row
        const wr = vm.w / vm.fig, colL = Math.max(48, Math.min(H * .17, 150) + 8), hw = Math.min(W * .21, H * .9 * HERO_BIG * wr);
        IW = Math.min((WE - colL - hw - 10) / perOW, room * .96 / perIW);
        const g2 = geo(IW), ow2 = IW * perOW, oh2 = g2.IH + g2.bt + g2.bb;
        x0 = colL + Math.max(0, (WE - colL - hw - 10 - ow2) / 2) + g2.bl; y0 = H * .02 + Math.max(0, (room - oh2) / 2) + g2.bt;
        const hx = x0 - g2.bl + ow2 + 6;
        heroFH = Math.min((WE - 2 - hx) / (HERO_BIG * wr), H * .9 / HERO_BIG);
        heroSide = { x: hx, fy: H * 1.01 }; heroOK = true;
      }
      }
    }
    const g = geo(IW);
    L = { lay, land, tiny, hdr, g: { ix: x0, iy: y0, iw: IW, ih: g.IH, cw: g.cw, ch: g.ch, ox: x0 - g.bl, oy: y0 - g.bt, ow: IW + g.bl + g.br, oh: g.IH + g.bt + g.bb } };
    L.cs = Math.min(g.cw, g.ch);
    L.fw = L.cs * 1.6;
    L.hero = null;
    if (heroOK && heroFH >= H * .34) L.hero = { h: heroFH, x: L.g.ox + L.g.ow + W * .022 - heroOv, fy: H * 1.01, under: heroOv > 2 };   // right of the board, the anvil's rock at the screen's bottom
    if (heroOK && heroSide && heroFH >= H * .22) L.hero = { h: heroFH, x: heroSide.x, fy: heroSide.fy, fixed: true, under: !!heroSide.under };   // on the bar's row, clear of its button column
    // 06.12 in the band over the board: his figure's right edge at heroR, his waist at the frame (drawn before the board, cut at its top)
    if (hd && hd.fig >= H * .12) L.hero = { behind: true, h: hd.fig / HERO_BIG, x: hd.heroR - hd.fig * (VH().w / VH().fig), fy: hd.oy - hd.vis + hd.fig, clip: y0 };
    L.ph = ph;
    const bottom = L.g.oy + L.g.oh;
    if (lay === 'land') {
      // the bar sits under the board's frame: no wider than the frame, centred on it, and no taller than the space below
      const lift = Math.max(8, Math.min(26, H * .028)), gap = H - bottom - 6 - lift, sz = Math.max(22, Math.min((gap - 12) / 1.62, L.g.ow / 12.6, 84));   // one bar in one row (02.12, after Stake: "Poor bet UI bar")   // the controls, and the balance strip a little thinner under them
      set('--ah-s', sz); set('--ah-lift', lift); set('--ah-bx', L.g.ox); set('--ah-bw', L.g.ow);
      set('--ah-modew', Math.max(90, Math.min(L.g.ox * .44, H * .26)));   // 02.12: the two painted fire switches side by side under the logo
    } else if (lay === 'square') {
      // one row under the frame: turbo, balance and win, the play amount, autoplay, spin
      set('--ah-s', sq.s); set('--ah-spin', sq.s * 1.55); set('--ah-bar', sq.barH); set('--ah-strip', sq.s * 1.2); set('--ah-ph', sq.s * 1.2);
      set('--ah-lift', sq.lift); set('--ah-bx', L.g.ox); set('--ah-bw', L.g.ow);
      const cw = Math.max(56, Math.min(sq.side - 10, H * .3, 220));
      set('--ah-cardw', cw); set('--ah-modew', cw);
    } else if (lay === 'phone') {
      set('--ah-s', ph.k); set('--ah-spin', ph.sp); set('--ah-bar', ph.barH); set('--ah-r1', ph.r1); set('--ah-r2', ph.r2); set('--ah-info', ph.info);
      set('--ah-cardw', ph.cardW); set('--ah-modew', ph.modeW);
      set('--ah-bw', L.g.ow);   // 06.12 a tall tablet gets the one-row bar: no wider than the frame, or balance and win run into each other
    }
    if (hd) {
      // 06.12 the logo over the band; in a bonus the band is free (the button hides, the smith steps out): the tube and the
      // bonus' own gauge stand in it as on the phone (05.12), the spins where the button was, the win over the board
      L.smith = { x: W * .04, y: H * .74, h: 0 };
      L.logo = hd.logo; L.buyAt = hd.buy;
      const gap = Math.max(40, hd.oy - H * .03);
      L.title = { x: W / 2, y: L.g.iy + g.IH * .45, w: Math.min(W * .94, H * (L.lay === 'phone' ? 1.6 : .95)) };
      L.total = { x: W / 2, y: hd.oy - gap * .7, h: Math.max(16, Math.min(gap * .2, W * .07, H * .06)) };
      L.totalBase = { x: W / 2, y: L.g.oy + L.g.oh - g.bb * .5, h: Math.max(16, Math.min(g.bb * .62, W * .07)) };   // the frame's bottom bar: nothing covers it
      L.spins = { x: hd.buy.x + hd.s / 2, y: hd.buy.y + hd.s / 2, h: Math.max(14, Math.min(H * .045, W * .06)) };
      const xr = L.hero && L.hero.behind ? Math.min(W * .97, L.hero.x + W * .02) : W * .97;   // 07.12 the smith stays: the gauge keeps left of him
      L.side = { x: (W * .03 + xr) / 2, y: hd.oy - gap * .28, w: xr - W * .03, row: true, xr };
    } else if (land) {
      // 02.12 "less, not more" (after Hacksaw): no hero on the screen. The logo small at the top of the left column, the forge's
      // light low on the left (L.smith is only that spot now: the coins and the sparks fly from it)
      L.smith = { x: W * .04, y: H * .74, h: 0 };
      const la = A.logo ? A.logo[0] / A.logo[1] : 3.08, lw = Math.min(L.g.ox * .9, H * .22 * la);   // 06.12 a little bigger over the button
      L.logo = { x: L.g.ox / 2, y: H * .03 + lw / la / 2, w: lw, h: lw / la };
      L.title = { x: L.g.ix + IW / 2, y: L.g.iy + g.IH * .42, w: Math.min(W * .5, H * 1.0) };
      L.total = { x: L.g.ox / 2, y: H * .7, h: Math.max(16, Math.min(H * .06, L.g.ox * .1)) };
      L.spins = { x: L.g.ox / 2, y: L.logo.y + lw / la / 2 + H * .07, h: Math.max(14, Math.min(H * .05, L.g.ox * .09)) };
      if (!L.hero && L.g.oy > H * .33) {   // 07.12 (Lidor: the logo over BUY BONUS) only with no smith on the screen
        // 04.12 a taller screen (4:3): the sky over the board would stand empty, so the logo goes there, big, over the board's
        // middle; the buy button stays in the left column, beside the board
        const room = L.g.oy - L.g.ow * .17, tw = Math.min(L.g.ow * .45, room * .78 * la);   // 04.12: the iron frame's Sampo emblem stands over the board
        L.logo = { x: L.g.ox + L.g.ow / 2, y: room * .5, w: tw, h: tw / la, top: true };
        L.spins.y = L.g.oy + H * .06;
      } else {
        // 06.12 (Lidor: "the logo and BUY BONUS lower, really taking the middle; mind the WIN"): logo, button and the win under
        // them as one block, centred on the board's middle in the left column
        const s = Math.max(44, Math.min(L.g.ox * .62, H * .17, 150)), gp = H * .035, lh2 = lw / la, th = L.total.h;
        const blk = lh2 + gp + s * 1.2 + H * .02 + th * 2.2, cy = L.g.oy + L.g.oh / 2;
        const y1 = Math.max(H * .03, Math.min(cy - blk / 2, L.g.oy + L.g.oh - blk));
        L.logo.y = y1 + lh2 / 2;
        L.buyAt = { x: Math.max(4, L.g.ox / 2 - s / 2), y: y1 + lh2 + gp, s };
        L.total.y = y1 + lh2 + gp + s * 1.2 + H * .02 + th;   // under the button and its STOKE line
      }
      L.side = { x: L.g.ox + L.g.ow + (W - L.g.ox - L.g.ow) / 2, y: H * .5, w: Math.max(40, Math.min(W - L.g.ox - L.g.ow - 16, L.cs * 1.8)) };
    }
    // 02.12 the northern lights art: the forge is painted into the background (lower left); find it on the screen
    const fz = !land && A['bg-tall'] ? [.27, .75, A['bg-tall']] : [.082, .65, A['bg-wide'] || [1344, 752]];
    const kb = Math.max(W / fz[2][0], H / fz[2][1]) * 1.05, bw = fz[2][0] * kb, bh = fz[2][1] * kb;
    L.smith = { x: (W - bw) / 2 + fz[0] * bw, y: (H - bh) / 2 + fz[1] * bh, h: 0 };
    place();
  }
  function place() {
    const sb = document.querySelector('.ah-stagebox');
    if (sb) { sb.dataset.land = L.land ? '1' : '0'; sb.dataset.tiny = L.tiny ? '1' : '0'; }
    const box = document.querySelector('.ah-smithbox');
    if (box) { const h = L.smith.h, w = h * .55; Object.assign(box.style, { left: (L.smith.x - w / 2) + 'px', top: (L.smith.y - h) + 'px', width: w + 'px', height: h + 'px' }); }
    // the phone: the rules and sound knobs join the control strip; elsewhere they stay in the top-left corner
    // the phone: the fire modes and the bonus cards sit under the board, where layout() measured room for them
    const pin = (el, y) => {
      if (!el) return;
      if (y == null) { ['top', 'left', 'right', 'bottom', 'transform'].forEach(p => el.style.removeProperty(p)); return; }
      el.style.setProperty('top', y.toFixed(1) + 'px', 'important'); el.style.setProperty('left', '50%', 'important');
      el.style.setProperty('right', 'auto', 'important'); el.style.setProperty('bottom', 'auto', 'important');
      el.style.setProperty('transform', 'translateX(-50%)', 'important');
    };
    const modes = document.getElementById('lzModes'), signs = document.querySelector('.ah-signs'), holder = document.querySelector('.ah-stagebox');
    // 02.12 "less, not more": beside the board only one round BUY BONUS button; the three cards and the fire switch wait in its menu.
    // The phone keeps its row of cards under the board (it has no side columns)
    // 06.12 (Lidor: "the bonus button is gone"): the phone too has the round button, and its menu opens inside the board
    const menu = document.querySelector('.ah-buymenu'), buy = document.querySelector('.ah-buy');
    if (modes && signs && holder) {
      const sHome = menu || holder, mHome = menu ? signs : holder;
      if (signs.parentElement !== sHome) sHome.append(signs);
      if (modes.parentElement !== mHome) mHome.append(modes);
    }
    if (buy) {
      const g = L.g, b = L.buyAt;
      const s = b ? b.s : Math.max(44, Math.min(g.ox * .62, H * .17, 150));
      const x = b ? b.x : Math.max(4, g.ox / 2 - s / 2), y = b ? b.y : L.logo && L.logo.top ? g.oy + g.oh / 2 - s / 2 : L.logo && L.logo.h ? L.logo.y + L.logo.h / 2 + H * .05 : g.oy + g.oh - s * 1.25;
      Object.assign(buy.style, { left: x.toFixed(1) + 'px', top: y.toFixed(1) + 'px' }); buy.style.setProperty('--ah-buyw', s.toFixed(1) + 'px');
      // 05.12 (Lidor: in a bonus the faded button sat on the spins counter): the button hides in a bonus (game.css, ah-fs) and the counter takes its place
      if (L.spins) { L.spins.x = x + s / 2; L.spins.y = y + s * .5; }
      // 04.12 (Lidor's screenshot: the win sat on the BUY BONUS button): the win in the left column stands clear under the button
      // (its STOKE 3x line included), or above the button where there is no room under it
      const k = L.total;
      if (k && Math.abs(k.x - g.ox / 2) < 2) {
        const top = y - s * .05, bot = y + s * 1.2, half = k.h * .95;
        if (k.y + half > top && k.y - half < bot) {
          const under = bot + half + H * .015, over = top - half - H * .015;
          k.y = under + half < H * .9 ? under : over - half > (L.logo && !L.logo.top ? L.logo.y + L.logo.h / 2 : 0) ? over : k.y;
        }
      }
    }
    if (menu) {   // 05.12 the menu fills the emptied board: its width, and cards sized so three and the fire switch fit inside
      const g = L.g; Object.assign(menu.style, { left: (g.ix + g.iw / 2).toFixed(1) + 'px', top: (g.iy + g.ih / 2).toFixed(1) + 'px', width: (g.iw * .96).toFixed(1) + 'px', maxHeight: (g.ih * .98).toFixed(1) + 'px' });
      // 06.12 three cards in one row on the phone too, and the switches under them still inside the board
      menu.style.setProperty('--ah-cardw', Math.min(g.iw * .3, (g.iw * .96 - 30) / 3, g.ih * .5, 250).toFixed(1) + 'px');
    }
    // 07.12 (Lidor: the smith in every bonus): his column on the right stays his. In the bellows and the rune song the left
    // column holds it all: the logo on top, the spins and the win under it, the bonus' gauge below them down to the frame's foot
    L.bcol = null;
    if (L.land && !L.hdr && L.logo && L.spins && L.total) {
      const f = frameOut(), cx = f.l / 2, top = Math.max(H * .03, L.g.oy), bot = Math.min(H * .97, L.g.oy + L.g.oh);
      // 07.12 (Lidor, on the bellows: "look how small the gauge is"): in these two bonuses the logo leaves the column, the spins and
      // the win stack at its top, level with the frame, and the gauge gets the whole rest of the column down to the frame's foot
      const lw = 0, lh = 0;
      const sh = L.spins.h, th = L.total.h, y0 = top + lh + (lh ? H * .04 : 0), colW = f.l - 12, stack = sh * 1.6 + H * .02 + th * 1.7;
      // side by side where the column is wide enough: the gauge on its left as tall as the room under the logo, the spins and the
      // win stacked on its right; a narrow column stacks them all: the spins, the win, the gauge under them
      const gw = Math.min(colW * .38, Math.min(bot - y0, H * .62) * .5), rx0 = 6 + gw + 8, wide = false;
      const rx = wide ? (rx0 + f.l - 6) / 2 : cx, sy = wide ? (y0 + bot) / 2 - stack / 2 + sh * .8 : y0 + sh * .8, ty = sy + sh * .8 + H * .02 + th * .85;
      L.bcol = { logo: null, spins: { x: rx, y: sy, h: sh }, total: { x: rx, y: ty, h: th },
        side: wide ? { left: true, x: 6 + gw / 2, x0: 6, x1: 6 + gw, y0, y1: bot, w: gw } : { left: true, x: cx, x0: 6, x1: f.l - 6, y0: ty + th * .85 + H * .025, y1: bot - H * .01, w: colW } };
      L.side = L.bcol.side;
    }
    pin(modes, null);
    pin(signs, null);
  }
  const bcol = () => L.bcol && (st.kind === 'bellows' || st.kind === 'song') ? L.bcol : null;
  // the middle of cell (reel, row): rows count up from the bottom; the board shows viewRows rows
  const cellXY = (x, r) => [L.g.ix + (x + .5) * L.g.cw, L.g.iy + (viewRows - 1 - r + .5) * L.g.ch];

  /* ---------- Drawing ---------- */
  // the backgrounds a little softer (02.12): blurred once, so the board's symbols are the sharpest thing.
  // 02.12 "less, not more": one palette, a cold steel-blue night. The painting loses most of its colour and light, and only the
  // forge's own fire (drawn live in bg()) stays warm. Done with blend modes, not ctx.filter, so it works in every browser
  const softBg = {};
  function soft(name, im) {
    if (softBg[name] && softBg[name].src === im) return softBg[name].cv;
    const cv2 = document.createElement('canvas'); cv2.width = im.width; cv2.height = im.height;
    const x = cv2.getContext('2d'); x.filter = 'blur(' + Math.max(1, im.width / 1400).toFixed(1) + 'px)'; x.drawImage(im, 0, 0); x.filter = 'none';
    softBg[name] = { src: im, cv: cv2 }; return cv2;
  }
  function cover(name, alpha = 1, par = 1) {
    const im0 = R.img(name); if (!im0 || alpha <= .01) return;
    const im = /^bg/.test(name) ? soft(name, im0) : im0;
    const k = Math.max(W / im.width, H / im.height) * 1.05, w = im.width * k, h = im.height * k;
    c.globalAlpha = alpha;
    c.drawImage(im, (W - w) / 2 + Math.sin(T * .05) * W * .01 * par, (H - h) / 2 + Math.cos(T * .07) * H * .004 * par, w, h);
    c.globalAlpha = 1;
  }
  function bg() {
    const base = liveBase(), sp = LIVE[base], B = sp && bgBox(base);
    cover(base, 1);
    if (B) {   // 02.12 the living screen
      if (!api.reduced) auroraWave(base, sp, B);
      starsDraw(sp, B);
      if (!api.reduced) { lakeDraw(base, sp, B); smokeDraw(); }
      birchDraw(B);
      if (!api.reduced) { snowDraw(0); snowDraw(1); }
    }
    if (scene.bg2 && scene.bgA > 0) cover(scene.bg2, scene.bgA);
    // 02.12 "less, not more": the only warm light on the screen is the forge's, low on the left. It breathes all the time and
    // flares up when the hammer lands (scene.fire)
    const fx = L.smith.x, fy = L.smith.y, br = .85 + .09 * Math.sin(T * 5.3) + .06 * Math.sin(T * 13.1), fire = Math.min(1.4, scene.fire);
    const fr = Math.max(W, H) * (.28 + fire * .2), gl = c.createRadialGradient(fx, fy, 0, fx, fy, fr);
    gl.addColorStop(0, 'rgba(255,122,30,' + (.22 * br + .45 * fire).toFixed(3) + ')'); gl.addColorStop(.45, 'rgba(255,100,24,' + (.06 * br + .2 * fire).toFixed(3) + ')'); gl.addColorStop(1, 'rgba(255,100,24,0)');
    c.globalCompositeOperation = 'screen'; c.fillStyle = gl; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over';
    softenScene();
    if (scene.dark > 0) { c.globalAlpha = scene.dark; c.fillStyle = '#05070d'; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
    if (scene.tint && scene.title) { c.globalAlpha = scene.tintA * (.8 + .2 * Math.sin(T * 6)); c.globalCompositeOperation = 'lighter'; c.fillStyle = scene.tint; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1; }
  }
  // 02.12 (Stake: 'Low quality assets'; Lidor: 'theirs is soft, ours is coarse'): the painted scene is as loud as the board.
  // A dark veil over it, deepest around the frame and fading out to the edges, and a dark bed right behind the frame
  // 02.12 "less, not more": a vignette, the screen's edges sink into the night
  function softenScene() {
    const g = L.g, cx = g.ox + g.ow / 2, cy = g.oy + g.oh / 2, rr = Math.hypot(W, H) * .62;
    const gr = c.createRadialGradient(cx, cy, rr * .5, cx, cy, rr);
    gr.addColorStop(0, 'rgba(2,4,10,0)'); gr.addColorStop(1, 'rgba(2,4,10,.5)');
    c.fillStyle = gr; c.fillRect(0, 0, W, H);
  }
  // 02.12 "less, not more": the board is a quiet dark panel with a thin steel edge (Hacksaw), not a carved frame.
  // The forge's light catches its left edge, more when the hammer lands
  function drawPanel() {
    const g = L.g, p = L.cs * .09, x = g.ix - p, y = g.iy - p, w = g.iw + p * 2, h = g.ih + p * 2, r = L.cs * .1;
    c.save(); c.beginPath(); c.roundRect(x, y, w, h, r);
    c.fillStyle = 'rgba(9,14,28,.93)'; c.fill();
    c.restore();
    // 04.12 the iron frame around it (was a thin copper line); its seams glow, breathe slowly and flare with every strike
    const fr = R.img('world-frame'); if (!fr) return;
    const e = 2, P = [x + e, y + e, w - 2 * e, h - 2 * e];
    drawFrame(fr, P);
    const gi = R.img('world-frame-glow');
    if (gi) { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, .3 + (api.reduced ? 0 : .14 * Math.sin(T * 1.6)) + Math.min(1, scene.fire) * .75); drawFrame(gi, P); c.restore(); }
  }
  // the frame in 13 pieces, its window on P (x, y, w, h): one scale for the corners and the emblem, the bars stretched along
  function drawFrame(img, P) {
    const [wx0, wy0, wx1, wy1] = FRAME.win, [X0, X1, E0, E1, X2, X3] = FRAME.x, [Y0, Y1, Y2, Y3] = FRAME.y;
    const k = P[2] / (wx1 - wx0), cx = P[0] + P[2] / 2, eh = (E1 - E0) / 2 * k;
    const dl = X => P[0] + (X - wx0) * k, dr = X => P[0] + P[2] + (X - wx1) * k, dt = Y => P[1] + (Y - wy0) * k, db = Y => P[1] + P[3] + (Y - wy1) * k;
    const cols = [[X0, X1, dl(X0), dl(X1)], [X1, E0, dl(X1), cx - eh], [E0, E1, cx - eh, cx + eh], [E1, X2, cx + eh, dr(X2)], [X2, X3, dr(X2), dr(X3)]];
    const piece = (sx0, sx1, sy0, sy1, x0, x1, y0, y1) => { const a = Math.round(x0), b = Math.round(x1), t = Math.round(y0), u = Math.round(y1); if (b > a && u > t) c.drawImage(img, sx0, sy0, sx1 - sx0, sy1 - sy0, a, t, b - a + 1, u - t + 1); };
    for (const q of cols) piece(q[0], q[1], Y0, Y1, q[2], q[3], dt(Y0), dt(Y1));                                    // the top: corners, bars, emblem
    piece(X0, X1, Y1, Y2, dl(X0), dl(X1), dt(Y1), db(Y2)); piece(X2, X3, Y1, Y2, dr(X2), dr(X3), dt(Y1), db(Y2));    // the sides
    piece(X0, X1, Y2, Y3, dl(X0), dl(X1), db(Y2), db(Y3)); piece(X1, X2, Y2, Y3, dl(X1), dr(X2), db(Y2), db(Y3)); piece(X2, X3, Y2, Y3, dr(X2), dr(X3), db(Y2), db(Y3));   // the bottom
  }
  // 04.12 the world in front: frosted grass and snow in the bottom-left corner, and beside the smith his coals, tongs and frozen
  // bucket, the coals flickering
  function drawWorldFront() {
    if (L.lay !== 'land') return;
    const sn = R.img('world-snow'), sd = A['world-snow'];
    if (sn && sd) { const w = Math.min(W * .25, H * .6 * sd[0] / sd[1]), h = w * sd[1] / sd[0]; c.drawImage(sn, -w * .03, H - h * .97, w, h); }
    const pi = R.img('world-pile'), pd = A['world-pile']; if (!L.hero || L.hero.behind || !pi || !pd || hero.slide > .98) return;
    const w = Math.min(W * .17, H * .42 * pd[0] / pd[1]), h = w * pd[1] / pd[0], x = W - w * .97 + hero.slide * w, y = H - h * .95;
    c.drawImage(pi, x, y, w, h);
    const gl = R.img('world-pile-glow'); if (!gl) return;
    const fl = api.reduced ? .6 : .55 + .2 * Math.sin(T * 7.3) + .12 * Math.sin(T * 11.7 + 1) + .1 * Math.sin(T * 2.9) + Math.min(1, scene.fire) * .5;
    c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.max(0, Math.min(1, fl)); c.drawImage(gl, x, y, w, h); c.restore();
  }
  // the forge's light falls over everything, the board and its symbols too, when the hammer lands
  function forgeLight() {
    const f = Math.min(1.2, scene.fire); if (f < .02) return;
    const fx = L.smith.x, fy = L.smith.y, gl = c.createRadialGradient(fx, fy, 0, fx, fy, Math.max(W, H) * .85);
    gl.addColorStop(0, 'rgba(255,130,40,' + (.32 * f).toFixed(3) + ')'); gl.addColorStop(.5, 'rgba(255,120,40,' + (.12 * f).toFixed(3) + ')'); gl.addColorStop(1, 'rgba(255,120,40,0)');
    c.globalCompositeOperation = 'screen'; c.fillStyle = gl; c.fillRect(0, 0, W, H); c.globalCompositeOperation = 'source-over';
  }
  // the hammer lands somewhere in the forge: its light flares, sparks fly from it
  function forgeFlare(k, shake = 0) {
    scene.fire = Math.min(1.5, scene.fire + k);
    if (shake && !api.reduced) scene.shake = Math.max(scene.shake, shake);
    if (api.reduced) return;
    for (let q = 0; q < Math.round(10 * k); q++) R.spawn({ img: 'fx-spark', x: L.smith.x + Math.random() * W * .06, y: L.smith.y + (Math.random() - .5) * H * .08, vx: 150 + Math.random() * 500, vy: -250 - Math.random() * 550, g: 900, w: L.cs * (.08 + Math.random() * .1), life: 1.1, fade: .5, add: true, layer: 0 });
  }
  // a symbol's own clip, if it is playing: drawn over the same spot and at the same size as the painted symbol
  function symVideo(key, x, y, w) {
    const a = symA[key], meta = window.AH_VID && AH_VID.chars && AH_VID.chars['sym' + key], st0 = R.img('s-' + key);
    if (!a || !a.ready || !a.vid || !meta || !st0) return false;
    const h = w * st0.height / st0.width, sc = h / meta.fig;
    c.drawImage(a.image(), x - meta.ax * sc, y + h / 2 - meta.ay * sc, meta.w * sc, meta.h * sc);
    return true;
  }
  // the clip's last frame fading out over the picture, just after it ended
  function symVideoFade(key, x, y, w) {
    const a = symA[key], meta = window.AH_VID && AH_VID.chars && AH_VID.chars['sym' + key], st0 = R.img('s-' + key);
    const k = a && a.fadeOut ? a.fadeOut() : 0; if (!k || !meta || !st0) return;
    const h = w * st0.height / st0.width, sc = h / meta.fig;
    c.globalAlpha = k; c.drawImage(a.cv, x - meta.ax * sc, y + h / 2 - meta.ay * sc, meta.w * sc, meta.h * sc); c.globalAlpha = 1;
  }
  // the purple knot glows from within, stronger than its clip alone (Lidor 02.12: 'too weak'): only its violet pixels, added on
  // top, swelling with the clip (peak in its middle) and breathing a little between plays
  let knotMask = null;
  function knotGlow(x, y, w) {
    const im = R.img('s-b'); if (!im) return;
    if (!knotMask) {
      const cv2 = document.createElement('canvas'); cv2.width = im.width; cv2.height = im.height; const g2 = cv2.getContext('2d'); g2.drawImage(im, 0, 0);
      const d = g2.getImageData(0, 0, cv2.width, cv2.height), p = d.data;
      for (let i = 0; i < p.length; i += 4) { const v = Math.min(p[i], p[i + 2]) - p[i + 1]; const k = Math.max(0, Math.min(1, (v - 40) / 60)); p[i] = 255 * k; p[i + 1] = 90 * k; p[i + 2] = 255 * k; p[i + 3] = p[i + 3] * k; }
      g2.putImageData(d, 0, 0); knotMask = cv2;
    }
    const a = symA.b, m = window.AH_VID && AH_VID.clips['symb-win'];
    const ph = a && a.vid && m ? Math.min(1, a.vid.currentTime / m.dur) : 0, swell = Math.pow(Math.sin(Math.PI * ph), 1.4);
    const k = .35 + .15 * Math.sin(T * 2.4) + 1.1 * swell;   // stronger (Lidor 02.12: 'more')
    const h = w * im.height / im.width;
    c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, k); c.drawImage(knotMask, x - w / 2, y - h / 2, w, h); if (k > 1) { c.globalAlpha = Math.min(1, k - 1); c.drawImage(knotMask, x - w / 2, y - h / 2, w, h); }
    if (swell > .05) { c.globalAlpha = .6 * swell; c.drawImage(knotMask, x - w * .54, y - h * .54, w * 1.08, h * 1.08); R.draw(c, 'fx-flash', x, y, w * 1.3, { alpha: .35 * swell, add: true }); }
    c.restore();
  }
  // 04.12 (Lidor: "a light inside the game that moves and gives a crazy atmosphere"): the symbols are lit by the world around them.
  // Each picture is kept three times, tinted (forge orange, aurora green, aurora violet, plus white for the sweep), and laid on
  // top of itself with 'screen', so only the symbol's own pixels catch the light:
  //   the forge   warm, from the forge at the bottom left (and the smith's anvil at the right), flickering, flaring on every strike
  //   the aurora  cold, from above, drifting between green and violet as the sky waves, travelling slowly across the reels
  //   the sweep   a soft white band that crosses the board every ten seconds and catches every symbol in turn
  const LIT = {}, LIT_TINT = { warm: '#ff8a2a', green: '#3dffc0', violet: '#b45cff', white: '#fff4e0' };
  function litOf(name) {
    if (LIT[name]) return LIT[name];
    const im = R.img(name); if (!im || !im.width) return null;
    const sc = Math.min(1, 256 / Math.max(im.width, im.height)), w = Math.max(1, Math.round(im.width * sc)), h = Math.max(1, Math.round(im.height * sc)), o = {};
    for (const [k, col] of Object.entries(LIT_TINT)) {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const g2 = cv.getContext('2d');
      g2.drawImage(im, 0, 0, w, h); g2.globalCompositeOperation = 'source-atop'; g2.fillStyle = col; g2.fillRect(0, 0, w, h); o[k] = cv;
    }
    return (LIT[name] = o);
  }
  function lightAt(x, y) {
    const g = L.g, fire = Math.min(1.4, scene.fire || 0), fl = .85 + .1 * Math.sin(T * 5.3) + .05 * Math.sin(T * 13.1);
    const fx = L.smith.x, fy = L.smith.y, dF = Math.hypot(x - fx, y - fy) / Math.hypot(W, H);
    let warm = (.2 * fl + .55 * fire) * Math.max(0, 1 - dF * 1.6);
    if (L.hero && hero.h) { const dH = Math.hypot(x - (hero.fx + HIT[0] * (hero.hx || hero.h)), y - (hero.fy + HIT[1] * hero.h)) / Math.hypot(W, H); warm += (.1 * fl + .5 * fire) * Math.max(0, 1 - dH * 2.2); }
    const top = 1 - Math.max(0, Math.min(1, (y - g.iy) / Math.max(1, g.ih))), u = (x - g.ix) / Math.max(1, g.iw);
    const wave = .55 + .45 * Math.sin(T * .55 - u * 3.2), cold = .26 * (.35 + .65 * top) * wave, mix = .5 + .5 * Math.sin(T * .21 + u * 1.7);
    let sweep = 0;
    if (!api.reduced) { const p = ((T * .1) % 1) * 1.8 - .4, d = (u * .75 + (1 - top) * .35) - p; sweep = .3 * Math.exp(-(d * d) / .0016); }
    return { warm: Math.min(.5, warm), green: cold * mix, violet: cold * (1 - mix), white: sweep };
  }
  function symLight(name, x, y, w, alpha) {
    const lit = litOf(name); if (!lit || alpha < .05) return;
    const im = R.img(name), h = w * im.height / im.width, Lt = lightAt(x, y);
    c.save(); c.globalCompositeOperation = 'overlay';   // 04.12 overlay: the light lifts the metal's highlights and leaves the dark iron dark (screen turned the forged discs grey)
    for (const k of ['warm', 'green', 'violet', 'white']) { const a = Math.min(1, Lt[k]) * alpha; if (a > .01) { c.globalAlpha = a; c.drawImage(lit[k], x - w / 2, y - h / 2, w, h); } }
    c.restore();
  }
  // the board's own dark bed catches the same light: a warm pool from the forge's side and a cold one drifting under the sky
  function boardLight() {
    const g = L.g, fire = Math.min(1.4, scene.fire || 0), fl = .85 + .1 * Math.sin(T * 5.3) + .05 * Math.sin(T * 13.1);
    c.save(); c.beginPath(); c.rect(g.ix, g.iy, g.iw, g.ih); c.clip(); c.globalCompositeOperation = 'lighter';
    const wx = g.ix, wy = g.iy + g.ih, wr = g.iw * (.55 + fire * .25), gw = c.createRadialGradient(wx, wy, 0, wx, wy, wr);
    gw.addColorStop(0, 'rgba(255,120,40,' + (.16 * fl + .25 * fire).toFixed(3) + ')'); gw.addColorStop(1, 'rgba(255,120,40,0)'); c.fillStyle = gw; c.fillRect(g.ix, g.iy, g.iw, g.ih);
    if (L.hero) { const hx = g.ix + g.iw, gh = c.createRadialGradient(hx, wy, 0, hx, wy, g.iw * .45); gh.addColorStop(0, 'rgba(255,130,50,' + (.05 * fl + .25 * fire).toFixed(3) + ')'); gh.addColorStop(1, 'rgba(255,130,50,0)'); c.fillStyle = gh; c.fillRect(g.ix, g.iy, g.iw, g.ih); }
    const cx = g.ix + g.iw * (.5 + .38 * Math.sin(T * .17)), mix = .5 + .5 * Math.sin(T * .21), gc = c.createRadialGradient(cx, g.iy, 0, cx, g.iy, g.iw * .6);
    gc.addColorStop(0, `rgba(${Math.round(60 + 120 * (1 - mix))},${Math.round(120 + 110 * mix)},${Math.round(200 + 55 * (1 - mix))},.15)`); gc.addColorStop(1, 'rgba(80,200,220,0)'); c.fillStyle = gc; c.fillRect(g.ix, g.iy, g.iw, g.ih);
    // 05.12 the forge frenzy: the bed glows red-hot from its edges inwards and throbs, and embers keep rising from its floor
    const fz = scene.frenzy || 0;
    if (fz > .01) {
      const th = .8 + .2 * Math.sin(T * 9), e = Math.min(g.iw, g.ih) * .3;
      for (const [x0, y0, x1, y1] of [[g.ix, 0, g.ix + e, 0], [g.ix + g.iw, 0, g.ix + g.iw - e, 0], [0, g.iy + g.ih, 0, g.iy + g.ih - e], [0, g.iy, 0, g.iy + e]]) {
        const ge = c.createLinearGradient(x0, y0, x1, y1);
        ge.addColorStop(0, 'rgba(255,70,20,' + (.36 * fz * th).toFixed(3) + ')'); ge.addColorStop(1, 'rgba(255,70,20,0)'); c.fillStyle = ge; c.fillRect(g.ix, g.iy, g.iw, g.ih);
      }
      if (!api.reduced && fz > .3 && Math.random() < .5) R.spawn({ img: 'fx-spark', x: g.ix + Math.random() * g.iw, y: g.iy + g.ih, vx: (Math.random() - .5) * 60, vy: -120 - Math.random() * 260, g: -40, w: L.cs * (.06 + Math.random() * .08), life: 1.2, fade: .6, add: true, layer: 1, ...ceil() });
    }
    c.restore();
  }
  // a symbol fits inside its square: a tall picture is sized by its height, not its width
  const fitW = (name, s) => { const im = R.img(name); return im ? s * Math.min(1, im.width / im.height) : s; };
  function drawToken(t, x, y, s, o = {}) {
    if (!t) return;
    const d = isDbl(t), base = symOf(t);
    s *= (TIER[base || t[0]] || .92) / .9;   // the board passes 90% of the cell: each tier its own size
    if (d) {                                                         // a double: two of the symbol, a little smaller, side by side
      R.draw(c, imgOf(t), x - s * .17, y - s * .04, fitW(imgOf(t), s * .78), { alpha: o.alpha, rot: -.06 });
      R.draw(c, imgOf(t), x + s * .17, y + s * .04, fitW(imgOf(t), s * .78), { alpha: o.alpha, rot: .06 });
      R.number(c, 'x2', x + s * .3, y + s * .32, s * .3, { alpha: o.alpha });
      return;
    }
    let big = t === 'Z' || t === 'S' ? 1.08 : 1;
    // 6. (02.12, the living screen) the valuable symbols breathe: a slow swell, each cell in its own rhythm, with a soft glow
    if (!o.dim && (o.alpha ?? 1) > .9 && !api.reduced && 'EFGHIJWZ'.includes(base || t[0])) {
      const ph = Math.sin(T * 2.1 + x * .011 + y * .017); big *= 1 + .03 * ph;   // 04.12: only the swell, no drawn halo (Lidor: the code glints looked cheap)
    }
    if (t === 'S' && Object.keys(scene.antic).length) R.draw(c, 'fx-flash', x, y, s * 2.2, { alpha: (o.alpha ?? 1) * (.6 + .3 * Math.sin(T * 10)), add: true });
    const key = kOf(t);
    const fw = fitW(imgOf(t), s * big);
    const vidOn = o.anim && key && ANIM.includes(key) && (o.alpha ?? 1) > .9 && symVideo(key, x, y, fw);
    if (!vidOn) R.draw(c, imgOf(t), x, y, fw, { alpha: o.alpha, rot: o.rot || 0 });
    if (o.heat > .01) R.draw(c, imgOf(t), x, y, fw, { alpha: o.heat * .65 * (o.alpha ?? 1), rot: o.rot || 0, add: true });   // 05.12 white-hot on a hard landing
    if (!vidOn && !o.rot) symLight(imgOf(t), x, y, fw, o.alpha ?? 1);
    if (!vidOn && o.fade && key && ANIM.includes(key) && (o.alpha ?? 1) > .9) symVideoFade(key, x, y, fw);
    if (t[0] === 'R') R.number(c, 'x' + runeOf(t), x, y + s * .02, s * (runeOf(t) >= 100 ? .3 : .36), { alpha: o.alpha });
  }
  // 02.12 (Lidor chose all five board upgrades): a dark bed under the symbols, so the painted scene never competes with them
  function drawBed() {
    const g = L.g;
    // (02.12, Lidor: the board's background transparent: the scene shows through, no dark bed)
    // thin lines between the reels: the board reads as six reels, not one heap
    // 06.12 (Lidor: "a plain black ugly line"; round 31): the lines are a thin forged rod with a hot seam and rivets, painted to
    // match the iron frame (grid-rod, tiled along each line at its own scale so the rivets stay round), a riveted stud where they cross
    const rod = R.img('grid-rod'), stud = R.img('grid-stud');
    if (rod) {
      const t = Math.max(5, Math.min(14, L.cs * .09)), seg = rod.width * t / rod.height;
      const line = (x0, y0, len, vert) => { c.save(); c.translate(x0, y0); if (vert) c.rotate(Math.PI / 2); c.beginPath(); c.rect(0, -t / 2, len, t); c.clip(); for (let s = 0; s < len; s += seg - 1) c.drawImage(rod, s, -t / 2, seg, t); c.restore(); };
      c.save(); c.globalAlpha = .9;
      for (let x = 1; x < REELS; x++) line(g.ix + x * g.cw, g.iy, g.ih, true);
      for (let r = 1; r < viewRows; r++) line(g.ix, g.iy + r * g.ch, g.iw, false);
      if (stud) { const s = t * 2.8; for (let x = 1; x < REELS; x++) for (let r = 1; r < viewRows; r++) c.drawImage(stud, g.ix + x * g.cw - s / 2, g.iy + r * g.ch - s / 2, s, s); }
      c.restore();
    } else {
      c.fillStyle = 'rgba(0,0,0,.55)';   // 02.12 the mockup: thin dark lines between the cells, rows and reels (until the rod is in)
      for (let x = 1; x < REELS; x++) c.fillRect(Math.round(g.ix + x * g.cw) - 1, g.iy, 2, g.ih);
      for (let r = 1; r < viewRows; r++) c.fillRect(g.ix, Math.round(g.iy + r * g.ch) - 1, g.iw, 2);
    }
    c.fillStyle = 'rgba(120,150,200,.035)'; for (let x = 0; x < REELS; x++) for (let r = 0; r < viewRows; r++) c.fillRect(g.ix + x * g.cw + 2, g.iy + r * g.ch + 2, g.cw - 4, g.ch * .45);
    // anticipation: a reel still to land, while one more ember would start a bonus, burns from below
    const fl = R.img('fx-flash');
    if (fl) for (const k in scene.antic) {
      const x = +k, a = scene.antic[k], cx = g.ix + (x + .5) * g.cw, pulse = .55 + .25 * Math.sin(T * 9);
      c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = a * pulse;
      c.drawImage(fl, cx - g.cw * .75, g.iy - g.ch * .2, g.cw * 1.5, g.ih + g.ch * .4);
      c.restore();
      c.fillStyle = 'rgba(255,170,60,' + (.55 * a * pulse).toFixed(3) + ')';
      c.fillRect(g.ix + x * g.cw, g.iy, 2, g.ih); c.fillRect(g.ix + (x + 1) * g.cw - 2, g.iy, 2, g.ih);
    }
  }
  // 05.12 one Copper Mountain rock cell, painted once per cell size and seed: the block itself (base) and its glowing cracks (vein)
  const rockCache = new Map();
  function rockTile(cw, ch, seed) {
    const w = Math.max(8, Math.round(cw)), h = Math.max(8, Math.round(ch)), key = w + 'x' + h + ':' + seed;
    let t = rockCache.get(key); if (t) return t;
    if (rockCache.size > 120) rockCache.clear();
    let s = seed * 2654435761 >>> 0; const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let q = s; q = Math.imul(q ^ q >>> 15, q | 1); q ^= q + Math.imul(q ^ q >>> 7, q | 61); return ((q ^ q >>> 14) >>> 0) / 4294967296; };
    const mk = () => { const cv = document.createElement('canvas'); cv.width = w; cv.height = h; return cv; };
    const base = mk(), b = base.getContext('2d'), m = Math.max(3, w * .045), rr = w * .07;
    // the copper rim
    b.beginPath(); b.roundRect(2, 2, w - 4, h - 4, rr);
    const rim = b.createLinearGradient(0, 0, w, h); rim.addColorStop(0, '#f0a862'); rim.addColorStop(.3, '#b0602a'); rim.addColorStop(.7, '#5e2c10'); rim.addColorStop(1, '#2a1205');
    b.fillStyle = rim; b.fill(); b.lineWidth = 1.5; b.strokeStyle = 'rgba(0,0,0,.7)'; b.stroke();
    // the rock inside it, darker at the bottom
    b.save(); b.beginPath(); b.roundRect(2 + m, 2 + m, w - 4 - 2 * m, h - 4 - 2 * m, rr * .6); b.clip();
    const rk = b.createLinearGradient(0, 0, 0, h); rk.addColorStop(0, '#3c2617'); rk.addColorStop(.55, '#22130a'); rk.addColorStop(1, '#100703');
    b.fillStyle = rk; b.fillRect(0, 0, w, h);
    // chiselled facets: a few broad planes, lit from the top left
    for (let i = 0; i < 5; i++) {
      const cx = w * (.15 + rnd() * .7), cy = h * (.15 + rnd() * .7), rad = w * (.18 + rnd() * .18), n = 5 + (rnd() * 3 | 0);
      b.beginPath(); for (let k = 0; k < n; k++) { const a = k / n * Math.PI * 2 + rnd() * .5, d = rad * (.7 + rnd() * .5); b[k ? 'lineTo' : 'moveTo'](cx + Math.cos(a) * d, cy + Math.sin(a) * d * .85); } b.closePath();
      b.fillStyle = rnd() < .5 ? 'rgba(255,200,150,' + (.03 + rnd() * .05).toFixed(3) + ')' : 'rgba(0,0,0,' + (.12 + rnd() * .14).toFixed(3) + ')'; b.fill();
      b.lineWidth = 1; b.strokeStyle = 'rgba(0,0,0,.35)'; b.stroke();
    }
    for (let i = 0; i < 70; i++) { b.fillStyle = rnd() < .7 ? 'rgba(0,0,0,.3)' : 'rgba(255,190,130,.1)'; b.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.5, 1 + rnd() * 1.5); }
    // the bevel: light on the top and left inner edge, shadow on the bottom and right
    const bv = Math.max(2, w * .03);
    b.fillStyle = 'rgba(255,205,150,.16)'; b.fillRect(0, 2 + m, w, bv); b.fillRect(2 + m, 0, bv, h);
    b.fillStyle = 'rgba(0,0,0,.45)'; b.fillRect(0, h - 2 - m - bv, w, bv); b.fillRect(w - 2 - m - bv, 0, bv, h);
    b.restore();
    // four copper rivets in the rim's corners
    for (const [rx, ry] of [[.5, .5], [w - .5, .5], [.5, h - .5], [w - .5, h - .5]].map(([a, c2]) => [a < 1 ? 2 + m / 2 + 1 : w - 2 - m / 2 - 1, c2 < 1 ? 2 + m / 2 + 1 : h - 2 - m / 2 - 1])) {
      const rv = Math.max(1.6, m * .42), gr = b.createRadialGradient(rx - rv * .3, ry - rv * .3, 0, rx, ry, rv);
      gr.addColorStop(0, '#ffd29a'); gr.addColorStop(.5, '#b8692e'); gr.addColorStop(1, '#3a1708');
      b.beginPath(); b.arc(rx, ry, rv, 0, Math.PI * 2); b.fillStyle = gr; b.fill();
    }
    // the cracks: two or three, from an edge of the rock towards its middle, one of them forking
    const vein = mk(), v = vein.getContext('2d'), ix0 = 2 + m, iy0 = 2 + m, iw = w - 4 - 2 * m, ih = h - 4 - 2 * m;
    v.save(); v.beginPath(); v.rect(ix0, iy0, iw, ih); v.clip(); v.lineCap = 'round'; v.lineJoin = 'round';
    const paths = [], crack = (x, y, ang, len, steps) => { const p = [[x, y]]; for (let k = 0; k < steps; k++) { ang += (rnd() - .5) * 1.1; x += Math.cos(ang) * len / steps; y += Math.sin(ang) * len / steps; p.push([x, y]); } paths.push(p); return p; };
    const nc = 1 + (rnd() < .6 ? 1 : 0);
    for (let i = 0; i < nc; i++) {
      const side = (rnd() * 4) | 0, u = .2 + rnd() * .6;
      const sx = side === 0 ? ix0 + iw * u : side === 1 ? ix0 + iw : side === 2 ? ix0 + iw * u : ix0, sy = side === 0 ? iy0 : side === 1 ? iy0 + ih * u : side === 2 ? iy0 + ih : iy0 + ih * u;
      const ang = Math.atan2(iy0 + ih / 2 - sy, ix0 + iw / 2 - sx) + (rnd() - .5) * .6, p = crack(sx, sy, ang, Math.min(iw, ih) * (.55 + rnd() * .35), 5);
      if (i === 0) { const f = p[2 + (rnd() * 2 | 0)]; crack(f[0], f[1], ang + (rnd() < .5 ? -1 : 1) * (.7 + rnd() * .5), Math.min(iw, ih) * .3, 3); }
    }
    const stroke = (lw, col, blur) => { v.lineWidth = lw; v.strokeStyle = col; v.shadowBlur = blur; v.shadowColor = 'rgba(255,90,10,.95)'; for (const p of paths) { v.beginPath(); p.forEach(([a, c2], k) => v[k ? 'lineTo' : 'moveTo'](a, c2)); v.stroke(); } };
    stroke(Math.max(2, w * .03), 'rgba(255,110,25,.85)', w * .08); stroke(Math.max(1, w * .011), 'rgba(255,225,160,.95)', 0);
    v.restore();
    t = { base, vein }; rockCache.set(key, t); return t;
  }
  // 05.12 the broken rock: its picture cut into nine jagged shards that fly out, spin, fall and fade, over the board
  const shards = []; let shardT = 0;
  function rockBreak(x, r) {
    const g = L.g, [px, py] = cellXY(x, r), t = rockTile(g.cw, g.ch, x * 13 + r * 7 + 1), w = t.base.width, h = t.base.height, k = g.cw / w;
    const whole = document.createElement('canvas'); whole.width = w; whole.height = h; const q = whole.getContext('2d');
    q.drawImage(t.base, 0, 0); q.globalCompositeOperation = 'lighter'; q.drawImage(t.vein, 0, 0); q.drawImage(t.vein, 0, 0);
    const N = 3, P = [];
    for (let j = 0; j <= N; j++) { P[j] = []; for (let i = 0; i <= N; i++) P[j][i] = [i / N * w + (i > 0 && i < N ? (Math.random() - .5) * w / N * .7 : 0), j / N * h + (j > 0 && j < N ? (Math.random() - .5) * h / N * .7 : 0)]; }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const poly = [P[j][i], P[j][i + 1], P[j + 1][i + 1], P[j + 1][i]], cx = poly.reduce((a, p) => a + p[0], 0) / 4, cy = poly.reduce((a, p) => a + p[1], 0) / 4;
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const z = cv.getContext('2d');
      z.beginPath(); poly.forEach(([a, b], n) => z[n ? 'lineTo' : 'moveTo'](a, b)); z.closePath(); z.save(); z.clip(); z.drawImage(whole, 0, 0); z.restore();
      z.lineWidth = Math.max(1, w * .012); z.strokeStyle = 'rgba(255,170,80,.9)'; z.stroke();
      const dx = (cx - w / 2) / w, dy = (cy - h / 2) / h;
      shards.push({ cv, cx, cy, k, x: px - g.cw / 2 + cx * k, y: py - g.ch / 2 + cy * k, vx: dx * 1300 + (Math.random() - .5) * 250, vy: dy * 700 - 380 - Math.random() * 420, vr: (Math.random() - .5) * 12, rot: 0, age: 0, life: .75 + Math.random() * .3 });
    }
  }
  function drawShards() {
    const dt = Math.min(.05, Math.max(0, T - shardT)); shardT = T; if (!shards.length) return;
    for (let i = shards.length - 1; i >= 0; i--) {
      const p = shards[i]; p.age += dt; if (p.age >= p.life) { shards.splice(i, 1); continue; }
      p.vy += 2200 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
      const sc = p.k * (1 - .35 * p.age / p.life);
      c.save(); c.globalAlpha = Math.min(1, (p.life - p.age) / .3); c.translate(p.x, p.y); c.rotate(p.rot); c.scale(sc, sc); c.drawImage(p.cv, -p.cx, -p.cy); c.restore();
    }
  }
  function drawBoard() {
    const g = L.g, cs = L.cs;
    drawPanel();
    boardLight();
    drawBed();
    // Copper Mountain: the rows a reel has not carved yet are still rock
    // 05.12 (Lidor: "make a frame or something pretty for the brown squares that need breaking"): each one is a chiselled copper-ore
    // block in a copper rim with four rivets, its cracks glowing. The next one a reel will carve glows hotter from below
    if (st.kind === 'mountain') for (let x = 0; x < REELS; x++) for (let r = rows[x]; r < viewRows; r++) {
      const hit = scene.rockHit && scene.rockHit.x === x && scene.rockHit.r === r ? scene.rockHit.k : 0, jit = hit && !api.reduced ? hit * g.cw * .03 : 0;
      const [px, py] = cellXY(x, r), t = rockTile(g.cw, g.ch, x * 13 + r * 7 + 1), x0 = px - g.cw / 2 + (Math.random() - .5) * jit, y0 = py - g.ch / 2 + (Math.random() - .5) * jit, next = r === rows[x];
      c.drawImage(t.base, x0, y0, g.cw, g.ch);
      c.save(); c.globalCompositeOperation = 'lighter';
      c.globalAlpha = Math.max(0, Math.min(1, hit ? 1 : (next ? .75 : .32) + (api.reduced ? 0 : (next ? .25 : .12) * Math.sin(T * (next ? 4 : 1.6) + x * 1.7 + r))));
      c.drawImage(t.vein, x0, y0, g.cw, g.ch);
      if (hit) { c.drawImage(t.vein, x0, y0, g.cw, g.ch); c.globalAlpha = hit * .55; c.fillStyle = '#ff9a3c'; c.fillRect(x0 + 3, y0 + 3, g.cw - 6, g.ch - 6); }
      if (next) { const hg = c.createLinearGradient(0, y0 + g.ch, 0, y0 + g.ch * .45); hg.addColorStop(0, 'rgba(255,110,30,' + (.32 + (api.reduced ? 0 : .12 * Math.sin(T * 4 + x))).toFixed(3) + ')'); hg.addColorStop(1, 'rgba(255,110,30,0)'); c.fillStyle = hg; c.fillRect(x0 + 3, y0 + g.ch * .45, g.cw - 6, g.ch * .55 - 3); }
      c.restore();
    }
    // the Reforge's molten beam up its reel
    if (scene.reforge && scene.reforge.a > .01) {
      const rf = scene.reforge, bx = g.ix + rf.x * g.cw, gr = c.createLinearGradient(bx - g.cw * .3, 0, bx + g.cw * 1.3, 0);
      gr.addColorStop(0, 'rgba(255,120,30,0)'); gr.addColorStop(.5, 'rgba(255,170,70,' + (.55 * rf.a).toFixed(3) + ')'); gr.addColorStop(1, 'rgba(255,120,30,0)');
      c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = gr; c.fillRect(bx - g.cw * .3, g.iy, g.cw * 1.6, g.ih); c.restore();
    }
    // the Sampo Grinds: the spots' multipliers glow under the symbols
    if (st.spots) for (let x = 0; x < REELS; x++) for (let r = 0; r < st.spots[x].length; r++) if (st.spots[x][r]) {
      const [px, py] = cellXY(x, r), m = st.spots[x][r];
      R.draw(c, 'fx-molten', px, py, cs * (.7 + Math.log2(m) * .06), { alpha: .14 + .05 * Math.sin(T * 4 + x + r), add: true });
    }
    c.save(); c.beginPath(); c.rect(g.ix, g.iy, g.iw, g.ih); c.clip();
    const full = model.map((col, x) => col.length > 0 && col.every(t => t === 'W') && cells[x].every((cl, r) => Math.abs(cl.y - r) < .05 && cl.a > .9));
    for (let x = 0; x < REELS; x++) if (full[x] && R.img('wild-reel')) {
      // a reel that is all wild hangs the WILD banner over its whole height (it unrolls from the top when the pour makes it)
      const im = R.img('wild-reel'), p = scene.banner[x] ?? 1, top = g.iy + (viewRows - rows[x]) * g.ch, rh = rows[x] * g.ch, bw = Math.min(g.cw * .98, rh * im.width / im.height * 1.15);
      const hl = cells[x].some(cl => cl.hl > .01);
      if (hl) R.draw(c, 'fx-flash', g.ix + (x + .5) * g.cw, top + rh / 2, g.cw * 1.8, { alpha: .45 + .2 * Math.sin(T * 10), add: true });
      c.save(); c.beginPath(); c.rect(g.ix + x * g.cw, top - 4, g.cw, rh * p + 4); c.clip();
      // a reel taller than 4 rows (Copper Mountain) hangs two banners one over the other: one banner stretched over 8 rows smeared (Lidor, 30.11)
      const nb = rows[x] > 4 ? 2 : 1, seg = (rh - 4) / nb;
      for (let i = 0; i < nb; i++) c.drawImage(im, g.ix + (x + .5) * g.cw - bw / 2, top + 2 + i * seg, bw, seg);
      c.restore();
    }
    // 07.12 (Lidor: the WILD banner in the base game too, he chose "a banner on every pour"): a pour that does not fill its whole reel
    // hangs a smaller banner over the cells it made wild, from the pour down. It holds while those cells stay wild and in place
    const span = [];
    for (let x = 0; x < REELS; x++) {
      const pp = scene.pour[x]; if (!pp || full[x] || !R.img('wild-reel')) continue;
      let ok = true; for (let r = pp.lo; r <= pp.top; r++) { const cl = cells[x][r]; if (model[x][r] !== 'W' || !cl || Math.abs(cl.y - r) > .05 || cl.a < .9) ok = false; }
      if (!ok) { if ((scene.banner[x] ?? 1) >= 1) delete scene.pour[x]; continue; }
      const im = R.img('wild-reel'), p = scene.banner[x] ?? 1, top = g.iy + (viewRows - 1 - pp.top) * g.ch, rh = (pp.top - pp.lo + 1) * g.ch, bw = Math.min(g.cw * .98, rh * im.width / im.height * 1.15);
      if (cells[x].some(cl => cl.hl > .01)) R.draw(c, 'fx-flash', g.ix + (x + .5) * g.cw, top + rh / 2, g.cw * 1.5, { alpha: .45 + .2 * Math.sin(T * 10), add: true });
      c.save(); c.beginPath(); c.rect(g.ix + x * g.cw, top - 4, g.cw, rh * p + 4); c.clip();
      c.drawImage(im, g.ix + (x + .5) * g.cw - bw / 2, top + 2, bw, rh - 4);
      c.restore();
      if (p >= 1) span[x] = pp;
    }
    const late = [];
    const anyHl = cells.some(col => col.some(cl => cl.hl > .01));   // a win: the winners shine, the rest of the board steps back (standard 5.1)
    scene.leaving = (scene.leaving || []).filter(t => t.y > -1.3 && t.a > .01);
    const each = [];
    for (const t of scene.leaving) each.push([t.lx, t]);
    for (let x = 0; x < REELS; x++) for (const t of cells[x]) each.push([x, t]);
    for (const [x, t] of each) {
      if (full[x] && R.img('wild-reel') && (scene.banner[x] ?? 1) >= 1 && cells[x].includes(t)) continue;
      if (span[x] && cells[x].includes(t)) { const r = cells[x].indexOf(t); if (r >= span[x].lo && r <= span[x].top) continue; }
      if (!t.t || t.a <= .01) continue;
      if (T > (t.pT ?? -1)) { t.vy = t.pT == null ? 0 : (t.y - t.py) / (T - t.pT); t.py = t.y; t.pT = T; }
      const moving = !api.reduced && Math.abs(t.vy || 0) > 2, st = moving ? Math.min(.22, Math.abs(t.vy) * .0038) : 0;
      const [px, py] = cellXY(x, t.y + (t.hop ? t.hb * Math.sin(Math.PI * t.hop) : 0)), breathe = 0;   // 29.11 (Lidor): no bob at rest: it looked like floating, and it started with a jump after every round
      const tier = TIER[symOf(t.t) || t.t[0]] || .92, rich = Math.max(0, (tier - .84) / .14);   // 0 for the rune stones, 1 for the Sampo lid
      if (t.hl > .01) R.draw(c, 'fx-flash', px, py, cs * (1.25 + rich * .8), { alpha: t.hl * (.4 + rich * .3 + (.2 + rich * .15) * Math.sin(T * 12)), add: true });
      const k = t.k * (t.hl > .01 ? 1 + (.03 + rich * .07) * Math.sin(T * 14) : 1);
      const opts = { hot: t.hl > .01, dim: anyHl && t.hl <= .01, alpha: t.a * (anyHl && t.hl <= .01 ? .42 : 1), rot: t.rot, anim: t.hl > .01 || t.t === 'S' || t.t === 'Z' || (!anyHl && playing(t.t)), fade: t.hl > .01 || !anyHl };
      // a symbol whose clip is playing and that sits still in its cell is drawn after the board's clip, so a lid or a wing that rises
      // above the top row is not cut by the board's edge (Lidor 01.12: the Sampo lid)
      if (opts.anim && (t.hl > .01 || !busy) && t.y > -.01 && t.y < viewRows - .99 && Math.abs(t.y - Math.round(t.y)) < .01 && playing(t.t))   /* only a winner or a symbol at rest: one leaving the board when a spin starts stays under the board's edge (Lidor 01.12: three knots floated above the board) */ { late.push([t.t, px, py + breathe, cs * .9 * k, opts]); continue; }
      if (!st && !t.sq && !t.heat) { drawToken(t.t, px, py + breathe, cs * .9 * k, opts); continue; }
      // the smear: two faint copies trail behind a fast symbol
      if (st > .07) for (let i = 2; i >= 1; i--) { const [, gy] = cellXY(x, t.y - t.vy * .011 * i); drawToken(t.t, px, gy, cs * .9 * k, { alpha: opts.alpha * (st / .22) * (.3 / i), dim: true }); }
      c.save();
      const foot = py + cs * .42, sx = (1 - st * .42) * (1 + .17 * t.sq), sy = (1 + st) * (1 - .21 * t.sq);
      c.translate(px, t.sq ? foot : py); c.scale(sx, sy); c.translate(-px, -(t.sq ? foot : py));
      drawToken(t.t, px, py + breathe, cs * .9 * k, Object.assign(opts, { heat: t.heat }));
      c.restore();
    }
    // 05.12 the spinning row (spinIn, pat 'spin'): a strip of symbols running sideways, smeared while it is fast, over a warm band
    if (scene.spinRow) {
      const s = scene.spinRow, b = Math.floor(s.off), f = s.off - b, [x0, py] = cellXY(0, s.r);
      if (T > (s.pT ?? -1)) { s.v = s.pT == null ? 0 : (s.off - s.po) / Math.max(1e-3, T - s.pT); s.po = s.off; s.pT = T; }
      const v = Math.abs(s.v || 0), sm = api.reduced ? 0 : Math.min(.45, v * .02);
      c.save(); c.globalCompositeOperation = 'lighter'; c.fillStyle = 'rgba(255,130,40,' + (.06 + sm * .3).toFixed(3) + ')'; c.fillRect(g.ix, py - g.ch / 2, g.iw, g.ch); c.restore();
      for (let k = 0; k <= REELS; k++) {
        const t = s.seq[b + k]; if (!t) continue;
        const px = x0 + (k - f) * g.cw;
        if (sm > .05) for (let i = 2; i >= 1; i--) drawToken(t, px + i * g.cw * sm * .5, py, cs * .9, { alpha: .28 / i, dim: true });
        drawToken(t, px, py, cs * .9, { dim: sm > .2 });
      }
    }
    c.restore();
    for (const a of late) drawToken(...a);
    if (st.spots) for (let x = 0; x < REELS; x++) for (let r = 0; r < st.spots[x].length; r++) if (st.spots[x][r]) {
      const [px, py] = cellXY(x, r);
      R.number(c, 'x' + st.spots[x][r], px + g.cw * .28, py - g.ch * .32, cs * .3);
    }
  }
  function drawSmith() {
    const k = L.smith; if (!k.h) return;
    // 02.12 stage 4: his clips (smith and anvil in one picture, feet on k), or their sharp first frame while a clip is not loaded;
    // without video at all, the drawn statue with the anvil beside it. A move whose clip is not loaded yet is a drawn pose (below)
    const meta = window.AH_VID && AH_VID.chars && AH_VID.chars.smith, vi = meta && ((smith && smith.ready && smith.image()) || R.img('smith-hd') || R.img('smith-still'));
    const im = vi || R.img('smith-v2'), an = vi ? null : R.img('anvil'); if (!im) return;
    const sc = vi ? k.h / meta.fig : 0, h = vi ? meta.h * sc : k.h, w = vi ? meta.w * sc : k.h * im.width / im.height;
    const ox = vi ? -meta.ax * sc : -w / 2, oy = vi ? -meta.ay * sc : -h;
    const ease = q => q < .5 ? 2 * q * q : 1 - Math.pow(-2 * q + 2, 2) / 2, bump = (q, a, b) => q <= a || q >= b ? 0 : Math.sin(Math.PI * (q - a) / (b - a));
    let p = pose.kind ? (performance.now() - pose.t0) / pose.dur : 1; if (p >= 1) { pose.kind = null; p = 1; }
    // at rest he breathes (not while a clip plays: it moves by itself); every pose is a squash and stretch from his feet, with a lean
    const br = smith && smith.ready ? 0 : Math.sin(T * 1.9), fh = k.h;
    let sy = 1 + br * .006, sx = 1 - br * .003, rot = 0, dy = 0, glow = 0;
    if (pose.kind === 'smith-strike' || pose.kind === 'smith-big' || pose.kind === 'smith-bonus') {
      const up = p < .45 ? ease(p / .45) : Math.max(0, 1 - (p - .45) / .08);      // wind up, then the slam
      const hit = p >= .45 && p < .75 ? 1 - (p - .45) / .3 : 0;
      sy += up * .05 - hit * .07; sx -= up * .02 - hit * .05; rot = -up * .05 + hit * .035; dy = -up * fh * .015;
      glow = hit;
      if (p >= .45 && !pose.hit) { pose.hit = true; const ax = vi ? k.x : k.x - w * .12, ay = k.y - fh * (vi ? .3 : .25);   /* the new smith: his anvil right in front of him */ for (let q = 0; q < (pose.kind === 'smith-strike' ? 12 : 22); q++) R.spawn({ img: 'fx-spark', x: ax, y: ay, vx: (Math.random() - .5) * 700, vy: -250 - Math.random() * 600, g: 1400, w: L.cs * (.12 + Math.random() * .14), life: .7, fade: .4, add: true, layer: 2 }); scene.shake = Math.max(scene.shake, pose.kind === 'smith-strike' ? 6 : 12); }
    } else if (pose.kind === 'smith-cheer' || pose.kind === 'smith-intro') {
      const j = bump(p, .1, .7);
      sy += j * .05 - bump(p, 0, .12) * .04 + bump(p, .7, .85) * -.03; sx -= j * .02; dy = -j * fh * .05; rot = Math.sin(p * Math.PI * 3) * .015;
    } else if (pose.kind === 'smith-upset') {
      const d = bump(p, 0, 1); sy -= d * .04; sx += d * .015; rot = d * .03; dy = d * fh * .01;
    } else if (pose.kind === 'smith-tense') {
      const d = bump(p, 0, 1); rot = d * .04; sx += d * .01; dy = d * fh * .005;
    }
    const old = vi && smith && smith.oldImageFade && smith.oldImageFade();
    c.save();
    const g = L.g; c.beginPath(); c.rect(0, 0, W, H); c.rect(g.ix - 1, g.iy - 1, g.iw + 2, g.ih + 2); c.clip('evenodd');   // the board's window is see-through: he never shows inside it
    c.translate(k.x, k.y + dy); c.rotate(rot); c.scale(sx, sy);
    if (old) { c.globalAlpha = old.a; c.drawImage(old.img, ox, oy, w, h); c.globalAlpha = 1; }
    c.drawImage(im, ox, oy, w, h);
    c.restore();
    // no video: his anvil stands in front of him (the statue has none of its own); it glows when the hammer lands
    if (an) {
      const ah = h * .27, aw = ah * an.width / an.height, ax = k.x - w * .12, ay = k.y;
      c.drawImage(an, ax - aw / 2, ay - ah, aw, ah);
      const fl = .25 + .1 * Math.sin(T * 3.1) + glow * .9;
      R.draw(c, 'fx-flash', ax + aw * .05, ay - ah * .86, aw * (.5 + glow * .6), { alpha: Math.min(1, fl), add: true });
    }
  }
  /* ---------- 04.12 the smith, beside the board, in REAL motion (Lidor: the code-moved poses were "pathetic"): three Kling clips of
     the painted smith with his anvil (tools/build-video.mjs 'hero'), keyed to alpha. He breathes in a loop at rest, strikes the anvil
     on the hammer feature, roars and pumps the hammer on wins. Until a clip is loaded he is its sharp first frame (hero-hd).
     07.12 (Lidor: "why is the smith not here?", chose "in every bonus"): he stays in the bonuses too; their gauge moved ---------- */
  function drawHero() {
    const k = L.hero, m = VH(); if (!k || !m) return;
    hero.slide += (0 - hero.slide) * .08;
    if (hero.slide > .98) return;
    const vi = (smith && smith.ready && smith.image()) || R.img('hero-hd'); if (!vi) return;
    // the bet bar's buttons reach past the board (more on a taller screen): where they would cover his anvil, he stands on the snow
    // right above them (measured from the page once a second: the bar is HTML)
    // 05.12 (Lidor: "he is in the air, he must stand on the ground"): he keeps his feet at the screen's bottom and steps to the right
    // of the buttons instead; up to a fifth of him may leave the screen's right edge, then he shrinks a little (to 82%), and only
    // a screen too narrow for that still lifts him over the buttons
    if (!k.behind && !k.fixed && !k.under && T - (hero.mT || -9) > 1) {   // 06.12 behind the board (L.hdr) the bar is far below him
      hero.mT = T; hero.barTop = null; hero.barR = null; const p = document.querySelector('.lzb-body');
      if (p) { let top = 1e9, right = -1; for (const el of p.querySelectorAll('*')) { const r = el.getBoundingClientRect(); if (r.width && r.height && r.right > k.x) { if (r.top < top) top = r.top; if (r.right > right) right = r.right; } } if (top < 1e9) { hero.barTop = top; hero.barR = right; } }
    }
    // 05.12 (Lidor: "keep the dwarf, but so it does not show"): his painted build is short (big head, short legs). He is drawn a
    // little bigger, a little taller than wide (HERO_SY), and sunk so his boots leave the screen's bottom: the eye reads a big
    // man cut by the frame, not a short one standing on it. 06.12 the northern hero is tall in his own drawing (HERO_SY 1)
    let sc = k.h / m.fig * HERO_BIG, left = k.x, fy = k.fy;
    // 06.12 his hammer head reaches his frame's right edge: the screen's edge never cuts it (he shrinks a little instead)
    sc = Math.min(sc, (W * .996 - left) / m.w);
    if (k.behind || k.fixed || k.under) hero.barR = null;
    if (hero.barR != null) {
      const want = hero.barR + W * .006, fit = s => want + m.w * s - W <= 0;
      if (fit(sc)) left = want;
      else { const s2 = (W * .996 - want) / m.w; if (s2 >= sc * .82) { sc = s2; left = want; } else fy = Math.min(k.fy, hero.barTop - 4); }
    }
    const fx = left + m.ax * sc + hero.slide * (W - left), sy = sc * HERO_SY;
    fy += m.fig * sy * HERO_SINK;
    hero.fx = fx; hero.fy = fy; hero.h = m.fig * sy; hero.hx = m.fig * sc;
    c.save(); c.globalAlpha = 1 - hero.slide;
    if (k.clip) { c.beginPath(); c.rect(0, 0, W, k.clip); c.clip(); }   // 06.12 behind the board: nothing of him below its top
    const old = smith && smith.oldImageFade && smith.oldImageFade();
    if (old) { c.globalAlpha = (1 - hero.slide) * old.a; c.drawImage(old.img, fx - m.ax * sc, fy - m.ay * sy, m.w * sc, m.h * sy); c.globalAlpha = 1 - hero.slide; }
    const dw = m.w * sc, dh = m.h * sy, x0 = fx - m.ax * sc, y0 = fy - m.ay * sy;
    // the anvil's glowing ingot, where the forge light on him comes from (HIT: on the anvil, from his feet)
    const lit = heroLight(vi, dw, dh, (fx + HIT[0] * hero.hx - x0) / dw, (fy + HIT[1] * hero.h - y0) / dh);
    c.drawImage(lit || vi, x0, y0, dw, dh);
    c.restore();
  }
  // 05.12 (Lidor: "light from the world, free"): the painted smith was lit evenly, brighter and warmer than the soft night around
  // him, so he looked pasted on. Now the world lights him, inside his own outline only (every layer is masked by his picture):
  //   night    a cool shade, deeper on his side away from the fire and towards his boots (multiply)
  //   forge    a warm pool from the anvil's hot ingot, flickering, flaring on every strike (screen)
  //   rims     a thin cold edge from the aurora behind him on his top and right, and a warm edge on the anvil side (screen)
  const HL = {};
  function hlCanvas(k, w, h) {
    let o = HL[k]; if (!o) { const cv2 = document.createElement('canvas'); o = HL[k] = { cv: cv2, g: cv2.getContext('2d') }; }
    if (o.cv.width !== w || o.cv.height !== h) { o.cv.width = w; o.cv.height = h; }
    o.g.setTransform(1, 0, 0, 1, 0, 0); o.g.globalAlpha = 1; o.g.globalCompositeOperation = 'source-over'; o.g.clearRect(0, 0, w, h);
    return o;
  }
  function heroLight(vi, dw, dh, ax, ay) {
    if (!vi || !dw || !dh) return null;
    const s = Math.min(DPR, 1400 / Math.max(dw, dh)), w = Math.max(2, Math.round(dw * s)), h = Math.max(2, Math.round(dh * s));
    const A = hlCanvas('a', w, h), B = hlCanvas('b', w, h), a = A.g, b = B.g;
    const fire = Math.min(1.4, scene.fire || 0), fl = .85 + .1 * Math.sin(T * 5.3) + .05 * Math.sin(T * 13.1);
    const mask = () => { b.globalCompositeOperation = 'destination-in'; b.globalAlpha = 1; b.drawImage(vi, 0, 0, w, h); b.globalCompositeOperation = 'source-over'; };
    a.drawImage(vi, 0, 0, w, h);
    // night: white (no change) on the fire's side, a cool blue-grey away from it and down towards his boots
    let g = b.createLinearGradient(ax * w, 0, w, 0); g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#7f8ab2'); b.fillStyle = g; b.fillRect(0, 0, w, h);
    g = b.createLinearGradient(0, h * .55, 0, h); g.addColorStop(0, 'rgba(70,80,120,0)'); g.addColorStop(1, 'rgba(70,80,120,.55)'); b.fillStyle = g; b.fillRect(0, 0, w, h);
    mask(); a.globalCompositeOperation = 'multiply'; a.globalAlpha = .85; a.drawImage(B.cv, 0, 0);
    // forge: a warm pool from the ingot, reaching up his arm and chest; it swells on every strike
    b.clearRect(0, 0, w, h);
    const warm = Math.min(1, .22 * fl + .5 * fire), r0 = h * (.45 + .2 * Math.min(1, fire));
    g = b.createRadialGradient(ax * w, ay * h, 0, ax * w, ay * h, r0); g.addColorStop(0, 'rgba(255,150,60,1)'); g.addColorStop(.45, 'rgba(255,110,40,.45)'); g.addColorStop(1, 'rgba(255,100,40,0)');
    b.fillStyle = g; b.fillRect(0, 0, w, h);
    mask(); a.globalCompositeOperation = 'screen'; a.globalAlpha = warm; a.drawImage(B.cv, 0, 0);
    // rims: his outline in a colour, minus itself shifted towards the light's opposite side, leaves a thin edge facing the light
    const o = Math.max(1.2, h * .0045), mix = .5 + .5 * Math.sin(T * .21);
    const rim = (col, dx, dy, alpha) => {
      b.clearRect(0, 0, w, h); b.globalCompositeOperation = 'source-over'; b.drawImage(vi, 0, 0, w, h);
      b.globalCompositeOperation = 'source-in'; b.fillStyle = col; b.fillRect(0, 0, w, h);
      b.globalCompositeOperation = 'destination-out'; b.drawImage(vi, dx, dy, w, h); b.globalCompositeOperation = 'source-over';
      a.globalCompositeOperation = 'screen'; a.globalAlpha = alpha; a.drawImage(B.cv, 0, 0);
    };
    rim(`rgb(${Math.round(90 + 110 * (1 - mix))},${Math.round(200 + 40 * mix)},${Math.round(210 + 45 * (1 - mix))})`, -o, o * .8, .55);
    rim('rgb(255,150,70)', o * .9, -o * .3, Math.min(1, .35 * fl + .6 * fire));
    a.globalCompositeOperation = 'source-over'; a.globalAlpha = 1;
    return A.cv;
  }
  // the hammer meets the anvil: a flash and sparks on top of the clip's own
  function heroHit(n) {
    if (!hero.h) return;
    const px = hero.fx + HIT[0] * (hero.hx || hero.h), py = hero.fy + HIT[1] * hero.h, big = n !== 'smith-strike';
    for (let i = 0; i < (big ? 18 : 12); i++) R.spawn({ img: 'fx-spark', x: px, y: py, vx: (Math.random() - .6) * 800, vy: -200 - Math.random() * 600, g: 1400, w: L.cs * (.1 + Math.random() * .12), life: .75, fade: .4, add: true, layer: 2 });
    R.spawn({ img: 'fx-flash', x: px, y: py, w: L.cs * 1.4, s: .4, vs: 2, life: .35, fade: .3, add: true, layer: 2 });
  }
  function drawEagle() {
    const e = scene.eagle; if (!e) return;
    const meta = window.AH_VID && AH_VID.chars && AH_VID.chars.eagle, vi = meta && eagleA && eagleA.ready && eagleA.image();
    if (vi) { const sc = e.h * .85 / meta.fig; c.save(); c.globalAlpha = e.a; c.translate(e.x, e.y); c.rotate(e.rot || 0); if (e.flip) c.scale(-1, 1); c.drawImage(vi, -meta.ax * sc, -meta.ay * sc, meta.w * sc, meta.h * sc); c.restore(); return; }
    const im = R.img('eagle-v2'); if (!im) return;   // 02.12: the new eagle, its wings beating while it flies (until its clip plays)
    const w = e.h * 1.5, flap = 1 + Math.sin(T * 16) * .1, h = w * im.height / im.width * flap;
    c.save(); c.globalAlpha = e.a; c.translate(e.x, e.y); c.rotate(e.rot || 0); if (e.flip) c.scale(-1, 1);
    c.drawImage(im, -w / 2, -h / 2, w, h);
    c.restore();
  }
  // the wooden plank in nine pieces: the gold corners keep their shape, only the middle stretches
  function plank9(x, y, w, h) {
    if (true) { c.save(); c.beginPath(); c.roundRect(x, y, w, h, h * .3); c.fillStyle = 'rgba(9,14,28,.9)'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#a8763f'; c.stroke(); c.restore(); return; }   // 02.12 the northern lights art
    const im = R.img('plank'); if (!im) return;
    const iw = im.width, ih = im.height, sl = iw * .09, st2 = ih * .28, dt = h * .28, dl = Math.min(w * .3, dt * sl / st2);
    const sx = [0, sl, iw - sl, iw], sy = [0, st2, ih - st2, ih], dx = [x, x + dl, x + w - dl, x + w], dy = [y, y + dt, y + h - dt, y + h];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) c.drawImage(im, sx[i], sy[j], sx[i + 1] - sx[i], sy[j + 1] - sy[j], dx[i], dy[j], dx[i + 1] - dx[i], dy[j + 1] - dy[j]);
  }
  // the phone's bellows: the tube stands on the left, so the total moves to the free space on its right
  // 05.12 (Lidor, a phone screenshot: "everything is messy"): in the bellows on the phone one tidy band over the frame: the tube
  // on the left, and the spins with the total under them, stacked in the middle of the space right of its ladder
  const phoneHud = () => {
    const tb = tubeBox(), x0 = tb.ix + tb.isz * .75, x1 = Math.min(W * .965, L.side.xr || W), x = (x0 + x1) / 2, sh = L.spins.h, th = L.total.h, d = (sh * .8 + th * .95 + H * .02) / 2;
    return { x, sy: tb.my - d + (th - sh) * .2, ty: tb.my + d + (th - sh) * .2 };
  };
  const bellRow = () => st.kind === 'bellows' && L.side && L.side.row;
  const spinsAt = () => { if (bellRow()) { const p = phoneHud(); return { x: p.x, y: p.sy, h: L.spins.h }; } return bcol() ? bcol().spins : L.spins; };
  const totalAt = () => {
    if (bellRow()) { const p = phoneHud(); return { x: p.x, y: p.ty, h: L.total.h }; }
    if (bcol()) return bcol().total;
    return L.totalBase && !st.kind ? L.totalBase : L.total;
  };
  function drawTotal() {
    if (!scene.totalShow || !scene.total) return;
    const k = totalAt(), txt = money(scene.total), h = k.h * scene.totalPop, w = Math.max(R.textWidth(txt, h) + h * 1.4, h * 5);
    plank9(k.x - w / 2, k.y - h * .85, w, h * 1.7);
    // the ingot glows hotter as the total grows (fix 20: the sum rides on the hero)
    const x = roundCtx ? scene.total / Math.max(1, roundCtx.amount) : 0, heat = Math.min(1, Math.log10(1 + x) / 2.5);
    R.draw(c, 'fx-flash', k.x, k.y, w * (.9 + heat * .6), { alpha: .15 + heat * .35, add: true });
    R.number(c, txt, k.x, k.y, h);
  }
  // PRESS TO CONTINUE cut into the gold plate: the words' own shape filled dark brown (made once)
  let pressEg = null;
  function pressCut(im) {
    if (pressEg && pressEg.src === im) return pressEg.cv;
    const cv = document.createElement('canvas'); cv.width = im.width; cv.height = im.height;
    const x = cv.getContext('2d'); x.drawImage(im, 0, 0); x.globalCompositeOperation = 'source-in'; x.fillStyle = '#2b1405'; x.fillRect(0, 0, cv.width, cv.height);
    pressEg = { src: im, cv }; return cv;
  }
  function drawSpins() {
    if (!scene.spins) return;
    const k = spinsAt(), t = scene.spinNow + '/' + scene.spins;
    let h = k.h, w = R.textWidth(t, h) + h * 2.6;
    if (k.x < L.g.ox) { const room = 2 * Math.min(k.x, frameOut().l - k.x) - 8; if (w > room && room > 20) { h *= room / w; w = room; } }   // 05.12: in the left column, clear of the iron frame
    plank9(k.x - w / 2, k.y - h * .8, w, h * 1.6);
    R.draw(c, 's-S', k.x - w / 2 + h * .9, k.y, h * 1.2);
    R.number(c, t, k.x + h * .5, k.y, h);
  }
  // the iron frame's outer edge on the screen (its ice corners and Sampo emblem reach past the board; measured on world-frame)
  const frameOut = () => { const g = L.g, p = L.cs * .09, x = g.ix - p + 2, y = g.iy - p + 2, w = g.iw + p * 2 - 4, h = g.ih + p * 2 - 4; return { l: x - w * .065, r: x + w * .065 + w, t: y - w * .08, b: y + h + w * .06 }; };
  // 05.12 (Lidor, a phone screenshot: the gauge was an empty box and its symbols sat on the frame; "also in the wide and square"):
  // the carved tube on every screen, never over the iron frame. Beside the board: in the column right of the frame, its ladder
  // between them (or past the tube). The phone: on the left between the spins and the frame, its ladder on its right
  function tubeBox() {
    const s = L.side, mt = A.meter || [288, 900], ar = mt[0] / mt[1], f = frameOut(), n = HEAT.length;
    let mh, mw, mx, my, ix, isz;
    if (s.row) {
      const top = Math.max(10, H * .02), bot = f.t - 4;   // 05.12: the whole band over the frame (the spins moved beside the tube)
      mh = Math.max(60, Math.min(bot - top, H * .42)); mw = mh * ar; isz = mh * .585 / n * .9;
      const need = mw + isz * 1.3; if (need > W * .45) { const q = W * .45 / need; mh *= q; mw *= q; isz *= q; }
      mx = W * .035 + mw / 2; my = bot - mh / 2; ix = mx + mw / 2 + isz * .65;
    } else if (s.left) {   // 07.12 the left column, under the logo, the spins and the win: the tube and its ladder side by side
      const col = Math.max(1, s.x1 - s.x0);
      mh = Math.max(40, Math.min(s.y1 - s.y0, H * .62)); mw = mh * ar; isz = Math.min(mw * .5, mh * .585 / n * .9);
      const need = mw + isz * 1.4; if (need > col) { const q = col / need; mh *= q; mw *= q; isz *= q; }
      const gx = (s.x0 + s.x1) / 2 - (mw + isz * 1.4) / 2;
      mx = gx + mw / 2; my = (s.y0 + s.y1) / 2; ix = gx + mw + isz * .8;
    } else {
      const L0 = f.r + 6, R0 = W - 6, col = Math.max(1, R0 - L0);
      mh = Math.min(H * .8, s.w * 2.6 / ar); mw = mh * ar; isz = Math.min(mw * .5, mh * .585 / n * .9);
      const need = mw + isz * 1.3; if (need > col) { const q = col / need; mh *= q; mw *= q; isz *= q; }
      mx = Math.min(Math.max(s.x, L0 + isz * 1.3 + mw / 2), R0 - mw / 2); my = s.y;
      const gapL = mx - mw / 2 - L0, gapR = R0 - mx - mw / 2;
      ix = gapL >= isz * 1.1 || gapL >= gapR ? L0 + gapL / 2 : mx + mw / 2 + gapR / 2;
    }
    return { mh, mw, mx, my, ix, isz };
  }
  // the bonus' own gauge beside the board: the bellows' heat, or the rune song's multipliers
  function drawSide() {
    const s = L.side; if (!s || !st.kind) return;
    if (st.kind === 'bellows') {
      const next = st.lv < HEAT.length ? HEAT[st.lv] : HEAT[HEAT.length - 1], prev = st.lv ? HEAT[st.lv - 1] : 0, p = st.lv >= HEAT.length ? 1 : (st.heat - prev) / Math.max(1, next - prev);
      const mt = R.img('meter');
      if (mt) {                                                   // the carved tube: molten iron rises in its glass
        const { mh, mw, mx, my, ix, isz } = tubeBox();
        const gx = mx - mw / 2 + mw * .33, gw = mw * .38, gy = my - mh / 2 + mh * .19, gh = mh * .585, lv = Math.max(0, Math.min(1, (st.lv + p) / HEAT.length));
        const fy = gy + gh * (1 - lv);
        c.save(); c.beginPath(); c.roundRect(gx, gy, gw, gh, gw * .45); c.clip();
        c.fillStyle = '#c2360c'; c.fillRect(gx, fy, gw, gh * lv); c.globalAlpha = .9; c.fillStyle = '#ff8a2a'; c.fillRect(gx + gw * .2, fy, gw * .35, gh * lv); c.globalAlpha = 1;
        for (let q = 0; q < 3; q++) R.draw(c, 'fx-molten', gx + gw / 2, fy + gw * (.2 + q * .5) + Math.sin(T * 3 + q) * gw * .1, gw * 1.6, { alpha: .55, add: true, rot: T * (q % 2 ? .6 : -.5) });
        c.restore();
        R.draw(c, 'fx-flash', gx + gw / 2, fy, gw * 3 * scene.heatPop, { alpha: .45 + .2 * Math.sin(T * 8), add: true });
        c.drawImage(mt, mx - mw / 2, my - mh / 2, mw, mh);
        // the upgrade ladder beside the tube (tubeBox keeps it off the board's frame; Lidor 02.12 and 05.12)
        for (let k = 0; k < HEAT.length; k++) {
          const on = k < st.lv, [from, to] = UPGRADE[k], py = gy + gh * (1 - (k + 1) / HEAT.length) + gh * .04;
          if (isz < 12) break;
          R.draw(c, 's-' + (on ? to : from), ix, py, isz, { alpha: on ? 1 : .5 });
          if (on) R.draw(c, 'fx-flash', ix, py, isz * 1.4, { alpha: .35, add: true });
        }
        return;
      }
      const h = s.row ? s.w * .16 : Math.min(L.g.ih * .9, s.w * 4), w = s.row ? s.w : Math.max(14, s.w * .22);
      R.draw(c, 's-E', s.x, s.row ? s.y - h * .9 : s.y - h / 2 - s.w * .45, (s.row ? h * 1.4 : s.w * .8) * st.heatLvPop());
      c.globalAlpha = .85; c.fillStyle = '#1c110a'; c.fillRect(s.x - w / 2, s.y - h / 2, w, h); c.globalAlpha = 1;
      c.fillStyle = '#ff7a2a';
      if (s.row) c.fillRect(s.x - w / 2, s.y - h / 2, w * p, h); else c.fillRect(s.x - w / 2, s.y + h / 2 - h * p, w, h * p);
      R.draw(c, 'fx-flash', s.x, s.row ? s.y : s.y + h / 2 - h * p, w * 2.4, { alpha: .4 + .2 * Math.sin(T * 8), add: true });
      for (let k = 0; k < HEAT.length; k++) {
        const on = k < st.lv, [from, to] = UPGRADE[k];
        const px = s.row ? s.x - w / 2 + w * (k + .5) / 4 : s.x + w * 1.6, py = s.row ? s.y + h * 1.4 : s.y + h / 2 - h * (k + .5) / 4;
        R.draw(c, 's-' + (on ? to : from), px, py, (s.row ? w / 5 : s.w * .5), { alpha: on ? 1 : .55 });
      }
    } else if (st.kind === 'song' && st.song) {
      const list = [...REG].filter(x => st.song[x] > 1).sort((a, b) => st.song[b] - st.song[a]).slice(0, s.row ? 5 : 8);
      const n = Math.max(1, list.length), step = s.row ? s.w / 5 : s.left ? Math.min((s.y1 - s.y0) / Math.max(4, n), s.w * .7, H * .11) : Math.min(H * .82 / 8, s.w * .75);
      list.forEach((x, i) => {
        const px = s.row ? s.x - s.w / 2 + step * (i + .5) : s.x, py = s.row ? s.y : s.left ? (s.y0 + s.y1) / 2 - step * (n - 1) / 2 + step * i : s.y - step * (n - 1) / 2 + step * i, p = st.songPop[x] || 1;
        R.draw(c, 'fx-aurora', px, py, step * 1.1, { alpha: .25, add: true, rot: T * .3 + i });
        R.draw(c, 's-' + x, px - step * .18, py, step * .62 * p);
        R.number(c, 'x' + st.song[x], px + step * .22, py + step * .2, step * .3 * p);
      });
    }
  }
  function drawLabels() {
    for (const l of scene.labels) { if (l.a <= .01) continue; if (l.img) R.draw(c, l.img, l.x, l.y, l.w * l.s, { alpha: l.a }); else R.number(c, l.text, l.x, l.y, l.h * l.s, { alpha: l.a }); }
  }
  function drawFlyers() { for (const f of scene.flyers) R.draw(c, f.img, f.x, f.y, f.w * f.s, { rot: f.rot, alpha: f.a }); }
  function drawAurora() {
    const a = scene.aurora; if (!a || a.a <= .01) return;
    for (let k = 0; k < 3; k++) R.draw(c, 'fx-aurora', L.g.ix + L.g.iw * (.2 + k * .3), L.g.iy - L.g.ch * .2 + a.y * L.g.ih, L.g.iw * .7, { alpha: a.a * .8, add: true, rot: Math.sin(T + k) * .2 });
  }
  function drawTitle() {
    const t = scene.title; if (!t || t.a <= .01) return;
    const k = t.tier || 0, beat = t.live ? 1 + Math.sin(T * (5 + k)) * (.025 + k * .008) : 1, sway = t.live ? Math.sin(T * 2.3) * (.02 + k * .006) : 0;
    if (t.img && t.img.startsWith('w-')) {
      const im = R.img(t.img); if (!im) return;
      const ew = Math.min(L.title.w * 1.05, H * .6 * im.width / im.height) * t.s * beat, eh = ew * im.height / im.width, y = L.title.y + t.oy - H * .04;
      R.draw(c, 'fx-flash', L.title.x, y, ew * 1.7, { alpha: t.a * .45, add: true, rot: T * .25 });
      R.draw(c, 'fx-flash', L.title.x, y, ew * 1.3, { alpha: t.a * .35, add: true, rot: -T * .4 });
      if (k >= 2) R.draw(c, 'fx-aurora', L.title.x, y - eh * .1, ew * 1.5, { alpha: t.a * .5, add: true, rot: Math.sin(T) * .15 });
      R.draw(c, t.img, L.title.x, y, ew, { alpha: t.a, rot: sway * .5 });
      if (t.amount != null && t.amount > 0) {
        const nh = Math.min(eh * .3, H * .13) * (t.ns || 1);
        R.number(c, t.exact === false ? api.money(t.amount) : money(t.amount), L.title.x, y + eh * .5 + nh * .45, nh, { alpha: t.a });
      }
      return;
    }
    if (t.img) {
      if (t.live) R.draw(c, t.img, L.title.x, L.title.y + t.oy, L.title.w * t.s * beat * 1.04, { alpha: t.a * (.25 + .2 * Math.sin(T * 7)), rot: (t.rot || 0) + sway, add: true });
      R.draw(c, t.img, L.title.x, L.title.y + t.oy, L.title.w * t.s * beat, { alpha: t.a, rot: (t.rot || 0) + sway });
    }
    if (t.amount != null && t.amount > 0) {
      const nh = (L.land ? H * .15 : H * .085) * (t.ns || 1);
      R.number(c, t.exact === false ? api.money(t.amount) : money(t.amount), L.title.x, L.title.y + t.oy + L.title.w * .14 * Math.min(t.s, 1.1) + nh * .5, nh, { alpha: t.a });
    }
  }
  function drawLogo() {
    if (L.tiny) return;
    const lg = bcol() ? bcol().logo : L.logo; if (!lg) return;   // 07.12 no logo in the bonus column (the gauge takes its place)
    R.draw(c, 'logo', lg.x, lg.y, lg.w, { rot: Math.sin(T * .8) * .01 });
  }
  /* ---------- 02.12 the living screen (Lidor: 'theirs is not this boring', chose all six): the northern lights wave, snow
     falls in three layers in a gusting wind, smoke rises from the chimney, the forge crackles with sparks, stars twinkle and
     now and then one falls, the frozen lake glints. All in code, over the painted background, in the picture's own coordinates ---------- */
  const LIVE = {
    'bg-wide': { sky: .47, chim: [.036, .352], lake: [[.30, .585, .97, .69], [.30, .69, .74, .77]] },
    'bg-tall': { sky: .5, chim: [.106, .535], lake: [[.22, .555, 1, .618], [.22, .618, .78, .70]] },
  };
  const live = { wind: -18, gust: 0, snow: null, snowW: 0, smoke: [], smokeAt: 0, sparkAt: 0, star: null, starAt: 8, stars: null, glints: {}, sky: {} };
  const liveBase = () => (!L.land && R.img('bg-tall') && scene.bg === 'bg-wide' ? 'bg-tall' : scene.bg);
  const SPR = {}, SPRC = { dot: '255,255,255', smoke: '196,190,214', teal: '140,255,225', violet: '215,150,255' };
  function spr(k) {
    if (SPR[k]) return SPR[k];
    const n = k === 'smoke' ? 64 : 32, cv2 = document.createElement('canvas'); cv2.width = cv2.height = n;
    const x = cv2.getContext('2d'), g = x.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2), col = SPRC[k];
    g.addColorStop(0, 'rgba(' + col + ',1)'); g.addColorStop(.4, 'rgba(' + col + ',.45)'); g.addColorStop(1, 'rgba(' + col + ',0)');
    x.fillStyle = g; x.fillRect(0, 0, n, n); return (SPR[k] = cv2);
  }
  // where the painted background sits on the screen (the same sums as cover())
  function bgBox(name) {
    const im = R.img(name); if (!im) return null;
    const k = Math.max(W / im.width, H / im.height) * 1.05, w = im.width * k, h = im.height * k;
    return { k, w, h, x: (W - w) / 2 + Math.sin(T * .05) * W * .01, y: (H - h) / 2 + Math.cos(T * .07) * H * .004 };
  }
  // 05.12 (Lidor: a tree or something in the empty left side; he chose the snowy birch, round 27): a birch in the night scene,
  // between the forge hut and the board, softened like the picture behind it and moving with it. Only where there is a left column
  function birchDraw(B) {
    const im = R.img('world-birch'), d = A['world-birch']; if (!im || !d || !L.land || L.tiny) return;
    const col = frameOut().l; if (col < 90) return;
    // its trunk stands right of the hut (the trunk's foot is 36% into the picture); its crown may reach behind the board
    const ar = d[0] / d[1], h = Math.min(H * .55, col / ar), w = h * ar, x0 = col * .8 - w * .36, bot = H * .91, dx = B.x - (W - B.w) / 2;
    c.drawImage(soft('world-birch', im), x0 + dx, bot - h, w, h);
  }
  // the sky part of the (softened) picture, fading out towards the mountains, so a moved copy of it never shows a seam
  function skyOf(name, sp) {
    const im = R.img(name); if (live.sky[name] && live.sky[name].im === im) return live.sky[name].cv;
    const src = soft(name, im), sh = Math.round(src.height * sp.sky), cv2 = document.createElement('canvas'); cv2.width = src.width; cv2.height = sh;
    const x = cv2.getContext('2d'); x.drawImage(src, 0, 0);
    const g = x.createLinearGradient(0, 0, 0, sh); g.addColorStop(0, '#000'); g.addColorStop(.84, '#000'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.globalCompositeOperation = 'destination-in'; x.fillStyle = g; x.fillRect(0, 0, src.width, sh);
    live.sky[name] = { im, cv: cv2 }; return cv2;
  }
  // 1. the northern lights: a soft light wanders slowly over the sky and lights the curtains where it passes, and the whole
  // sky breathes a little. 05.12 (Lidor: "it makes lines downward"): was the sky redrawn in 56 thin lifted columns, whose seams
  // showed as vertical lines. Now the sky is added onto itself through one soft oval window: no seams anywhere
  function auroraWave(name, sp, B) {
    const sky = skyOf(name, sp), sw = sky.width, sh = sky.height;
    c.save(); c.globalCompositeOperation = 'lighter';
    c.globalAlpha = .07 + .05 * Math.sin(T * .23); c.drawImage(sky, B.x, B.y, sw * B.k, sh * B.k);   // the breath
    const ww = Math.round(sw * .46), o = live.glowCv || (live.glowCv = document.createElement('canvas'));
    if (o.width !== ww || o.height !== sh) { o.width = ww; o.height = sh; }
    const u = .5 + .36 * Math.sin(T * .1) + .12 * Math.sin(T * .26 + 1.3), v = .42 + .12 * Math.sin(T * .19 + .7);   // where the light is, 0..1
    const sx = Math.max(0, Math.min(sw - ww, u * sw - ww / 2)), x = o.getContext('2d');
    x.globalCompositeOperation = 'source-over'; x.clearRect(0, 0, ww, sh); x.drawImage(sky, sx, 0, ww, sh, 0, 0, ww, sh);
    const cx = u * sw - sx, cy = v * sh, g = x.createRadialGradient(0, 0, 0, 0, 0, ww / 2);
    g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(.45, 'rgba(0,0,0,.6)'); g.addColorStop(1, 'rgba(0,0,0,0)');
    x.globalCompositeOperation = 'destination-in'; x.save(); x.translate(cx, cy); x.scale(1, .62); x.fillStyle = g; x.fillRect(-cx, -cy / .62, ww, sh / .62); x.restore();
    c.globalAlpha = .55 + .15 * Math.sin(T * .37); c.drawImage(o, B.x + sx * B.k, B.y, ww * B.k, sh * B.k);
    c.restore();
  }
  // 4. stars twinkle, and every 7-16 seconds one falls
  function starsDraw(sp, B) {
    if (!live.stars) { live.stars = []; for (let i = 0; i < 80; i++) live.stars.push({ x: Math.random(), y: Math.random(), s: Math.random(), f: .6 + Math.random() * 2.2, p: Math.random() * TAU }); }
    const d = spr('dot'); c.save(); c.globalCompositeOperation = 'lighter';
    for (const s of live.stars) {
      const tw = api.reduced ? .5 : .15 + .85 * Math.pow(.5 + .5 * Math.sin(T * s.f + s.p), 3), r = 2 + s.s * 3;
      c.globalAlpha = tw * (.5 + .5 * s.s); c.drawImage(d, B.x + s.x * B.w - r, B.y + s.y * sp.sky * .85 * B.h - r, r * 2, r * 2);
    }
    if (!api.reduced) {
      if (!live.star && T > live.starAt) {
        const dir = Math.random() < .5 ? -1 : 1;
        live.star = { t0: T, x: B.x + B.w * (.25 + Math.random() * .5), y: B.y + B.h * sp.sky * (.1 + Math.random() * .35), vx: dir * W * (.35 + Math.random() * .2), vy: H * (.12 + Math.random() * .08), d: .8 + Math.random() * .4 };
      }
      const st = live.star;
      if (st) {
        const k = (T - st.t0) / st.d;
        if (k >= 1) { live.star = null; live.starAt = T + 7 + Math.random() * 9; }
        else {
          const hx = st.x + st.vx * st.d * k, hy = st.y + st.vy * st.d * k, tx = hx - st.vx * .22, ty = hy - st.vy * .22, al = Math.sin(Math.PI * k);
          const g = c.createLinearGradient(hx, hy, tx, ty); g.addColorStop(0, 'rgba(255,255,255,' + (.9 * al).toFixed(3) + ')'); g.addColorStop(1, 'rgba(150,255,225,0)');
          c.globalAlpha = 1; c.strokeStyle = g; c.lineWidth = 2; c.lineCap = 'round'; c.beginPath(); c.moveTo(hx, hy); c.lineTo(tx, ty); c.stroke();
          c.globalAlpha = al; c.drawImage(d, hx - 7, hy - 7, 14, 14);
        }
      }
    }
    c.restore();
  }
  // 5. the frozen lake glints: short streaks of the sky's colours light up and fade, drifting a little
  function lakeDraw(name, sp, B) {
    let gl = live.glints[name];
    if (!gl) {
      gl = live.glints[name] = []; const area = sp.lake.map(r => (r[2] - r[0]) * (r[3] - r[1])), tot = area.reduce((p, q) => p + q, 0);
      for (let i = 0; i < 56; i++) {
        let u = Math.random() * tot, j = 0; while (u > area[j] && j < area.length - 1) u -= area[j++];
        const r = sp.lake[j];
        gl.push({ x: r[0] + Math.random() * (r[2] - r[0]), y: r[1] + Math.random() * (r[3] - r[1]), l: .012 + Math.random() * .03, f: .4 + Math.random() * 1.2, p: Math.random() * TAU, c: ['teal', 'violet', 'dot', 'teal'][i % 4] });
      }
    }
    c.save(); c.globalCompositeOperation = 'lighter';
    for (const g of gl) {
      const al = Math.pow(Math.max(0, Math.sin(T * g.f + g.p)), 3) * .6; if (al < .01) continue;
      const w = g.l * B.w, h = Math.max(1.5, w * .08), x = B.x + (g.x + .004 * Math.sin(T * .4 + g.p)) * B.w, y = B.y + g.y * B.h;
      c.globalAlpha = al; c.drawImage(spr(g.c), x - w / 2, y - h / 2, w, h);
    }
    c.restore();
  }
  // 3. the chimney's smoke: soft puffs that rise, swell, slow down and lean with the wind
  function smokeDraw() {
    const sm = spr('smoke'); c.save();
    for (const p of live.smoke) { const k = p.age / p.life; c.globalAlpha = .3 * Math.min(1, k / .12) * (1 - k); c.drawImage(sm, p.x - p.r, p.y - p.r, p.r * 2, p.r * 2); }
    c.restore();
  }
  // 2. snow in three layers: far (small, slow, faint), middle, and a few big soft flakes in front of the board
  function snowDraw(layer, a = 1) {
    if (!live.snow) return; const d = spr('dot'); c.save(); c.globalAlpha = [.5, .7, .4][layer] * a;
    for (const f of live.snow) if (f.l === layer) { const r = f.r * 2.2; c.drawImage(d, f.x - r, f.y - r, r * 2, r * 2); }
    c.restore();
  }
  function liveStep(dt) {
    const s = dt / 1000;
    // the wind: a light breath from the right, and every now and then a gust
    live.gust = Math.pow(Math.max(0, Math.sin(T * .19 + Math.sin(T * .053) * 2.4)), 8);
    live.wind = -(18 + 260 * live.gust);
    const base = liveBase(), sp = LIVE[base], B = sp && bgBox(base);
    if (api.reduced || !B) return;
    if (!live.snow || live.snowW !== W) {
      live.snowW = W; live.snow = [];
      [[110, .7, 1.4, 16, 30], [55, 1.5, 2.6, 34, 56], [12, 3.2, 5.5, 75, 115]].forEach(([n, r0, r1, v0, v1], l) => {
        for (let i = 0; i < n; i++) live.snow.push({ l, x: Math.random() * W, y: Math.random() * H, r: r0 + Math.random() * (r1 - r0), vy: v0 + Math.random() * (v1 - v0), f: .5 + Math.random() * 1.2, p: Math.random() * TAU });
      });
    }
    for (const f of live.snow) {
      const d = [.35, .65, 1.3][f.l];
      f.x += (live.wind * d + Math.sin(T * f.f + f.p) * 10 * d) * s; f.y += f.vy * (1 + live.gust * .4) * s;
      if (f.y > H + 12) { f.y = -12; f.x = Math.random() * (W + 200); }
      if (f.x < -20) f.x += W + 40; else if (f.x > W + 20) f.x -= W + 40;
    }
    live.smokeAt -= s;
    if (live.smokeAt <= 0) {
      live.smokeAt = .28 + Math.random() * .2;
      live.smoke.push({ x: B.x + sp.chim[0] * B.w + (Math.random() - .5) * B.w * .006, y: B.y + sp.chim[1] * B.h, r: B.h * .014, age: 0, life: 5 + Math.random() * 2, vx: 4 + Math.random() * 6, vy: -B.h * (.03 + Math.random() * .012), p: Math.random() * TAU });
    }
    for (const p of live.smoke) {
      p.age += s; p.x += (p.vx + live.wind * .25 * Math.min(1, p.age / 2) + Math.sin(T * .8 + p.p) * 3) * s; p.y += p.vy * s;
      p.vy *= Math.pow(.86, s); p.r += B.h * .011 * s;
    }
    live.smoke = live.smoke.filter(p => p.age < p.life);
    // 3. the forge crackles: a steady trickle of sparks, and now and then a pop
    live.sparkAt -= s;
    if (live.sparkAt <= 0) {
      live.sparkAt = .18 + Math.random() * .25; const pop = Math.random() < .12;
      for (let q = 0; q < (pop ? 6 : 1); q++) R.spawn({ img: 'fx-spark', x: L.smith.x + (Math.random() - .3) * W * .04, y: L.smith.y + (Math.random() - .5) * H * .05, vx: (Math.random() - .3) * (pop ? 160 : 40) + live.wind * .2, vy: -(pop ? 120 : 40) - Math.random() * (pop ? 220 : 60), g: pop ? 120 : 0, w: (pop ? 6 : 7) + Math.random() * 9, life: pop ? 1.6 : 2.8, fade: 1.1, alpha: .85, add: true, layer: 0 });
    }
  }
  function ambientMote() {
    if (LIVE[liveBase()]) return;   // the living screen has its own snow and sparks; this is for the bonus backgrounds
    // embers rise from the forge on the left; snow drifts down on the right
    if (Math.random() < .55) R.spawn({ img: 'fx-spark', x: L.smith.x + (Math.random() - .3) * W * .05, y: L.smith.y + (Math.random() - .5) * H * .06, vx: (Math.random() - .3) * 30, vy: -40 - Math.random() * 50, w: 8 + Math.random() * 10, life: 2.6, fade: 1.2, alpha: .8, add: true, layer: 0 });
    else R.spawn({ img: 'fx-ice', x: W * (.5 + Math.random() * .5), y: -10, vx: -10 - Math.random() * 15, vy: 30 + Math.random() * 30, w: 5 + Math.random() * 6, rot: Math.random() * 6, vr: 1, life: 6, fade: 2, alpha: .55, layer: 0 });
  }
  function frame(now) {
    requestAnimationFrame(frame);
    if (document.hidden) { last = now; return; }
    const dt = Math.min(60, now - (last || now)); last = now; T += dt / 1000;
    // a slow device (long frames for a while): the board's idle clips calm down, so the round itself stays smooth (02.12)
    slowAvg = slowAvg * .97 + Math.min(100, dt) * .03; if (slowAvg > 28) slowUntil = now + 20000;
    R.stepTweens(dt); R.stepParts(dt); liveStep(dt);
    if (smith) smith.update(); if (eagleA) eagleA.update(); for (const k in symA) symA[k].update();
    if (!api.reduced && Math.random() < dt / 1000 * 2.2) ambientMote();
    c.setTransform(DPR, 0, 0, DPR, 0, 0);
    c.clearRect(0, 0, W, H);
    const sh = api.reduced ? 0 : scene.shake;
    c.save();
    if (sh > .3) c.translate((Math.random() - .5) * sh, (Math.random() - .5) * sh);
    if (scene.kick > .01) { const z = 1 + scene.kick * .04; c.translate(W / 2, H / 2); c.scale(z, z); c.translate(-W / 2, -H / 2); }
    bg();
    R.drawParts(c, 0);
    drawSmith();
    const behind = L.hero && (L.hero.behind || L.hero.under);   // 07.12 under: his anvil slips behind the frame's edge
    if (behind) drawHero();   // 06.12 over the board (L.hdr): he stands behind it, its frame cuts him at the waist
    drawBoard();
    if (!behind) drawHero();   // beside the board: after it, his hammer swings over its edge
    drawWorldFront();
    drawShards();
    R.drawParts(c, 1);
    drawAurora(); drawSide(); drawSpins(); drawTotal();
    drawFlips(); drawFlyers(); drawEagle();
    R.drawParts(c, 2);
    if (!api.reduced && LIVE[liveBase()]) snowDraw(2, scene.bg2 ? 1 - scene.bgA : 1);
    drawLabels();
    forgeLight();
    c.restore();
    if ((L.land && !L.hdr) || !scene.spins) drawLogo();   // 06.12 over the board the bonus' tube and gauge take its place
    if (scene.flash > .01 && !api.reduced) { c.globalAlpha = scene.flash; c.fillStyle = '#fff4dc'; c.fillRect(0, 0, W, H); c.globalAlpha = 1; }
    drawTitle();
    drawScreen();
    scene.shake *= Math.pow(.86, dt / 16); scene.flash *= Math.pow(.84, dt / 16); scene.fire *= Math.pow(.95, dt / 16);
  }
  function money(units) { return roundCtx ? roundCtx.winMoney(units) : api.winMoney(units); }
  st.heatLvPop = () => scene.heatPop;

  /* ---------- Small effects ---------- */
  let skipReq = 0;
  const spaceOK = () => { const h = document.getElementById('lzHint'); return !h || /Space/.test(h.textContent); };
  function waitSkip(ms) {
    const s0 = skipReq, sp = roundCtx ? roundCtx.speed() : 1, t0 = performance.now();
    return new Promise(res => { const id = setInterval(() => { if (skipReq !== s0) { clearInterval(id); res(true); } else if (performance.now() - t0 >= ms * sp) { clearInterval(id); res(false); } }, 16); });
  }
  const wait = ms => roundCtx ? roundCtx.sleep(hurry ? ms * .25 : ms) : new Promise(r => setTimeout(r, ms));
  const tw = (o, to, ms, e, d) => R.tween(o, to, hurry ? ms * .3 : ms, e, d);
  function burst(x, y, img = 'fx-spark', n = 8, size = 1, o = {}) {
    for (let q = 0; q < n; q++) { const a = Math.random() * TAU, v = (180 + Math.random() * 320) * size; R.spawn({ img, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 120 * size, g: o.g ?? 700, w: L.cs * (o.w || .32) * size, rot: Math.random() * 6, vr: (Math.random() - .5) * 8, life: o.life || .7, fade: .35, add: o.add !== false, layer: 2, ...ceil() }); }
  }
  // 07.12 (Lidor: "why do the little bursts rise all the way up?"): the board's sparks fade out just over its frame, never in the sky
  const ceil = () => ({ ceil: L.g.iy - L.g.ch * .15, cz: L.cs * .45 });
  // a painted frame-by-frame effect (art/prod/raw-seq-*.png: 12 frames in a strip) plays once where it is put (30.11, Lidor:
  // 'low quality assets, the smoke': a single picture that only grew and faded read as cheap)
  // 06.12 (the bolt between the winners): o.h stretches a strip to its own height, o.at starts it a little later
  function flip(img, x, y, w, dur = .6, o = {}) { if (R.img(img)) { scene.flips.push({ img, x, y, w, h: o.h, t0: T + (o.at || 0), dur, add: !!o.add, rot: o.rot || 0, alpha: o.alpha ?? 1 }); return true; } return false; }
  function drawFlips() {
    scene.flips = scene.flips.filter(f => T - f.t0 < f.dur);
    for (const f of scene.flips) {
      const im = R.img(f.img); if (!im || T < f.t0) continue;
      const fw = im.width / 12, fr = Math.min(11, Math.floor((T - f.t0) / f.dur * 12)), h = f.h || f.w * im.height / fw;
      c.save(); c.globalAlpha = f.alpha; if (f.add) c.globalCompositeOperation = 'lighter';
      c.translate(f.x, f.y); c.rotate(f.rot); c.drawImage(im, fr * fw, 0, fw, im.height, -f.w / 2, -h / 2, f.w, h); c.restore();
    }
  }
  function flash(x, y, size = 1, layer = 2) { flip('seq-spark', x, y, L.fw * size * 1.3, .5, { add: true, rot: Math.random() * 6 }); R.spawn({ img: 'fx-flash', x, y, w: L.fw * size, s: .3, vs: 3, life: .3, fade: .2, add: true, layer }); }
  function label(text, x, y, h, o = {}) {
    const l = { text, img: o.img, w: o.w || 0, x, y, h, s: .4, a: 1 };
    scene.labels.push(l);
    tw(l, { s: 1 }, 220, R.E.back).then(() => tw(l, { y: y - h * 1.2, a: 0 }, o.hold || 700, R.E.in, 250)).then(() => { scene.labels = scene.labels.filter(q => q !== l); });
  }
  function setTotal(units, bump = true) {
    scene.total = units; scene.totalShow = units > 0;
    if (bump) { scene.totalPop = 1.25; tw(scene, { totalPop: 1 }, 300, R.E.back); }
  }
  function musicLevel() {
    if (!roundCtx) return;
    const th = MUSIC[roundCtx.mode] || MUSIC.base, x = scene.total / Math.max(1, roundCtx.amount);
    let l = x >= th[2] ? 3 : x >= th[1] ? 2 : x >= th[0] ? 1 : 0;
    if (st.kind) { l = Math.min(2, l); if (l < (scene.mlv || 0)) l = scene.mlv; }
    scene.mlv = l; S.level(l);
  }
  // 02.12 (the redraw): the chosen hero is a still until his clips (stage 4), and he still answers every moment of the round with
  // his whole body: a strike rises and slams down onto the anvil, a cheer jumps, a sigh sinks, tension leans in
  const POSE_MS = { 'smith-tap': 560, 'smith-intro': 900, 'smith-bonus': 1300, 'smith-strike': 820, 'smith-cheer': 900, 'smith-big': 1500, 'smith-upset': 1100, 'smith-tense': 1600 };
  const pose = { kind: null, t0: 0, dur: 1, hit: false };
  // 02.12 "less, not more": the smith left the screen (Hacksaw: 2 of 3 games have no hero). His moments stay as the forge's
  // light: a strike flares it and shakes the screen, a win warms it, tension glows it a little
  const FLARE = { 'smith-tap': [.45, 0], 'smith-strike': [1, 5], 'smith-big': [1.4, 10], 'smith-bonus': [1.2, 8], 'smith-cheer': [.6, 0], 'smith-intro': [.5, 0], 'smith-tense': [.3, 0] };
  const smithAct = (n, rate = 1) => {
    if (smith && smith.gl && L.hero) {   // 04.12 on screen: his real clip, or nothing (he keeps breathing)
      const v = HERO_CLIP[n], f = FLARE[n];
      if (!v) { if (f) setTimeout(() => forgeFlare(f[0], f[1]), 250); return Promise.resolve(false); }   // 06.12 no clip: only the forge answers
      if (!R.vidOK(v) || smith.busy()) return Promise.resolve(false);
      const at = HERO_HIT[v];
      if (f) setTimeout(() => { forgeFlare(f[0], f[1]); if (at != null) heroHit(n); }, (at != null ? at : .5) * 1000);
      return smith.act(v, 1);
    }
    if (pose.kind && performance.now() - pose.t0 < pose.dur * .7) return Promise.resolve(false);
    pose.kind = n; pose.t0 = performance.now(); pose.dur = (POSE_MS[n] || 900) / Math.max(.6, rate); pose.hit = false;
    const f = FLARE[n]; if (f) setTimeout(() => forgeFlare(f[0], f[1]), pose.dur * .45);
    return new Promise(r => setTimeout(() => r(true), pose.dur));
  };

  /* ---------- The board: the drawn cells follow the book's board exactly ---------- */
  function setBoard(cols) {
    model = cols.map(col => col.slice());
    cells = model.map(col => col.map((t, r) => newCell(t, r)));
  }
  async function spinIn(e) {
    const g = dec(e.g);
    if (e.free) { scene.spinNow = e.n; barBonus(); }
    for (let x = 0; x < REELS; x++) rows[x] = g[x].length;
    // the old symbols drop out of the bottom, then the new board falls in reel by reel
    scene.leaving = [];
    // 05.12 fix (Lidor's screenshot, every bought bonus): after BUY BONUS the symbols wait above the board (boardOut); falling from
    // there by a fixed distance they stopped inside the board, a second board over the real one. Only symbols that are on the board
    // fall out (all the same distance, so the board keeps its shape), and each one is dropped from the list as soon as it is out
    for (let x = 0; x < REELS; x++) cells[x].forEach((t, r) => {
      R.killTweens(t); calm(t);
      if (t.y > viewRows - .5 || t.y < -.9 || t.a <= .01) return;
      t.lx = x; scene.leaving.push(t);
      tw(t, { y: t.y - viewRows - 1.4 }, hurry ? 90 : 170, R.E.in, x * 16 + r * (hurry ? 0 : 8)).then(() => { scene.leaving = scene.leaving.filter(q => q !== t); });
    });
    S.emit('spin');
    if (!hurry && !L.hero) smithAct('smith-tap');
    // a Reforge spin: the smith starts his swing with the spin itself (his clip lands the hammer 1 s in), so the blow comes right as
    // the board has landed and the rune has lit up
    scene.rfT = 0; if (e.rf && !hurry && L.hero && smith && smith.ready && R.vidOK('hero-strike') && !smith.busy()) { smithAct('smith-strike'); scene.rfT = performance.now(); }   // the forge answers every spin (the smith on screen just breathes: a full strike every spin was too much)
    await wait(hurry ? 70 : 120);
    model = g.map(col => col.slice());
    if (e.rf) for (const q of e.rf) model[q.x] = q.decoy.slice();   // 05.12 the Reforge show: its reel lands with the decoy first
    if (e.bl) for (const [x, r, t] of e.bl.decoy) model[x][r] = t;   // 05.12 the forge blast: its 3x3 lands with the decoy first
    if (e.rn) for (const [x, r, t] of e.rn.decoy) model[x][r] = t;   // 05.12 the refining: some good symbols land as ornaments first
    cells = model.map(col => col.map((t, r) => { const cl = newCell(t, r + viewRows + 1); return cl; }));
    let embers = 0, tense = false, tenseN = 0;
    // 05.12 (Lidor: "the timings are really bad... a mode where it goes into a frenzy, and only one moves each time"): the random
    // tempos are gone. Two laws instead:
    // 1. a plain spin is the smith's rhythm: one reel at a time drops as a block, accelerating like a hammer, and locks in with a
    //    clang and a few sparks before the next one falls (the anticipation keeps its own law: every tense reel waits longer).
    // 2. THE FORGE FRENZY: when this spin really brings something (a special, Ilmarinen's strike, a bonus, a long chain: e.hot,
    //    marked in play() from the book, ~1 spin in 9), the board heats red first, and then all six reels slam in at once.
    //    It only comes when something comes, so the player learns to love it. A spin with an ember tease keeps the reel-by-reel
    //    rhythm (the tease needs it), but the board still heats.
    let acc = 0, teases = false;
    for (let x = 0; x < REELS - 1 && !teases; x++) { acc += g[x].filter(t => t === 'S').length; teases = acc >= 2; }
    const hot = !!e.hot && !hurry;
    let hh = 0; for (const ch of String(e.g)) hh = (hh * 31 + ch.charCodeAt(0)) >>> 0;
    // 05.12 round 2 (Lidor asked for these): 'drip' symbol by symbol like drops, 'slam' the whole board in one blow on a plain spin
    // too, 'slow' a slow tense fall that suddenly comes down (sometimes on a winning spin: e.slowWin, play()), 'spin' one row spins
    // fast and stops with a blow
    const PATS = ['roll', 'drip', 'rows', 'roll', 'slam', 'wave', 'roll', 'slow', 'diag', 'spin', 'roll', 'drip'];
    let pat = hurry || teases ? 'roll' : e.slowWin ? 'slow' : PATS[hh % PATS.length];
    let spinR = -1;
    if (pat === 'spin') {
      const low = Math.min(...g.map(col => col.length));
      for (let k = 0; k < low && spinR < 0; k++) { const r = ((hh >>> 5) + k) % low; if (g.every(col => col[r] !== 'S' && col[r] !== 'Z')) spinR = r; }
      if (spinR < 0) pat = 'roll';
    }
    const slam = (hot || pat === 'slam') && !teases;
    if (hot) await frenzyIn();
    else if (scene.frenzy > .01) tw(scene, { frenzy: 0 }, 300, R.E.out);
    // 05.12 'spin': one row is a spinning strip of symbols running sideways while the rest of the board rolls in; it slows down and
    // stops on the row's real symbols with a blow (drawn in drawBoard from scene.spinRow; the row's own cells wait hidden in place)
    let strip = null;
    if (pat === 'spin' && !slam) {
      const N = 28, seq = []; let s = hh ^ 0x5bd1e995;
      for (let k = 0; k < N; k++) { s = Math.imul(s ^ (s >>> 13), 16777619) >>> 0; seq.push(REG[s % REG.length]); }
      for (let x = 0; x < REELS; x++) { seq.push(model[x][spinR]); const cl = cells[x][spinR]; cl.y = spinR; cl.a = 0; }
      strip = { r: spinR, off: 0, seq };
      scene.spinRow = strip;
      strip.done = tw(strip, { off: N }, 1150, R.E.out);
    }
    const landCol = (x, loud, quiet) => {
      if (!quiet) S.emit('land', { col: x }); delete scene.antic[x];   // the reel landed: its fire goes out
      if (!api.reduced && !quiet) {   // the clang: a few sparks spit from the reel's foot
        const [px, py] = cellXY(x, -.5);   // 07.12 (Lidor: "why do they rise to the top?"): the reel's foot, not its top edge
        for (let q = 0; q < (loud ? 7 : 3); q++) R.spawn({ img: 'fx-spark', x: px + (Math.random() - .5) * L.g.cw * .8, y: py, vx: (Math.random() - .5) * 420, vy: -120 - Math.random() * 260, g: 900, w: L.cs * (.12 + Math.random() * .1), life: .5, fade: .3, add: true, layer: 2, ...ceil() });
      }
      new Set(model[x].map(kOf)).forEach(k => { if ('RPKQXTNMW'.includes(k)) symPlay(k, 1.3); });
      const n = model[x].filter(t => t === 'S').length;
      if (n) {
        embers += n; S.emit('scatter', { n: embers, col: x });
        model[x].forEach((t, r) => { if (t === 'S') { const [px, py] = cellXY(x, r); flash(px, py, 1.2); burst(px, py, 'fx-spark', 10, .9); pop(cells[x][r], 1.3, 'k', 'kk'); } });
      }
      const rn = model[x].filter(t => t[0] === 'R'); if (rn.length) S.emit('rune', { mult: Math.max(...rn.map(runeOf)) });
      if (model[x].includes('Z')) { const r = model[x].indexOf('Z'), [px, py] = cellXY(x, r); flash(px, py, 2); burst(px, py, 'fx-spark', 16, 1.3); scene.shake = 12; }
    };
    if (slam) {
      const FALL = 190;
      for (let x = 0; x < REELS; x++) cells[x].forEach((t, r) => fallTo(t, r, FALL, r * 10, 1.35));
      await wait(FALL);
      S.emit('hammer'); scene.shake = hot ? 18 : 13; scene.flash = hot ? .22 : .12; scene.kick = 1; tw(scene, { kick: 0 }, 380, R.E.out); forgeFlare(hot ? .8 : .5);
      for (let x = 0; x < REELS; x++) landCol(x, true);
      if (hot) tw(scene, { frenzy: .45 }, 700, R.E.out, 250);   // after the slam the forge simmers: the board stays warm while the spin plays out
      await wait(260);
    } else if (pat === 'drip') {
      // drops: every symbol falls on its own, one right after another in a scattered order. Each reel still stacks from the bottom
      // up (its next drop is always its lowest empty row), and a reel clangs when its last symbol lands
      const order = []; for (let x = 0; x < REELS; x++) for (let r = 0; r < cells[x].length; r++) order.push(x);
      let s = hh; for (let i = order.length - 1; i > 0; i--) { s = Math.imul(s ^ 0x9e3779b9, 16777619) >>> 0; const j = s % (i + 1); [order[i], order[j]] = [order[j], order[i]]; }
      const next = new Array(REELS).fill(0), pend = [], FALL = 160, GAP = Math.max(14, Math.round(560 / order.length));
      for (const x of order) {
        const r = next[x]++, cl = cells[x][r], last = next[x] === cells[x].length;
        fallTo(cl, r, FALL, 0, .7);
        pend.push(wait(FALL).then(() => {
          if (last) landCol(x, false);
          else if (!api.reduced) { const [px, py] = cellXY(x, r - .5); R.spawn({ img: 'fx-spark', x: px, y: py, vx: (Math.random() - .5) * 260, vy: -80 - Math.random() * 160, g: 900, w: L.cs * .09, life: .35, fade: .25, add: true, layer: 2 }); }
        }));
        await wait(GAP);
      }
      await Promise.all(pend);
      await wait(30);
    } else if (pat === 'slow') {
      // the tension: the whole board comes in and creeps down slowly, the forge rumbling under it, hangs for a breath, and then
      // drops the last of the way all at once with a heavy blow
      for (let x = 0; x < REELS; x++) cells[x].forEach((t, r) => tw(t, { y: r + 3.3 }, 200, R.E.out).then(() => tw(t, { y: r + .8 }, 950, R.E.lin)));
      S.emit('antic', { col: 0 });
      for (let q = 0; q < 9; q++) { scene.shake = Math.max(scene.shake, .8 + q * .4); if (q === 5) forgeFlare(.35); await wait(125); }
      const FALL = 110;
      for (let x = 0; x < REELS; x++) cells[x].forEach((t, r) => { R.killTweens(t); fallTo(t, r, FALL, 0, 1.3); });
      await wait(FALL);
      S.emit('hammer'); scene.shake = 16; scene.flash = .18; scene.kick = 1; tw(scene, { kick: 0 }, 380, R.E.out); forgeFlare(.7);
      for (let x = 0; x < REELS; x++) landCol(x, true);
      await wait(220);
    } else if (pat === 'rows' || pat === 'diag') {
      // 05.12 (Lidor: "sometimes a whole row across in one blow"): 'rows' forges the board row by row: the bottom row of all six
      // reels slams in at once, then the next one onto it, up to the top. 'diag' sweeps it in diagonals from the bottom left corner
      const pend = [], FALL = 150, top = Math.max(...cells.map(col => col.length)), diag = pat === 'diag';
      const lines = diag ? REELS + top - 1 : top, GAP = diag ? 62 : 115;
      for (let n = 0; n < lines; n++) {
        const line = [];
        for (let x = 0; x < REELS; x++) { const r = diag ? n - x : n; if (r >= 0 && cells[x][r]) { fallTo(cells[x][r], r, FALL, diag ? 0 : x * 5, diag ? .9 : 1); line.push([x, r]); } }
        if (line.length) pend.push(wait(FALL + 25).then(() => {
          S.emit('land', { col: line[0][0] }); scene.shake = Math.max(scene.shake, diag ? 2.5 : 4.5);
          if (!api.reduced) for (const [x, r] of line) { const [px, py] = cellXY(x, r - .5); R.spawn({ img: 'fx-spark', x: px + (Math.random() - .5) * L.g.cw * .7, y: py, vx: (Math.random() - .5) * 380, vy: -100 - Math.random() * 220, g: 900, w: L.cs * (.1 + Math.random() * .1), life: .45, fade: .3, add: true, layer: 2 }); }
        }));
        await wait(n < lines - 1 ? GAP : 0);
      }
      await Promise.all(pend);
      for (let x = 0; x < REELS; x++) landCol(x, false, true);
      await wait(30);
    } else {
      // 05.12 (Lidor: "too slow... tiring and monotonous"): the reels roll in one after another without waiting for each other: the
      // next reel starts falling while the one before is still in the air, so the board lands as one quick drum roll (about half a
      // second). Now and then the roll starts from the middle and spreads out (pat 'wave'). Only a real ember tease still stops the
      // roll: the reels after two embers wait, burn and slow down (standard 6.4)
      // the reel patterns: 'roll' left to right, 'wave' from the middle out (05.12, Lidor: the extra ones were too much: back to
      // roll, rows and wave, plus the diagonal)
      const pend = [], STEP = hurry ? 25 : 66, FALL = hurry ? 70 : 150;
      const groups = pat === 'wave' ? [[2], [3], [1], [4], [0], [5]] : [[0], [1], [2], [3], [4], [5]];
      let sAcc = 0;
      for (const grp of groups) {
        const x = grp[0], lastG = grp === groups[groups.length - 1];
        if (sAcc >= 2) {   // one ember short of the next bonus
          await Promise.all(pend); pend.length = 0;
          if (!tense) { tense = true; S.tension(true); smithAct('smith-tense', 1.2); }
          const slow = hurry ? 150 : Math.min(1100, 520 + 220 * tenseN++);
          scene.antic[x] = 1; S.emit('antic', { col: x });
          for (let r = 0; r < viewRows; r++) { const [px, py] = cellXY(x, r); R.spawn({ img: 'fx-spark', x: px, y: py, w: L.cs * .6, s: .2, vs: 1.6, life: .5, fade: .3, add: true, layer: 2 }); }
          const fall = hurry ? 70 : 300 + slow * .5;
          cells[x].forEach((t, r) => tw(t, { y: r }, fall, R.E.out).then(() => land(t, r, .55)));
          await wait(fall + slow * .5);
          landCol(x, false);
        } else {
          // 05.12 (Lidor: "I liked the tension when the last one falls"): the last reel (or pair) holds back a beat, then comes down
          // heavier and slower than the others and lands with a bigger blow
          const heavy = lastG && !hurry, fall = heavy ? 200 : FALL;
          if (heavy) await wait(150);
          for (const gx of grp) {
            cells[gx].forEach((t, r) => fallTo(t, r, fall, r * (hurry ? 0 : 10), heavy ? 1.15 : grp.length > 1 ? 1 : .9));
            pend.push(wait(fall).then(() => { landCol(gx, heavy || grp.length > 1, gx !== x); if (!hurry && !api.reduced) scene.shake = Math.max(scene.shake, heavy ? 6 : grp.length > 1 ? 4 : 2.5); if (heavy && gx === x) forgeFlare(.5); }));
          }
          if (!lastG) await wait(grp.length > 1 ? 110 : STEP);
        }
        for (const gx of grp) sAcc += g[gx].filter(t => t === 'S').length;
      }
      await Promise.all(pend);
      await wait(hurry ? 0 : 30);
    }
    if (strip) {
      await strip.done;
      scene.spinRow = null;
      for (let x = 0; x < REELS; x++) {
        const cl = cells[x][spinR]; cl.a = 1; cl.y = spinR; land(cl, spinR, 1.2);
        if (!api.reduced) { const [px, py] = cellXY(x, spinR); for (let q = 0; q < 3; q++) R.spawn({ img: 'fx-spark', x: px + (Math.random() - .5) * L.g.cw * .8, y: py, vx: (Math.random() - .5) * 420, vy: -120 - Math.random() * 240, g: 900, w: L.cs * (.1 + Math.random() * .1), life: .45, fade: .3, add: true, layer: 2 }); }
      }
      S.emit('hammer'); scene.shake = 12; scene.flash = .12; scene.kick = 1; tw(scene, { kick: 0 }, 380, R.E.out); forgeFlare(.5);
      await wait(120);
    }
    S.tension(false);
    await wait(hurry ? 40 : 90);
    if (e.rf) for (const [i, q] of e.rf.entries()) await reforgeShow(q.x, q.ru, g[q.x], i === 0);
    if (e.bl) await blastShow(e.bl, g);
    if (e.rn) await refineShow(e.rn, g);
  }
  // the forge frenzy's build-up: the board heats from its edges, embers rise, the forge rumbles, then the slam (spinIn)
  async function frenzyIn() {
    S.emit('antic', { col: 0 });
    tw(scene, { frenzy: 1 }, 380, R.E.out); forgeFlare(1.1, 5);
    if (!api.reduced) for (let q = 0; q < 26; q++) R.spawn({ img: 'fx-spark', x: L.g.ix + Math.random() * L.g.iw, y: L.g.iy + L.g.ih, vx: (Math.random() - .5) * 90, vy: -260 - Math.random() * 520, g: -60, w: L.cs * (.1 + Math.random() * .12), life: .9, fade: .5, add: true, layer: 2, ...ceil() });
    for (let q = 0; q < 4; q++) { scene.shake = Math.max(scene.shake, 3 + q * 1.5); await wait(95); }
  }
  // 05.12 the specials one at a time: everything else on the board steps back, the special lights up alone, holds a beat so the
  // player sees what landed, and only then does its work (Lidor: the specials were gone before anyone saw them)
  async function spot(list, ms = 520) {
    if (!list.length) return;
    for (const [x, r] of list) { const cl = cells[x][r]; if (!cl) continue; cl.hl = 1; pop(cl, 1.32, 'k', 'kk'); const [px, py] = cellXY(x, r); flash(px, py, 1.3); }
    await wait(hurry ? 90 : ms);
  }
  const unspot = list => { for (const [x, r] of list) if (cells[x][r]) cells[x][r].hl = 0; };
  const cellsOf = (...ks) => { const out = []; for (let x = 0; x < REELS; x++) model[x].forEach((t, r) => { if (ks.includes(t)) out.push([x, r]); }); return out; };
  // 04.12 (Lidor: "the eagle is ugly, throw out that junk"): no bird. Louhi's frost takes the symbol: the cell frosts over and
  // cracks, the symbol is pulled up out of the board and fades, and what falls into its place drops in
  async function eagleIn(e) {
    const [x, r] = e.at, [px, py] = cellXY(x, r), cl = cells[x][r];
    S.emit('ice');
    for (let q = 0; q < 2; q++) R.spawn({ img: 'fx-ice', x: px, y: py, w: L.cs * (1.1 + q * .3), s: .6, vs: .5, life: .5, fade: .3, add: false, alpha: .8, layer: 2 });
    await wait(hurry ? 120 : 380);
    burst(px, py, 'fx-ice', 10, .8, { add: false }); scene.shake = 6;
    const taken = { img: imgOf(cl.t), x: px, y: py, w: L.cs * .9, s: 1, rot: 0, a: 1 }; scene.flyers.push(taken);
    cl.t = e.to; model[x][r] = e.to; cl.y = r + 1.2; cl.a = 0; tw(cl, { y: r, a: 1 }, hurry ? 120 : 280, R.E.out);
    smithAct('smith-upset', 1.6);
    await tw(taken, { y: L.g.oy - L.cs * .6, a: 0, s: .7, rot: -.25 }, hurry ? 220 : 620, R.E.in);
    scene.flyers = scene.flyers.filter(f => f !== taken);
  }
  async function strikeIn(e) {
    S.emit('hammer');
    // the strike is the big celebration's swing (01.12): the old strike clip's hammer left the video frame and was cut (Lidor)
    smithAct('smith-strike', hurry ? 2.6 : 1.1);
    // the new clip (02.12): the hammer meets the anvil 1.6 s into the shot, baked at 1.8x = 0.9 s; the drawn pose hits at 45%
    await wait(L.hero && smith && smith.ready && R.vidOK('hero-strike') ? (hurry ? 300 : 1000) : (hurry ? 160 : 440));   // 04.12 his clip lands the hammer 1 s in
    scene.shake = 16; scene.flash = .35; scene.kick = 1; tw(scene, { kick: 0 }, 380, R.E.out);
    for (const [x, r] of e.at) {
      const [px, py] = cellXY(x, r), cl = cells[x][r];
      cl.t = 'W'; model[x][r] = 'W'; pop(cl, 1.35, 'k', 'kk'); flash(px, py, 1.3); burst(px, py, 'fx-spark', 10, 1);
      await wait(hurry ? 20 : 70);
    }
    await wait(hurry ? 80 : 260);
  }
  // 05.12 Reforge, a show only (Lidor: "display only, v1": the math is not touched). Now and then a spin lands with a Reforge on
  // one reel (picked in play() from the book itself, so a replay shows the same). The rune lights up, Ilmarinen's hammer comes
  // down, a molten beam runs up the reel, the reel's symbols drop out and the book's real reel falls in. The reel it first shows
  // holds only plain ornaments that win nothing (rfDecoy), so the show never takes a win away
  async function reforgeShow(x, ru, real, first) {
    const [hx, hy] = cellXY(x, ru);
    // the smith's clip lands his hammer 1 s in: the first Reforge's swing started with the spin (spinIn); a second one
    // swings now if he is free, else the hammer blow is the board's own
    const clip = L.hero && smith && smith.ready && R.vidOK('hero-strike');
    let t0 = first && scene.rfT ? scene.rfT : 0; scene.rfT = 0;
    if (!t0 && clip && !hurry && !smith.busy()) { smithAct('smith-strike'); t0 = performance.now(); }
    else if (!clip) smithAct('smith-strike', hurry ? 2.6 : 1.4);
    await spot([[x, ru]], hurry ? 110 : 260); cells[x][ru].hl = 0;
    await wait(t0 ? Math.max(40, 1000 - (performance.now() - t0)) : (hurry ? 40 : 80));
    S.emit('hammer');
    scene.shake = 14; scene.flash = .3; scene.kick = 1; tw(scene, { kick: 0 }, 380, R.E.out); forgeFlare(.9);
    flash(hx, hy, 1.8); burst(hx, hy, 'fx-spark', 16, 1.2);
    scene.reforge = { x, a: 1 }; tw(scene.reforge, { a: 0 }, hurry ? 300 : 700, R.E.out);
    cells[x].forEach((cl, r) => { R.killTweens(cl); calm(cl); tw(cl, { y: cl.y - viewRows - 1 }, hurry ? 90 : 170, R.E.in, Math.abs(r - ru) * (hurry ? 10 : 18)); });
    await wait(hurry ? 90 : 180);
    model[x] = real.slice();
    cells[x] = real.map((t, r) => { const cl = newCell(t, r + viewRows + 1); fallTo(cl, r, hurry ? 110 : 180, r * (hurry ? 10 : 20), 1.2); return cl; });
    await wait((hurry ? 110 : 180) + (real.length - 1) * (hurry ? 10 : 20));
    S.emit('land', { col: x }); scene.shake = Math.max(scene.shake, 4);
    await wait(hurry ? 40 : 110);
  }
  // which spins show a Reforge, on which reels, and the reel each one first shows: from the spin's own board, so it is the same
  // every time it plays. 05.12 (Lidor: "much more often... even twice in a spin, on two reels"): about 1 spin in 5, and a third of
  // those on two reels. Never on a reel with an ember or the Sampo (the bonus count and the max win are never part of the show).
  // The decoy reel holds plain ornaments, checked against the whole board: it never makes a win the real board does not have,
  // and never adds a way to a real win, so the show never takes anything away
  // 05.12 round 2 (Lidor: "I said more and there isn't enough"): about 1 spin in 3, and half of those on two reels
  const RF_ONE_IN = 3;
  function rfRuns(b) {
    const o = {};
    for (const q of REG) { let n = 0; while (n < b.length && b[n].some(t => isWild(t) || t === q || symOf(t) === q)) n++; o[q] = n >= 3 ? n : 0; }
    return o;
  }
  function rfPick(e) {
    const g = dec(e.g); let h = 2166136261 >>> 0;
    for (const ch of e.g + '|' + e.n) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    if (h % RF_ONE_IN) return null;
    const want = (h >>> 4) % 2 === 0 ? 2 : 1, real = rfRuns(g), b = g.map(col => col.slice()), out = [];
    let ok = [0, 1, 2, 3, 4, 5].filter(x => !g[x].some(t => t === 'S' || t === 'Z')), seed = h;
    for (let n = 0; n < 16 && out.length < want && ok.length; n++) {
      seed = Math.imul(seed ^ 0x9e3779b9, 16777619) >>> 0;
      const x = ok[seed % ok.length], ru = (seed >>> 8) % g[x].length;
      const decoy = g[x].map((t, r) => (r === ru ? 'U' : LOWS[(seed >>> (12 + r * 2)) & 3]));
      const prev = b[x]; b[x] = decoy;
      const d = rfRuns(b), list = out.concat([{ x, ru, decoy }]);
      const safe = REG.split('').every(q => d[q] <= real[q] && !(d[q] && list.some(o => o.x < d[q] && o.decoy.includes(q))));
      if (safe) { out.push({ x, ru, decoy }); ok = ok.filter(k => k !== x); } else b[x] = prev;
    }
    return out.length ? out.sort((p, q) => p.x - q.x) : null;
  }
  // 05.12 the forge blast, a show only (math v1 is not touched). Now and then (about 1 spin in 7 of those without a Reforge) a
  // blast symbol (Y) lands in the middle of a 3x3 of plain ornaments; it heats, bursts, the 3x3 is blown away and the book's real
  // symbols are forged in their place. Picked from the board itself (a replay shows the same). The 3x3 never holds an ember or the
  // Sampo, and the decoy passes the Reforge's check: it never shows a win the real board does not have
  const BL_ONE_IN = 7;
  function blPick(e) {
    const g = dec(e.g); let h = 2166136261 >>> 0;
    for (const ch of 'bl|' + e.g + '|' + e.n) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    if (h % BL_ONE_IN) return null;
    const real = rfRuns(g), spots = [];
    for (let x = 1; x < REELS - 1; x++) for (let r = 1; r < g[x].length - 1; r++) spots.push([x, r]);
    let seed = h;
    for (let n = 0; n < 12 && spots.length; n++) {
      seed = Math.imul(seed ^ 0x9e3779b9, 16777619) >>> 0;
      const [cx, cr] = spots[seed % spots.length], area = [];
      for (let x = cx - 1; x <= cx + 1; x++) for (let r = cr - 1; r <= cr + 1; r++) if (r >= 0 && r < g[x].length) area.push([x, r]);
      if (area.some(([x, r]) => g[x][r] === 'S' || g[x][r] === 'Z')) continue;
      const b = g.map(col => col.slice()), decoy = [];
      area.forEach(([x, r], i) => { const t = x === cx && r === cr ? 'Y' : LOWS[(seed >>> ((i * 3) % 28)) & 3]; b[x][r] = t; decoy.push([x, r, t]); });
      const d = rfRuns(b);
      if (REG.split('').every(q => d[q] <= real[q] && !(d[q] && decoy.some(([x, , t]) => x < d[q] && t === q)))) return { x: cx, r: cr, decoy };
    }
    return null;
  }
  async function blastShow(bl, real) {
    const { x: cx, r: cr } = bl, [hx, hy] = cellXY(cx, cr), core = cells[cx][cr];
    await spot([[cx, cr]], hurry ? 110 : 360); core.hl = 0;
    // the fuse: the core swells white-hot and trembles
    if (!hurry) { R.killTweens(core); calm(core); S.emit('antic', { col: cx }); await tw(core, { heat: 1, k: 1.2 }, 300, R.E.in); }
    S.emit('hammer');
    scene.shake = 18; scene.flash = .32; scene.kick = 1; tw(scene, { kick: 0 }, 420, R.E.out); forgeFlare(1);
    flash(hx, hy, 2.4); burst(hx, hy, 'fx-spark', 24, 1.4); flip('seq-burst', hx, hy, L.cs * 2.8, hurry ? .3 : .55, { add: true });
    // the 3x3 is blown away from the core: each symbol flies out, turning and fading
    const fly = [];
    for (const [x, r] of bl.decoy) {
      const cl = cells[x][r]; if (!cl) continue;
      const [px, py] = cellXY(x, r), mid = x === cx && r === cr, vx = px - hx, vy = py - hy, len = Math.hypot(vx, vy) || 1, d = L.cs * 1.5;
      const f = { img: imgOf(cl.t), x: px, y: py, w: L.cs * .9, s: mid ? 1.2 : 1, rot: 0, a: 1 }; scene.flyers.push(f); fly.push(f);
      tw(f, mid ? { s: 2, a: 0 } : { x: px + vx / len * d, y: py + vy / len * d, s: .55, a: 0, rot: (Math.random() - .5) * 2.6 }, hurry ? 200 : mid ? 300 : 520, R.E.out);
      R.killTweens(cl); calm(cl); cl.a = 0;
    }
    await wait(hurry ? 60 : 170);
    // the real symbols are forged in their place: white-hot, swelling from nothing from the core out, then cooling
    for (const [x, r] of bl.decoy) {
      const cl = cells[x][r]; if (!cl) continue;
      const ring = Math.max(Math.abs(x - cx), Math.abs(r - cr)), dl = ring * (hurry ? 20 : 70);
      cl.t = real[x][r]; model[x][r] = real[x][r]; cl.y = r; cl.a = 1; cl.k = .15; cl.heat = 1;
      tw(cl, { k: 1 }, hurry ? 160 : 460, R.E.elastic, dl); tw(cl, { heat: 0 }, hurry ? 200 : 520, R.E.out, dl + 60);
    }
    await wait(hurry ? 220 : 600);
    scene.flyers = scene.flyers.filter(f => !fly.includes(f));
    new Set(bl.decoy.map(([x, r]) => kOf(real[x][r]))).forEach(k => { if ('RPKQXTNMW'.includes(k)) symPlay(k, 1.3); });
  }
  // 05.12 the refining, a show only (Lidor: "a symbol that changes only the low ones and keeps the good ones"). Now and then (about
  // 1 spin in 8 of those with no other show) the board lands with some of its good symbols (the high ones and WILD) showing as plain
  // ornaments. Every ornament on the board heats up, a heat wave runs left to right, and the hidden ones are refined into the book's
  // real symbols while the rest cool back down; the good ones that showed from the start are never touched. The decoy passes the
  // Reforge's check, so it never shows a win the real board does not have
  const RN_ONE_IN = 8;
  function rnPick(e) {
    const g = dec(e.g); let h = 2166136261 >>> 0;
    for (const ch of 'rn|' + e.g + '|' + e.n) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    if (h % RN_ONE_IN) return null;
    const real = rfRuns(g), good = [];
    for (let x = 0; x < REELS; x++) g[x].forEach((t, r) => { if (t === 'W' || HIGHS.includes(symOf(t) || '')) good.push([x, r]); });
    if (good.length < 2) return null;
    const b = g.map(col => col.slice()), decoy = [], want = 2 + (h >>> 5) % 3;
    let s = h;
    for (let n = 0; n < 14 && decoy.length < want && good.length; n++) {
      s = Math.imul(s ^ 0x9e3779b9, 16777619) >>> 0;
      const [x, r] = good.splice(s % good.length, 1)[0], t = LOWS[(s >>> 9) & 3];
      b[x][r] = t; const d = rfRuns(b), list = decoy.concat([[x, r, t]]);
      if (REG.split('').every(q => d[q] <= real[q] && !(d[q] && list.some(([cx, , ct]) => cx < d[q] && ct === q)))) decoy.push([x, r, t]); else b[x][r] = g[x][r];
    }
    return decoy.length >= 2 ? { decoy } : null;
  }
  async function refineShow(rn, real) {
    const hidden = new Set(rn.decoy.map(([x, r]) => x * 16 + r)), lows = [];
    for (let x = 0; x < REELS; x++) model[x].forEach((t, r) => { if (LOWS.includes(symOf(t) || '')) lows.push([x, r]); });
    S.emit('antic', { col: 0 }); forgeFlare(.55);
    for (const [x, r] of lows) {
      const cl = cells[x][r]; R.killTweens(cl); calm(cl); tw(cl, { heat: .75 }, hurry ? 80 : 300, R.E.out, x * (hurry ? 10 : 35));
      if (!hurry) { const [px, py] = cellXY(x, r); R.spawn({ img: 'fx-molten', x: px, y: py, w: L.cs * 1.15, s: .7, vs: .35, life: .95, fade: .45, add: true, alpha: .55, layer: 2 }); }
    }
    await wait(hurry ? 120 : 520);
    for (let x = 0; x < REELS; x++) {
      const here = rn.decoy.filter(q => q[0] === x);
      for (const [, r] of here) {
        const cl = cells[x][r], [px, py] = cellXY(x, r);
        cl.t = real[x][r]; model[x][r] = real[x][r]; cl.k = .35; cl.heat = 1;
        tw(cl, { k: 1 }, hurry ? 160 : 420, R.E.elastic); tw(cl, { heat: 0 }, hurry ? 200 : 560, R.E.out, 80);
        flash(px, py, 1.4); burst(px, py, 'fx-spark', 12, 1);
      }
      if (here.length) { S.emit('land', { col: x }); scene.shake = Math.max(scene.shake, 6); await wait(hurry ? 40 : 150); }
      else await wait(hurry ? 10 : 45);
    }
    for (const [x, r] of lows) if (!hidden.has(x * 16 + r)) tw(cells[x][r], { heat: 0 }, hurry ? 150 : 420, R.E.out);
    await wait(hurry ? 160 : 420);
  }
  async function iceIn(e) {
    S.emit('ice'); symPlay('M');
    for (const [x, r] of cellsOf('M')) {   // 05.12 one block of ice at a time
      await spot([[x, r]], 420);
      const [px, py] = cellXY(x, r), cl = cells[x][r];
      // the ice forms and shatters frame by frame (01.12, Lidor: the static ice shard picture read as cheap); a few shards still fly
      if (flip('seq-ice', px, py, L.cs * 1.7, hurry ? .4 : .75)) burst(px, py, 'fx-ice', 4, .8, { add: false, g: 900 }); else burst(px, py, 'fx-ice', 12, 1, { add: false, g: 900 });
      flash(px, py, 1); scene.shake = Math.max(scene.shake, 5);
      cl.t = e.s; model[x][r] = e.s; pop(cl, 1.3, 'k', 'kk');
      await wait(hurry ? 60 : 300); cl.hl = 0;
    }
    await wait(hurry ? 60 : 160);
  }
  async function quenchIn(e) {
    const bk = cellsOf('T'); await spot(bk); unspot(bk);
    S.emit('quench'); symPlay('T');
    const gone = new Set();
    for (let x = 0; x < REELS; x++) model[x].forEach((t, r) => { if (t === 'T' || LOWS.includes(symOf(t))) gone.add(x * 16 + r); });
    for (const k of gone) { const x = k >> 4, r = k & 15, [px, py] = cellXY(x, r); R.spawn({ img: 'fx-steam', x: px, y: py, vy: -70, w: L.cs * .95, s: .5, vs: 1.1, life: .6, fade: .45, alpha: .55, layer: 2 });   /* 05.12 (Lidor: the hot ingots in a puddle, take them off): only a soft puff of steam */ tw(cells[x][r], { a: 0, k: 1.2 }, hurry ? 80 : 220, R.E.in); }
    await wait(hurry ? 90 : 300);
    refill(gone, dec(e.add));
    await wait(hurry ? 150 : 380);
  }
  async function auroraIn(e) {
    const orb = cellsOf('N'); await spot(orb); unspot(orb);
    S.emit('aurora'); symPlay('N');
    scene.aurora = { a: 0, y: 0 };
    await tw(scene.aurora, { a: 1, y: .5 }, hurry ? 150 : 500, R.E.out);
    for (let x = 0; x < REELS; x++) model[x].forEach((t, r) => {
      if (t !== 'N' && symOf(t) !== e.s) return;
      const [px, py] = cellXY(x, r), cl = cells[x][r];
      cl.t = 'W'; model[x][r] = 'W'; pop(cl, 1.3, 'k', 'kk');
      R.spawn({ img: 'fx-aurora', x: px, y: py, w: L.cs * 1.3, s: .5, vs: 1.2, life: .7, fade: .4, add: true, layer: 2 });
    });
    await tw(scene.aurora, { a: 0, y: 1 }, hurry ? 150 : 500, R.E.in);
    scene.aurora = null;
  }
  async function splitIn() {
    S.emit('split'); symPlay('X');
    for (let x = 0; x < REELS; x++) {
      if (!model[x].includes('X')) continue;
      const rx = model[x].indexOf('X'), [hx, hy] = cellXY(x, rx);
      await spot([[x, rx]], 420); cells[x][rx].hl = 0;   // 05.12 one split at a time
      flash(hx, hy, 1.6); scene.shake = 10; burst(hx, hy, 'fx-spark', 14, 1.1);
      model[x].forEach((t, r) => {
        const cl = cells[x][r];
        if (t === 'X') { cl.t = 'W'; model[x][r] = 'W'; }
        else if (isReg(t)) { cl.t = DBL[t]; model[x][r] = DBL[t]; }
        else return;
        pop(cl, 1.25, 'k', 'kk');
      });
      await wait(hurry ? 60 : 300);
    }
    await wait(hurry ? 60 : 160);
  }
  async function pourIn() {
    S.emit('pour'); symPlay('P');
    for (let x = 0; x < REELS; x++) {
      const top = model[x].lastIndexOf('P'); if (top < 0) continue;
      await spot([[x, top]], 420); cells[x][top].hl = 0;   // 05.12 one pour at a time
      const willFill = model[x].every((t, r) => r <= top ? (t === 'P' || isReg(t) || isDbl(t) || t === 'W') : t === 'W');
      let lo = top; while (lo > 0 && (model[x][lo - 1] === 'P' || isReg(model[x][lo - 1]) || isDbl(model[x][lo - 1]) || model[x][lo - 1] === 'W')) lo--;   // 07.12 the cells it turns wild, from the pour down
      scene.banner[x] = 0; if (willFill) tw(scene.banner, { [x]: 1 }, hurry ? 160 : 620, R.E.out); else scene.pour[x] = { top, lo };
      for (let r = top; r >= 0; r--) {
        const t = model[x][r];
        if (!(t === 'P' || isReg(t) || isDbl(t))) continue;
        const [px, py] = cellXY(x, r), cl = cells[x][r];
        cl.t = 'W'; model[x][r] = 'W'; pop(cl, 1.2, 'k', 'kk');
        R.spawn({ img: 'fx-molten', x: px, y: py, w: L.cs * 1.1, s: .5, vs: 1.2, life: .5, fade: .3, add: true, layer: 2 });
        await wait(hurry ? 15 : 60);
      }
      if (scene.pour[x]) { await tw(scene.banner, { [x]: 1 }, hurry ? 160 : 520, R.E.out); }   // the smaller banner unrolls once its cells are wild
    }
    await wait(hurry ? 80 : 240);
  }
  async function sparkIn() {
    const gold = model.some(col => col.includes('Q'));
    S.emit(gold ? 'sparkGold' : 'spark'); symPlay('K'); if (gold) symPlay('Q');
    // 05.12 one spark at a time: each lights up alone, then bursts into its own block. The blocks are all taken from the board as
    // it landed (a spark inside another's block still makes its own), so the end is the book's board exactly
    const each = cellsOf('K', 'Q').map(([x, r]) => {
      const solo = model.map((col, c) => col.map((t, q) => (c === x && q === r ? t : '')));
      return { x, r, q: model[x][r] === 'Q', cells: sparkBlocks(solo, rows) };
    });
    for (const s of each) {
      await spot([[s.x, s.r]], 420); cells[s.x][s.r].hl = 0;
      const [px, py] = cellXY(s.x, s.r); flash(px, py, s.q ? 2.4 : 1.6); burst(px, py, 'fx-spark', s.q ? 26 : 16, s.q ? 1.4 : 1.1);
      scene.shake = s.q ? 18 : 10; scene.flash = s.q ? .3 : .12;
      for (const [x, r] of s.cells) {
        const t = model[x][r]; if (t === 'S' || t === 'Z' || t[0] === 'R' || t === 'W') continue;
        const cl = cells[x][r]; cl.t = 'W'; model[x][r] = 'W'; pop(cl, 1.3, 'k', 'kk');
      }
      await wait(hurry ? 60 : 320);
    }
    await wait(hurry ? 60 : 160);
  }
  // survivors settle to the bottom of each reel, the new symbols fall in on top (the same rule as the math)
  function refill(gone, add) {
    // 04.12 the cascade's fall is not even either: each reel falls at its own speed and a little after or before its neighbours
    for (let x = 0; x < REELS; x++) {
      const sp = hurry ? 1 : .8 + Math.random() * .45, cd = hurry ? 0 : Math.random() * 70;
      const keepM = [], keepC = [];
      model[x].forEach((t, r) => { if (!gone.has(x * 16 + r)) { keepM.push(t); keepC.push(cells[x][r]); } });
      const fresh = add[x] || [];
      model[x] = keepM.concat(fresh);
      cells[x] = keepC.concat(fresh.map((t, j) => newCell(t, Math.max(viewRows, rows[x]) + j + .5)));
      cells[x].forEach((cl, r) => { R.killTweens(cl); calm(cl); cl.a = 1; cl.hl = 0; cl.k = 1; if (cl.y !== r) fallTo(cl, r, (hurry ? 80 : quick ? 105 : 130) * Math.sqrt(Math.abs(cl.y - r)) * sp, cd + (r >= keepC.length ? (r - keepC.length) * (hurry ? 0 : 18) : 0), hurry ? .5 : .75); });
    }
    S.emit('drop');
    const rn = (add || []).flat().filter(t => t[0] === 'R'); if (rn.length) S.emit('rune', { mult: Math.max(...rn.map(runeOf)), when: .25 });
  }
  let cascade = 0;
  // 06.12 (Lidor: "a lightning or a spell that passes between all the symbols", painted in Higgsfield, round 30): a molten bolt
  // jumps from reel to reel along every win, left to right, each symbol of reel x tied to the nearest winner of reel x-1, and
  // a burst of sparks where it lands. Both are Kling clips on black (seq-bolt, seq-bolthit, tools/build-bolt.mjs), drawn added
  // (both load with the first pictures, about 220 KB: the first win of the session needs them)
  function boltChain(wins) {
    if (api.reduced || !R.img('seq-bolt')) return;
    const step = hurry ? .03 : quick ? .05 : .085, dur = hurry ? .26 : .42, seen = new Set(), hit = new Set();
    let n = 0;
    const hitAt = (x, r, at) => { const k = x * 16 + r; if (hit.has(k)) return; hit.add(k); const [px, py] = cellXY(x, r); flip('seq-bolthit', px, py, L.cs * 1.55, hurry ? .3 : .5, { add: true, at, rot: Math.random() * 6.28, alpha: .9 }); };
    for (const w of wins) {
      const by = []; for (const [x, r] of w.cells) (by[x] = by[x] || []).push(r);
      for (const r of by[0] || []) hitAt(0, r, 0);
      for (let x = 1; x < w.n; x++) for (const r of by[x] || []) {
        const prev = by[x - 1] || []; if (!prev.length) continue;
        const r0 = prev.reduce((b, q) => Math.abs(q - r) < Math.abs(b - r) ? q : b, prev[0]), key = (x - 1) * 256 + r0 * 16 + r;
        const at = (x - 1) * step;
        if (!seen.has(key) && n < 30) {
          seen.add(key); n++;
          const [ax, ay] = cellXY(x - 1, r0), [bx, by2] = cellXY(x, r), d = Math.hypot(bx - ax, by2 - ay);
          flip('seq-bolt', (ax + bx) / 2, (ay + by2) / 2, d * 1.08, dur, { h: Math.max(L.cs * .62, d * .32), rot: Math.atan2(by2 - ay, bx - ax), add: true, at, alpha: .95 });
        }
        hitAt(x, r, at + step * .8);
      }
    }
  }
  async function winIn(e) {
    const wins = e.w.map(([s, n, ways, m, pay]) => ({ s, n, ways, m, pay }));
    const gone = new Set();
    for (const w of wins) { w.cells = []; for (let x = 0; x < w.n; x++) model[x].forEach((t, r) => { if (t === w.s || t === DBL[w.s] || isWild(t)) { w.cells.push([x, r]); gone.add(x * 16 + r); } }); }
    for (const k of gone) cells[k >> 4][k & 15].hl = 1;
    boltChain(wins);
    for (const w of wins) symWin(w.s);
    // the worth of what won shows: the rune stones just flash, the gold-framed ones burst, the Sampo lid shakes the forge
    for (const w of wins) {
      const tier = TIER[w.s] || .96; if (tier < 1) continue;
      for (const [cx, r] of w.cells) { if (model[cx][r] !== w.s && model[cx][r] !== DBL[w.s]) continue; const [px, py] = cellXY(cx, r); flash(px, py, tier > 1.05 ? 1.5 : 1.1); burst(px, py, 'fx-spark', tier > 1.05 ? 14 : 8, tier > 1.05 ? 1.2 : .9); }
      scene.shake = Math.max(scene.shake, tier > 1.05 ? 14 : 7); if (tier > 1.05) scene.flash = Math.max(scene.flash, .3);
    }
    if ([...gone].some(k => isWild(model[k >> 4][k & 15]))) symWin('W');
    if ([...gone].some(k => model[k >> 4][k & 15][0] === 'R')) symWin('R');
    cascade++;
    const units = roundCtx ? roundCtx.units(e.win) : 0, x = roundCtx ? units / Math.max(1, roundCtx.amount) : 0;
    const rc = roundCtx ? roundCtx.cost : 1, bigX = 10 * Math.pow(rc, .588);
    S.emit(x >= bigX ? 'winB' : x >= 2 * rc ? 'winM' : 'winS');
    S.emit('melt', { step: cascade });
    // every symbol shows what it won, over its winning cells
    for (const w of wins) {
      const mx = w.cells.reduce((s, [cx]) => s + cx, 0) / w.cells.length, my = w.cells.reduce((s, [, cy]) => s + cy, 0) / w.cells.length;
      const [px, py] = cellXY(mx, my);
      label((w.m > 1 ? 'x' + w.m + ' ' : '') + money(roundCtx ? roundCtx.units(w.pay) : 0), px, py, L.cs * (w.m > 1 ? .42 : .34), { hold: 620 });
    }
    setTotal(roundCtx ? roundCtx.units(e.total) : 0); musicLevel();
    // he reacts to every win of a chain (30.11, Lidor: 'with many wins in a row he gets stuck': in a 19-win chain he stood in
    // his rest loop for 18 s, because only wins of 2x and more made him cheer): a strike on the anvil, a cheer for the bigger ones
    smithAct(x >= 2 ? 'smith-cheer' : 'smith-strike', x >= 2 ? 1.5 : 2.2);
    await wait(hurry ? 180 : quick ? 160 : 650);   // a little longer, so the clip's peak is seen before the cells melt
    if (e.capped) { await sampoMoment(); return; }
    // the winning cells melt in the forge
    for (const k of gone) {
      const cx = k >> 4, r = k & 15, cl = cells[cx][r], [px, py] = cellXY(cx, r);
      tw(cl, { k: 1.2, a: 0 }, hurry ? 80 : quick ? 120 : 200, R.E.in);
      if (!flip(BURSTS[(Math.random() * BURSTS.length) | 0], px, py, L.cs * 1.6, hurry ? .35 : .6) && !flip('seq-burst', px, py, L.cs * 1.6, hurry ? .35 : .6) && !flip('seq-molten', px, py - L.cs * .12, L.cs * 1.45, hurry ? .35 : .6))   /* the radial burst out of the symbol, no floor (Lidor 01.12) */ R.spawn({ img: 'fx-molten', x: px, y: py, w: L.cs * .9, s: .4, vs: 1.4, life: .45, fade: .25, add: true, layer: 2 });
      if (Math.random() < .6) R.spawn({ img: 'fx-spark', x: px, y: py, vx: (Math.random() - .5) * 260, vy: -160 - Math.random() * 200, g: 700, w: L.cs * .35, life: .6, add: true, layer: 2 });
    }
    scene.shake = Math.max(scene.shake, 3 + wins.length);
    // the bonuses' states
    if (st.spots) for (const k of gone) { const cx = k >> 4, r = k & 15; st.spots[cx][r] = Math.min(SPOT_CAP, st.spots[cx][r] ? st.spots[cx][r] * 2 : 2); }
    if (st.spots && gone.size) S.emit('spotUp', { mult: Math.max(...st.spots.flat()) });
    if (st.song) for (const w of wins) { st.song[w.s] = Math.min(SONG_CAP, st.song[w.s] * 2); st.songPop[w.s] = 1.6; tw(st.songPop, { [w.s]: 1 }, 420, R.E.elastic); S.emit('songUp', { mult: st.song[w.s] }); }
    if (st.kind === 'bellows') { st.heat += gone.size; S.emit('bellows'); }
    if ('grow' in e) {
      const gx = e.grow, r = rows[gx], [px, py] = cellXY(gx, r);
      // 05.12 (Lidor: "something pretty, with motion, that breaks"): the rock flares white-hot and shakes, then bursts into shards
      scene.rockHit = { x: gx, r, k: 0 }; await tw(scene.rockHit, { k: 1 }, quick ? 160 : 280, R.E.in); scene.rockHit = null;
      rockBreak(gx, r); rows[gx]++; S.emit('grow'); burst(px, py, 'fx-molten', 12, 1, { add: true }); flash(px, py, 1.4); scene.shake = Math.max(scene.shake, 11);
      if (!api.reduced) for (let i = 0; i < 16; i++) R.spawn({ img: 'fx-spark', x: px + (Math.random() - .5) * L.g.cw * .6, y: py + (Math.random() - .5) * L.g.ch * .6, vx: (Math.random() - .5) * 900, vy: -150 - Math.random() * 650, g: 1500, w: L.cs * (.08 + Math.random() * .1), life: .8, fade: .4, add: true, layer: 2 });
    }
    await wait(hurry ? 80 : quick ? 90 : 200);
    refill(gone, dec(e.add));
    await wait(hurry ? 160 : quick ? 200 : 380);
  }
  async function heatIn(e) {
    const [from, to] = UPGRADE[e.lv - 1];
    st.lv = e.lv; st.heat = e.heat; scene.heatPop = 1.5; tw(scene, { heatPop: 1 }, 500, R.E.elastic);
    S.emit('heatUp', { level: e.lv }); scene.flash = .25; scene.shake = 10;
    for (let x = 0; x < REELS; x++) model[x].forEach((t, r) => {
      if (t !== from && t !== DBL[from]) return;
      const cl = cells[x][r], [px, py] = cellXY(x, r);
      cl.t = t === from ? to : DBL[to]; model[x][r] = cl.t; pop(cl, 1.35, 'k', 'kk');
      R.spawn({ img: 'fx-molten', x: px, y: py, w: L.cs * 1.2, s: .5, vs: 1.3, life: .5, fade: .3, add: true, layer: 2 });
    });
    if (L.side) {   // the new symbol flashes on its step of the ladder beside the tube (05.12: not over the board's emblem)
      const tb = tubeBox(), gh = tb.mh * .585, gy = tb.my - tb.mh / 2 + tb.mh * .19, py = gy + gh * (1 - e.lv / HEAT.length) + gh * .04;
      label('', tb.ix, py, L.cs * .4, { img: 's-' + to, w: Math.max(tb.isz * 1.6, L.cs * .8), hold: 900 });
    }
    await waitSkip(hurry ? 200 : 900);
  }
  // the Sampo connects: the maximum win, at once
  async function sampoMoment() {
    S.emit('sampo'); scene.flash = 1; scene.shake = 30; symPlay('Z');
    for (let x = 0; x < REELS; x++) model[x].forEach((t, r) => { if (t === 'Z') { const [px, py] = cellXY(x, r); for (let q = 0; q < 3; q++) R.spawn({ img: 'fx-flash', x: px, y: py, w: W * .6, s: .3 + q * .2, vs: 1.2, life: 1.4, fade: .7, add: true, rot: q, vr: .4, layer: 2 }); } });
    await waitSkip(1200);
  }

  /* ---------- The bonuses ---------- */
  /* The big screens (bonus opening, total win, max win): the carved panel lands with a hit, molten cracks run across it
     while it is open, its lettering beats; PLAY / Space / a tap on the stage continues, and it goes on its own after
     `ms` so autoplay never stops on it. o: { kind: 'intro' | 'total' | 'max', title, spins, text, amount } */
  async function screen(o, ms) {
    await ensure(['panel', 'l-congrats', 'l-total', 'l-free', 'l-max', 'l-press', 'seq-crack'].concat(o.title ? [o.title] : []));
    const sc = { ...o, a: 0, s: .55, cracks: [], nextCrack: 0, amt: 0 };
    scene.screen = sc;
    const cel = document.querySelector('.ah-celeb');
    if (cel) { cel.textContent = o.kind === 'intro' ? (o.name + ' ' + o.spins + ' FREE SPINS') : 'TOTAL WIN ' + money(o.amount || 0); cel.classList.add('on'); }
    tw(sc, { a: 1 }, 260, R.E.out); await tw(sc, { s: 1 }, 520, R.E.back);
    scene.shake = Math.max(scene.shake, 14); scene.flash = Math.max(scene.flash, .35); S.emit('hammer');
    if (o.amount) { const stop = S.count(1.4 * (roundCtx ? roundCtx.speed() : 1), 2); await Promise.race([tw(sc, { amt: o.amount }, 1400, R.E.out), waitSkip(1400)]); sc.amt = o.amount; stop(); }
    await waitSkip(ms);
    await tw(sc, { a: 0, s: 1.08 }, 280, R.E.in);
    scene.screen = null; if (cel) cel.classList.remove('on');
  }
  function drawScreen() {
    const sc = scene.screen; if (!sc || sc.a <= .01) return;
    const pan = R.img('panel'); if (!pan) return;
    c.globalAlpha = sc.a * .72; c.fillStyle = '#05070d'; c.fillRect(0, 0, W, H); c.globalAlpha = 1;
    const pw = Math.min(W * (L.land ? .66 : .96), H * .92 * pan.width / pan.height) * sc.s, ph = pw * pan.height / pan.width;
    const cx = W / 2, cy = H * .48, top = cy - ph / 2;
    // light behind the panel turns slowly
    R.draw(c, 'fx-flash', cx, cy, pw * 1.35, { alpha: sc.a * (.35 + .1 * Math.sin(T * 3)), add: true, rot: T * .2 });
    c.globalAlpha = sc.a; c.drawImage(pan, cx - pw / 2, top, pw, ph); c.globalAlpha = 1;
    // molten cracks run across the stone window, one after another
    if (T > sc.nextCrack && !api.reduced) { sc.nextCrack = T + .22 + Math.random() * .3; sc.cracks.push({ x: cx + (Math.random() - .5) * pw * .6, y: top + ph * (.25 + Math.random() * .4), t0: T, s: pw * (.25 + Math.random() * .25), r: Math.random() * TAU }); }
    const seq = R.img('seq-crack');
    sc.cracks = sc.cracks.filter(k => T - k.t0 < .7);
    if (seq) for (const k of sc.cracks) {
      const f = Math.min(11, Math.floor((T - k.t0) / .7 * 12)), fw = seq.width / 12;
      c.save(); c.globalAlpha = sc.a * .9; c.globalCompositeOperation = 'lighter'; c.translate(k.x, k.y); c.rotate(k.r);
      c.drawImage(seq, f * fw, 0, fw, seq.height, -k.s / 2, -k.s / 2 * seq.height / fw, k.s, k.s * seq.height / fw); c.restore();
    }
    const beat = 1 + Math.sin(T * 5) * .02, a = sc.a;
    if (sc.kind === 'intro') {
      R.draw(c, sc.title, cx, top + ph * .2, pw * .66 * beat, { alpha: a });
      const nh = ph * .16, nw = R.textWidth(String(sc.spins), nh), fr = R.img('l-free'), fw2 = pw * .42;
      R.number(c, String(sc.spins), cx - fw2 / 2 - pw * .02, top + ph * .42, nh, { alpha: a });
      if (fr) R.draw(c, 'l-free', cx + nw / 2 + pw * .02, top + ph * .42, fw2, { alpha: a });
      if (sc.text) {
        c.save(); c.globalAlpha = a; c.fillStyle = '#fff3dc'; c.textAlign = 'center'; c.textBaseline = 'middle';
        const fz = Math.max(12, Math.round(ph * .045)); c.font = '600 ' + fz + 'px Outfit, sans-serif'; c.lineWidth = fz * .28; c.strokeStyle = '#1c0f07'; c.lineJoin = 'round';
        const words = sc.text.split(' '), lines = [], maxW = pw * .64; let ln = '';
        for (const w2 of words) { const t2 = ln ? ln + ' ' + w2 : w2; if (c.measureText(t2).width > maxW && ln) { lines.push(ln); ln = w2; } else ln = t2; }
        if (ln) lines.push(ln);
        lines.forEach((l2, i) => { const y = top + ph * .56 + i * fz * 1.3; c.strokeText(l2, cx, y); c.fillText(l2, cx, y); });
        c.restore();
      }
    } else {
      R.draw(c, 'l-congrats', cx, top + ph * .19, pw * .5, { alpha: a });
      R.draw(c, sc.kind === 'max' ? 'l-max' : 'l-total', cx, top + ph * .34, pw * .62 * beat, { alpha: a });
      const amt = sc.amt >= (sc.amount || 0) ? money(sc.amount || 0) : api.money(Math.round(sc.amt));
      R.number(c, amt, cx, top + ph * .54, ph * .14 * beat, { alpha: a });
    }
    // PRESS TO CONTINUE on a dark strip across the gold plaque, so it reads
    const pr = R.img('l-press');
    if (pr) { const lw = pw * .25, lh = lw * pr.height / pr.width, py = top + ph * .881;   /* 02.12 (Lidor): on the gold plate itself, measured from the picture */
      // 05.12 (Lidor: "what is this black background"): no dark strip; the words are engraved into the gold instead, dark with a light lower edge
      const eg = pressCut(pr), k = .8 + .2 * Math.sin(T * 4);
      c.save(); c.globalAlpha = a * .55 * k; c.drawImage(pr, cx - lw / 2, py - lh / 2 + Math.max(1, lh * .04), lw, lh);
      c.globalAlpha = a * k; c.drawImage(eg, cx - lw / 2, py - lh / 2, lw, lh); c.restore(); }
  }
  async function triggerIn(e) {
    const K = KIND[e.kind];
    await ensure([K.title, K.bg, 'meter']);
    loadClips();   // a bonus that lands: its clips load now
    S.emit('trigger', { kind: e.kind }); scene.flash = .7; scene.shake = 14; symPlay('S');
    for (let x = 0; x < REELS; x++) model[x].forEach((t, r) => { if (t === 'S') { const [px, py] = cellXY(x, r); cells[x][r].hl = 1; pop(cells[x][r], 1.4, 'k', 'kk'); burst(px, py, 'fx-spark', 14, 1.1); } });
    smithAct(R.vidOK('smith-bonus') ? 'smith-bonus' : 'smith-cheer', 1.2);
    await waitSkip(1100);
    st.kind = e.kind; st.heat = 0; st.lv = 0;
    document.body.classList.add('ah-fs');   // the phone hides the bonus cards and modes while a bonus plays: its gauges sit there
    st.song = e.kind === 'song' ? Object.fromEntries([...REG].map(s => [s, 1])) : null;
    st.spots = e.kind === 'grinds' ? rows.map(h => new Array(h).fill(0)) : null;
    scene.bg2 = K.bg; scene.bgA = 0; tw(scene, { bgA: 1 }, 900, R.E.inOut);
    S.music(e.kind, 0);
    if (e.kind === 'mountain') { viewRows = MAX_ROWS; layout(); }
    scene.spins = e.spins; scene.spinNow = 0; barBonus();
    await screen({ kind: 'intro', title: K.title, name: K.name, spins: e.spins, text: K.text }, 3600);
  }
  async function moreIn(e) {
    S.emit('more'); scene.spins += e.spins; scene.flash = .3; barBonus();
    { const k = spinsAt(); label('+' + e.spins, k.x, k.y + k.h * 1.6, k.h * 1.6, { hold: 900 }); }
    await waitSkip(hurry ? 300 : 1100);
  }
  async function fsEndIn(e) {
    const units = roundCtx ? roundCtx.units(e.total) : 0;
    S.emit('featureEnd', { good: !!roundCtx && units >= roundCtx.amount * (COST[roundCtx.mode] >= 100 ? COST[roundCtx.mode] : 20) });
    // a feature that ends in a big win is told by the emblems (celebrate); every other one gets the total-win screen
    const willCelebrate = roundCtx && (roundCtx.capped || roundCtx.winX >= tiersFor(roundCtx.cost)[0]);
    if (!willCelebrate) await screen({ kind: 'total', amount: units }, 2600);
    scene.spins = 0;
    await tw(scene, { bgA: 0 }, 700, R.E.inOut);
    scene.bg2 = null;
    if (viewRows !== 4) { viewRows = 4; layout(); }
    st.kind = null; st.song = null; st.spots = null; document.body.classList.remove('ah-fs'); barBonus();
    S.music('base', 0);
  }

  /* ---------- The round ---------- */
  function resetStage() {
    R.clearParts(); scene.flips = []; scene.flyers = []; scene.labels = []; scene.title = null; scene.eagle = null; scene.aurora = null; scene.screen = null; scene.banner = {}; scene.pour = {};
    scene.antic = {}; scene.frenzy = 0; scene.total = 0; scene.totalShow = false; scene.dark = 0; scene.flash = 0; scene.spins = 0; scene.spinNow = 0; scene.bg2 = null; scene.bgA = 0;
    st.kind = null; st.song = null; st.spots = null; st.heat = 0; st.lv = 0; cascade = 0; document.body.classList.remove('ah-fs'); barBonus();
    if (viewRows !== 4) { viewRows = 4; layout(); }
  }
  async function play(events, ctx) {
    roundCtx = ctx; busy = true; hurry = false; resetStage();
    document.body.classList.add('ah-busy');
    S.wake(); S.level(1); scene.mlv = 0;
    if (COST[ctx.mode] >= 100) { S.emit('buyConfirm'); S.loadRest(); loadClips(); }   // a bought bonus is long: its clips load at once (Lidor 02.12: started on THE BELLOWS, no animations)
    const kinds = events.filter(q => q.t === 'trigger').map(q => KIND[q.kind]);
    if (kinds.length) ensure(kinds.flatMap(k => [k.title, k.bg]));
    const cost = ctx.cost, feature = kinds.length > 0;
    quick = ctx.winX / cost < 1 && !feature;
    // 05.12 the forge frenzy comes only when the spin really brings something: a special, Ilmarinen's strike, a bonus, the Sampo,
    // or a chain of four wins and more (base game: ~1 spin in 9, measured on the books)
    events.forEach((e, i) => {
      if (!e || (e.t || e.type) !== 'spin') return;
      let wins = 0, hot = false;
      for (let j = i + 1; j < events.length; j++) {
        const q = events[j]; if (!q) continue; const t = q.t || q.type; if (t === 'spin') break;
        if (['ice', 'quench', 'aurora', 'split', 'pour', 'spark', 'strike', 'trigger', 'more'].includes(t)) hot = true;
        if (t === 'win') { wins++; if (q.capped) hot = true; }
      }
      e.rf = rfPick(e);
      e.bl = e.rf ? null : blPick(e);
      e.rn = e.rf || e.bl ? null : rnPick(e);
      e.hot = hot || wins >= 4;
      // 05.12 (Lidor: the slow tense fall "sometimes on a winning spin too"): about 1 winning spin in 6 that is not a frenzy
      let sh = 0; for (const ch of String(e.g)) sh = (sh * 33 + ch.charCodeAt(0)) >>> 0;
      e.slowWin = wins > 0 && !e.hot && sh % 6 === 0;
    });
    for (const e of events) {
      if (!e) continue;
      const t = e.t || e.type;
      if (t === 'spin') { cascade = 0; await spinIn(e); }
      else if (t === 'eagle') await eagleIn(e);
      else if (t === 'strike') await strikeIn(e);
      else if (t === 'ice') await iceIn(e);
      else if (t === 'quench') await quenchIn(e);
      else if (t === 'aurora') await auroraIn(e);
      else if (t === 'split') await splitIn(e);
      else if (t === 'pour') await pourIn(e);
      else if (t === 'spark') await sparkIn(e);
      else if (t === 'win') await winIn(e);
      else if (t === 'heat') await heatIn(e);
      else if (t === 'trigger') await triggerIn(e);
      else if (t === 'more') await moreIn(e);
      else if (t === 'fsEnd') await fsEndIn(e);
    }
    if (!ctx.winUnits && !feature && Math.random() < .12) smithAct('smith-upset', 1.5);    // now and then he sighs at an empty round (standard 4.4)
    if (scene.frenzy > .01) tw(scene, { frenzy: 0 }, 600, R.E.out);
    if (ctx.winUnits > 0 && ctx.winX < cost) S.emit('lossSmall');
    await celebrate(ctx.winUnits, ctx.winX, cost, ctx.capped);
    S.level(0);
    ctx.setWin(ctx.winUnits);
    busy = false; document.body.classList.remove('ah-busy');
    setTimeout(loadClips, 2000);   // in autoplay idle() never comes: the clips load after the first round anyway (Lidor 01.12: no animations in autoplay)
    restEnd = performance.now();
    return { feature };
  }

  /* ---------- 2x and up, below BIG WIN (standard 7.2): the ingot flares, Ilmarinen cheers, the amount rises over the board ---------- */
  async function midWin(units) {
    S.emit('winM'); smithAct('smith-cheer', 1.4);
    const k = totalAt(), b = L.g;
    scene.flash = Math.max(scene.flash, .3); scene.shake = Math.max(scene.shake, 6);
    for (let q = 0; q < 18; q++) setTimeout(() => R.spawn({ img: q % 3 ? 'fx-spark' : 's-I', x: k.x + (Math.random() - .5) * 40, y: k.y, vx: (Math.random() - .5) * 560, vy: -560 - Math.random() * 400, g: 1300, w: L.cs * (q % 3 ? .3 : .28), rot: Math.random() * 6, vr: (Math.random() - .5) * 10, life: 1.15, fade: .3, add: q % 3 !== 0, layer: 2 }), (hurry ? 10 : 40) * q);
    const l = { text: money(units), x: k.x, y: k.y, h: L.cs * .5, s: .4, a: 1 };
    scene.labels.push(l);
    const mx = b.ix + b.iw / 2, my = b.iy + b.ih * .45;
    await tw(l, { x: mx, y: my, s: 1.9 }, 480, R.E.back);
    S.emit('hammer'); scene.shake = Math.max(scene.shake, 5); flash(mx, my, 2.2);
    for (let q = 0; q < 8; q++) { const a = q / 8 * TAU; R.spawn({ img: 'fx-spark', x: mx, y: my, vx: Math.cos(a) * 420, vy: Math.sin(a) * 420, drag: .06, w: L.fw * .28, life: .7, fade: .4, add: true, layer: 2 }); }
    l.s = 2.2; tw(l, { s: 1.9 }, 300, R.E.elastic);
    await wait(650);
    await tw(l, { x: k.x, y: k.y, s: .5, a: .3 }, 380, R.E.in);
    scene.labels = scene.labels.filter(q => q !== l);
    scene.totalPop = 1.5; tw(scene, { totalPop: 1 }, 420, R.E.elastic);
    await wait(250);
  }

  /* ---------- The win moment (from the mode's price, standard 3.3 and 7.1) ---------- */
  async function celebrate(units, x, cost, capped) {
    const TIERS = tiersFor(cost);
    if (x < cost) { await wait(120); return; }   // the button is free again at once (Lidor 01.12: 'press faster after a round'); the effects play on                     // below the price: quiet
    let tier = -1; TIERS.forEach((t, k) => { if (x >= t) tier = k; });
    if (capped) tier = 3;
    if (tier < 0 && x >= 2 * cost) { await midWin(units); return; }
    if (tier < 0) {
      S.emit('winS'); smithAct('smith-cheer', 1.6);
      burst(totalAt().x, totalAt().y, 'fx-spark', 10, 1);
      scene.totalPop = 1.4; tw(scene, { totalPop: 1 }, 600, R.E.elastic);
      await wait(420);
      return;
    }
    // the big moment: the light is pulled in, the count climbs THROUGH the tiers (each lands with its own impact), the title
    // lives the whole time; the spin button or Space ends the current stage at once
    const top = tier, steps = TITLES.slice(0, top + 1), had = scene.totalShow;
    scene.totalShow = false;
    await ensure(steps);
    const sp = roundCtx ? roundCtx.speed() : 1, skip0 = skipReq;
    S.hold(.06); smithAct('smith-big', 1.1);
    await Promise.race([tw(scene, { dark: .5 }, 600, R.E.in), waitSkip(600)]); scene.dark = .5;
    const cel = document.querySelector('.ah-celeb');
    const t = { img: steps[0], s: .3, a: 1, oy: -H * .05, amount: 0, ns: 1, rot: -.05, exact: false, tier: 0, live: true };
    scene.title = t;
    const land = async k => {
      t.img = steps[k]; t.tier = k; t.s = .55; t.rot = (k % 2 ? .06 : -.06);
      tw(t, { s: 1, rot: 0 }, 380, R.E.back);
      scene.flash = .85; scene.shake = 16 + k * 7; scene.kick = 1; tw(scene, { kick: 0 }, 420, R.E.out);
      S.emit('bigWin', { tier: k + 1 }); S.emit('hammer');
      if (cel) { cel.textContent = TITLE_WORDS[k] + ' ' + money(units); cel.classList.add('on'); }
      tierFx(k, true);
      smithAct('smith-cheer', 1.2 + k * .15);
      await waitSkip(260);
      tierFx(k, false);
    };
    await land(0);
    const ends = [];
    for (let k = 0; k < top; k++) ends.push(Math.round(units * TIERS[k + 1] / Math.max(x, 1e-9)));
    ends.push(units);
    const SEG = capped ? [1000, 1000, 1000, 7000] : [2100, 1500, 1500, 1800];
    const p = { v: 0 }, total = ends.length;
    const stop = S.count(SEG.slice(0, total).reduce((s, v) => s + v, 0) / 1000 * sp, top);
    const grow = Math.sqrt(Math.min(x / cost, 50) / 50);
    let fountainAt = 0;
    const tick = () => {
      if (scene.title !== t) return;
      t.amount = Math.min(units, Math.round(p.v));
      const prog = p.v / Math.max(1, units);
      t.ns = .75 + .55 * grow * Math.min(1, prog * 1.4) + (prog > .65 && prog < 1 ? Math.sin(T * 18) * .05 : 0);
      if (T > fountainAt && !api.reduced && prog < 1) {
        fountainAt = T + Math.max(.015, .09 - .075 * prog * prog * prog);
        const imgs = ['s-I', 's-J', 'fx-spark', 's-H', 'fx-spark'];
        R.spawn({ img: imgs[(Math.random() * imgs.length) | 0], x: L.smith.x, y: L.smith.y - L.smith.h * .45, vx: (Math.random() - .3) * 800, vy: -700 - Math.random() * 500, g: 1500, w: L.cs * (.25 + Math.random() * .15), rot: Math.random() * 6, vr: (Math.random() - .5) * 12, life: 1.4, fade: .4, add: false, layer: 2 });
      }
      if (t.amount < units) requestAnimationFrame(tick);
    };
    tick();
    for (let k = 0; k < total; k++) {
      const done = tw(p, { v: ends[k] }, SEG[k], k === total - 1 ? R.E.out : R.E.lin);
      const skipped = await Promise.race([done.then(() => false), waitSkip(SEG[k] + 50)]);
      if (skipped) { R.killTweens(p); p.v = ends[k]; }
      if (k < total - 1) await land(k + 1);
    }
    stop(); S.countEnd(x / cost); p.v = units; t.amount = units; t.exact = true;
    t.ns = 1.35 * (.75 + .55 * grow); tw(t, { ns: .75 + .55 * grow }, 420, R.E.elastic); scene.shake = 14;
    if (capped) {                                                       // the max win: the Sampo grinds gold over the whole screen
      await ensure(['s-Z']);
      t.img = 's-Z'; t.s = .4; tw(t, { s: L.land ? .9 : .75 }, 500, R.E.back); scene.flash = 1; scene.shake = 34; S.emit('sampo');
      if (cel) cel.textContent = 'MAX WIN ' + money(units);
      for (let q = 0; q < 40; q++) setTimeout(() => R.spawn({ img: q % 3 ? 's-I' : 'fx-spark', x: Math.random() * W, y: -L.cs * .3, vx: (Math.random() - .5) * 80, vy: 200 + Math.random() * 300, g: 900, w: L.cs * (.3 + Math.random() * .2), rot: Math.random() * 6, vr: (Math.random() - .5) * 8, life: 2.4, fade: .5, layer: 2 }), q * 60);
      for (let q = 0; q < 8; q++) { if (await waitSkip(250)) break; }
    }
    await waitSkip(skipReq !== skip0 ? 500 : [2100, 2300, 2600, 3000][top]);
    await tw(t, { a: 0, s: .9 }, 300, R.E.in);
    scene.title = null; tw(scene, { dark: 0 }, 300); scene.tint = null; scene.totalShow = had; S.emit('bigEnd', { tier: top + 1 });
    const cel2 = document.querySelector('.ah-celeb'); if (cel2) cel2.classList.remove('on');
    S.hold(1);
  }
  // each tier its own fire: BIG sparks, MEGA molten splashes, EPIC a ring of sparks and aurora, LEGENDARY the northern lights fill the sky
  function tierFx(k, first) {
    const x = L.title.x, y = L.title.y, w = L.title.w;
    scene.tint = ['#ff7a1a', '#ff9a2a', '#7a5aff', '#3affb0'][k]; scene.tintA = .06 + k * .04;
    if (first) for (let q = 0; q < 3 + k * 2; q++) R.spawn({ img: 'fx-spark', s: .4, vs: 2.6, x: x + (Math.random() - .5) * w * .8, y: y + (Math.random() - .5) * w * .3, w: L.fw * (1.2 + Math.random() * (1 + k * .3)), life: .6, fade: .1, add: true, layer: 2 });
    if (k >= 1) for (let q = 0; q < (first ? 6 : 10) + k * 3; q++) R.spawn({ img: 'fx-molten', x: x + (Math.random() - .5) * w * .9, y: y + w * .12, vx: (Math.random() - .5) * 60, vy: -160 - Math.random() * 220, w: L.fw * (.4 + Math.random() * .4), s: .6, vs: .8, life: .9 + Math.random() * .4, fade: .5, add: true, layer: 2 });
    if (k >= 2) for (let q = 0; q < 24; q++) { const a = q / 24 * TAU; R.spawn({ img: 'fx-spark', x, y, vx: Math.cos(a) * (first ? 700 : 420), vy: Math.sin(a) * (first ? 700 : 420), drag: .04, w: L.fw * .35, life: 1, fade: .5, add: true, layer: 2 }); }
    if (k >= 3) for (let q = 0; q < 5; q++) R.spawn({ img: 'fx-aurora', x: W * (.1 + q * .2), y: H * .15, vx: (Math.random() - .5) * 40, w: W * .4, s: .6, vs: .4, rot: (Math.random() - .5) * .5, life: 2, fade: 1, add: true, alpha: .8, layer: 0 });
    if (!first && R.img('seq-spark')) for (let q = 0; q < 5; q++) setTimeout(() => flip('seq-spark', x + (Math.random() - .5) * w, y + (Math.random() - .5) * w * .3, L.fw * (1.2 + Math.random()), .6, { add: true, rot: Math.random() * 6 }), q * 90);
    else if (!first) for (let q = 0; q < 6; q++) R.spawn({ img: 'fx-steam', x: x + (Math.random() - .5) * w, y: y + w * .1, vx: (Math.random() - .5) * 120, vy: -60 - Math.random() * 80, w: L.fw * .9, s: .5, vs: .9, life: 1.2, fade: .8, alpha: .4, layer: 2 });
  }

  /* ---------- The bar: the studio's shared LZ.Bar (02.12, after Stake's "Poor bet UI bar"; wired in boot below) ----------
   * The game keeps only what stands beside the board: the painted bonus cards and the fire switch. */
  let bar = null, closeBuy = () => {};
  function buildBar() {
    const $ = id => document.getElementById(id), app = $('lzApp'), stage = $('lzStage');
    const box = (cls, kids) => { const d = document.createElement('div'); d.className = cls; kids.forEach(k => k && d.append(k)); return d; };
    app.classList.add('ah-app');
    const signs = box('ah-signs', []);
    document.querySelectorAll('.lz-feat').forEach(b => { b.classList.add('ah-sign'); b.dataset.card = b.dataset.mode; signs.append(b); });
    const modes = $('lzModes');
    // the replay's facts leave the hidden side panel and sit over the board
    // 02.12 "less, not more" (Hacksaw): one round BUY BONUS button beside the board; the cards and the fire switch open from it
    const buy = document.createElement('button'); buy.type = 'button'; buy.className = 'ah-buy'; buy.setAttribute('aria-haspopup', 'dialog'); buy.setAttribute('aria-expanded', 'false');
    buy.innerHTML = '<span class="ah-buyring"><b>BUY</b><b>BONUS</b><i></i></span><small>STOKE 3×</small>';   // 02.12 the mockup's round button: drawn in CSS
    const menu = box('ah-buymenu', []); menu.hidden = true; menu.setAttribute('role', 'dialog'); menu.setAttribute('aria-label', 'Buy a bonus');
    const head = document.createElement('div'); head.className = 'ah-buyhead'; head.innerHTML = '<b>BONUS</b>';
    const x = document.createElement('button'); x.type = 'button'; x.className = 'ah-buyx'; x.setAttribute('aria-label', 'Close'); x.textContent = '×'; head.append(x); menu.append(head);
    // 05.12 (Lidor: "when BUY BONUS is pressed all the symbols drop down, the board clears, and the bonuses show in the board"):
    // the symbols fall out of the board's bottom, the empty bed warms, and the cards rise inside it. Closed without buying, the
    // symbols fall back in reel by reel. A card that was pressed waits for its confirmation: a round brings its own board, and
    // "Not now" brings the old one back
    let opened = false, wantT = 0;
    const setOpen = (v, bought) => {
      buy.setAttribute('aria-expanded', v ? 'true' : 'false');
      if (v === opened) { menu.hidden = !v; return; }
      opened = v; const my = ++wantT;
      if (v) { boardOut(); setTimeout(() => { if (my === wantT) menu.hidden = false; }, api.reduced ? 0 : 420); return; }
      menu.hidden = true;
      if (!bought) { boardIn(); return; }
      const t0 = performance.now(), core = () => (window.LZ && LZ.state) || {};
      const id = setInterval(() => {
        if (my !== wantT || core().busy || busy) { clearInterval(id); if (my === wantT) tw(scene, { frenzy: 0 }, 400, R.E.out); return; }
        const confirm = document.getElementById('lzBuy');
        if ((!confirm || confirm.hidden) && performance.now() - t0 > 250) { clearInterval(id); boardIn(); }
      }, 120);
    };
    closeBuy = () => setOpen(false);
    buy.addEventListener('click', () => { S.emit('click'); setOpen(menu.hidden); });
    x.addEventListener('click', () => { S.emit('click'); setOpen(false); });
    document.addEventListener('pointerdown', e => { if (!menu.hidden && !menu.contains(e.target) && !buy.contains(e.target)) setOpen(false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') setOpen(false); });
    const holder = box('ah-stagebox', [signs, modes, $('lzReplay'), buy, menu]);
    stage.append(holder);
    if (modes) modes.querySelectorAll('button').forEach(b => b.addEventListener('click', () => { S.emit('click'); setTimeout(() => setOpen(false), 220); }));
    document.querySelectorAll('.lz-feat').forEach(b => b.addEventListener('click', () => { S.emit('buyOpen'); setOpen(false, true); }));
    replayCard();
  }
  // the buy menu's board: every symbol drops out of the bottom (the lowest of each reel first, reel after reel), the bed warms
  function boardOut() {
    if (busy) return;
    S.emit('spin');
    for (let x = 0; x < REELS; x++) cells[x].forEach((cl, r) => { R.killTweens(cl); tw(cl, { y: viewRows + 1.2 + r }, 300, R.E.in, x * 40 + r * 22); });
    tw(scene, { frenzy: .32 }, 500, R.E.out);
  }
  // and back: they fall in from above, reel by reel, each landing with its clang
  function boardIn() {
    if (busy) return;
    tw(scene, { frenzy: 0 }, 400, R.E.out);
    for (let x = 0; x < REELS; x++) {
      cells[x].forEach((cl, r) => { R.killTweens(cl); cl.y = r - viewRows - 1; cl.a = 1; tw(cl, { y: r }, 150, R.E.in, 60 + x * 75); });
      setTimeout(() => { if (busy) return; S.emit('land', { col: x }); cells[x].forEach(cl => pop(cl, 1.1, 'k', 'kk')); }, 210 + x * 75);
    }
  }
  // the bar's bonus box: the bonus' name and its spins
  const barBonus = () => { if (!bar) return; if (st.kind && scene.spins) bar.set({ state: 'bonus', bonus: { label: KIND[st.kind].name, value: scene.spinNow + ' / ' + scene.spins } }); else if (bar.state === 'bonus') bar.set({ state: 'ready' }); };
  function replayCard() {
    const P = (window.LZ && LZ.params) || {}; if (!P.replay) return;
    const bx = document.getElementById('lzReplay'); if (!bx) return;
    const social = !!(api && api.social) || /^(XSC|XGC|XEC|XRC|WRW)$/.test(String(P.currency || ''));
    const L0 = social ? ['Mode', 'Base Play', 'Feature Multiplier', 'Total Play Worth', 'Final Multiplier', 'Total Win'] : ['Mode', 'Base Bet', 'Cost Multiplier', 'Total Bet Cost', 'Payout Multiplier', 'Total Win'];
    const cardEl = document.createElement('dl'); cardEl.className = 'lz-facts ah-replay';
    const dd = L0.map(l => { const t = document.createElement('dt'); t.textContent = l; const d = document.createElement('dd'); d.textContent = '–'; const w = document.createElement('span'); w.className = 'ah-fact'; w.append(t, d); cardEl.append(w); return d; });
    const g = id => (document.getElementById(id) || {}).textContent || '–';
    const sync = () => {
      dd[0].textContent = g('lzRpMode'); dd[1].textContent = g('lzRpAmount'); dd[2].textContent = g('lzRpX'); dd[3].textContent = g('lzRpCost'); dd[4].textContent = g('lzRpMult');
      const a = LZ.state.amount, xv = parseFloat(g('lzRpMult').replace(/[^0-9.]/g, ''));
      dd[5].textContent = Number.isFinite(xv) && a ? api.winMoney(Math.round(a * xv)) : '–';
    };
    bx.querySelector('dl') && (bx.querySelector('dl').hidden = true);
    bx.append(cardEl);
    const mo = new MutationObserver(sync);
    ['lzRpMode', 'lzRpAmount', 'lzRpX', 'lzRpCost', 'lzRpMult'].forEach(id => { const el = document.getElementById(id); if (el) mo.observe(el, { childList: true, characterData: true, subtree: true }); });
    sync();
  }

  /* ---------- The intro: the forge at night, three carved planks ---------- */
  // 05.12 (Lidor chose "three small symbols on each plank"): every plank tells its feature with three of the game's own symbols,
  // in a loop: a win melts and new symbols fall in / a special flares and forges wilds / three embers light up one by one.
  // The planks start apart, so they do not all move at once. With reduced motion: one still picture each.
  function introStory(mini, kind, k) {
    const ims = [...mini.querySelectorAll('img')], intro = document.getElementById('lzIntro');
    const src = t => 'assets/s-' + t + '.webp', set = ts => ims.forEach((im, i) => { im.src = src(ts[i]); });
    const nap = ms => new Promise(r => setTimeout(r, ms));
    const an = (el, kf, ms, o) => el.animate(kf, Object.assign({ duration: ms, easing: 'ease-out', fill: 'forwards' }, o)).finished.catch(() => {});
    const clear = () => ims.forEach(im => im.getAnimations().forEach(a => a.cancel()));
    const gone = () => !intro || intro.hidden || intro.classList.contains('out');
    const HOT = 'brightness(1.45) drop-shadow(0 0 8px #ffb347)', OFF = 'grayscale(.9) brightness(.42)', LIT = 'brightness(1.1) drop-shadow(0 0 7px #ff8a2a)';
    const fall = (im, ms) => an(im, [
      { transform: 'translateY(-140%) scale(.92,1.14)', opacity: 0, filter: 'none', easing: 'cubic-bezier(.5,0,1,.55)' },
      { transform: 'translateY(0) scale(.94,1.1)', opacity: 1, offset: .62, easing: 'ease-out' },
      { transform: 'translateY(4%) scale(1.14,.84)', offset: .78, easing: 'ease-in-out' },
      { transform: 'translateY(-3%) scale(.97,1.04)', offset: .9 },
      { transform: 'none', opacity: 1, filter: 'none' }], 560, { delay: ms, easing: 'linear' });
    const forge = async (im, t, ms) => {   // white heat, then it is a new symbol and it pops back
      await nap(ms);
      await an(im, [{ filter: 'none', transform: 'none' }, { filter: 'brightness(3) saturate(.4)', transform: 'scale(1.18)' }], 160, { easing: 'ease-in' });
      im.src = src(t);
      await an(im, [{ filter: 'brightness(3) saturate(.4)', transform: 'scale(1.18)' }, { filter: HOT, transform: 'scale(.94)', offset: .5 }, { filter: 'brightness(1.15)', transform: 'none' }], 420);
    };
    const STORY = {
      // a symbol on three reels wins, melts, and new symbols fall into its place
      ways: { still: ['G', 'G', 'G'], steps: [['G', ['H', 'a', 'E']], ['E', ['c', 'I', 'b']], ['H', ['d', 'G', 'J']]], async run([w, next]) {
        set([w, w, w]); await nap(650);
        await Promise.all(ims.map((im, i) => an(im, [{ filter: 'none', transform: 'none' }, { filter: HOT, transform: 'scale(1.14)', offset: .45 }, { filter: HOT, transform: 'scale(1.06)' }], 420, { delay: i * 90 })));
        await nap(380);
        await Promise.all(ims.map((im, i) => an(im, [{ filter: HOT, transform: 'scale(1.06)', opacity: 1 }, { filter: 'brightness(2.6) sepia(1) saturate(3)', transform: 'translateY(30%) scale(1.1,.45)', opacity: 0 }], 360, { delay: i * 60, easing: 'ease-in' })));
        set(next); await Promise.all(ims.map((im, i) => fall(im, i * 110)));
        await nap(1500);
      } },
      // a special flares, and it and its neighbours are forged into wilds, from the middle out
      wild: { still: ['a', 'K', 'c'], steps: [['K', ['a', 'c']], ['P', ['d', 'b']], ['Q', ['E', 'G']], ['N', ['b', 'b']]], async run([m, [l, r]]) {
        set([l, m, r]); await nap(600);
        an(ims[0], [{ filter: 'none' }, { filter: 'brightness(.6)' }], 300); an(ims[2], [{ filter: 'none' }, { filter: 'brightness(.6)' }], 300);
        await an(ims[1], [{ filter: 'none', transform: 'none' }, { filter: HOT, transform: 'scale(1.2)', offset: .55 }, { filter: HOT, transform: 'scale(1.1)' }], 520);
        await nap(300);
        await Promise.all([forge(ims[1], 'W', 0), forge(ims[0], 'W', 150), forge(ims[2], 'W', 150)]);
        await nap(1600);
      } },
      // three embers light up one by one, then burn together: the bonus opens
      embers: { still: ['S', 'S', 'S'], steps: [0], async run() {
        set(['S', 'S', 'S']); ims.forEach(im => an(im, [{ filter: OFF, transform: 'scale(.9)' }, { filter: OFF, transform: 'scale(.9)' }], 1));
        await nap(500);
        for (const im of ims) {
          an(im, [{ filter: OFF, transform: 'scale(.9)' }, { filter: 'brightness(1.9) drop-shadow(0 0 12px #ff8a2a)', transform: 'scale(1.22)', offset: .4 }, { filter: LIT, transform: 'none' }], 560);
          await nap(430);
        }
        await nap(350);
        await Promise.all(ims.map(im => an(im, [{ filter: LIT, transform: 'none' }, { filter: 'brightness(1.8) drop-shadow(0 0 16px #ffb347)', transform: 'scale(1.14)', offset: .35 }, { filter: LIT, transform: 'none' }], 900)));
        await nap(1100);
        await Promise.all(ims.map(im => an(im, [{ filter: LIT, transform: 'none' }, { filter: OFF, transform: 'scale(.9)' }], 500)));
      } },
    };
    const st = STORY[kind]; if (!st) return;
    set(st.still);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { if (kind === 'embers') ims.forEach(im => { im.style.filter = LIT; }); return; }
    (async () => {
      await nap(400 + k * 900);
      for (let n = 0; !gone(); n++) { clear(); await st.run(st.steps[n % st.steps.length]); }
    })();
  }
  function buildIntro(cards) {
    const intro = document.getElementById('lzIntro'), bx = document.getElementById('lzIntroCards');
    if (!intro || !bx) return;
    intro.classList.add('ah-intro');
    bx.hidden = false;
    bx.replaceChildren(...cards.map((cd, k) => {
      const d = document.createElement('div'); d.className = 'ah-icard';
      const mini = document.createElement('div'); mini.className = 'ah-mini';
      for (let i = 0; i < 3; i++) { const c = document.createElement('i'); c.className = 'ah-cell'; const im = document.createElement('img'); im.alt = ''; c.append(im); mini.append(c); }
      const tx = document.createElement('div'); const b = document.createElement('b'); b.textContent = cd.title; const s = document.createElement('span'); s.textContent = cd.text;
      tx.append(b, s); d.append(mini, tx); introStory(mini, cd.story, k); return d;
    }));
    const keep = document.createElement('label'); keep.className = 'ah-skip';
    keep.innerHTML = '<input type="checkbox" id="ahSkip"> Do not show this again';
    document.querySelector('.lz-intro-in').append(keep);
    let skip = false; try { skip = localStorage.getItem('ah-skip-intro') === '1'; } catch (e) { /* private mode */ }
    document.getElementById('ahSkip').checked = skip;
    document.getElementById('ahSkip').addEventListener('change', e => { try { localStorage.setItem('ah-skip-intro', e.target.checked ? '1' : '0'); } catch (er) { /* ignore */ } });
    if (skip) intro.classList.add('ah-short');
  }

  /* ---------- Rules ---------- */
  const xs = n => (n / 100).toFixed(2).replace(/\.?0+$/, '') + '×';
  const payRows = [...HIGHS].reverse().concat([...LOWS].reverse()).map(s => '<tr><td>' + NAMES[s] + '</td>' + PAY[s].map(v => '<td>' + xs(v) + '</td>').join('') + '</tr>').join('');
  const RULES = `
    <h3>How to play</h3>
    <p>Choose a play amount and press PLAY. The board has 6 reels of 4 rows. <b>A symbol wins when it lands on 3 or more reels in a row, starting from the leftmost reel</b>, anywhere on each reel. The number of ways is the number of that symbol (wilds included) on each of those reels, multiplied together: up to 4,096 ways. The win is the play amount × the value below × the number of ways. Every symbol that wins is counted. The round is decided by the game server when you press PLAY.</p>
    <table><thead><tr><th>Symbol</th><th>3 reels</th><th>4 reels</th><th>5 reels</th><th>6 reels</th></tr></thead><tbody>${payRows}</tbody></table>
    <p><b>Cascades:</b> after a win, every winning symbol and every wild that took part melts away. The symbols above fall down and new ones fall in from the top. This goes on until nothing wins.</p>
    <h3>Wilds</h3>
    <p><b>The glowing ingot</b> is a wild: it stands in for every symbol. A way must have at least one real symbol to win.</p>
    <p><b>Burning rune</b>: a wild with a multiplier from ×2 to ×1,000. A win that uses one or more burning runes is multiplied by the sum of their multipliers.</p>
    <p><b>The Sampo</b>: a wild. A win that uses it wins the maximum win, 25,000× the play amount, at once.</p>
    <h3>The forge's specials</h3>
    <p>When symbols land, the specials work in this order:</p>
    <ul>
      <li><b>Louhi's eagle</b> can swoop on any spin: it takes one wild or special from the board, and a regular symbol falls into its place.</li>
      <li><b>Ilmarinen strikes</b> on a regular spin now and then: 2 to 5 regular symbols turn into wilds.</li>
      <li><b>Reforge</b>: when it lands, Ilmarinen strikes its reel and the whole reel, the reforge too, is forged again into new symbols.</li>
      <li><b>Ice</b>: every block of ice breaks into the same symbol.</li>
      <li><b>Quench</b>: steam removes the quench and every ornament (low symbol). Only high symbols fall into the gaps.</li>
      <li><b>Northern lights</b>: every symbol of one kind on the board becomes a wild.</li>
      <li><b>Split</b>: every regular symbol on its reel becomes a <b>double</b>, which counts as 2 of that symbol for ways. The split becomes a wild.</li>
      <li><b>Pour</b>: molten iron turns its own cell and every cell below it on its reel into wilds.</li>
      <li><b>Spark</b> bursts into a 2 × 2 block of wilds, <b>golden spark</b> into a 3 × 3 block (kept inside the board). Embers, runes and the Sampo stay.</li>
    </ul>
    <h3>Embers: four bonuses</h3>
    <p>Embers land on regular spins, at most one per reel, and stay through the cascades. At the end of the spin <b>3 embers start THE BELLOWS, 4 RUNE SONG, 5 COPPER MOUNTAIN and 6 THE SAMPO GRINDS</b>, each with 10 free spins. 3 embers on a free spin give 5 more spins, up to 30 in all.</p>
    <p><b>THE BELLOWS:</b> every symbol that melts heats the forge. At 12, 30, 55 and 90 melted symbols an ornament is forged into a high symbol for the rest of the bonus: star into bellows, knot into silver eagle, spiral into forged sword, tree into silver moon.</p>
    <p><b>RUNE SONG:</b> every symbol has its own multiplier, starting at ×1. Each win of a symbol is multiplied by it, then the multiplier doubles, up to ×1,024. Ornaments are rarer in this bonus.</p>
    <p><b>COPPER MOUNTAIN:</b> every cascade that wins carves one reel a row higher, up to 8 rows. The reels stay tall for the whole bonus.</p>
    <p><b>THE SAMPO GRINDS:</b> every spot where a symbol wins gets a ×2 multiplier, which doubles each time a win uses that spot again, up to ×128. A win is multiplied by the sum of the multipliers under its symbols. The spots stay for the whole bonus.</p>
    <h3>Modes</h3>
    <p><b>STOKE THE FIRE</b> (3× the play amount for each spin): the embers land about 5 times as often.</p>
    <p><b>THE BELLOWS feature</b> (${COST.bellows}×), <b>RUNE SONG feature</b> (${COST.runesong}×) and <b>COPPER MOUNTAIN feature</b> (${COST.mountain}×): the spin lands exactly 3, 4 or 5 embers and the bonus starts. Each asks for confirmation and shows the price first. THE SAMPO GRINDS comes only from 6 embers.</p>
    <h3>Win cap</h3>
    <p>The most a single round can win is 25,000× the play amount. When the total reaches it, the round ends at 25,000×.</p>`;
  const introCards = [
    { img: 's-S', story: 'ways', title: '4,096 WAYS · CASCADES', text: 'Land a symbol on 3+ reels from the left. Winners melt and new symbols fall in.' },
    { img: 's-W', story: 'wild', title: 'THE FORGE\'S SPECIALS', text: 'Runes, sparks, pours, splits and northern lights forge wilds. The reforge forges its whole reel anew.' },
    { img: 's-Z', story: 'embers', title: '4 BONUSES', text: '3 to 6 embers open THE BELLOWS, RUNE SONG, COPPER MOUNTAIN or THE SAMPO GRINDS.' },
  ];

  /* ---------- Boot ---------- */
  const LATER = ['bg-bellows', 'bg-song', 'bg-mountain', 'bg-grinds', 't-big', 't-mega', 't-epic', 't-legend', 'w-big', 'w-mega', 'w-epic', 'w-legend', 'panel', 'l-congrats', 'l-total', 'l-free', 'l-max', 'l-press', 'seq-crack', 'seq-molten', 'seq-spark', 'seq-steam', 'seq-ice', 'seq-burst', 'seq-burst2', 'seq-burst3', 'meter', 'fx-steam', 'fx-aurora', 't-bellows', 't-song', 't-mountain', 't-grinds', 'bar', 'fx-ice', 'fx-molten', 'smith-still', 'plank', 'b-play', 'b-round', 'b-minus', 'b-plus'];   // eagle-hd loads with the first pictures (01.12: a stolen WILD flew with no eagle)   // bar: old art, not drawn any more; ice and molten: only after a special lands (the first load stays under 8MB, 28.11)   // 07.12 wild-reel left this list: the banner hangs over every pour now, from the first round (round 34)
  if (innerWidth / Math.max(1, innerHeight) >= 1.15) LATER.push('bg-tall');   // the phone background only for a phone
  const GONE = ['frame', 'anvil', 'smith-v2', 'smith-hd', 'smith-still', 'hero-body', 'hero-blink', 'hero-shout', 'hero-k-windup', 'hero-k-impact', 'hero-k-cheer', 'hero-still'];   // 04.12 the code-moved smith is gone: his clips (hero-hd)   // 02.12 "less, not more": the carved frame and the smith are not drawn any more
  for (const n of GONE) { const i = LATER.indexOf(n); if (i >= 0) LATER.splice(i, 1); }
  const ASSET_NAMES = Object.keys(A).filter(n => !LATER.includes(n) && !GONE.includes(n));
  let laterP = null, idleOnce = false;
  const later = () => laterP || (laterP = (S.loadRest(), R.load(LATER.filter(n => A[n]))));
  const ensure = names => { const miss = names.filter(n => !R.img(n) && A[n]); return miss.length ? R.load(miss) : Promise.resolve(); };

  LZ.boot({
    id: 'anvil-heart', title: 'Anvil Heart', tagline: 'Strike the anvil. Forge the Sampo.', rtp: '96.30',
    layout: 'bar', shell: 2, celebrate: false,
    logo: '<img src="assets/logo.webp" alt="Anvil Heart">',
    modes: [
      { name: 'base', label: 'NORMAL', cost: 1, maxWin: CAP_X, note: '1×' },
      { name: 'stoke', label: 'STOKE THE FIRE', cost: 3, maxWin: CAP_X, note: '3×' },
      { name: 'bellows', kind: 'feature', label: 'THE BELLOWS', cost: COST.bellows, maxWin: CAP_X, blurb: 'The spin lands 3 embers: THE BELLOWS starts with 10 free spins. Every win heats the forge and forges ornaments into high symbols.', confirmTitle: 'Pump the bellows?', confirmLabel: 'Start' },
      { name: 'runesong', kind: 'feature', label: 'RUNE SONG', cost: COST.runesong, maxWin: CAP_X, blurb: 'The spin lands 4 embers: RUNE SONG starts with 10 free spins. Every symbol\'s multiplier doubles each time it wins.', confirmTitle: 'Sing the runes?', confirmLabel: 'Start' },
      { name: 'mountain', kind: 'feature', label: 'COPPER MOUNTAIN', cost: COST.mountain, maxWin: CAP_X, blurb: 'The spin lands 5 embers: COPPER MOUNTAIN starts with 10 free spins. Every win carves a reel higher, up to 8 rows.', confirmTitle: 'Open the mountain?', confirmLabel: 'Start' },
    ],
    modeGroupLabel: 'Fire', featureName: 'a bonus', statLabel: 'Bonuses',
    playLabel: 'PLAY', busyLabel: 'PLAYING',
    introCards, rules: RULES,
    preload: ['assets/logo.webp', 'assets/bg-wide.jpg', 'assets/digits.webp'],
    async mount(stage, a) {
      api = a; S.init(a);
      R.setSpeed(() => (roundCtx ? roundCtx.speed() : 1));
      cv = document.createElement('canvas'); cv.className = 'ah-canvas';
      stage.append(cv); c = cv.getContext('2d');
      document.addEventListener('visibilitychange', () => S.pause(document.hidden));
      cv.addEventListener('pointerdown', () => { if (scene.screen) skipReq++; });   // PRESS TO CONTINUE: a tap on the big screens only
      document.addEventListener('keydown', e => { if (e.code === 'Space' && busy && !e.repeat && spaceOK()) { skipReq++; } });
      const sb = document.createElement('div'); sb.className = 'ah-smithbox'; sb.setAttribute('aria-hidden', 'true'); stage.append(sb);
      const cel = document.createElement('div'); cel.className = 'ah-celeb'; cel.setAttribute('role', 'status'); cel.setAttribute('aria-live', 'polite'); stage.append(cel);
      buildBar(); buildIntro(introCards);
      await R.load(ASSET_NAMES);
      // 02.12 stage 4: the new clips (tools/build-video.mjs): the smith with his anvil, the eagle, every symbol
      smith = VH() ? R.makeActor('hero', { idle: 'hero-idle' }) : null;   // 04.12 the smith v3 in real clips (02.12-04.12: none, then code-moved poses)   // 02.12: three clips; a move with no clip (cheer, sigh, tension, greeting) is a drawn pose of his still
      // 04.12: no eagle any more (Lidor), its clip is not loaded

      for (const k of ANIM) symA[k] = R.makeActor('sym' + k, { later: ['sym' + k + '-win'] });
      // at rest the symbols take turns (Lidor 29.11: 'not all of them all the time, with some order'): one symbol at a time,
      // from the plaques up to the treasures and the specials, each plays its clip on all its cells, then a short pause
      const ORDER = 'RPKQXTNMW';   // the plaques and the high symbols loop on their own (below); the specials take turns
      // the tree (d), the purple knot (b) and the green spiral (c) play almost in a loop: again 0.6 s after each ends (Lidor 01.12)
      const idleSince = {};
      setInterval(() => {
        if (document.hidden) return;
        const on = new Set(model.flat().map(kOf)), now = performance.now();
        if (performance.now() < slowUntil) return;   // a slow device: no idle loops for a while
        if (busy) return;   // during a round the idle loops start no new clips: the wins and the smith get the decoder (Lidor 02.12: stutter with many animations)
        for (const k of LOOPK) {
          const a = symA[k]; if (!a || !R.vidOK('sym' + k + '-win')) continue;
          if (a.busy()) { idleSince[k] = 0; continue; }
          if (!idleSince[k]) { idleSince[k] = now + ('JIHGFE'.includes(k) ? Math.random() * 5000 : 0); continue; }   // the highs drift apart, so they never move all at once
          if (on.has(k) && now - idleSince[k] > LOOPGAP[k]) { idleSince[k] = 0; a.play('sym' + k + '-win', false, 1); }
        }
      }, 150);
      let restKey = null, restAt = 0, restI = -1;
      setInterval(() => {
        if (busy || document.hidden) { restAt = performance.now(); return; }
        if (performance.now() - restAt < (performance.now() < slowUntil ? 9000 : 3000)) return;   // a new kind every 3 s, in order (Lidor 30.11: 'nothing works here')
        const on = new Set(model.flat().map(kOf));
        for (let n = 1; n <= ORDER.length; n++) {
          const k = ORDER[(restI + n) % ORDER.length];
          if (on.has(k) && symA[k] && !symA[k].busy() && R.vidOK('sym' + k + '-win')) { restI = (restI + n) % ORDER.length; restKey = k; restAt = performance.now(); symPlay(k, 1.4); return; }
        }
      }, 250);
      // a wave of light runs across the board at rest (Lidor 01.12): column by column, left to right, every cell lifts a little
      // under a golden glint. Every 6.5 s; the symbols' own clips still wake one kind at a time, now every 3 s
      let waveAt = 0;
      setInterval(() => {
        if (busy || document.hidden) return;
        const now = performance.now();
        if (now - restEnd < 1500 || now - waveAt < 6500) return;   // the first wave 1.5 s after a round (Lidor 01.12: quick players never saw it), then every 6.5 s
        waveAt = now;
        for (let x = 0; x < REELS; x++) setTimeout(() => {
          if (busy) return;
          cells[x].forEach((t, r) => { if (!t.t || t.a < .9 || r >= Math.min(rows[x], viewRows)) return; setTimeout(() => { pop(t, 1.07, 'k', 'kk'); const [px, py] = cellXY(x, r); R.spawn({ img: 'fx-flash', x: px, y: py, w: L.cs * 1.5, s: .4, vs: 1.4, life: .45, fade: .35, add: true, alpha: .3, layer: 2 });   /* 02.12: quieter (Hacksaw's restraint) */ }, r * 45); });
        }, x * 140);
      }, 250);
      // the first board: a calm one to look at before the first PLAY (no ways on it)
      const g0 = Array.from({ length: REELS }, (_, x) => Array.from({ length: 4 }, (_, r) => [...REG][(x * 3 + r * 7 + (x * r) % 4) % 10]));
      g0[2][1] = 'S'; g0[4][3] = 'R10';
      setBoard(g0);
      new ResizeObserver(() => layout()).observe(stage);
      layout(); requestAnimationFrame(frame);
    },
    play,
    reset() { busy = false; document.body.classList.remove('ah-busy'); resetStage(); },
    // first load (fix #17): everything that is not needed for the first round comes after it, in steps
    idle() { if (!idleOnce) { idleOnce = true; setTimeout(loadClips, 2000);   // the clips 2 s after the first round (was 6 s; Lidor 29.11: they started late). Not at once: the first round stays within 8MB
      // each clip is played once, unseen, while nothing happens: its decoder starts, so its first real play starts at once
      const warmed = new Set(); let warming = false;
      const warmTick = setInterval(() => {
        if (warming || busy || document.hidden) return;
        const k = Object.keys(symA).find(k => !warmed.has(k) && R.vidOK('sym' + k + '-win'));
        if (!k) { if (warmed.size >= Object.keys(symA).length) clearInterval(warmTick); return; }
        warmed.add(k); warming = true; symA[k].warm('sym' + k + '-win').then(() => { warming = false; });
      }, 300); setTimeout(() => { S.loadRest(); if (eagleA && eagleA.loadLater) eagleA.loadLater(); }, 9000); setTimeout(later, 12000); } roundCtx = null; },
    onStart() { setTimeout(() => { if (!busy) smithAct('smith-intro'); }, 700); S.wake(); S.loadFirst(); S.start(); S.ambience(true); setTimeout(() => { if (!busy) loadClips(); }, 10000); /* 10 s after entering, if no round is playing then (a round in play loads them as it ends): loading in the middle of a round made it stutter (02.12) */ for (const k of 'abcd') if (symA[k] && symA[k].loadLater) symA[k].loadLater();   /* the four iron plaques' clips at once (0.6 MB): the board moves from the first look (Lidor 01.12) */ setTimeout(() => { S.loadRest(); later(); }, 30000); },
    onSound(on) { if (on) { S.wake(); S.ambience(true); S.music(st.kind || 'base', 0); } },
    onMode(m) { document.body.classList.toggle('ah-stoke', m === 'stoke'); },
  });
  // the shared bet bar (LZ.Bar, approved for every game 02.12): only the accent is ours, the forge's gold
  let lastAmt = LZ.state && LZ.state.amount;
  bar = LZ.Bar.attachShell({
    accent: '#e6b65c',
    onLayout: () => { if (cv) layout(); },
    // tapping spin while a round plays hurries it, as the old bar's invisible layer did
    onSpin: () => { if (busy) skipReq++; S.emit('click'); closeBuy(); },
    onTurbo: () => S.emit('click'), onAuto: () => S.emit('click'), onSound: () => S.emit('click'),
    onAmount: v => { const lv = LZ.state.levels || [], i = lv.indexOf(v); S.emit(v > lastAmt ? 'betUp' : 'betDown', { level: lv.length > 1 ? i / (lv.length - 1) : 0 }); lastAmt = v; },
  });
})();
