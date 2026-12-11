/* Last Step: the stage and the playback of a round. The shell (lz-core.js) owns the wallet, controls, rules and
 * settlement; this file only draws the temple and replays the events of a book. Nothing here decides a result.
 * Scene: PixiJS v8 (vendor/pixi.min.js); numbers and tables come from rules-data.js, which tools/sync-rules.mjs writes
 * from the math. Layout (2026-11-21, after the user's reference shots): the board is a smaller window in a gilded frame
 * over a painted hall; the explorer (explorer-rig.js) stands outside it on a ledge and reacts, and his monkey
 * (monkey-rig.js) hops on the tiles. The controls are a bar inside the picture, under the board. */
(() => {
  'use strict';
  const PIXI = window.PIXI, R = window.LS_RULES, ART = window.LS_ART;
  const MODE = Object.fromEntries(R.modes.map(m => [m.name, m]));
  const W = 1600, H = 900;                         // logical scene size (16:9)
  const N = R.tiles;
  // Bridge geometry, fitted to bg-temple: the rock ledge on the left ends at x 190, the idol ledge starts at 1338.
  const X0 = 360, X1 = 1400, TW = (X1 - X0) / N, TOP = 486;   // the bridge meets both rock ledges (no gap)
  const tileX = i => X0 + (i - 0.5) * TW;          // centre of tile i (1..12); tile 0 = the left ledge
  const START_X = X0 - 58, IDOL_X = X1 + 105, HOST_X = X0 - 200;   // HOST_X: where the explorer stands, behind the monkey
  const GOLD = 0xE9B949, JADE = 0x2FE08C, FLAG_H = 128;
  const NUM = { stone: '#9DB3A7', bronze: '#F0A860', gold: '#FFDA72' };

  let api, app, scene, cam, bg, bgV, world, vaultWorld, fxLayer, hud, monkey, rig, beanie, flagS, idolS, idolGlow;
  let tiles = [], gtiles = [], tex = {}, mode = 'flag4', torches = [], mist = [], dust = [], sparks = [];
  let follow, ui = {}, speedFn = () => 1, skipBig = null, inVault = false, shakeT = 0, shakeAmp = 0;
  const tweens = new Set();
  // the living temple, the cliffs and the explorer's treasure (2026-11-20, from the user's notes)
  let bgMid, shimmerT = 0, vLedge, bgLayer, templeFx, ground, cliffL, cliffR, fore, pile, pileLevel = 0, idleT = 0, nextWave = 7;
  const embers = [], drops = [], rays = [], backFog = [], vines = [], coins = [];
  const RIG_S = 0.31, RIG_S_VAULT = 0.36;          // the monkey on the bridge (his drawing is about 487 px tall)
  // outside the board: the hall, the frame, the explorer and the coins that fly from the board into his pack
  let outer, hallBg, hallFx, maskG, frameC, framePieces = [], hostC, hrig, topFx, WIN = { x: 0, y: 0, w: 1, h: 1 }, HS = 0.5, full, appEl;
  const motes = [];
  // math v2 (2026-11-26): the relics on the bridge, the idol with blazing eyes, the rope the monkey carries
  let relicS = [], gazeS = null, ropeTag = null, curGaze = 0, torchFlare = 0;
  // 2026-11-28 (the user: "the amount of money should be on the screen, it is not the clearest"; catalog item 20): the round's
  // running win in money rides over the monkey's head, and the plaque shows it in money with the × under it
  let curCtx = null, moneyTag = null, hurryOn = false;
  // the tension gauge (2026-11-28, the user: "there has to be a tension meter, building tension... it is a casino game")
  const meter = { v: 0, to: 0, tier: -1, k: 0, shown: -1, near: false, vig: -1 };
  let loadRest = () => {}, restLoaded = false;      // the clips and sounds that wait until after the first round
  // the frame image (board-frame, 1353 x 760 after the build): its opening and the size of a corner piece, in its px
  const FR = { l: 68, t: 71, r: 69, b: 72, edge: 12, c: 110 };
  // where the explorer stands in bg-hall: the top of the jade ledge (share of the image height) and its right end
  const LEDGE = { y: 0.72, r: 0.41 };
  const CLIFF_TOP = 0.035;                          // the walkable top of a cliff image, as a share of its height
  // where the top of his backpack is in each drawing (rig px from the feet), so the treasure pile sits on it
  const PACK = { idle: [-76, -384], blink: [-76, -384], hop: [-53, -354], wave: [-85, -370], pump: [-59, -370], peek: [-40, -385] };
  // the painted temple (bg-temple), in scene px: waterfalls [centre x, top, bottom, width], braziers, the sun motif
  // (measured on layer-far-b, the far wall since 2026-11-25)
  const FALLS = [[223, 431, 593, 20], [554, 450, 689, 17], [1054, 450, 689, 20], [1368, 431, 612, 24]];
  const BRAZIERS = [[384, 100], [1210, 100]], SUN = [800, 54];

  /* ---------------- tiny tween engine (follows TURBO through speedFn) ---------------- */
  const EASE = {
    lin: t => t, outQuad: t => 1 - (1 - t) * (1 - t), inQuad: t => t * t, inOutSine: t => -(Math.cos(Math.PI * t) - 1) / 2,
    outBack: t => { const c = 1.7; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    outCubic: t => 1 - Math.pow(1 - t, 3), inCubic: t => t * t * t,
  };
  function tween(obj, to, ms, ease = 'outQuad', onUpdate) {
    return new Promise(res => {
      const from = {}; for (const k in to) from[k] = obj[k];
      const tw = { obj, from, to, d: Math.max(1, ms * speedFn()), t: 0, e: EASE[ease] || EASE.outQuad, res, onUpdate };
      tweens.add(tw);
    });
  }
  function tickTweens(dt) {
    for (const tw of tweens) {
      tw.t += dt; const p = Math.min(1, tw.t / tw.d), k = tw.e(p);
      for (const key in tw.to) tw.obj[key] = tw.from[key] + (tw.to[key] - tw.from[key]) * k;
      // a tween whose sprite was destroyed meanwhile (a new bridge after a mode change) must not throw here: an error
      // in the ticker stops Pixi's clock for good and the round hangs (2026-11-26, the user: the game got stuck)
      try { if (tw.onUpdate) tw.onUpdate(k); } catch (e) { console.warn('tween dropped:', e.message); tweens.delete(tw); tw.res(); continue; }
      if (p >= 1) { tweens.delete(tw); tw.res(); }
    }
  }
  const stopTweens = obj => { for (const tw of tweens) if (tw.obj === obj) { tweens.delete(tw); tw.res(); } };
  const wait = ms => new Promise(r => { const o = { v: 0 }; tween(o, { v: 1 }, ms, 'lin').then(r); });

  /* ---------------- textures ---------------- */
  async function loadTex(name) {
    const img = new Image(); img.src = ART[name]; await img.decode();
    return PIXI.Texture.from(img);
  }
  function glowTexture(r, stops) {
    const c = document.createElement('canvas'); c.width = c.height = r * 2;
    const g = c.getContext('2d'), gr = g.createRadialGradient(r, r, 0, r, r, r);
    stops.forEach(([o, col]) => gr.addColorStop(o, col)); g.fillStyle = gr; g.fillRect(0, 0, r * 2, r * 2);
    return PIXI.Texture.from(c);
  }

  /* ---------------- the scene ---------------- */
  const fmtX = v => (v / 100).toFixed(2) + '×';
  // The tile numbers must be readable in the smallest window (400 x 225, 2026-11-26): when a tile is small on screen its
  // number grows to at least about 9 screen px (labelF), and on a tiny screen it drops the × so it still fits the tile.
  let labelF = 1, tinyLbl = false;
  const tileTxt = v => tinyLbl ? (v / 100).toFixed(2) : fmtX(v);
  function fitTileLabels() {
    const ppu = scene.scale.x * cam.scale.x; if (!ppu) return;
    const f = Math.max(1, Math.min(1.7, 9 / ppu / 19)), tiny = f > 1.25;
    if (Math.abs(f - labelF) < 0.02 && tiny === tinyLbl) return;
    const retext = tiny !== tinyLbl; labelF = f; tinyLbl = tiny;
    [...tiles, ...gtiles].forEach(t => {
      if (!t || t.destroyed || !t.label_) return;
      t.label_.children[0].scale.set(0.5 * labelF);
      if (retext && t.val) { t.label_.str = tileTxt(t.val); t.label_.setColor(t.label_.col); }
    });
  }
  // Text: our Pixi bundle has no Text class, so numbers are drawn in Cinzel on a canvas (2x) and cached.
  const textCache = new Map();
  function textTex(str, color, px) {
    const key = str + '|' + color + '|' + px;
    if (textCache.has(key)) return textCache.get(key);
    const c = document.createElement('canvas'), g = c.getContext('2d'), f = px * 2;
    g.font = f + 'px Cinzel'; const w = Math.ceil(g.measureText(str).width) + f * 0.6;
    c.width = Math.max(4, w); c.height = Math.ceil(f * 1.5);
    g.font = f + 'px Cinzel'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = f * 0.2; g.strokeStyle = '#1b130a'; g.strokeText(str, c.width / 2, c.height / 2);
    g.fillStyle = color; g.fillText(str, c.width / 2, c.height / 2);
    const t = PIXI.Texture.from(c); textCache.set(key, t); return t;
  }
  /* painted digits (2026-11-28, the user: "you draw some things in code... I want everything at the highest level"):
   * one painted strip "0123456789$.,×+" (tools/build-digits.mjs prints these places, in px of the 309 px tall strip).
   * paintNum writes a number into the DOM as painted glyphs (a character the strip has not got, like a currency code,
   * stays text); paintTex draws one into a canvas for the stage (the money over the monkey). */
  const DIGITS = { w: 2688, h: 309, g: {"0":[43,178],"1":[241,136],"2":[400,164],"3":[589,163],"4":[771,182],"5":[970,159],"6":[1142,171],"7":[1329,163],"8":[1500,171],"9":[1679,171],"$":[1868,171],".":[2062,76],",":[2165,79],"×":[2275,186],"+":[2469,177]} };
  let DIGIMG = null;
  const esc = c => c === '&' ? '&amp;' : c === '<' ? '&lt;' : c === ' ' ? '&nbsp;' : c;
  function paintNum(el, str) {
    if (!el) return; str = String(str);
    if (el._num === str) return; el._num = str;
    if (!ART['ui-digits']) { el.textContent = str; return; }
    let h = '<span class="dgw">';
    for (const ch of str) { const g = DIGITS.g[ch]; h += g ? '<i class="dg" style="width:' + (g[1] / DIGITS.h).toFixed(3) + 'em;background-position:' + (-g[0] / DIGITS.h).toFixed(3) + 'em 0"></i>' : '<span class="dgx">' + esc(ch) + '</span>'; }
    el.innerHTML = h + '</span>'; el.setAttribute('aria-label', str);
  }
  function paintTex(str, px) {
    if (!DIGIMG || !DIGIMG.complete || !DIGIMG.naturalHeight || ![...str].every(c => DIGITS.g[c])) return null;
    const sc = DIGIMG.naturalHeight / DIGITS.h, k = px / DIGITS.h, lap = px * 0.09, gl = [...str].map(c => DIGITS.g[c]);
    const W = Math.ceil(gl.reduce((a, g) => a + g[1] * k - lap, lap)), cv = document.createElement('canvas'); cv.width = Math.max(2, W); cv.height = Math.ceil(px);
    const c = cv.getContext('2d'); let x = 0;
    gl.forEach(g => { c.drawImage(DIGIMG, g[0] * sc, 0, g[1] * sc, DIGIMG.naturalHeight, x, 0, g[1] * k, px); x += g[1] * k - lap; });
    const t = PIXI.Texture.from(cv); t._painted = true; return t;
  }
  function label(str, color, px) {
    const box = new PIXI.Container(), sp = new PIXI.Sprite(textTex(str, color, px));
    sp.anchor.set(0.5); sp.scale.set(0.5); box.addChild(sp);
    box.str = str; box.px = px; box.col = color;
    box.setColor = col => { box.col = col; sp.texture = textTex(box.str, col, box.px); };
    return box;
  }
  /* Tile effects (2026-11-25, the user: the tiles look great, their animation must be much better). Made once per tile
   * picture from its own pixels, so every effect has exactly the tile's shape:
   *   lit   = the tile flooded with warm gold, drawn additively over it (a tile in the money glows, a landing flashes)
   *   shine = SHINE_N frames of a diagonal gleam crossing the tile
   *   halves = the tile split along a jagged crack, for a tile that gives way */
  const SHINE_N = 10, tileFx = {};
  function prepTileFx(name) {
    const src = tex[name].source.resource, w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
    const cv = () => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
    const lit = cv(), g = lit.getContext('2d');
    g.drawImage(src, 0, 0); g.globalCompositeOperation = 'source-atop'; g.fillStyle = 'rgba(255,214,120,1)'; g.fillRect(0, 0, w, h);
    const shine = [];
    for (let k = 0; k < SHINE_N; k++) {
      const c = cv(), q = c.getContext('2d'); q.drawImage(src, 0, 0); q.globalCompositeOperation = 'source-in';
      const x = -w * 0.5 + (k / (SHINE_N - 1)) * w * 2, gr = q.createLinearGradient(x - w * 0.22, 0, x + w * 0.22 - h * 0.4, h);
      gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.5, 'rgba(255,250,225,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      q.fillStyle = gr; q.fillRect(0, 0, w, h); shine.push(PIXI.Texture.from(c));
    }
    // the crack: from the top edge near the middle down to the bottom, in seven jagged steps
    const pts = []; for (let k = 0; k <= 7; k++) pts.push([w * (0.5 + (k % 2 ? 0.07 : -0.05) * (k === 0 || k === 7 ? 0.4 : 1)), h * k / 7]);
    const half = right => { const c = cv(), q = c.getContext('2d'); q.beginPath(); q.moveTo(right ? w : 0, 0); pts.forEach(p => q.lineTo(p[0], p[1])); q.lineTo(right ? w : 0, h); q.closePath(); q.clip(); q.drawImage(src, 0, 0); return PIXI.Texture.from(c); };
    tileFx[name] = { lit: PIXI.Texture.from(lit), shine, halves: [half(false), half(true)], crackX: pts.reduce((a, p) => a + p[0], 0) / pts.length / w };
  }
  function makeTile(texName, value, color, px = 19) {
    const c = new PIXI.Container();
    const s = new PIXI.Sprite(tex[texName]); s.anchor.set(0.5, 0.1); s.scale.set((TW * 1.03) / s.texture.width);
    const fx = tileFx[texName];
    const lit = new PIXI.Sprite(fx.lit); lit.anchor.set(0.5, 0.1); lit.scale.copyFrom(s.scale); lit.blendMode = 'add'; lit.alpha = 0;
    const sh = new PIXI.Sprite(fx.shine[0]); sh.anchor.set(0.5, 0.1); sh.scale.copyFrom(s.scale); sh.blendMode = 'add'; sh.visible = false;
    const t = label(value ? tileTxt(value) : '0×', color, px);   // before the flag a tile wins nothing, and says so
    t.y = s.height * 0.37; t.children[0].scale.set(0.5 * labelF); c.val = value;
    c.addChild(s, lit, sh, t); c.sprite = s; c.lit = lit; c.shineS = sh; c.label_ = t; c.texName = texName;
    c.glow = 0; c.glowTo = 0; c.shineT = -1; c.sq = 1; c.baseS = s.scale.y;
    return c;
  }
  // a tile leaves the scene: its running animations stop first, so none of them touches a destroyed sprite
  function dropTile(t) { if (t.halves) t.halves.forEach(h => stopTweens(h.anim)); [t, t.label_, t.label_ && t.label_.scale, t.sqObj, t.dipObj, t.liftObj].forEach(o => o && stopTweens(o)); t.destroy({ children: true }); }
  // a gleam crosses the tile (ms: how long it takes)
  function shineTile(t, ms = 420) { if (t && !t.falling) { t.shineT = 0; t.shineD = ms; } }
  // the tile flashes gold and settles at a level (a tile in the money keeps a soft glow)
  function flashTile(t, peak = 1, rest = 0.22) { if (!t) return; t.glow = peak; t.glowTo = rest; }
  // the tile takes the monkey's weight: squash, a deeper dip, dust out of both sides
  function landTile(t, heavy = 1) {
    if (!t) return; dip(t, 10 * heavy);
    stopTweens(t.sqObj || (t.sqObj = {})); const o = t.sqObj; o.v = 1;
    tween(o, { v: 0 }, 380, 'outBack', k => { t.sq = 1 - 0.07 * o.v; });
    const w = TW * 0.5;
    burst(t.x - w, t.y + 14, 4, { color: 0xB8D4C6, speed: 120, life: 420, grav: 300, size: 0.9 });
    burst(t.x + w, t.y + 14, 4, { color: 0xB8D4C6, speed: 120, life: 420, grav: 300, size: 0.9 });
  }
  function numColor(i, flag) { return i < flag ? NUM.stone : NUM.bronze; }
  function buildBridge() {
    tiles.forEach(dropTile); tiles = [];
    const lad = R.ladder[mode] || R.ladder.flag4, flag = MODE[mode].flag || 4;
    for (let i = 1; i <= N; i++) {
      const t = makeTile(i >= 10 ? 'tile-cracked' : 'tile', lad[i - 1], numColor(i, flag));
      t.x = tileX(i); t.y = TOP; t.home = { x: t.x, y: t.y };
      t.label_.alpha = i < flag ? 0.55 : 1;
      world.addChildAt(t, 0);                     // behind the flag, the idol and the explorer
      tiles.push(t);
    }
    placeFlag(false);
  }
  function placeFlag(animate) {
    const flag = MODE[mode].flag; if (!flag) return;
    const x = tileX(flag) - TW * 0.18, y = TOP + 4;      // the pole stands on the flag tile, a little left of centre
    if (!animate) { flagS.x = x; flagS.y = y; return; }
    flagS.y = y - 60; flagS.x = x; flagS.alpha = 0; SND.emit('plant', flag - 2);
    tween(flagS, { y, alpha: 1 }, 260, 'outBack');
  }

  function buildScene() {
    outer = new PIXI.Container(); app.stage.addChild(outer);
    hallBg = new PIXI.Sprite(PIXI.Texture.EMPTY); hallFx = new PIXI.Container(); outer.addChild(hallBg, hallFx);
    const fly = glowTexture(14, [[0, 'rgba(255,240,170,1)'], [0.4, 'rgba(255,210,110,.6)'], [1, 'rgba(255,200,80,0)']]);
    for (let i = 0; i < 26; i++) { const d = new PIXI.Sprite(fly); d.anchor.set(0.5); d.blendMode = 'add'; d.ph = Math.random() * 9; d.u = Math.random(); d.v = Math.random(); d.sp = 0.006 + Math.random() * 0.012; d.scale.set(0.4 + Math.random() * 0.6); hallFx.addChild(d); motes.push(d); }
    scene = new PIXI.Container(); app.stage.addChild(scene);

    hostC = new PIXI.Container();
    hrig = new window.LZRig(PIXI, window.LS_RIG, {
      idle: tex['explorer-idle'], blink: tex['explorer-blink'], hop: tex['explorer-hop'], win: tex['explorer-win'], fright: tex['explorer-fright'],
      wave: tex['explorer-wave'], pump: tex['explorer-pump'], peek: tex['explorer-peek'],
    }, { grid: 22 });
    pile = new PIXI.Sprite(tex.treasure); pile.anchor.set(0.5, 0.92); pile.visible = false;
    hostC.addChild(pile, hrig.view);
    // his clips (figure 452 rig px tall in the idle drawing, feet 14.9 rig px right of the rig origin)
    flipH = makeFlip(hostC, hrig, () => hrig.view.scale.x, {
      figRig: 452, feetDx: 14.9, clips: ANIMS, vchar: 'explorer',
      map: { idle: 'explorer-idle', wave: 'explorer-sendoff', win: 'explorer-cheer', winLoop: null, pump: 'explorer-cheer', fright: 'explorer-fright', peek: 'explorer-peek' },
    });
    hrig.play('idle', { loop: true });
    topFx = new PIXI.Container(); app.stage.addChild(topFx);
    cam = new PIXI.Container(); scene.addChild(cam);
    // The background layer moves at half the speed of the bridge (parallax). Everything that belongs to the painting
    // lives in it, in its own coordinates (0, 0 = the centre of the painting = scene 800, 450).
    bgLayer = new PIXI.Container(); bgLayer.x = W / 2; bgLayer.y = H / 2; cam.addChild(bgLayer);
    bg = new PIXI.Sprite(tex['bg-temple']); bg.width = W * 1.06; bg.height = H * 1.06; bg.anchor.set(0.5);
    bgV = new PIXI.Sprite(tex['bg-vault']); bgV.width = W * 1.06; bgV.height = H * 1.06; bgV.anchor.set(0.5); bgV.visible = false;
    templeFx = new PIXI.Container();
    bgLayer.addChild(bg, bgV, templeFx);
    const P = (x, y) => [x - W / 2, y - H / 2];
    // light rays from the golden sun, swaying slowly
    const beam = (() => { const c = document.createElement('canvas'); c.width = 80; c.height = 600; const g = c.getContext('2d');
      const h = g.createLinearGradient(0, 0, 80, 0); h.addColorStop(0, 'rgba(255,255,255,0)'); h.addColorStop(0.5, 'rgba(255,255,255,1)'); h.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = h; g.fillRect(0, 0, 80, 600); g.globalCompositeOperation = 'destination-in';
      const v = g.createLinearGradient(0, 0, 0, 600); v.addColorStop(0, 'rgba(0,0,0,1)'); v.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = v; g.fillRect(0, 0, 80, 600);
      return PIXI.Texture.from(c); })();
    [-0.62, -0.31, 0, 0.31, 0.62].forEach((a, i) => {
      const r = new PIXI.Sprite(beam); r.anchor.set(0.5, 0); [r.x, r.y] = P(SUN[0], SUN[1]); r.base = a; r.rotation = a; r.ph = i * 1.7;
      r.scale.set(1.5 + (i % 2) * 0.6, 1.5); r.blendMode = 'add'; r.tint = 0xFFE2A0; r.alpha = 0.08; templeFx.addChild(r); rays.push(r);
    });
    // far fog banks behind the bridge
    const fogTex = glowTexture(128, [[0, 'rgba(140,210,175,.28)'], [0.6, 'rgba(70,150,120,.09)'], [1, 'rgba(40,110,90,0)']]);
    for (let i = 0; i < 6; i++) { const m = new PIXI.Sprite(fogTex); m.anchor.set(0.5); m.x = -900 + i * 330; m.y = 60 + (i % 2) * 70; m.scale.set(5, 1.5); m.alpha = 0.35; m.vx = 5 + i; templeFx.addChild(m); backFog.push(m); }
    // water streaks running down the painted waterfalls
    const streak = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 48; const g = c.getContext('2d');
      const v = g.createLinearGradient(0, 0, 0, 48); v.addColorStop(0, 'rgba(255,255,255,0)'); v.addColorStop(0.5, 'rgba(255,255,255,1)'); v.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = v; g.fillRect(0, 0, 4, 48); return PIXI.Texture.from(c); })();
    for (const [cx, y0, y1, w] of FALLS) for (let k = 0; k < 16; k++) {
      const d = new PIXI.Sprite(streak); d.anchor.set(0.5); d.blendMode = 'add'; d.tint = 0xCFFFE8;
      d.fx = cx - W / 2 - w / 2; d.fw = w; d.y0 = y0 - H / 2; d.y1 = y1 - H / 2; d.x = d.fx + Math.random() * w; d.y = d.y0 + Math.random() * (d.y1 - d.y0);
      d.vy = 220 + Math.random() * 160; d.alpha = 0.18 + Math.random() * 0.22; d.scale.set(0.8 + Math.random() * 0.8, 0.8 + Math.random() * 0.9); templeFx.addChild(d); drops.push(d);
    }
    // braziers: a flickering glow and embers rising from the fire
    const fire = glowTexture(128, [[0, 'rgba(255,170,80,.75)'], [0.35, 'rgba(255,106,42,.28)'], [1, 'rgba(255,106,42,0)']]);
    const ember = glowTexture(10, [[0, 'rgba(255,230,170,1)'], [0.5, 'rgba(255,140,60,.8)'], [1, 'rgba(255,90,30,0)']]);
    for (const [x, y] of BRAZIERS) {
      const g = new PIXI.Sprite(fire); g.anchor.set(0.5); [g.x, g.y] = P(x, y + 40); g.blendMode = 'add'; g.scale.set(1.6); templeFx.addChild(g); torches.push(g);
      for (let k = 0; k < 14; k++) { const e = new PIXI.Sprite(ember); e.anchor.set(0.5); e.blendMode = 'add'; e.ox = x - W / 2; e.oy = y - H / 2; resetEmber(e, true); templeFx.addChild(e); embers.push(e); }
    }
    // the middle layer: two pillars with waterfalls at the edges, between the far wall and the bridge (parallax)
    bgMid = new PIXI.Sprite(tex['bg-mid']); bgMid.anchor.set(0.5); bgMid.width = W * 1.12; bgMid.scale.y = bgMid.scale.x; bgMid.x = W / 2; bgMid.y = H / 2; cam.addChild(bgMid);
    // the cliffs at both ends of the bridge: part of the scene, so there is always ground under his feet
    ground = new PIXI.Container(); cam.addChild(ground);
    cliffL = new PIXI.Sprite(tex['cliff-left']); cliffL.anchor.set(1, CLIFF_TOP); cliffL.scale.set(0.66); cliffL.x = X0 + 10; cliffL.y = TOP - 2;
    cliffR = new PIXI.Sprite(tex['cliff-right']); cliffR.anchor.set(0, CLIFF_TOP); cliffR.scale.set(0.66); cliffR.x = X1 - 10; cliffR.y = TOP - 2;
    ground.addChild(cliffL, cliffR);
    world = new PIXI.Container(); cam.addChild(world);
    vaultWorld = new PIXI.Container(); vaultWorld.visible = false; cam.addChild(vaultWorld);
    // the vault has a ledge too: the explorer stands on it at the start of the golden bridge (he floated in the air before, 2026-11-25)
    vLedge = new PIXI.Sprite(tex['cliff-left']); vLedge.anchor.set(1, CLIFF_TOP); vLedge.scale.set(0.7); vLedge.x = GX0 - GW / 2 + 12; vLedge.y = GTOP - 2;
    vaultWorld.addChild(vLedge);
    // the idol on its ledge, with a slow breathing glow (standard 5.3: valuable items pulse x1.3 in 1200 ms)
    idolGlow = new PIXI.Sprite(glowTexture(160, [[0, 'rgba(120,255,180,.55)'], [0.5, 'rgba(47,224,140,.18)'], [1, 'rgba(47,224,140,0)']]));
    idolGlow.anchor.set(0.5); idolGlow.x = IDOL_X; idolGlow.y = TOP - 110; idolGlow.blendMode = 'add'; idolGlow.scale.set(1.5);
    idolS = new PIXI.Sprite(tex.idol); idolS.anchor.set(0.5, 1); idolS.scale.set(190 / idolS.texture.height); idolS.x = IDOL_X; idolS.y = TOP + 6;
    world.addChild(idolGlow, idolS);
    // the idol's gaze (math v2): the same idol with blazing eyes (art/prod/raw/idol-gaze.png lies exactly over idol.png),
    // faded in over it for the rounds the gaze multiplies
    gazeS = new PIXI.Sprite(tex['idol-gaze'] || tex.idol); gazeS.anchor.set(0.5, 1); gazeS.scale.copyFrom(idolS.scale);
    gazeS.x = IDOL_X; gazeS.y = idolS.y; gazeS.lvl = { v: 0 }; gazeS.alpha = 0; gazeS.visible = false;
    world.addChild(gazeS);
    moneyTag = label('$0.00', '#FFF2C4', 30); moneyTag.visible = false;
    flagS = new PIXI.Sprite(tex.flag); flagS.anchor.set(0.1, 1); flagS.scale.set(FLAG_H / flagS.texture.height);
    world.addChild(flagS);
    // the monkey, who hops on the tiles
    rig = new window.LZRig(PIXI, window.LS_MONKEY_RIG, {
      idle: tex['monkey-idle'], blink: tex['monkey-blink'], hop: tex['monkey-hop'], win: tex['monkey-win'], fright: tex['monkey-fright'],
    }, { grid: 16 });
    monkey = new PIXI.Container(); monkey.addChild(rig.view); rig.view.scale.set(RIG_S);
    // his clips (figure 485 rig px tall in the idle drawing, feet 9.8 rig px left of the rig origin)
    flipM = makeFlip(monkey, rig, () => rig.view.scale.x, {
      figRig: 485, feetDx: -9.8, clips: ANIMS, vchar: 'monkey',
      map: { idle: 'monkey-idle', win: 'monkey-cheer', winLoop: null, fright: 'monkey-fright' },
    });
    world.addChild(hostC, monkey);                         // the explorer stands behind his monkey
    hostC.x = HOST_X; hostC.y = TOP; HS = 0.58; hrig.view.scale.set(HS);
    rig.play('idle', { loop: true });
    rig.on('event', (name) => { if (name === 'land') sfx('land'); });
    beanie = new PIXI.Sprite(tex.beanie); beanie.anchor.set(0.5); beanie.visible = false; world.addChild(beanie);
    fxLayer = new PIXI.Container(); cam.addChild(fxLayer); fxLayer.addChild(moneyTag);
    follow = new PIXI.Container(); cam.addChild(follow);           // mist and dust: they stay around the camera, even on the long vault bridge
    // mist puffs drifting under the bridge
    const puff = glowTexture(128, [[0, 'rgba(120,200,160,.30)'], [0.6, 'rgba(60,140,110,.10)'], [1, 'rgba(40,110,90,0)']]);
    for (let i = 0; i < 14; i++) {
      const m = new PIXI.Sprite(puff); m.anchor.set(0.5); m.x = (i / 14) * W * 1.2 - 80; m.y = 640 + (i % 3) * 70;
      m.scale.set(3 + (i % 4) * 0.8, 1.4 + (i % 2) * 0.5); m.alpha = 0.5; m.vx = 6 + (i % 5) * 3; m.ph = i * 0.9; follow.addChild(m); mist.push(m);
    }
    // gold dust motes rising (pool, no allocation in play)
    const mote = glowTexture(16, [[0, 'rgba(255,230,150,1)'], [1, 'rgba(255,200,80,0)']]);
    for (let i = 0; i < 36; i++) { const d = new PIXI.Sprite(mote); d.anchor.set(0.5); d.blendMode = 'add'; resetMote(d, true); follow.addChild(d); dust.push(d); }
    // spark / debris pool for traps and wins
    const spark = glowTexture(12, [[0, 'rgba(255,240,200,1)'], [0.35, 'rgba(255,200,90,.85)'], [1, 'rgba(255,170,50,0)']]);
    for (let i = 0; i < 90; i++) { const s = new PIXI.Sprite(spark); s.anchor.set(0.5); s.visible = false; s.blendMode = 'add'; fxLayer.addChild(s); sparks.push(s); }
    for (let i = 0; i < 8; i++) { const c = new PIXI.Sprite(tex.coin); c.anchor.set(0.5); c.visible = false; topFx.addChild(c); coins.push(c); }
    fore = new PIXI.Container(); cam.addChild(fore);
    // the front layer: leaves and gold lanterns in the top corners, close to the camera; each half sways on its own
    for (const side of [0, 1]) {
      const v = new PIXI.Sprite(tex['bg-front']); v.anchor.set(side ? 1 : 0, 0); v.width = W * 0.78; v.scale.y = v.scale.x; v.x = side ? W + 60 : -60; v.y = -150;   // the lanterns end above the heads v.ph = side * 2.1;
      const m = new PIXI.Graphics().rect(side ? W / 2 : -200, -200, W / 2 + 200, H + 400).fill(0xffffff); v.mask = m; fore.addChild(m, v); vines.push(v);
    }
    hud = new PIXI.Container(); scene.addChild(hud);
  }
  // a flipbook from a keyed video atlas (window.LS_ANIM, built by tools/build-assets.mjs)
  async function flipbook(name) {
    const m = (window.LS_ANIM || {})[name]; if (!m) return null;
    const img = new Image(); img.src = m.src; await img.decode();
    const tx = [];
    for (let n = 0; n < m.frames; n++) {
      const cv = document.createElement('canvas'); cv.width = m.fw; cv.height = m.fh;
      cv.getContext('2d').drawImage(img, (n % m.cols) * m.fw, Math.floor(n / m.cols) * m.fh, m.fw, m.fh, 0, 0, m.fw, m.fh);
      tx.push(PIXI.Texture.from(cv));
    }
    return { ...m, tx };
  }
  let FRAME_TEX = [], hostIdle = null, hostVid = null, vidT = 0, vidOn = false;

  /* ---------------- natural motion from video (2026-11-25) ----------------
   * Each character has a set of AI video clips (art/prod/anim, tools/build-anim.mjs). Every clip starts and ends on the
   * character's rest pose, so a clip can begin and end without a jump. The rigs still run underneath (they own the
   * timing the round code already uses); a Flip shows the clip that belongs to what the rig is doing and hides the rig.
   *   map: rig move -> clip; 'idle' loops; an action plays once and then hands back to idle (an idle request while an
   *   action plays waits for it); a move with no clip shows the rig drawing again.
   * Scale and place: the clip's figure height (figH, frame px) is matched to the drawing's (figRig, rig px), and the
   * clip's feet (anchor) go where the drawing's feet are (feetDx from the rig origin). */
  /* Video clips (2026-11-25, the user: the 10 fps frame atlases were not sharp enough). tools/build-video.mjs packs each
   * clip as an H.264 MP4: colour on top, alpha as grey below, 24 fps, every clip of a character in one shared frame
   * (window.LS_VID.chars: size, feet point ax/ay, figure height fig). Each character has a small WebGL canvas that
   * unpacks the current video frame (colour x alpha), and the Pixi sprite shows that canvas. A clip that is not loaded,
   * or a page opened from disk (file:// video cannot be read by WebGL), uses the frame atlas of the same clip instead. */
  const VIDMETA = window.LS_VID || { chars: {}, clips: {} }, VIDS = {};
  let vidBlocked = location.protocol === 'file:' || !Object.keys(VIDMETA.clips).length;
  function vidLoad(n) {
    const m = VIDMETA.clips[n]; if (vidBlocked || !m || VIDS[n]) return;
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto'; v.loop = !!m.loop;
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
    v.addEventListener('error', () => { v.failed = true; });
    v.src = m.src; document.body.append(v); v.load(); VIDS[n] = v;
  }
  const vidOK = n => !vidBlocked && VIDS[n] && !VIDS[n].failed && VIDS[n].readyState >= 2;
  function vidCanvas(cname) {
    const C = VIDMETA.chars[cname]; if (!C) return null;
    const cv = document.createElement('canvas'); cv.width = C.w; cv.height = C.h;
    const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true }); if (!gl) return null;
    const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 uv;void main(){uv=p;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);}'));
    // the colour in the file is already multiplied by alpha (transparent = black)
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 uv;uniform sampler2D t;void main(){vec3 c=texture2D(t,vec2(uv.x,uv.y*.5)).rgb;float a=texture2D(t,vec2(uv.x,.5+uv.y*.5)).r;gl_FragColor=vec4(min(c,vec3(a)),a);}'));
    gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return null;
    gl.useProgram(pr);
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const lp = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0);
    const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.viewport(0, 0, C.w, C.h); gl.clearColor(0, 0, 0, 0);
    const tex = PIXI.Texture.from(cv);
    return {
      C, tex,
      // false when the browser refuses this video in WebGL (then every clip uses its atlas from now on)
      draw(v) {
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); }
        catch (e) { vidBlocked = true; return false; }
        gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); tex.source.update(); return true;
      },
    };
  }

  function makeFlip(parent, rigObj, viewScale, { figRig, feetDx, map, clips, vchar }) {
    const sp = new PIXI.Sprite(PIXI.Texture.EMPTY); sp.visible = false; parent.addChild(sp);
    const F = { sp, cur: null, name: '', t: 0, loop: false, queue: null, manual: false, on: false, vid: null, rate: 1 };
    const VC = vchar ? vidCanvas(vchar) : null;
    const scaleOf = c => c.video ? figRig / VC.C.fig : c.figH ? figRig / c.figH : c.videoPxPerFramePx / 2;
    F.has = n => !!clips[n] || vidOK(n);
    F.hasVid = n => !!VC && vidOK(n);
    // rate: how fast the clip plays (the hop sets it per part of the jump); the game speed (turbo) comes on top
    const rateOf = () => Math.max(0.5, Math.min(8, F.rate / speedFn()));
    const stopVid = () => { if (F.vid) { F.vid.pause(); F.vid = null; } };
    F.start = (n, loop, at = 0) => {
      if (VC && vidOK(n)) {
        // video: from its first frame (every clip starts on the rest pose), or from `at` seconds
        stopVid(); const v = VIDS[n];
        F.cur = { video: true, dur: VIDMETA.clips[n].dur }; F.name = n; F.t = 0; F.loop = loop; F.queue = null; F.manual = false; F.on = true; F.rate = 1;
        v.loop = loop; v.playbackRate = rateOf();
        try { v.currentTime = at; } catch (e) {}
        v.play().catch(() => {}); F.vid = v; F.fresh = true;
        sp.texture = VC.tex; sp.anchor.set(VC.C.ax / VC.C.w, VC.C.ay / VC.C.h);
        return true;
      }
      const c = clips[n]; if (!c) return false;
      stopVid();
      F.cur = c; F.name = n; F.t = 0; F.loop = loop; F.queue = null; F.manual = false; F.on = true;
      sp.anchor.set(c.anchor[0] / c.fw, c.anchor[1] / c.fh); sp.texture = c.tx[0];
      return true;
    };
    F.stop = () => { stopVid(); F.on = false; F.cur = null; F.name = ''; F.manual = false; };
    // the rig was told to play a move: pick the clip for it
    F.onRig = (move, opts = {}) => {
      if (F.manual && !(map[move])) return;                    // a hop drives its frames itself; only an action (a fright, a cheer) cuts in
      const n = map[move];
      if (n === undefined) { if (!['blink', 'crouch', 'land', 'hop'].includes(move)) F.stop(); return; }
      if (n === null) return;                                  // keep whatever plays now
      const isIdle = move === 'idle';
      if (isIdle && F.on && F.cur && !F.loop && F.name !== n) { F.queue = n; return; }   // let the action finish
      if (F.on && F.name === n && (F.loop || move === 'winLoop')) return;               // already playing it
      if (!F.start(n, isIdle)) return;                            // not loaded yet: keep the clip that plays (review 2: a see-through double)
    };
    // a hop (always a frame atlas: the round code drives it frame by frame), k = 0..1 within each part of the jump
    // begin = the first call of a hop; later calls only drive the frames while that hop still owns the Flip (a fright
    // or a cheer that cut in must not be pushed out by the end of the landing, 2026-11-25)
    F.frameAt = (n, sec, begin) => {
      const c = clips[n]; if (!c) return;
      if (begin) { stopVid(); F.cur = c; F.name = n; F.loop = false; F.queue = null; F.on = true; sp.anchor.set(c.anchor[0] / c.fw, c.anchor[1] / c.fh); }
      else if (!F.manual || F.name !== n) return;
      F.manual = true; F.t = sec; sp.texture = c.tx[Math.max(0, Math.min(c.frames - 1, Math.round(sec * c.fps)))];
    };
    F.release = () => { F.manual = false; const n = map.idle; if (n && F.has(n)) F.start(n, true); else F.stop(); };
    const next = () => { const nx = F.queue || map.idle; if (nx && F.has(nx)) F.start(nx, true); else F.stop(); };
    F.update = (s, speed) => {
      if (F.on && F.cur && F.cur.video && F.vid) {
        const v = F.vid;
        v.playbackRate = Math.max(0.5, Math.min(8, F.rate / speed));
        if (!F.loop && (v.ended || v.currentTime >= F.cur.dur - 0.03)) next();
        else if (v.readyState >= 2 && !v.seeking && (F.fresh || !v.paused)) {
          // the first frame of a new clip only once the seek to 0 is done (until then the sprite keeps the last frame)
          if (!VC.draw(v)) { const n = F.name; F.stop(); F.start(n, F.loop); } else F.fresh = false;
        }
      } else if (F.on && F.cur && !F.manual) {
        F.t += s / speed; const c = F.cur, i = Math.floor(F.t * c.fps);
        if (i >= c.frames) { if (F.loop) F.t = F.t % (c.frames / c.fps); else next(); }
        if (F.cur && !F.cur.video) sp.texture = F.cur.tx[Math.min(F.cur.frames - 1, Math.floor(F.t * F.cur.fps))];
      }
      const want = F.on && F.cur ? 1 : 0, k = Math.min(1, s * 18);
      sp.alpha += (want - sp.alpha) * k; sp.visible = sp.alpha > 0.01; rigObj.view.alpha = 1 - sp.alpha;
      if (F.cur) { const v = viewScale(); sp.scale.set(v * scaleOf(F.cur)); sp.x = rigObj.view.x + feetDx * v; sp.y = rigObj.view.y; }
    };
    // the rig keeps its own timing; every move it is told to play is also offered to the Flip
    const play = rigObj.play.bind(rigObj);
    rigObj.play = (move, opts) => { const r = play(move, opts); F.onRig(move, opts || {}); return r; };
    return F;
  }
  let flipH = null, flipM = null; const ANIMS = {};
  async function sliceFrame() {
    const img = new Image(); img.src = ART['board-frame']; await img.decode();
    const w = img.naturalWidth, h = img.naturalHeight, c = FR.c, xs = [0, c, w - c, w], ys = [0, c, h - c, h];
    FRAME_TEX = [];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      if (i === 1 && j === 1) continue;                   // the middle is the opening
      const cv = document.createElement('canvas'); cv.width = xs[i + 1] - xs[i]; cv.height = ys[j + 1] - ys[j];
      cv.getContext('2d').drawImage(img, xs[i], ys[j], cv.width, cv.height, 0, 0, cv.width, cv.height);
      const t = PIXI.Texture.from(cv); t.ij = [i, j]; FRAME_TEX.push(t);
    }
    FR.w = w; FR.h = h;
  }
  function placeFrame(r, band) {
    const k = band / (FR.l - FR.edge);                    // the gold band (without the image's empty margin) is band px wide
    const ox = r.x - FR.l * k, oy = r.y - FR.t * k, ow = r.w + (FR.l + FR.r) * k, oh = r.h + (FR.t + FR.b) * k, c = FR.c * k;
    const xs = [ox, ox + c, ox + ow - c, ox + ow], ys = [oy, oy + c, oy + oh - c, oy + oh];
    framePieces.forEach(p => { const [i, j] = p.texture.ij; p.x = xs[i]; p.y = ys[j]; p.width = xs[i + 1] - xs[i]; p.height = ys[j + 1] - ys[j]; });
  }
  function resetEmber(e, anywhere) {
    e.x = e.ox + (Math.random() - 0.5) * 50; e.y = e.oy + (anywhere ? -Math.random() * 160 : 0);
    e.vy = -(40 + Math.random() * 60); e.vx = (Math.random() - 0.5) * 20; e.life = e.max = 1.4 + Math.random() * 1.8; e.scale.set(0.25 + Math.random() * 0.45);
  }
  function resetMote(d, anywhere) {
    d.x = Math.random() * W; d.y = anywhere ? Math.random() * H : H + 20; d.vy = -(8 + Math.random() * 18); d.vx = (Math.random() - 0.5) * 6;
    d.scale.set(0.3 + Math.random() * 0.5); d.alpha = 0.08 + Math.random() * 0.25; d.base = d.alpha; d.tint = 0xFFD98A;
  }
  function burst(x, y, n, { color = 0xFFD98A, speed = 420, life = 900, grav = 900, size = 0.8 } = {}) {
    let k = 0;
    for (const s of sparks) {
      if (s.visible) continue;
      const a = Math.random() * Math.PI * 2, v = speed * (0.35 + Math.random() * 0.65);
      s.visible = true; s.x = x; s.y = y; s.vx = Math.cos(a) * v; s.vy = Math.sin(a) * v - speed * 0.5; s.life = s.max = life * (0.6 + Math.random() * 0.4);
      s.g = grav; s.tint = color; s.scale.set(size * (0.5 + Math.random() * 0.7)); s.alpha = 0.9;
      if (++k >= n) break;
    }
  }
  function shake(amp) { if (api.reduced) return; shakeAmp = Math.max(shakeAmp, amp); shakeT = 0; }

  /* ---------------- camera ---------------- */
  let camState = { x: W / 2, y: H / 2, z: 1 };
  let VW = W, VH = H;                              // the visible part of the scene (smaller than W on a portrait phone)
  const narrow = () => VW < W * 0.8;
  const Z = z => narrow() ? z * 1.22 : z;           // a round's zoom: a phone 22% closer than the first cut (v10)
  // the resting view: the whole scene when it fits; otherwise aligned to the start of the bridge, so the explorer is always in it
const homeCam = () => {
    // close all the time (2026-12-02, the user on v10: "it still only zooms in when a round starts, I want everything
    // closer"): at rest the camera stands exactly where a round starts, at the round's zoom, so it never zooms in or out
    // on the bridge - it only follows the monkey (the idol's moment is the one push closer)
    return { x: START_X + lead(), y: TOP - 110, z: Z(1.32) };
  };
  const lead = () => Math.min(260, VW * 0.2);
  const vlead = () => Math.min(360, VW * 0.22);      // in the Vault: how far ahead of the monkey (a phone shows only ~450 px)      // how far ahead of the explorer the camera looks
  // at rest the camera breathes: a slow drift, so every layer of the temple moves at its own depth (review 11.5: the
  // background stood still for 8 s at rest)
  const drift = { x: 0, y: 0, k: 0 };
  function applyCam() {
    const z = camState.z * (1 + 0.025 * drift.k) * (1 + 0.06 * meter.k), hw = VW / 2 / z, hh = VH / 2 / z;   // the gauge leans the camera in
    const maxX = inVault && gtiles.length ? gX(gtiles.length - 1) + GW : W;   // the vault bridge is longer than one screen
    const cx = Math.max(hw, Math.min(maxX - hw, camState.x + drift.x)), cy = Math.max(hh, Math.min(H - hh, camState.y + drift.y));
    cam.scale.set(z); cam.x = VW / 2 - cx * z; cam.y = VH / 2 - cy * z;
    if (inVault) {
      // the vault backdrop travels with the camera and only drifts a little, so it never runs out
      bgLayer.x = cx + Math.max(-50, Math.min(50, -(cx - W / 2) * 0.02)); bgLayer.y = cy;
      follow.x = cx - VW / 2; follow.y = cy - VH / 2;
    } else {
      // parallax: the painted background moves half as much as the bridge
      const px = (cx - W / 2) * 0.5, py = (cy - H / 2) * 0.5;
      bgLayer.x = W / 2 + px; bgLayer.y = H / 2 + py;
      follow.x = 0; follow.y = 0;
      fore.x = -(cx - W / 2) * 0.35; fore.y = -(cy - H / 2) * 0.2;      // the foreground moves faster than the bridge
      bgMid.x = W / 2 + (cx - W / 2) * 0.22; bgMid.y = H / 2 + (cy - H / 2) * 0.22;   // the pillars move a little slower than the bridge
    }
  }
  // closer on the monkey (2026-12-02, the user: "zoom in a little on the monkey, the amounts are hard to see"; on v9
  // "it does not look like the camera is closer"): during a round every screen follows him the whole way, a wide one
  // too (it used to move only 10%, then 35%, of the way and zoom a fraction), at the round's full zoom (1.32, 1.42 deep
  // on the bridge, 1.6 at the idol). At rest a wide screen still shows the whole temple
  function camTo(x, y, z, ms) {
    if (api.reduced) z = camState.z; return tween(camState, { x, y, z }, ms, 'inOutSine');   // reduced motion: it pans, never zooms
  }

  /* ---------------- the frame loop ---------------- */
  function frame(tk) {
    const dt = tk.deltaMS, s = dt / 1000, now = performance.now() / 1000;
    tickTweens(dt);
    cfTick(s);
    rig.timeScale = 1 / speedFn();
    rig.update(s);
    hrig.timeScale = 1 / speedFn(); hrig.update(s);
    // the explorer at rest plays his idle clip; any other move (wave, peek, pump, fright, win) is a drawing, with a short cross-fade
    flipH.update(s, speedFn()); flipM.update(s, speedFn());
    motes.forEach(d => { d.v -= d.sp * s; if (d.v < -0.05) { d.v = 1.05; d.u = Math.random(); } d.x = (d.u + Math.sin(now * 0.7 + d.ph) * 0.02) * full.clientWidth; d.y = d.v * full.clientHeight; d.alpha = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(now * 2.3 + d.ph)); });
    torchFlare *= Math.exp(-s * 1.6);
    meterTick(s); fallTick();
    { const rest = api && !api.busy && !inVault && !skipBig ? 1 : 0; drift.k += (rest - drift.k) * Math.min(1, s * 0.8);
      drift.x = drift.k * (Math.sin(now * 0.21) * 16 + Math.sin(now * 0.07) * 10); drift.y = drift.k * Math.sin(now * 0.17 + 1) * 7; }
    torches.forEach((g, i) => { g.alpha = Math.min(1, 0.75 + Math.sin(now * 11 + i * 3) * 0.08 + Math.sin(now * 23 + i) * 0.06 + torchFlare * 0.3); g.scale.set((1.6 + Math.sin(now * 7 + i) * 0.05) * (1 + torchFlare * 0.7)); });
    idolGlow.scale.set(1.5 * (1 + 0.15 * (0.5 + 0.5 * Math.sin(now * Math.PI * 2 / 1.2)))); idolGlow.rotation = now * Math.PI * 2 / 4;
    mist.forEach(m => { m.x += m.vx * s; if (m.x > W + 260) m.x = -260; m.alpha = 0.42 + Math.sin(now * 0.5 + m.ph) * 0.12; });
    rays.forEach(r => { r.rotation = r.base + Math.sin(now * 0.22 + r.ph) * 0.045; r.alpha = 0.05 + 0.06 * (0.5 + 0.5 * Math.sin(now * 0.4 + r.ph)); });
    backFog.forEach(m => { m.x += m.vx * s; if (m.x > 1000) m.x = -1000; });
    drops.forEach(d => { d.y += d.vy * s; if (d.y > d.y1) { d.y = d.y0; d.x = d.fx + Math.random() * d.fw; } });
    embers.forEach(e => { e.life -= s; e.x += (e.vx + Math.sin(now * 3 + e.oy + e.life) * 12) * s; e.y += e.vy * s; e.alpha = Math.max(0, Math.min(1, e.life / e.max * 2)) * 0.9; if (e.life <= 0) resetEmber(e, false); });
    vines.forEach(v => { v.rotation = (v.anchor.x ? -1 : 1) * Math.sin(now * 0.6 + v.ph) * 0.006; });
    // the treasure pile follows the top of his backpack in each drawing
    const att = hrig.slotState && hrig.slotState[0] && hrig.slotState[0].attachment, pk = PACK[att];
    if (pileLevel > 0 && pk) { pile.visible = true; pile.x = pk[0] * HS; pile.y = pk[1] * HS + 8 * HS; } else pile.visible = false;
    // the idol glows stronger as he gets closer
    if (!inVault) { const prox = Math.max(0, Math.min(1, (monkey.x - X0) / (X1 - X0))); idolGlow.alpha = 0.55 + 0.45 * prox; idolGlow.scale.set(idolGlow.scale.x * (1 + 0.45 * prox)); }
    // now and then, while waiting, he waves at the player
    if (api && !api.busy && !inVault && !skipBig) { idleT += s; if (idleT > nextWave) { idleT = 0; nextWave = 18 + Math.random() * 14; if (hrig.current(0) === 'idle') hrig.play('wave', { mix: 0.12, fadeSwap: 0.06, then: 'idle', thenMix: 0.2 }); } } else idleT = 0;
    dust.forEach(d => { d.x += d.vx * s; d.y += d.vy * s; d.alpha = d.base * (0.7 + 0.3 * Math.sin(now * 3 + d.x)); if (d.y < -20) resetMote(d, false); });
    sparks.forEach(p => {
      if (!p.visible) return;
      p.life -= dt; if (p.life <= 0) { p.visible = false; return; }
      p.vy += p.g * s; p.x += p.vx * s; p.y += p.vy * s; p.alpha = Math.min(0.9, p.life / p.max * 1.5);
    });
    // breathing of the tiles that are still to come (standard 5.3: nothing stands still)
    // + the tile effects: squash on landing, the gold glow easing to its resting level, the gleam crossing the tile
    const tileTick = (t, i) => {
      if (!t.falling) t.y = t.home.y + Math.sin(now * 2 + i * 0.7) * 1.2 + (t.dip || 0) + (t.lift || 0);
      const sx = t.baseS; if (sx) { t.sprite.scale.set(sx * (2 - t.sq), sx * t.sq); t.lit.scale.copyFrom(t.sprite.scale); t.shineS.scale.copyFrom(t.sprite.scale); }
      t.glow += (t.glowTo - t.glow) * Math.min(1, s * 3.2);
      t.lit.alpha = Math.max(0, t.glow) * (0.85 + 0.15 * Math.sin(now * 3 + i));
      if (t.shineT >= 0) {
        t.shineT += dt / speedFn(); const p = t.shineT / t.shineD;
        if (p >= 1) { t.shineT = -1; t.shineS.visible = false; }
        else { const fx = tileFx[t.texName]; t.shineS.visible = true; t.shineS.texture = fx.shine[Math.min(SHINE_N - 1, Math.floor(p * SHINE_N))]; t.shineS.alpha = 0.55 * Math.sin(p * Math.PI); }
      }
    };
    tiles.forEach(tileTick); gtiles.forEach(tileTick); fitTileLabels();
    if (moneyTag && moneyTag.visible) { const k = RIG_S_NOW() / RIG_S; moneyTag.x = monkey.x + 4; moneyTag.y = monkey.y - 205 * k; moneyTag.children[0].scale.set(0.5 * Math.max(1, labelF * 0.9)); }
    // the relics waiting on the bridge float and glint over their tiles (standard 5.3)
    relicS.forEach(r => { if (r.taken) return; r.y = r.baseY + Math.sin(now * 2.4 + r.ph) * 5; r.glow.alpha = 0.55 + 0.25 * Math.sin(now * 3.1 + r.ph); });
    if (gazeS) { gazeS.alpha = gazeS.lvl.v * (0.88 + 0.12 * Math.sin(now * 5)); gazeS.y = idolS.y; gazeS.visible = idolS.visible && gazeS.lvl.v > 0; }
    // while waiting, now and then a gleam runs along the bridge from the start to the idol
    if (api && !api.busy && !inVault) { shimmerT += s; if (shimmerT > 5.5) { shimmerT = 0; tiles.forEach((t, i) => setTimeout(() => shineTile(t, 520), i * 70)); } } else shimmerT = 0;
    // shake: two sines, 18 Hz, exponential decay 12 (standard 5.4); the background moves 1.3x, the bridge 0.8x
    if (shakeAmp > 0.01) {
      shakeT += s; const a = 30 * shakeAmp * Math.exp(-12 * shakeT);
      const ox = Math.sin(shakeT * 2 * Math.PI * 18) * a, oy = Math.sin(shakeT * 2 * Math.PI * 18 * 1.3 + 1) * a * 0.6;
      applyCam(); cam.x += ox * 0.8; cam.y += oy * 0.8; bgLayer.x += ox * 1.3 / cam.scale.x; bgLayer.y += oy * 1.3 / cam.scale.y;
      if (a < 0.2) shakeAmp = 0;
    } else applyCam();
  }

  /* ---------------- sound: events go to sound-engine.js, tuned in sound-config.js ---------------- */
  const SND = window.LSSound;
  function sfx(name, k = 0) {
    const map = { land: 'land', hop: 'hop', step: 'tileWin', flag: 'flag', crack: 'crack', gold: 'gold', snap: 'snap', idol: 'idol' };
    if (map[name]) SND.emit(map[name], k);
    if (name === 'crack') SND.emit('fall');
    if (name === 'snap') SND.emit('rope');
  }
  function musicFor(ctx, win) {                    // excitement = win / play amount, thresholds from the math (3.3)
    const m = MODE[ctx.mode].tuning.music;
    SND.setLevel(win / 100 >= m.p95 ? 2 : 1);
  }

  /* ---------------- the tension gauge (2026-11-28) ----------------
   * A painted pillar beside the board fills with molten gold as the round's win grows. Its five notches are the big-win
   * lines (10x / 25x / 50x / 100x / 250x what the round cost); the scale between them is logarithmic, and below the first
   * line it rises fast, so every tile moves it. Close to the next line it pulses; crossing a line flashes it, lights the
   * notch and rings a chime. The fuller it is, the more the camera leans in and the darker the stage's edges get. A fall
   * drains it. Before each hop past the flag the tile trembles and a heartbeat sounds (suspense), longer the further he is. */
  // the notches as a share of the channel, measured on ui-gauge-h (2026-11-29: the gauge lies under the plaque)
  const M_AT = [10, 25, 50, 100, 250], M_NOTCH = [0.209, 0.393, 0.575, 0.758, 0.942];
  const G_LEFT = 10.885, G_W = 78.23;              // the channel in the picture, % of its width (tools/gauge-nomask.mjs)
  function meterLevel(r) {
    if (r <= 0) return 0;
    if (r < 1) return 0.02;
    if (r < M_AT[0]) return Math.max(0.03, M_NOTCH[0] * Math.sqrt(Math.log10(r)));
    for (let i = 0; i < 4; i++) if (r < M_AT[i + 1]) return M_NOTCH[i] + (M_NOTCH[i + 1] - M_NOTCH[i]) * Math.log(r / M_AT[i]) / Math.log(M_AT[i + 1] / M_AT[i]);
    return Math.min(1, M_NOTCH[4] + (1 - M_NOTCH[4]) * Math.min(1, Math.log(r / 250) / Math.log(40)));
  }
  // win: the round's value in hundredths of the bet (as the plaque shows it)
  function setMeter(win) {
    const ctx = curCtx, r = win / 100 / Math.max(1, ctx ? ctx.cost : 1);
    meter.to = Math.max(meter.to, meterLevel(r));
    let t = -1; M_AT.forEach((a, i) => { if (r >= a) t = i; });
    while (meter.tier < t) {
      const i = ++meter.tier, m = ui.meterMarks && ui.meterMarks.children[i];
      if (m) m.classList.add('hit');
      if (ui.meter) retrigger(ui.meter, 'burst');
      SND.emit('meterMark', 2 + i * 2); shake(0.22 + i * 0.06); SND.setLevel(2);
      if (m) { const b = m.getBoundingClientRect(), f = full.getBoundingClientRect(); glints(b.left - f.left, b.top - f.top + b.height / 2, 10 + i * 3, U() * 4); }
    }
  }
  function meterDrain() {
    meter.to = 0; meter.tier = -1;
    if (ui.meter) retrigger(ui.meter, 'drain');
    if (ui.meterMarks) [...ui.meterMarks.children].forEach(m => m.classList.remove('hit'));
  }
  function meterReset() { meterDrain(); if (ui.meter) ui.meter.classList.remove('drain'); }
  function meterTick(s) {
    if (!ui.meter) return;
    meter.v += (meter.to - meter.v) * Math.min(1, s * (meter.to < meter.v ? 2.5 : 5));
    meter.k += (meter.v - meter.k) * Math.min(1, s * 1.5);
    if (Math.abs(meter.v - meter.shown) > 0.0008) { meter.shown = meter.v; ui.meterFill.style.width = (meter.v * G_W).toFixed(2) + '%'; }
    const next = M_NOTCH.find(n => n > meter.v + 0.002), prev = [0, ...M_NOTCH].filter(n => n <= meter.v + 0.002).pop();
    const near = !!next && meter.v > 0.02 && meter.v > prev + (next - prev) * 0.55;
    if (near !== meter.near) { meter.near = near; ui.meter.classList.toggle('near', near); }
    const vig = Math.round(Math.min(0.8, meter.k * 0.95) * 100) / 100;
    if (vig !== meter.vig) { meter.vig = vig; ui.vig.style.opacity = vig; }
  }
  // the pause before a hop past the flag: the tile trembles, a heartbeat, the camera holds its breath
  async function suspense(t, n) {
    const sp = speedFn(), ms = Math.min(720, 200 + n * 80) * sp;
    SND.heart(0.35 + Math.min(0.5, meter.v * 0.6));
    if (ms > 420 * sp) setTimeout(() => SND.heart(0.3 + Math.min(0.5, meter.v * 0.6)), 380 * sp);
    if (t) {
      stopTweens(t.liftObj || (t.liftObj = {})); const o = t.liftObj; o.v = 0;
      tween(o, { v: 1 }, ms / sp, 'lin', k => { t.lift = Math.sin(k * Math.PI * 9) * 2.2 * (0.4 + k); }).then(() => { t.lift = 0; });
    }
    rig.play('crouch', { mix: 0.08 });
    await wait(ms / sp);
  }

  /* ---------------- the blessed fall (math v3, 2026-11-28, the user chose it) ----------------
   * A tile gives way and, now and then, the idol blesses the fall: the screen turns gold, THE BLESSED FALL, and the
   * monkey plunges down the painted chasm (fall-chasm) with his arms up (the monkey-fall clip, 60 fps). The chasm scrolls
   * past him; at every ledge of treasure (fall-ledge) he swings to it, grabs it, coins burst, the plaque and the tension
   * gauge climb; the deeper, the faster. When his hand slips he drops into the glowing river at the bottom, with all of it.
   * The ledges are spread over the whole chasm, so every fall ends at the river, however many ledges it has. */
  let deep = null, deepFg = null, fallSp = null, fallVC = null, fallOn = false;
  let grabSp = null, grabVC = null, grabOn = false, fallSway = 0;   // the catch on the vine (2026-11-29)   // deep scrolls (chasm, ledges); deepFg holds him still on screen
  async function fallTex() {
    for (const k of ['fall-chasm', 'fall-ledge']) if (!tex[k] && ART[k]) tex[k] = await loadTex(k);
    return tex['fall-chasm'] && tex['fall-ledge'];
  }
  function fallTick() {
    if (!fallOn || !fallSp) return;
    const v = VIDS['monkey-fall'];
    if (fallVC && v && !v.failed && v.readyState >= 2) { if (v.paused) v.play().catch(() => {}); v.playbackRate = Math.max(0.5, Math.min(4, 1 / speedFn())); fallVC.draw(v); fallSp.texture = fallVC.tex; }
    // falling: he rocks a little, as a body in the wind does (fallSway 0 while he hangs or lands)
    if (fallSp.visible) fallSp.rotation = Math.sin(performance.now() / 190) * 0.09 * fallSway + (fallSp.spin || 0);
    const g = VIDS['monkey-grab'];
    if (grabOn && grabSp && grabVC && g && !g.failed && g.readyState >= 2) { g.playbackRate = Math.max(0.5, Math.min(4, 1.15 / speedFn())); grabVC.draw(g); grabSp.texture = grabVC.tex; }
  }
  async function blessedFall(evs, ctx, from, gazeX = 1, bought = false) {
    { const r = await filmFall(evs, ctx, from, gazeX, bought); if (r !== null) return r; }   // the film; the drawn chasm below only if the film cannot play
    const K = evs.filter(e => e.type === 'ledge').length, sp = speedFn();
    vidLoad('monkey-fall'); vidLoad('monkey-grab');
    const art = fallTex();
    // the blessing: a gold wipe, the idol's eyes, the title
    retrigger(ui.wipe, 'go'); SND.emit('fallStart'); torchFlare = 1;
    if (gazeS) { stopTweens(gazeS.lvl); tween(gazeS.lvl, { v: 1 }, 260, 'outQuad'); }
    const ready = await art;
    if (!deep) { deep = new PIXI.Container(); deepFg = new PIXI.Container(); scene.addChild(deep, deepFg); }
    deep.removeChildren(); deepFg.removeChildren(); deep.visible = deepFg.visible = true; deep.alpha = deepFg.alpha = 1; deepScroll.y = 0;
    const ch = ready ? new PIXI.Sprite(tex['fall-chasm']) : new PIXI.Sprite(tex['bg-vault']);
    const cs = Math.max(VW / ch.texture.width, VH * 1.6 / ch.texture.height); ch.scale.set(cs); ch.x = (VW - ch.texture.width * cs) / 2; deep.addChild(ch);
    const span = Math.max(0, ch.texture.height * cs - VH), grabY = VH * 0.58, hookAt = VH * 0.2;
    // the ledges down the chasm, left and right in turn (ledge j at the scroll stop j / (K + 1))
    const ledges = [];
    for (let j = 1; j <= K; j++) {
      const l = new PIXI.Sprite(ready ? tex['fall-ledge'] : tex.coin); l.anchor.set(0.5, 0.35);
      const lw = Math.min(VW * 0.3, 260); l.scale.set(lw / l.texture.width); if (j % 2 === 0) l.scale.x *= -1;
      l.x = j % 2 ? VW * 0.27 : VW * 0.73; l.y = span * j / (K + 1) + hookAt - l.height * 0.2; deep.addChild(l); ledges.push(l);
    }
    const C = window.LS_VID && window.LS_VID.chars.monkeyfall;
    if (!fallVC && C) fallVC = vidCanvas('monkeyfall');
    const fsp = fallSp = new PIXI.Sprite(fallVC && C ? fallVC.tex : tex['monkey-hop']);
    if (C) fsp.anchor.set(0.5, 0.5); else fsp.anchor.set(0.5);
    const figH = VH * 0.3, fs = C ? figH / C.fig : figH / fsp.texture.height; fsp.scale.set(fs);
    fsp.x = VW / 2; fsp.y = -VH * 0.2; deepFg.addChild(fsp);
    const v = VIDS['monkey-fall']; if (v && !v.failed) { v.loop = true; try { v.currentTime = 0; } catch (e) {} v.play().catch(() => {}); }
    const GC = window.LS_VID && window.LS_VID.chars.monkeygrab, GM = window.LS_VID && window.LS_VID.clips['monkey-grab'];
    if (!grabVC && GC) grabVC = vidCanvas('monkeygrab');
    grabSp = null; grabOn = false; fallSway = 0; fsp.spin = 0;
    if (grabVC && GC && GM && GM.hook) {
      grabSp = new PIXI.Sprite(grabVC.tex); grabSp.anchor.set(GM.hook[0] / GC.w, GM.hook[1] / GC.h); grabSp.scale.set((C ? fs : figH / 560) * 700 / GC.fig);   // the vine clip is drawn at FIG 560 for the vine and him together: x700/560 makes him as big as in the fall clip
      grabSp.visible = false; deep.addChildAt(grabSp, 1);
    }
    // where his body is on the vine, from the hook (frame px x sprite scale): the fall clip takes over from there
    const bodyOff = grabSp ? { x: (GC.ax - GM.hook[0]) * grabSp.scale.x, y: (GC.ay - 257 * GC.fig / 700 - GM.hook[1]) * grabSp.scale.y } : null;
    fallOn = true; appEl.classList.add('ls-in-fall');
    await vaultCard(from === 0 && gazeX > 1 ? 'THE BLESSED FALL ×' + gazeX : 'THE BLESSED FALL', gazeX > 1 ? "THE IDOL'S GAZE: EVERY LEDGE ×" + gazeX : 'THE IDOL BLESSES HIS FALL · EVERY LEDGE HOLDS TREASURE', 1300);
    // he drops in from the top
    { const o = { t: 0 }; await tween(o, { t: 1 }, 640, 'outCubic', k => { fsp.y = -VH * 0.2 + (grabY - VH * 0.12 + VH * 0.2) * k; fsp.spin = -Math.PI * 2 * (1 - k); const st = 1 + 0.18 * (1 - k); fsp.scale.set(fs / st, fs * st); }); }
    fsp.spin = 0; fsp.scale.set(fs); fallSway = 1;
    let win = from, k = 0;
    for (const e of evs) {
      if (e.type === 'ledge') {
        k = e.k; const l = ledges[k - 1];
        const target = span * k / (K + 1);
        const ms = Math.max(420, 820 - k * 26);
        SND.emit('fallWind');
        const canGrab = grabSp && vidOK('monkey-grab');
        // the vine hangs from the ledge's inner end; he falls faster and faster and steers to it (the catch is sudden)
        const hx = l.x + (l.x < VW / 2 ? 1 : -1) * Math.abs(l.width) * 0.22, hy = l.y + l.height * 0.2;
        if (canGrab) {
          const tx = hx + bodyOff.x, ty = hookAt + bodyOff.y;
          await Promise.all([tween(deepScroll, { y: target }, ms, 'inQuad'), tween(fsp, { x: tx, y: ty }, ms, 'inOutSine')]);
          // the catch: the fall clip gives way to the vine clip (from its first frame), the vine stretches, the ledge dips
          const g = VIDS['monkey-grab']; try { g.currentTime = 0; } catch (e2) {} g.play().catch(() => {});
          grabVC.draw(g); grabSp.texture = grabVC.tex;
          grabSp.x = hx; grabSp.y = hy; grabSp.visible = true; grabOn = true; fsp.visible = false; fallSway = 0;
          { const sy = grabSp.scale.y; grabSp.scale.y = sy * 1.08; tween(grabSp.scale, { y: sy }, 340, 'outBack'); }
          { const ly = l.y; l.y = ly + 12; tween(l, { y: ly }, 300, 'outBack'); }
        } else {
          await Promise.all([tween(deepScroll, { y: target }, ms, 'inOutSine'), tween(fsp, { x: VW / 2 + (l.x - VW / 2) * 0.15 }, ms * 0.6, 'inOutSine')]);
          await tween(fsp, { x: l.x + (l.x < VW / 2 ? 30 : -30), y: grabY - VH * 0.08 }, 200, 'outQuad');
        }
        win = e.win; setMeter(win); plaqueWin(win, 'LEDGE ' + k); SND.emit('ledge', Math.min(10, k)); shake(0.25 + Math.min(0.4, k * 0.03));
        { const q = stagePt(deep, l.x, l.y - 20); coinBurst(q.x, q.y, 10 + k * 2, { up: 1.1, spread: 1.4 }); glints(q.x, q.y, 6 + k, U() * 5); }
        stopTweens(l.scale); const lx = l.scale.x, ly = l.scale.y; l.scale.set(lx * 1.15, ly * 1.15); tween(l.scale, { x: lx, y: ly }, 260, 'outBack');
        l.tint = 0xFFF2C4; floatMoney(l.x, l.y - 40, ctx.money(ctx.units(e.v)));
        if (grabOn) {
          await wait(Math.max(520, 1150 - k * 45));
          // he lets go: the fall clip takes over where his body is, with a little hop up off the vine
          const bx = grabSp.x + bodyOff.x, by = grabSp.y - deepScroll.y + bodyOff.y;
          grabOn = false; grabSp.visible = false; { const g = VIDS['monkey-grab']; if (g) g.pause(); }
          fsp.x = bx; fsp.y = by; fsp.visible = true; fallSway = 1;
          await tween(fsp, { y: by - VH * 0.05 }, 170, 'outQuad');
          await tween(fsp, { x: VW / 2 + (bx - VW / 2) * 0.4, y: grabY - VH * 0.12 }, 260, 'inQuad');
        } else {
          await wait(Math.max(160, 320 - k * 8));
          await tween(fsp, { x: VW / 2, y: grabY - VH * 0.12 }, 200, 'inQuad');
        }
      } else if (e.type === 'river') {
        win = e.win;
        await tween(deepScroll, { y: span }, 700, 'inQuad'); fallSway = 0.4;
        await tween(fsp, { y: VH * 0.86 }, 360, 'inQuad');
        SND.emit('river'); shake(0.55);
        { const q = stagePt(deepFg, fsp.x, VH * 0.86); coinBurst(q.x, q.y, 26, { up: 1.5, spread: 1.6 }); glints(q.x, q.y, 18, U() * 8); }
        plaqueWin(win, 'THE BLESSED FALL');
        await vaultCard('SAFE IN THE RIVER', 'THE FALL ADDED ' + ctx.winMoney(ctx.units(win - from)), 1400);
      }
    }
    // back on the bridge: the scene fades, he stands at the start again
    fallOn = false; grabOn = false; fallSway = 0; appEl.classList.remove('ls-in-fall'); { const g = VIDS['monkey-grab']; if (g) g.pause(); } { const v2 = VIDS['monkey-fall']; if (v2) v2.pause(); }
    await Promise.all([tween(deep, { alpha: 0 }, 380, 'lin'), tween(deepFg, { alpha: 0 }, 380, 'lin')]); deep.visible = deepFg.visible = false; deep.removeChildren(); deepFg.removeChildren(); fallSp = null; deepScroll.y = 0;
    monkey.alpha = 1; monkey.x = START_X; monkey.y = standY(); rig.play('idle', { loop: true, mix: 0.2 }); if (flipM) flipM.release();
    return win;
  }
  // the chasm's scroll: the sprites of the deep layer move up by y
  const deepScroll = { _y: 0, get y() { return this._y; }, set y(v) { this._y = v; if (deep) deep.y = -v; } };
  // "+$1.42" rising from a ledge (DOM-free: a Pixi label in the deep layer)
  function floatMoney(x, y, str) {
    if (!deep) return;
    const t = new PIXI.Sprite(paintTex(str, 64) || textTex(str, '#FFE7A0', 30)); t.anchor.set(0.5); t.scale.set(0.55); t.x = x; t.y = y; deep.addChild(t);
    const o = { t: 0 }; tween(o, { t: 1 }, 900, 'outQuad', k => { t.y = y - 70 * k; t.alpha = 1 - Math.max(0, k - 0.6) * 2.5; }).then(() => { if (!t.destroyed) t.destroy(); });
  }

  /* ---------------- the blessed fall as a film (2026-11-29) ----------------
   * The user: the fall made of cut-out pieces moved in code looked "shocking"; chose "a film, and you watch it".
   * Three clips of one 3D animated scene (art/film, MiniMax H3 Max). Each starts and ends on the same key frame (him
   * falling in the middle of the chasm), so they follow each other without a jump: the tile shatters and the camera dives
   * after him (enter), he catches a ledge of treasure and scoops the gold (grab), he falls (loop, seamless). Full screen,
   * under the HUD: the plaque, the gauge, the cards and the coins stay on top. The first ledges are each a whole catch;
   * deeper ones flash past in the falling loop, faster and faster, the gold bursting off the walls. */
  const FILM = {
    enter: { src: 'video/film-enter.mp4', from: 0.05, to: 3.7 },               // the files are cut: enter 0.2-4.0 s of the AI clip,
    grab: { src: 'video/film-grab.mp4', from: 0.05, hit: 2.35, to: 3.75 },     // grab 0.4-4.2 s (tools/build-film.mjs)
    loop: { src: 'video/film-loop.mp4' },
  };
  // two copies of each clip (2026-11-29, the user: the small copy looked bad): -hd at the clip's own size, fetched in the
  // background after the first round (filmPreload, from loadRest), and the small one, fetched only by a fall that comes
  // before the -hd copies are ready (a fall in the very first round: the first-load budget)
  let film = null, filmLo = null, filmHD = null, filmBroken = false;
  function filmMake(hd) {
    const host = ui.plaque && ui.plaque.parentNode; if (!host) return null;
    const wrap = document.createElement('div'); wrap.className = 'ls-film-w'; host.insertBefore(wrap, host.firstChild);
    // box: the whole screen, or on a big screen the framed window (.win, filmFall); frame: the painted frame, fetched only then
    const box = document.createElement('div'); box.className = 'ls-film-box'; wrap.append(box);
    const mk = k => { const v = document.createElement('video'); v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto'; v.className = 'ls-film'; v.src = hd ? FILM[k].src.replace('.mp4', '-hd.mp4') : FILM[k].src; box.append(v); v.load(); return v; };
    const f = { wrap, box, enter: mk('enter') }; f.grab = mk('grab'); f.loop = mk('loop'); f.loop.loop = true;
    f.frame = document.createElement('img'); f.frame.className = 'ls-film-frame'; f.frame.alt = ''; box.append(f.frame);
    return f;
  }
  function filmPreload() { if (!filmHD && !filmBroken) filmHD = filmMake(true); }
  function filmEls() {
    if (filmHD && ['enter', 'grab', 'loop'].every(k => filmHD[k].readyState >= 3)) return filmHD;
    if (!filmLo) filmLo = filmMake(false);
    return filmLo;
  }
  const filmReady = (v, ms) => new Promise(res => {
    if (v.readyState >= 3) return res(true);
    const t = setTimeout(() => res(v.readyState >= 2), ms);
    v.addEventListener('canplay', () => { clearTimeout(t); res(true); }, { once: true });
    v.addEventListener('error', () => { clearTimeout(t); res(false); }, { once: true });
  });
  const filmRate = () => Math.max(0.5, Math.min(2.5, 1 / speedFn()));
  // the clip on screen: switched only once the new one plays its first frame (no flash of an old frame)
  function filmShow(v) { for (const k of ['enter', 'grab', 'loop']) { const e = film[k]; if (e === v) e.classList.add('on'); else if (e.classList.contains('on')) { e.classList.remove('on'); if (k !== 'loop') e.pause(); } } }
  async function filmStart(v, from) {
    v.playbackRate = filmRate();
    if (Math.abs(v.currentTime - from) > 0.02) { try { v.currentTime = from; } catch (e) {} await new Promise(r => { const t = setTimeout(r, 400); v.addEventListener('seeked', () => { clearTimeout(t); r(); }, { once: true }); }); }
    await v.play().catch(() => {});
    filmShow(v);
  }
  // play v from `from` to `to`; at each [time, fn] of `at` call fn; never waits longer than the clip should take
  async function filmRun(v, from, to, at = []) {
    await filmStart(v, from);
    const t0 = performance.now(), lim = (to - from) / filmRate() * 1000 + 600, fired = new Set();
    await new Promise(res => {
      const chk = () => {
        const t = v.currentTime, over = t >= to || v.ended || performance.now() - t0 > lim;
        for (const [a, fn] of at) if (!fired.has(a) && (t >= a || over)) { fired.add(a); fn(); }
        if (over) res(); else requestAnimationFrame(chk);
      };
      requestAnimationFrame(chk);
    });
  }
  async function filmLoopFor(ms, rate = 1) {
    const v = film.loop;
    if (!v.classList.contains('on')) await filmStart(v, 0);
    v.playbackRate = filmRate() * rate;
    await wait(ms * speedFn());
  }
  function filmShake() { if (!api.reduced && film) retrigger(film.wrap, 'shk'); }
  async function filmFall(evs, ctx, from, gazeX, bought) {
    if (filmBroken) return null;
    const F = film = filmEls(); if (!F) return null;
    const ok = await filmReady(F.enter, 3000); if (!ok) { filmBroken = true; return null; }
    // math v5: a fall about every 5th round. In a round the film is short: one whole catch, the other ledges flash past;
    // the bought FREE FALL keeps up to three catches
    const K = evs.filter(e => e.type === 'ledge').length, GRABS = bought ? (K <= 3 ? K : 2) : Math.min(1, K);
    // a big wide screen (2026-11-29, the user: the film looked bad on a big monitor): the film is drawn 1344 px wide, so where
    // it would be stretched more than 1.2x it plays in a framed window at about its own size, the game dimmed behind it
    const sw = full.clientWidth, sh = full.clientHeight, dpr = window.devicePixelRatio || 1;
    const framed = sw > sh && sw * dpr > 1600;
    F.wrap.classList.toggle('win', framed);
    if (framed) {
      if (!F.frame.getAttribute('src')) F.frame.src = 'img/film-frame.webp';
      const fw = Math.min(sw * 0.86, sh * 0.86 * 2688 / 1520, 1600 / dpr / 0.895);
      F.wrap.style.setProperty('--fw', Math.round(fw) + 'px');
    }
    // where the coins burst: on the film (the window's opening, or the whole screen)
    const FR = () => { const r = (framed ? F.box.querySelector('.ls-film.on') || F.enter : F.wrap).getBoundingClientRect(), b = full.getBoundingClientRect(); return { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height }; };
    const X = f => FR().x + FR().w * f, Y = f => FR().y + FR().h * f;
    // the blessing over the bridge, then the film fades in on the tile that shatters
    appEl.classList.add('ls-in-fall'); retrigger(ui.wipe, 'go'); SND.emit('fallStart'); torchFlare = 1;   // ls-in-fall first: a softer flash (game.css)
    if (gazeS) { stopTweens(gazeS.lvl); tween(gazeS.lvl, { v: 1 }, 260, 'outQuad'); }
    F.wrap.classList.add('on');
    const card = vaultCard(from === 0 && gazeX > 1 ? 'THE BLESSED FALL ×' + gazeX : 'THE BLESSED FALL', gazeX > 1 ? "THE IDOL'S GAZE: EVERY LEDGE ×" + gazeX : 'THE IDOL BLESSES HIS FALL · EVERY LEDGE HOLDS TREASURE', 1500);
    // the dive through the empty mist (about 1.0-2.0 s of the clip) goes by faster (seen in the recording, 2026-11-29)
    await filmRun(F.enter, FILM.enter.from, FILM.enter.to, [[0.75, () => { filmShake(); shake(0.4); }], [1.0, () => { F.enter.playbackRate = filmRate() * 1.9; }], [1.5, () => SND.emit('fallWind')], [2.0, () => { F.enter.playbackRate = filmRate(); }]]);
    await card;
    let win = from, n = 0, side = 1;
    for (const e of evs) {
      if (e.type === 'ledge') {
        n++;
        const pay = (x, y, big) => {
          win = e.win; setMeter(win); plaqueWin(win, 'LEDGE ' + e.k); SND.emit('ledge', Math.min(10, e.k));
          coinBurst(x, y, (big ? 24 : 12) + e.k * 2, { up: big ? 1.4 : 1.1, spread: 1.6 }); glints(x, y, big ? 12 : 6, U() * (big ? 9 : 5));
        };
        if (n <= GRABS && await filmReady(F.grab, 1500)) {
          // a whole catch: he grabs the ledge, swings round it and scoops the gold; the money comes with the burst
          // every second catch is mirrored (the ledge on the left), so two catches in a row are not the same picture
          const mir = n % 2 === 0; F.grab.classList.toggle('mir', mir);
          await filmRun(F.grab, FILM.grab.from, FILM.grab.to, [[FILM.grab.hit, () => { pay(X(mir ? 0.4 : 0.6), Y(0.5), true); filmShake(); }]]);
        } else {
          // deeper: he streaks past the ledges; each one bursts gold off the wall as he passes, faster and faster
          SND.emit('fallWind');
          await filmLoopFor(Math.max(320, 800 - (n - GRABS) * 55), 1 + Math.min(0.8, (n - GRABS) * 0.08));
          side = -side; pay(X(side > 0 ? 0.8 : 0.2), Y(0.35 + Math.random() * 0.25), false);
        }
      } else if (e.type === 'river') {
        // the bottom: the last stretch, a flash of gold and a rain of coins over the film
        win = e.win;
        await filmLoopFor(bought ? 900 : 550, 1.4);
        retrigger(ui.wipe, 'go'); SND.emit('river'); filmShake(); shake(0.55); coinRain(70, 1.2);
        plaqueWin(win, 'THE BLESSED FALL');
        await vaultCard('THE BLESSED FALL', 'THE FALL ADDED ' + ctx.winMoney(ctx.units(win - from)), bought ? 1500 : 1100);
      }
    }
    // back on the bridge: the film fades out, he stands at the start again
    F.wrap.classList.remove('on'); appEl.classList.remove('ls-in-fall');
    await wait(380);
    for (const k of ['enter', 'grab', 'loop']) { F[k].pause(); F[k].classList.remove('on'); }
    monkey.alpha = 1; monkey.x = START_X; monkey.y = standY(); rig.play('idle', { loop: true, mix: 0.2 }); if (flipM) flipM.release();
    return win;
  }

  /* ---------------- moves ---------------- */
  const standY = () => TOP;
  // scared: the leap back after a trap keeps the fright drawing (bare head), because his beanie is still flying away;
  // the hop and idle drawings wear it, so swapping to them here showed two beanies at once
  async function hopTo(x, y, { height = 70, ms = 300, scared = false } = {}) {
    // a body in flight, not a sticker on a curve (2026-11-25): he sinks before the jump, stretches and leans into the
    // arc in the air (the lean follows the arc's slope), and squashes on landing. Scaled around his feet (monkey's origin).
    const dir = Math.sign(x - monkey.x) || 1;
    stopTweens(monkey.scale); monkey.scale.set(1, 1); monkey.rotation = 0;
    if (!scared && flipM && flipM.hasVid('monkey-hop')) {
      // the hop as a 60 fps video (2026-11-28, the user: "not smooth"; the 24 fps atlas showed each pose for ~30 ms and the
      // AI clip held some frames twice). Clip time (s): crouch 0.08-0.37, in the air 0.38-0.83, landing 0.83-1.04. The
      // clip plays each part at the speed that fits the hop's timing, and his place on the bridge follows the clip's own
      // clock, so his feet never slide ahead of the drawing. If the video falls behind, the place moves on anyway (at most a
      // quarter of the flight behind the plan) and the hop never waits for it.
      const H = 'monkey-hop', x0 = monkey.x, y0 = monkey.y, lift = height * 0.25, sp = speedFn();
      const C0 = 0.08, A0 = 0.38, A1 = 0.83, E = 1.04, tC = 120, tA = ms * 1.15, tL = 170;
      rig.play('crouch', { mix: 0.05 });
      flipM.start(H, false, C0); flipM.rate = (A0 - C0) / (tC / 1000);
      const v = VIDS[H], tStart = performance.now(); let up = false;
      await new Promise(res => {
        const o = { t: 0 };
        tween(o, { t: 1 }, 60000, 'lin', () => {
          const own = flipM.name === H, ct = own ? v.currentTime : E, el = performance.now() - tStart;
          const kV = Math.max(0, Math.min(1, (ct - A0) / (A1 - A0))), kT = Math.max(0, Math.min(1, (el - tC * sp) / (tA * sp)));
          const k = Math.max(kV, kT - 0.25);
          if (!up && (ct >= A0 - 0.02 || k > 0)) { up = true; sfx('hop'); rig.play('hop', { mix: 0.04, fadeSwap: 0.05 }); if (own) flipM.rate = (A1 - A0) / (tA / 1000); }
          monkey.x = x0 + (x - x0) * k; monkey.y = y0 + (y - y0) * k - Math.sin(k * Math.PI) * lift;
          if (k >= 1) { stopTweens(o); res(); }
        });
      });
      monkey.x = x; monkey.y = y;
      if (flipM.name === H) flipM.rate = (E - A1) / (tL / 1000);
      rig.play('land', { mix: 0.03, fadeSwap: 0.05, then: 'idle', thenMix: 0.2 });
      return;
    }
    if (!scared && flipM && flipM.has('monkey-hop')) {
      // monkey-hop clip (24 fps): crouch 0.08-0.37 s, in the air 0.38-0.83 s, landing 0.83-1.04 s
      const H = 'monkey-hop', o = { t: 0 }, x0 = monkey.x, y0 = monkey.y, lift = height * 0.25;
      rig.play('crouch', { mix: 0.05 });
      flipM.frameAt(H, 0.08, true);
      await tween(o, { t: 1 }, 120, 'lin', k => flipM.frameAt(H, 0.08 + 0.29 * k));
      sfx('hop'); rig.play('hop', { mix: 0.04, fadeSwap: 0.05 }); o.t = 0;
      await tween(o, { t: 1 }, ms * 1.15, 'lin', k => {
        flipM.frameAt(H, 0.38 + 0.45 * k);
        monkey.x = x0 + (x - x0) * k; monkey.y = y0 + (y - y0) * k - Math.sin(k * Math.PI) * lift;
      });
      monkey.x = x; monkey.y = y; o.t = 0;
      rig.play('land', { mix: 0.03, fadeSwap: 0.05, then: 'idle', thenMix: 0.2 });
      tween(o, { t: 1 }, 170, 'lin', k => flipM.frameAt(H, 0.83 + 0.21 * k)).then(() => { if (flipM.manual && flipM.t >= 1.03) flipM.release(); });
      return;
    }
    if (!scared) { rig.play('crouch', { mix: 0.05 }); tween(monkey.scale, { x: 1.08, y: 0.9 }, 100, 'outQuad'); await wait(110); }
    sfx('hop');
    if (!scared) rig.play('hop', { mix: 0.04, fadeSwap: 0.05 });
    const x0 = monkey.x, y0 = monkey.y, o = { t: 0 };
    await tween(o, { t: 1 }, ms, 'lin', k => {
      monkey.x = x0 + (x - x0) * k; monkey.y = y0 + (y - y0) * k - Math.sin(k * Math.PI) * height;
      const up = Math.cos(k * Math.PI);                       // +1 rising, -1 falling
      monkey.rotation = scared ? -dir * 0.18 * Math.sin(k * Math.PI) : dir * 0.11 * up * Math.sin(Math.min(1, k * 3) * Math.PI / 2);
      const st = scared ? 0 : 0.09 * Math.abs(up) * (k < 0.15 ? k / 0.15 : 1);
      monkey.scale.set(1 - st * 0.6, 1 + st);
    });
    monkey.rotation = 0;
    monkey.scale.set(1.14, 0.84); tween(monkey.scale, { x: 1, y: 1 }, 300, 'outBack');
    if (!scared) rig.play('land', { mix: 0.03, fadeSwap: 0.05, then: 'idle', thenMix: 0.2 });
  }
  const RIG_S_NOW = () => rig.view.scale.x;
  function setPile(level) {
    pileLevel = level;
    if (level <= 0) { pile.visible = false; return; }
    const target = (0.36 + 0.08 * Math.min(level, 6)) * (150 / pile.texture.width) * HS;
    stopTweens(pile.scale); tween(pile.scale, { x: target * 1.18, y: target * 1.18 }, 90, 'outQuad').then(() => tween(pile.scale, { x: target, y: target }, 260, 'outBack'));
  }
  // a coin flies from the tile, out of the frame, into the explorer's backpack (every tile from the flag on)
  function coinTo(fromX, fromY, onArrive, worldC = world) {
    const c = coins.find(k => !k.visible); if (!c) { onArrive && onArrive(); return; }
    const a = worldC.toGlobal({ x: fromX, y: fromY }), pk = PACK.idle, b = hostC.toGlobal({ x: pk[0] * HS, y: pk[1] * HS - 6 * HS });
    const tx = b.x, ty = b.y;
    if (!hostC.parent || !hostC.parent.visible || tx < -40) { burst(fromX, fromY - 20, 8, { color: GOLD, speed: 220, life: 500, grav: 500, size: 0.7 }); onArrive && onArrive(); return; }
    const size = Math.max(14, WIN.h * 0.035) / c.texture.height, lift = Math.max(60, Math.abs(tx - a.x) * 0.3);
    c.visible = true; c.alpha = 1; c.x = a.x; c.y = a.y; c.scale.set(size);
    const o = { t: 0 };
    tween(o, { t: 1 }, 560, 'inOutSine', k => { c.x = a.x + (tx - a.x) * k; c.y = a.y + (ty - a.y) * k - Math.sin(k * Math.PI) * lift; c.scale.set(size * (1 + 0.5 * Math.sin(k * Math.PI))); c.rotation = k * 7; })
      .then(() => { c.visible = false; hostPop(); onArrive && onArrive(); });
  }
  // the explorer bounces a little when the coin lands in his pack
  function hostPop() { const v = hostC.scale; stopTweens(v); v.set(1.04, 0.96); tween(v, { x: 1, y: 1 }, 260, 'outBack'); }
  // "+0.09x" above his head: what this tile added
  function floatUp(str) {
    const t = label(str, '#FFE7A0', 24); t.x = monkey.x + 6; t.y = monkey.y - 175 * (RIG_S_NOW() / RIG_S); fxLayer.addChild(t); t.scale.set(0.6);
    tween(t.scale, { x: 1.1, y: 1.1 }, 140, 'outBack');
    tween(t, { y: t.y - 60, alpha: 0 }, 1000, 'inQuad').then(() => t.destroy({ children: true }));
  }
  function dip(t, d = 7) { if (!t) return; t.dip = d; stopTweens(t.dipObj || (t.dipObj = {})); const o = t.dipObj; o.v = d; tween(o, { v: 0 }, 380, 'outBack', () => { t.dip = o.v; }); }
  // the tile the monkey is about to hop to rises a little and catches the light (the same for every tile: it says nothing)
  function anticipate(t) {
    if (!t) return; shineTile(t, 380);
    stopTweens(t.liftObj || (t.liftObj = {})); const o = t.liftObj; o.v = 0;
    tween(o, { v: 1 }, 160, 'outQuad', () => { t.lift = -4 * o.v; }).then(() => tween(o, { v: 0 }, 260, 'inOutSine', () => { t.lift = -4 * o.v; }));
  }
  // the tile splits along its crack: two halves turn apart and fall, with chips of stone and a puff of dust
  function splitTile(t, i) {
    const fx = tileFx[t.texName]; if (!fx) return;
    t.sprite.visible = false; t.lit.visible = false; t.shineS.visible = false;
    const halves = fx.halves.map((tx, k) => {
      const h = new PIXI.Sprite(tx); h.anchor.set(0.5, 0.1); h.scale.copyFrom(t.sprite.scale); t.addChildAt(h, 1); return h;
    });
    t.halves = halves;
    halves.forEach((h, k) => {
      const dir = k ? 1 : -1, o = { t: 0 }; h.anim = o;
      tween(o, { t: 1 }, 950, 'inQuad', q => { h.x = dir * (10 + 70 * q); h.y = 600 * q * q; h.rotation = dir * (0.15 + 1.1 * q); h.alpha = 1 - Math.max(0, q - 0.7) / 0.3; });
    });
    tween(t.label_, { y: t.label_.y + 380, alpha: 0, rotation: (i % 2 ? 0.6 : -0.6) }, 800, 'inQuad');
    burst(t.x, t.y + 16, 26, { color: 0x9FC2B0, speed: 320, life: 850, grav: 1200, size: 1.2 });
    burst(t.x, t.y + 6, 10, { color: 0xFFE2A0, speed: 260, life: 420, grav: 300, size: 0.7 });
  }
  function mendTile(t, i) {
    if (t.halves) { t.halves.forEach(h => { stopTweens(h.anim); h.destroy(); }); t.halves = null; }
    t.sprite.visible = true; t.lit.visible = true; stopTweens(t.label_);
    t.label_.y = t.sprite.height * 0.37 / (t.sq || 1); t.label_.rotation = 0; t.label_.alpha = i + 1 < (MODE[mode].flag || 4) ? 0.55 : 1;
  }
  // before a cracked tile the explorer leans in to look (the same for every cracked tile: it says nothing about what will happen)
  async function peek() { hrig.play('peek', { mix: 0.08, fadeSwap: 0.06 }); rig.play('crouch', { mix: 0.08 }); await wait(560); hrig.play('idle', { loop: true, mix: 0.12, fadeSwap: 0.06 }); rig.play('idle', { loop: true, mix: 0.12 }); }
  function popText(t, color) {
    t.setColor(color); t.scale.set(0.5);
    tween(t.scale, { x: 1.18, y: 1.18 }, 83, 'outQuad').then(() => tween(t.scale, { x: 1, y: 1 }, 250, 'outBack'));
  }
  // the plaque in money: "$3.52" with "3.52× · TILE 5" under it (without a round, the × alone)
  // one amount in money on the screen at a time (review 11.5: up to four amounts that disagreed): the plaque shows the ×,
  // the money rides on the monkey during the round and is the banner's during a celebration
  function plaqueWin(v, sub) { setPlaque(fmtX(v), sub || ''); }
  function heroMoney(v) {
    if (!moneyTag || !curCtx) return;
    if (!v) { moneyTag.visible = false; moneyTag.v = 0; return; }
    const str = curCtx.winMoney(curCtx.units(v));
    if (moneyTag.str !== str) {
      moneyTag.str = str; const sp = moneyTag.children[0], t = paintTex(str, 64);
      if (t) { const old = sp.texture; sp.texture = t; if (old && old._painted) old.destroy(true); } else moneyTag.setColor('#FFF2C4');
    }
    if (!moneyTag.visible) { moneyTag.visible = true; moneyTag.alpha = 1; }
    if (v > (moneyTag.v || 0)) { stopTweens(moneyTag.scale); moneyTag.scale.set(1.35); tween(moneyTag.scale, { x: 1, y: 1 }, 280, 'outBack'); }
    moneyTag.v = v;
  }
  // no value yet ('—'): the line alone, in the middle of the green panel (2026-11-29, the user: a faded, cut dash under the idol)
  function setPlaque(text, sub) { ui.plaque.classList.toggle('noval', !text || text === '—'); paintNum(ui.plaqueVal, text); ui.plaqueSub.textContent = sub || ''; ui.plaque.classList.remove('pop'); void ui.plaque.offsetWidth; ui.plaque.classList.add('pop'); }

  async function trapAt(i, kind, blessed = false) {
    const t = tiles[i - 1]; if (!t) return;
    const trapT0 = performance.now();
    const retex = n => { t.sprite.texture = tex[n]; t.texName = n; t.lit.texture = tileFx[n].lit; };
    retex('tile-cracked');
    sfx('crack'); shake(0.85);
    rig.play('fright', { mix: 0.02, fadeSwap: 0.04 });
    hrig.play('fright', { mix: 0.02, fadeSwap: 0.04, then: 'idle', thenMix: 0.3 });
    // the monkey's beanie flies off backwards, from where it sits on his head (monkey-rig.js)
    // With the fright clip the beanie stays on his head for its first 0.4 s (he crouches), and the clip itself has no
    // flying beanie (tools/build-anim.mjs --main --drop): this one leaves exactly when his head is bare, so there is
    // never a beanie on his head and another in the air (2026-11-25). With the drawing (no clip) it leaves at once.
    const launch = () => {
      const pop = window.LS_MONKEY.beanie, ms = RIG_S_NOW();
      beanie.scale.set(pop.w * ms / beanie.texture.width);
      beanie.visible = true; beanie.x = monkey.x + pop.x * ms; beanie.y = monkey.y + pop.y * ms; beanie.rotation = 0; beanie.alpha = 1;
      const b = { t: 0 }, bx = beanie.x, by = beanie.y;
      tween(b, { t: 1 }, 900, 'lin', k => { beanie.x = bx - 140 * k; beanie.y = by - 120 * Math.sin(k * Math.PI) + 260 * k * k; beanie.rotation = -4 * k; beanie.alpha = 1 - Math.max(0, k - 0.75) * 4; });
    };
    // the clip's own clock decides (a video can take a moment to start): his head is bare from 0.4 s into the clip.
    // No fright clip yet and a rest clip still playing (the first round): no flying beanie at all (review 2: two beanies)
    const bareHead = !flipM || !flipM.on || flipM.name === 'monkey-fright';
    if (!bareHead) { /* the rest clip keeps its beanie on */ }
    else if (flipM && flipM.name === 'monkey-fright') (async () => {
      const t0 = performance.now(), at = () => (flipM.vid ? flipM.vid.currentTime : flipM.t);
      while (flipM.name === 'monkey-fright' && at() < 0.4 && performance.now() - t0 < 1500) await new Promise(r => requestAnimationFrame(r));
      launch();
    })(); else launch();
    // the tile shudders under him (a flash of the crack), then splits and its halves fall into the chasm
    t.glow = 0; t.glowTo = 0; t.lit.tint = 0xFFB070; flashTile(t, 0.7, 0);
    const o = { t: 0 };
    await tween(o, { t: 1 }, 260, 'lin', k => { t.x = t.home.x + Math.sin(k * 46) * 5 * (1 - k); t.rotation = Math.sin(k * 33) * 0.035 * (1 - k); });
    t.rotation = 0; t.falling = true; t.lit.tint = 0xFFFFFF;
    splitTile(t, i);
    if (blessed && !filmBroken) { t.falling = true; await wait(200 * speedFn()); return; }   // the film shows his drop (filmFall)
    if (blessed) {
      // the blessed fall (v3): he does not scramble back, he drops into the chasm after the halves of the tile
      const fo = { t: 0 }, fx = monkey.x, fy = monkey.y; t.falling = true;
      // cartoon timing (2026-11-29, the user: the fall was lame): he hangs in the air for a beat, then drops, stretched
      // long and turning, and is gone before the gold wipe
      await tween(fo, { t: 1 }, 140, 'outQuad', k => { monkey.y = fy - 10 * k; });
      fo.t = 0;
      await tween(fo, { t: 1 }, 460, 'inCubic', k => { monkey.x = fx + (tileX(i) - fx) * Math.min(1, k * 2); monkey.y = fy - 10 + 560 * k * k; monkey.rotation = 0.5 * k; monkey.scale.set(1 - 0.12 * k, 1 + 0.2 * k); monkey.alpha = 1 - Math.max(0, k - 0.7) * 3.3; });
      monkey.rotation = 0; monkey.scale.set(1, 1);
      beanie.visible = false; return;
    }
    // he scrambles back to safety
    const back = i - 1 >= 1 ? tileX(i - 1) : START_X;
    await hopTo(back, standY(), { height: 40, ms: 280, scared: true });
    // the flying beanie is gone after 900 ms; the idle drawing (beanie on) only comes back after that
    await wait(Math.max(500, 940 - (performance.now() - trapT0)));
    if (bareHead) await beanieBack(); else rig.play('idle', { loop: true, mix: 0.25 });
  }
  // back at rest with his beanie on: it simply is on his head again (2026-12-02, the user: it fell from the top of the
  // screen; "I want it to just appear"). The idle clip and drawing wear it; no beanie drops in from above
  async function beanieBack() {
    beanie.visible = false;
    rig.play('idle', { loop: true, mix: 0.04 });
    if (flipM && flipM.has('monkey-idle')) flipM.start('monkey-idle', true); else if (flipM) flipM.stop();
  }

  /* ---------------- math v2 (2026-11-26): the idol's gaze and the relics ----------------
   * Both are decided before the first hop and shown at once (the book's bridge event): the gaze multiplies every tile
   * of the round, a relic is picked up when the monkey reaches its tile. Nothing here decides anything: the values come
   * from the events (bridge.tiles, hop.win, relic.win, save.win). */
  const RELIC_TAG = { mask: '×2', rope: 'ROPE' };
  const RELIC_GLOW = { coin: 'rgba(255,214,110,', mask: 'rgba(120,255,180,', rope: 'rgba(255,190,120,' };
  function clearRelics() {
    relicS.forEach(r => { [r, r.scale, r.glow].forEach(stopTweens); r.destroy({ children: true }); }); relicS = [];
    if (ropeTag) { stopTweens(ropeTag); ropeTag.destroy(); ropeTag = null; }
    if (gazeS) { stopTweens(gazeS.lvl); gazeS.lvl.v = 0; } curGaze = 0;
  }
  function relicSprite(kind, coin) {
    const c = new PIXI.Container(), g = RELIC_GLOW[kind];
    const glow = new PIXI.Sprite(glowTexture(64, [[0, g + '.75)'], [0.55, g + '.22)'], [1, g + '0)']])); glow.anchor.set(0.5); glow.blendMode = 'add'; glow.scale.set(1.6);
    const s = new PIXI.Sprite(tex[kind]); s.anchor.set(0.5); s.scale.set((kind === 'rope' ? 92 : 78) / s.texture.height);
    const tag = label(kind === 'coin' ? '+' + fmtX(coin) : RELIC_TAG[kind], kind === 'mask' ? '#B8FFD8' : '#FFE7A0', kind === 'coin' ? 21 : 24);
    tag.y = 58; tag.children[0].scale.set(0.5 * labelF);
    c.addChild(glow, s, tag); c.glow = glow; c.icon = s; c.kind = kind;
    return c;
  }
  // before the first hop: the relics drop onto their tiles; then, in a gaze round, the idol opens its eyes
  async function showSetup(e) {
    tiles.forEach((t, i) => {                 // the tile values of this round (with the gaze, when it multiplies)
      const v = e.tiles[i]; if (!v) return;
      t.val = v; t.label_.str = tileTxt(v); t.label_.setColor(numColor(i + 1, e.flag));
    });
    for (const [n, r] of (e.relics || []).entries()) {
      const c = relicSprite(r.kind, e.coin); c.i = r.i; c.x = tileX(r.i); c.baseY = c.y = TOP - 78; c.ph = r.i * 1.7; c.scale.set(0.01);
      if (narrow()) await camTo(c.x, TOP - 110, camState.z, 360);   // a portrait phone shows a few tiles: the camera goes to each relic
      world.addChild(c); relicS.push(c);
      SND.emit('relicShow', 3 + n * 2);
      tween(c.scale, { x: 1, y: 1 }, 320, 'outBack');
      burst(c.x, c.y, 12, { color: r.kind === 'mask' ? JADE : GOLD, speed: 220, life: 600, grav: 300, size: 0.7 });
      await wait(170);
    }
    if (e.relics && e.relics.length) await wait(220);
    curGaze = e.gaze > 1 ? e.gaze : 0;
    if (e.gaze > 1) await gazeMoment(e);
  }
  async function gazeMoment(e) {
    const x = '×' + e.gaze;
    if (narrow()) await camTo(IDOL_X - 120, TOP - 120, camState.z, 420);   // on a portrait phone the idol is out of view: look at it
    SND.emit('gaze'); shake(0.35);
    stopTweens(gazeS.lvl); tween(gazeS.lvl, { v: 1 }, 260, 'outQuad');
    burst(IDOL_X, TOP - 135, 30, { color: 0xFFE7A0, speed: 420, life: 900, grav: 200 });
    setPlaque(x, "THE IDOL'S GAZE");
    // the light runs back along the bridge from the idol, and every tile shows its new value
    for (let i = N; i >= 1; i--) {
      const t = tiles[i - 1];
      setTimeout(() => { if (t.destroyed) return; flashTile(t, 0.9, i >= e.flag ? 0.12 : 0); shineTile(t, 360); if (i >= e.flag) popText(t.label_, NUM.gold); }, (N - i) * 45 * speedFn());
    }
    const big = label(x, '#FFE7A0', 64); big.x = narrow() ? IDOL_X - 170 : (X0 + X1) / 2; big.y = TOP - 190; big.scale.set(0.3); fxLayer.addChild(big);
    tween(big.scale, { x: 1.25, y: 1.25 }, 220, 'outBack');
    await wait(760);
    await tween(big, { y: big.y - 40, alpha: 0 }, 360, 'inQuad');
    big.destroy({ children: true });
    tiles.forEach((t, i) => { if (i + 1 >= e.flag) t.label_.setColor(NUM.bronze); });
  }
  // the monkey picks up the relic on the tile he just reached
  async function takeRelic(e, coinValue) {
    const r = relicS.find(k => k.i === e.i && !k.taken); if (!r) return;
    r.taken = true;
    burst(r.x, r.y, 16, { color: e.kind === 'mask' ? JADE : GOLD, speed: 300, life: 700, grav: 400 });
    if (e.kind === 'coin') {
      SND.emit('relicCoin', 6);
      floatUp('+' + fmtX(coinValue));
      coinTo(r.x, r.y, () => setPile(Math.max(pileLevel, 1) + 1));
      await tween(r.scale, { x: 0.01, y: 0.01 }, 200, 'inQuad');
    } else if (e.kind === 'mask') {
      SND.emit('relicMask'); shake(0.3);
      floatUp('×2');
      tiles.forEach(t => { if (!t.falling && t.glowTo > 0) { flashTile(t, 1, 0.3); shineTile(t, 420); } });
      await tween(r, { y: monkey.y - 150, x: monkey.x }, 260, 'outQuad');
      tween(r.scale, { x: 1.8, y: 1.8 }, 200, 'outQuad');
      await tween(r, { alpha: 0 }, 260, 'inQuad');
    } else {
      SND.emit('relicRope');
      // the coil goes onto the monkey's back: he carries it until a tile gives way
      await tween(r, { x: monkey.x, y: monkey.y - 70 }, 220, 'outQuad');
      r.visible = false;
      ropeTag = new PIXI.Sprite(tex.rope); ropeTag.anchor.set(0.5); ropeTag.scale.set(30 / ropeTag.texture.height);
      ropeTag.x = -26; ropeTag.y = -58 * (RIG_S_NOW() / RIG_S); monkey.addChild(ropeTag);
      floatUp('ROPE');
    }
    r.visible = false;
  }
  // a tile gives way but the rope catches him: he swings under the gap and a fresh tile rises under his feet
  async function saveAt(i) {
    const t = tiles[i - 1]; if (!t) return;
    const n0 = t.texName, retex = n => { t.sprite.texture = tex[n]; t.texName = n; t.lit.texture = tileFx[n].lit; };
    retex('tile-cracked');
    SND.emit('ropeSave'); shake(0.7);
    rig.play('fright', { mix: 0.02, fadeSwap: 0.04 });
    hrig.play('fright', { mix: 0.02, fadeSwap: 0.04, then: 'idle', thenMix: 0.3 });
    t.glow = 0; t.glowTo = 0; t.lit.tint = 0xFFB070; flashTile(t, 0.7, 0);
    const o = { t: 0 };
    await tween(o, { t: 1 }, 240, 'lin', k => { t.x = t.home.x + Math.sin(k * 46) * 5 * (1 - k); t.rotation = Math.sin(k * 33) * 0.035 * (1 - k); });
    t.rotation = 0; t.falling = true; t.lit.tint = 0xFFFFFF;
    splitTile(t, i);
    if (ropeTag) ropeTag.visible = false;
    // the rope, from a beam high above the gap down to the monkey
    const ax = tileX(i), ay = TOP - 330, line = new PIXI.Graphics(); world.addChild(line);
    const draw = () => { line.clear(); line.moveTo(ax, ay).lineTo(monkey.x, monkey.y - 70 * (RIG_S_NOW() / RIG_S)).stroke({ width: 5, color: 0xC8923C }); line.moveTo(ax, ay).lineTo(monkey.x, monkey.y - 70 * (RIG_S_NOW() / RIG_S)).stroke({ width: 2, color: 0xFFE2A0, alpha: 0.7 }); };
    const x0 = monkey.x, y0 = monkey.y, x1 = tileX(i), s = { t: 0 };
    await tween(s, { t: 1 }, 640, 'inOutSine', k => { monkey.x = x0 + (x1 - x0) * k; monkey.y = y0 + Math.sin(k * Math.PI) * 95; monkey.rotation = Math.sin(k * Math.PI * 2) * 0.12; draw(); });
    monkey.rotation = 0;
    // the fresh tile rises under him
    if (t.halves) mendTile(t, i - 1);
    retex(n0); t.falling = true; t.x = t.home.x; t.y = t.home.y + 70; t.alpha = 0;
    tween(t, { y: t.home.y, alpha: 1 }, 300, 'outBack').then(() => { t.falling = false; shineTile(t, 400); });
    await wait(120);
    monkey.y = standY(); rig.play('land', { mix: 0.03, fadeSwap: 0.05, then: 'idle', thenMix: 0.2 });
    landTile(t, 1.3);
    burst(x1, TOP - 10, 14, { color: GOLD, speed: 260, life: 600, grav: 500 });
    tween(line, { alpha: 0 }, 320, 'lin').then(() => line.destroy());
    if (ropeTag) { ropeTag.destroy(); ropeTag = null; }
    await wait(200);
  }

  /* ---------------- the vault ---------------- */
  const GW = 150, GTOP = 520, GX0 = 260;
  const gX = k => GX0 + k * GW;
  function buildVault(kind) {
    gtiles.forEach(dropTile); gtiles = [];
    const vals = R.vault[kind].values, show = Math.min(vals.length, 60);
    for (let k = 0; k < show; k++) {
      const c = makeTile('tile-gold', Math.min(vals[k], R.cap), NUM.gold, 26);
      if (k > 0 && c.label_) { c.label_.str = '+' + c.label_.str; c.label_.setColor(NUM.gold); } c.sprite.scale.set((GW * 1.0) / c.sprite.texture.width); c.baseS = c.sprite.scale.y; c.label_.y = c.sprite.height * 0.37;
      c.x = gX(k); c.y = GTOP; c.home = { x: c.x, y: c.y };
      vaultWorld.addChild(c); gtiles.push(c);
    }
    // ropes in the HUD
    ui.ropes.replaceChildren(...Array.from({ length: R.vault[kind].ropes }, () => api.h('i', { class: 'rope', style: 'background-image:url(' + ART.rope + ')' })));
  }
  async function enterVault(kind, fromIdol) {
    // gold wipe: flash and swap the scene
    ui.wipe.classList.remove('go'); void ui.wipe.offsetWidth; ui.wipe.classList.add('go');
    SND.emit('wipe'); SND.tension(false); SND.playMusic('vault', 2);   // in the vault the music never drops a level (6.3)
    await wait(380);
    inVault = true; world.visible = false; vaultWorld.visible = true; bg.visible = false; bgV.visible = true; torches.forEach(g => { g.visible = false; });
    buildVault(kind);
    vaultWorld.addChild(monkey); monkey.x = gX(0); monkey.y = GTOP; rig.view.scale.set(RIG_S_VAULT); setPile(Math.max(pileLevel, 4));
    vaultWorld.addChildAt(hostC, vaultWorld.children.length - 1); hostC.x = gX(0) - 190; hostC.y = GTOP; hrig.play('pump', { mix: 0.05, fadeSwap: 0.05, then: 'idle', thenMix: 0.2 });
    templeFx.visible = false; fore.visible = false; ground.visible = false; bgMid.visible = false;
    camState = { x: monkey.x + vlead(), y: GTOP - 90, z: 1.1 }; applyCam();
    ui.ropes.hidden = false; appEl.classList.add('ls-in-vault');
    plaqueWin(R.vault[kind].values[0] + (fromIdol || 0), 'THE VAULT');
    // the entry card (review 11.5: there was none): the name, the ropes, the rule, held 1.5 s (a tap skips)
    await vaultCard(kind === 'grand' ? 'THE GRAND VAULT' : 'THE VAULT', R.vault[kind].ropes + ' ROPES · EVERY GOLDEN TILE PAYS MORE', 1500);
  }
  function leaveVault() {
    inVault = false; world.visible = true; vaultWorld.visible = false; bg.visible = true; bgV.visible = false; torches.forEach(g => { g.visible = true; });
    world.addChildAt(monkey, world.children.length - 1); rig.view.scale.set(RIG_S);
    world.addChildAt(hostC, world.children.indexOf(monkey)); hostC.x = HOST_X; hostC.y = TOP;
    templeFx.visible = true; fore.visible = true; ground.visible = true; bgMid.visible = true;
    ui.ropes.hidden = true; ui.vaultTitle.hidden = true; appEl.classList.remove('ls-in-vault');
    gtiles.forEach(dropTile); gtiles = [];
  }
  // the Vault's entry and end cards: a title and a line under it, held for ms (the spin button or Space skips)
  async function vaultCard(title, line, ms) {
    const el = ui.vaultTitle; el.innerHTML = ''; el.append(document.createTextNode(title));
    const sm = document.createElement('small'); sm.textContent = line; el.append(sm);
    el.hidden = false; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in');
    SND.emit('flag'); shake(0.3);
    { const r = el.getBoundingClientRect(), b = full.getBoundingClientRect(); coinBurst(r.left - b.left + r.width / 2, r.top - b.top + r.height / 2, 18, { up: 1.2, spread: 1.6 }); }
    let done = false; const prev = skipBig; skipBig = () => { done = true; };
    const t0 = performance.now(); while (!done && performance.now() - t0 < ms * speedFn()) await tick();
    skipBig = prev; el.hidden = true;
  }

  /* ---------------- win celebrations (2026-11-26, the user: many more animations and cool things when he wins more than
   * he played). Every win above the play amount gets a show, and it grows with the win:
   *   under the big-win line: the victory lap (gold runs along the tiles he won on, a coin jumps from each, the chimes
   *   climb), a banner WIN / NICE WIN / GREAT WIN / SUPERB WIN (tiers from the math, tuning.tiers) with turning sun rays
   *   and a counting amount, a coin fountain from the monkey, joy hops, glints on the explorer's treasure;
   *   the big-win card: the title climbs FINE FIND -> TREASURE HAUL -> TEMPLE FORTUNE while the count passes each line
   *   (slam, flash, coins, shake), coins rain the whole time, and the last number lands with a burst. ---------------- */
  // coins and glints are drawn on one 2D canvas over the whole stage (above the banner and the big-win card)
  const CF = { parts: [], ctx: null, cv: null, w: 1, h: 1, dpr: 1, img: null, glint: null, dirty: false };
  function cfInit(cv) {
    CF.cv = cv; CF.ctx = cv.getContext('2d');
    CF.img = new Image(); CF.img.src = ART.coin;
    const g = document.createElement('canvas'); g.width = g.height = 64; const q = g.getContext('2d');
    const gr = q.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,250,225,1)'); gr.addColorStop(0.22, 'rgba(255,220,130,.75)'); gr.addColorStop(1, 'rgba(255,200,80,0)');
    q.fillStyle = gr; q.fillRect(0, 0, 64, 64);
    q.fillStyle = 'rgba(255,255,240,.95)'; q.beginPath();
    [[32, 0], [35, 29], [64, 32], [35, 35], [32, 64], [29, 35], [0, 32], [29, 29]].forEach(([x, y], i) => i ? q.lineTo(x, y) : q.moveTo(x, y));
    q.closePath(); q.fill(); CF.glint = g;
  }
  function cfResize(w, h) {
    if (!CF.cv) return; CF.dpr = Math.min(2, window.devicePixelRatio || 1); CF.w = w; CF.h = h;
    CF.cv.width = Math.round(w * CF.dpr); CF.cv.height = Math.round(h * CF.dpr); CF.dirty = true;
  }
  const U = () => Math.min(CF.w, CF.h * 16 / 9) / 100 * (CF.w / CF.h < 1.2 ? 1.3 : 1);   // the HUD's --u
  // coins thrown up from a point (stage px): they flip on their axis, fall, and fade
  function coinBurst(x, y, n, { up = 1, spread = 1, size = 1 } = {}) {
    const u = U();
    for (let i = 0; i < n && CF.parts.length < 480; i++) {
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.5 * spread, v = u * (50 + Math.random() * 50) * up;
      CF.parts.push({ k: 0, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: u * 170, s: u * (2.3 + Math.random() * 1.5) * size,
        spin: Math.random() * 6, vs: 7 + Math.random() * 11, rot: (Math.random() - 0.5) * 0.7, life: 2.8, max: 2.8 });
    }
  }
  // coins falling from above the stage
  function coinRain(n, size = 1) {
    const u = U();
    for (let i = 0; i < n && CF.parts.length < 480; i++) CF.parts.push({ k: 0, x: Math.random() * CF.w, y: -u * (4 + Math.random() * 12),
      vx: (Math.random() - 0.5) * u * 10, vy: u * (18 + Math.random() * 30), g: u * 95, s: u * (2.1 + Math.random() * 1.8) * size,
      spin: Math.random() * 6, vs: 5 + Math.random() * 9, rot: (Math.random() - 0.5) * 0.7, life: 5, max: 5 });
  }
  // little stars that twinkle once round a point
  function glints(x, y, n, r) {
    const u = U();
    for (let i = 0; i < n && CF.parts.length < 360; i++) {
      const a = Math.random() * Math.PI * 2, d = Math.random() * r, life = 0.45 + Math.random() * 0.5;
      CF.parts.push({ k: 1, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d, vx: 0, vy: -u * 4, g: 0, s: u * (1.6 + Math.random() * 2.6), life, max: life, wait: Math.random() * 0.35 });
    }
  }
  function cfTick(s) {
    const c = CF.ctx; if (!c) return;
    if (!CF.parts.length) { if (CF.dirty) { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, CF.cv.width, CF.cv.height); CF.dirty = false; } return; }
    CF.dirty = true; s = Math.min(0.05, s) / speedFn();
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, CF.cv.width, CF.cv.height); c.setTransform(CF.dpr, 0, 0, CF.dpr, 0, 0);
    const img = CF.img, ok = img && img.complete && img.naturalWidth, ar = ok ? img.naturalWidth / img.naturalHeight : 1;
    let n = 0;
    for (const p of CF.parts) {
      if (p.wait > 0) { p.wait -= s; CF.parts[n++] = p; continue; }
      p.life -= s; p.vy += p.g * s; p.x += p.vx * s; p.y += p.vy * s; p.spin += p.vs * s;
      if (p.life <= 0 || p.y > CF.h + 80) continue;
      CF.parts[n++] = p;
      if (p.k === 0) {
        if (!ok) continue;
        const fx = Math.cos(p.spin); if (Math.abs(fx) < 0.06) continue;
        c.globalAlpha = Math.min(1, p.life / 0.4); c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.scale(fx, 1);
        c.drawImage(img, -p.s * ar / 2, -p.s / 2, p.s * ar, p.s);
        if (fx < 0) { c.globalAlpha *= 0.35; c.globalCompositeOperation = 'source-atop'; c.fillStyle = '#5a3a08'; c.fillRect(-p.s * ar / 2, -p.s / 2, p.s * ar, p.s); c.globalCompositeOperation = 'source-over'; }
        c.restore();
      }
    }
    CF.parts.length = n;
    c.globalCompositeOperation = 'lighter';
    for (const p of CF.parts) {
      if (p.k !== 1 || p.wait > 0) continue;
      const q = 1 - p.life / p.max, k = Math.sin(q * Math.PI), sz = p.s * (0.4 + k);
      c.globalAlpha = k; c.drawImage(CF.glint, p.x - sz / 2, p.y - sz / 2, sz, sz);
    }
    c.globalCompositeOperation = 'source-over'; c.globalAlpha = 1;
  }
  const tick = () => new Promise(r => setTimeout(r, 30));
  const stagePt = (c, x, y) => { const p = c.toGlobal({ x, y }); return { x: p.x - WIN.x, y: p.y - WIN.y }; };
  const monkeyPt = (dy = -60) => stagePt(monkey.parent, monkey.x, monkey.y + dy * (RIG_S_NOW() / RIG_S));
  const packPt = () => { const pk = PACK.idle; return stagePt(hostC, pk[0] * HS, pk[1] * HS); };
  // gold runs along the tiles he won on: each flashes, a coin jumps out, and the chimes climb
  function victoryLap(list, gap = 80) {
    list.forEach((t, k) => wait(k * gap).then(() => {
      if (!t || t.destroyed || t.falling) return;
      flashTile(t, 1, 0.45); shineTile(t, 420); popText(t.label_, '#FFF2B8');
      SND.emit('tileWin', Math.min(10, k + 1));
      const p = stagePt(t.parent, t.x, t.y + 12); coinBurst(p.x, p.y, 2, { up: 0.75, size: 0.8, spread: 0.7 }); glints(p.x, p.y, 2, U() * 3);
    }));
    return list.length * gap;
  }
  // the monkey jumps for joy on the spot (the cheer clip keeps playing)
  async function joyHop(h = 44) {
    const y0 = monkey.y, o = { t: 0 };
    monkey.scale.set(1.1, 0.88); await tween(monkey.scale, { x: 1, y: 1 }, 90, 'outQuad');
    await tween(o, { t: 1 }, 400, 'lin', k => { const a = Math.sin(k * Math.PI); monkey.y = y0 - a * h; monkey.scale.set(1 - 0.05 * a, 1 + 0.07 * a); });
    monkey.y = y0; monkey.scale.set(1.13, 0.86); await tween(monkey.scale, { x: 1, y: 1 }, 220, 'outBack');
  }
  // the win tiers (review 11.5: WIN / NICE / GREAT / SUPERB were one template with generic names): the smallest win has
  // no title, the others have painted titles from the temple, and every tier adds to the one before it (lvFx)
  const WIN_LV = ['', 'BOLD STEP', 'GOLDEN STEP', 'GIANT LEAP'], WIN_ART = ['', 'title-bold', 'title-golden', 'title-giant'];
  // the bar counts with a celebration, in the amount's own display steps (cents for $, more for BTC)
  function barCount(ctx, u, units) {
    const dec = ((ctx.winMoney(units).match(/[.,](d+)/) || [, '00'])[1]).length, step = 1e6 / Math.pow(10, Math.min(6, dec));
    ctx.setWin(Math.min(units, Math.round(u / step) * step), false);
  }
  function setTitle(el, text, art) {
    if (art && ART[art]) el.innerHTML = '<img class="ls-ttl" alt="' + text + '" src="' + ART[art] + '">';
    else el.textContent = text;
    el.hidden = !text;
  }
  // what each tier adds: 1 the explorer cheers and the rays turn; 2 a rain of coins, the torches flare, a flash;
  // 3 the idol opens its eyes, the temple shakes in pulses
  function lvFx(lv, sp) {
    if (lv >= 1) hrig.play('win', { mix: 0.03, fadeSwap: 0.04, then: 'idle', thenMix: 0.3 });
    if (lv >= 2) { coinRain(14 + (lv - 2) * 18); retrigger(ui.flash, 'go'); torchFlare = 1; }
    if (lv >= 3 && gazeS) {
      stopTweens(gazeS.lvl); tween(gazeS.lvl, { v: 1 }, 220, 'outQuad');
      burst(IDOL_X, TOP - 135, 30, { color: 0xFFE7A0, speed: 460, life: 900, grav: 200 });
      (async () => { for (let i = 0; i < 3; i++) { await wait(520 * sp); shake(0.3); } })();
    }
  }
  const fmtMul = x => (Math.round(x * 100) / 100).toFixed(2) + '×';
  // every win above the play amount, under the big-win line
  async function winShow(ctx, x, lap) {
    const tu = MODE[ctx.mode].tuning.tiers || []; let lv = 0; for (let i = 0; i < 3; i++) if (x >= (i === 0 ? Math.min(2, tu[0] || 2) : tu[i])) lv = i + 1;
    const sp = speedFn(), units = ctx.winUnits;
    let done = false; skipBig = () => { done = true; };
    rig.play('win', { mix: 0.03, fadeSwap: 0.04, then: 'idle', thenMix: 0.3 });
    hrig.play('win', { mix: 0.03, fadeSwap: 0.04, then: 'idle', thenMix: 0.3 });
    SND.emit('winSmall');
    ui.plaque.classList.add('hot'); heroMoney(0);
    // Every win above the play gets a real show (2026-11-28, the user: "a more serious celebration when the prize is bigger
    // than the play, and the money on the screen"; catalog item 3: about 1.6 s under the first tier, and 650 / 2100 / 2100 ms
    // before / count / hold from the first tier of a big win). The half second of 2026-11-26 is only for wins under the play,
    // which this game does not have. Tap skips, TURBO halves it all.
    const lapMs = victoryLap(lap, lv ? 80 : 45), l0 = performance.now();
    while (!done && performance.now() - l0 < Math.min(lapMs, lv ? 650 : 300) * sp) await tick();
    // the banner stamps in, the coins fly
    const w = ui.win; w.dataset.lv = String(lv); w.classList.remove('land', 'out');
    setTitle(ui.winT, WIN_LV[lv], WIN_ART[lv]); paintNum(ui.winAmt, ctx.money(0)); ui.winX.textContent = fmtMul(x);
    w.hidden = false; void w.offsetWidth; lvFx(lv, sp);
    const m = monkeyPt(); coinBurst(m.x, m.y, 8 + lv * 9, { up: 1 + lv * 0.12 }); glints(m.x, m.y, 6 + lv * 3, U() * 6);
    const pp = packPt(); glints(pp.x, pp.y, 4 + lv * 2, U() * 3);
    if (lv >= 2) coinRain(10 + (lv - 2) * 16);
    shake(0.16 + lv * 0.1);
    (async () => { for (let i = 0; i < (lv >= 2 ? 2 : 1); i++) await joyHop(34 + lv * 8); })();
    const dur = [520, 1500, 1800, 2100][lv] * sp, stop = SND.count(dur / 1000, Math.max(0, lv - 1)), t0 = performance.now();
    while (!done) {
      const p = Math.min(1, (performance.now() - t0) / dur);
      { const u = Math.round(units * (1 - Math.pow(1 - p, 3))); paintNum(ui.winAmt, ctx.money(u)); barCount(ctx, u, units); }
      if (lv && Math.random() < 0.18 + lv * 0.1) { const q = monkeyPt(); coinBurst(q.x, q.y, 1, { up: 0.9 }); }
      if (p >= 1) break;
      await tick();
    }
    paintNum(ui.winAmt, ctx.winMoney(units)); ctx.setWin(units, false); if (stop) stop(); SND.emit('countEnd');
    w.classList.add('land');
    // the second hit when the amount lands: coins out of it, a shake, the monkey jumps again
    { const r = ui.winAmt.getBoundingClientRect(), b = full.getBoundingClientRect(); coinBurst(r.left - b.left + r.width / 2, r.top - b.top + r.height / 2, 10 + lv * 8, { up: 1.1, spread: 1.2 }); }
    shake(0.12 + lv * 0.08); joyHop(30 + lv * 6);
    { const r = ui.winAmt.getBoundingClientRect(), b = full.getBoundingClientRect(); glints(r.left - b.left + r.width / 2, r.top - b.top + r.height / 2, 6 + lv * 2, r.width * 0.5); }
    done = false; const end = performance.now() + [800, 1000, 1600, 2100][lv] * sp;
    while (!done && performance.now() < end) await tick();
    skipBig = null; w.classList.add('out'); ui.plaque.classList.remove('hot');
    await new Promise(r => setTimeout(r, 200));
    w.hidden = true; w.classList.remove('land', 'out');
    if (lv >= 3 && gazeS && !curGaze) { stopTweens(gazeS.lvl); tween(gazeS.lvl, { v: 0 }, 500, 'inQuad'); }
  }
  /* the big-win card (own, so tiers follow each mode's threshold from the math) */
  // the tiers of the big-win card, from the mode's threshold (10x in a flag mode): 10x / 18x / 27x, so the top one comes
  // about once in 450 rounds (catalog item 3: the top tier at least once in 500; it was 250x, once in 10,858)
  /* the big win (rebuilt 2026-11-28, the user: "the wins are really lame, I won about 150 and it was pathetic... it is a
   * casino game"). Before, the top tier began at 27x, so 30x and 150x got the same show. Now five tiers, by what the round
   * cost: BIG 10x, MEGA 25x, EPIC 50x, LEGENDARY 100x, MYTHIC 250x (the max win keeps LEGEND OF THE VAULT). The stage goes
   * dark and the whole screen is the win: a huge number in the middle, the painted title over it. The count climbs tier by
   * tier, each tier its own stretch: the number runs up to the next line, the title slams in, a flash, a fountain of coins,
   * the temple shakes and the chord rises; then on to the next. 150x passes four titles in about 10 s. */
  const TIERS = [{ r: 10, label: 'BIG WIN', art: 'title-big' }, { r: 25, label: 'MEGA WIN', art: 'title-mega' }, { r: 50, label: 'EPIC WIN', art: 'title-epic' },
    { r: 100, label: 'LEGENDARY WIN', art: 'title-legendary' }, { r: 250, label: 'MYTHIC WIN', art: 'title-mythic' }];
  const BIG_AT = TIERS[0].r;
  function cardPt() { const r = ui.bigCard.getBoundingClientRect(), b = full.getBoundingClientRect(); return { x: r.left - b.left + r.width / 2, y: r.top - b.top + r.height / 2, w: r.width, h: r.height }; }
  function retrigger(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }
  // coins shot up from the bottom of the screen (the middle and both corners)
  function fountain(n) {
    const w = CF.w, h = CF.h;
    coinBurst(w * 0.5, h + U() * 2, n, { up: 2.0, spread: 0.55, size: 1.15 });
    coinBurst(w * 0.12, h + U() * 2, Math.round(n * 0.5), { up: 1.8, spread: 0.4 });
    coinBurst(w * 0.88, h + U() * 2, Math.round(n * 0.5), { up: 1.8, spread: 0.4 });
  }
  // the count passed the next line: the title slams in, a flash, coins everywhere, the temple shakes, the chord rises
  function tierUp(i) {
    setTitle(ui.bigLabel, TIERS[i].label, TIERS[i].art); ui.big.dataset.tier = String(i); lvFx(Math.min(3, i + 1), speedFn());
    retrigger(ui.bigCard, 'up'); retrigger(ui.flash, 'go'); retrigger(ui.big, 'boom');
    const c = cardPt(); coinBurst(c.x, c.y, 22 + i * 12, { up: 1.4, spread: 1.9 }); glints(c.x, c.y, 14 + i * 5, c.w * 0.6);
    fountain(16 + i * 10); shake(0.45 + i * 0.12); SND.emit('tierUp', Math.min(10, i * 2)); SND.setLevel(2);
    rig.play('win', { mix: 0.03, fadeSwap: 0.04, then: 'winLoop', thenMix: 0.05 });
    hrig.play('pump', { mix: 0.04, fadeSwap: 0.04, then: 'winLoop', thenMix: 0.05 });
  }
  async function bigWin(ctx, x, lap) {
    const cost = Math.max(1, ctx.cost), r = x / cost;
    if (r < BIG_AT && !ctx.capped) return;
    let tier = 0; TIERS.forEach((t, i) => { if (r >= t.r) tier = i; });
    const sp = speedFn(), units = ctx.winUnits, card = ui.big;
    if (lap && lap.length) victoryLap(lap);
    heroMoney(0);
    let cur = 0; card.dataset.tier = '0'; card.classList.remove('land'); ui.bigCard.classList.remove('up'); card.hidden = false;
    setTitle(ui.bigLabel, TIERS[0].label, TIERS[0].art); paintNum(ui.bigAmt, ctx.money(0)); lvFx(1, sp);
    rig.play('win', { mix: 0.03, fadeSwap: 0.04, then: 'winLoop', thenMix: 0.05 });
    hrig.play('win', { mix: 0.03, fadeSwap: 0.04, then: 'winLoop', thenMix: 0.05 });
    SND.emit('bigWin'); SND.hold(0.05); SND.setLevel(2);
    // the stretches of the count: up to each next line, then to the win. The max win counts 12 s in all.
    const ends = []; for (let i = 0; i < tier; i++) ends.push(TIERS[i + 1].r / r); ends.push(1);
    const segMs = i => (ctx.capped ? 12000 / ends.length : i === ends.length - 1 ? 2300 : 1700) * sp;
    const total = ends.reduce((a, _, i) => a + segMs(i), 0);
    const stopCount = SND.count(total / 1000, ctx.capped ? 4 : Math.min(4, tier));
    retrigger(ui.flash, 'go'); shake(0.55); retrigger(card, 'boom');
    await tick(); { const c = cardPt(); coinBurst(c.x, c.y + c.h * 0.4, 30, { up: 1.4, spread: 1.6 }); glints(c.x, c.y, 14, c.w * 0.6); fountain(18); }
    let hopping = true; (async () => { while (hopping) { await joyHop(56); await wait(90); } })();
    let done = false; skipBig = () => { done = true; };
    let seg = 0, t0 = performance.now() + 700 * sp, from = 0, rainAt = 0, glintAt = 0, fountAt = 0;   // BIG WIN first, 0.7 s
    card.classList.toggle('max', !!ctx.capped);
    while (!done) {
      const now = performance.now();
      if (now < t0) { await tick(); continue; }
      const p = Math.min(1, (now - t0) / segMs(seg)), e = seg === ends.length - 1 ? 1 - Math.pow(1 - p, 3) : p * (2 - p);
      const f = from + (ends[seg] - from) * e;
      paintNum(ui.bigAmt, ctx.money(Math.round(units * f))); barCount(ctx, Math.round(units * f), units);
      if (now - rainAt > 100) { rainAt = now; coinRain(2 + cur * 3); }
      if (now - glintAt > 220) { glintAt = now; const c = cardPt(); glints(c.x, c.y, 3, c.w * 0.65); }
      if (cur >= 2 && now - fountAt > 650) { fountAt = now; fountain(6 + cur * 3); }
      if (p >= 1) {
        if (seg === ends.length - 1) break;
        from = ends[seg]; seg++; tierUp(++cur); t0 = performance.now() + 750 * sp;   // the new title has its moment
      }
      await tick();
    }
    while (cur < tier) tierUp(++cur);                                            // skipped: straight to the top title
    paintNum(ui.bigAmt, ctx.winMoney(units)); ctx.setWin(units, false); stopCount(); SND.emit('countEnd');
    if (ctx.capped) { setTitle(ui.bigLabel, 'LEGEND OF THE VAULT', 'title-legend'); card.dataset.tier = '4'; retrigger(ui.bigCard, 'up'); lvFx(3, sp); }
    // the last number lands: the biggest flash, a last fountain
    retrigger(card, 'land'); retrigger(ui.flash, 'go'); retrigger(card, 'boom'); shake(0.7);
    { const c = cardPt(); coinBurst(c.x, c.y, 36 + tier * 14, { up: 1.55, spread: 2.1 }); glints(c.x, c.y, 22, c.w * 0.7); fountain(24 + tier * 8); }
    const pp = packPt(); glints(pp.x, pp.y, 10, U() * 4);
    done = false; skipBig = () => { done = true; };
    const end = performance.now() + (2600 + tier * 450) * sp;   // hold: 2.6 to 4.4 s
    while (!done && performance.now() < end) { if (Math.random() < 0.45) coinRain(1 + (tier >> 1)); await tick(); }
    hopping = false; skipBig = null; card.hidden = true; card.classList.remove('land', 'boom'); SND.hold(1);
    hrig.play('idle', { loop: true, mix: 0.3, fadeSwap: 0.08 });
  }

  // after a round, the tiles that fell rise back out of the chasm (the bridge never stays broken between rounds)
  function restoreBridge() {
    tiles.forEach((t, i) => {
      if (!t.falling) return;
      stopTweens(t); t.falling = false; t.rotation = 0; t.x = t.home.x; t.y = t.home.y + 140; t.alpha = 0;
      { const n = i + 1 >= 10 ? 'tile-cracked' : 'tile'; t.sprite.texture = tex[n]; t.texName = n; t.lit.texture = tileFx[n].lit; } mendTile(t, i);
      const o = { v: 140 }; t.falling = true;
      tween(o, { v: 0 }, 560, 'outBack', () => { if (t.destroyed) return; t.y = t.home.y + o.v; t.alpha = Math.min(1, 1 - o.v / 140 + 0.2); })
        .then(() => { if (t.destroyed) return; t.falling = false; t.alpha = 1; burst(t.x, t.y + 10, 8, { color: 0x9FC2B0, speed: 160, life: 500, grav: 600, size: 0.7 }); shineTile(t, 400); });
    });
  }

  /* ---------------- the round ---------------- */
  function reset() {
    tweens.clear(); skipBig = null; meterReset();
    if (deep) { deep.visible = deepFg.visible = false; deep.removeChildren(); deepFg.removeChildren(); fallSp = null; fallOn = false; grabOn = false; grabSp = null; deepScroll.y = 0; }
    if (film) { film.wrap.classList.remove('on'); for (const k of ['enter', 'grab', 'loop']) { film[k].pause(); film[k].classList.remove('on'); } } monkey.alpha = 1; if (appEl) appEl.classList.remove('ls-in-fall');
    if (inVault) leaveVault();
    monkey.x = START_X; monkey.y = standY(); monkey.rotation = 0; monkey.scale.set(1, 1);
    beanie.visible = false; idolS.visible = true; idolS.y = TOP + 6; idolS.alpha = 1; setPile(0); idleT = 0;
    clearRelics(); heroMoney(0);
    buildBridge();
    camState = homeCam(); applyCam();
    rig.play('idle', { loop: true, mix: 0.15 });
    hrig.play('idle', { loop: true, mix: 0.15 });
    setPlaque('—', 'FLAG ON TILE ' + (MODE[mode].flag || '-'));
    ui.big.hidden = true; ui.ropes.hidden = true; ui.vaultTitle.hidden = true;
    ui.win.hidden = true; ui.plaque.classList.remove('hot'); CF.parts.length = 0;
  }

  let roundOn = false, roundsPlayed = 0;   // a round is being shown (the late loading waits for its end)
  async function play(events, ctx) {
    roundOn = true; roundsPlayed++; try { return await playRound(events, ctx); } finally { roundOn = false; }
  }
  async function playRound(events, ctx) {
    curCtx = ctx; hurryOn = false;
    speedFn = () => ctx.speed() * (hurryOn ? 0.35 : 1);
    // standard 1.5 (2026-11-28, the user: "nothing, only turbo"): a tap on the screen does nothing and the round is never
    // shortened (the tap-to-hurry layer is gone). Over the spin button a layer only skips a celebration (5.8, 8.1)
    if (ui.hurryMedal) ui.hurryMedal.hidden = false;
    if (MODE[ctx.mode] && MODE[ctx.mode].flag) mode = ctx.mode;
    reset(); appEl.classList.add('ls-round');   // the gauge shows only while a round runs (game.css)
    const flag = MODE[ctx.mode].flag;
    let win = 0, reach = 0, vaultKind = null, from = 0, ropes = 0, gk = 0;
    SND.wake(); SND.playMusic('temple', 0); SND.setLevel(1);
    // math v2: the relics and the idol's gaze are shown before he sends the monkey off (the whole bridge is in view)
    const setup = flag && events.find(e => e && e.type === 'bridge');
    if (setup) await showSetup(setup);
    if (flag) {
      hrig.play('wave', { mix: 0.08, fadeSwap: 0.06, then: 'idle', thenMix: 0.25 });   // he sends his monkey off across the bridge
      await camTo(monkey.x + lead(), TOP - 110, Z(1.32), 520);
    }
    // the monkey stands on tile i with the round now worth w (from the event): the tile pays, the coin flies to the pack
    const reached = (i, w) => {
      const t = tiles[i - 1];
      if (i < flag || !t) return;
      const prev = win; win = w; setMeter(win);
      {
          popText(t.label_, NUM.gold); t.label_.alpha = 1; flashTile(t, i === flag ? 0.85 : 0.6, 0.2); shineTile(t, 360);
          musicFor(ctx, win); heroMoney(win);
          const lvl = i - flag + 1;
          coinTo(t.x, t.y + 26, () => setPile(lvl));
          if (i === flag) {
            hrig.play('pump', { mix: 0.05, fadeSwap: 0.05, then: 'idle', thenMix: 0.2 });
            sfx('flag'); burst(flagS.x + 10, flagS.y - 80, 26, { color: GOLD, speed: 380, life: 900, grav: 700 });
            tween(flagS.scale, { x: flagS.scale.x * 1.15, y: flagS.scale.y * 1.15 }, 120).then(() => tween(flagS.scale, { x: FLAG_H / flagS.texture.height, y: FLAG_H / flagS.texture.height }, 300, 'outBack'));
            plaqueWin(win, 'SECURED AT THE FLAG');
          } else { sfx('step', i - flag); plaqueWin(win, 'TILE ' + i); }
      }
    };
    for (const e of events) {
      if (!e || !e.type) continue;
      if (e.type === 'hop') {
        if (e.i >= 10) await peek();
        if (flag && e.i > flag && win > 0) await suspense(tiles[e.i - 1], e.i - flag);   // the tension before each step past the flag
        anticipate(tiles[e.i - 1]);
        await hopTo(tileX(e.i), standY());
        reach = e.i;
        landTile(tiles[e.i - 1], e.i >= flag ? 1.2 : 1);
        camTo(Math.min(monkey.x + lead(), W), TOP - 110, Z(1.32), 420);
        reached(e.i, e.win);
        if (e.i === N - 1) SND.tension(true);          // one tile from the idol: the music holds its breath (6.4)
        await wait(90);
      } else if (e.type === 'save') {           // math v2: the rope catches him on a tile that gives way
        if (e.i >= 10) await peek();
        await saveAt(e.i);
        reach = e.i;
        camTo(Math.min(monkey.x + lead(), W), TOP - 110, Z(1.32), 420);
        if (e.i >= flag) reached(e.i, e.win); else setPlaque('—', 'SAVED BY THE ROPE');
        if (e.i === N - 1) SND.tension(true);
        await wait(90);
      } else if (e.type === 'relic') {          // math v2: he picks up the relic on this tile
        const coin = setup ? setup.coin : 0;
        await takeRelic(e, e.win > win ? e.win - win : coin);   // past the flag: what it really adds (a mask doubles the coin too)
        if (e.win > win) {
          win = e.win; musicFor(ctx, win); heroMoney(win); setMeter(win);
          plaqueWin(win, e.kind === 'mask' ? 'THE MASK DOUBLES IT' : 'A GOLD COIN');
          tiles.forEach(t => { if (t.glowTo > 0 && !t.falling) shineTile(t, 380); });
        } else if (e.kind === 'rope') { if (win) plaqueWin(win, 'ROPE: SAVES ONE FALL'); else setPlaque('—', 'THE ROPE SAVES ONE FALL'); }
        else if (win) plaqueWin(win, e.kind === 'mask' ? 'MASK ×2' : 'COIN'); else setPlaque('—', e.kind === 'mask' ? 'MASK: ×2 FROM THE FLAG' : 'COIN: PAID FROM THE FLAG');
        await wait(120);
      } else if (e.type === 'trap') {
        if (e.i >= 10) await peek();
        SND.tension(false);
        const blessed = events[events.indexOf(e) + 1]?.type === 'fall';
        if (reach < flag && !blessed) meterDrain();   // a fall before the flag empties the gauge; after it the win is kept
        await trapAt(e.i, e.kind, blessed);
        if (reach < flag && !blessed) { setPlaque('—', 'THE FLAG WAS NOT REACHED'); SND.emit('lose'); }
      } else if (e.type === 'fall') {
        const at = events.indexOf(e), rest = []; for (let j = at + 1; j < events.length && (events[j].type === 'ledge' || events[j].type === 'river'); j++) rest.push(events[j]);
        win = await blessedFall(rest, ctx, e.from, e.gaze || 1, true);   // math v7: a rare fall (about 1 in 111), always the whole film   // e.gaze: only in the FREE FALL buy
      } else if (e.type === 'ledge' || e.type === 'river') {
        /* played by blessedFall */
      } else if (e.type === 'idol') {
        win = e.win;
        await camTo(IDOL_X - 120, TOP - 110, Z(1.32), 400);
        await hopTo(IDOL_X - 78, standY() - 4, { height: 60 });
        SND.tension(false); sfx('idol'); shake(0.45);
        tween(idolS, { y: idolS.y - 40 }, 400, 'outBack');
        burst(IDOL_X, TOP - 120, 40, { color: JADE, speed: 520, life: 1100, grav: 600 });
        rig.play('win', { mix: 0.03, fadeSwap: 0.04 });
        hrig.play('win', { mix: 0.03, fadeSwap: 0.04, then: 'winLoop', thenMix: 0.05 });
        plaqueWin(win, 'THE IDOL'); heroMoney(win); setMeter(win);
        // the idol wakes (review 2: the peak had no tension): its eyes blaze, the temple trembles, the light pours out
        if (gazeS) { stopTweens(gazeS.lvl); tween(gazeS.lvl, { v: 1 }, 260, 'outQuad'); }
        torchFlare = 1; retrigger(ui.flash, 'go');
        await camTo(IDOL_X - 60, TOP - 140, Z(1.6), 520);
        for (let i = 0; i < 3; i++) { shake(0.35 + i * 0.15); burst(IDOL_X, TOP - 135, 18 + i * 10, { color: 0xFFE7A0, speed: 380 + i * 80, life: 900, grav: 200 }); await wait(260); }
        await wait(300);
      } else if (e.type === 'vault') {
        vaultKind = e.kind; from = e.from; ropes = e.ropes; gk = 0;
        await enterVault(e.kind, from);
        heroMoney(Math.min(R.cap, from + R.vault[e.kind].values[0]));
      } else if (e.type === 'gold') {
        anticipate(gtiles[e.k]);
        await hopTo(gX(e.k), GTOP, { height: 60 + (e.k % 3) * 18, ms: Math.max(150, 290 - e.k * 6) });   // faster deeper in, not all alike
        gk = e.k; const t = gtiles[e.k];
        landTile(t, 1.2); flashTile(t, 0.7, 0.22); if (t) coinTo(t.x, t.y + 30, () => setPile(Math.min(6, 4 + Math.floor(e.k / 4))), vaultWorld);
        if (t) { popText(t.label_, '#FFF2B8'); burst(t.x, t.y, 10, { color: GOLD, speed: 260, life: 600, grav: 500 }); }
        const run = Math.min(R.cap, from + e.v);             // a round never shows more than the max win
        sfx('gold', e.k);
        if (e.k % 5 === 0) { shake(0.35); retrigger(ui.flash, 'go'); if (t) burst(t.x, t.y - 20, 30, { color: 0xFFE7A0, speed: 480, life: 900, grav: 300 }); setPile(Math.min(6, 4 + Math.floor(e.k / 5))); }
        plaqueWin(run, run >= R.cap ? 'MAX WIN' : 'GOLDEN TILE ' + e.k); heroMoney(run); setMeter(run);
        camTo(monkey.x + vlead(), GTOP - 90, 1.1, 360);
        await wait(60);
      } else if (e.type === 'snap') {
        await hopTo(gX(e.k), GTOP, { height: 80, ms: 280 });
        const t = gtiles[e.k];
        sfx('snap'); shake(0.6);
        rig.play('fright', { mix: 0.02, fadeSwap: 0.04 });
        hrig.play('fright', { mix: 0.02, fadeSwap: 0.04, then: 'idle', thenMix: 0.3 });
        if (t) { t.falling = true; burst(t.x, t.y + 10, 18, { color: GOLD, speed: 300, life: 700, grav: 1000 }); splitTile(t, e.k); }
        const icon = ui.ropes.children[ropes - 1]; if (icon) icon.classList.add('gone');
        ropes = e.ropes;
        // the rope pulls him back to the tile he came from
        const ex = monkey.x, ey = monkey.y, o = { t: 0 };
        await tween(o, { t: 1 }, 240, 'inQuad', k => { monkey.y = ey + 70 * k; });
        await tween(o, { t: 0 }, 1, 'lin');
        const bx = gX(gk);
        await tween(o, { t: 1 }, 380, 'outQuad', k => { monkey.x = ex + (bx - ex) * k; monkey.y = ey + 70 - (70 + Math.sin(k * Math.PI) * 60) * k; });
        monkey.y = GTOP; rig.play('land', { mix: 0.03, fadeSwap: 0.05, then: 'idle', thenMix: 0.2 });
        // rebuild the fallen tile for the next try (a fresh golden tile rises in its place)
        if (t) { stopTweens(t); mendTile(t, 99); t.label_.alpha = 1; t.y = t.home.y + 60; t.rotation = 0; t.alpha = 0; tween(t, { y: t.home.y, alpha: 1 }, 420, 'outBack').then(() => { t.falling = false; shineTile(t, 400); }); }
        await wait(220);
      } else if (e.type === 'final') {
        if (ropes === 0 && vaultKind) { plaqueWin(e.payout, 'THE VAULT CLOSES'); await vaultCard('THE VAULT CLOSES', 'TOTAL ' + ctx.winMoney(ctx.units(e.payout)), 1300); }
        else if (vaultKind) await vaultCard('THE VAULT IS EMPTIED', 'TOTAL ' + ctx.winMoney(ctx.units(e.payout)), 1300);
      }
    }
    // after the run: every win above the play amount gets its show, the card for a big one (winShow / bigWin)
    const x = ctx.winX;
    const lap = (vaultKind ? gtiles.slice(0, gk + 1) : tiles.slice(flag ? flag - 1 : 0, reach)).filter(t => t && !t.falling).slice(-9);
    if (x >= Math.max(1, ctx.cost) && x / Math.max(1, ctx.cost) < BIG_AT && !ctx.capped) await winShow(ctx, x, lap);
    await bigWin(ctx, x, lap);
    if (flag && !inVault) { const h = homeCam(); await camTo(monkey.x + lead(), h.y, h.z, 520); }
    if (vaultKind) SND.playMusic('temple', 0); else SND.setLevel(0);
    if (ui.hurry) ui.hurry.hidden = true; if (ui.hurryMedal) ui.hurryMedal.hidden = true;
    heroMoney(0); ctx.setWin(ctx.winUnits, false); appEl.classList.remove('ls-in-vault', 'ls-round');
    setTimeout(() => loadRest(), 2500);             // the first round is over: the rest of the clips and the Vault's music
    return { feature: !!vaultKind };
  }

  /* ---------------- the control bar, "bar B" (2026-11-28, bar.css) ----------------
   * − PLAY + in one low painted row with the win and the two icons. The flag tiles and the two Vaults go to the dock on
   * the stage, just above the bar; on a portrait phone TURBO and AUTO join them (the strip has room only around PLAY). */
  function barB(a) {
    const $ = id => document.getElementById(id), panel = $('lzPanel'), st = $('lzStage');
    if (!panel || !st || appEl.classList.contains('ls-barB')) return;
    const stepper = document.querySelector('#lzField .lz-stepper');
    if (!a.replay && stepper && $('lzAction') && $('lzPlus')) {
      // the medallion sits between − and +; during a round the layer over it skips a celebration (standard 1.5: never the round)
      const medal = a.h('div', { class: 'ls-medal' }); stepper.insertBefore(medal, $('lzPlus')); medal.append($('lzAction'));
      const amt = stepper.querySelector('.lz-amount'); if (amt) medal.append(amt);      // the amount: a badge on the medallion's foot
      ui.hurryMedal = a.h('div', { class: 'ls-hurry-medal', hidden: '', 'aria-hidden': 'true' }); medal.append(ui.hurryMedal);
      ui.hurryMedal.addEventListener('pointerdown', () => skipBig && skipBig());      // standard 1.5: the spin button skips a celebration, never the round
      // in autoplay the button reads STOP AUTO: the layer over it took the tap, so the autoplay never stopped (2026-12-02,
      // the user: "PLAY does not stop the rounds"). The tap goes on to the button; the round in play still ends normally
      ui.hurryMedal.addEventListener('click', () => { const b = $('lzAction'); if (b && b.classList.contains('auto')) b.click(); });
    }
    const dock = a.h('div', { class: 'ls-dock' });
    if ($('lzModes')) dock.append($('lzModes'));
    if ($('lzFeats')) dock.append($('lzFeats'));
    st.append(dock);
    const quick = $('lzQuick');
    const put = () => {
      if (!quick) return;
      const port = innerWidth < innerHeight;
      if (port && quick.parentNode !== dock) dock.append(quick);
      else if (!port && quick.parentNode !== panel) panel.append(quick);
    };
    put(); addEventListener('resize', () => requestAnimationFrame(put));
    appEl.classList.add('ls-barB');
  }

  /* The replay card in Stake's own words (fixed item 18, 2026-11-28): the shell's card says Mode / Amount / Cost multiplier
   * / Real cost / Result; Stake's example says Base Bet, Total Bet Cost, Payout Multiplier and Total Win (on Stake.us:
   * Base Play, Feature Multiplier, Total Play Worth, Final Multiplier, Total Win). The labels are renamed here and a Total
   * Win line (amount x result) is added. (The shell is shared: _shared/core/lz-core.js; this belongs there in time.) */
  function replayCard(a) {
    const dl = document.querySelector('#lzReplay .lz-facts'); if (!dl || dl.dataset.ls) return; dl.dataset.ls = '1';
    const lab = a.social
      ? { lzRpAmount: 'Base Play', lzRpX: 'Feature Multiplier', lzRpCost: 'Total Play Worth', lzRpMult: 'Final Multiplier' }
      : { lzRpAmount: 'Base Bet', lzRpX: 'Cost Multiplier', lzRpCost: 'Total Bet Cost', lzRpMult: 'Payout Multiplier' };
    for (const [id, t] of Object.entries(lab)) { const dd = document.getElementById(id); if (dd && dd.previousElementSibling) dd.previousElementSibling.textContent = t; }
    const dt = document.createElement('dt'), dd = document.createElement('dd'); dt.textContent = 'Total Win'; dd.id = 'lsRpWin'; dd.textContent = '–'; dl.append(dt, dd);
    const amt = document.getElementById('lzRpAmount'), mul = document.getElementById('lzRpMult');
    const upd = () => {
      const t = amt ? amt.textContent : '', m = parseFloat(String(mul ? mul.textContent : '').replace(/[^d.]/g, '')), n = t.match(/[d,]+(.d+)?/);
      if (!n || !Number.isFinite(m)) return;
      const v = parseFloat(n[0].replace(/,/g, '')) * m, dec = (n[1] || '.00').length - 1;
      dd.textContent = t.replace(n[0], v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }));
    };
    for (const el of [amt, mul]) if (el) new MutationObserver(upd).observe(el, { childList: true, characterData: true, subtree: true });
    upd();
  }

  /* ---------------- rules text (built from rules-data.js) ---------------- */
  function rulesHtml() {
    const flags = R.modes.filter(m => m.flag), feats = R.modes.filter(m => !m.flag);
    const head = '<tr><th>Tile</th>' + flags.map(m => `<th>Flag ${m.flag}</th>`).join('') + '</tr>';
    const rows = Array.from({ length: N }, (_, i) => '<tr><td>' + (i + 1) + (i >= 9 ? ' (cracked)' : '') + '</td>' +
      flags.map(m => `<td>${i + 1 < m.flag ? '0×' : fmtX(R.ladder[m.name][i])}</td>`).join('') + '</tr>').join('');
    const v = R.vault.vault, g = R.vault.grand, gz = R.gaze || [];
    return `<h3>How to play</h3>
      <p>Twelve stone tiles cross the chasm. Before the round, choose where the explorer plants his <b>flag</b>: on tile 2, 3, 4, 5 or 6. Press PLAY and his monkey hops from tile to tile on his own until a tile gives way or he reaches the idol.</p>
      <p>If a tile gives way before the flag, the round wins nothing (unless the fall is blessed, below). From the flag on, the round wins the value on the farthest tile he stood on, plus what his relics add (below). Tiles 10, 11 and 12 are cracked and give way more often.</p>
      <p>Everything is decided when the round starts. The flag is the only choice, and it is made before the round.</p>
      <h3>Tile values</h3><table><thead>${head}</thead><tbody>${rows}</tbody></table>
      <p>These are the values of a round without the idol's gaze.</p>
      <h3>The idol's gaze</h3>
      <p>When a round starts, the idol may open its eyes. Then every tile of that round is worth ${gz.filter(g => g.x > 1).map(g => '×' + g.x).join(' or ')} its value, and the tiles show the new values before the first hop. The gaze comes in about ${(gz.filter(g => g.x > 1).reduce((a, g) => a + g.pct, 0)).toFixed(1)}% of rounds (${gz.filter(g => g.x > 1).map(g => '×' + g.x + ' in ' + g.pct + '%').join(', ')}).</p>
      <h3>Relics</h3>
      <p>When a round starts, up to two relics of different kinds may lie on tiles 2 to 11, in view before the first hop. The monkey picks a relic up when he reaches its tile.</p>
      <p><b>Gold coin</b>: adds the value of the flag tile (shown on the coin) to the round's value.<br><b>Mask</b>: doubles the round's value.<br><b>Rope</b>: the next tile that gives way after he has it does not end the run. The rope catches him, he lands on that tile and goes on. One rope saves one fall.</p>
      <p>Relics count only once the flag is reached: a round that ends before the flag wins nothing. The round's value is (tile value + coin) × mask × gaze. Coin values by flag: ${flags.map(m => 'flag ' + m.flag + ' ' + fmtX(R.relics.coin[m.name])).join(', ')}.</p>
      <h3>The idol and the Vault</h3>
      <h3>The blessed fall</h3>
      <p>When a tile gives way and ends the run, the idol may bless the fall (${R.fall ? R.fall.blessPct : ''}% of falls, on any tile, before the flag too). The monkey drops into the chasm and catches ledges of treasure on the way down: the first ledge always, and each next one in ${R.fall ? R.fall.deepHoldPct : ''}% of cases, up to ${R.fall ? R.fall.deep.length : ''} ledges. The fall wins the value of the deepest ledge he caught, times the idol's gaze, on top of what the bridge won. Ledge values: ${R.fall ? R.fall.deep.slice(0, 8).map(v => fmtX(v)).join(', ') + ' … ' + fmtX(R.fall.deep[R.fall.deep.length - 1]) : ''}. Relics do not change the fall.</p>
      <p>Tile 12 holds the idol. Reaching it wins the value of the round on tile 12 (with the gaze and the relics) and opens <b>the Vault</b> at once. The gaze and the relics do not change the golden tiles.</p>
      <p>In the Vault the monkey crosses a golden bridge with ${v.ropes} ropes. Each golden tile he reaches is worth more (about +15% a tile, from ${fmtX(v.values[0])}). When a golden tile gives way a rope catches him and he tries again from where he was. When the last rope is used, the Vault wins the value of the farthest golden tile, added to the idol's value.</p>
      <p>The Vault cannot be triggered again from inside the Vault.</p>
      <h3>Golden tile values</h3>
      <table><thead><tr><th>Golden tile</th><th>The Vault (idol and VAULT)</th><th>GRAND VAULT</th></tr></thead><tbody>${Array.from({ length: Math.max(v.values.length, g.values.length) }, (_, k) => '<tr><td>' + k + (k === 0 ? ' (start)' : '') + '</td><td>' + (k < v.values.length ? fmtX(Math.min(v.values[k], R.cap)) : '—') + '</td><td>' + (k < g.values.length ? fmtX(Math.min(g.values[k], R.cap)) : '—') + '</td></tr>').join('')}</tbody></table>
      <p>After the idol, the Vault adds the golden tile value to the round's value on tile 12.</p>
      <h3>Features</h3>
      <p><b>VAULT</b> is played for ${feats[0].cost}× the play amount and starts straight in the Vault with ${v.ropes} ropes, from ${fmtX(v.values[0])}.</p>
      <p><b>GRAND VAULT</b> is played for ${feats[1].cost}× the play amount and starts in the Vault with ${g.ropes} ropes, from ${fmtX(g.values[0])}.</p>
      <h3>In the game</h3>
      <p>The plaque at the top of the board shows the value the monkey holds right now; every tile from the flag on sends a coin to the explorer's pack. Press the spin button, or Space, to skip its count; press again to close it.</p>
      <h3>Max win</h3><p>Every round wins at most ${(R.cap / 100).toLocaleString('en')}× the play amount. The round ends when it gets there.</p>`;
  }

  /* ---------------- the opening screen: the torch in the dark ----------------
   * (2026-11-26 evening; it replaced "the map in the dark" the same day, the user: did not like the map, and the three
   * cards under it were lame; intro.css) Black. The monkey's torch catches on the stone landing, and its light runs
   * along the jade bridge towards the idol while the game loads (the light is the loading bar; each stone glints as it
   * is reached). Three paper notes with arrows explain the game as the light finds them. When everything is ready the
   * braziers flare, the dark lifts and the whole temple is lit. PLAY plants the flag and the view dives onto the bridge. */
  // each picture in its own pixels: where the monkey stands (his feet, his height as a share of the picture), the bridge
  // from the landing to the idol, the idol, the braziers, and the notes (where they sit, what their arrow points at,
  // how far the light must have come before they show)
  const ITEMPLE = {
    wide: { art: 'intro-temple-wide', w: 1376, h: 768, feet: [228, 640], mh: 0.42,
      path: [[470, 566], [620, 546], [735, 532], [835, 521], [915, 509], [985, 496], [1045, 482], [1062, 464], [1028, 449], [998, 431], [1002, 413], [1042, 399], [1100, 386]],
      idol: [1105, 240], braziers: [[957, 305], [1245, 305]],
      notes: [{ k: 'flag', at: [520, 452], to: [600, 536], show: 0.1, r: -3 }, { k: 'idol', at: [790, 300], to: [1035, 250], show: 0.6, r: 2.5 }, { k: 'vault', at: [1200, 585], to: [1110, 410], show: 1, r: -2 }] },
    tall: { art: 'intro-temple-tall', w: 768, h: 1376, feet: [170, 1212], mh: 0.25,
      path: [[350, 1062], [440, 962], [478, 880], [466, 806], [400, 760], [322, 722], [285, 688], [310, 642], [385, 622], [450, 600], [450, 577], [392, 556], [352, 530], [392, 500], [400, 472]],
      idol: [385, 300], braziers: [[250, 378], [518, 378]],
      notes: [{ k: 'flag', at: [610, 1050], to: [470, 968], show: 0.1, r: 3 }, { k: 'idol', at: [190, 545], to: [335, 330], show: 0.6, r: -3 }, { k: 'vault', at: [600, 700], to: [460, 500], show: 1, r: 2.5 }] },
  };
  const INOTES = { flag: ['PLANT THE FLAG', 'Pick tile 2 to 6. From the flag on, every tile wins more.'],
    idol: ['REACH THE IDOL', 'Tile 12 holds the idol, and it opens the Vault.'], vault: ['THE VAULT', 'A golden bridge. Ropes catch the monkey when a tile gives way.'] };
  const TORCH_AR = 378 / 640, TORCH_FLAME = [0.88, 0.16], TORCH_FEET = 0.42;   // monkey-torch: width / height, the flame, his feet (share of the width)
  function introTorch(intro, a) {
    const NS = 'http://www.w3.org/2000/svg';
    const sv = (t, at = {}) => { const e = document.createElementNS(NS, t); for (const k in at) e.setAttribute(k, at[k]); return e; };
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const scene = a.h('div', { class: 'ls-tscene' }), bgImg = a.h('img', { alt: '' });
    const flag = a.h('img', { class: 'ls-iflag', src: ART.flag, alt: '' });
    scene.append(bgImg, flag);
    const dark = a.h('canvas', { class: 'ls-tdark' }), dctx = dark.getContext('2d');
    const torchImg = a.h('img', { src: ART['monkey-torch'], alt: '' }), torch = a.h('div', { class: 'ls-itorch' }, torchImg);
    const flame = a.h('div', { class: 'ls-iflame' }), sparks = a.h('div', { class: 'ls-isparks' });
    for (let i = 0; i < 14; i++) {
      const e = a.h('i');
      Object.assign(e.style, { animationDuration: (1.3 + Math.random() * 1.5).toFixed(2) + 's', animationDelay: (-Math.random() * 3).toFixed(2) + 's' });
      e.style.setProperty('--dx', Math.round((Math.random() - 0.5) * 70) + 'px'); e.style.setProperty('--h', Math.round(50 + Math.random() * 130) + 'px');
      sparks.append(e);
    }
    const arrows = sv('svg', { class: 'ls-narrows' });
    const notes = Object.keys(INOTES).map(k => { const n = a.h('div', { class: 'ls-note' }, a.h('b', { text: INOTES[k][0] }), a.h('span', { text: INOTES[k][1] })); n.k = k; return n; });
    intro.prepend(scene, a.h('div', { class: 'ls-tshade' }), dark, a.h('div', { class: 'ls-iwarm' }), torch, flame, sparks, arrows, ...notes);
    // the free band between the name and PLAY (the cards are gone)
    const gap = a.h('div', { class: 'ls-igap' });
    document.getElementById('lzIntroTag').after(gap);
    const btn = document.getElementById('lzIntroPlay'), bar = document.getElementById('lzIntroBar');
    // standard 8.3 (review 11.5): the volatility rating, and "don't show again" (the notes are skipped next time)
    let skipNotes = false; try { skipNotes = localStorage.getItem('ls-intro-skip') === '1'; } catch (e) { /* no storage */ }
    const pips = a.h('span', { class: 'ls-vpips', 'aria-hidden': 'true' }); for (let i = 0; i < 5; i++) pips.append(a.h('i', { class: i < 4 ? 'on' : '' }));
    const chk = a.h('input', { type: 'checkbox', id: 'lsIntroSkip' }); chk.checked = skipNotes;
    chk.addEventListener('change', () => { try { localStorage.setItem('ls-intro-skip', chk.checked ? '1' : '0'); } catch (e) { /* no storage */ } });
    const opts = a.h('div', { class: 'ls-iopts' }, a.h('span', { class: 'ls-vol' }, a.h('b', { text: 'VOLATILITY' }), pips, a.h('small', { text: 'HIGH' })),
      a.h('label', { class: 'ls-iskip', for: 'lsIntroSkip' }, chk, a.h('span', { text: "DON'T SHOW AGAIN" })));
    btn.after(opts);
    if (skipNotes) notes.forEach(n => { n.style.display = 'none'; });

    let M = null, P = [], cum = [0], glints = [], fires = [], idolGlow = null, F = { x: 0, y: 0 }, R0 = 100, RR = 80, S = 1;
    function build(kind) {
      M = ITEMPLE[kind]; bgImg.src = ART[M.art];
      scene.querySelectorAll('.ls-tg, .ls-tbz, .ls-tidol').forEach(e => e.remove());
      glints = M.path.map(() => { const g = a.h('i', { class: 'ls-tg' }); scene.append(g); return g; });
      fires = M.braziers.map(() => { const g = a.h('i', { class: 'ls-tbz' }); scene.append(g); return g; });
      idolGlow = a.h('i', { class: 'ls-tidol' }); scene.prepend(bgImg); scene.insertBefore(idolGlow, bgImg.nextSibling);
      cum = [0]; for (let i = 1; i < M.path.length; i++) cum.push(cum[i - 1] + Math.hypot(M.path[i][0] - M.path[i - 1][0], M.path[i][1] - M.path[i - 1][1]));
      const pct = ([x, y]) => ({ left: (x / M.w * 100) + '%', top: (y / M.h * 100) + '%' });
      glints.forEach((g, i) => { Object.assign(g.style, pct(M.path[i])); g._f = cum[i] / cum[cum.length - 1]; g.classList.remove('on'); });
      fires.forEach((g, i) => Object.assign(g.style, pct(M.braziers[i])));
      Object.assign(idolGlow.style, pct(M.idol));
      Object.assign(flag.style, pct(M.path[1]), { height: (kind === 'wide' ? 12 : 6.5) + '%' });
      notes.forEach(n => n.classList.remove('on')); found = false; intro.classList.remove('ls-found');
    }
    // the picture covers the screen; everything else follows it
    function place() {
      const vw = intro.clientWidth || innerWidth, vh = intro.clientHeight || innerHeight, kind = vw >= vh ? 'wide' : 'tall';
      if (M !== ITEMPLE[kind]) build(kind);
      intro.style.setProperty('--ls-top', Math.round(document.getElementById('lzIntroTag').getBoundingClientRect().bottom) + 'px');
      S = Math.max(vw / M.w, vh / M.h);
      const ox = (vw - M.w * S) / 2, oy = (vh - M.h * S) / 2, at = ([x, y]) => [ox + x * S, oy + y * S];
      Object.assign(scene.style, { left: ox + 'px', top: oy + 'px', width: M.w * S + 'px', height: M.h * S + 'px', transformOrigin: `${M.path[1][0] * S}px ${M.path[1][1] * S}px` });
      P = M.path.map(at);
      // the monkey on the landing
      const [fx0, fy0] = at(M.feet), h = Math.min(M.mh * M.h * S, vh * 0.5), w = h * TORCH_AR;
      const left = fx0 - w * TORCH_FEET, top = fy0 - h;
      Object.assign(torch.style, { left: left + 'px', top: top + 'px', height: h + 'px', width: w + 'px' });
      F = { x: left + w * TORCH_FLAME[0], y: top + h * TORCH_FLAME[1] };
      for (const el of [flame, sparks]) Object.assign(el.style, { left: F.x + 'px', top: F.y + 'px' });
      intro.style.setProperty('--fx', F.x.toFixed(1) + 'px'); intro.style.setProperty('--fy', F.y.toFixed(1) + 'px');
      R0 = Math.max(h * 1.15, 150); RR = Math.max(70, Math.min(vw, vh) * 0.17);
      intro.style.setProperty('--lr', (R0 * 1.3).toFixed(0) + 'px');
      // the notes: each one centred where it sits in the picture (kept on screen), its arrow from its edge to what it explains
      arrows.textContent = '';
      const marker = sv('marker', { id: 'lsNHead', viewBox: '0 0 10 10', refX: 6, refY: 5, markerWidth: 5, markerHeight: 5, orient: 'auto-start-reverse' });
      marker.append(sv('path', { d: 'M0,0L10,5L0,10Z', fill: '#F6E7C1' })); const defs = sv('defs'); defs.append(marker); arrows.append(defs);
      notes.forEach((n, i) => {
        const d = M.notes[i]; n._show = d.show; n.style.setProperty('--r', d.r + 'deg');
        const nw = n.offsetWidth, nh = n.offsetHeight;
        let [cx, cy] = at(d.at); cx = Math.max(nw / 2 + 8, Math.min(vw - nw / 2 - 8, cx));
        Object.assign(n.style, { left: (cx - nw / 2) + 'px', top: (cy - nh / 2) + 'px' });
        const [tx, ty] = at(d.to), dx = tx - cx, dy = ty - cy, k = Math.min(Math.abs(nw / 2 / (dx || 1e-6)), Math.abs(nh / 2 / (dy || 1e-6))) * 1.08;
        const sx = cx + dx * k, sy = cy + dy * k, len = Math.hypot(tx - sx, ty - sy), bend = len * 0.22 * (dx > 0 ? 1 : -1);
        const mx = (sx + tx) / 2 - (ty - sy) / len * bend, my = (sy + ty) / 2 + (tx - sx) / len * bend;
        const ex = tx - (tx - mx) / Math.hypot(tx - mx, ty - my) * 10, ey = ty - (ty - my) / Math.hypot(tx - mx, ty - my) * 10;   // stop short of the target
        const p = sv('path', { class: 'ls-narrow', d: `M${sx.toFixed(1)},${sy.toFixed(1)}Q${mx.toFixed(1)},${my.toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`, 'marker-end': 'url(#lsNHead)' });
        arrows.append(p); n.arrow = p; if (n.classList.contains('on')) p.classList.add('on');
      });
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      dark.width = Math.round(vw * dpr); dark.height = Math.round(vh * dpr); dctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    // a point a share f of the way along the bridge
    const along = f => {
      const L = cum[cum.length - 1] * f; let i = 1; while (i < cum.length - 1 && cum[i] < L) i++;
      const q = Math.max(0, Math.min(1, (L - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1)));
      return [P[i - 1][0] + (P[i][0] - P[i - 1][0]) * q, P[i - 1][1] + (P[i][1] - P[i - 1][1]) * q];
    };
    const hole = (x, y, r) => {
      if (r <= 1) return; const g = dctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.5, 'rgba(0,0,0,.9)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      dctx.fillStyle = g; dctx.fillRect(x - r, y - r, r * 2, r * 2);
    };

    // the clock of the opening: the torch catches, the light runs along the bridge as the game loads
    let drawn = 0, found = false;
    const t0 = performance.now();
    const loadP = () => { if (!btn.disabled) return 1; const m = /scaleX\(([\d.]+)\)/.exec(bar.style.transform || ''); return m ? Math.min(0.9, +m[1]) : 0; };
    function tick(now) {
      if (intro.hidden) return;
      const t = (now - t0) / 1000, vw = intro.clientWidth || innerWidth, vh = intro.clientHeight || innerHeight;
      const on = reduce ? 1 : Math.max(0, Math.min(1, (t - 0.45) / 1.1)), e = 1 - Math.pow(1 - on, 3);
      const fl = reduce ? 1 : 1 + Math.sin(t * 9.7) * 0.03 + Math.sin(t * 15.3 + 1.3) * 0.02 + Math.sin(t * 23.1 + 0.4) * 0.012;
      intro.style.setProperty('--lit', (e * (0.9 + (fl - 1) * 3)).toFixed(3));
      if (on < 1) torchImg.style.filter = `brightness(${(0.1 + 0.9 * e).toFixed(3)})`; else if (torchImg.style.filter) torchImg.style.filter = '';
      const want = reduce ? loadP() : Math.min(Math.max(0, (t - 1.2) / 2.6), loadP());
      drawn += (want - drawn) * 0.08; if (Math.abs(want - drawn) < 0.002) drawn = want;
      // the dark, with the torch's light and the trail of light along the bridge cut out of it
      if (!found || dark.style.opacity !== '0') {
        dctx.globalCompositeOperation = 'source-over'; dctx.clearRect(0, 0, vw, vh);
        dctx.fillStyle = 'rgba(4,3,2,.97)'; dctx.fillRect(0, 0, vw, vh);
        dctx.globalCompositeOperation = 'destination-out';
        hole(F.x, F.y + R0 * 0.25, R0 * e * fl);
        if (drawn > 0) { const n = Math.ceil(drawn * 24); for (let i = 1; i <= n; i++) { const [x, y] = along(drawn * i / n); hole(x, y, RR * (0.85 + 0.15 * fl) * e); } }
        const [hx, hy] = drawn > 0 ? along(drawn) : [F.x, F.y]; hole(hx, hy - RR * 0.4, RR * 1.6 * e * fl);   // the head of the light, brightest
      }
      glints.forEach(g => { if (!g.classList.contains('on') && drawn >= g._f - 0.005 && drawn > 0) g.classList.add('on'); });
      notes.forEach(n => { if (!n.classList.contains('on') && drawn >= n._show - 0.001) { n.classList.add('on'); if (n.arrow) n.arrow.classList.add('on'); } });
      if (drawn >= 0.999 && !found) { found = true; intro.classList.add('ls-found'); }
      requestAnimationFrame(tick);
    }
    place(); requestAnimationFrame(tick);
    addEventListener('resize', place);
    new ResizeObserver(place).observe(intro.querySelector('.lz-intro-in'));
    // the fonts change the notes' size: place them again once they are in
    document.fonts && document.fonts.load('600 20px "Barlow Semi Condensed"').then(place).catch(() => {});
    // PLAY: the flag goes in on the second stone and the view dives onto the bridge (the shell fades the screen in 0.45 s)
    btn.addEventListener('click', () => { if (!btn.disabled) intro.classList.add('ls-dive'); }, true);
  }

  /* ---------------- boot ---------------- */
  // the intro's painted pieces are needed before the game's own setup sets them on the app (2026-11-28)
  for (const [v, k] of [['--ls-button-img', 'ui-button'], ['--ls-coin-img', 'coin'], ['--ls-knob-img', 'ui-knob'], ['--ls-tag-img', 'ui-tag']]) if (ART[k]) document.documentElement.style.setProperty(v, 'url("' + ART[k] + '")');
  const card = (img, title, text) => ({ art: `<img src="${ART[img]}" alt="">`, title, text });
  LZ.boot({
    id: 'last-step', title: 'Last Step', tagline: 'Plant your flag. Cross the temple bridge. Reach the idol.', rtp: '96.30', layout: 'bar',
    logo: ART['ui-logo'] ? '<img class="ls-logo-img" alt="LAST STEP" src="' + ART['ui-logo'] + '">' : '<span class="ls-logo">LAST STEP</span>',   // painted (2026-11-28)
    modes: [
      ...R.modes.filter(m => m.flag).map(m => ({ name: m.name, label: 'TILE ' + m.flag, cost: 1, maxWin: m.maxWin,
        note: fmtX(R.ladder[m.name][m.flag - 1]) })),
      { name: 'vault', kind: 'feature', label: 'VAULT', cost: MODE.vault.cost, maxWin: MODE.vault.maxWin,
        blurb: `Start straight in the Vault with ${R.vault.vault.ropes} ropes.`, confirmTitle: 'Open the Vault?', confirmLabel: 'Open' },
      { name: 'grand', kind: 'feature', label: 'GRAND VAULT', cost: MODE.grand.cost, maxWin: MODE.grand.maxWin,
        blurb: `Start in the Vault with ${R.vault.grand.ropes} ropes and higher golden tiles.`, confirmTitle: 'Open the Grand Vault?', confirmLabel: 'Open' },
      // FREE FALL (v4) was taken off the buy options on 2026-11-29 (the user); the blessed fall stays in the round
    ],
    modeGroupLabel: 'Flag on',
    featureName: 'the Vault', statLabel: 'Vaults',
    shell: 2,                 // the shell's <select> stays hidden (fixed item 14); the game draws its own bar and banners
    celebrate: false,
    introCards: [
      card('flag', 'PLANT THE FLAG', 'Choose tile 2 to 6. From the flag on, every tile wins more.'),
      card('idol', 'REACH THE IDOL', 'Tile 12 holds the idol, and it opens the Vault.'),
      card('rope', 'THE VAULT', 'A golden bridge. Ropes catch the monkey when a tile gives way.'),
    ],
    rules: rulesHtml(),
    async mount(stage, a) {
      api = a; SND.init(a);
      // the opening screen: the torch in the dark (introTorch)
      const intro = document.getElementById('lzIntro');
      if (intro) introTorch(intro, a);
      // the whole stage is one picture (the hall); the board is a framed window in it (.ls-box holds the board's HUD)
      full = a.h('div', { class: 'ls-full' });
      const box = a.h('div', { class: 'ls-box' });
      stage.append(full);
      appEl = document.getElementById('lzApp');
      // the control bar (bar.css) draws with the game's own pictures: the jade tile, the flag, the rope, the idol
      for (const [v, k] of [['--ls-tile-img', 'tile'], ['--ls-flag-img', 'flag'], ['--ls-rope-img', 'rope'], ['--ls-idol-img', 'idol'], ['--ls-bar-img', 'ui-strip'], ['--ls-medal-img', 'ui-medal'], ['--ls-knob-img', 'ui-knob'], ['--ls-coin-img', 'coin'], ['--ls-gfill-img', 'ui-gauge-fill-h'], ['--ls-plaque-img', 'ui-plaque'], ['--ls-winpanel-img', 'ui-winpanel'], ['--ls-tag-img', 'ui-tag'], ['--ls-digits-img', 'ui-digits'], ['--ls-button-img', 'ui-button'], ['--ls-loadbar-img', 'ui-loadbar'], ['--ls-loadfill-img', 'ui-loadfill'], ['--ls-logo-img', 'ui-logo']]) if (ART[k]) appEl.style.setProperty(v, `url("${ART[k]}")`);
      if (ART['ui-digits']) { DIGIMG = new Image(); DIGIMG.src = ART['ui-digits']; }
      barB(a); replayCard(a);
      // the flag buttons read as a tile: a small TILE over a big number, the value under it
      document.querySelectorAll('#lzModes button[data-mode]').forEach(b => {
        const m = MODE[b.dataset.mode]; if (!m || !m.flag) return;
        const t = b.querySelector('b'); if (t) t.innerHTML = '<i>TILE</i>' + m.flag;
        b.setAttribute('aria-label', 'Flag on tile ' + m.flag);
      });
      // MIN and MAX are not in this bar (bar.css); the rules say what the bar has
      const rb = document.getElementById('lzRulesBody');
      if (rb) rb.querySelectorAll('li').forEach(li => { if (/\bMIN\b/.test(li.textContent)) li.innerHTML = '<b>− / +</b> and the amount itself change the play amount. Tap the amount to pick any amount from the list.'; });
      await document.fonts.load('700 40px Cinzel').catch(() => {});
      // the bar's pictures and the win titles are DOM images (CSS / <img>): no texture, and a title loads only when it shows
      // not as textures: the titles and the HUD (DOM), the fall's pictures (fallTex()), and the intro's pictures, the portrait and
      // the torch monkey, which only the DOM shows (2026-11-29, first-load budget: the other orientation's intro was fetched for nothing)
      for (const k of Object.keys(ART)) if (!/^(title-|ui-|fall-|intro-)|^(portrait|monkey-torch)$/.test(k)) tex[k] = await loadTex(k);
      ['tile', 'tile-cracked', 'tile-gold'].forEach(prepTileFx);
      // the motion clips (natural motion, 2026-11-25): the two rest clips before the first screen; the actions load right
      // after it (the first-load budget, standard: 8MB), and until each one arrives the rig's drawing plays that move
      // 24 fps video where the page can use it (2026-11-25): the two rest clips before the first screen (up to 4 s), the
      // actions right after it. The frame atlases are the fallback (from disk, or a video that fails) and the hop.
      const FIRST = ['explorer-idle', 'monkey-idle'];
      if (!vidBlocked) {
        FIRST.forEach(vidLoad);
        // the monkey's joy and fright from the start (small since 2026-11-28, crf 27): the first rounds already cheer, and the
        // fright's bare head matches the flying beanie (the user: "sometimes he jumps for joy, sometimes not")
        ['monkey-cheer', 'monkey-fright'].forEach(vidLoad);
        const t0 = performance.now();
        while (performance.now() - t0 < 4000 && !FIRST.every(n => vidOK(n) || (VIDS[n] && VIDS[n].failed))) await new Promise(r => setTimeout(r, 50));
      }
      for (const n of FIRST) if (!vidOK(n) && (window.LS_ANIM || {})[n]) ANIMS[n] = await flipbook(n);
      // the action clips (about 5MB) load after the first round, or 20 s after the first screen (standard 9.2: at most 8MB
      // until the end of the first round). Until a clip arrives, the rig's drawing plays that move. The hop atlas loads now.
      // the hop: a 60 fps video from the start (2026-11-28); its atlas only where video cannot be used (from disk)
      if (!vidBlocked) vidLoad('monkey-hop');
      else setTimeout(async () => { if ((window.LS_ANIM || {})['monkey-hop']) ANIMS['monkey-hop'] = await flipbook('monkey-hop'); }, 300);
      loadRest = async () => {
        if (restLoaded) return; restLoaded = true;
        // one clip at a time, 700 ms apart, so no frame waits for several decoders at once (review 11.5: a 0.4 s stall
        // in the second round while all the clips loaded together); the Vault's music after them
        // the fall's own clips (monkey-fall, monkey-grab) only load when the film cannot play
        for (const n of Object.keys(VIDMETA.clips)) { if (/^monkey-(fall|grab)$/.test(n)) continue; if (!VIDS[n]) { vidLoad(n); await new Promise(r => setTimeout(r, 700)); } }
        if (SND.loadRest) SND.loadRest();
        filmPreload();                                   // the blessed fall's film, the sharp copy (filmFall)
        for (const k of Object.keys(ART)) if (/^title-/.test(k)) { const im = new Image(); im.src = ART[k]; im.decode && im.decode().catch(() => {}); await new Promise(r => setTimeout(r, 120)); }
        await new Promise(r => setTimeout(r, 4000));
        // an atlas for every clip whose video cannot be used (from disk: all of them; a video still loading is just awaited)
        for (const n of Object.keys(window.LS_ANIM || {})) if (!ANIMS[n] && (vidBlocked || !VIDS[n] || VIDS[n].failed)) { try { ANIMS[n] = await flipbook(n); } catch (e) {} }
      };
      // 20 s at the first screen with no round played; a round that is running (a long blessed fall) waits for its end
      setTimeout(function idleLoad() { if (roundOn) setTimeout(idleLoad, 1000); else if (!roundsPlayed) loadRest(); }, 20000);   // after a round its own timer does it
      app = new PIXI.Application();
      await app.init({ resizeTo: full, backgroundAlpha: 0, antialias: true, resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true, preference: 'webgl' });
      full.append(app.canvas, box);
      buildScene();
      const top = document.querySelector('.lz-top'), panel = document.getElementById('lzPanel');
      // Where everything goes, from the real size of the stage and of the shell's header and control bar:
      // wide screens: the explorer on the ledge at the left, the board to his right, the bar under the board;
      // portrait: the board on top, the explorer under its left corner (the shell puts the controls below the stage).
      const layout = () => {
        // the tiny landscape popout (400 x 225) has no room for a bar under the board: there the shell's side panel returns
        const want = 'bar';      // bar B (2026-11-28): the same low strip at every size, also in the 400 x 225 popout
        if (appEl.dataset.layout !== want) appEl.dataset.layout = want;
        const sw = full.clientWidth, sh = full.clientHeight; if (!sw || !sh) return;
        app.resize && app.resize();
        const land = sw / sh >= 1;
        hallBg.visible = false; hallFx.visible = false;    // the hall was the room around the framed board (dropped 2026-11-21)
        let win;
        // the bar (bar.css) is drawn 1400 px wide and rises 34 px above itself; on smaller screens it shrinks as one piece
        // bar B: the strip and the dock shrink on short or narrow landscape screens (a phone on its side)
        appEl.style.setProperty('--ls-z', land ? Math.max(0.5, Math.min(1, innerHeight / 700, innerWidth / 1100)).toFixed(3) : '1');
        if (land) appEl.style.setProperty('--ls-k', Math.min(1, (sw - 24) / 1400, Math.max(0.5, sh * 0.16 / 118)).toFixed(3));
        win = { x: 0, y: 0, w: sw, h: sh };
        WIN = win; cfResize(win.w, win.h);
        // the temple fills the stage (cover); the board HUD box covers it too
        const k = Math.max(win.w / W, win.h / H); scene.scale.set(k); scene.x = win.x; scene.y = win.y; VW = win.w / k; VH = win.h / k;
        Object.assign(box.style, { left: win.x + 'px', top: win.y + 'px', width: win.w + 'px', height: win.h + 'px' });
        box.style.setProperty('--u', (Math.min(win.w, win.h * 16 / 9) / 100 * (win.w / win.h < 1.2 ? 1.3 : 1)).toFixed(3) + 'px');
        if (!api.busy) { camState = inVault ? camState : homeCam(); } applyCam();
        // the tension gauge hangs on the face of the explorer's cliff, under his feet (2026-11-29, the user: it stood beside
        // him at some window shapes): the cliff's top edge on the screen, in the home camera
        if (cam && !inVault) { const d = stagePt(cam, START_X, TOP); if (isFinite(d.y)) box.style.setProperty('--ls-deck', d.y.toFixed(1) + 'px'); }
      };
      layout();
      const ro = new ResizeObserver(() => layout()); ro.observe(full); if (panel) ro.observe(panel); if (top) ro.observe(top);
      // HUD in the DOM (crisp text at every size)
      ui.plaque = a.h('div', { class: 'ls-plaque' }, ui.plaqueVal = a.h('b', { text: '—' }), ui.plaqueSub = a.h('small', { text: '' }));
      ui.ropes = a.h('div', { class: 'ls-ropes', hidden: '' });
      ui.vaultTitle = a.h('div', { class: 'ls-title', hidden: '', text: 'THE VAULT' });
      ui.wipe = a.h('div', { class: 'ls-wipe' });
      ui.big = a.h('div', { class: 'ls-big', hidden: '' }, a.h('div', { class: 'ls-rays' }), ui.flash = a.h('div', { class: 'ls-flash' }),
        ui.bigCard = a.h('div', { class: 'ls-big-card' }, a.h('img', { class: 'ls-portrait', src: ART.portrait, alt: '' }), ui.bigLabel = a.h('b', { text: '' }), ui.bigAmt = a.h('strong', { text: '' })));
      // the banner for every win above the play amount (winShow) and the canvas of coins and glints over everything
      ui.win = a.h('div', { class: 'ls-win', hidden: '' }, a.h('div', { class: 'ls-rays' }),
        a.h('div', { class: 'ls-win-in' }, ui.winT = a.h('b', { class: 'ls-win-t', text: 'WIN' }), ui.winAmt = a.h('strong', { class: 'ls-win-amt', text: '' }), ui.winX = a.h('small', { class: 'ls-win-x', text: '' })));
      ui.fxc = a.h('canvas', { class: 'ls-fxc' });
      ui.vig = a.h('div', { class: 'ls-vig' });
      ui.meter = a.h('div', { class: 'ls-meter', 'aria-hidden': 'true' }, a.h('img', { class: 'ls-meter-frame', src: ART['ui-gauge-h'] || ART['ui-gauge'] || '', alt: '' }),
        ui.meterFill = a.h('i', { class: 'ls-meter-fill' }), ui.meterMarks = a.h('div', { class: 'ls-meter-marks' }));
      M_AT.forEach((x, i) => { const b = a.h('b'); paintNum(b, x + '×'); b.style.left = (G_LEFT + M_NOTCH[i] * G_W).toFixed(2) + '%'; ui.meterMarks.append(b); });
      // tap anywhere on the stage during a round: the rest of the round runs faster (under the win banners, which skip)
      ui.hurry = a.h('div', { class: 'ls-hurry', hidden: '' });
      box.append(ui.vig, ui.hurry, ui.meter, ui.plaque, ui.ropes, ui.vaultTitle, ui.wipe, ui.win, ui.big, ui.fxc);
      cfInit(ui.fxc); cfResize(WIN.w, WIN.h);
      setTimeout(layout, 0);
      window.addEventListener('keydown', ev => { if ((ev.code === 'Space' || ev.code === 'Enter') && skipBig) { ev.preventDefault(); skipBig(); } }, true);
      // a frame that throws must not stop the clock (Pixi skips its next tick after an error): log it and go on
      { let errs = 0; app.ticker.add(tk => { try { frame(tk); } catch (e) { if (errs++ < 5) console.error("FRAME error:", e); } }); }
      document.addEventListener('visibilitychange', () => { if (document.hidden) app.ticker.stop(); else app.ticker.start(); });
      reset();
    },
    reset() { reset(); if (appEl) appEl.classList.remove('ls-round'); if (ui.hurry) ui.hurry.hidden = true; if (ui.hurryMedal) ui.hurryMedal.hidden = true; },     // the shell calls this after a round that failed
    play,
    idle() {
      if (inVault) { setTimeout(() => { if (!api.busy && inVault) { ui.wipe.classList.remove('go'); void ui.wipe.offsetWidth; ui.wipe.classList.add('go'); setTimeout(() => { if (!api.busy) reset(); }, 380); } }, 1400); return; }
      rig.play('idle', { loop: true, mix: 0.3 });
      if (!skipBig) hrig.play('idle', { loop: true, mix: 0.3, fadeSwap: 0.08 });
      setTimeout(() => { if (!api.busy) restoreBridge(); }, 700);
    },
    onMode(name) {
      if (!MODE[name] || !MODE[name].flag) return;
      mode = name; if (!app) return;
      if (inVault) { reset(); return; }
      buildBridge(); placeFlag(true);
      setPlaque('—', 'FLAG ON TILE ' + MODE[name].flag);
      // the new values light up one after another, from the flag to the idol
      const f = MODE[name].flag;
      tiles.forEach((t, i) => { if (i + 1 >= f) setTimeout(() => { if (api.busy || t.destroyed) return; popText(t.label_, NUM.bronze); flashTile(t, 0.5, 0); shineTile(t, 360); }, 120 + (i + 1 - f) * 55); });
    },
    onFast() {},
    onStart() { SND.wake(); SND.playMusic('temple', 0); setTimeout(() => { if (!api.busy) hrig.play('wave', { mix: 0.1, fadeSwap: 0.06, then: 'idle', thenMix: 0.2 }); }, 700); },
    onSound(on) { if (on) { SND.wake(); SND.playMusic('temple', SND.level); } },
  });
})();
