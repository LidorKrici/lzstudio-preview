/* Slingbug: a rhinoceros beetle on a leaf glider, launched from a twig slingshot across a morning meadow.
 * The pull picks the mode (three notches: HOP, GLIDE, FULL SEND); the angle only changes the look.
 * Everything that happens in the air comes from the book's events (math/game.mjs): one waypoint per segment.
 * Art: front/assets.js (tools/build-assets.mjs). Rig: front/pilot-rig.js. Engine: PixiJS 8 + LZ Rig (standard 9.1). */
(() => {
  'use strict';
  const ART = window.SB_ART, PIX = window.PIXI;
  const GROUND = 800;            // world y of the moss surface; the view always shows 0..900 at least
  const SEG = 430;               // world px per segment of sky
  const SX = 470;                // the slingshot's x (clear of the foreground poppy at a full pull)
  const START = SX + 260;        // where segment 0 begins
  const MODES = ['hop', 'glide', 'fullsend'];   // the three pulls (notches)
  // v4 (resubmission, 2026-12-05): the angle of the pull picks a lane of sky, 0 = flat, low over the flowers, to 4 = steep,
  // up in the clouds. The book's mode is pull + lane (math/game.mjs modeName): 'glide' is the middle lane, 'glide1' the
  // flowers, 'glide5' the clouds. Low lanes hold many small things, wasps and rain; high lanes fewer, bigger things and rings.
  const LANES = ['FLOWERS', 'LOW', 'MIDDLE', 'HIGH', 'CLOUDS'];
  const ANG = [0.02, 0.45];                      // the angle range of a pull (bindPull)
  const modeFor = (n, a) => (a === 2 ? MODES[n] : MODES[n] + (a + 1));
  const pullIx = m => MODES.indexOf(String(m).replace(/\d$/, ''));
  const laneOf = m => (/\d$/.test(m) ? +String(m).slice(-1) - 1 : 2);
  const laneFor = ang => Math.max(0, Math.min(4, Math.floor((ang - ANG[0]) / ((ANG[1] - ANG[0]) / 5))));
  const angFor = a => ANG[0] + (a + 0.5) * (ANG[1] - ANG[0]) / 5;
  const NOTCH = [95, 175, 255];  // pull lengths of the three notches
  const MIN_W = 1150;            // the view is never narrower than this in world px (phones see more sky instead)

  let nightSky, lastDazed = null, lastFrog = null;
  // the night bonus: one flight in DIVES through three floors of sky (math/game.mjs floorAt), the camera climbs with her
  let camY = 0, camYT = 0, skyMode = false, hudBase = 0, bandK = 0.7, skyTop = 0;
  // the close camera: in flight the view zooms in around the beetle (zoom), a short push on big moments (zoomPunch)
  let zoom = 1, zoomPunch = 1, skyC = null, near = null; const fgPieces = [];
  // 2026-11-28 Lidor: the close camera made every flaw bigger ('looks awful, much closer'): back to the plain framing
  const flyZoom = () => 1;
  const scr = (x, y) => { const g = world.toGlobal({ x, y }); return { x: g.x / scale, y: g.y / scale }; };   // world -> hud
  let cloudsA = null, cloudsB = null, starsC = null, floorTags = null, silkC = null;
  const floorAt = (dive, i) => (i < 2 + 2 * dive ? 3 : i < 5 + 2 * dive ? 2 : 1);
  const FL_Y = { 3: [-700, -1500], 2: [60, -560], 1: [600, 250] };        // world y of each floor: [bottom, top]
  const FL_R = { 3: [0.70, 0.95], 2: [0.45, 0.68], 1: [0.10, 0.40] };     // the books' heights of each floor
  const SILK_Y = GROUND - 175;                                             // where the strand is, in world y
  const bonusY = (f, y) => { const r = FL_R[f], t = clamp((y - r[0]) / (r[1] - r[0]), 0, 1); return lerp(FL_Y[f][0], FL_Y[f][1], t); };
  let soil, api, app, tex = {}, rootC, sky, far, mid, ground, fgL, fgR, world, itemsC, fxC, hudC, rig, planeC, sling = {}, tags = [];
  const hud = {};
  let viewW = 1600, viewH = 900, padW = 0, oy = 0, scale = 1, cam = 0, camTarget = 0, night = false, fast = false;
  let mode = 'glide', lane = 2, settingMode = false, rideHud = false, frogWait = null, idleT = 0, pulling = null, autoPull = 0, armed = null, busyRound = false, rush = 1, skipCelebration = false;
  const tweens = new Set();
  const snd = (fn, ...a) => { try { if (window.SBSound) window.SBSound[fn](...a); } catch (e) { /* sound never stops the game */ } };
  const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = { out: t => 1 - (1 - t) ** 3, inOut: t => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2), back: t => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2, in: t => t * t * t };

  /* ---------- small engine helpers ---------- */
  function spr(name, ax = 0.5, ay = 0.5) { const s = new PIX.Sprite(tex[name] || PIX.Texture.EMPTY); s.anchor.set(ax, ay); return s; }
  // v6: the art of the bonuses and the celebrations (front/assets-late.js) comes in the background after the start, so the
  // first load stays light; whatever needs it waits for this (it is there long before a player gets that far)
  let lateArt = Promise.resolve();
  function loadLate() {
    return new Promise(res => { const sc = document.createElement('script'); sc.src = 'assets-late.js'; sc.onerror = () => res();
      sc.onload = async () => { try { await Promise.all(Object.entries(window.SB_ART_LATE || {}).map(async ([k, src]) => { const img = new Image(); img.src = src; await img.decode(); tex[k] = PIX.Texture.from(img); ART[k] = src; })); } catch (e) { /* the scenes fall back to plain text */ } res(); };
      document.head.append(sc); });
  }
  // tween(obj, { x: [from, to] | to }, ms, easeFn) -> Promise. Time follows TURBO through the shell's speed().
  function tween(o, props, ms, fn = ease.out) {
    const from = {}, to = {};
    try { for (const [k, v] of Object.entries(props)) { if (Array.isArray(v)) { from[k] = v[0]; to[k] = v[1]; o[k] = v[0]; } else { from[k] = o[k]; to[k] = v; } } }
    catch (e) { return Promise.resolve(); }                   // its sprite is already gone
    const dur = Math.max(1, ms * spd());
    return new Promise(res => {
      const t = { t: 0, step(dt) { this.t += dt; const p = Math.min(1, this.t / dur), e = fn(p);
        try { for (const k in to) o[k] = from[k] + (to[k] - from[k]) * e; } catch (err) { tweens.delete(t); res(); return; }   // its sprite was destroyed meanwhile
        if (p >= 1) { tweens.delete(t); res(); } } };
      tweens.add(t);
    });
  }
  const spd = () => (api && api.speed ? api.speed() : 1);
  // v6: a clip is a picture-by-picture animation at 60 a second with its speed drawn in (tools/interp60.mjs). It plays at 1,
  // or at 2 in TURBO (every second picture): any other rate holds one picture for one refresh and the next for two.
  const vrate = () => (spd() < 0.75 ? 2 : 1);
  // (rush only slows a moment down now: standard 1.5 took the tap-to-hurry away)
  const wait = ms => (api ? api.sleep(ms / Math.max(1, rush)) : new Promise(r => setTimeout(r, ms / Math.max(1, rush))));

  /* ---------- the pilot from video (2026-11-27, Lidor: "raise the animation ten levels") ----------
   * AI clips at 24 fps, keyed and packed by tools/build-video.mjs: colour on top, alpha as grey below, one H.264 MP4 per
   * clip. A small WebGL canvas per group unpacks the current video frame and a Pixi sprite shows it. Two groups:
   *   glide: on her leaf glider (fly loops; scared and cheer play once and end on the fly pose, so nothing jumps)
   *   stand: on her feet (the dance in the big-win scene, dazed after the frog)
   * The rig keeps running underneath and shows whenever a clip is not ready (not loaded yet, or a browser that refuses
   * the video). Opened from disk, a file:// video cannot be read by WebGL; then the clips come as data URIs from
   * ../build/video-local.js (not published). */
  const VID = window.SB_VID || { groups: {}, clips: {} }, VIDS = {};
  let vidBlocked = !Object.keys(VID.clips).length;
  function vidLoad(n, src) {
    if (vidBlocked || VIDS[n] || !src) return;
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto';
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none';
    v.addEventListener('error', () => { v.failed = true; });
    v.src = src; document.body.append(v); v.load(); VIDS[n] = v;
  }
  // only = the clips to load now (the glide at the start; the others once the first round is over)
  function vidLoadAll(only) {
    if (vidBlocked) return;
    const names = Object.keys(VID.clips).filter(n => !only || only.includes(n));
    if (location.protocol !== 'file:') { names.forEach(n => vidLoad(n, VID.clips[n].src)); return; }
    const go = () => { if (!window.SB_VID_LOCAL) { vidBlocked = true; return; } names.forEach(n => vidLoad(n, window.SB_VID_LOCAL[n])); };
    if (window.SB_VID_LOCAL) return go();
    const sc = document.createElement('script'); sc.src = '../build/video-local.js'; sc.onload = go; sc.onerror = () => { vidBlocked = true; }; document.head.append(sc);
  }
  function vidPlayer(group) {
    const G = VID.groups[group]; if (!G) return null;
    const cv = document.createElement('canvas'); cv.width = G.w; cv.height = G.h;
    const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true }); if (!gl) return null;
    const sh = (t, src) => { const o = gl.createShader(t); gl.shaderSource(o, src); gl.compileShader(o); return o; };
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
    gl.viewport(0, 0, G.w, G.h); gl.clearColor(0, 0, 0, 0);
    const texture = PIX.Texture.from(cv);
    const sp = new PIX.Sprite(texture); sp.visible = false;
    // a clip that starts in the middle of another (the glide loop interrupted by a fright or a cheer) would jump 3-4 times
    // more than a normal frame (measured). The last shown frame stays on top and fades out over the new clip instead.
    const gcv = document.createElement('canvas'); gcv.width = G.w; gcv.height = G.h; const gctx = gcv.getContext('2d');
    const gtex = PIX.Texture.from(gcv), ghost = new PIX.Sprite(gtex); ghost.visible = false; let fadeT = 0;
    const FADE = 160;
    const P = { G, sp, name: '', vid: null, loop: false, then: null, rate: 1, fresh: false, shown: false, on: false };
    P.ready = n => !vidBlocked && VIDS[n] && !VIDS[n].failed && VIDS[n].readyState >= 2;
    P.play = (n, o = {}) => {
      if (!P.ready(n)) return false;
      const v = VIDS[n];
      if (P.shown && sp.visible && sp.parent) {               // cross-fade from whatever frame is on screen now
        gctx.clearRect(0, 0, G.w, G.h); gctx.drawImage(cv, 0, 0); gtex.source.update(); fadeT = performance.now(); ghost.visible = true;
      }
      if (P.vid && P.vid !== v) P.vid.pause();
      P.vid = v; P.name = n; P.loop = !!o.loop; P.then = o.then || null; P.rate = o.rate || 1; P.fresh = true; P.on = true;
      v.loop = P.loop; v.playbackRate = vrate(); P.fi = -1;
      try { v.currentTime = (o.at || 0) / (VID.clips[n].speed || 1); } catch (e) { /* not seekable yet */ }   // 'at' is a second of the source clip
      v.play().catch(() => {});
      return true;
    };
    P.acting = () => P.on && !P.loop;
    P.stop = () => { if (P.vid) P.vid.pause(); P.vid = null; P.on = false; P.name = ''; };
    P.detach = () => { P.stop(); if (sp.parent) sp.parent.removeChild(sp); if (ghost.parent) ghost.parent.removeChild(ghost); ghost.visible = false; sp.visible = false; sp.alpha = 1; P.shown = false; };
    P.update = () => {
      if (ghost.visible) {
        const k = (performance.now() - fadeT) / FADE;
        if (k >= 1 || !sp.parent || !sp.visible) { ghost.visible = false; if (ghost.parent) ghost.parent.removeChild(ghost); }
        else {
          if (ghost.parent !== sp.parent) sp.parent.addChildAt(ghost, sp.parent.getChildIndex(sp) + 1);
          ghost.position.copyFrom(sp.position); ghost.scale.copyFrom(sp.scale); ghost.anchor.copyFrom(sp.anchor); ghost.rotation = sp.rotation;
          ghost.alpha = sp.alpha * (1 - k) * (1 - k);
        }
      }
      const v = P.vid; if (!v) return;
      v.playbackRate = vrate();
      if (!P.loop && (v.ended || v.currentTime >= VID.clips[P.name].dur - 0.05)) {
        const t = P.then; P.vid = null; P.on = false;            // the sprite keeps the last frame (the rest pose)
        if (t) P.play(t, { loop: true });
        return;
      }
      const fi = Math.floor(v.currentTime * (VID.clips[P.name].fps || 24));       // on a 120 or 180 Hz screen the same picture is not uploaded twice (standard 9.4)
      if (v.readyState >= 2 && !v.seeking && (P.fresh || (!v.paused && fi !== P.fi))) {
        P.fi = fi;
        try { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v); }
        catch (e) { vidBlocked = true; P.stop(); P.shown = false; sp.visible = false; return; }
        gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); texture.source.update();
        P.fresh = false; P.shown = true;
      }
    };
    return P;
  }
  let glideV = null, standV = null, frogV = null, fxV = null, popV = null, guardV = null, queenV = null, waspV = null, vidRest = 0, landed = false;
  // v6: the clock and sheets of the small animations (anim.js), and the living meadow (meadow.js)
  let anim = null, meadow = null, heroVX = 0, heroX0 = 0, trailT = 0; const mdw = {};
  // the glide clip sits exactly where the rig's glider is (its box matched to the rig's box at rest)
  function fitGlide() {
    const G = glideV.G, sp = glideV.sp, k = rig.view.scale.x, vis = rig.view.visible;
    rig.view.visible = true; const b = rig.view.getLocalBounds(); rig.view.visible = vis;
    const s = b.width * k / (G.box[2] - G.box[0]) * 1.08;
    sp.anchor.set((G.box[0] + G.box[2]) / 2 / G.w, (G.box[1] + G.box[3]) / 2 / G.h); sp.scale.set(s);
    sp.x = rig.view.x + (b.x + b.width / 2) * k; sp.y = rig.view.y + (b.y + b.height / 2) * k;
    glideV.fitted = true;
  }
  // what the rig is told to do, the glide clip acts out: a fright, a cheer, otherwise the glide loop
  function glideFollows(move) {
    if (!glideV) return;
    // review v2: a fright that is already playing does not start over, and a landing settles her back into the glide
    if (move === 'flinch') { if (!(glideV.acting() && (glideV.name === 'pilot-scared' || glideV.name === 'pilot-duck'))) glideV.play('pilot-scared', { rate: 1.45, then: 'pilot-fly' }); }
    // v4: she ducks flat on the leaf under a sparrow (a drawn clip, from just before the duck)
    else if (move === 'duck') { if (glideV.ready('pilot-duck')) glideV.play('pilot-duck', { rate: 1.7, at: 1.1, then: 'pilot-fly' }); else glideV.play('pilot-scared', { rate: 1.45, then: 'pilot-fly' }); }
    // v4: the touchdown: the glider folds into a leaf sled under the dust, she slides and waves (no jump between two shapes);
    // she stays on the sled until the next round
    else if (move === 'land') { if (glideV.ready('pilot-land')) { glideV.play('pilot-land', { rate: 1.15, at: 1.45 }); landed = true; } else if (glideV.name !== 'pilot-fly') glideV.play('pilot-fly', { loop: true }); }
    else if (move === 'rest') { if (landed) return; const nm = glideV.ready('pilot-idle') ? 'pilot-idle' : 'pilot-fly'; if (glideV.name !== nm) glideV.play(nm, { loop: true }); }
    // v6: pulled back she ducks, squints and trembles (her own clip); it loops for as long as she is held
    else if (move === 'pull') { if (glideV.ready('pilot-brace') && glideV.name !== 'pilot-brace') glideV.play('pilot-brace', { loop: true }); }
    else if (move === 'grab') { if (!glideV.acting()) glideV.play('pilot-cheer', { rate: 1.6, then: 'pilot-fly' }); }
    else if (move !== 'blink' && !glideV.acting() && glideV.name !== 'pilot-fly') { landed = false; glideV.play('pilot-fly', { loop: true }); }
  }
  // the stand clip on her feet: feet at (x, y) in the parent, the figure fig px tall
  function standAt(parent, x, y, fig) {
    const G = standV.G, sp = standV.sp;
    sp.anchor.set(G.feet[0] / G.w, G.feet[1] / G.h); sp.scale.set(fig / (G.feet[1] - G.box[1]));
    sp.x = x; sp.y = y; sp.rotation = 0; sp.alpha = 1; parent.addChild(sp);
    return sp;
  }

  /* ---------- numbers drawn from the digit sheet (four materials = four value levels, standard 4.1) ---------- */
  // the material ladder (art/סגנון.md): pollen under the play amount, amber from 1x, firefly gold from 20x. The clear dew digits read
  // as almost nothing against the dew drop and the sky (2026-11-27), so dew stays a picture, not a number.
  const MAT = x => (x < 1 ? 'pollen' : x < 20 ? 'amber' : 'gold');
  function fmt(x) { return x < 10 ? x.toFixed(2) : x < 100 ? x.toFixed(1) : String(Math.round(x)); }
  function fitW(c, max) { const w = c.width; if (w > max) c.scale.set(max / w); }
  function digits(str, mat, h) {
    const c = new PIX.Container(); let x = 0;
    for (const ch of str) {
      const key = 'd-' + mat + '-' + (ch === '.' ? 'dot' : ch === '+' ? 'plus' : ch);
      if (!tex[key]) continue;
      const s = new PIX.Sprite(tex[key]), k = h / 130;
      s.scale.set(k); s.anchor.set(0, ch === '.' ? 1 : 0.5); s.x = x; s.y = ch === '.' ? h * 0.5 : 0;
      c.addChild(s); x += s.width * 0.9;
    }
    c.pivot.x = x / 2; return c;
  }

  /* ---------- the scene ---------- */
  // A strip of one picture repeated sideways (the shared PixiJS build has no TilingSprite): scroll(offset) moves it.
  function strip(texture, k) {
    const c = new PIX.Container(); c.k = k; c.parts = []; c.texture0 = texture;
    c.fit = viewW => { c.tw = c.texture0.width * c.k; const n = Math.ceil(viewW / c.tw) + 2;
      while (c.parts.length < n) { const s = new PIX.Sprite(c.texture0); c.addChild(s); c.parts.push(s); }
      c.parts.forEach(s => s.scale.set(c.k)); };
    c.scroll = off => { const w = c.tw, x0 = -(((off % w) + w) % w); c.parts.forEach((s, i) => { s.x = x0 + i * w; }); };
    c.setTexture = t => { c.texture0 = t; c.parts.forEach(s => { s.texture = t; }); };
    c.setTint = t => c.parts.forEach(s => { s.tint = t; });
    return c;
  }
  function mirrorTexture(name) {          // the plant row is drawn twice, the second mirrored, so it repeats without a seam
    const src = tex[name].source.resource, w = src.width, h = src.height, c = document.createElement('canvas');
    c.width = w * 2; c.height = h; const g = c.getContext('2d');
    g.drawImage(src, 0, 0); g.save(); g.translate(w * 2, 0); g.scale(-1, 1); g.drawImage(src, 0, 0); g.restore();
    return PIX.Texture.from(c);
  }
  function build() {
    skyC = new PIX.Container(); app.stage.addChild(skyC);           // the sky does not zoom or climb (it is far away)
    rootC = new PIX.Container(); app.stage.addChild(rootC);
    // every repeating strip is drawn twice, the second mirrored, so it repeats without a seam (review 11.5: the ground seam)
    sky = strip(mirrorTexture('sky-day'), 1); far = strip(mirrorTexture('far'), 1); mid = strip(mirrorTexture('mid'), 0.42); ground = strip(mirrorTexture('ground'), 1);
    nightSky = spr('sky-night', 0.5, 0); nightSky.visible = false;    // one moon: the night sky is a single picture that only drifts
    cloudsB = strip(mirrorTexture('night-clouds'), 0.8); cloudsA = strip(mirrorTexture('night-clouds'), 1.1);
    starsC = new PIX.Container();
    for (let k = 0; k < 70; k++) { const t = spr('fx-spark'); t.blendMode = 'add'; t.tint = k % 3 ? 0xdfe8ff : 0xffe7a0; t.scale.set(0.03 + Math.random() * 0.07);
      t.wx = Math.random(); t.wy = -760 - Math.random() * 1300; t.ph = Math.random() * 6.28; starsC.addChild(t); }
    [cloudsA, cloudsB, starsC].forEach(c => { c.visible = false; });
    mdw.clouds = new PIX.Container(); skyC.addChild(sky, nightSky, mdw.clouds);          // v6: single clouds that drift by themselves, far away like the sky
    near = strip(mirrorTexture('near'), 0.66);            // smaller giant plants: the meadow reads as further away
    // soil under the moss picture, in the colour of its bottom rows, so the meadow runs on under the floating bar
    let soilC = 0x4b4a26;
    try { const im = tex.ground.source.resource, cv = document.createElement('canvas'); cv.width = im.width; cv.height = 6;
      const g2 = cv.getContext('2d'); g2.drawImage(im, 0, im.height - 6, im.width, 6, 0, 0, im.width, 6);
      const d = g2.getImageData(0, 0, im.width, 6).data; let r = 0, gg = 0, bb = 0, n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; gg += d[i + 1]; bb += d[i + 2]; n++; }
      if (n) soilC = (Math.round(r / n) << 16) | (Math.round(gg / n) << 8) | Math.round(bb / n); } catch (e) { /* keep the default */ }
    soil = new PIX.Graphics().rect(0, 0, 1, 1).fill({ color: soilC });
    // v6: single plants that sway (meadow.js): a far row behind the moss, a row on the roots of the giant plants, and the low
    // growth around the stump. Butterflies and drifting seeds fly between the plants and her.
    mdw.back = new PIX.Container(); mdw.near = new PIX.Container(); mdw.life = new PIX.Container(); mdw.world = new PIX.Container(); mdw.bug = new PIX.Container();
    rootC.addChild(starsC, cloudsB, cloudsA, far, mid, mdw.back, soil, ground, near, mdw.near, mdw.life);
    world = new PIX.Container(); rootC.addChild(world); world.addChild(mdw.world, mdw.bug);
    if (window.SBMeadow && anim) { meadow = window.SBMeadow({ PIX, tex, GROUND, anim, clear: [SX - 250, SX + 280], bug: [SX + 235, GROUND + 30, 0.7], still: () => api.reduced }); meadow.build(mdw); }
    // the slingshot: back prong, band behind, the glider, band in front, front prong
    sling.back = spr('sling-back', 0.5, 1); sling.back.scale.set(1.05); sling.back.x = SX - 40; sling.back.y = GROUND + 58;
    sling.front = spr('sling-front', 0.5, 1); sling.front.scale.set(1.05); sling.front.x = SX + 80; sling.front.y = GROUND + 58;
    sling.bandB = spr('band', 0, 0.5); sling.bandF = spr('band', 0, 0.5);
    sling.pouch = spr('pouch', 0.5, 0.5); sling.pouch.scale.set(POUCH_K);
    // the near lip of the pouch (its lower part) is drawn again over her: she lies in the cup, not on it
    { const t = tex.pouch, f = t.frame, cut = 0.5; sling.lip = new PIX.Sprite(new PIX.Texture({ source: t.source, frame: new PIX.Rectangle(f.x, f.y + f.height * cut, f.width, f.height * (1 - cut)) }));
      sling.lip.anchor.set(0.5, (0.5 - cut) / (1 - cut)); sling.lip.scale.set(POUCH_K); }
    // prong tips (where the band is tied), in world px
    // where the band is tied: the top of each prong, measured on the drawings (sling-back's branch at 24% of its width,
    // sling-front's at 55%; both 420 px tall at scale 1.05, anchored at the bottom middle)
    sling.tipB = { x: SX - 40 - 0.5 * 391 * 1.05 + 94 * 1.05, y: GROUND + 58 - 1.05 * 420 + 46 };
    sling.tipF = { x: SX + 80 - 0.5 * 139 * 1.05 + 77 * 1.05, y: GROUND + 58 - 1.05 * 420 + 40 };
    // Lidor 28.11: "show the bands at rest": she sits deep in the pouch, the bands make a clear V from the prong tips down to her
    sling.rest = { x: (sling.tipB.x + sling.tipF.x) / 2, y: sling.tipB.y + 115 };
    itemsC = new PIX.Container();
    planeC = new PIX.Container();
    if (/[?&]probe\b/.test(location.search)) window.__sb = { planeC, world, get sling() { return sling; }, loadClips: () => vidLoadAll(), get frogV() { return frogV; }, get fxC() { return fxC; } };   // QA probe only (tools/probe-motion.mjs)
    // no face drawn over her own head (Lidor 2026-11-27: the pieces do not sit together, two heads showed): the head slot is left out
    const RD = JSON.parse(JSON.stringify(window.SB_RIG)); RD.slots = RD.slots.filter(sl => sl.name !== 'head');
    for (const an of Object.values(RD.animations)) if (an.slots) delete an.slots.head;
    for (const k of Object.keys(RD.images)) if (/^head-/.test(k)) delete RD.images[k];      // the faces are not in assets.js any more
    rig = new window.LZRig(PIX, RD, Object.fromEntries(Object.keys(RD.images).map(k => [k, tex[RD.images[k]]])), { seed: 7 });
    rig.view.scale.set(0.5); planeC.addChild(rig.view);
    window.LZRig.attach(app.ticker, rig);
    rig.play('rest', { loop: true });
    glideV = vidPlayer('glide'); standV = vidPlayer('stand'); frogV = vidPlayer('frog'); guardV = vidPlayer('guard'); queenV = vidPlayer('queen'); waspV = vidPlayer('wasp');   // the two burst clips are off (2026-11-28): their seeds flew past the clip's frame and showed a cut box
    if (glideV) { planeC.addChild(glideV.sp); const rp = rig.play.bind(rig); rig.play = (m, o) => { const r = rp(m === 'duck' ? 'flinch' : m, o); glideFollows(m); return r; }; }
    vidLoadAll(['pilot-idle', 'pilot-fly', 'pilot-brace']);            // what the first screen and the first pull need; the rest after round 1
    fxC = new PIX.Container();
    // Lidor 4.12 "the bands do not sit on her": she sits in the leather pouch, the pouch and the front band are drawn over her
    world.addChild(sling.back, sling.bandB, itemsC, sling.front, sling.pouch, planeC, sling.lip, sling.bandF, fxC);
    // the three notches as leaf tags above the sling
    MODES.forEach((m, i) => {
      const t = spr('tag-' + m, 0.5, 1); t.scale.set(0.5); t.x = SX - 200 + i * 160; t.y = sling.tipB.y - 90; t.mode = m; t.base = 0.5;
      t.visible = false; world.addChild(t); tags.push(t);
    });
    gaugeBuild();
    // giant blurred plants right in front of the camera, passing faster than the world (speed and depth)
    // the giant blurred foreground came off (2026-11-28, Lidor's screenshot): its pieces were cut straight where they met the
    // edge of the sheet, and the see-through stem crossing her looked like a second beetle. fgPieces stays empty.

    hudC = new PIX.Container(); app.stage.addChild(hudC);
    hud.bubble = spr('ui-bubble', 0.5, 0.5); hud.bubble.scale.set(0.85);
    hud.num = new PIX.Container(); hud.tail = new PIX.Container(); hud.wings = new PIX.Container();
    hudC.addChild(hud.bubble, hud.num, hud.tail, hud.wings);
    hudC.visible = false;
    placePlaneInSling();
  }
  function layout() {
    const w = app.screen.width, h = app.screen.height;          // CSS px (renderer.width is already CSS px in PixiJS 8)
    // the board fills the window and the bar floats over its bottom edge (review v1: 'a thin strip over a full-screen game'):
    // the world's ground line sits a little above the bar, and the ground picture carries on under it
    // the shared bar (2026-12-04) sits under the stage, not over it: the ground line can go right down to the stage's edge
    const shared = document.body.classList.contains('lzb-shell');
    const pnl = document.getElementById('lzPanel'), ph = !shared && pnl ? pnl.getBoundingClientRect().height : 0;
    const strip = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--lzb-strip')) || 84;
    const pad = shared ? Math.round(strip * 0.8) : Math.round(ph * 0.55) + (h > w ? 52 : 0);
    // Lidor 28.11: "it is seen too close, it is confusing": the camera stands further back (more meadow and sky in view)
    // v6: an upright phone stands closer (980 world px across, not 1150): the sling and the beetle were small under a lot of empty sky
    scale = h > w ? Math.min((h - pad) / 900, w / 980) : Math.min((h - pad) / 1120, w / (MIN_W * 1.22));
    viewW = w / scale; viewH = h / scale; padW = pad / scale; oy = viewH - 900 - padW;
    rootC.scale.set(scale); rootC.y = oy * scale;                // ground stays above the bar; extra height is sky
    skyC.scale.set(scale); skyC.y = oy * scale;
    const top = -oy;
    // the sky covers the whole screen: when the camera rises with her the world moves down, and nothing may show under the sky
    const skyK = Math.max((viewH + 60) / tex['sky-day'].height, 1);
    sky.k = skyK; sky.fit(viewW); sky.y = top;
    const nh = viewH + 80, nk = Math.max(nh / tex['sky-night'].height, (viewW + 160) / tex['sky-night'].width);
    nightSky.scale.set(nk * 1.22); nightSky.x = viewW / 2; nightSky.y = top; skyTop = top;
    cloudsA.fit(viewW); cloudsA.y = -560; cloudsB.fit(viewW); cloudsB.y = -160;
    far.fit(viewW); far.y = GROUND - tex.far.height + 120;
    mid.fit(viewW); mid.y = GROUND - tex.mid.height * 0.42 + 40;
    ground.fit(viewW); ground.y = GROUND - 92;
    soil.x = -200; soil.y = ground.y + tex.ground.height * 0.5; soil.scale.set(viewW + 400, 2000);          // the moss covers the gap low in the plant row (the far haze showed through as a pale line)
    fgPieces.forEach(p => { p.scale.set(p.k); p.y = 900 + 60; });
    near.fit(viewW); near.y = GROUND - tex.near.height * 0.66 + 24;   // its roots on the moss line, where the stump stands
    hudC.scale.set(scale); hudC.x = 0; hudC.y = 0;
    // on a narrow screen the pull tags and the night buttons take the top corners: the dew drop goes under them
    const narrow = viewW * scale < 620, by = narrow ? Math.max(92, 250 / scale) : 92;
    hudBy = by; if (!rideHud) hudHome();
    if (meadow) meadow.layout(viewW);
  }
  let hudBy = 92;
  function hudHome() {
    const by = hudBy;
    hud.bubble.x = viewW / 2; hud.bubble.y = by; hud.num.x = viewW / 2; hud.num.y = by + 2;
    hud.tail.x = viewW / 2 + 230; hud.tail.y = by + 2; hud.wings.x = viewW / 2; hud.wings.y = by + 86;
  }
  function hudRide(on) {
    rideHud = on;
    if (on) { hud.bubble.visible = false; const q = scr(planeC.x, planeC.y); hud.num.x = clamp(q.x, 170, viewW - 170); hud.num.y = clamp(q.y - 175, 120, viewH - padW - 60); }
    else hudHome();
  }

  /* ---------- the slingshot ---------- */
  function band(s, from, to) {
    const dx = to.x - from.x, dy = to.y - from.y, len = Math.hypot(dx, dy);
    s.x = from.x; s.y = from.y; s.rotation = Math.atan2(dy, dx); s.scale.set(len / 640, bandK);
  }
  // where the pouch holds her, in the glider's own space: under her body, so she sits in it like a hammock
  const SEAT = { x: 10, y: 135 }, POUCH_K = 1.6;
  function seatAt(px, py, r) { const c = Math.cos(r), sn = Math.sin(r); return { x: px + SEAT.x * c - SEAT.y * sn, y: py + SEAT.x * sn + SEAT.y * c }; }
  const restSeat = () => seatAt(sling.rest.x + 14, sling.rest.y - 18, -0.12);
  // the pouch opens toward the fork; each band is tied to one of its two brass rings
  function drawSling(s) {
    const P = sling.pouch, mx = (sling.tipB.x + sling.tipF.x) / 2, my = (sling.tipB.y + sling.tipF.y) / 2;
    const r = Math.atan2(my - s.y, mx - s.x) + Math.PI / 2, c = Math.cos(r), sn = Math.sin(r), k = P.scale.x;
    P.x = sling.lip.x = s.x; P.y = sling.lip.y = s.y; P.rotation = sling.lip.rotation = r;
    const ring = lx => ({ x: s.x + lx * k * c + 24 * k * sn, y: s.y + lx * k * sn - 24 * k * c });
    let a = ring(-65), b = ring(65);
    if (Math.hypot(b.x - sling.tipB.x, b.y - sling.tipB.y) < Math.hypot(a.x - sling.tipB.x, a.y - sling.tipB.y)) [a, b] = [b, a];
    band(sling.bandB, sling.tipB, a); band(sling.bandF, sling.tipF, b);
  }
  function placePlaneInSling(p = sling.rest, r = -0.12) {
    planeC.x = p.x + 14; planeC.y = p.y - 18; planeC.rotation = r;   // leaning back into the pull, ready
    drawSling(seatAt(planeC.x, planeC.y, r));
  }
  function setTags(active) {
    const pm = MODES[pullIx(active)];
    document.querySelectorAll('#lzModes button').forEach(b => b.classList.toggle('sb-on', b.dataset.mode === pm));
    laneShow(laneOf(active));
    tags.forEach(t => { const on = t.mode === pm; t.alpha = on ? 1 : 0.55; t.tint = on ? 0xffffff : 0xd8d8c8; t.scale.set(t.base * (on ? 1.12 : 1)); });
    gaugeShow(pullIx(active));
  }
  // the pull gauge: a notch on the line she is pulled along, for each strength
  const PULL = [
    // the band (Lidor 28.11: the thick flat strips 'sit like rubbish'): thin rubber in its own colour, a little thicker and redder with strength
    { name: 'HOP', line: 'SAFE · MAX 500x', tint: 0x9fd86a, band: 0xd6b48a, k: 0.32 },
    { name: 'GLIDE', line: 'BALANCED · MAX 2,500x', tint: 0xffc451, band: 0xc98a5a, k: 0.4 },
    { name: 'FULL SEND', line: 'RISKY · MAX 10,000x', tint: 0xff6a4d, band: 0xb85a3c, k: 0.5 },
  ];
  let gauge = null, gaugeSel = -1;
  // The pull strength (Lidor 2026-12-04: "move it under the special prizes"): a leaf plate under the night features, in their
  // language. Three cells, HOP, GLIDE and FULL SEND, lit up to the chosen one; its risk and highest win under them; a strip that
  // charges as she is pulled. Tapping a cell picks it.
  function gaugeBuild() {}
  function meterBuild(col) {
    const el = (t, c) => { const e = document.createElement(t); if (c) e.className = c; return e; };
    const m = el('div', 'sb-meter'); m.setAttribute('role', 'group'); m.setAttribute('aria-label', 'Pull strength');
    const cells = el('div', 'sb-meter-cells'); m.appendChild(cells);
    const btns = PULL.map((P, n) => {
      const bt = el('button', 'sb-cell sb-c' + n); bt.type = 'button'; bt.textContent = P.name; bt.setAttribute('aria-pressed', 'false');
      bt.addEventListener('click', () => { if (api.busy || busyRound) return; if (n !== pullIx(mode)) { setMode(modeFor(n, lane)); snd('play', 'notch_click', { pitch: 1 + n * 0.12 }); }
        // v6: in the tiny popout only the chosen pull is shown: a tap on it goes on to the next one
        else if (window.matchMedia && window.matchMedia('(max-height: 260px) and (min-aspect-ratio: 1/1)').matches) { const nx = (n + 1) % 3; setMode(modeFor(nx, lane)); snd('play', 'notch_click', { pitch: 1 + nx * 0.12 }); } });
      cells.appendChild(bt); return bt;
    });
    const ch = el('i', 'sb-meter-charge'); cells.appendChild(ch);
    const line = el('div', 'sb-meter-line'); m.appendChild(line);
    // v4: the lane (the angle of the pull): five steps of sky, the flowers to the clouds. Pulling flatter or steeper picks
    // one as she is pulled; a tap picks one for PLAY and autoplay
    const lr = el('div', 'sb-lane'); lr.setAttribute('role', 'group'); lr.setAttribute('aria-label', 'Lane (the angle of the pull)');
    const pips = LANES.map((L, a) => { const b = el('button', 'sb-pip sb-p' + a); b.type = 'button'; b.title = L; b.setAttribute('aria-label', L);
      b.addEventListener('click', () => { if (api.busy || busyRound || a === lane) return; setMode(modeFor(Math.max(0, pullIx(mode)), a)); snd('play', 'notch_click', { pitch: 0.9 + a * 0.1 }); });
      lr.appendChild(b); return b; });
    const ll = el('span', 'sb-lane-name'); lr.appendChild(ll); m.appendChild(lr);
    col.appendChild(m); gauge = { m, btns, ch, line, pips, ll };
    if (gaugeSel >= 0) { const n = gaugeSel; gaugeSel = -1; gaugeShow(n); }
    laneShow(lane);
  }
  function gaugePower(L) {        // L = how far she is pulled (world px); 0 at rest
    if (!gauge) return;
    gauge.ch.style.transform = 'scaleX(' + clamp((L - 24) / (NOTCH[2] + 15 - 24), 0, 1).toFixed(3) + ')';
  }
  function gaugeShow(n) {
    if (n < 0) return;
    if (!gauge) { gaugeSel = n; if (sling.rest && !pulling && !busyRound) bandLook(n); return; }
    const was = gaugeSel; gaugeSel = n;
    gauge.btns.forEach((bt, j) => { bt.classList.toggle('lit', j <= n); bt.setAttribute('aria-pressed', j === n ? 'true' : 'false'); });
    gauge.line.textContent = PULL[n].line; gauge.m.dataset.n = n;
    if (was !== n && was >= 0 && !api.reduced) { gauge.m.classList.remove('pop'); void gauge.m.offsetWidth; gauge.m.classList.add('pop'); }
    if (!pulling && !busyRound) bandLook(n);
  }
  function laneShow(a) {
    if (!gauge || !gauge.pips) return;
    gauge.pips.forEach((p, j) => { p.classList.toggle('lit', j <= a); p.classList.toggle('on', j === a); p.setAttribute('aria-pressed', j === a ? 'true' : 'false'); });
    gauge.ll.textContent = LANES[a];
  }
  // v4: while she is pulled, a dotted arc out of the sling shows the lane the angle points at, and that band of sky glows
  // faintly (looks only: the lane is the book's mode, picked by the angle)
  let aimG = null;
  function aimShow(on) { if (aimG) aimG.visible = on; }
  function aimDraw(n, a) {
    if (!aimG) { aimG = new PIX.Container(); world.addChildAt(aimG, world.getChildIndex(itemsC)); for (let k = 0; k < 16; k++) aimG.addChild(spr('pollen')); }
    aimG.visible = true;
    const x0 = sling.rest.x + 30, y0 = sling.rest.y - 40, x2 = START + SEG * 2.6, y2 = skyY(laneH(n, a)), cx = x0 + (x2 - x0) * 0.35, cy = y2;
    aimG.children.forEach((d, j) => { const k = j + 1, t = k / 17, u = 1 - t; d.x = u * u * x0 + 2 * u * t * cx + t * t * x2; d.y = u * u * y0 + 2 * u * t * cy + t * t * y2 + Math.sin(idleT * 5 + k) * 2.5;
      d.scale.set(0.2 - k * 0.0072); d.alpha = 0.98 - t * 0.6; d.rotation = k * 0.7; });
  }
  // the band's look follows the strength: thin and green, amber, or thick and red
  function bandLook(n) {
    if (skyMode || n < 0) return;
    bandK = PULL[n].k; sling.bandB.tint = sling.bandF.tint = PULL[n].band;
    if (!busyRound) drawSling(seatAt(planeC.x, planeC.y, planeC.rotation));
  }
  const gaugeHit = () => -1;                 // the cells are buttons now (meterBuild)
  // pull vector (from the rest point, pointing back and down) for a notch and an angle
  function pullPoint(notch, ang) { const L = NOTCH[notch]; return { x: sling.rest.x - Math.cos(ang) * L, y: sling.rest.y + Math.sin(ang) * L }; }

  function toWorld(e) {
    const r = app.canvas.getBoundingClientRect();
    const w = world.toLocal({ x: e.clientX - r.left, y: e.clientY - r.top }); return { x: w.x, y: w.y };
  }
  function bindPull() {
    const c = app.canvas;
    c.addEventListener('pointerdown', e => {
      if (busyRound) return;                                            // standard 1.5 (5.8, Lidor 28.11): a tap on the screen does nothing in a round
      if (api.busy || !ready()) return;
      const p = toWorld(e);
      const hit = gaugeHit(p);
      if (hit >= 0) { if (hit !== pullIx(mode)) { setMode(modeFor(hit, lane)); snd('play', 'notch_click', { pitch: 1 + hit * 0.12 }); } return; }
      if (Math.hypot(p.x - sling.rest.x, p.y - sling.rest.y) > 260) return;
      pulling = { id: e.pointerId, notch: pullIx(mode), ang: angFor(lane), lane };
      c.setPointerCapture(e.pointerId);
      rig.play('pull', { track: 1 }); snd('play', 'pull_stretch');
    });
    c.addEventListener('pointermove', e => {
      if (!pulling || e.pointerId !== pulling.id) return;
      const p = toWorld(e), dx = sling.rest.x - p.x, dy = p.y - sling.rest.y;
      const L = Math.hypot(dx, dy);
      pulling.ang = clamp(Math.atan2(dy, Math.max(dx, 1)), ANG[0], ANG[1]);   // she sits lower in the pouch now: a flatter pull keeps her out of the ground
      const n = L < (NOTCH[0] + NOTCH[1]) / 2 ? 0 : L < (NOTCH[1] + NOTCH[2]) / 2 ? 1 : 2;
      const Lc = clamp(L, 24, NOTCH[2] + 15);                       // follows the finger, no jumps between notches
      pulling.L = Lc; gaugePower(Lc); const q = { x: sling.rest.x - Math.cos(pulling.ang) * Lc, y: sling.rest.y + Math.sin(pulling.ang) * Lc }; pulling.q = q;
      // the pull is only the feel: the pull is chosen on the leaves (Lidor 28.11), whatever the stretch
      placePlaneInSling(q, -pulling.ang * 0.5);
      // v4: the angle picks the lane (the book's mode); a click as it passes from one lane to the next
      const a = laneFor(pulling.ang);
      if (a !== pulling.lane) { pulling.lane = a; laneShow(a); snd('play', 'notch_click', { pitch: 0.9 + a * 0.1, gain: 0.5 }); }
      if (L > 30) aimDraw(Math.max(0, pulling.notch), a);
    });
    const up = e => {
      if (!pulling || e.pointerId !== pulling.id) return;
      gaugePower(0); aimShow(false);
      const p = pulling; pulling = null;
      if (p.notch < 0) { rig.stop(1); placePlaneInSling(); laneShow(lane); glideFollows('rest'); return; }
      { const nm = modeFor(p.notch, laneFor(p.ang)); if (nm !== mode) setMode(nm); }       // the play is sent with this lane
      armed = { notch: p.notch, ang: p.ang, L: p.L };
      const btn = api.$('lzAction'); if (btn && !btn.disabled) btn.click(); else { armed = null; rig.stop(1); placePlaneInSling(); glideFollows('rest'); }
    };
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  }
  const ready = () => { const b = api.$('lzAction'); return b && !b.disabled; };
  function setMode(m) {
    mode = m; lane = laneOf(m); setTags(m);
    const b = document.querySelector('#lzModes button[data-mode="' + m + '"]');
    settingMode = true;
    try { if (b && b.getAttribute('aria-pressed') !== 'true') b.click(); } finally { settingMode = false; }
  }

  /* ---------- the flight: waypoints from the events ---------- */
  // Lidor 2026-12-04: "land exactly on the grass": the plane's y that puts the bottom of her body on the moss line
  let bellyOff = null;
  function landY() {
    if (bellyOff === null) { const v = rig.view.visible; rig.view.visible = true; const b = rig.view.getLocalBounds(); rig.view.visible = v;
      bellyOff = rig.view.y + (b.y + b.height) * rig.view.scale.y; }
    return GROUND + 100 - bellyOff;                       // the bounds carry clear pixels under her: measured on screen against the stump foot
  }
  // Lidor 28.11: "let her fly a little higher, wander in the sky": the same 0..1 heights now reach far higher (the camera is further back)
  const skyY = v => GROUND - 330 - v * 1600;            // Lidor 28.11: about twice as high; the camera rises with her            // 0 = just over the poppies, 1 = under the dew drop
  function catmull(p0, p1, p2, p3, t) {
    const t2 = t * t, t3 = t2 * t;
    return 0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
  }
  // Lidor 28.11: "higher with the stronger band": each pull flies in its own band of sky (HOP low, FULL SEND high). Looks only.
  const CRUISE = [0.55, 0.75, 0.95];                       // the cruise height for HOP, GLIDE and FULL SEND (v3)
  // v4: the lane's height: the flowers to the clouds, a little higher with a stronger pull
  const laneH = (n, a) => clamp(0.3 + 0.16 * a + 0.05 * n, 0.28, 1.08);
  function flightPlan(evs, ang, notch = 1, pw = 0.69, ln = 2) {
    const head = evs[0], segs = head.segs, at = {};
    for (const e of evs) if (Number.isInteger(e.i) && e.type !== 'end') (at[e.i] = at[e.i] || []).push(e);
    const end = evs.find(e => e.type === 'end') || { res: 'land', i: segs };
    const last = end.res === 'land' || end.res === 'max' && end.i >= segs ? segs : end.i;
    const n = Math.min(last, segs - 1);
    let boltI = -1; for (let i = 0; i <= n; i++) if ((at[i] || []).some(e => e.type === 'bolt')) { boltI = i; break; }
    const H = laneH(clamp(notch, 0, 2), ln);                     // v4: the lane the angle picked (the book's mode)
    const ss = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
    const ph = Math.random() * 6.28, wave = 7 + Math.random() * 3;
    // one wide swoop on a long flight: she sinks right down to the flowers and a warm gust lifts her back (looks only)
    const stopAt = boltI >= 0 ? boltI - 5 : n - 4;
    // (4.12) the swoop goes where the sky is empty, so it never breaks up a run of catches
    let dipI = -1;
    if (n >= 10) { const ok = i => i >= 3 && i + 3 <= stopAt && [-2, -1, 0, 1, 2].every(d => !(at[i + d] || []).length);
      const c = Math.round(n * 0.5); for (const d of [0, 1, -1, 2, -2, 3, -3]) if (ok(c + d)) { dipI = c + d; break; } }
    // Lidor 4.12 "that where the player launches him matters (not really)": a steep pull throws him in a high arc that
    // settles into the glide, a flat one skims him low over the flowers before he climbs; a longer stretch carries further
    const A = (ang - 0.2) * 1.1 * (0.6 + 0.5 * pw), arcN = 3 + 2 * pw;
    // Lidor 4.12 "he still flies too short" / "not slower": the same speed, a longer way. The throw carries him a segment
    // before the first pick, he glides a segment more before he lands, and a short flight is spread over at least 12 segments
    const lead = SEG, run = SEG, span = Math.max(SEG, SEG * 7 / Math.max(1, n + 1));   // v4 "fast loss, long win": a short flight stays short
    const pts = [{ x: planeC.x, y: planeC.y }];
    for (let i = 0; i <= n; i++) {
      const climb = 1 - Math.pow(1 - Math.min(1, (i + 1) / 3), 2);                     // out of the sling, up to the cruise
      let v = H * climb - 0.14 * H * (i / Math.max(1, n)) + 0.045 * Math.sin(ph + i * 6.28 / wave) * ss((i - 1) / 2);
      if (i + 1 < arcN) v = Math.max(0.1, v + A * Math.sin(Math.PI * (i + 1) / arcN));
      if (dipI >= 0 && Math.abs(i - dipI) < 3.5) v = lerp(v, 0.04, 0.5 * (1 + Math.cos(Math.PI * (i - dipI) / 3.5)));
      if (boltI >= 0) v = lerp(v, -0.02, ss((i - (boltI - 4)) / 4));                // down to the frog in the grass
      else if (end.res === 'land' && last >= segs) v = lerp(v, 0.02, ss((i - (n - 3.5)) / 3.5));   // down to the landing
      pts.push({ x: START + lead + (i + 0.5) * span, y: skyY(v), i, evs: at[i] || [], dip: i === dipI, gust: i === dipI + 1 });
    }
    // Lidor 4.12 "for tension: sometimes she passes things and does not get them, sometimes she dives to them". Looks only:
    // the book decides every pick, and a near miss is a decoy that is never in the book.
    const free = i => i >= 2 && i <= stopAt && !(dipI >= 0 && Math.abs(i - dipI) <= 3), used = new Set();
    const close = i => used.has(i - 1) || used.has(i) || used.has(i + 1);
    let dives = 0, misses = 0;
    for (let i = 2; i <= n && dives < 2; i++) {             // a dive down to a pick: she drops on it, then climbs back
      if (!free(i) || close(i) || !(at[i] || []).some(e => e.type === 'item') || Math.random() > 0.5) continue;
      const D = 230 + Math.random() * 90, k = i + 1;
      pts[k].y += D; pts[k - 1].y += D * 0.28; if (pts[k + 1]) pts[k + 1].y += D * 0.28;
      pts[k].swoop = true; used.add(i); dives++;
    }
    // Lidor 4.12 "a nice run of catches": picks close together are strung on a gentle wave (no slowing down: Lidor 4.12 "not slower")
    const rich = i => (at[i] || []).some(e => e.type === 'item' || e.type === 'star' || e.type === 'ticket');
    for (let i = 1, j = 0; i <= n; i++) {
      if (!rich(i) || !free(i)) { if (!rich(i + 1)) j = 0; continue; }
      if (rich(i - 1) || rich(i - 2) || rich(i + 1) || rich(i + 2)) { if (!pts[i + 1].swoop) pts[i + 1].y += (j % 2 ? 60 : -60); pts[i + 1].rich = true; j++; }
    }
    const KINDS = ['gem', 'gem', 'balloon', 'balloon', 'coin', 'gold'];
    for (let i = 2; i <= n && misses < 2; i++) {            // a near miss: she bends toward it and passes just over or under it
      if (!free(i) || close(i) || (at[i] || []).length || Math.random() > 0.45) continue;
      const k = i + 1, side = Math.random() < 0.6 ? 1 : -1, y0 = pts[k].y;
      pts[k].y += side * 45;
      pts[k].decoy = { x: pts[k].x + (Math.random() - 0.5) * 80, y: y0 + (side > 0 ? 290 : -220), k: KINDS[Math.floor(Math.random() * KINDS.length)], side };
      used.add(i); misses++;
    }
    // v3 (Lidor 5.12 "that he dodges things"): things that cut across her way and she slips past them. Looks only, never in
    // the book: a sparrow darting across (she ducks under it or hops over it), an acorn dropping off a twig (she pulls up
    // and it falls past just in front of her)
    const want = n >= 14 ? 3 : n >= 8 ? 2 : n >= 5 ? 1 : 0;
    let dodges = 0;
    for (let tries = 0; tries < 40 && dodges < want; tries++) {
      const i = 2 + Math.floor(Math.random() * Math.max(1, stopAt - 1));
      if (i > stopAt || !free(i) || close(i) || (at[i] || []).length || pts[i + 1].decoy || pts[i + 1].swoop) continue;
      const k = i + 1, y0 = pts[k].y, low = y0 > skyY(0.45);
      const kind = Math.random() < 0.55 ? 'sparrow' : 'acorn', side = kind === 'acorn' ? -1 : low ? -1 : (Math.random() < 0.5 ? 1 : -1);
      pts[k].dodge = { kind, side, x: pts[k].x, y: y0 };
      pts[k].y += side * 150; pts[k - 1].y += side * 40; if (pts[k + 1]) pts[k + 1].y += side * 40;
      used.add(i); dodges++;
    }
    if (end.res === 'land') {
      pts.push({ x: START + lead + segs * span + run + 160, y: landY(), touch: true });
    }
    return { pts, end, segs };
  }
  // A night gust (v3, Lidor 5.12: "he goes down and up every time, it is lame"): one long flight where the wind carries
  // her between the floors. The book gives every segment its floor (launch.fl); a change of floor is a long swoop, not a
  // jump. Where nothing is taken she weaves inside her floor, and she leans toward the next floor before she gets there.
  function divePlan(evs, dv) {
    const head = evs[0], segs = head.segs, at = {};
    const fl = head.fl || Array.from({ length: segs }, (_, i) => floorAt(dv.dive, i));
    for (const e of evs) if (Number.isInteger(e.i) && e.type !== 'end') (at[e.i] = at[e.i] || []).push(e);
    const end = evs.find(e => e.type === 'end') || { res: 'land', i: segs };
    const last = end.res === 'land' || end.res === 'max' && end.i >= segs ? segs : end.i;
    const n = Math.min(last, segs - 1), gap = SEG * 0.8, x0 = planeC.x, y0 = planeC.y;
    const inF = (f, t) => lerp(FL_Y[f][0], FL_Y[f][1], t);
    const ph = Math.random() * 6.28;
    const pts = [{ x: x0, y: y0 }];
    let x = x0;
    // out of the band (or the gust): up to the floor of the first segment
    const yFirst = inF(fl[0], 0.5);
    if (Math.abs(yFirst - y0) > 250) { x += 150; pts.push({ x, y: lerp(y0, yFirst, 0.55) }); x += 90; }
    for (let i = 0; i <= n; i++) {
      const f = fl[i], prev = i ? fl[i - 1] : f, next = i < n ? fl[i + 1] : f;
      x += prev !== f ? gap * 1.55 : gap;
      const it = (at[i] || []).find(e => typeof e.y === 'number');
      let y;
      if (it) y = bonusY(f, it.y);
      else {
        let t = 0.5 + 0.3 * Math.sin(ph + i * 1.7);
        if (next > f) t = 0.92; else if (next < f) t = 0.08;               // she leans toward the floor she is going to
        y = inF(f, t);
      }
      pts.push({ x, y, i, f, evs: at[i] || [], up: f > prev, down: f < prev });
    }
    // looks only: a night sparrow she slips past, on an empty segment that does not change floor
    const dodges = [];
    for (let i = 2; i < n - 1 && dodges.length < (n > 12 ? 2 : 1); i++) {
      const k = pts.findIndex(p => p.i === i), p = pts[k];
      if (!p || (at[i] || []).length || (at[i - 1] || []).length || (at[i + 1] || []).length || p.up || p.down || pts[k + 1]?.up || pts[k + 1]?.down || Math.random() > 0.3) continue;
      if (dodges.some(j => Math.abs(j - i) < 4)) continue;
      const side = Math.random() < 0.5 ? 1 : -1;
      p.dodge = { kind: 'sparrow', side, x: p.x, y: p.y, night: true }; p.y += side * 150;
      dodges.push(i);
    }
    const lp = pts[pts.length - 1];
    if (end.res === 'land') {
      if (dv.last) {                                                    // the end of the night: she glides down to the grass
        let lx = lp.x;
        for (let g = (lp.f || 1) - 1; g >= 1; g--) { lx += gap * 1.5; pts.push({ x: lx, y: inF(g, 0.45) }); }
        pts.push({ x: lx + 300, y: landY(), touch: true });
      } else pts.push({ x: lp.x + 240, y: lp.y + 40 });               // her swing runs out where she is; the next gust lifts her
    }
    return { pts, end, segs };
  }
  // the spider-silk strand she bounces on: a mesh, so the middle sags under her while the stalks stay put
  let silkNow = null;
  function makeSilk(x, dive) {
    if (!silkC) { silkC = new PIX.Container(); world.addChildAt(silkC, 0); }
    const t = tex['night-silk'], K = 430 / t.width, MP = PIX.MeshPlane;
    const m = MP ? new MP({ texture: t, verticesX: 24, verticesY: 2 }) : new PIX.Sprite(t);
    m.scale.set(K); m.x = x - t.width * K / 2; m.y = SILK_Y + 20 - t.height * K * 0.44;
    m.alpha = 0; tween(m, { alpha: 1 }, 400);
    m.tint = [0xffffff, 0xfff2c8, 0xffe08a, 0xffd060][Math.min(3, dive)];   // every bounce brighter (stronger)
    if (MP) { const g = m.geometry; m.p0 = Float32Array.from(g.positions); m.vx = 24; }
    m.sag = a => { if (!m.p0) { m.y = SILK_Y + 20 - t.height * K * 0.44 + a * 0.6; return; }
      const g = m.geometry, p = g.positions;
      for (let k = 0; k < p.length / 2; k++) { const u = (k % m.vx) / (m.vx - 1), b = Math.pow(Math.max(0, Math.sin(Math.PI * clamp((u - 0.06) / 0.88, 0, 1))), 1.3); p[k * 2 + 1] = m.p0[k * 2 + 1] + a / K * b; }
      g.getBuffer('aPosition').update(); };
    silkC.addChild(m); silkNow = m;
    return m;
  }
  // she lands on the silk, it sags and throws her back up (the next dive's flight takes her from there)
  async function silkCatch() {
    const m = silkNow; if (!m) return;
    rig.play('land', { track: 1 }); snd('play', 'land_thud', { pitch: 1.3 });
    const o = { a: 0 }, y0 = planeC.y, ride = { step() { m.sag(o.a); planeC.y = y0 + o.a * 0.9; planeC.rotation *= 0.85; } };
    tweens.add(ride);
    await tween(o, { a: 95 }, 200, ease.out);
    tweens.delete(ride);
    if (!api.reduced) { pieces('dew', planeC.x, SILK_Y + 20, 8, 0.12); pieces('fx-spark', planeC.x, SILK_Y + 20, 6, 0.1); }
    const back = { a: 95 }, spring = { step() { if (!m.destroyed) m.sag(back.a); } }; tweens.add(spring);
    tween(back, { a: 0 }, 700, t => 1 - Math.cos(t * Math.PI * 3.5) * Math.exp(-4.5 * t)).then(() => { tweens.delete(spring); if (!m.destroyed) tween(m, { alpha: 0 }, 600).then(() => m.destroy()); });
    const hq = scr(planeC.x, planeC.y), hi = textSprite('HIGHER!', 40); hi.x = hq.x; hi.y = hq.y - 90; hudC.addChild(hi); hi.scale.set(0.3);
    tween(hi.scale, { x: 1, y: 1 }, 260, ease.back); tween(hi, { y: hi.y - 80 }, 900, ease.out); wait(700).then(() => tween(hi, { alpha: 0 }, 300)).then(() => hi.destroy());
    planeC.y = y0 + 85;
  }
  // after the frog in the bonus: she shakes it off, and a strand is already under her
  async function diveRecover(dive) {
    if (lastFrog && !lastFrog.destroyed) { const fr = lastFrog; lastFrog = null; tween(fr, { y: fr.y + 120, alpha: 0 }, 400, ease.in).then(() => fr.destroy()); frogGone(); }
    const d = lastDazed; lastDazed = null;
    const x = d && !d.destroyed ? d.x : planeC.x;
    if (d && !d.destroyed) {
      if (d.vidSp) { await tween(d.vidSp, { alpha: 0 }, 160); standV.detach(); }
      burst('fx-seeds', d.x, d.y - 60, 0.6, 600); snd('play', 'seed_puff'); tween(d, { alpha: 0 }, 160).then(() => d.destroy());
    }
    planeC.x = x; planeC.y = SILK_Y - 120; planeC.rotation = 0; planeC.scale.set(0.4); planeC.visible = true; rig.play('fly', { loop: true });
    makeSilk(x, dive);
    await tween(planeC.scale, { x: 1, y: 1 }, 260, ease.back);
    await tween(planeC, { y: SILK_Y }, 260, ease.in);
    await silkCatch();
  }
  // the floor names at the left edge, where each floor is on the screen
  function floorHud() {
    if (!floorTags) {
      floorTags = new PIX.Container(); hudC.addChild(floorTags);
      for (const [f, name] of [[3, 'STARS'], [2, 'CLOUDS'], [1, 'MEADOW']]) {
        const c = new PIX.Container(); c.f = f;
        const n = spr('ftag-' + f, 0, 0.5); n.scale.set(0.5); c.addChild(n);
        const t = textSprite(name, 20); t.anchor.set(0, 0.5); t.x = 8; t.y = 70; c.addChild(t);
        floorTags.addChild(c);
      }
    }
    floorTags.visible = skyMode;
    if (!skyMode) return;
    floorTags.children.forEach(c => { const yy = scr(planeC.x, (FL_Y[c.f][0] + FL_Y[c.f][1]) / 2).y; c.x = 16; c.y = yy; c.alpha = yy > 60 && yy < viewH - padW - 60 ? 1 : 0; });
  }
  function setSky(on) {
    skyMode = on; const appEl = document.getElementById('lzApp'); if (appEl) appEl.classList.toggle('sb-bonus', on); [cloudsA, cloudsB, starsC].forEach(c => { c.visible = on; });
    if (!on) { camYT = 0; skyMode = false; bandLook(pullIx(mode)); if (silkC) silkC.removeChildren().forEach(c => c.destroy()); silkNow = null; }
    floorHud();
  }

  // position on the path, u in [0, pts.length - 1]
  function pathAt(pts, u) {
    const k = clamp(Math.floor(u), 0, pts.length - 2), t = u - k;
    const P = j => pts[clamp(j, 0, pts.length - 1)];
    return { x: catmull(P(k - 1).x, P(k).x, P(k + 1).x, P(k + 2).x, t), y: catmull(P(k - 1).y, P(k).y, P(k + 1).y, P(k + 2).y, t) };
  }

  // One clock for the whole flight. The old flight ran one tween per waypoint, and the first one eased out to a stop just
  // before the first item, then jumped to full speed (Lidor 27.11: "stutters and jumps a second before she hits something").
  let flight = null;
  function flightDriver(pts, v, pw = 0.69) {
    const total = pts.length - 1, N = 24, S = [0], U = [0];
    let prev = pathAt(pts, 0);
    for (let j = 1; j <= total * N; j++) { const u = j / N, p = pathAt(pts, u); S.push(S[S.length - 1] + Math.hypot(p.x - prev.x, p.y - prev.y)); U.push(u); prev = p; }
    const len = S[S.length - 1], end = pts[total];
    const uAt = d => { if (d >= len) return total; let lo = 0, hi = S.length - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= d) lo = m; else hi = m; } return U[lo] + (U[hi] - U[lo]) * (d - S[lo]) / Math.max(1e-6, S[hi] - S[lo]); };
    const dr = { d: 0, u: 0, t: 0, k: 1, v, waits: [], step(dt) {
      this.t += dt;
      const kick = 1 + (0.5 + 0.9 * pw) * Math.exp(-this.t / (200 + 160 * pw));   // the sling's kick fades into the glide; a longer stretch kicks harder
      this.d += v * this.k * kick * dt / spd();                       // TURBO speeds the clock like every tween
      this.u = uAt(this.d);
      if (this.d <= len) {
        const p = pathAt(pts, this.u), q = pathAt(pts, Math.min(total, this.u + 0.2));
        planeC.x = p.x; planeC.y = p.y;
        const r = clamp(Math.atan2(q.y - p.y, Math.max(1, q.x - p.x)), -0.6, 0.5);
        planeC.rotation = lerp(planeC.rotation, r * 0.55, Math.min(1, dt / 120));
      } else {                                                         // past the last point: she glides on, level
        planeC.x = end.x + (this.d - len); planeC.y = end.y + Math.sin(this.t / 300) * 6; planeC.rotation *= 0.94;
      }
      if (this.waits.length) this.waits = this.waits.filter(w => { if (this.u >= w.u) { w.res(); return false; } return true; });
    },
    reach(u) { return this.u >= u ? Promise.resolve() : new Promise(res => this.waits.push({ u, res })); },
    ease(k, ms) { return tween(this, { k }, ms, ease.inOut); } };
    return dr;
  }

  /* items waiting in the sky, placed on the path before the plane gets there */
  const ITEM = { coin: 'pollen', gem: 'dew', balloon: 'seed', gold: 'seed-gold' };
  function spawnItems(plan) {
    itemsC.removeChildren();
    const out = [];
    plan.pts.forEach((p, idx) => {
      for (const e of p.evs || []) {
        let list = [];
        if (e.type === 'item') {
          if (e.k === 'coin') for (let c = 0; c < e.n; c++) { const q = pathAt(plan.pts, idx - 0.35 + c * (0.7 / Math.max(1, e.n - 1))); const s = spr('pollen'); s.scale.set(0.6); s.x = q.x; s.y = q.y - 30 * Math.sin(Math.PI * c / Math.max(1, e.n - 1)); list.push(s); }
          else { const s = spr(ITEM[e.k]); s.scale.set(e.k === 'gold' ? 0.85 : 0.7); s.x = p.x; s.y = p.y - 8; if (e.k === 'gold') glint(s, 1.5); list.push(s); }
        } else if (e.type === 'star') { const s = spr('firefly'); s.scale.set(0.7); s.x = p.x; s.y = p.y - 6; glint(s, 1.2); list.push(s); }
        else if (e.type === 'ticket') { const s = spr('wing'); s.scale.set(0.72); s.x = p.x; s.y = p.y - 6; list.push(s); }
        else if (e.type === 'ring') { const s = spr('ring-' + e.x); s.scale.set((e.x === 5 ? 300 : e.x === 3 ? 250 : 210) / s.texture.height); s.x = p.x; s.y = p.y - 10; list.push(s); }
        else if (e.type === 'queen') {                     // the queen bee (HONEY HEIST): her clip when it is ready, else her picture
          let s;
          if (queenV && queenV.ready('queen-fly')) { const G = queenV.G; s = queenV.sp; s.anchor.set((G.box[0] + G.box[2]) / 2 / G.w, (G.box[1] + G.box[3]) / 2 / G.h); s.scale.set(230 / (G.box[2] - G.box[0])); s.alpha = 1; queenV.play('queen-fly', { loop: true }); }
          else { s = spr('queen'); s.scale.set(230 / s.texture.width); }
          s.x = p.x + 40; s.y = p.y - 50; list.push(s);
        }
        list.forEach(s => { s.ph = Math.random() * 6; s.by = s.y; itemsC.addChild(s); });
        if (list.length) out.push({ e, idx, list });
      }
      if (p.decoy) {
        const d = p.decoy, list = [];
        if (d.k === 'coin') for (let c = 0; c < 3; c++) { const s = spr('pollen'); s.scale.set(0.6); s.x = d.x - 50 + c * 50; s.y = d.y - 18 * Math.sin(Math.PI * c / 2); list.push(s); }
        else { const s = spr(ITEM[d.k]); s.scale.set(d.k === 'gold' ? 0.85 : 0.7); s.x = d.x; s.y = d.y; list.push(s); }
        list.forEach(s => { s.ph = Math.random() * 6; s.by = s.y; s.decoy = d.side; itemsC.addChild(s); });
        out.push({ e: { type: 'decoy' }, idx, list, decoy: d });
      }
    });
    return out;
  }

  // v6: what is worth a lot waits inside a slow, turning glint (the drawn star of the effects sheet, in gold)
  function glint(s, k) { if (api.reduced) return; const h = spr('fx-spark'); h.tint = 0xffd77a; h.alpha = 0.5; h.blendMode = 'add'; h.x = s.x; h.y = s.y; h.k = k; itemsC.addChild(h); s.halo = h; }
  const glintOff = s => { const h = s && s.halo; if (!h) return; s.halo = null; if (!h.destroyed) tween(h, { alpha: 0 }, 160).then(() => { if (!h.destroyed) h.destroy(); }); };
  // a near miss: the wake of her wings shoves the thing she did not get, it spins and drifts away behind her
  function decoyMiss(it) {
    snd('play', 'launch_whoosh', { pitch: 1.35, gain: 0.35 });
    if (it.decoy.k === 'gold' && !api.reduced) rig.play('flinch', { track: 1 });
    it.list.forEach((s, j) => { s.missed = true; s.wob = 1; tween(s, { wob: 0 }, 1100, ease.out); tween(s, { by: s.by + it.decoy.side * (60 + j * 12), x: s.x - 40 }, 900, ease.out); });
  }

  /* ---------- HUD: the dew-drop multiplier, the fireflies on the tail, the golden wings ---------- */
  let shownPot = 0;
  function hudPot(pot, pop = true) {
    shownPot = pot; potTarget = pot;
    hud.num.removeChildren().forEach(c => c.destroy({ children: true }));
    const x = (hudBase + pot) / 100, d = digits(fmt(x) + 'x', MAT(x), 74); fitW(d, 300); hud.num.addChild(d);
    if (pop && !api.reduced) { hud.num.scale.set(1.25); tween(hud.num.scale, { x: 1, y: 1 }, 260, ease.back); }
  }
  function hudTail(m) {
    hud.tail.removeChildren();
    if (m <= 1) return;
    const f = spr('firefly'); f.scale.set(0.34); f.x = -30; hud.tail.addChild(f);
    const d = digits('x' + m, 'gold', 40); d.pivot.x = 0; d.x = 10; hud.tail.addChild(d);
    if (!api.reduced) { hud.tail.scale.set(1.4); tween(hud.tail.scale, { x: 1, y: 1 }, 300, ease.back); }
  }
  function hudWings(n) {
    hud.wings.removeChildren();
    if (!n) return;
    for (let k = 0; k < 3; k++) { const w = spr('wing'); w.scale.set(0.24); w.x = (k - 1) * 44; w.alpha = k < n ? 1 : 0.25; hud.wings.addChild(w); }
  }

  /* ---------- effects (drawn shapes, standard 4.5) ---------- */
  // v6: the drawn bursts that play picture by picture (front/sprites.js): [sheet, width, lift]
  const SHEET = { 'fx-pollen': ['fx-pollen', 220, 0], 'fx-seeds': ['fx-pollen', 200, 0], 'fx-splash': ['fx-dew', 250, -34], 'fx-chips': ['fx-dust', 190, -6] };
  const fxPlay = (name, x, y, size, o) => (anim && anim.has(name) && !api.reduced ? anim.play(name, fxC, x, y, size, o) : null);
  const dustAt = (x, k = 1) => fxPlay('fx-dust', x, GROUND + 8, 230 * k, { ay: 0.93, grow: 0.5, alpha: 0.92, flip: Math.random() < 0.5 });
  const PIECE = { 'fx-pollen': ['pollen', 0.16], 'fx-seeds': ['seed', 0.18], 'fx-splash': ['dew', 0.14], 'fx-spark': ['fx-spark', 0.12], 'fx-chips': ['acorn', 0.1], 'fx-shred': ['seed', 0.14] };
  function pieces(name, x, y, n, k, up = 1) {
    for (let j = 0; j < n; j++) {
      const p = spr(name); p.scale.set(k * (0.6 + Math.random() * 0.8)); if (name === 'fx-spark') p.tint = 0xffe08a; p.x = x; p.y = y; p.rotation = Math.random() * 6.28; fxC.addChild(p);
      const a = Math.random() * Math.PI * 2, sp = 0.25 + Math.random() * 0.45, vx = Math.cos(a) * sp, vy = Math.sin(a) * sp - 0.35 * up, vr = (Math.random() - 0.5) * 0.02;
      let ux = vx, uy = vy;
      const t = { a: 0, step(dt) { if (p.destroyed) { tweens.delete(t); return; } this.a += dt; const dr = Math.pow(0.9965, dt); ux *= dr; uy *= dr; p.x += ux * dt; p.y += (uy + 0.0007 * this.a) * dt; p.rotation += vr * dt; p.alpha = Math.max(0, 1 - this.a / 900); if (this.a > 900) { tweens.delete(t); p.destroy(); } } };
      tweens.add(t);
    }
  }
  function burst(name, x, y, k = 0.5, ms = 520) {
    // review v2: an effect is many moving pieces, not one picture that grows. The picture is only a short flash at the core.
    if (PIECE[name] && !api.reduced) {
      pieces(PIECE[name][0], x, y, Math.round(9 + k * 16), PIECE[name][1]);
      if (name !== 'fx-spark') pieces('fx-spark', x, y, Math.round(4 + k * 6), 0.07, 1.4);
      // v6: no ring drawn in code (standard 4.5): the flash is a drawn burst, a sheet of pictures at 30 a second
      const sh = SHEET[name]; if (sh && fxPlay(sh[0], x, y + sh[2] * k, sh[1] * (0.55 + k), { grow: 0.3, rot: (Math.random() - 0.5) * 0.5 })) return;
    }
    const s = spr(name); s.x = x; s.y = y; s.scale.set(k * 0.45); s.rotation = (Math.random() - 0.5) * 0.6; fxC.addChild(s);
    const m = api.reduced ? ms : Math.min(ms, 260);
    tween(s.scale, { x: k * 0.85, y: k * 0.85 }, m, ease.out); tween(s, { alpha: 0, rotation: s.rotation * 2 }, m, ease.in).then(() => s.destroy());
  }
  function flyToHud(s, trail = true) {           // a picked item flies up to the dew drop (world -> screen), leaving a glittering trail
    if (!s || s.destroyed) return Promise.resolve();
    const q = scr(s.x, s.y), gx = q.x, gy = q.y;
    world.removeChild(s); itemsC.removeChild(s); hudC.addChild(s); s.x = gx; s.y = gy;
    s.scale.set(s.scale.x * zoom * zoomPunch);
    const k0 = s.scale.x;
    let tr = null;
    if (trail && !api.reduced) {
      tr = { a: 0, n: 0, step(dt) { this.a += dt; if (s.destroyed) return; while (this.n * 45 < this.a) { this.n++;
        const g = new PIX.Sprite(s.texture); g.anchor.copyFrom(s.anchor); g.x = s.x; g.y = s.y; g.scale.set(s.scale.x * 0.7); g.alpha = 0.55; g.blendMode = 'add'; hudC.addChildAt(g, 0);
        tween(g, { alpha: 0 }, 260).then(() => g.destroy()); tween(g.scale, { x: s.scale.x * 0.2, y: s.scale.x * 0.2 }, 260); } } };
      tweens.add(tr);
    }
    return tween(s.scale, { x: k0 * 1.3, y: k0 * 1.3 }, 120, ease.back)
      .then(() => { const o = { t: 0 }, x0 = s.x, y0 = s.y, fol = { step() { if (s.destroyed) return; s.x = lerp(x0, hud.num.x, o.t); s.y = lerp(y0, hud.num.y, o.t); } }; tweens.add(fol);
        return Promise.all([tween(o, { t: 1 }, 430, ease.inOut), tween(s.scale, { x: Math.min(k0 * 0.5, 46 / s.texture.height), y: Math.min(k0 * 0.5, 46 / s.texture.height) }, 430)]).then(() => tweens.delete(fol)); })
      .then(() => { if (tr) tweens.delete(tr); if (!s.destroyed) s.destroy(); });
  }

  /* ---------- collecting (Lidor 2026-11-27: 'the collecting should be far more impressive') ----------
   * Every pick: a bright ring and sparks where it was taken, its worth rises from the spot in the digit material of its size,
   * the pieces fly to the dew drop with a trail, and the drop swells and ticks up only when they land. Coins ring one by
   * one, each a little higher (the streak). A gold seed stops time for a breath: slow motion, a camera punch, a big ring. */
  let potTarget = 0;
  function ring(x, y, k, parent = fxC) {
    if (api.reduced) return;
    const r = spr('fx-spark'); r.blendMode = 'add'; r.tint = 0xffd77a; r.alpha = 0.85; r.x = x; r.y = y; r.scale.set(k * 0.15); parent.addChild(r);
    tween(r.scale, { x: k * 0.9, y: k * 0.9 }, 300, ease.out); tween(r, { alpha: 0, rotation: 0.9 }, 340, ease.in).then(() => r.destroy());
  }
  let popSlot = 0;
  function popValue(x, y, v, big, f = 1) {
    if (!(v > 0)) return;
    // v6 (review 2: "+0.10x" piled on the pot that rides over her): a number shows only for a big pick. It appears beside
    // the pot, never on it, holds for a breath, then flies into the pot and is gone when the pot ticks over.
    const q = scr(x, y), d = digits('+' + fmt(v) + 'x', MAT(v), big ? 96 : 60), slot = popSlot++ % 3;
    const side = q.x > viewW * 0.62 ? -1 : 1;
    d.x = clamp(q.x + side * 250, 150, viewW - 190); d.y = clamp(q.y - 150 - slot * 66, 130, viewH - padW - 90); hudC.addChild(d);
    if (f > 1) { const t = spr('ftag-' + f, 0, 0.5); t.scale.set(big ? 0.42 : 0.3); t.x = d.pivot.x * 2 + 8; t.y = 0; d.addChild(t); }
    d.scale.set(0.3); tween(d.scale, { x: 1, y: 1 }, 260, ease.back);
    wait(big ? 620 : 420).then(() => { if (d.destroyed) return; const x0 = d.x, y0 = d.y, o = { t: 0 }, fol = { step() { if (d.destroyed) return; d.x = lerp(x0, hud.num.x, o.t); d.y = lerp(y0, hud.num.y, o.t); d.scale.set(1 - 0.6 * o.t); d.alpha = 1 - 0.5 * o.t * o.t; } };
      tweens.add(fol); return tween(o, { t: 1 }, 340, ease.inOut).then(() => { tweens.delete(fol); if (!d.destroyed) d.destroy({ children: true }); if (!api.reduced) { hud.num.scale.set(1.18); tween(hud.num.scale, { x: 1, y: 1 }, 220, ease.back); } }); });
  }
  function dropArrive(big) {      // the dew drop takes the pick in: a swell, a glint, and the number ticks over
    if (shownPot !== potTarget) hudPot(potTarget);
    if (api.reduced) return;
    const b = hud.bubble; b.scale.set(0.85 * (big ? 1.28 : 1.12)); tween(b.scale, { x: 0.85, y: 0.85 }, big ? 420 : 260, ease.back);
    ring(b.x, b.y, big ? 0.7 : 0.35, hudC);
  }
  function punch(k, ms) {         // a short camera push toward the beetle and back
    if (api.reduced) return;
    const z = { k: 1 }, zt = { step() { zoomPunch = z.k; } }; tweens.add(zt);
    tween(z, { k }, ms * 0.35, ease.out).then(() => tween(z, { k: 1 }, ms * 0.65, ease.inOut)).then(() => { tweens.delete(zt); zoomPunch = 1; });
  }
  // the pollen pop: a drawn burst (clip) where she took something; one at a time, a new one takes over the last
  function pollenPop(x, y, k) { fxPlay('fx-pollen', x, y, 170 * k, { grow: 0.25, rot: (Math.random() - 0.5) * 0.6 }); }
  function collect(e, list, x, y, before) {
    const big = e.k === 'gold', v = (e.pot - before) / 100;
    list.forEach(glintOff);
    potTarget = e.pot;
    if (big) {
      snd('play', 'gold_chime'); shake(0.5);
      if (!api.reduced && rush <= 1) { rush = 0.18; setTimeout(() => { if (rush === 0.18) rush = 1; }, 260); }
      punch(1.07, 520); ring(x, y, 1.1); burst('fx-pollen', x, y, 0.9); pieces('fx-spark', x, y, 10, 0.16);
    } else if (e.k !== 'coin') {
      snd('pickup', e.k === 'gem' ? 'dew_plink' : 'seed_puff'); ring(x, y, 0.8); pollenPop(x, y, 0.9);
      burst(e.k === 'gem' ? 'fx-splash' : 'fx-seeds', x, y, 0.55);
    }
    if (big || v >= 0.5 || (e.f || 1) > 1) popValue(x, y, v, big || v >= 0.5, e.f || 1);
    if (big && fxV && fxV.ready('fx-dandelion') && list[0] && !list[0].destroyed) {
      const it = list[0], G = fxV.G, sp = fxV.sp, bw = G.box[2] - G.box[0];
      sp.anchor.set((G.box[0] + G.box[2]) / 2 / G.w, (G.box[1] + G.box[3]) / 2 / G.h); sp.scale.set(it.width * 1.05 / bw);
      sp.x = it.x; sp.y = it.y; sp.alpha = 1; sp.blendMode = 'normal'; fxC.addChild(sp);
      fxV.play('fx-dandelion', { rate: 1.25 }); it.visible = false; itemsC.removeChild(it);
      wait(420).then(() => dropArrive(true));
      wait(48 / 24 / 1.25 * 1000).then(() => { if (fxV.sp.parent === fxC) tween(fxV.sp, { alpha: 0 }, 200).then(() => fxV.detach()); });
      rig.play('grab', { track: 1 });
      return;
    }
    list.forEach((s, j) => setTimeout(() => {
      if (s.destroyed) return;
      if (e.k === 'coin') { snd('pickup', 'pollen_pop'); ring(s.x, s.y, 0.45); if (!api.reduced) pieces('pollen', s.x, s.y, 3, 0.12); if (j === 0) pollenPop(s.x, s.y, 0.7); }
      flyToHud(s).then(() => dropArrive(big && j === list.length - 1));
    }, j * 55 * spd()));
    rig.play('grab', { track: 1 });
  }
  function shake(power) {
    if (api.reduced) return;
    const t0 = performance.now();
    const t = { step() { const age = (performance.now() - t0) / 1000, a = 30 * power * Math.exp(-12 * age); rootC.x = Math.sin(age * 18 * 6.28) * a; if (age > 0.5) { rootC.x = 0; tweens.delete(t); } } };
    tweens.add(t);
  }

  // the running win, never above what the round will really win (a capped round stops at the cap, standard 10)
  function showWin(ctx, hundredths) { const u = ctx.units(hundredths); ctx.setWin(ctx.capped ? Math.min(u, ctx.winUnits) : u, true); }

  /* ---------- one throw ---------- */
  async function throwOnce(evs, ctx, bank, tail, dv = null) {
    const head = evs[0];
    // 1. pull back to the notch (an autoplay / PLAY-button round pulls by itself), then release
    const n = armed ? armed.notch : pullIx(ctx.mode) >= 0 ? pullIx(ctx.mode) : 1, ln = laneOf(ctx.mode);
    const ang = armed ? armed.ang : angFor(ln), pulledByHand = !!armed;
    const pw = clamp((armed && armed.L || NOTCH[n]) / NOTCH[2], 0.25, 1.06);   // how far the band was stretched (looks only)
    armed = null;
    const bounce = !!(dv && dv.dive > 0);
    if (!bounce) camTarget = 0;
    if (dv && dv.dive === 0) { bandK = 1.25; sling.bandB.tint = sling.bandF.tint = 0xffd66b; }   // the strong night band
    if (!bounce && !pulling && !pulledByHand) {
      rig.play('pull', { track: 1 }); snd('play', 'pull_stretch');
      const p = pullPoint(n, ang), o = { x: sling.rest.x, y: sling.rest.y, r: -0.12 };
      const f = { step() { placePlaneInSling(o, o.r); autoPull = clamp((Math.hypot(o.x - sling.rest.x, o.y - sling.rest.y) - 30) / (NOTCH[2] - 30), 0, 1); } }; tweens.add(f);
      await tween(o, { x: p.x, y: p.y, r: -ang * 0.5 }, 380, ease.inOut);
      tweens.delete(f); placePlaneInSling(p, -ang * 0.5);
    }
    if (!pulledByHand && !bounce) await wait(dv ? 380 : 120);
    if (dv && !bounce && !api.reduced) { pieces('fx-spark', planeC.x, planeC.y, 12, 0.12); shake(0.35); }
    const plan = dv ? divePlan(evs, dv) : flightPlan(evs, ang, n, pw, ln);
    const boltK = dv ? -1 : plan.pts.findIndex(p => (p.evs || []).some(e => e.type === 'bolt'));   // v4: the frog waits in the grass ahead
    const items = spawnItems(plan);
    autoPull = 0;
    rig.stop(1); rig.play('launch', { track: 1 }); rig.play('fly', { loop: true, mix: 0.2 });
    if (!bounce) snd('play', 'release_twang'); snd('play', 'launch_whoosh', { at: 0.05 }); if (!bounce) snd('resetStreak'); snd('scene', night ? 'night' : 'flight');
    if (!bounce) {
      // v6: the band whips forward past its rest and rattles until it settles (a spring that dies out in under a second),
      // the fork shakes with it, a puff of dust leaves the stump, and a gust runs ahead of her over the meadow
      const s0 = seatAt(planeC.x, planeC.y, planeC.rotation), rs = restSeat(), ax = rs.x - s0.x, ay = rs.y - s0.y, t0 = performance.now(), sp0 = Math.max(0.6, spd());
      const whip = { keep: true, step() {
        const t = (performance.now() - t0) / 1000 / sp0;
        if (t > 0.95 || api.reduced) { drawSling(rs); sling.back.skew.x = sling.front.skew.x = 0; tweens.delete(whip); return; }
        const k = Math.exp(-5.4 * t) * Math.cos(t * 43);            // about 7 swings a second
        drawSling({ x: s0.x + ax * (1 - k), y: s0.y + ay * (1 - k) });
        sling.back.skew.x = -k * 0.04 * pw; sling.front.skew.x = -k * 0.055 * pw; } };
      tweens.add(whip);
      if (!api.reduced) { dustAt(SX + 20, 1.1); pieces('seed', SX + 30, GROUND - 10, 5, 0.13, 1.7); punch(1.03, 360); shake(0.2 * pw); }
      if (meadow) meadow.blow(SX - 100, 0.12 + 0.07 * pw, 1500);
    }
    // 2. fly the waypoints: one continuous clock (flightDriver), events fire as she passes them
    let pot = 0, wings = 0;
    const segMs = (n === 0 ? 360 : n === 1 ? 330 : 300);   // the speed stays (Lidor 4.12: "not slower"); the way is longer (flightPlan)
    const total = plan.pts.length - 1;
    const byIdx = new Map(); items.forEach(it => { (byIdx.get(it.idx) || byIdx.set(it.idx, []).get(it.idx)).push(it); });
    const follow = flightDriver(plan.pts, SEG / segMs, dv ? 0.69 : pw); flight = follow;
    tweens.add(follow);
    for (let k = 1; k <= total; k++) {
      if (plan.pts[k] && plan.pts[k].dip && !api.reduced) { follow.ease(0.55, 420); rig.play('flinch', { track: 1 }); snd('play', 'wing_flutter', { pitch: 0.8 }); }
      if (boltK > 0 && k === Math.max(1, boltK - 4)) frogShow(plan.pts[boltK].x);
      // v4: the camera slows into a pollen ring
      if (plan.pts[k] && (plan.pts[k].evs || []).some(e => e.type === 'ring') && !api.reduced) { follow.ease(0.4, 380); snd('play', 'wing_flutter', { pitch: 1.3, gain: 0.4 }); }
      const swoop = plan.pts[k] && plan.pts[k].swoop && !api.reduced;
      if (swoop) { follow.ease(1.3, 320); snd('play', 'launch_whoosh', { pitch: 0.85, gain: 0.5 }); }   // she tucks in and drops on it
      await follow.reach(k);
      const wp = plan.pts[k];
      if (swoop) follow.ease(1, 700);
      if (wp.decoy) { const it = (byIdx.get(k) || []).find(x => x.decoy); if (it) decoyMiss(it); }
      const nx = plan.pts[k + 1];
      if (nx && nx.dodge && !api.reduced) dodgeBy(nx.dodge, Math.hypot(nx.x - wp.x, nx.y - wp.y) / follow.v);
      if (nx && (nx.up || nx.down)) floorSwoop(nx, follow);
      if (wp.dip) gust(wp, follow);
      for (const e of wp.evs || []) {
        if (e.type === 'item') {
          const it = (byIdx.get(k) || []).find(x => x.e === e);
          collect(e, it ? it.list : [], wp.x, wp.y, pot);
          pot = e.pot; showWin(ctx, (bank + pot), true);
        } else if (e.type === 'star') {
          tail.m = e.m; rig.play('grab', { track: 1 }); snd('play', 'firefly_twinkle', { pitch: 1 + Math.min(4, Math.log2(e.m)) * 0.06 });
          const it = (byIdx.get(k) || []).find(x => x.e === e); if (it) it.list.forEach(s => { glintOff(s); itemsC.removeChild(s); });
          burst('fx-spark', wp.x, wp.y, 0.6);
          hudTail(tail.m); setTailFlies(tail.m);
        } else if (e.type === 'ticket') {
          wings = e.n || wings + 1; snd('play', 'wing_flutter', { pitch: 1 + (wings - 1) * 0.12 });
          const it = (byIdx.get(k) || []).find(x => x.e === e); if (it) it.list.forEach(s => flyToHud(s));
          burst('fx-spark', wp.x, wp.y, 0.5); hudWings(Math.min(3, wings));
        } else if (e.type === 'queen') {
          follow.ease(0.45, 300);
          await queenCatch((byIdx.get(k) || []).find(x => x.e === e), wp);
        } else if (e.type === 'tear') {
          snd('play', 'sparrows');
          follow.ease(0.45, 300);
          await sparrows(wp);
          follow.ease(1, 500);
          rig.play('flinch', { track: 1 }); snd('play', 'tear_rip');
          burst('fx-shred', planeC.x, planeC.y, 0.6, 700); shake(0.85);
          if (e.lost > 0) dropPollen(Math.min(8, 2 + Math.round(e.lost / 20)));
          pot = e.pot; hudPot(pot); showWin(ctx, (bank + pot), true);
        } else if (e.type === 'wasp') {
          follow.ease(0.35, 300);
          await waspSnatch(wp, e);
          follow.ease(1, 600);
          pot = e.pot; hudPot(pot); showWin(ctx, (bank + pot), true);
        } else if (e.type === 'rain') {
          await rainHit(wp, e);
          pot = e.pot; hudPot(pot); showWin(ctx, (bank + pot), true);
        } else if (e.type === 'ring') {
          await ringPass((byIdx.get(k) || []).find(x => x.e === e), wp, e);
          pot = e.pot; showWin(ctx, (bank + pot), true);
        } else if (e.type === 'bolt') {
          follow.ease(0.6, 300);                                     // slower, never stopped (Lidor hates a halt in the air)
          if (!api.reduced) { const z = { k: 1 }; const zt = { step() { zoomPunch = z.k; } }; tweens.add(zt);
            const hurried = rush > 1; if (!hurried) rush = 0.35;           // a player who tapped to hurry keeps the hurry
            snd('play', 'frog_croak', { pitch: 0.8 }); await tween(z, { k: 1.08 }, 260, ease.out); if (!hurried) rush = 1; await wait(260);
            tween(z, { k: 1 }, 400).then(() => { tweens.delete(zt); zoomPunch = 1; }); }
          if (dv && !dv.last) await frogSnatch(pot);               // the bonus goes on: the frog takes the dive's pollen, not her
          else await frogCatch(wp);
          pot = 0; hudPot(0, false); showWin(ctx, (bank), true);
          return { res: 'crash', win: 0 };
        }
      }
      if (plan.end.i === wp.i && plan.end.res === 'honey') { follow.ease(1.4, 600); await wait(1100); tweens.delete(follow); flight = null; return { res: 'honey', win: pot }; }
      if (plan.end.i === wp.i && plan.end.res === 'night') { follow.ease(0.3, 500); await wingsMoment(); tweens.delete(follow); flight = null; return { res: 'night', win: pot }; }
      if (plan.end.i === wp.i && plan.end.res === 'max') {
        tweens.delete(follow); flight = null;
        const o = { x: planeC.x, y: planeC.y }, g = { step() { planeC.x = o.x; planeC.y = o.y; planeC.rotation *= 0.92; } }; tweens.add(g);
        const dist = Math.hypot(420, landY() - planeC.y);
        await tween(o, { x: planeC.x + 420, y: landY() }, Math.max(500, 3 * dist / follow.v), ease.out); tweens.delete(g);
        rig.play('land', { track: 1 }); shake(0.3); snd('play', 'land_thud'); burst('fx-seeds', planeC.x, GROUND - 20, 0.5);
        rig.play('rest', { loop: true, mix: 0.3 });
        return { res: 'max', win: pot };
      }
    }
    tweens.delete(follow); flight = null;
    if (dv && !dv.last) return { res: 'land', win: pot };   // not a landing: her swing runs out and the gust takes her (windLift)
    // 3. touch down and slide; acorns crack
    rig.play('land', { track: 1 }); shake(0.3); snd('play', 'land_thud'); snd('play', 'slide_grass', { at: 0.08 });
    burst('fx-seeds', planeC.x, GROUND - 20, 0.5); dustAt(planeC.x + 30, 1.15); let dustX = planeC.x;
    const crates = evs.filter(e => e.type === 'crate');
    const acorns = crates.map((c, j) => { const s = spr('acorn'); s.scale.set(0.5); s.x = planeC.x + 170 + j * 130; s.y = GROUND - 22; s.anchor.set(0.5, 1); itemsC.addChild(s); return s; });
    const slide = { x: planeC.x };
    const stopX = planeC.x + 170 + Math.max(0, crates.length) * 130 + 40;
    let ci = 0;
    const sl = tween(slide, { x: stopX }, Math.max(450, 3 * (stopX - slide.x) / follow.v), ease.out);   // ease.out starts at her speed
    const slideF = { step() { planeC.x = slide.x; planeC.y = landY(); planeC.rotation *= 0.9;
      if (planeC.x - dustX > 105) { dustX = planeC.x; dustAt(planeC.x - 30, 0.7); }
      while (ci < crates.length && planeC.x >= acorns[ci].x - 30) { const c = crates[ci], s = acorns[ci]; burst('fx-chips', s.x, s.y - 30, 0.45); snd('play', 'acorn_crack'); s.destroy(); pot = c.pot; hudPot(pot); showWin(ctx, (bank + pot), true); ci++; } } };
    tweens.add(slideF);
    await sl; tweens.delete(slideF);
    while (ci < crates.length) { pot = crates[ci].pot; acorns[ci].destroy(); ci++; hudPot(pot); showWin(ctx, (bank + pot), true); }
    rig.play('rest', { loop: true, mix: 0.3 });
    return { res: 'land', win: pot };
  }

  // night: the wind takes her to another floor. Up: a gust from below, seeds whirl past, she speeds up. Down: she tucks in
  // and dives. The tag of the floor she is going to lights up at the left edge.
  function floorSwoop(p, follow) {
    if (p.up) { snd('play', 'launch_whoosh', { pitch: 1.15, gain: 0.6 }); windFx(planeC.x + 120, planeC.y + 200); rig.play('grab', { track: 1 }); follow.ease(1.3, 260).then(() => follow.ease(1, 700)); }
    else { snd('play', 'wing_flutter', { pitch: 0.85 }); rig.play('flinch', { track: 1 }); follow.ease(1.4, 300).then(() => follow.ease(1, 600)); }
    const c = floorTags && floorTags.children.find(t => t.f === p.f);
    if (c && !api.reduced) { c.scale.set(1.35); tween(c.scale, { x: 1, y: 1 }, 520, ease.back); }
  }
  // something cuts across her way and she slips past it (looks only). It crosses the line she was flying on at the
  // moment she reaches the point where she swerved away from it: ms is how long she needs to get there.
  function dodgeBy(d, ms) {
    if (d.kind === 'sparrow') {
      const r = sparrowRig(), sp = r.view, vx = 1.05;                  // a sparrow darts across from the right, at her height
      sp.scale.set(0.55); sp.x = d.x + vx * ms; sp.y = d.y + d.side * -10; sp.rotation = 0; if (d.night) sp.tint = 0x8090c8; fxC.addChild(sp);
      const flap = { step(dt) { if (sp.destroyed) { tweens.delete(flap); return; } r.update(dt / 1000); } }; tweens.add(flap);
      wait(Math.max(0, ms * 0.55 - 260)).then(() => { snd('play', 'wing_flutter', { pitch: 1.5, gain: 0.5 }); rig.play(d.side < 0 ? 'duck' : 'flinch', { track: 1 }); });
      tween(sp, { x: d.x }, ms, t => t).then(() => tween(sp, { x: d.x - 900, y: sp.y - 120 }, 900, t => t))
        .then(() => { tweens.delete(flap); sp.destroy({ children: true }); });
    } else {
      const a = spr('acorn'); a.scale.set(0.42); a.x = d.x + 20; a.y = d.y - 520; fxC.addChild(a);   // off a twig above her
      tween(a, { rotation: 2.2 }, ms + 600, t => t);
      wait(ms * 0.5).then(() => { snd('play', 'launch_whoosh', { pitch: 1.7, gain: 0.3 }); rig.play('flinch', { track: 1 }); });
      tween(a, { y: d.y }, ms, ease.in).then(() => tween(a, { y: d.y + 700, alpha: 0.6 }, 600, t => t)).then(() => a.destroy());
    }
  }

  // the bottom of a night dive: the swing runs out, she slows and sinks with her wings trembling, then a strong warm gust
  // from below catches the glider and throws her up into the next dive (divePlan climbs from where she is)
  async function windLift() {
    if (flight) { tweens.delete(flight); flight = null; }
    rig.play('flinch', { track: 1 }); snd('play', 'wing_flutter', { pitch: 0.75 });
    await tween(planeC, { x: planeC.x + 70, y: planeC.y + 45, rotation: 0.2 }, 480, ease.out);
    await tween(planeC, { x: planeC.x + 20, y: planeC.y + 12, rotation: 0.12 }, 220, ease.inOut);
    snd('play', 'launch_whoosh', { pitch: 1.1 }); shake(0.35);
    windFx(planeC.x, planeC.y + 160);
    rig.play('grab', { track: 1 });
    const hq = scr(planeC.x, planeC.y), hi = textSprite('HIGHER!', 40); hi.x = hq.x; hi.y = hq.y - 90; hudC.addChild(hi); hi.scale.set(0.3);
    tween(hi.scale, { x: 1, y: 1 }, 260, ease.back); tween(hi, { y: hi.y - 80 }, 900, ease.out); wait(700).then(() => tween(hi, { alpha: 0 }, 300)).then(() => hi.destroy());
    await tween(planeC, { y: planeC.y - 70, rotation: -0.28 }, 240, ease.in);
  }
  // wind from below: seeds and pollen whirl up past her, and bright streaks rush upward
  function windFx(x, y) {
    if (api.reduced) return;
    for (let j = 0; j < 18; j++) {
      const sd = spr(j % 3 ? 'seed' : 'pollen'); sd.scale.set(0.18 + Math.random() * 0.14); sd.x = x - 160 + Math.random() * 320; sd.y = y + Math.random() * 80; fxC.addChild(sd);
      const vx = 0.1 + Math.random() * 0.3, vy = -(1.1 + Math.random() * 0.8), r = (Math.random() - 0.5) * 0.02;
      const t = { a: 0, step(dt) { if (sd.destroyed) { tweens.delete(t); return; } this.a += dt; sd.x += vx * dt; sd.y += vy * dt * Math.max(0.2, 1 - this.a / 1400); sd.rotation += r * dt; sd.alpha = Math.max(0, 1 - this.a / 1300); if (this.a > 1300) { tweens.delete(t); sd.destroy(); } } };
      tweens.add(t);
    }
    for (let j = 0; j < 7; j++) { const w = spr('fx-spark'); w.blendMode = 'add'; w.tint = 0xfff0c0; w.alpha = 0.55; w.scale.set(0.55, 0.05); w.rotation = -1.35; w.x = x - 90 + j * 30; w.y = y - j * 20; fxC.addChild(w);
      tween(w, { y: w.y - 380, alpha: 0 }, 650, ease.out).then(() => w.destroy()); }
  }
  // the frog in a night dive that is not the last: it pops up out of the grass, she sees it and pulls up out of reach, and
  // its tongue snatches the pollen that spills from her pack (the dive's total, as the book says). Then it sinks back.
  async function frogSnatch(pot) {
    if (flight) { tweens.delete(flight); flight = null; }
    const clip = !!(frogV && frogV.ready('frog-tongue'));
    const K = 0.95, img = tex['frog-new'] || tex['frog-sit'];
    const G = clip ? frogV.G : { w: img.width, h: img.height, feet: [img.width * 0.5, img.height], box: [0, 0, img.width, img.height] };
    const sp = clip ? frogV.sp : new PIX.Sprite(img);
    const hFig = tex['frog-sit'].height * K * 0.95, k = hFig / (G.feet[1] - G.box[1]), fy = GROUND + 58;
    // the spill: pollen balls fall out of her pack a little ahead of her
    const n = clamp(3 + Math.round(pot / 25), 4, 10), bx = planeC.x + 120, by = planeC.y + 70, bits = [];
    let tipMax = null, fx = bx + 40;
    if (clip) { const TC = VID.clips['frog-tongue']; let bi = -1; TC.tip.forEach((t, i) => { if (t && (bi < 0 || t[0] > TC.tip[bi][0])) bi = i; }); tipMax = { i: bi, x: TC.tip[bi][0], y: TC.tip[bi][1] };
      fx = bx + 30 - (tipMax.x - G.feet[0]) * k; }
    sp.anchor.set(G.feet[0] / G.w, G.feet[1] / G.h); sp.scale.set(k, k); sp.x = fx; sp.y = fy + 70; sp.alpha = 0; fxC.addChild(sp);
    snd('play', 'frog_croak');
    rig.play('flinch', { track: 1 }); shake(0.4);
    const dodge = tween(planeC, { x: planeC.x + 200, y: planeC.y - 190, rotation: -0.32 }, 620, ease.out);   // she pulls up out of reach
    for (let j = 0; j < n; j++) { const b = spr('pollen'); b.scale.set(0.26 + Math.random() * 0.1); b.x = planeC.x + (Math.random() - 0.5) * 40; b.y = planeC.y + 10; fxC.addChild(b); bits.push(b);
      b.ox = (Math.random() - 0.5) * 50; b.oy = (Math.random() - 0.5) * 30; tween(b, { x: bx + b.ox, y: by + b.oy }, 320, ease.out); }
    if (clip) {
      frogV.play('frog-tongue', { rate: 1 });
      await tween(sp, { y: fy, alpha: 1 }, 160, ease.back);
      const TC = VID.clips['frog-tongue'], V = VIDS['frog-tongue'];
      const tipW = t => world.toLocal(sp.toGlobal({ x: t[0] - G.feet[0], y: t[1] - G.feet[1] }));
      const goal = tipW([tipMax.x, tipMax.y]), lead = Math.max(220, (tipMax.i / 24) * 1000 - 260);
      bits.forEach(b => tween(b, { x: goal.x + b.ox * 0.4, y: goal.y + b.oy * 0.4 }, lead, ease.inOut));
      snd('play', 'frog_gulp');
      let stuck = false;
      for (let f = 0; f < 200; f++) {
        await wait(16);
        const i = Math.floor((V ? V.currentTime : 0) * (TC.fps || 24)), t = TC.tip[Math.min(i, TC.tip.length - 1)];
        if (!stuck && i >= tipMax.i - 1) { stuck = true; bits.forEach(b => tweens.forEach(tw => { if (tw.o === b) tweens.delete(tw); })); }
        if (stuck) {
          if (!t || i > tipMax.i + 40) break;
          const q = tipW(t), sc = Math.max(0.1, 1 - clamp((tipMax.x - t[0]) / Math.max(1, tipMax.x - G.box[2]), 0, 1));
          bits.forEach(b => { b.x = q.x + b.ox * 0.4 * sc; b.y = q.y + b.oy * 0.4 * sc; b.alpha = sc; });
        }
      }
    } else {
      squash(sp, k, 1.12, 0.88, 220, ease.inOut);
      await tween(sp, { y: fy, alpha: 1 }, 180, ease.back);
      const mouth = { x: fx + hFig * 0.22, y: fy - hFig * 0.78 };
      snd('play', 'frog_gulp');
      await Promise.all(bits.map((b, j) => wait(j * 30).then(() => tween(b, { x: mouth.x, y: mouth.y, alpha: 0.2 }, 260, ease.in))));
      await squash(sp, k, 1.15, 0.85, 120); await squash(sp, k, 1, 1, 200, ease.back);
    }
    bits.forEach(b => b.destroy());
    const hq = scr(fx, fy - hFig), sn = textSprite('SNATCHED!', 38); sn.x = hq.x; sn.y = hq.y - 20; hudC.addChild(sn); sn.scale.set(0.3);
    tween(sn.scale, { x: 1, y: 1 }, 240, ease.back); wait(800).then(() => tween(sn, { alpha: 0 }, 300)).then(() => sn.destroy());
    await dodge;
    await wait(250);
    if (clip) frogGone(); else tween(sp, { y: sp.y + 120, alpha: 0 }, 400, ease.in).then(() => sp.destroy());
  }

  // the gust that saves her just over the flowers: seeds whirl up from the grass, streaks of wind, she shoots up and cheers
  function gust(wp, follow) {
    snd('play', 'launch_whoosh', { pitch: 1.25 }); shake(0.25);
    follow.ease(1.45, 220).then(() => follow.ease(1, 700));
    if (!api.reduced) {
      for (let j = 0; j < 14; j++) {
        const sd = spr(j % 3 ? 'seed' : 'pollen'); sd.scale.set(0.18 + Math.random() * 0.14); sd.x = wp.x - 120 + Math.random() * 240; sd.y = GROUND - 40; fxC.addChild(sd);
        const vx = 0.15 + Math.random() * 0.35, vy = -(0.9 + Math.random() * 0.7), r = (Math.random() - 0.5) * 0.02;
        const t = { a: 0, step(dt) { if (sd.destroyed) { tweens.delete(t); return; } this.a += dt; sd.x += vx * dt; sd.y += vy * dt * Math.max(0.2, 1 - this.a / 1400); sd.rotation += r * dt; sd.alpha = Math.max(0, 1 - this.a / 1300); if (this.a > 1300) { tweens.delete(t); sd.destroy(); } } };
        tweens.add(t);
      }
      for (let j = 0; j < 5; j++) { const w = spr('fx-spark'); w.blendMode = 'add'; w.tint = 0xfff0c0; w.alpha = 0.5; w.scale.set(0.5, 0.05); w.rotation = -1.2; w.x = wp.x - 60 + j * 30; w.y = GROUND - 60 - j * 25; fxC.addChild(w);
        tween(w, { y: w.y - 260, alpha: 0 }, 600, ease.out).then(() => w.destroy()); }
    }
    setTimeout(() => rig.play('grab', { track: 1 }), 250);
  }

  /* ---------- v4: the frog in the grass, the wasp, the rain and the pollen rings ---------- */
  // the frog rises out of the grass ahead of her a few stretches before it strikes, and sits there breathing (frog-idle)
  function frogShow(xPlane) {
    if (!(frogV && frogV.ready('frog-idle') && frogV.ready('frog-tongue')) || api.reduced) return;
    const G = frogV.G, TC = VID.clips['frog-tongue'], sp = frogV.sp;
    let bi = -1; TC.tip.forEach((t, i) => { if (t && (bi < 0 || t[0] > TC.tip[bi][0])) bi = i; });
    const k = tex['frog-sit'].height * 0.95 * 0.95 / (G.feet[1] - G.box[1]), fy = GROUND + 58, fx = xPlane + 140 - (TC.tip[bi][0] - G.feet[0]) * k;
    sp.anchor.set(G.feet[0] / G.w, G.feet[1] / G.h); sp.scale.set(k, k); sp.x = fx; sp.y = fy + 90; sp.alpha = 0; fxC.addChild(sp);
    frogV.play('frog-idle', { loop: true });
    tween(sp, { y: fy, alpha: 1 }, 700, ease.out);
    snd('play', 'frog_croak', { pitch: 0.75, gain: 0.45 });
    frogWait = { fx };
  }
  // a loss rises from her in red: what the wasp or the rain took
  function lossPop(x, y, v) {
    if (!(v > 0)) return;
    const q = scr(x, y), d = textSprite('-' + fmt(v) + 'x', 54); d.tint = 0xff9c8c; d.x = clamp(q.x + 150, 130, viewW - 170); d.y = clamp(q.y + 70, 200, viewH * 0.74); hudC.addChild(d);   // under and ahead of her: the pot rides above her head
    d.scale.set(0.4); tween(d.scale, { x: 1, y: 1 }, 240, ease.back); tween(d, { y: d.y + 60 }, 1100, ease.in);
    wait(750).then(() => tween(d, { alpha: 0 }, 300)).then(() => d.destroy());
  }
  // a wasp on LZ Rig (like the sparrow): one drawing, the wings flutter in a fast wave at the top of it
  function waspRig() {
    const [w, h] = window.SB_SIZE['wasp'];
    const data = { lzrig: 1, name: 'wasp', size: [w, h], origin: [0.5, 0.5], images: { s: 'wasp' }, bones: [{ name: 'root' }],
      slots: [{ name: 's', bone: 'root', attachment: 's' }],
      attachments: { s: { type: 'skin', image: 's', root: 'root', grid: 14, weights: [], deform: { buzz: { type: 'wave', freq: 0, speed: 0, power: 2.2, yAmp: 1, yFreq: 0.05, ySpeed: 60 } } } },
      animations: { fly: { duration: 0.5, loop: true, deform: { buzz: [[0, 18]] }, bones: { root: { translate: [[0, 0, 0, 'inOutSine'], [0.12, 0, -5, 'inOutSine'], [0.25, 0, 0]] } } } } };
    const r = new window.LZRig(PIX, data, { s: tex.wasp }, { seed: Math.floor(Math.random() * 1000) });
    r.play('fly', { loop: true }); return r;
  }
  // "oh no" (v4): a wasp thief dives in from ahead and above, snatches a third of the pollen off the glider and makes off with it
  async function waspSnatch(wp, e) {
    // v5: the wasp clip (hover, dive, grab, laugh) when it is loaded; before that the drawing with its wings on LZ Rig.
    // Lidor 2026-12-07 "more dominant": it is big, it comes in and hangs in front of her first (the threat), then dives,
    // the hit is felt (camera push, shake), and it flies off laughing with the loot where it can be seen
    const useV = !!(waspV && waspV.ready('wasp-snatch')) && !api.reduced, c = new PIX.Container();
    let r = null, w;
    if (useV) {
      const G = waspV.G; w = waspV.sp; w.anchor.set((G.box[0] + G.box[2]) / 2 / G.w, (G.box[1] + G.box[3]) / 2 / G.h);
      w.scale.set(420 / (G.box[2] - G.box[0])); w.alpha = 1; c.addChild(w); waspV.play('wasp-snatch', { at: 0, rate: 1 });   // 0-1.4 s it hovers, 1.4-2 dives, 2-3.3 grabs and laughs
    } else { r = waspRig(); w = r.view; c.addChild(w); w.scale.set(0.62); }
    c.x = planeC.x + 900; c.y = planeC.y - 560; fxC.addChild(c);
    const buzz = { step(dt) { if (!r || w.destroyed) { tweens.delete(buzz); return; } r.update(dt / 1000); } }; if (r) tweens.add(buzz);
    snd('play', 'wing_flutter', { pitch: 1.5, gain: 0.95 });
    // 1. in, and it hangs just ahead of her and above, keeping pace with her (she flinches)
    const o = { k: 0 }, x0 = c.x, y0 = c.y, HX = 300, HY = -230;
    const come = { step() { c.x = lerp(x0, planeC.x + HX, o.k); c.y = lerp(y0, planeC.y + HY, o.k) + Math.sin(performance.now() / 140) * 8 * o.k; c.rotation = -0.2 * (1 - o.k); } };
    tweens.add(come);
    await tween(o, { k: 1 }, api.reduced ? 300 : 650, ease.out);
    rig.play('flinch', { track: 1 }); snd('play', 'wing_flutter', { pitch: 1.3, gain: 0.8 });
    if (!api.reduced) await wait(useV ? 650 : 450);
    tweens.delete(come);
    // 2. the dive (the clip's own dive plays now)
    if (useV) waspV.play('wasp-snatch', { at: 1.35, rate: 1.2 });
    const d = { k: 0 }, x1 = c.x, y1 = c.y;
    const dive = { step() { c.x = lerp(x1 - planeC.x, 90, d.k) + planeC.x; c.y = lerp(y1 - planeC.y, -70, d.k) + planeC.y; c.rotation = -0.18 * Math.sin(d.k * Math.PI); } };
    tweens.add(dive);
    await tween(d, { k: 1 }, api.reduced ? 200 : 420, ease.in);
    tweens.delete(dive);
    // 3. the hit
    rig.play('flinch', { track: 1 }); snd('play', 'tear_rip', { pitch: 1.2, gain: 0.95 }); shake(0.9);
    if (!api.reduced) { punch(1.12, 650); burst('fx-shred', planeC.x + 40, planeC.y - 40, 0.7, 500); }
    if (e.lost > 0) {
      lossPop(planeC.x, planeC.y, e.lost / 100); dropPollen(Math.min(6, 2 + Math.round(e.lost / 40)));
      const b = spr('wpollen'); b.scale.set(0.8 + Math.min(0.6, e.lost / 300)); b.x = -30; b.y = 150; c.addChild(b);   // the loot, in its legs
    }
    snd('play', 'wing_flutter', { pitch: 2.1, gain: 0.7 });
    // 4. off with it, laughing (the clip's laugh), up and back past her, slow enough to be seen
    const x2 = c.x - planeC.x, y2 = c.y - planeC.y, a = { k: 0 };
    const away = { step() { c.x = planeC.x + x2 - 1100 * a.k; c.y = planeC.y + y2 - 380 * a.k - 300 * a.k * a.k; c.rotation = -0.12; } };
    tweens.add(away);
    tween(a, { k: 1 }, api.reduced ? 600 : 1500, ease.in).then(() => { tweens.delete(away); tweens.delete(buzz); if (useV) { waspV.detach(); c.destroy({ children: true }); } else { r.destroy(); c.destroy({ children: true }); } });
    await wait(api.reduced ? 150 : 420);
  }
  // "oh no" (v4): a big raindrop falls on her and washes off the last thing she picked up
  async function rainHit(wp, e) {
    const d = spr('dew'); d.tint = 0xbfe0ff; d.scale.set(0.9); d.x = planeC.x + 260; d.y = planeC.y - 760; fxC.addChild(d);
    snd('play', 'dew_plink', { pitch: 0.55, gain: 0.6 });
    const o = { k: 0 }, x0 = d.x, y0 = d.y, fall = { step() { d.x = lerp(x0, planeC.x + 20, o.k); d.y = lerp(y0, planeC.y - 40, o.k); d.scale.set(0.9, 0.9 + 0.35 * o.k); } };
    tweens.add(fall); await tween(o, { k: 1 }, 460, ease.in); tweens.delete(fall); d.destroy();
    burst('fx-splash', planeC.x, planeC.y - 30, 0.9, 600); pieces('dew', planeC.x, planeC.y - 20, 10, 0.12);
    rig.play('flinch', { track: 1 }); shake(0.45); snd('play', 'dew_plink', { pitch: 0.4 });
    if (e.lost > 0) { lossPop(planeC.x, planeC.y, e.lost / 100); dropPollen(Math.min(6, 2 + Math.round(e.lost / 30))); }
    await wait(120);
  }
  // a pollen ring (v4): she flies through it in slow motion and the whole pot is multiplied (x2, x3, x5)
  async function ringPass(it, wp, e) {
    const s = it && it.list[0];
    snd('play', 'gold_chime', { pitch: e.x === 5 ? 1.25 : e.x === 3 ? 1.1 : 0.95 });
    if (s && !s.destroyed) { s.by = undefined; tween(s.scale, { x: s.scale.x * 1.7, y: s.scale.y * 1.7 }, 460, ease.out); tween(s, { alpha: 0 }, 460, ease.in).then(() => s.destroy()); }
    ring(wp.x, wp.y, 1.5); if (!api.reduced) pieces('fx-spark', wp.x, wp.y, 16, 0.16); burst('fx-pollen', wp.x, wp.y, 0.8, 700);
    punch(1.08 + e.x * 0.012, 700); shake(0.2 + e.x * 0.06);
    rig.play('grab', { track: 1 });
    // the multiplier rises out of the ring and drops into the pot
    const q = scr(wp.x, wp.y), d = digits('x' + e.x, e.x >= 5 ? 'gold' : 'amber', 120); d.x = clamp(q.x, 130, viewW - 170); d.y = Math.max(230, q.y - 30); hudC.addChild(d);
    d.scale.set(0.3); await tween(d.scale, { x: 1.2, y: 1.2 }, 280, ease.back); await wait(160);
    const o = { t: 0 }, x0 = d.x, y0 = d.y, fol = { step() { d.x = lerp(x0, hud.num.x, o.t); d.y = lerp(y0, hud.num.y, o.t); } }; tweens.add(fol);
    await Promise.all([tween(o, { t: 1 }, 360, ease.inOut), tween(d.scale, { x: 0.45, y: 0.45 }, 360)]); tweens.delete(fol); d.destroy({ children: true });
    potTarget = e.pot; hudPot(e.pot); dropArrive(true); ring(hud.num.x, hud.num.y, 0.9, hudC);
    if (e.pot > 0) snd('play', 'tier_hit_1', { gain: 0.5, pitch: 1 + e.x * 0.04 });
    if (flight) flight.ease(1, 700);
  }

  // the fireflies on the tail: one for every doubling, up to 5 drawn
  const tailFlies = [];
  function setTailFlies(m) {
    const n = Math.min(5, Math.round(Math.log2(m)));
    while (tailFlies.length < n) { const f = spr('firefly'); f.scale.set(0.5); f.ph = Math.random() * 6; planeC.addChildAt(f, 0); tailFlies.push(f); }
    while (tailFlies.length > n) tailFlies.pop().destroy();
  }
  function dropPollen(n) {
    for (let j = 0; j < n; j++) {
      const s = spr('pollen'); s.scale.set(0.3); s.x = planeC.x + (Math.random() - 0.5) * 80; s.y = planeC.y; fxC.addChild(s);
      tween(s, { y: GROUND - 10, x: s.x - 40 - Math.random() * 120 }, 700 + Math.random() * 300, ease.in).then(() => tween(s, { alpha: 0 }, 300)).then(() => s.destroy());
    }
  }
  // a sparrow on LZ Rig: one drawing, a wave runs through it (strongest at the wing tips, the top of the drawing) at every frame
  function sparrowRig() {
    const [w, h] = window.SB_SIZE['sparrow-2'];
    const data = { lzrig: 1, name: 'sparrow', size: [w, h], origin: [0.5, 0.5], images: { s: 'sparrow-2' }, bones: [{ name: 'root' }],
      slots: [{ name: 's', bone: 'root', attachment: 's' }],
      attachments: { s: { type: 'skin', image: 's', root: 'root', grid: 14, weights: [], deform: { flap: { type: 'wave', freq: 0, speed: 0, power: 1.6, yAmp: 1, yFreq: 0.028, ySpeed: 24 } } } },
      animations: { fly: { duration: 1, loop: true, deform: { flap: [[0, 30]] }, bones: { root: { translate: [[0, 0, 0, 'inOutSine'], [0.13, 0, -6, 'inOutSine'], [0.26, 0, 0]] } } } } };
    const r = new window.LZRig(PIX, data, { s: tex['sparrow-2'] }, { seed: Math.floor(Math.random() * 1000) });
    r.play('fly', { loop: true, start: Math.random() }); return r;
  }
  async function sparrows(wp) {
    const flock = [];
    for (let j = 0; j < 4; j++) {
      const b = anim && anim.has('sparrow') ? anim.loop('sparrow', { phase: true }) : null; let s;
      if (b) { s = b.sp; s.scale.set(0.58); s.tick = b.tick; } else { const r = sparrowRig(); s = r.view; s.scale.set(0.6); s.rig = r; }
      s.x = cam + viewW + 80 + j * 60; s.y = wp.y - 260 - j * 40; fxC.addChild(s); flock.push(s);
    }
    const flap = { step(dt) { flock.forEach(s => { if (s.destroyed) return; if (s.tick) s.tick(fast ? 2 : 1); else s.rig.update(dt / 1000); }); } };
    tweens.add(flap);
    flock.forEach((s, j) => { const dx = planeC.x + 40 - j * 30 - s.x, dy = planeC.y - 10 + j * 18 - s.y; s.rotation = Math.atan2(dy, dx) + Math.PI; });
    // they home in on where she is now (she keeps moving)
    await Promise.all(flock.map((s, j) => { const x0 = s.x, y0 = s.y, o = { t: 0 }, h = { step() { if (s.destroyed) return; s.x = lerp(x0, planeC.x + 40 - j * 30, o.t); s.y = lerp(y0, planeC.y - 10 + j * 18, o.t); } };
      tweens.add(h); return tween(o, { t: 1 }, 360 + j * 50, ease.in).then(() => tweens.delete(h)); }));
    flock.forEach(s => { tween(s, { rotation: -0.4 }, 200); });
    flock.forEach((s, j) => tween(s, { x: s.x - 700, y: s.y - 300 - j * 40 }, 700, ease.out).then(() => { tweens.delete(flap); if (s.rig) s.rig.destroy(); else if (!s.destroyed) s.destroy(); }));
  }

  // squash and stretch around a sprite's own base scale K (standard 5.1: anticipation, stretch, heavy landing)
  const squash = (o, K, sx, sy, ms, fn = ease.out) => tween(o.scale, { x: K * sx, y: K * sy }, ms, fn);
  // The frog with its clips (2026-11-28, Lidor: "the frog is all in the air"): it never leaves the ground. It sits up out of
  // the grass ahead of her, facing her, stretches, and its long tongue shoots up and pulls her down into its mouth.
  async function frogCatchClip() {
    // with the clips (24 fps) when they are loaded; before that (round 1) the same frog as a still picture with squash in code,
    // so the frog always looks the same (Lidor 28.11: 'the frog disappeared')
    const clip = !!(frogV && frogV.ready('frog-leap') && frogV.ready('frog-spit'));
    const K = 0.95, dir = 1;
    const G = clip ? frogV.G : { w: tex['frog-new'].width, h: tex['frog-new'].height, feet: [tex['frog-new'].width * 0.5, tex['frog-new'].height], box: [0, 0, tex['frog-new'].width, tex['frog-new'].height] };
    const sp = clip ? frogV.sp : spr('frog-new', 0.5, 1);                  // facing right, as drawn (Lidor 28.11): it waits just under her path and the tongue goes forward-up
    const TC = clip && frogV.ready('frog-tongue') ? VID.clips['frog-tongue'] : null;
    const hFig = tex['frog-sit'].height * K * 0.95, k = hFig / (G.feet[1] - G.box[1]), fy = GROUND + 58;
    let fx = planeC.x + 60;
    let tipMax = null;
    if (TC) { let bi = -1; TC.tip.forEach((t, i) => { if (t && (bi < 0 || t[0] > TC.tip[bi][0])) bi = i; }); tipMax = { i: bi, x: TC.tip[bi][0], y: TC.tip[bi][1] };
      fx = planeC.x + 140 - (tipMax.x - G.feet[0]) * k; }
    const pre = !!(TC && frogWait && frogV.sp.parent); if (pre) fx = frogWait.fx; frogWait = null;   // v4: it has been sitting there, breathing
    if (!pre) { sp.anchor.set(G.feet[0] / G.w, G.feet[1] / G.h); sp.scale.set(k * dir, k); sp.x = fx; sp.y = fy + 70; sp.alpha = 0; fxC.addChild(sp); }
    const s = spr('frog-sit', 0.5, 1); s.visible = false; s.x = fx; s.y = fy; fxC.addChild(s);    // a stand-in for the clean-up code
    snd('play', 'frog_croak');
    if (flight) flight.ease(0.9, 200);                                  // she glides on toward it while it gets ready
    if (TC) {
      // the drawn tongue: it flies out to where she is about to be, she glides onto its tip, and it reels her in
      frogV.play('frog-tongue', { rate: 1 });
      if (!pre) await tween(sp, { y: fy, alpha: 1 }, 160, ease.back);
      const V = VIDS['frog-tongue'];
      const tipW = t => { const g = sp.toGlobal({ x: t[0] - G.feet[0], y: t[1] - G.feet[1] }); return world.toLocal(g); };
      if (flight) { tweens.delete(flight); flight = null; }
      const goal = tipW([tipMax.x, tipMax.y]), lead = Math.max(250, (tipMax.i / 24) * 1000 - 220);
      tween(planeC, { x: goal.x, y: goal.y }, lead, ease.inOut);                       // a last glide right onto the sticky tip
      snd('play', 'frog_gulp');
      let stuck = false;
      for (let n = 0; n < 200; n++) {
        await wait(16);
        const i = Math.floor((V ? V.currentTime : 0) * (TC.fps || 24)), t = TC.tip[Math.min(i, TC.tip.length - 1)];
        if (!stuck && i >= tipMax.i - 1) { stuck = true; rig.play('flinch', { track: 1 }); shake(1); tweens.forEach(tw => { if (tw.o === planeC) tweens.delete(tw); }); }
        if (stuck) {
          if (!t || i > tipMax.i + 40) break;
          const q = tipW(t); planeC.x = q.x; planeC.y = q.y + 6;
          planeC.scale.set(Math.max(0.15, 1 - 0.85 * clamp((tipMax.x - t[0]) / Math.max(1, tipMax.x - G.box[2]), 0, 1)));
        }
      }
      planeC.visible = false; planeC.scale.set(1);
      shake(0.4);
      await wait(900);                                                                  // the gulp, cheeks puffed, in the clip
      frogV.play('frog-spit', { rate: 1.5, at: 2.2 }); await wait(500);
    } else {
    if (clip) frogV.play('frog-leap', { rate: 1.7, at: 0.8 }); else squash(sp, sp.scale.y, 1.12, 0.88, 260, ease.inOut);
    await Promise.all([tween(sp, { y: fy, alpha: 1 }, 180, ease.back)]);
    await wait(120);
    // the tongue: a pink band from the mouth to her, out fast, then back with her on it
    const mouth = () => ({ x: fx + dir * hFig * 0.22, y: fy - hFig * 0.78 });
    const tg = spr('band', 0, 0.5); tg.tint = 0xe0566c; fxC.addChild(tg);
    const o = { t: 0 }, aim = () => ({ x: planeC.x, y: planeC.y + 10 });
    const draw = () => { const m = mouth(), p = aim(), q = { x: lerp(m.x, p.x, o.t), y: lerp(m.y, p.y, o.t) }; band(tg, m, q); tg.scale.y = 1.05; };
    const tgT = { step: draw }; tweens.add(tgT);
    snd('play', 'frog_gulp');
    await tween(o, { t: 1 }, 130, ease.out);
    if (flight) { tweens.delete(flight); flight = null; }
    rig.play('flinch', { track: 1 }); shake(1);
    const from = { x: planeC.x, y: planeC.y }, pull = { t: 0 };
    const reel = { step() { const m = mouth(), t = pull.t; planeC.x = lerp(from.x, m.x, t); planeC.y = lerp(from.y, m.y, t); planeC.scale.set(1 - 0.85 * t); } };
    tweens.add(reel);
    await tween(pull, { t: 1 }, 330, t => t * (0.6 + 0.4 * t));      // reeled in at once, faster at the end
    tweens.delete(reel); tweens.delete(tgT); tg.destroy(); planeC.visible = false; planeC.scale.set(1);
    shake(0.4);
    if (clip) { frogV.play('frog-spit', { rate: 1.5 }); await wait(5100 * 0.66 / 1.5); }
    else { const k0 = sp.scale.y; await squash(sp, k0, 1.15, 0.85, 120); await squash(sp, k0, 0.95, 1.08, 160); await wait(500); await squash(sp, k0, 1.1, 0.9, 110); await squash(sp, k0, 1, 1, 200, ease.back); }
    }                                                       // the spit pop in the clip
    snd('play', 'spit_pop'); burst('fx-splash', fx + dir * 70, GROUND - 80, 0.4);
    const P = 0.5, p = spr('pilot-dazed', 0.5, 0.8); p.scale.set(P); p.x = fx + dir * 110; p.y = GROUND - 130; fxC.addChild(p);
    const arc = { t: 0 }, x0 = p.x, y0 = p.y, x1 = fx + dir * 250, y1 = GROUND - 20;
    const fly = { step() { const t = arc.t; p.x = lerp(x0, x1, t); p.y = lerp(y0, y1, t) - Math.sin(Math.PI * t) * 110; p.rotation = -t * Math.PI * 2; } };
    tweens.add(fly);
    await tween(arc, { t: 1 }, 520, t => t);
    tweens.delete(fly); p.rotation = 0;
    await squash(p, P, 1.3, 0.7, 90); await squash(p, P, 0.9, 1.15, 140); await squash(p, P, 1, 1, 140);
    if (standV && standV.ready('pilot-dazed')) {
      p.vidSp = standAt(fxC, p.x, p.y + p.texture.height * P * 0.2, p.texture.height * P * 0.86);
      standV.play('pilot-dazed', { rate: 1.15 }); p.visible = false;
    } else for (const r of [0.14, -0.1, 0.06, -0.03, 0]) await tween(p, { rotation: r }, 110, ease.inOut);
    lastDazed = p; lastFrog = clip ? s : sp;
    await wait(200);
  }
  async function frogCatch(wp) {
    if (tex['frog-new']) return frogCatchClip();
    const K = 0.95, s = spr('frog-crouch', 0.5, 1); let fx = planeC.x + 60; s.scale.set(K, K * 0.6); s.x = fx; s.y = GROUND + 70; fxC.addChild(s);
    snd('play', 'frog_croak');
    await Promise.all([tween(s, { y: GROUND + 10 }, 200, ease.back), squash(s, K, 1, 1, 200, ease.back)]);
    await squash(s, K, 1.14, 0.84, 170, ease.inOut);                                   // anticipation
    // the stalk stays in the grass; the frog leaves it, stretched, tongue first
    const stalk = spr('frog-stalk', 0.5, 1); stalk.scale.set(K); stalk.x = fx - 18; stalk.y = GROUND + 10; fxC.addChildAt(stalk, 0);
    s.texture = tex['frog-leap']; s.scale.set(K * 0.86, K * 1.18);
    const lead = flight ? flight.v * flight.k * 220 * spd() : 0;      // she is still gliding: the frog leaps to where she will be
    const topY = planeC.y + 170;
    await Promise.all([tween(s, { y: topY, x: planeC.x + lead + 60 }, 220, ease.out), squash(s, K, 0.94, 1.08, 220)]);
    if (flight) { tweens.delete(flight); flight = null; }
    fx = s.x;
    rig.play('flinch', { track: 1 }); shake(1); snd('play', 'frog_gulp');
    // caught on the tongue: the glider rides down with her and shrinks into her mouth
    const o = { y: topY }, py = planeC.y - topY, px = planeC.x - fx, span = GROUND + 10 - topY;
    const ride = { step() { const t = (o.y - topY) / span; s.y = o.y; planeC.x = fx + px * (1 - t); planeC.y = o.y + py * (1 - t); planeC.scale.set(1 - 0.85 * t); } };
    tweens.add(ride);
    await tween(o, { y: GROUND + 10 }, 380, t => t * (0.6 + 0.4 * t));   // no stop at the top of the ride
    tweens.delete(ride); planeC.visible = false; planeC.scale.set(1);
    stalk.destroy(); s.texture = tex['frog-full']; shake(0.4);
    if (frogV && frogV.ready('frog-spit')) {
      // v3: the gulp, the puffed cheeks and the spit are a drawn clip (24 fps), not pictures swapped (review v2)
      const G = frogV.G, sp = frogV.sp;
      sp.anchor.set(G.feet[0] / G.w, G.feet[1] / G.h); sp.scale.set(tex['frog-sit'].height * K * 0.95 / (G.feet[1] - G.box[1]));
      sp.x = s.x; sp.y = s.y; sp.alpha = 1; fxC.addChild(sp); frogV.play('frog-spit', { rate: 1.5 }); s.visible = false;
      await wait(5100 * 0.66 / 1.5);                                                     // the spit pop in the clip
    } else {
      await squash(s, K, 1.18, 0.82, 90); await squash(s, K, 0.95, 1.07, 130); await squash(s, K, 1, 1, 120);
      await wait(120);
      await squash(s, K, 1.1, 0.93, 110, ease.inOut);                                    // cheeks pump
      s.texture = tex['frog-spit']; s.scale.set(K * 0.92, K * 1.06); squash(s, K, 1, 1, 260, ease.back);
    }
    snd('play', 'spit_pop'); burst('fx-splash', fx + 70, GROUND - 80, 0.4);
    const P = 0.5, p = spr('pilot-dazed', 0.5, 0.8); p.scale.set(P); p.x = fx + 110; p.y = GROUND - 130; fxC.addChild(p);
    const arc = { t: 0 }, x0 = p.x, y0 = p.y, x1 = fx + 240, y1 = GROUND - 20;
    const fly = { step() { const t = arc.t; p.x = lerp(x0, x1, t); p.y = lerp(y0, y1, t) - Math.sin(Math.PI * t) * 110; p.rotation = t * Math.PI * 2; } };
    tweens.add(fly);
    await tween(arc, { t: 1 }, 520, t => t);
    tweens.delete(fly); p.rotation = 0;
    s.texture = tex['frog-sit'];                                                       // the frog settles, pleased
    await squash(p, P, 1.3, 0.7, 90); await squash(p, P, 0.9, 1.15, 140); await squash(p, P, 1, 1, 140);
    if (standV && standV.ready('pilot-dazed')) {                                       // she wobbles, eyes spinning, and shakes it off
      p.vidSp = standAt(fxC, p.x, p.y + p.texture.height * P * 0.2, p.texture.height * P * 0.86);
      standV.play('pilot-dazed', { rate: 1.15 }); p.visible = false;
    } else for (const r of [0.14, -0.1, 0.06, -0.03, 0]) await tween(p, { rotation: r }, 110, ease.inOut);
    lastDazed = p; lastFrog = s;
    await wait(200);
  }

  /* ---------- a round ---------- */
  function clearRound() {
    tweens.forEach(t => { if (t.keep !== true) tweens.delete(t); });
    [standV, frogV, fxV, popV, guardV, queenV, waspV].forEach(V => { if (V) V.detach(); });
    itemsC.removeChildren(); fxC.removeChildren().forEach(c => c.destroy());
    tailFlies.splice(0).forEach(f => f.destroy());
    planeC.visible = true; flight = null; frogWait = null; landed = false;
    if (!armed) { rig.stop(1); rig.play('rest', { loop: true }); placePlaneInSling(); }   // pulled by hand: she stays in the pouch
    camTarget = 0;
    hudWings(0); hudTail(1);
  }
  async function playRound(events, ctx) {
    busyRound = true;
    clearRound(); hudC.visible = true; hudC.alpha = 1; hud.bubble.visible = hud.num.visible = true; hudPot(0, false);
    let j = 0, bank = 0, feature = false;
    const tail = { m: 1 };
    const take = () => { const st = j; while (j < events.length && events[j].type !== 'end') j++; j++; return events.slice(st, j); };
    // base flight (or the first throw of a bought feature)
    if (events[0] && events[0].type === 'bonus') { feature = true; await nightIntro(); j = 1; }
    if (!feature) hudRide(true);
    let res = !feature && events[j] && events[j].type === 'launch' ? await throwOnce(take(), ctx, bank, tail) : { res: 'land', win: 0 };
    if (res.res === 'night' || res.res === 'honey') hudRide(false);
    // HONEY HEIST: bought (the book starts with 'hive'), or the queen caught in a day flight (the flight's pot is banked)
    if (events[j] && events[j].type === 'hive') {
      const natural = res.res === 'honey';
      const hv = await hiveRound(events.slice(j), ctx, natural);
      await wait(300); skipCelebration = false; await hiveTotal(ctx, hv.thrown, hv.opened);
      await celebrate(ctx);
      await hiveClose(hv);
      snd('scene', 'idle');
      if (hudC.visible) { await tween(hudC, { alpha: 0 }, 260); hudC.visible = false; hudC.alpha = 1; }
      busyRound = false; rush = 1;
      if (!vidRest) vidRest = setTimeout(() => vidLoadAll(), 3000);
      return { feature: true };
    }
    if (res.res === 'night') {
      feature = true; bank += res.win;
      await nightIntro();
      j++;                                       // the 'bonus' event
    } else bank += res.win;
    let flown = 0;
    const bonusEv = events.find(e => e.type === 'bonus'); let flightsTotal = bonusEv ? bonusEv.throws : 3;
    if (feature) setSky(true);
    // the bonus is ONE flight (Lidor 27.11: "it should not start over every time"): the band throws her to the stars, and
    // between dives a strong gust lifts her back up (2026-12-04). Only the first dive starts at the sling.
    while (feature && j < events.length && events[j].type === 'launch') {
      const m0 = events[j].m, thisThrow = take();
      flightsTotal += thisThrow.filter(e => e.type === 'ticket' && e.add).length;
      const last = !(events[j] && events[j].type === 'launch');
      hudFlights(flightsTotal - flown - 1, flightsTotal);
      if (flown === 0) { await wait(300); if (res.res === 'night') await homeToSling(true); clearRound(); }
      hudBase = bank; hudPot(0, false); hudTail(m0); setTailFlies(m0);
      const r = await throwOnce(thisThrow, ctx, bank, tail, { dive: flown, last });
      bank += r.win; flown++;
      if (r.res === 'max') break;
      if (!last) await windLift();
    }
    hudFlights(null); hudBase = 0;
    if (feature) { await wait(400); skipCelebration = false; await bonusTotal(ctx, flown); }
    await celebrate(ctx);
    if (feature) { setSky(false); await setNight(false, 900); }
    snd('scene', 'idle');
    // one win counter at a time (fixed item 1, review v2): the dew drop counts in the air, the plate in the bar takes over at the end
    if (hudC.visible) { await tween(hudC, { alpha: 0 }, 260); hudC.visible = false; hudC.alpha = 1; }
    hudRide(false);
    busyRound = false; rush = 1;
    if (!vidRest) vidRest = setTimeout(() => vidLoadAll(), 3000);   // the other clips, in the background after the first round (standard 11.2)
    return { feature };
  }
  /* ---------- the win (standard 7.1, 7.2): tiers measured against what the round was played for ---------- */
  const TIERS = [{ x: 1.75, img: 'tier-1', line: 'Caught a breeze!' }, { x: 5, img: 'tier-2', line: 'Above the dandelions' },
    { x: 20, img: 'tier-3', line: 'The sparrows are jealous' }, { x: 50, img: 'tier-4', line: 'They will sing about this flight' }];
  // count length by win size (Dojo curve, standard 7.1), never under 1 s per tier reached
  const countMs = x => x < 1.75 ? 0 : x < 10 ? 640 * (x - 2) / 8 + 900 : x < 20 ? 640 + 80 * (x - 10) : x < 50 ? 1440 + 66.7 * (x - 20) : x < 100 ? 3440 + 60 * (x - 50) : Math.min(11440, 6440 + 33.3 * (x - 100));
  let marker = null;            // a DOM flag while the celebration is on screen (for the improvement station)
  // Each tier is its own scene (review 11.5: "only the word changed"). The light, the moving things and the way the title
  // arrives change with the tier; the pilot comes on stage and dances; the dew drop hides so only the count and the bar show.
  const SCENES = [
    { tint: 0xfff0c0, dim: 0.16, enter: 'left',  ambient: 'pollen' },    // UPDRAFT: warm light, pollen spiralling up
    { tint: 0x1b2a12, dim: 0.45, enter: 'drop',  ambient: 'seeds' },     // HIGH FLYER: dandelion seeds drifting across
    { tint: 0x3a2208, dim: 0.52, enter: 'right', ambient: 'wind' },      // TAILWIND: a gust, streaks and golden seeds
    { tint: 0x0e1630, dim: 0.66, enter: 'punch', ambient: 'fireflies' }, // MEADOW LEGEND: night falls, fireflies circle
    { tint: 0x241a04, dim: 0.7,  enter: 'zoom',  ambient: 'all' },       // MAX WIN
  ];
  async function celebrate(ctx) {
    await lateArt;
    const x = ctx.winX / ctx.cost;
    if (ctx.winX <= 0) return;
    if (x < 1) { rig.play('flinch', { track: 1 }); await wait(150); return; }   // below what it was played for: a small wince, no fanfare
    if (x < TIERS[0].x) { await smallWin(ctx, x); return; }
    skipCelebration = false;
    if (!marker) { marker = document.createElement('div'); marker.className = 'sb-celebrate'; marker.hidden = true; document.body.appendChild(marker); }
    marker.hidden = false; marker.classList.add('on'); snd('moment', 'big');
    const hudWas = [hud.bubble, hud.num, hud.tail, hud.wings].map(h => h.visible); [hud.bubble, hud.num, hud.tail, hud.wings].forEach(h => { h.visible = false; });
    const layer = new PIX.Container(); hudC.addChild(layer);
    const dim = new PIX.Graphics().rect(0, 0, viewW, viewH).fill({ color: 0xffffff }); dim.tint = SCENES[0].tint; dim.alpha = 0; layer.addChild(dim);
    const amb = new PIX.Container(), fount = new PIX.Container(), stage = new PIX.Container(), title = new PIX.Container(), num = new PIX.Container(), line = new PIX.Container();
    const camC = new PIX.Container(); camC.pivot.set(viewW / 2, viewH * 0.55); camC.position.set(viewW / 2, viewH * 0.55);
    const rays = new PIX.Sprite(raysTex()); rays.anchor.set(0.5); rays.x = viewW / 2; rays.y = viewH * 0.46; rays.blendMode = 'add'; rays.alpha = 0;
    rays.k = Math.max(viewW, viewH) * 1.15 / 512; rays.scale.set(rays.k);
    camC.addChild(rays, amb, fount, stage); layer.addChild(camC, title, num, line);
    title.x = num.x = line.x = viewW / 2; title.y = viewH * 0.2; num.y = viewH * 0.38; line.y = viewH * 0.48;
    await tween(dim, { alpha: SCENES[0].dim }, 650, ease.in);            // the light is pulled in before the first tier
    // the pilot steps onto the stage, big, and dances (code motion every frame)
    planeC.visible = false;
    const HK0 = Math.min(1.2, viewH * 0.46 / 480), useV = !!(standV && standV.ready('pilot-dance'));
    let hero, HK = HK0;
    if (useV) { hero = standAt(stage, viewW * 0.5, viewH + 400, tex['pilot-win'].height * HK0 * 0.92); HK = hero.scale.x; standV.play('pilot-dance', { loop: true }); }
    else { hero = spr('pilot-win', 0.5, 1); hero.scale.set(HK); hero.x = viewW * 0.5; hero.y = viewH + 400; stage.addChild(hero); }
    tween(hero, { y: (viewH - padW) * 0.99 }, 520, ease.back);
    const capped = ctx.capped, total = ctx.winX, dur = capped ? 10000 : Math.max(2100, countMs(x) + 400 * TIERS.filter(t => x >= t.x).length);
    let scene = SCENES[0], t0 = 0, spawnAcc = 0, ambAcc = 0, last = -1, titleSpr = null, titleBase = 0.62;
    const setTier = k => {
      scene = SCENES[Math.min(k, SCENES.length - 1)];
      tween(dim, { alpha: scene.dim }, 420); dim.tint = scene.tint;
      if (titleSpr) { const old = titleSpr; tween(old, { alpha: 0, y: old.y - 40 }, 200).then(() => old.destroy()); }
      const sp = spr(k >= TIERS.length ? 'cap-max' : TIERS[k].img); titleSpr = sp; title.addChild(sp);
      titleBase = k >= TIERS.length ? 0.8 : 0.62 + k * 0.03;
      const e = scene.enter;
      if (e === 'left') { sp.x = -viewW * 0.7; sp.rotation = -0.3; sp.scale.set(titleBase); tween(sp, { x: 0, rotation: 0 }, 480, ease.back); }
      else if (e === 'drop') { sp.y = -viewH * 0.5; sp.scale.set(titleBase); tween(sp, { y: 0 }, 520, t => 1 - Math.abs(Math.cos(t * Math.PI * 2.5)) * (1 - t)); }
      else if (e === 'right') { sp.x = viewW * 0.8; sp.scale.set(titleBase * 1.4, titleBase * 0.7); tween(sp, { x: 0 }, 300, ease.out); tween(sp.scale, { x: titleBase, y: titleBase }, 520, ease.back); }
      else if (e === 'punch') { sp.scale.set(0.05); tween(sp.scale, { x: titleBase * 1.25, y: titleBase * 1.25 }, 260, ease.out).then(() => tween(sp.scale, { x: titleBase, y: titleBase }, 300, ease.back)); }
      else { sp.scale.set(titleBase * 3); sp.alpha = 0; tween(sp, { alpha: 1 }, 300); tween(sp.scale, { x: titleBase, y: titleBase }, 620, ease.back); }
      line.removeChildren().forEach(c => c.destroy());
      const txt = k >= TIERS.length ? 'The whole meadow is cheering' : TIERS[k].line;
      const t = textSprite(txt, 38); t.alpha = 0; line.addChild(t); tween(t, { alpha: 1 }, 400);
      // the pilot reacts to every new tier: a jump with squash and stretch
      hero.scale.set(HK * 1.2, HK * 0.8); tween(hero.scale, { x: HK, y: HK }, 380, ease.back);
    };
    const impact = async k => {             // IMPACT: light sucked in, flash, shake, a 260 ms hold, a second wave
      if (!api.reduced) {
        const fl = new PIX.Graphics().rect(0, 0, viewW, viewH).fill({ color: 0xfff6d6 }); fl.alpha = 0; layer.addChild(fl);
        await tween(fl, { alpha: 0.85 }, 90, ease.in); shake(k >= 3 ? 1 : 0.85);
        tween(fl, { alpha: 0 }, 420).then(() => fl.destroy());
      }
      setTier(k); snd('play', k >= TIERS.length ? 'max_win' : 'tier_hit_' + (k + 1));
      // the camera moment: the rays flare and the view pushes in on her, a little more on every tier (review v2, 7)
      if (!api.reduced) {
        const zk = 1.04 + 0.025 * Math.min(k, 5);
        tween(camC.scale, { x: zk + 0.05, y: zk + 0.05 }, 180, ease.out).then(() => tween(camC.scale, { x: zk, y: zk }, 620, ease.inOut));
        tween(rays, { alpha: Math.min(0.7, 0.35 + 0.08 * k) }, 240); rays.scale.set(rays.k * 1.3); tween(rays.scale, { x: rays.k, y: rays.k }, 700, ease.out);
      }
      await wait(260);
      for (let j = 0; j < 14 + k * 6; j++) spawnSeed(fount, true);
    };
    // the scene's own moving things (each one moves in code every frame)
    const ambient = kind => {
      const W = viewW, H = viewH;
      const mk = (name, k) => { const a = spr(name); a.scale.set(k); amb.addChild(a); return a; };
      if (kind === 'pollen' || kind === 'all') { const a = mk('pollen', 0.18 + Math.random() * 0.2); a.x = Math.random() * W; a.y = H + 30; a.v = 0.12 + Math.random() * 0.1; a.ph = Math.random() * 6; a.mode = 'rise'; }
      if (kind === 'seeds' || kind === 'all') { const a = mk('seed', 0.2 + Math.random() * 0.2); a.x = -60; a.y = Math.random() * H * 0.8; a.v = 0.08 + Math.random() * 0.08; a.ph = Math.random() * 6; a.mode = 'drift'; }
      if (kind === 'wind' || kind === 'all') { const a = mk(Math.random() < 0.7 ? 'seed' : 'seed-gold', 0.16 + Math.random() * 0.12); a.scale.x *= 2.4; a.alpha = 0.7; a.x = W + 80; a.y = Math.random() * H; a.v = 0.9 + Math.random() * 0.6; a.mode = 'gust'; }
      if (kind === 'fireflies' || kind === 'all') { const a = mk('firefly', 0.16 + Math.random() * 0.14); a.blendMode = 'add'; a.r = 180 + Math.random() * 260; a.ang = Math.random() * 6.28; a.v = (0.0006 + Math.random() * 0.0008) * (Math.random() < 0.5 ? -1 : 1); a.mode = 'orbit'; a.alpha = 0; }
    };
    // a tap moves the count on to the next tier, not straight to the end (standard 5.8, review v2); after the last one it ends
    const pAt = xv => 1 - Math.pow(1 - Math.min(1, xv * ctx.cost / total), 1 / 2.2);
    const nextP = () => { const curX = total * (1 - Math.pow(1 - t0, 2.2)) / ctx.cost, nt = TIERS.find(tt => tt.x > curX + 1e-6 && x >= tt.x); return nt ? pAt(nt.x) : 1; };
    let tapped = false;
    const step = { t: 0, step(dt) {
      this.t += dt;
      if (skipCelebration) { skipCelebration = false; if (t0 < 1) this.t = Math.max(this.t, nextP() * dur * spd()); else tapped = true; }
      t0 = Math.min(1, this.t / (dur * spd()));
      const p = t0, cur = total * (p < 1 ? (1 - Math.pow(1 - p, 2.2)) : 1);
      const xs = cur / ctx.cost, v = Math.round(xs * 100) / 100;
      if (v !== last) { if (this.t - (this.tk || 0) > 90 && p < 1) { this.tk = this.t; snd('play', 'tick', { pitch: 1 + p * 0.5 }); } last = v; num.removeChildren().forEach(c => c.destroy({ children: true })); const d = digits(fmt(cur) + 'x', MAT(xs), 92 + 60 * Math.sqrt(Math.min(xs, 50) / 50)); fitW(d, viewW * 0.74); num.addChild(d); }
      if (p > 0.65 && !api.reduced) num.scale.set(1 + 0.04 * Math.sin(this.t / 60));
      // the title breathes and sways; the pilot dances (hop, squash, lean) in code
      rays.rotation += dt * 0.00012;
      if (titleSpr && !titleSpr.destroyed) { titleSpr.y = Math.sin(this.t / 420) * 8; titleSpr.rotation = Math.sin(this.t / 700) * 0.03; }
      const hp = (this.t % 560) / 560, hop = Math.abs(Math.sin(hp * Math.PI));
      if (useV) hero.y = (viewH - padW) * 0.99;                     // the clip dances; the code only keeps her on the stage
      else { hero.y = (viewH - padW) * 0.99 - hop * 34; hero.rotation = Math.sin(this.t / 280) * 0.08; }
      spawnAcc += dt; const every = Math.max(25, 140 - 110 * p * p * p);
      while (spawnAcc > every) { spawnAcc -= every; spawnSeed(fount, false); }
      ambAcc += dt; while (ambAcc > 70) { ambAcc -= 70; if (amb.children.length < 70) ambient(scene.ambient); }
      for (const a of amb.children) {
        if (a.mode === 'rise') { a.y -= a.v * dt; a.x += Math.sin(this.t / 300 + a.ph) * 0.6; }
        else if (a.mode === 'drift') { a.x += a.v * dt; a.y += Math.sin(this.t / 500 + a.ph) * 0.4; a.rotation += 0.001 * dt; }
        else if (a.mode === 'gust') { a.x -= a.v * dt; }
        else if (a.mode === 'orbit') { a.ang += a.v * dt; a.x = viewW / 2 + Math.cos(a.ang) * a.r; a.y = viewH * 0.32 + Math.sin(a.ang) * a.r * 0.45; a.alpha = Math.min(1, a.alpha + dt / 400); }
        if (a.y < -80 || a.x < -200 || a.x > viewW + 200) a.dead = true;
      }
      amb.children.filter(a => a.dead).forEach(a => a.destroy());
    } };
    tweens.add(step);
    await impact(0);
    for (let k = 1; k < TIERS.length; k++) {
      if (x < TIERS[k].x) break;
      while (total * (1 - Math.pow(1 - t0, 2.2)) / ctx.cost < TIERS[k].x - 1e-6) await wait(40);
      await impact(k);
    }
    if (capped) { while (t0 < 1) await wait(40); await impact(TIERS.length); }
    while (t0 < 1) await wait(40);
    tapped = false;
    if (!api.reduced) { num.scale.set(1.15); tween(num.scale, { x: 1, y: 1 }, 300, ease.back); }
    hudPot(Math.round(ctx.winX * 100 / ctx.cost), false);
    for (let t = 0; t < 2100 && !tapped && !(rush > 1 && t > 500); t += 50) await wait(50);
    tweens.delete(step); skipCelebration = false;
    if (useV && standV.vid && standV.name === 'pilot-dance') {
      const d = VID.clips['pilot-dance'].dur, v = standV.vid, left = (d - v.currentTime) / (standV.rate || 1) * spd();
      if (left < 1.2) { standV.loop = false; v.loop = false; for (let t = 0; t < left * 1000 + 120 && standV.on; t += 40) await wait(40); }
      else standV.play('pilot-dance', { at: Math.max(0, d - 0.2) });
    }
    await tween(layer, { alpha: 0 }, 300);
    if (useV) standV.detach();                             // the clip's sprite is reused, not destroyed with the scene
    layer.destroy({ children: true }); rig.stop(1); planeC.visible = true;
    [hud.bubble, hud.num, hud.tail, hud.wings].forEach((h, i) => { h.visible = hudWas[i]; });
    marker.hidden = true; marker.classList.remove('on'); snd('moment', null);
  }
  let raysT = null;
  function raysTex() {
    if (raysT) return raysT;
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d');
    const gr = g.createRadialGradient(256, 256, 20, 256, 256, 256); gr.addColorStop(0, 'rgba(255,240,190,0.6)'); gr.addColorStop(0.3, 'rgba(255,224,140,0.22)'); gr.addColorStop(0.75, 'rgba(255,210,110,0)');
    g.filter = 'blur(5px)'; g.fillStyle = gr; const N = 16;
    for (let i = 0; i < N; i++) { const a = i / N * Math.PI * 2, w = Math.PI / N * (i % 2 ? 0.45 : 0.7); g.beginPath(); g.moveTo(256, 256); g.arc(256, 256, 256, a - w, a + w); g.closePath(); g.fill(); }
    raysT = PIX.Texture.from(c); return raysT;
  }
  // a line of text drawn on a canvas in the game's font (the shared PixiJS build has no Text)
  // v6 (Stake: "standard fonts" read as generic): every fixed caption is a painted picture in the lettering of the leaf tags
  // (art/v6/lettering-*.png). What changes with the round (counts, the names of the floors, the rules of a bonus) is drawn
  // with the display font in the same look: cream to yellow letters, a dark green outline, a thin amber rim.
  const CAP6 = { 'HIGHER!': 'cap6-higher', 'SNATCHED!': 'cap6-snatched', 'TOTAL WIN': 'cap6-total', 'THE QUEEN!': 'cap6-queen', '+1 THROW': 'cap6-throw',
    'GUSTS LEFT': 'cap6-gusts', 'LAST GUST': 'cap6-lastgust', 'THROWS LEFT': 'cap6-throws', 'HIVE WIN': 'cap6-hivewin',
    'Caught a breeze!': 'line-1', 'Above the dandelions': 'line-2', 'The sparrows are jealous': 'line-3', 'They will sing about this flight': 'line-4' };
  function textSprite(str, px) {
    const cap = CAP6[str];
    if (cap && tex[cap]) { const s = spr(cap); s.scale.set(px * (/^line-/.test(cap) ? 1.5 : 1.42) / s.texture.height); return s; }
    const k = 2, c = document.createElement('canvas'), g = c.getContext('2d'), font = px * k + 'px "Lilita One", Fredoka, sans-serif';
    g.font = font; const w = Math.ceil(g.measureText(str).width) + 22 * k; c.width = w; c.height = Math.ceil(px * 1.6 * k);
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    const y = c.height / 2, lw = Math.max(5, px * 0.2) * k;
    g.lineWidth = lw + 3 * k; g.strokeStyle = '#c9872b'; g.strokeText(str, w / 2, y);        // the amber rim
    g.lineWidth = lw; g.strokeStyle = '#2a4612'; g.strokeText(str, w / 2, y);                // the dark green outline
    const fill = g.createLinearGradient(0, y - px * 0.5 * k, 0, y + px * 0.5 * k); fill.addColorStop(0, '#fffbe6'); fill.addColorStop(0.55, '#fff1b8'); fill.addColorStop(1, '#ffd45e');
    g.fillStyle = fill; g.fillText(str, w / 2, y);
    const s = new PIX.Sprite(PIX.Texture.from(c)); s.anchor.set(0.5); s.scale.set(1 / k); return s;
  }
  // above what it was played for, under the first tier (standard 7.2): ~1.6 s, skippable. She cheers, the meadow bursts
  // around her, the amount rises out of the glider and flies down into the win plate.
  async function smallWin(ctx, x) {
    skipCelebration = false;
    hud.bubble.visible = hud.num.visible = false;        // the number over her head is the only counter now
    hudPot(Math.round(ctx.winX * 100 / ctx.cost), false);
    rig.play('cheer', { track: 1, loop: true }); snd('play', 'tier_hit_1', { gain: 0.7 });
    burst('fx-pollen', planeC.x, planeC.y - 30, 0.8, 700); burst('fx-spark', planeC.x + 50, planeC.y - 90, 0.6, 600); burst('fx-seeds', planeC.x - 60, planeC.y - 40, 0.6, 800);
    const sq = scr(planeC.x, planeC.y), sx = sq.x, sy = sq.y;
    const d = digits(fmt(x) + 'x', MAT(x), 84); fitW(d, viewW * 0.5);
    const c = new PIX.Container(); c.addChild(d); c.x = sx; c.y = sy - 170; c.scale.set(0.3); hudC.addChild(c);
    await tween(c.scale, { x: 1.15, y: 1.15 }, 260, ease.back);
    tween(c.scale, { x: 1, y: 1 }, 160);
    for (let t = 0; t < 650 && !skipCelebration; t += 50) await wait(50);
    snd('play', 'tick', { pitch: 1.3 });
    await Promise.all([tween(c, { x: viewW / 2, y: viewH + 30, alpha: 0.2 }, 420, ease.in), tween(c.scale, { x: 0.5, y: 0.5 }, 420, ease.in)]);
    c.destroy({ children: true }); rig.stop(1);
  }
  function spawnSeed(c, big) {               // the fountain: seeds and pollen from the meadow
    const s = spr(Math.random() < 0.55 ? 'seed' : Math.random() < 0.5 ? 'pollen' : 'seed-gold');
    s.scale.set((big ? 0.42 : 0.24) * (0.7 + Math.random() * 0.6)); s.x = viewW / 2 + (Math.random() - 0.5) * 160; s.y = viewH + 40;
    const vx = (Math.random() - 0.5) * (big ? 1.1 : 0.7), vy = -(1.3 + Math.random() * 0.8) * (viewH / 900);
    c.addChild(s);
    const t = { a: 0, step(dt) { if (s.destroyed) { tweens.delete(t); return; } this.a += dt; const k = this.a / 1000; s.x += vx * dt * 0.6; s.y = viewH + 40 + vy * this.a * 0.95 + 0.9 * this.a * this.a / 1000 * (viewH / 900); s.rotation += 0.002 * dt;
      if (k > 3 || s.destroyed) { tweens.delete(t); if (!s.destroyed) s.destroy(); } } };
    tweens.add(t);
  }

  // the third golden wing: everything slows, the three wings fly in from the counter and spin together over her
  async function wingsMoment() {
    snd('moment', 'feature'); snd('play', 'wing_flutter', { pitch: 1.3 });
    const c = new PIX.Container(); hudC.addChild(c);
    const cx = viewW / 2, cy = viewH * 0.42, ws = [];
    for (let k = 0; k < 3; k++) { const w = spr('wing'); w.scale.set(0.3); w.x = hud.wings.x + (k - 1) * 44; w.y = hud.wings.y; c.addChild(w); ws.push(w); }
    hud.wings.visible = false;
    await Promise.all(ws.map((w, k) => tween(w, { x: cx + Math.cos(k * 2.09) * 120, y: cy + Math.sin(k * 2.09) * 120 }, 520, ease.inOut)));
    const spin = { a: 0, step(dt) { this.a += dt / 1000; ws.forEach((w, k) => { const r = 120 - Math.min(80, this.a * 90); const an = k * 2.09 + this.a * 4; w.x = cx + Math.cos(an) * r; w.y = cy + Math.sin(an) * r; w.rotation = an; w.scale.set(0.3 + this.a * 0.15); }); } };
    tweens.add(spin); shake(0.45);
    for (let j = 0; j < 3; j++) { await wait(300); (() => { const w = world.toLocal({ x: viewW / 2 * scale, y: cy * scale }); pieces('fx-spark', w.x, w.y, 6, 0.14); })(); }
    tweens.delete(spin);
    await Promise.all(ws.map(w => tween(w, { alpha: 0 }, 260)));
    c.destroy({ children: true });
  }
  // the bonus HUD: flights left, as little gliders under the dew drop (standard 7.3)
  let flightsC = null;
  function hudFlights(left, total) {
    if (!flightsC) { flightsC = new PIX.Container(); hudC.addChild(flightsC); }
    flightsC.removeChildren().forEach(c => c.destroy());
    if (left == null) { flightsC.visible = false; return; }
    flightsC.visible = true; flightsC.x = 30; flightsC.y = 150 + Math.max(0, hud.bubble.y - 92);
    const t = textSprite(left > 0 ? 'GUSTS LEFT' : 'LAST GUST', 26); t.anchor.set(0, 0.5); flightsC.addChild(t);
    for (let k = 0; k < total - 1; k++) { const g = spr('glider', 0, 0.5); g.scale.set(0.12); g.x = k * 96; g.y = 44; g.alpha = k < left ? 1 : 0.25; flightsC.addChild(g); }
  }
  // the end of the bonus: a total card with the pilot, before the tier celebration (standard 7.2)
  async function bonusTotal(ctx, flights) {
    await lateArt;
    const c = new PIX.Container(); hudC.addChild(c);
    const dim = new PIX.Graphics().rect(0, 0, viewW, viewH).fill({ color: 0x0e1630 }); dim.alpha = 0; c.addChild(dim);
    tween(dim, { alpha: 0.6 }, 300);
    const cap = spr('cap-night'); cap.scale.set(0.5); cap.x = viewW / 2; cap.y = viewH * 0.22; c.addChild(cap);
    const t1 = textSprite('TOTAL WIN', 44); t1.x = viewW / 2; t1.y = viewH * 0.36; c.addChild(t1);
    const xs = ctx.winX / ctx.cost, d = digits(fmt(xs) + 'x', MAT(xs), 120);   // against what was paid, like the tier scenes (review: '504X' after an 80x buy)
    fitW(d, viewW * 0.7); d.x = viewW / 2; d.y = viewH * 0.5; c.addChild(d);
    const t2 = textSprite(flights + (flights === 1 ? ' DIVE' : ' DIVES') + ' FROM THE STARS', 30); t2.x = viewW / 2; t2.y = viewH * 0.62; c.addChild(t2);
    [cap, t1, d, t2].forEach((o, k) => { const sx = o.scale.x, sy = o.scale.y; o.scale.set(0.05); setTimeout(() => { if (!o.destroyed) tween(o.scale, { x: sx, y: sy }, 420, ease.back); }, k * 120); });
    for (let j = 0; j < 30; j++) { const f = spr('firefly'); f.blendMode = 'add'; f.scale.set(0.14 + Math.random() * 0.12); f.ph = Math.random() * 6.28; f.r = 160 + Math.random() * 280; c.addChild(f); }
    const tw = { a: 0, step(dt) { this.a += dt; c.children.forEach(f => { if (f.r) { const an = f.ph + this.a / 900; f.x = viewW / 2 + Math.cos(an) * f.r; f.y = viewH * 0.45 + Math.sin(an) * f.r * 0.5; } }); } };
    tweens.add(tw); snd('play', 'night_start');
    for (let t = 0; t < 2600 && !skipCelebration; t += 50) await wait(50);
    tweens.delete(tw);
    await tween(c, { alpha: 0 }, 300); c.destroy({ children: true });
  }
  async function nightIntro() {
    await lateArt;
    const cap = spr('cap-night'); cap.scale.set(0.1); cap.x = viewW / 2; cap.y = viewH * 0.2; hudC.addChild(cap);   // above the beetle, not on her
    snd('moment', 'feature'); snd('play', 'night_start');
    await tween(cap.scale, { x: 0.8, y: 0.8 }, 500, ease.back);
    const lines = [textSprite('The night band throws you to the stars', 34), textSprite('Higher is worth more: x3  x2  x1', 34), textSprite('The wind carries you up and down: catch it high', 30), textSprite('PRESS PLAY TO CONTINUE', 24)];
    lines.forEach((t, k) => { t.x = viewW / 2; t.y = viewH * 0.2 + 80 + k * 46; t.alpha = 0; hudC.addChild(t); tween(t, { alpha: 1 }, 300); });
    skipCelebration = false;
    for (let t = 0; t < 2600 && !skipCelebration; t += 50) await wait(50);
    skipCelebration = false;
    // the sweep: a swarm of fireflies crosses the screen and the meadow is night behind it
    const sw = new PIX.Container(); hudC.addChild(sw);
    for (let j = 0; j < 60; j++) { const f = spr('firefly'); f.blendMode = 'add'; f.scale.set(0.2 + Math.random() * 0.25); f.x = -200 - Math.random() * 500; f.y = Math.random() * viewH; f.v = 1.4 + Math.random() * 0.8; sw.addChild(f); }
    const swt = { step(dt) { sw.children.forEach(f => { f.x += f.v * dt; }); } }; tweens.add(swt);
    await wait(200); setNight(true, 700); snd('scene', 'night');
    await Promise.all([tween(cap, { alpha: 0 }, 350), ...lines.map(t => tween(t, { alpha: 0 }, 300))]);
    await wait(500); tweens.delete(swt); sw.destroy({ children: true });
    cap.destroy(); lines.forEach(t => t.destroy()); snd('moment', null);
  }
  // day <-> night: a dusk of ms milliseconds, not a one-frame cut (review v2, standard 5.6)
  const mixC = (a, b, k) => { const c = (sh) => Math.round(((a >> sh) & 255) * (1 - k) + ((b >> sh) & 255) * k) << sh; return c(16) | c(8) | c(0); };
  let duskT = null;
  function setNight(on, ms = 0) {
    night = on;
    const paint = k => {                          // k = 0 day, 1 night
      const t = mixC(0xffffff, 0x6f7fb8, k);
      [far, mid, ground, near].forEach(s => s.setTint(t)); [...fgPieces, sling.back, sling.front, soil].forEach(s => { s.tint = t; });
      if (meadow) meadow.night(t, k);
      sky.visible = k < 1; nightSky.visible = k > 0; nightSky.alpha = k; sky.alpha = 1;
    };
    if (duskT) { tweens.delete(duskT); duskT = null; }
    if (!ms || api.reduced) { paint(on ? 1 : 0); return Promise.resolve(); }
    const o = { k: on ? 0 : 1 }; duskT = { keep: true, step() { paint(o.k); } }; tweens.add(duskT);
    return tween(o, { k: on ? 1 : 0 }, ms, ease.inOut).then(() => { if (duskT) tweens.delete(duskT); duskT = null; paint(on ? 1 : 0); });
  }

  function frogGone() { if (frogV && frogV.sp.parent) { const sp = frogV.sp; tween(sp, { y: sp.y + 120, alpha: 0 }, 400, ease.in).then(() => frogV.detach()); } }
  // after a round: the glider flies home to the sling while the camera pans back
  async function homeToSling(inRound = false) {
    itemsC.removeChildren(); tailFlies.splice(0).forEach(f => f.destroy());
    if (lastDazed && !lastDazed.destroyed) {            // after the frog: she shakes it off and climbs back on (one pilot only)
      const d = lastDazed; lastDazed = null;
      if (d.vidSp) { const v = d.vidSp; await tween(v, { alpha: 0 }, 160); standV.detach(); }
      planeC.x = d.x; planeC.y = d.y - 150; planeC.rotation = 0;
      burst('fx-seeds', d.x, d.y - 60, 0.6, 600); snd('play', 'seed_puff');
      tween(d, { alpha: 0 }, 160).then(() => d.destroy());
      planeC.scale.set(0.4); planeC.visible = true; await tween(planeC.scale, { x: 1, y: 1 }, 280, ease.back);
    }
    if (lastFrog && !lastFrog.destroyed) { const fr = lastFrog; lastFrog = null; tween(fr, { y: fr.y + 120, alpha: 0 }, 400, ease.in).then(() => fr.destroy()); frogGone(); }
    camTarget = 0; planeC.visible = true; planeC.scale.set(1); rig.play('fly', { loop: true });
    const o = { x: planeC.x, y: planeC.y };
    const f = { step() { planeC.x = o.x; planeC.y = o.y; camTarget = Math.max(0, planeC.x - viewW * 0.4); } }; tweens.add(f);   // the camera rides home with her
    await tween(o, { x: sling.rest.x + 20, y: sling.rest.y - 40 }, 700, ease.inOut);
    tweens.delete(f); if (busyRound && !inRound) return;
    camTarget = 0;
    rig.play('rest', { loop: true, mix: 0.3 }); placePlaneInSling(); if (standV) standV.detach(); fxC.removeChildren().forEach(c => c.destroy());
  }

  /* ---------- per frame ---------- */
  function frame(tk) {
    const dt = tk.deltaMS;
    if (anim) { anim.step(dt); anim.update(fast ? 2 : 1); }
    tweens.forEach(t => t.step(dt * rush));
    if (glideV) {
      const atRest = !busyRound && !pulling && !landed;
      if (!glideV.on && !vidBlocked && glideV.ready('pilot-fly')) glideV.play(atRest && glideV.ready('pilot-idle') ? 'pilot-idle' : 'pilot-fly', { loop: true });
      else if (atRest && glideV.name === 'pilot-fly' && glideV.loop && idleT > 1.2 && glideV.ready('pilot-idle') && Math.abs(planeC.x - (sling.rest.x + 14)) < 4) glideV.play('pilot-idle', { loop: true });   // the wait clip arrived after the flight loop had started
      glideV.update();
      if (glideV.shown && !glideV.fitted) fitGlide();
      const on = glideV.shown && !vidBlocked; glideV.sp.visible = on; rig.view.visible = !on;
    }
    if (standV) { standV.update(); if (standV.sp.parent) standV.sp.visible = standV.shown && !vidBlocked && standV.sp.parent.visible !== false; }
    for (const V of [frogV, fxV, popV, guardV, queenV, waspV]) if (V) { V.update(); if (V.sp.parent) V.sp.visible = V.shown && !vidBlocked; }
    idleT += dt / 1000;
    // the camera follows the glider with a look-ahead
    if (busyRound) camTarget = Math.max(0, planeC.x - viewW * 0.34);
    cam = lerp(cam, camTarget, Math.min(1, dt / 160));
    world.x = -cam;
    if (busyRound && planeC.visible) camYT = Math.min(0, planeC.y + oy - (viewH - padW) * (skyMode ? 0.42 : 0.3)); else if (!skyMode) camYT = 0;
    camY = lerp(camY, camYT, Math.min(1, dt / 130));
    // zoom in around the beetle while a round is on, back out at rest; the beetle stays where the plain camera put her,
    // drawn a little toward the middle as the zoom grows, and the view never shows below the ground picture
    // v6.1: pulled back, the camera leans in on her (up to 8% at the last notch) and lets go with the shot. The same when
    // the PLAY button or autoplay pulls the band by itself (autoPull, throwOnce): most players press PLAY
    const autoK = busyRound ? autoPull : 0, pullK = pulling && pulling.L > 30 ? clamp((pulling.L - 30) / (NOTCH[2] - 30), 0, 1) : autoK;
    const pullZ = pullK > 0 && !api.reduced ? 1 + 0.08 * pullK : 1;
    const zt = busyRound && planeC.visible && !autoK ? flyZoom() : pullZ;
    zoom = lerp(zoom, zt, Math.min(1, dt / (pulling || autoK ? 240 : 450))); if (!busyRound && !pulling && Math.abs(zoom - 1) < 0.003) zoom = 1;
    const Z = zoom * zoomPunch, px = planeC.x - cam, py = planeC.y, sxN = px, syN = py + oy - camY;
    const kz = flyZoom() > 1.001 ? clamp((zoom - 1) / (flyZoom() - 1), 0, 1) : 0;
    let tx = sxN + (viewW * 0.4 - sxN) * 0.5 * kz, ty = syN + ((viewH - padW) * 0.5 - syN) * 0.6 * kz;
    if (Z > 1.001) ty = Math.max(ty, viewH - (1030 - py) * Z);       // only a zoom needs the floor guard (it hid the ground at Z = 1)
    rootC.scale.set(scale * Z); rootC.pivot.set(px, py); rootC.position.set(tx * scale, ty * scale);
    if (nightSky.visible) nightSky.y = skyTop - (skyMode ? 140 : 0) - camY * 0.05;      // the sky drifts a little as she climbs
    if (skyMode) {
      cloudsA.scroll(cam * 0.55 + idleT * 10); cloudsB.scroll(cam * 0.35 + idleT * 6);
      starsC.children.forEach(t => { const W = viewW + 200; t.x = ((t.wx * W - cam * 0.25) % W + W) % W - 100; t.y = t.wy + camY * 0.6; t.alpha = 0.5 + 0.5 * Math.sin(idleT * 2.4 + t.ph); });
      floorHud();
    }
    ground.scroll(cam); sky.scroll(cam * 0.04 + idleT * 5);       // v6: the painted sky only creeps; the single clouds do the drifting
    if (meadow) {
      const flying = busyRound && planeC.visible && !skyMode && planeC.parent === world;
      if (dt > 0) { heroVX = lerp(heroVX, flying ? (planeC.x - heroX0) / dt * 1000 : 0, Math.min(1, dt / 90)); heroX0 = planeC.x; }
      meadow.update(api.reduced ? Math.min(dt, 0.5) * 0.04 : dt * (rush < 1 ? rush : 1), cam, { x: planeC.x, y: planeC.y, vx: heroVX, on: flying && Math.abs(heroVX) > 60 });
      mdw.back.y = mdw.near.y = mdw.life.y = 0;
    }
    if (nightSky.visible) nightSky.x = viewW / 2 - Math.min(70, cam * 0.004) + Math.sin(idleT * 0.2) * 6;
    far.scroll(cam * 0.15 + Math.sin(idleT * 0.4) * 6); mid.scroll(cam * 0.42 + Math.sin(idleT * 0.7) * 10);
    // the giant plants pass rarely, and turn see-through while they cross in front of her
    { const SPAN = viewW * 2.6 + 1200, bx = planeC.x - cam; fgPieces.forEach((p, k) => { p.rotation = Math.sin(idleT * (0.8 + k * 0.1) + k) * 0.025;
      p.x = (((p.off * viewW * 2 - cam * 1.7) % SPAN) + SPAN) % SPAN - 500;
      p.alpha = busyRound ? clamp((Math.abs(p.x - bx) - 90) / 260, 0.22, 1) : 1; }); }
    near.scroll(cam * 0.82);
    // v4 (like Cut n Crash): in a day flight the pot rides just over the beetle
    if (rideHud && planeC.visible) {
      const q = scr(planeC.x, planeC.y), tx = clamp(q.x, 170, viewW - 170), ty = clamp(q.y - 175, 120, viewH - padW - 60), kk = Math.min(1, dt / 70);
      hud.num.x = lerp(hud.num.x, tx, kk); hud.num.y = lerp(hud.num.y, ty, kk); hud.bubble.x = hud.num.x; hud.bubble.y = hud.num.y - 2;
      hud.tail.x = hud.num.x + 165; hud.tail.y = hud.num.y; hud.wings.x = hud.num.x; hud.wings.y = hud.num.y - 72;
    }
    // items breathe while they wait (standard 5.3)
    // what is ahead of the beetle leans toward her as she comes near (a pull you can see before the pick), and glows bigger
    const mg = busyRound && planeC.visible ? Math.min(1, dt / 16) : 0;
    for (const s of itemsC.children) if (s.by !== undefined) {
      if (s.k0 === undefined) s.k0 = s.scale.x;
      if (mg) { const dx = planeC.x - s.x, dy = planeC.y - s.by, d = Math.hypot(dx, dy);
        if (d < 260) { const f = (s.decoy ? (s.missed ? 0 : 0.02) : 0.09) * (1 - d / 260) * mg; s.x += dx * f; s.by += dy * f; s.scale.set(s.k0 * (1 + 0.35 * (1 - d / 260))); } }
      s.y = s.by + Math.sin(idleT * 5.2 + s.ph) * 3; s.rotation = Math.sin(idleT * 4.2 + s.ph) * 0.12 + (s.wob || 0) * Math.sin(idleT * 18 + s.ph) * 0.6;
      if (s.halo && !s.halo.destroyed) { const h = s.halo; h.x = s.x; h.y = s.y; h.rotation += dt * 0.0011; h.scale.set(s.scale.x * h.k * (1 + 0.07 * Math.sin(idleT * 3 + s.ph))); }
    }
    if (busyRound && planeC.visible && !skyMode && planeC.parent === world && rootC.visible && !api.reduced && Math.abs(heroVX) > 250 && (trailT += dt) > 85) {
      trailT = 0; const p = spr('pollen'); p.scale.set(0.045 + Math.random() * 0.05); p.alpha = 0.75; p.x = planeC.x - 95 + Math.random() * 20; p.y = planeC.y + 18 + Math.random() * 26; world.addChildAt(p, world.getChildIndex(planeC));
      tween(p, { alpha: 0, y: p.y + 26 + Math.random() * 20, x: p.x - 30 }, 620, ease.out).then(() => { if (!p.destroyed) p.destroy(); });
    }
    tailFlies.forEach((f, k) => { f.x = -150 - k * 52 + Math.sin(idleT * 6 + f.ph) * 6; f.y = -18 + Math.cos(idleT * 7 + f.ph) * 8; });
    if (!busyRound && !pulling) { tags.forEach((t, k) => { t.y = sling.tipB.y - 90 + Math.sin(idleT * 2 + k) * 3; }); }

  }


  /* ---------- HONEY HEIST (2026-12-05, docs/בונוס-כוורת.md, direction A "inside the hive") ----------
   * The beetle is thrown into a wall of honeycomb, 5 rows x 6 cells. Every throw crosses it from left to right, one cell
   * per column (the book's path), smashing the sealed cells: pollen (a value), a jackpot sign (three of one win it) or royal
   * jelly (one more throw). A guard bee may stop a throw. Everything comes from the book's events; the scene only shows them. */
  const JPS = ['mini', 'minor', 'major', 'grand'], JPX = { mini: 10, minor: 50, major: 500, grand: 5000 };
  let hive = null;
  function hiveBuild() {
    const W = viewW, H = viewH - padW, wide = W > H * 1.05;
    const c = new PIX.Container(); c.scale.set(scale); app.stage.addChildAt(c, app.stage.getChildIndex(hudC));
    const bg = spr(wide ? 'hive-wide' : 'hive-tall'); bg.scale.set(Math.max(viewW / bg.texture.width, viewH / bg.texture.height) * 1.04); bg.x = viewW / 2; bg.y = viewH / 2; c.addChild(bg);
    const hv = { c, bg, W, H, wide, P: {}, cells: [] };
    // the four jackpot plaques: MINI .. GRAND left to right (a phone: GRAND on top, the three under it)
    const top = new PIX.Container(); c.addChild(top);
    const plaque = (j, x, y, w) => {
      const p = new PIX.Container(); p.x = x; p.y = y; top.addChild(p);
      const s = spr('jp-' + j); s.scale.set(w / s.texture.width); p.addChild(s);
      const h = s.height, g = j === 'grand' ? 0.1 : 0;
      const v = digits(JPX[j].toLocaleString('en-US').replace(/,/g, '') + 'x', j === 'mini' || j === 'minor' ? 'amber' : 'gold', h * 0.2); v.y = h * (0.06 + g * 0.5); fitW(v, w * 0.5); p.addChild(pill(v, h * 0.2 * v.scale.y), v);
      const slots = [];
      for (let k = 0; k < 3; k++) { const d = spr('coin-' + j); d.scale.set(h * 0.13 / d.texture.height); d.x = (k - 1) * h * 0.16; d.y = h * (0.25 + g * 0.4); d.alpha = 0.3; d.tint = 0x6a5a40; p.addChild(d); slots.push(d); }
      hv.P[j] = { c: p, s, slots, h, w, v };
      return h;
    };
    let boardTop;
    if (wide) {
      const pw = Math.min(W * 0.9 / 4.45, 340), gw = pw * 1.18, gap = pw * 0.06, total = pw * 3 + gw + gap * 3;
      let x = (W - total) / 2; const hs = {};
      for (const j of JPS) { const w = j === 'grand' ? gw : pw; hs[j] = w; x += w / 2; plaque(j, x, 0, w); x += w / 2 + gap; }
      const hg = hv.P.grand.h; JPS.forEach(j => { hv.P[j].c.y = 12 + hg / 2 + (j === 'grand' ? 0 : (hg - hv.P[j].h) * 0.25); });
      boardTop = 12 + hg + 4;
    } else {
      const gw = Math.min(W * 0.62, 420), pw = Math.min(W * 0.94 / 3.15, 330);
      const hg = plaque('grand', W / 2, 0, gw); hv.P.grand.c.y = 16 + hg / 2;
      ['mini', 'minor', 'major'].forEach((j, k) => { const h = plaque(j, W / 2 + (k - 1) * pw * 1.05, 0, pw); hv.P[j].c.y = 16 + hg + 4 + h / 2; });
      boardTop = 16 + hg + 8 + hv.P.mini.h;
    }
    // the board: pointy hexes, odd rows half a cell to the right; lower rows drawn over upper ones (the wax rim shows)
    const sideW = wide ? W * 0.19 : 0, under = wide ? 0 : 150;
    const availW = (W - sideW * 2) * 0.96, availH = H - boardTop - 20 - under;
    const cw = Math.min(availW / 5.95, availH / 4.1, 250), ch = cw * 260 / 241, dx = cw * 0.9, dy = ch * 0.7;
    const bd = new PIX.Container(); bd.x = W / 2; bd.y = boardTop + 10 + availH / 2 - ch * 0.04; c.addChild(bd);
    Object.assign(hv, { bd, cw, ch, dx, dy, ck: cw / 241 });
    hv.pos = (r, col) => ({ x: (col - 2.75 + (r % 2) * 0.5) * dx, y: (r - 2) * dy });
    for (let r = 0; r < 5; r++) {
      hv.cells.push([]);
      for (let col = 0; col < 6; col++) {
        const q = hv.pos(r, col), cl = new PIX.Container(); cl.x = q.x; cl.y = q.y; bd.addChild(cl);
        const s = spr('cell'); s.scale.set(hv.ck); cl.addChild(s); cl.seal = s; cl.ph = Math.random() * 6.28;
        hv.cells[r].push(cl);
      }
    }
    hv.fly = new PIX.Container(); bd.addChild(hv.fly);           // the beetle and everything that flies over the cells
    hv.fx = new PIX.Container(); c.addChild(hv.fx);
    // the counters: throws left (left of the board on a wide screen, under it on a phone) and the win so far
    const cnt = (label, x, y) => { const o = new PIX.Container(); o.x = x; o.y = y; c.addChild(o); const t = textSprite(label, 30); t.y = -58; o.addChild(t); o.num = new PIX.Container(); o.addChild(o.num); return o; };
    const cy = wide ? bd.y : H - under / 2 - 4;
    hv.throwsC = cnt('THROWS LEFT', wide ? sideW * 0.62 : W * 0.27, cy);
    hv.winC = cnt('HIVE WIN', wide ? W - sideW * 0.62 : W * 0.73, cy);
    hv.setThrows = (n, pop) => { hv.throwsC.num.removeChildren().forEach(o => o.destroy({ children: true })); hv.throwsC.num.addChild(digits(String(Math.max(0, n)), 'amber', 92));
      if (pop && !api.reduced) { hv.throwsC.num.scale.set(1.5); tween(hv.throwsC.num.scale, { x: 1, y: 1 }, 360, ease.back); } };
    hv.setWin = (h, pop) => { const x = h / 100; hv.winC.num.removeChildren().forEach(o => o.destroy({ children: true })); const d = digits(fmt(x) + 'x', MAT(x), 80); fitW(d, wide ? sideW * 1.05 : W * 0.42); hv.winC.num.addChild(d);
      if (pop && !api.reduced) { hv.winC.num.scale.set(1.25); tween(hv.winC.num.scale, { x: 1, y: 1 }, 280, ease.back); } };
    // the sealed cells glint now and then (the wax catches the light)
    hv.tick = { a: 0, step(dt) { this.a += dt; for (const row of hv.cells) for (const cl of row) if (cl.seal && !cl.open) cl.seal.tint = mixC(0xffffff, 0xfff0c0, 0.5 + 0.5 * Math.sin(this.a / 700 + cl.ph)); } };
    tweens.add(hv.tick);
    return hv;
  }
  // from a point in one container to another (the board, the plaques and the fx layer each have their own space)
  const hvTo = (from, x, y, to) => to.toLocal(from.toGlobal({ x, y }));
  // a dark pill behind a number, so amber digits read on the amber honey
  function pill(d, h) { const w = d.width, g = new PIX.Graphics().roundRect(-w / 2 - h * 0.28, -h * 0.62, w + h * 0.56, h * 1.24, h * 0.62).fill({ color: 0x2a1200, alpha: 0.72 }); g.x = d.x; g.y = d.y; return g; }
  function hiveShards(hv, x, y, k) {           // the wax breaks: shards and honey drops thrown out, falling
    if (api.reduced) return;
    const names = ['shard-1', 'shard-2', 'shard-3', 'shard-4', 'shard-2', 'shard-3', 'drop-1', 'drop-2', 'drop-2'];
    names.forEach(n => {
      const p = spr(n); p.scale.set(hv.ck * (n.startsWith('drop') ? 0.42 : 0.5) * k * (0.6 + Math.random() * 0.6)); p.x = x; p.y = y; p.rotation = Math.random() * 6.28; hv.fly.addChild(p);
      const a = -Math.PI / 2 + (Math.random() - 0.5) * 2.6, sp = (0.35 + Math.random() * 0.5) * k, vx = Math.cos(a) * sp + 0.15, vy = Math.sin(a) * sp, vr = (Math.random() - 0.5) * 0.02;
      const t = { a: 0, step(dt) { if (p.destroyed) { tweens.delete(t); return; } this.a += dt; p.x += vx * dt; p.y += (vy + 0.0016 * this.a) * dt; if (!n.startsWith('drop')) p.rotation += vr * dt;
        p.alpha = Math.max(0, 1 - Math.max(0, this.a - 500) / 500); if (this.a > 1000) { tweens.delete(t); p.destroy(); } } };
      tweens.add(t);
    });
  }
  function hiveRing(parent, x, y, k, tint = 0xffd77a) {
    if (api.reduced) return;
    const r = spr('fx-spark'); r.blendMode = 'add'; r.tint = tint; r.alpha = 0.9; r.x = x; r.y = y; r.scale.set(k * 0.15); parent.addChild(r);
    tween(r.scale, { x: k, y: k }, 320, ease.out); tween(r, { alpha: 0, rotation: 0.9 }, 360, ease.in).then(() => r.destroy());
  }
  // one cell smashed: the wax cracks, the open cell shows what it held
  function hiveSmash(hv, e, st) {
    const cl = hv.cells[e.r][e.c]; cl.open = true;
    const seal = cl.seal; cl.seal = null; seal.destroy();
    const o = spr('cell-open'); o.scale.set(hv.ck); cl.addChildAt(o, 0);
    if (!api.reduced) { cl.scale.set(1.12, 0.9); tween(cl.scale, { x: 1, y: 1 }, 300, ease.back); }
    hiveShards(hv, cl.x, cl.y, 1); hiveRing(hv.fly, cl.x, cl.y, 0.9);
    snd('play', 'acorn_crack', { pitch: 0.9 + Math.random() * 0.25 });
    const fy = -hv.ch * 0.06;
    if (e.k === 'v') {
      const x = e.v / 100, big = e.v >= 2500;
      const b = spr(big ? 'hpollen-1' : e.v >= 500 ? 'hpollen-3' : 'hpollen-2'); b.scale.set(hv.cw * (big ? 0.5 : e.v >= 500 ? 0.48 : 0.4) / b.texture.width); b.y = fy - hv.ch * 0.08; cl.addChild(b);
      const dh = hv.cw * (big ? 0.3 : 0.26), d = digits(String(x) + 'x', MAT(x), dh); d.y = fy + hv.ch * 0.2; const pl = pill(d, dh); cl.addChild(pl, d);
      [b, pl, d].forEach(s => { if (!api.reduced) { const k = s.scale.x; s.scale.set(k * 0.2); tween(s.scale, { x: k, y: k }, 340, ease.back); } });
      snd('play', big ? 'gold_chime' : 'pollen_pop', { pitch: 1 + Math.min(0.5, x / 50) });
      if (big) { shake(0.4); hiveRing(hv.fly, cl.x, cl.y, 1.6, 0xfff0a0); }
      st.pot = e.pot; hv.setWin(st.bank + st.pot, true);
    } else if (e.k === 'jelly') {
      const jl = spr('jelly'); jl.scale.set(hv.cw * 0.36 / jl.texture.width); jl.y = fy; cl.addChild(jl);
      snd('play', 'dew_plink', { pitch: 1.2 }); hiveRing(hv.fly, cl.x, cl.y, 1.2, 0xfff4c0);
      if (e.add) {                                       // a copy flies to the throws counter, which takes one more
        const f = spr('jelly'), q = hvTo(cl, 0, fy, hv.fx); f.scale.set(jl.scale.x * hv.bd.scale.x); f.x = q.x; f.y = q.y; hv.fx.addChild(f);
        const t = hvTo(hv.throwsC, 0, 0, hv.fx);
        tween(f, { x: t.x, y: t.y }, 620, ease.inOut).then(() => { f.destroy(); st.left += 1; hv.setThrows(st.left, true); snd('play', 'wing_flutter', { pitch: 1.3 });
          const p = textSprite('+1 THROW', 34); const q2 = hvTo(hv.throwsC, 0, -110, hv.fx); p.x = q2.x; p.y = q2.y; hv.fx.addChild(p); tween(p, { y: p.y - 50 }, 900, ease.out); wait(700).then(() => tween(p, { alpha: 0 }, 300)).then(() => p.destroy()); });
      }
    } else if (e.k === 'jp') {
      const cn = spr('coin-' + e.j); cn.scale.set(hv.cw * 0.6 / cn.texture.width); cn.y = fy; cl.addChild(cn);
      if (!api.reduced) { const k = cn.scale.x; cn.scale.set(k * 0.2); tween(cn.scale, { x: k, y: k }, 340, ease.back); }
      snd('play', 'gold_chime', { pitch: 0.85 + JPS.indexOf(e.j) * 0.08 });
      // a copy flies up into its slot on the plaque; two of three makes the plaque tremble (one more wins it)
      const P = hv.P[e.j], slot = P.slots[e.have - 1], f = spr('coin-' + e.j), q = hvTo(cl, 0, fy, hv.fx), t = hvTo(P.c, slot.x, slot.y, hv.fx);
      f.scale.set(cn.scale.x * hv.bd.scale.x); f.x = q.x; f.y = q.y; hv.fx.addChild(f);
      const k1 = slot.height / f.texture.height * P.c.scale.y;
      st.flying = (st.flying || 0) + 1;
      return Promise.all([tween(f, { x: t.x, y: t.y }, 560, ease.inOut), tween(f.scale, { x: k1, y: k1 }, 560, ease.inOut)]).then(() => {
        f.destroy(); st.flying--; slot.alpha = 1; slot.tint = 0xffffff; const k = slot.scale.x;
        if (!api.reduced) { slot.scale.set(k * 1.7); tween(slot.scale, { x: k, y: k }, 360, ease.back); }
        hiveRing(P.c, slot.x, slot.y, 0.5); snd('play', 'notch_click', { pitch: 1.3 });
        if (e.have === 2 && !api.reduced) { P.near = true; }
      });
    }
    return Promise.resolve();
  }
  // three signs of one jackpot: the plaque comes to the middle, big, the coins rain
  async function hiveJackpot(hv, e) {
    const P = hv.P[e.j], L = new PIX.Container(); hudC.addChild(L); P.near = false;
    const dim = new PIX.Graphics().rect(0, 0, viewW, viewH).fill({ color: 0x1a0c00 }); dim.alpha = 0; L.addChild(dim); tween(dim, { alpha: 0.6 }, 260);
    const grand = e.j === 'grand';
    snd('moment', 'big'); snd('play', grand ? 'max_win' : e.j === 'major' ? 'tier_hit_4' : 'tier_hit_3'); shake(grand ? 1 : 0.7);
    // social mode (Stake.us wording): no JACKPOT! picture, the prize's name in the game's lettering instead
    const cap = api.social ? textSprite(e.j.toUpperCase() + ' PRIZE!', 64) : spr('cap-jackpot'); cap.x = viewW / 2; cap.y = viewH * 0.2; L.addChild(cap); const ck = api.social ? 0.5 : Math.min(0.75, viewW * 0.8 / cap.texture.width); cap.scale.set(ck * 2.2); cap.alpha = 0;
    tween(cap, { alpha: 1 }, 220); tween(cap.scale, { x: ck, y: ck }, 520, ease.back);
    const big = new PIX.Container(), s = spr('jp-' + e.j), pk = Math.min(viewW * 0.5, 620) / s.texture.width; s.scale.set(pk); big.addChild(s);
    const d = digits(String(e.pay / 100) + 'x', 'gold', s.height * 0.22); d.y = s.height * (0.08 + (grand ? 0.05 : 0)); fitW(d, s.width * 0.55); big.addChild(d);
    const q = hvTo(P.c, 0, 0, hudC); big.x = q.x; big.y = q.y; big.scale.set(P.w / s.width); L.addChild(big);
    tween(big, { x: viewW / 2, y: viewH * 0.52 }, 520, ease.out); tween(big.scale, { x: 1, y: 1 }, 620, ease.back);
    // the rain of its coins
    const rain = { a: 0, n: 0, step(dt) { this.a += dt; while (this.n * 45 < this.a && this.a < 2000 && !api.reduced) { this.n++;
      const c = spr('coin-' + e.j); c.scale.set(0.18 + Math.random() * 0.2); c.x = viewW / 2 + (Math.random() - 0.5) * 200; c.y = viewH * 0.55; L.addChildAt(c, 1);
      const vx = (Math.random() - 0.5) * 1.3, vy = -(1.2 + Math.random() * 0.9); c.t = 0;
      const ct = { step(dt2) { if (c.destroyed) { tweens.delete(ct); return; } c.t += dt2; c.x += vx * dt2 * 0.6; c.y += (vy + 0.0022 * c.t) * dt2 * 0.6; c.rotation += 0.004 * dt2; if (c.t > 2600) { tweens.delete(ct); c.destroy(); } } }; tweens.add(ct); } } };
    tweens.add(rain);
    skipCelebration = false;
    for (let t = 0; t < (grand ? 3400 : 2300) && !skipCelebration; t += 50) await wait(50);
    skipCelebration = false; tweens.delete(rain);
    // the plaque goes home, lit for good
    await Promise.all([tween(big, { x: q.x, y: q.y }, 420, ease.inOut), tween(big.scale, { x: P.w / s.width, y: P.w / s.width }, 420, ease.inOut), tween(cap, { alpha: 0 }, 300), tween(dim, { alpha: 0 }, 420)]);
    L.destroy({ children: true });
    P.won = true; P.c.rotation = 0; hiveRing(P.c, 0, 0, 2.2); snd('moment', null);
    // won for good: the plaque glows (its own picture drawn again, added, breathing)
    const glow = new PIX.Sprite(P.s.texture); glow.anchor.set(0.5); glow.scale.copyFrom(P.s.scale); glow.blendMode = 'add'; glow.alpha = 0.3; P.c.addChildAt(glow, 1); P.glow = glow;
    const gt = { a: 0, step(dt) { if (glow.destroyed) { tweens.delete(gt); return; } this.a += dt; glow.alpha = 0.22 + 0.16 * Math.sin(this.a / 380); } }; tweens.add(gt);
  }
  // every cell open: the whole hive win doubles
  async function hiveFull(hv, e, st) {
    snd('moment', 'big'); snd('play', 'tier_hit_4'); shake(0.8);
    for (const row of hv.cells) for (const cl of row) { const d = Math.hypot(cl.x, cl.y); wait(d * 0.6).then(() => { hiveRing(hv.fly, cl.x, cl.y, 1.1, 0xfff0a0); if (!api.reduced) { cl.scale.set(1.15); tween(cl.scale, { x: 1, y: 1 }, 320, ease.back); } }); }
    const cap = spr('cap-fullhive'); cap.x = viewW / 2; cap.y = viewH * 0.32; hudC.addChild(cap); const ck = Math.min(0.75, viewW * 0.8 / cap.texture.width); cap.scale.set(0.05);
    await tween(cap.scale, { x: ck, y: ck }, 480, ease.back);
    const two = digits('x2', 'gold', 130); two.x = viewW / 2; two.y = viewH * 0.48; hudC.addChild(two); two.scale.set(0.1); tween(two.scale, { x: 1, y: 1 }, 420, ease.back);
    await wait(700);
    const w = hvTo(hv.winC, 0, 0, hudC);
    await Promise.all([tween(two, { x: w.x, y: w.y, alpha: 0.3 }, 520, ease.in), tween(two.scale, { x: 0.4, y: 0.4 }, 520, ease.in)]);
    two.destroy({ children: true }); st.pot = e.pot; hv.setWin(st.bank + st.pot, true); snd('play', 'gold_chime');
    skipCelebration = false;
    for (let t = 0; t < 1200 && !skipCelebration; t += 50) await wait(50);
    skipCelebration = false;
    await tween(cap, { alpha: 0 }, 300); cap.destroy();
  }
  // the guard bee: she flies out in front of the next cell and stabs; the beetle is knocked out of the wall
  async function hiveGuard(hv, e) {
    const q = hv.pos(e.r, e.c), H2 = hv.ch * 1.5;
    let g, useV = !!(guardV && guardV.ready('guard-stab'));
    if (useV) {
      const G = guardV.G; g = guardV.sp; g.anchor.set((G.box[0] + G.box[2]) / 2 / G.w, (G.box[1] + G.box[3]) / 2 / G.h);
      const k = H2 / (G.box[3] - G.box[1]); g.scale.set(-k, k); g.alpha = 1; hv.fly.addChild(g); guardV.play('guard-stab', { at: 2.3, rate: 1.5 });
    } else { g = spr('guard'); const k = H2 / g.texture.height; g.scale.set(-k, k); hv.fly.addChild(g); }
    g.x = q.x + hv.dx * 2; g.y = q.y - hv.ch * 1.6;
    snd('play', 'wing_flutter', { pitch: 0.7 });
    await tween(g, { x: q.x + hv.dx * 0.15, y: q.y - hv.ch * 0.1 }, 300, ease.out);
    return g;
  }
  // one throw: the book's path through the columns, cell by cell
  async function hiveThrow(hv, t, path, ctx, st) {
    const bee = path.find(e => e.type === 'bee'), cols = path.filter(e => e.type === 'cell' || e.type === 'pass');
    const left = -hv.bd.x - 180, startY = hv.pos(t.r, 0).y - hv.ch * 0.5;
    planeC.x = left; planeC.y = startY; planeC.rotation = 0; planeC.visible = true;
    const pts = [{ x: left, y: startY }];
    cols.forEach(e => pts.push(hv.pos(e.r, e.c)));
    let stopAt = null;
    if (bee) { const q = hv.pos(bee.r, bee.c); stopAt = { x: q.x - hv.dx * 0.62, y: q.y }; pts.push(stopAt); }
    else { const l = pts[pts.length - 1]; pts.push({ x: l.x + hv.dx * 1.2, y: l.y - hv.ch * 0.6 }, { x: hv.W - hv.bd.x + 260, y: l.y - hv.ch * 2.2 }); }
    rig.play('launch', { track: 1 }); rig.play('fly', { loop: true, mix: 0.2 });
    snd('play', 'release_twang'); snd('play', 'launch_whoosh', { at: 0.05 });
    const follow = flightDriver(pts, hv.dx / 250, 0.8); tweens.add(follow);
    const jobs = [];
    for (let k = 0; k < cols.length; k++) {
      await follow.reach(k + 1 - 0.3);
      const e = cols[k], i = path.indexOf(e);
      if (e.type === 'pass') { hiveRing(hv.fly, pts[k + 1].x, pts[k + 1].y, 0.5, 0xfff4c0); snd('play', 'notch_click', { pitch: 0.8, gain: 0.5 }); continue; }
      follow.k = 0.35; follow.ease(1, 280);                       // the hit: she bites into the wax and pushes through
      rig.play('grab', { track: 1 });
      jobs.push(hiveSmash(hv, e, st));
      for (let m = i + 1; m < path.length && (path[m].type === 'jackpot' || path[m].type === 'fullhive'); m++) {
        const x = path[m];
        follow.ease(0.12, 200);
        await Promise.all(jobs);
        if (x.type === 'jackpot') { await hiveJackpot(hv, x); st.pot = x.pot; hv.setWin(st.bank + st.pot, true); showWin(ctx, st.bank + st.pot); }
        else await hiveFull(hv, x, st);
        follow.ease(1, 400);
      }
      showWin(ctx, st.bank + st.pot);
    }
    if (bee) {
      await follow.reach(cols.length + 1 - 0.9);
      follow.ease(0.25, 260);
      const g = await hiveGuard(hv, bee);
      await follow.reach(cols.length + 1 - 0.05);
      tweens.delete(follow);
      await wait(useGuardV() ? 260 : 120);
      // the stab: a flash, she is thrown back and tumbles down out of the wall
      snd('play', 'tear_rip'); snd('play', 'spit_pop'); shake(0.6); rig.play('flinch', { track: 1 }); hiveRing(hv.fly, planeC.x + hv.dx * 0.3, planeC.y, 1.2, 0xffffff);
      if (!(guardV && g === guardV.sp) && !api.reduced) { const x0 = g.x; tween(g, { x: x0 - hv.dx * 0.35 }, 110, ease.out).then(() => tween(g, { x: x0 }, 300, ease.inOut)); }
      await Promise.all([tween(planeC, { x: planeC.x - hv.dx * 0.8, rotation: -0.9 }, 380, ease.out), tween(planeC, { y: planeC.y - hv.ch * 0.4 }, 380, ease.out)]);
      await tween(planeC, { y: hv.H - hv.bd.y + 200, rotation: -2.2 }, 620, ease.in);
      const gy = g.y;
      await wait(250);
      await tween(g, { x: g.x + hv.dx * 2.5, y: gy - hv.ch * 2.4, alpha: 0 }, 520, ease.in);
      if (guardV && g === guardV.sp) guardV.detach(); else g.destroy();
    } else {
      await follow.reach(pts.length - 1);
      tweens.delete(follow);
    }
    await Promise.all(jobs);
    while (st.flying > 0) await wait(50);
    planeC.visible = false;
  }
  const useGuardV = () => !!(guardV && guardV.sp.parent);
  // the way in: a curtain of honey runs down over the screen, the hive is behind it
  async function honeyCurtain(on) {
    const c = new PIX.Container(), t = tex['honey-curtain'];
    if (!t) { const g = new PIX.Graphics().rect(0, 0, viewW, viewH).fill({ color: 0xf0a020 }); c.addChild(g); c.outY = viewH; hudC.addChild(c); if (on) { c.y = -viewH; await tween(c, { y: 0 }, 420, ease.in); } return c; }
    // the picture: honey down to about 0.58 of its height, drips below. A second copy, upside down, sits on top of it, so
    // the sheet of honey is tall enough to cover any screen and its seam does not show.
    const SOLID = 0.56, k = Math.max(viewW * 1.05 / t.width, viewH / 1.5 / t.height), hk = t.height * k;
    const a = new PIX.Sprite(t); a.anchor.set(0.5, 0); a.scale.set(k); a.x = viewW / 2;
    const b = new PIX.Sprite(t); b.anchor.set(0.5, 0); b.scale.set(k, -k); b.x = viewW / 2;      // mirrored: it takes up -hk..0
    c.addChild(b, a); hudC.addChild(c);
    const cover = viewH - SOLID * hk + 6;                    // the honey reaches the bottom edge, the drips hang below it
    c.outY = viewH + hk + 30;                                // where it has run off the screen
    if (on) { c.y = -hk - 20; snd('play', 'slide_grass', { pitch: 0.6 }); await tween(c, { y: cover }, 620, ease.in); return c; }
    c.y = cover; return c;
  }
  async function hiveIntro(hv, throws, natural) {
    const cap = spr('cap-honey'), ck = Math.min(0.8, viewW * 0.84 / cap.texture.width); cap.scale.set(0.1); cap.x = viewW / 2; cap.y = viewH * 0.24; hudC.addChild(cap);
    snd('moment', 'feature'); snd('play', 'night_start', { pitch: 1.2 });
    const dim = new PIX.Graphics().rect(0, 0, viewW, viewH).fill({ color: 0x1a0c00 }); dim.alpha = 0.55; hudC.addChildAt(dim, hudC.getChildIndex(cap));
    await tween(cap.scale, { x: ck, y: ck }, 500, ease.back);
    const lines = [textSprite(natural ? 'The queen leads you into her hive' : 'Smash the honey cells with every throw', 34), textSprite('Pollen  ·  prize signs  ·  royal jelly (+1 throw)', 30),
      textSprite('Three matching signs win that prize. Open all 30 cells: FULL HIVE x2', 28), textSprite(throws + ' THROWS  ·  PRESS PLAY TO CONTINUE', 24)];
    lines.forEach((t, k) => { t.x = viewW / 2; t.y = viewH * 0.24 + cap.height / 2 + 40 + k * 48; t.alpha = 0; fitW(t, viewW * 0.92); hudC.addChild(t); tween(t, { alpha: 1 }, 300); });
    skipCelebration = false;
    for (let t = 0; t < 3000 && !skipCelebration; t += 50) await wait(50);
    skipCelebration = false;
    await Promise.all([tween(cap, { alpha: 0 }, 300), tween(dim, { alpha: 0 }, 300), ...lines.map(t => tween(t, { alpha: 0 }, 300))]);
    cap.destroy(); dim.destroy(); lines.forEach(t => t.destroy()); snd('moment', null);
  }
  async function hiveTotal(ctx, thrown, opened) {
    const c = new PIX.Container(); hudC.addChild(c);
    const dim = new PIX.Graphics().rect(0, 0, viewW, viewH).fill({ color: 0x1a0c00 }); dim.alpha = 0; c.addChild(dim); tween(dim, { alpha: 0.65 }, 300);
    const cap = spr('cap-honey'); cap.scale.set(Math.min(0.6, viewW * 0.7 / cap.texture.width)); cap.x = viewW / 2; cap.y = viewH * 0.2; c.addChild(cap);
    const t1 = textSprite('TOTAL WIN', 44); t1.x = viewW / 2; t1.y = viewH * 0.36; c.addChild(t1);
    const xs = ctx.winX / ctx.cost, d = digits(fmt(xs) + 'x', MAT(xs), 120); fitW(d, viewW * 0.7); d.x = viewW / 2; d.y = viewH * 0.5; c.addChild(d);
    const t2 = textSprite(thrown + (thrown === 1 ? ' THROW' : ' THROWS') + '  ·  ' + opened + ' OF 30 CELLS', 30); t2.x = viewW / 2; t2.y = viewH * 0.62; c.addChild(t2);
    [cap, t1, d, t2].forEach((o, k) => { const sx = o.scale.x, sy = o.scale.y; o.scale.set(0.05); setTimeout(() => { if (!o.destroyed) tween(o.scale, { x: sx, y: sy }, 420, ease.back); }, k * 120); });
    snd('play', 'night_start', { pitch: 1.2 });
    skipCelebration = false;
    for (let t = 0; t < 2600 && !skipCelebration; t += 50) await wait(50);
    skipCelebration = false;
    await tween(c, { alpha: 0 }, 300); c.destroy({ children: true });
  }
  // the whole bonus, from its 'hive' event to 'hend'
  async function hiveRound(evs, ctx, natural) {
    await lateArt;
    let j = 0; const head = evs[j++];
    vidLoadAll(['guard-stab']);
    const curtain = await honeyCurtain(true);
    const hv = hiveBuild(); hive = hv;
    rootC.visible = skyC.visible = false; hud.bubble.visible = hud.num.visible = false; hudTail(1); hudWings(0);
    { const appEl = document.getElementById('lzApp'); if (appEl) appEl.classList.add('sb-bonus'); }
    hv.bd.addChild(planeC); planeC.scale.set(hv.cw * 1.05 / 300); planeC.visible = false; planeC.rotation = 0;
    const st = { bank: head.bank, pot: 0, left: head.throws, flying: 0 };
    hv.setThrows(st.left); hv.setWin(st.bank);
    await tween(curtain, { y: curtain.outY ?? viewH }, 820, ease.in); curtain.destroy({ children: true });
    await hiveIntro(hv, head.throws, natural);
    let thrown = 0, opened = 0;
    while (j < evs.length && evs[j].type === 'throw') {
      const t = evs[j++], path = [];
      while (j < evs.length && evs[j].type !== 'tend') path.push(evs[j++]);
      j++;                                                  // 'tend'
      st.left = t.throws - t.n - 1; hv.setThrows(st.left, true);
      // a jelly in this throw adds to the throws left when it lands on the counter (hiveSmash), so start from the throw's own count
      await hiveThrow(hv, t, path, ctx, st);
      opened += path.filter(e => e.type === 'cell').length; thrown++;
      await wait(250);
    }
    hv.thrown = thrown; hv.opened = opened;
    showWin(ctx, st.bank + st.pot);
    return hv;
  }
  async function hiveClose(hv) {
    const curtain = await honeyCurtain(true);
    tweens.delete(hv.tick);
    world.addChildAt(planeC, world.getChildIndex(sling.lip)); planeC.scale.set(1); planeC.rotation = 0; planeC.visible = true;
    planeC.x = sling.rest.x + 20; planeC.y = sling.rest.y - 40; cam = camTarget = 0; camY = camYT = 0;
    [guardV, queenV, waspV].forEach(V => { if (V) V.detach(); }); itemsC.removeChildren(); fxC.removeChildren().forEach(c => c.destroy());
    hv.c.destroy({ children: true }); hive = null;
    rootC.visible = skyC.visible = true; hud.bubble.visible = hud.num.visible = true;
    { const appEl = document.getElementById('lzApp'); if (appEl) appEl.classList.remove('sb-bonus'); }
    await tween(curtain, { y: curtain.outY ?? viewH }, 820, ease.in); curtain.destroy({ children: true });
  }
  // the queen in a day flight: she takes the beetle's glider by the hand and leads it away (to the hive)
  async function queenCatch(it, wp) {
    snd('play', 'gold_chime'); snd('play', 'wing_flutter', { pitch: 1.2 }); shake(0.45); rig.play('grab', { track: 1 });
    burst('fx-spark', wp.x, wp.y - 20, 0.9); ring(wp.x, wp.y, 1.2);
    const q = scr(wp.x, wp.y), hi = textSprite('THE QUEEN!', 54); hi.x = q.x; hi.y = Math.max(200, q.y - 160); hudC.addChild(hi); hi.scale.set(0.3);
    tween(hi.scale, { x: 1, y: 1 }, 300, ease.back); tween(hi, { y: hi.y - 70 }, 1300, ease.out); wait(1000).then(() => tween(hi, { alpha: 0 }, 300)).then(() => hi.destroy());
    const s = it && it.list[0];
    if (s && !s.destroyed) {                               // she flies just ahead of the glider, leading it
      s.by = undefined;
      const lead = { step() { if (s.destroyed) { tweens.delete(lead); return; } s.x = lerp(s.x, planeC.x + 150, 0.08); s.y = lerp(s.y, planeC.y - 90, 0.08); } };
      tweens.add(lead); s.lead = lead;
    }
  }

  function replayCard() {
    const box = api.$('lzReplay'); if (!box) return;
    const draw = () => {
      const S = window.LZ && window.LZ.state, d = S && S.replayData;
      if (!d) return;
      const amount = S.amount, cost = Number(d.costMultiplier) || 1, x = Number(d.payoutMultiplier) || 0;
      const rows = api.social
        ? [['Base Play', api.money(amount)], ['Feature Multiplier', cost + '×'], ['Total Play Worth', api.money(Math.round(amount * cost))], ['Final Multiplier', api.fmtX(x)], ['Total Win', api.winMoney(Math.round(amount * x))]]
        : [['Base Bet', api.money(amount)], ['Cost Multiplier', cost + '×'], ['Total Bet Cost', api.money(Math.round(amount * cost))], ['Payout Multiplier', api.fmtX(x)], ['Total Win', api.winMoney(Math.round(amount * x))]];
      const mode = (api.$('lzRpMode') || {}).textContent || '';
      box.innerHTML = '<dl class="lz-facts"><dt>Mode</dt><dd>' + mode + '</dd>' + rows.map(([k, v]) => '<dt>' + k + '</dt><dd>' + v + '</dd>').join('') + '</dl>';
    };
    // draw the moment the shell fills its card (it writes the result last), so no one ever sees the shell's version
    let done = false;
    const go = () => { if (done || !(window.LZ && window.LZ.state && window.LZ.state.replayData) || !/[0-9]/.test((api.$('lzRpMult') || {}).textContent || '')) return; done = true; mo.disconnect(); clearInterval(t); draw(); };
    const mo = new MutationObserver(go); mo.observe(box, { childList: true, subtree: true, characterData: true });
    const t = setInterval(go, 20);
  }

  /* ---------- the intro (standard 8.3): the band is the loading bar ---------- */
  function buildIntro() {
    const box = api.$('lzIntroCards'), intro = api.$('lzIntro'), bar = api.$('lzIntroBar'), play = api.$('lzIntroPlay');
    if (!box || !intro) return;
    const sign = (img, title, text) => `<div class="sb-sign"><i style="background-image:url('${ART[img]}')"></i><div><b>${title}</b><span>${text}</span></div></div>`;
    const vol = (name, n) => `<span>${name} ${[0, 1, 2].map(k => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span>`;
    box.innerHTML = '<div class="sb-sling"><i class="back"></i><i class="band"></i><i class="pilot"></i><i class="front"></i></div>'
      + '<div class="sb-signs">'
      + sign('v-pull', 'PULL TO PICK', 'Three notches on the band: HOP, GLIDE or FULL SEND')
      + sign('v-firefly', 'FIREFLIES', 'Each one on the tail doubles what comes after it')
      + sign('v-night', 'NIGHT FLIGHT', '3 golden wings: the night band throws you to the stars. Higher is worth more')
      + sign('v-frog', 'MIND THE FROG', 'Sparrows tear half off. On FULL SEND the frog ends the flight')
      + '<div class="sb-vol">Volatility ' + vol('HOP', 1) + vol('GLIDE', 2) + vol('FULL SEND', 3) + '</div></div>';
    box.hidden = false; box.classList.add('sb-on');
    // the title screen (2026-11-28): painted key art, and on a wide screen it lives (a looping clip; the phone keeps the
    // tall picture). The clip is muted and only decorative.
    intro.classList.add('sb-key');
    if (window.matchMedia && matchMedia('(min-aspect-ratio: 1/1)').matches && !api.reduced) {
      const v = document.createElement('video'); v.className = 'sb-intro-video'; v.muted = true; v.loop = true; v.autoplay = true;
      v.setAttribute('playsinline', ''); v.setAttribute('aria-hidden', 'true'); v.poster = 'intro/key-wide.webp'; v.preload = 'none';
      intro.insertBefore(v, intro.firstChild);
      // the clip comes a second after the game is ready, so it never adds to the first load (standard 11.2; HQ 28.11)
      const go = () => setTimeout(() => { if (!intro.hidden && !intro.classList.contains('out')) { v.src = 'video/intro.mp4'; v.play().catch(() => {}); } }, 1000);
      if (!play.disabled) go(); else new MutationObserver((l, o) => { if (!play.disabled) { o.disconnect(); go(); } }).observe(play, { attributes: true, attributeFilter: ['disabled'] });
      new MutationObserver((l, o) => { if (intro.hidden || intro.classList.contains('out')) { o.disconnect(); setTimeout(() => { v.pause(); v.removeAttribute('src'); v.load(); }, 900); } })
        .observe(intro, { attributes: true, attributeFilter: ['hidden', 'class'] });
    }
    // DON'T SHOW AGAIN (kept in this browser only)
    let skip = false;
    try { skip = localStorage.getItem('sb-skip-intro') === '1'; } catch (e) { /* private mode */ }
    const lab = document.createElement('label'); lab.className = 'sb-again';
    lab.innerHTML = '<input type="checkbox"' + (skip ? ' checked' : '') + "> DON'T SHOW AGAIN";
    lab.querySelector('input').addEventListener('change', e => { try { localStorage.setItem('sb-skip-intro', e.target.checked ? '1' : '0'); } catch (err) { /* ignore */ } });
    play.insertAdjacentElement('afterend', lab);
    play.setAttribute('aria-label', 'Play');
    // the band follows the shell's loading bar
    const sling = box.querySelector('.sb-sling');
    const sync = () => { const m = /scaleX\(([\d.]+)\)/.exec(bar.style.transform || ''); sling.style.setProperty('--sb-pull', m ? m[1] : 0); };
    new MutationObserver(sync).observe(bar, { attributes: true, attributeFilter: ['style'] }); sync();
    // with DON'T SHOW AGAIN ticked, the game starts by itself once it is ready
    if (skip) new MutationObserver((l, o) => { if (!play.disabled) { o.disconnect(); setTimeout(() => play.click(), 150); } }).observe(play, { attributes: true, attributeFilter: ['disabled'] });
  }

  /* ---------- rules (social wording only, numbers from math/game.mjs) ---------- */
  const RULES = `
<h3>How to play</h3>
<p>Pull the beetle back on the slingshot and let go. Two things are picked by the pull, and together they pick one of 15 ways to fly. All 15 are played for 1× the play amount.</p>
<p><b>How far you pull</b> (three notches): <b>HOP</b>, <b>GLIDE</b> or <b>FULL SEND</b>. <b>The angle</b> picks a lane of sky: <b>FLOWERS</b> (the flattest pull), <b>LOW</b>, <b>MIDDLE</b>, <b>HIGH</b> or <b>CLOUDS</b> (the steepest). The lane is shown while you pull, and on the five steps under the notches, where it can also be tapped. You can also press PLAY: the beetle pulls back to the notch and the lane that are selected.</p>
<p>The lanes are not a skill. Every lane returns the same 96.30% over time; they only change what the sky holds. Low lanes hold more small things, more wasps and rain, and in FULL SEND a little more of the frog. High lanes hold fewer small things but more golden seeds, fireflies, pollen rings and sparrows. The result of a play is decided when it starts.</p>
<h3>In the air</h3>
<p>The flight passes a number of stretches of meadow. On each stretch the glider meets at most one thing. <b>Everything she collects, and every pollen ring she flies through, carries her one stretch further</b> (up to 14 stretches in HOP, 22 in GLIDE and 30 in FULL SEND).</p>
<table>
<tr><td><img src="${ART['pollen']}" alt="">Pollen arc</td><td>3 to 7 pollen balls, each worth 0.02× the play amount</td></tr>
<tr><td><img src="${ART['dew']}" alt="">Dew drop</td><td>0.10×</td></tr>
<tr><td><img src="${ART['seed']}" alt="">Dandelion seed</td><td>0.25×</td></tr>
<tr><td><img src="${ART['seed-gold']}" alt="">Golden seed</td><td>5×</td></tr>
<tr><td><img src="${ART['ring-2']}" alt="">Pollen ring</td><td>Multiplies everything collected so far in the flight: ×2, ×3 or ×5</td></tr>
<tr><td><img src="${ART['firefly']}" alt="">Firefly</td><td>Clings to the tail and doubles everything collected after it (×2, ×4, ×8 …)</td></tr>
<tr><td><img src="${ART['wing']}" alt="">Golden wing</td><td>Collect 3 in one flight to start NIGHT FLIGHT at once</td></tr>
<tr><td><img src="${ART['queen']}" alt="">Queen bee</td><td>Very rare. She leads the glider into her hive: HONEY HEIST starts at once, and the total collected so far is kept</td></tr>
<tr><td><img src="${ART['wasp']}" alt="">Wasp</td><td>Snatches a third of the collected total (rounded down to 0.01×); the flight goes on</td></tr>
<tr><td><img src="${ART['dew']}" alt="">Raindrop</td><td>Washes off the last thing collected (its whole value); the flight goes on</td></tr>
<tr><td><img src="${ART['sparrow-2']}" alt="">Sparrows</td><td>GLIDE and FULL SEND only: half of the collected total falls off, the flight goes on</td></tr>
<tr><td><img src="${ART['frog-new']}" alt="">Frog</td><td>FULL SEND only: the frog catches the glider and the flight ends with no win</td></tr>
</table>
<p>When the stretches run out the glider lands and slides; it may crack 0 to 2 acorns, each worth 0.05×. Every value is multiplied by the fireflies on the tail. The total is then won.</p>
<h3>NIGHT FLIGHT</h3>
<p>One long flight at night, in <b>3 gusts</b>. The strong night band throws the beetle up to the stars, and the night wind carries her up and down between three floors of sky. When a gust runs out, the next one lifts her one floor higher than where she is, and she flies on.</p>
<p>Everything collected is worth the floor it is collected on:</p>
<table>
<tr><td>STARS</td><td>×3</td></tr>
<tr><td>CLOUDS</td><td>×2</td></tr>
<tr><td>MEADOW</td><td>×1</td></tr>
</table>
<p>On every stretch the wind may take her one floor up or one floor down, or keep her where she is. Every gust pulls up a little harder than the one before.</p>
<p>The night values, before the floor:</p>
<table>
<tr><td><img src="${ART['pollen']}" alt="">Pollen arc</td><td>3 to 7 pollen balls, each worth 0.1×</td></tr>
<tr><td><img src="${ART['dew']}" alt="">Dew drop</td><td>0.5×</td></tr>
<tr><td><img src="${ART['seed']}" alt="">Dandelion seed</td><td>1×</td></tr>
<tr><td><img src="${ART['seed-gold']}" alt="">Golden seed</td><td>10×</td></tr>
</table>
<p>Fireflies stay on the tail from gust to gust. The total of each gust is kept when the gust ends. The frog can only reach the meadow floor; it snatches only that gust's total, and the flight goes on. A golden wing at night adds one more gust (at most 8). There are no acorns at night.</p>
<p>NIGHT FLIGHT can also be started instantly for 80× the play amount, and SUPER NIGHT for 320×: the same, starting with two fireflies on the tail (×4).</p>
<h3>HONEY HEIST</h3>
<p>The beetle is thrown into a wall of honeycomb: 5 rows of 6 sealed cells. The bonus starts with <b>4 throws</b>. Every throw crosses the wall from left to right, one cell in each column, moving at most one row up or down from column to column, and smashes every sealed cell it passes. Cells that are already open are passed through.</p>
<p>A smashed cell holds one of three things:</p>
<table>
<tr><td>Pollen</td><td>1×, 2×, 3×, 5×, 10×, 25× or 50× the play amount</td></tr>
<tr><td>Prize sign</td><td>MINI, MINOR, MAJOR or GRAND. Three matching signs win that prize, once each</td></tr>
<tr><td>Royal jelly</td><td>One more throw (at most 8 throws)</td></tr>
</table>
<table>
<tr><td>MINI</td><td>10×</td></tr>
<tr><td>MINOR</td><td>50×</td></tr>
<tr><td>MAJOR</td><td>500×</td></tr>
<tr><td>GRAND</td><td>5,000×</td></tr>
</table>
<p>A guard bee may fly out before a column and stop the throw; the cells left on its way stay sealed. When all 30 cells are open (FULL HIVE), the whole hive win, pollen and prizes, is doubled and the bonus ends. When the throws run out, everything on the board and every prize won is added up and won.</p>
<p>HONEY HEIST can be started instantly for 100× the play amount, or reached in a day flight by catching the queen bee.</p>
<h3>Highest win</h3>
<p>HOP 500×, GLIDE 2,500×, FULL SEND, NIGHT FLIGHT, SUPER NIGHT and HONEY HEIST 10,000× the play amount, in every lane. A round stops as soon as it reaches its highest win.</p>`;

  LZ.boot({
    id: 'sling-plane', title: 'Slingbug', tagline: 'Pull back. Let go. Glide.',
    rtp: '96.30', layout: 'bar', shell: 2, celebrate: false,
    logo: `<img src="${ART.logo}" alt="Slingbug" style="height:100%;max-height:100%;width:auto;display:block">`,
    modes: [
      // v4: 15 day modes, the pull (HOP, GLIDE, FULL SEND) times the lane the angle picks. The middle lanes first: their
      // three tags are the ones on the board, the other twelve buttons stay hidden (bar.css) and are picked by the pull
      ...[2, 0, 1, 3, 4].flatMap(a => MODES.map((p, n) => ({ name: modeFor(n, a), label: ['HOP', 'GLIDE', 'FULL SEND'][n] + (a === 2 ? '' : ' · ' + LANES[a]), cost: 1,
        maxWin: [500, 2500, 10000][n], note: ['Short and safe: it always lands', 'Longer, with sparrows', 'Longest, with sparrows and the frog'][n] + (a === 2 ? '' : ', ' + (a < 2 ? 'low over the flowers' : 'high in the clouds')) }))),
      { name: 'night', kind: 'feature', label: 'NIGHT FLIGHT', cost: 80, maxWin: 10000, blurb: 'Thrown to the stars by the night band: one long flight in 3 gusts, and higher is worth more (×3, ×2, ×1).', confirmTitle: 'Start NIGHT FLIGHT?', confirmLabel: 'Start' },
      { name: 'supernight', kind: 'feature', label: 'SUPER NIGHT', cost: 320, maxWin: 10000, blurb: 'NIGHT FLIGHT starting with two fireflies on the tail (×4).', confirmTitle: 'Start SUPER NIGHT?', confirmLabel: 'Start' },
      { name: 'honey', kind: 'feature', label: 'HONEY HEIST', cost: 100, maxWin: 10000, blurb: 'Thrown into the hive: 4 throws smash the honey cells. Three matching signs win a prize, up to GRAND ×5,000.', confirmTitle: 'Start HONEY HEIST?', confirmLabel: 'Start' },
    ],
    modeGroupLabel: 'Pull', featureName: 'NIGHT FLIGHT', statLabel: 'Night flights',
    playLabel: 'LAUNCH', busyLabel: 'FLYING',
    rules: RULES,
    async mount(stage, a) {
      api = a; snd('init', a);
      app = new PIX.Application();
      await app.init({ resizeTo: stage, backgroundAlpha: 0, antialias: true, resolution: Math.min(2, window.devicePixelRatio || 1), autoDensity: true, preference: 'webgl' });
      stage.appendChild(app.canvas);
      app.canvas.style.touchAction = 'none';
      await Promise.all(Object.entries(ART).map(async ([k, src]) => { const img = new Image(); img.src = src; await img.decode(); tex[k] = PIX.Texture.from(img); }));
      // v6: the sheets of the small animations (front/sprites.js) and their clock
      let sheetTex = [];
      if (window.SBAnim) { anim = window.SBAnim(PIX); try { sheetTex = await anim.load(); } catch (e) { /* the game runs without them */ } }
      build(); layout();
      // upload every picture to the graphics card now, while the intro is up: the first draw of a texture used to stall
      // the pull and the release for 100-600 ms (Lidor: "it stutters when you pull the bug back")
      { const warm = new PIX.Container(); for (const t of [...Object.values(tex), ...sheetTex]) { const w = new PIX.Sprite(t); w.scale.set(0.02); warm.addChild(w); }
        warm.alpha = 0.001; app.stage.addChild(warm); app.render(); app.stage.removeChild(warm); warm.destroy({ children: true }); }
      // pictures for bar.css (the art lives in assets.js as data URIs)
      const css = { spin: 'ui-spin', leaf: 'ui-leaf-1', panel: 'ui-panel', plus: 'ui-plus', minus: 'ui-minus', bar: 'ui-bar', wing: 'wing',
        'tag-hop': 'tag-hop', 'tag-glide': 'tag-glide', 'tag-fullsend': 'tag-fullsend', sky: 'sky-day', mid: 'mid', 'sling-back': 'sling-back',
        'sling-front': 'sling-front', band: 'band', 'pilot-pull': 'pilot-pull', firefly: 'firefly', queen: 'queen', honey: 'ui-honey', cell: 'cell',
        // v6: the painted bet bar (bar.css): the twig frame and leaf of the plates, the leaf buttons with their golden signs
        frame: 'ui6-frame', leaftex: 'ui6-leaf', pollen: 'pollen', 'ico-menu': 'ico-menu', 'ico-turbo': 'ico-turbo', 'ico-auto': 'ico-auto', 'ico-up': 'ico-up', 'ico-down': 'ico-down',
        'ico-close': 'ico-close', 'ico-info': 'ico-info', 'ico-sound': 'ico-sound', 'ico-mute': 'ico-mute', 'ico-stop': 'ico-stop', clover: 'pl-clover-2' };
      if (document.fonts && document.fonts.load) document.fonts.load('32px "Lilita One"').catch(() => {});   // the captions drawn on canvas use it
      for (const [k, v] of Object.entries(css)) document.documentElement.style.setProperty('--sb-' + k, 'url("' + ART[v] + '")');
      app.renderer.on('resize', layout);
      // the board can change size without the window resizing (the shell's layout settles after mount): follow the element
      if ('ResizeObserver' in window) new ResizeObserver(() => { app.resize(); layout(); frame({ deltaMS: 0 }); app.render(); }).observe(stage);
      lateArt = loadLate();
      buildIntro();
      { const st = document.querySelector('.lz-studio'); if (st) st.innerHTML = '<b>THEIA</b> STUDIO'; }   // the studio mark under the intro
      document.body.classList.add('sb-ready');
      if (api.replay) replayCard();
      // the pulls and the night features sit on the board (bar.css); the shell's handlers stay on the moved elements
      const over = document.createElement('div'); over.className = 'sb-over'; stage.appendChild(over);
      for (const id of ['lzModes', 'lzFeats']) { const el = api.$(id); if (el) over.appendChild(el); }
      { const col = document.createElement('div'); col.className = 'sb-right'; over.appendChild(col); const fe = api.$('lzFeats'); if (fe) col.appendChild(fe); meterBuild(col);
        // small screens: one BONUS plate opens the three features over the board (bar.css); a tap outside them closes it
        if (fe) {
          const tg = document.createElement('button'); tg.type = 'button'; tg.className = 'sb-feat-toggle'; tg.setAttribute('aria-label', 'Show the features');
          tg.innerHTML = '<span>BONUS</span>'; col.insertBefore(tg, col.firstChild);
          tg.addEventListener('click', () => { col.classList.toggle('open'); snd('play', 'wing_flutter', { pitch: 1.2, gain: 0.5 }); });
          fe.addEventListener('click', e => { if (col.classList.contains('open')) { if (e.target === fe) e.stopPropagation(); setTimeout(() => col.classList.remove('open'), 0); } });
          document.addEventListener('keydown', e => { if (e.key === 'Escape') col.classList.remove('open'); });
        } }
      app.ticker.add(frame);
      bindPull();
      // standard 1.5 (Lidor 28.11): no hurry during a flight; the play button only skips a celebration
      // standard 1.5 (5.8, 8.1): the only speed is TURBO. The play button and the space bar skip a celebration, nothing else
      document.addEventListener('pointerdown', e => { if (busyRound && e.target && e.target.closest && e.target.closest('#lzAction, .lzb-spin')) skipCelebration = true; }, true);
      document.addEventListener('keydown', e => { if (busyRound && e.code === 'Space') skipCelebration = true; });
      setTags(mode);
      document.addEventListener('visibilitychange', () => { if (document.hidden) app.ticker.stop(); else app.ticker.start(); });
    },
    async play(events, ctx) { return playRound(events, ctx); },
    reset() { busyRound = false; pulling = null; autoPull = 0; armed = null; setNight(false); clearRound(); },
    async idle() { await new Promise(r => setTimeout(r, 300)); if (busyRound || pulling) return; homeToSling(); },
    onMode(name) {
      if (pullIx(name) < 0) return;
      // a tap on the HOP / GLIDE / FULL SEND tags keeps the lane she is in
      if (!settingMode && !/\d$/.test(name) && lane !== 2 && !busyRound) { setMode(modeFor(pullIx(name), lane)); return; }
      mode = name; lane = laneOf(name); if (tags.length) setTags(name);
    },
    onStart() { snd('start'); },
    onSound(on) { if (on) snd('start'); },
    onFast(on) { fast = on; rig && (rig.timeScale = on ? 1.6 : 1); },
  });
  // the studio's shared bet bar (LZ.Bar, Lidor 2026-12-04: "the whole bet row to the universal BAR"): only the accent is ours, amber
  if (window.LZ && LZ.Bar) LZ.Bar.attachShell({ accent: '#ffc451', oneRow: 640, onLayout: () => { if (rootC && tex['sky-day']) layout(); } });
  // v6.1: on an upright phone the menu and the balance share the plate's left half and the amount and the win its right
  // half (bar.css). A very long sum (seven figures at the highest amount, on a narrow phone) steps the three numbers down
  // together until nothing touches, and they go back up when there is room again.
  (function fitBarNumbers() {
    let root = null, queued = false;
    const fit = () => {
      queued = false; if (!root || !root.isConnected) return;
      const pick = s => root.querySelector(s), nums = ['.lzb-bal .lzb-num', '.lzb-amt .lzb-num', '.lzb-win .lzb-num'].map(pick).filter(Boolean);
      nums.forEach(n => { n.style.fontSize = ''; });
      if (root.dataset.size !== 'port' || nums.length < 3) return;
      const amt = pick('.lzb-amt-row'), win = nums[2], bal = nums[0], menu = pick('.lzb-menu-b'), R = e => e.getBoundingClientRect();
      const clash = () => R(amt).right + 4 > R(win).left || (menu && R(menu).right + 2 > R(bal).left) || R(win).right > root.clientWidth;
      let px = parseFloat(getComputedStyle(win).fontSize);
      for (let i = 0; i < 10 && clash(); i++) { px -= 0.5; nums.forEach(n => { n.style.fontSize = px + 'px'; }); }
    };
    const ask = () => { if (!queued) { queued = true; requestAnimationFrame(fit); } };
    const find = () => {
      root = document.querySelector('.lzb'); if (!root) { setTimeout(find, 300); return; }
      new MutationObserver(ask).observe(root, { subtree: true, childList: true, characterData: true });
      new MutationObserver(ask).observe(root, { attributes: true, attributeFilter: ['data-size'] });
      if ('ResizeObserver' in window) new ResizeObserver(ask).observe(root);
      ask();
    };
    find();
  })();

})();
