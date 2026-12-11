/* Rock Chompers: the little 2D engine under the stage. One canvas, images from front/assets (window.AH_ASSETS),
 * tweens, sprite particles (drawn effects only, no shapes drawn in code), the drawn gold digits, and the cook's
 * alpha-packed video (window.AH_VID) unpacked through a small WebGL canvas. Nothing here decides a result. */
window.AH = (() => {
  'use strict';
  const A = window.AH_ASSETS || {}, IMG = {};
  const TAU = Math.PI * 2;

  /* ---------- Images ---------- */
  function load(names, onEach) {
    return Promise.all(names.map(n => new Promise(res => {
      const ext = /^bg-/.test(n) ? '.jpg' : '.webp';
      const i = new Image(); i.decoding = 'async';
      // decoded before it is first drawn, so no frame waits for a big picture (fix #17)
      // kept decoded (ImageBitmap): Chrome otherwise decodes a picture again when it is first drawn, on the main thread and at
      // the drawn size, a 70-250 ms frame on a slow phone the first time a blast strip, a hot face or a title shows in a round.
      // The backgrounds are drawn every frame, so they stay plain pictures (and their 2560px copies stay out of memory twice)
      i.onload = () => {
        const done = im => { IMG[n] = im; onEach && onEach(); res(); };
        if (!/^bg-/.test(n) && window.createImageBitmap) createImageBitmap(i).then(done, () => done(i));
        else if (i.decode) i.decode().then(() => done(i), () => done(i)); else done(i);
      };
      i.onerror = () => { onEach && onEach(); res(); };
      i.src = 'assets/' + n + ext;
    })));
  }
  const img = n => IMG[n];

  /* ---------- Easing and tweens ---------- */
  const E = {
    lin: t => t,
    out: t => 1 - Math.pow(1 - t, 3),
    in: t => t * t * t,
    inOut: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
    back: t => { const c = 1.70158, c3 = c + 1; return 1 + c3 * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    elastic: t => t === 0 || t === 1 ? t : Math.pow(2, -10 * t) * Math.sin((t * 10 - .75) * TAU / 3) + 1,
  };
  let tweens = [];
  // tween(obj, { x: 10, sx: 1.2 }, ms, ease, delay) -> promise. `speed` (from the shell: turbo / QA) scales ms.
  let speedFn = () => 1;
  function tween(o, to, ms, ease = E.out, delay = 0) {
    return new Promise(res => {
      const from = {}; for (const k in to) from[k] = o[k];
      tweens.push({ o, to, from, d: Math.max(1, ms * speedFn()), t: -delay * speedFn(), ease, res });
    });
  }
  function killTweens(o) { tweens = tweens.filter(t => { if (t.o === o) { t.res(); return false; } return true; }); }
  function stepTweens(dt) {
    const keep = [];
    for (const t of tweens) {
      t.t += dt;
      if (t.t < 0) { keep.push(t); continue; }
      const k = Math.min(1, t.t / t.d), e = t.ease(k);
      for (const key in t.to) t.o[key] = t.from[key] + (t.to[key] - t.from[key]) * e;
      if (k >= 1) t.res(); else keep.push(t);
    }
    tweens = keep;
  }

  /* ---------- Particles (images only) ---------- */
  let parts = [];
  // spawn({ img, x, y, vx, vy, g, rot, vr, s, vs, life, fade, alpha, add }) in stage px and seconds
  function spawn(p) { parts.push(Object.assign({ vx: 0, vy: 0, g: 0, rot: 0, vr: 0, s: 1, vs: 0, life: 1, age: 0, fade: .35, alpha: 1, drag: 0 }, p)); }
  function stepParts(dt) {
    const s = dt / 1000, keep = [];
    for (const p of parts) {
      p.age += s; if (p.age >= p.life) continue;
      p.vy += p.g * s; if (p.drag) { const k = Math.pow(1 - p.drag, s * 60); p.vx *= k; p.vy *= k; }
      p.x += p.vx * s; p.y += p.vy * s; p.rot += p.vr * s; p.s = Math.max(0, p.s + p.vs * s);
      keep.push(p);
    }
    parts = keep;
  }
  function drawParts(c, layer) {
    for (const p of parts) {
      if ((p.layer || 0) !== layer) continue;
      const im = IMG[p.img]; if (!im) continue;
      const left = p.life - p.age; let a = p.alpha * (left < p.fade ? left / p.fade : 1);
      if (p.ceil != null && p.y < p.ceil) { a *= 1 - (p.ceil - p.y) / (p.cz || 40); if (a <= 0) continue; }   // 07.12 a ceiling: it fades out above it
      // a frame-by-frame strip (seq-*): n frames side by side, the frame follows the particle's age
      const n = p.seq ? ((A[p.img] && A[p.img][2]) || 8) : 1, fw = im.width / n;
      const w = (p.w || 60) * p.s, h = w * im.height / fw;
      c.save(); c.globalAlpha = Math.max(0, a); if (p.add) c.globalCompositeOperation = 'lighter';
      c.translate(p.x, p.y); c.rotate(p.rot);
      if (n > 1) {
        // 8 drawn frames over half a second is ~15fps: blend each frame into the next and keep the whole strip growing,
        // so every screen refresh shows a new picture (no frame holds, no jumps)
        const k = Math.min(n - 1, Math.floor(p.age / p.life * n)), g = 1 + .1 * (p.age / p.life);
        c.scale(g, g);
        c.drawImage(im, k * fw, 0, fw, im.height, -w / 2, -h / 2, w, h);
      }
      else c.drawImage(im, -w / 2, -h / 2, w, h);
      c.restore();
    }
  }
  const clearParts = () => { parts = []; };

  /* ---------- Drawing helpers ---------- */
  // draws image `n` centred on (x, y), width w (height from the image), with scale, rotation, alpha
  function draw(c, n, x, y, w, o = {}) {
    const im = typeof n === 'string' ? IMG[n] : n; if (!im || !w) return 0;
    const h = w * (im.height || im.videoHeight) / (im.width || im.videoWidth);
    const ax = o.ax == null ? .5 : o.ax, ay = o.ay == null ? .5 : o.ay;
    c.save();
    if (o.alpha != null) c.globalAlpha *= Math.max(0, Math.min(1, o.alpha));
    if (o.add) c.globalCompositeOperation = 'lighter';
    c.translate(x, y); if (o.rot) c.rotate(o.rot);
    c.scale((o.sx == null ? 1 : o.sx) * (o.flip ? -1 : 1), o.sy == null ? 1 : o.sy);
    c.drawImage(im, -w * ax, -h * ay, w, h);
    c.restore();
    return h;
  }

  /* ---------- The drawn gold digits ---------- */
  // window.AH_ASSETS.digits = { h, map: { '0': [x, w], ... '.', ',', 'x', '+' } } on assets/digits.webp
  const DG = A.digits || { h: 120, map: {} };
  function textWidth(str, h) {
    const k = h / DG.h; let w = 0;
    for (const ch of str) { const g = DG.map[ch === '×' ? 'x' : ch]; w += g ? (g[1] - (ch === '.' || ch === ',' ? 6 : 10)) * k : h * .5; }
    return w;
  }
  // number(c, '12.50', x, y, h, { align, alpha, font }) draws digits from the atlas; any other character
  // (currency symbols, letters) in the display font with the same gold and outline
  function number(c, str, x, y, h, o = {}) {
    const im = IMG.digits, k = h / DG.h, w = textWidth(str, h);
    let cx = o.align === 'left' ? x : o.align === 'right' ? x - w : x - w / 2;
    c.save(); if (o.alpha != null) c.globalAlpha *= o.alpha;
    for (const ch of str) {
      const g = DG.map[ch === '×' ? 'x' : ch];
      if (g && im) {
        const gw = g[1] * k;
        c.drawImage(im, g[0], 0, g[1], DG.h, cx - 4 * k, y - h / 2, gw, h);
        cx += gw - (ch === '.' || ch === ',' ? 6 : 10) * k;
      } else {
        c.font = `700 ${Math.round(h * .62)}px ${o.font || 'Cinzel, serif'}`; c.textBaseline = 'middle'; c.textAlign = 'left';
        c.lineJoin = 'round'; c.lineWidth = Math.max(2, h * .12); c.strokeStyle = '#2a1206'; c.strokeText(ch, cx, y + h * .04);
        c.fillStyle = '#ffcf5a'; c.fillText(ch, cx, y + h * .04);
        cx += h * .5;
      }
    }
    c.restore();
    return w;
  }

  /* ---------- The cook: alpha-packed video through WebGL ---------- */
  const VM = window.AH_VID || { chars: {}, clips: {} };
  const VIDS = {};
  // 04.12 opened as a file (file://, how Lidor opens it in Chrome) a video may not go into WebGL (the browser calls it another site's
// picture). There the frame is unpacked in plain 2D instead: an SVG filter turns the grey alpha half into transparency, and the colour
// half is laid into it. It may be drawn, never read back, which is all the game does with it. Online (Stake) the WebGL path runs.
const FILE2D = location.protocol === 'file:';
let vidBlocked = !Object.keys(VM.clips).length;
  function vidLoad(n) {
    const m = VM.clips[n]; if (vidBlocked || !m || VIDS[n]) return;
    const v = document.createElement('video');
    v.muted = true; v.defaultMuted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.setAttribute('muted', ''); v.preload = 'auto'; v.loop = !!m.loop;
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1';   // not fully invisible: Chrome may pause a video it cannot see
    v.addEventListener('error', () => { v.failed = true; });
    v.src = m.src; document.body.append(v); v.load(); VIDS[n] = v;
  }
  // the clips that load later come one after another, most important first (30.11, Lidor: stutters after the first round,
  // when 21 videos started loading and opening at once)
  // three at a time, the next one as soon as a clip can show its first frame (01.12, Lidor: one by one, each waiting until it
  // could play through, took too long)
  const LQ = []; let lqOn = 0;
  function queueLoad(n) { if (VIDS[n] || LQ.includes(n)) return; LQ.push(n); pump(); }
  function pump() {
    while (lqOn < 3 && LQ.length) {
      const n = LQ.shift(); if (VIDS[n]) continue;
      vidLoad(n); const v = VIDS[n]; if (!v) continue;
      lqOn++; let done = false;
      const next = () => { if (done) return; done = true; lqOn--; setTimeout(pump, 60); };
      v.addEventListener('loadeddata', next, { once: true }); v.addEventListener('error', next, { once: true }); setTimeout(next, 2000);
    }
  }
  const vidOK = n => !vidBlocked && VIDS[n] && !VIDS[n].failed && VIDS[n].readyState >= 2;
  // A character drawn from its alpha-packed clips. o.idle: a clip that loops whenever nothing else plays (the cook);
  // without it the character shows o.still between clips (the faces). act(clip, rate, stopAt) resolves when the clip
  // ends, or at stopAt seconds into it.
  // ONE WebGL context for every actor (29.11): with a clip for every symbol there were 23 contexts, past the browser's
  // ~16, and the oldest were lost. The shared context unpacks a frame (colour over alpha); each actor keeps a plain 2D
  // canvas with its own copy, which is what the game draws.
  let SH = null;
  function shared() {
    if (SH !== null) return SH;
    SH = false;
    if (FILE2D) {
      const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'); svg.setAttribute('width', '0'); svg.setAttribute('height', '0'); svg.style.position = 'absolute';
      svg.innerHTML = '<filter id="ahL2A" color-interpolation-filters="sRGB"><feColorMatrix type="luminanceToAlpha"/></filter>'; document.body.append(svg);
      SH = { two: true }; return SH;
    }
    const chars = Object.values(VM.chars); if (!chars.length) return SH;
    const W = Math.max(2, ...chars.map(c => c.w)), H = Math.max(2, ...chars.map(c => c.h));
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    const gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
    if (!gl) return SH;
    const sh = (t, src) => { const x = gl.createShader(t); gl.shaderSource(x, src); gl.compileShader(x); return x; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 uv;void main(){uv=p;gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);}'));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, 'precision mediump float;varying vec2 uv;uniform sampler2D t;void main(){vec3 c=texture2D(t,vec2(uv.x,uv.y*.5)).rgb;float a=texture2D(t,vec2(uv.x,.5+uv.y*.5)).r;gl_FragColor=vec4(min(c,vec3(a)),a);}'));
    gl.linkProgram(pr);
    if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return SH;
    gl.useProgram(pr);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const lp = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(lp); gl.vertexAttribPointer(lp, 2, gl.FLOAT, false, 0, 0);
    const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
    gl.clearColor(0, 0, 0, 0);
    SH = { cv, gl, H };
    return SH;
  }
  // unpack the video's current frame at w x h (the bottom-left corner of the shared canvas) and copy it into ctx
  function unpack(v, w, h, ctx) {
    const S = shared(); if (!S) return false;
    if (S.two) {
      if (!ctx) return true;
      // 07.12 the frame is copied once and both halves come from the copy: read twice from the playing video, the alpha could come
      // from the next frame and the colour from this one, and the moon's new star flare showed black for a moment (round 34)
      const sn = S.snap || (S.snap = document.createElement('canvas')), sx = sn.getContext('2d');
      if (sn.width !== w || sn.height !== h * 2) { sn.width = w; sn.height = h * 2; }
      sx.globalCompositeOperation = 'copy'; sx.drawImage(v, 0, 0, w, h * 2, 0, 0, w, h * 2);
      ctx.save(); ctx.globalCompositeOperation = 'copy'; ctx.filter = 'url(#ahL2A)'; ctx.drawImage(sn, 0, h, w, h, 0, 0, w, h);
      ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-in'; ctx.drawImage(sn, 0, 0, w, h, 0, 0, w, h); ctx.restore();
      return true;
    }
    const gl = S.gl;
    gl.viewport(0, 0, w, h);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, v);
    gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (ctx) { ctx.clearRect(0, 0, w, h); ctx.drawImage(S.cv, 0, S.H - h, w, h, 0, 0, w, h); }
    return true;
  }
  function makeActor(cname, o = {}) {
    const C = VM.chars[cname];
    const F = { name: '', loop: false, queue: null, vid: null, fresh: false, cv: null, gl: null, ready: false, C, done: null, stopAt: 0 };
    if (C && !vidBlocked && shared()) {
      const cv = document.createElement('canvas'); cv.width = C.w; cv.height = C.h;
      F.cv = cv; F.ctx = cv.getContext('2d'); F.gl = true;   // F.gl: this actor can play its clips
      Object.keys(VM.clips).filter(n => VM.clips[n].char === cname && !(o.skip || []).includes(n) && !(o.later || []).includes(n)).forEach(vidLoad);
      F.loadLater = () => (o.later || []).forEach(queueLoad);
    }
    const upload = v => {
      try { unpack(v, C.w, C.h, F.ctx); }
      catch (e) { vidBlocked = true; return false; }
      F.ready = true; return true;
    };
    F.play = (n, loop = false, rate = 1, from = 0) => {
      F.fadeAt = null;
      if (!F.gl || !vidOK(n)) return false;
      if (F.ready && F.name && F.name !== n) {
        if (!F.old) { F.old = document.createElement('canvas'); F.old.width = F.cv.width; F.old.height = F.cv.height; }
        const o = F.old.getContext('2d'); o.clearRect(0, 0, F.old.width, F.old.height); o.drawImage(F.cv, 0, 0); F.fadeAt = performance.now();
      }
      if (F.vid && F.vid !== VIDS[n]) F.vid.pause();
      const v = VIDS[n]; F.name = n; F.loop = loop; F.vid = v; F.fresh = true; F.lastT = -1; F.lastMove = performance.now(); F.kick = 0;
      v.loop = loop; v.playbackRate = 1;   // always the clip's own 30 fps (02.12, Lidor): any other rate breaks the even 60/30 cadence; F.hurry still speeds a skip
      // a clip that ended was already wound back to its start (below): no seek now, so it starts on this very frame (Lidor 29.11)
      try { if (Math.abs(v.currentTime - from) > .02) v.currentTime = from; } catch (e) { /* not seekable yet */ }
      v.play().catch(() => {});
      return true;
    };
    const finish = () => { const d = F.done; F.done = null; if (d) d(); };
    // an action plays once, then the idle loop (or the still) takes over again
    F.act = (n, rate = 1, stopAt = 0, from = 0) => new Promise(res => { finish(); if (!F.play(n, false, rate, from)) return res(false); F.stopAt = stopAt; F.done = () => res(true);
      // the idle loop waits at its first frame while the action plays, so going back to it needs no seek: no held frame, no jump (Lidor 02.12)
      if (o.idle && VIDS[o.idle] && VIDS[o.idle] !== F.vid) { try { VIDS[o.idle].pause(); VIDS[o.idle].currentTime = 0; } catch (x) { /* fine */ } } });
    F.stop = () => { if (F.vid) F.vid.pause(); F.vid = null; F.name = ''; F.ready = false; finish(); };
    F.busy = () => F.warming || (!!F.vid && !F.loop);
    F.hurry = r => { if (F.vid && !F.loop) F.vid.playbackRate = Math.min(4, Math.max(F.vid.playbackRate, r)); };
    // warm a clip before it is first needed: the first play of a video starts its decoder and the first upload builds the
    // texture, which on a slow phone is a 100-200 ms frame in the middle of a round. Done once, while nothing plays.
    F.warm = n => new Promise(res => {
      if (!F.gl || !vidOK(n) || F.vid) return res();
      const v = VIDS[n]; F.warming = true;
      let ok = false;
      const done = () => {
        if (ok) return; ok = true;
        if (F.vid) { F.warming = false; return res(); }      // the game took the actor meanwhile: leave its clip alone
        try { if (v.readyState >= 2) unpack(v, C.w, C.h, null); } catch (x) { /* blocked: the clip falls back later */ }
        v.pause(); try { v.currentTime = 0; } catch (x) { /* fine */ }
        F.warming = false; res();
      };
      v.muted = true;
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(() => done());
      const p = v.play(); if (p) p.catch(done);
      setTimeout(done, 1500);
    });
    F.update = () => {
      if (!F.gl) return;
      if (!F.vid) { if (o.idle && vidOK(o.idle)) F.play(o.idle, true); return; }
      const v = F.vid, m = VM.clips[F.name];
      // a clip the browser stopped by itself (it happens to hidden videos): nudge it once, then let it go, so the actor is
      // never left 'busy' forever and the board keeps moving (Lidor 30.11: 'sometimes they move and sometimes not')
      if (!F.loop && !v.seeking) {
        const now = performance.now();
        // only a clip the browser PAUSED counts as stuck: one that is waiting for its data keeps its place (01.12, Lidor: clips were
        // cut in the middle, because a short wait for data looked like a stuck clip)
        // a clip that does not move on: paused for 1 s, or waiting for data for 2.5 s. Before (01.12) a clip that waited forever
        // was never let go, stayed 'busy', and with the limit of 4 clips at once the board slowly stopped moving (Lidor)
        if (v.currentTime !== F.lastT) { F.lastT = v.currentTime; F.lastMove = now; }
        else if (now - F.lastMove > (v.paused ? 1000 : 2500)) {
          if (!F.kick) { F.kick = 1; F.lastMove = now; v.play().catch(() => {}); }
          else { v.pause(); try { v.currentTime = 0; } catch (e) { /* fine */ } F.vid = null; F.name = ''; F.ready = false; F.stopAt = 0; finish(); return; }
        }
      }
      if (!F.loop && (v.ended || (m && v.currentTime >= m.dur - .04) || (F.stopAt && v.currentTime >= F.stopAt))) {
        if (F.stopAt && v.readyState >= 2) upload(v);
        if (o.idle) F.play(o.idle, true); else { v.pause(); F.vid = null; F.name = ''; if (!F.stopAt) { F.ready = false; F.endAt = performance.now(); } }
        if (v !== F.vid) { try { v.pause(); v.currentTime = 0; } catch (e) { /* fine */ } }   // wound back now, ready for its next play
        F.stopAt = 0; finish(); return;
      }
      // only when the video shows a new frame (24 fps) instead of on every screen frame (60 fps): 2.5x less work per clip (02.12)
      if (v.readyState >= 2 && !v.seeking && (F.fresh || (!v.paused && v.currentTime !== F.upT))) { if (upload(v)) { F.fresh = false; F.upT = v.currentTime; } }
    };
    F.pause = on => { if (F.vid) { if (on) F.vid.pause(); else F.vid.play().catch(() => {}); } };
    // the image to draw this frame (the video canvas, or the still rest pose)
    F.image = () => (F.gl && F.ready ? F.cv : (o.still ? IMG[o.still] : null));
    F.hold = () => { F.ready = false; };
    // just after a clip ended: its last frame, fading out over the painted picture (no jump back to the picture: Lidor 30.11)
    F.fadeOut = (ms = 220) => { if (!F.endAt || F.ready || !F.cv) return 0; const t = (performance.now() - F.endAt) / ms; return t >= 1 ? 0 : 1 - t; };   // back to the still (after a clip stopped on its last useful frame)
    // the previous clip's last frame while the 70 ms crossfade runs (alpha 1 -> 0), else null
    F.oldImage = () => null;
    F.oldImageFade = () => { if (!F.old || F.fadeAt == null) return null; const t = (performance.now() - F.fadeAt) / (o.fade || 70); if (t >= 1) { F.fadeAt = null; return null; } return { img: F.old, a: 1 - t }; };
    return F;
  }
  return { load, img, IMG, E, tween, killTweens, stepTweens, spawn, stepParts, drawParts, clearParts, draw, number, textWidth, makeActor, vidOK: n => vidOK(n), TAU,
    setSpeed: f => { speedFn = f; }, get tweens() { return tweens.length; }, get parts() { return parts.length; } };
})();
