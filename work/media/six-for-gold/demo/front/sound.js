/* Six for Gold mixer: window.SFGSound (adapted from Tonic Boom's TBSound, front/sound.js of Snake Oil).
 * Every file is a real recording or a sampled real instrument (sound/CREDITS-sound.md). Nothing is AI-generated.
 * The game only says what happened (play / loop / music); what is heard is decided here and in sound-manifest.js:
 *   SFG_SND.events  event name -> { f: [files], v: volume, g: group, ... }   (one file of f is picked, never twice running)
 *   SFG_SND.files   file -> { dur, kb, loop, pad, core }                    (assets/snd/<file>.webm, or .mp4 without Opus)
 *   SFG_SND.music   state -> [music events]                                   ('base' | 'bonus' | 'gold')
 * buses: groups (ui, fx, mag, sting, loop) -> fx -> show -> master 0.9 -> limiter -> the shell's sound.out
 *        music 0.3 -> duck -> show -> ...        (show: fades everything out while the tab is hidden)
 * Everything ends in api.sound.out, so the shell's speaker button silences effects, loops and music at once.
 * No request leaves the game folder, nothing is printed to the console, a missing file is skipped silently. */
window.SFGSound = (() => {
  'use strict';
  const MAN = window.SFG_SND || {};
  const EV = MAN.events || {}, FILES = MAN.files || {}, MUS = MAN.music || {};
  const BASE = 'assets/snd/';
  const GROUP = { ui: 0.9, fx: 1, mag: 0.95, sting: 1, loop: 1 };   // group levels inside the fx bus
  const MUSIC_LEVEL = 0.3;                                           // the music stays behind the effects
  const MAX_VOICES = 16;                                             // one-shots at once (stingers and loops do not count)
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const nowMs = () => (typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now());

  let shell = null, ctx = null, bus = null, speed = 1, hidden = false, voices = 0, ticker = 0;
  let firstAsked = false, restAsked = false, firstP = null, restP = null;
  let musicWant = null, musicNow = null, duckDepth = 1, duckEnd = 0;
  const holds = new Map();                                           // loops that keep the music down while they run
  const buffers = Object.create(null), loading = Object.create(null), missing = Object.create(null);
  const live = new Map(), lastStart = new Map(), lastPick = new Map(), chans = Object.create(null);

  // Opus in WebM where the browser plays it, AAC in MP4 elsewhere (older Safari). A WebM that fails to decode falls back too.
  const EXT = (() => { try { const a = document.createElement('audio'); return a.canPlayType && a.canPlayType('audio/webm; codecs="opus"') ? '.webm' : '.mp4'; } catch (e) { return '.mp4'; } })();

  /* ---------- the shell's audio ---------- */
  function getShell() { if (!shell && window.LZ && LZ.api && LZ.api.sound) shell = LZ.api.sound; return shell; }
  // sound is on and the shell's context is running (the shell's ctx() returns null while its speaker is off, and wakes a
  // context the browser has suspended)
  const soundOn = () => { const sh = getShell(); try { return !!(sh && sh.on && sh.ctx()); } catch (e) { return false; } };
  // the shell's QA speed-up (speed() far below 1) plays silently
  const speedOk = () => { try { return !(window.LZ && LZ.api && LZ.api.speed && LZ.api.speed() < 0.12); } catch (e) { return true; } };
  function setup() {
    if (ctx) return true;
    const sh = getShell(); if (!sh) return false;
    let c = null; try { c = sh.ctx(); } catch (e) { c = null; }
    if (!c || !sh.out) return false;
    ctx = c;
    const master = ctx.createGain(); master.gain.value = 0.9;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -1.5; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.002; lim.release.value = 0.1;
    master.connect(lim); lim.connect(sh.out);
    const show = ctx.createGain(); show.gain.value = hidden ? 0 : 1; show.connect(master);
    const fx = ctx.createGain(); fx.gain.value = 1; fx.connect(show);
    const groups = {}; for (const g of Object.keys(GROUP)) { groups[g] = ctx.createGain(); groups[g].gain.value = GROUP[g]; groups[g].connect(fx); }
    const music = ctx.createGain(); music.gain.value = MUSIC_LEVEL;
    const duck = ctx.createGain(); duck.gain.value = 1;
    music.connect(duck); duck.connect(show);
    bus = { master, lim, show, fx, groups, music, duck };
    if (firstAsked) loadFirst();
    if (restAsked) loadRest();
    return true;
  }
  // Sound can be off when PLAY is pressed: the shell has no audio context until it is switched on. A light poll notices
  // that moment, so what was asked for (the first set, the rest, the music) starts then.
  function poll() {
    if (ctx) { clearInterval(ticker); ticker = 0; return; }
    if (firstAsked || restAsked || musicWant) { if (setup() && musicWant) applyMusic(); }
  }
  function startPoll() { if (!ticker && typeof setInterval === 'function') ticker = setInterval(poll, 600); }

  /* ---------- loading: fetch, and XHR where fetch is refused (a page opened from the disk) ---------- */
  function get(url) {
    const xhr = () => new Promise((res, rej) => {
      try {
        const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer';
        x.onload = () => ((x.status === 0 || x.status === 200) && x.response && x.response.byteLength ? res(x.response) : rej(new Error('xhr ' + x.status)));
        x.onerror = () => rej(new Error('xhr')); x.send();
      } catch (e) { rej(e); }
    });
    if (typeof fetch !== 'function') return xhr();
    return fetch(url).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.arrayBuffer(); }).catch(xhr);
  }
  // decodeAudioData: the callback form for old Safari, the promise form elsewhere (whichever answers first)
  const decode = b => new Promise((res, rej) => { try { const p = ctx.decodeAudioData(b, res, rej); if (p && p.then) p.then(res, rej); } catch (e) { rej(e); } });
  function one(file) {
    if (!ctx || buffers[file] || missing[file] || !FILES[file]) return Promise.resolve();
    if (loading[file]) return loading[file];
    loading[file] = (async () => {
      try { buffers[file] = await decode(await get(BASE + file + EXT)); }
      catch (e) {
        if (EXT === '.webm') { try { buffers[file] = await decode(await get(BASE + file + '.mp4')); } catch (e2) { missing[file] = true; } }
        else missing[file] = true;
      }
      delete loading[file];
      if (buffers[file]) onLoaded(file);
    })();
    return loading[file];
  }
  const frame = () => new Promise(r => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => setTimeout(r, 0)) : setTimeout(r, 16)));
  async function loadList(files, batch) { for (let i = 0; i < files.length; i += batch) { await Promise.all(files.slice(i, i + batch).map(one)); await frame(); } }
  const musicFiles = () => { const s = new Set(); for (const st of Object.keys(MUS)) for (const e of tracksOf(st)) for (const f of ((EV[e] || {}).f || [])) s.add(f); return s; };
  // What the first round needs (files marked core), then the base music. Resolves when the core set is in.
  function loadFirst() {
    firstAsked = true; startPoll();
    if (firstP) return firstP;
    if (!setup()) return Promise.resolve();
    const core = Object.keys(FILES).filter(f => FILES[f].core);
    firstP = loadList(core, 6).then(() => { const base = tracksOf('base').flatMap(e => (EV[e] || {}).f || []); loadList(base, 1); });
    return firstP;
  }
  // Everything else, in the background, four at a time with a frame between: the base game first, the bonus and its music last.
  // Idempotent. Asked for while sound is off, it runs when sound is switched on.
  function loadRest() {
    restAsked = true; startPoll();
    if (restP) return restP;
    if (!setup()) return Promise.resolve();
    const mus = musicFiles();
    const rest = Object.keys(FILES).filter(f => !FILES[f].core);
    const rank = f => (mus.has(f) ? 3 : FILES[f].late ? 2 : 1);
    rest.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    restP = (firstP || Promise.resolve()).then(() => loadList(rest, 4));
    return restP;
  }
  function onLoaded(file) {
    if (musicWant && (!musicNow || musicNow.state !== musicWant || musicNow.pending)) { const need = tracksOf(musicWant); if (need.some(e => ((EV[e] || {}).f || []).includes(file))) applyMusic(); }
  }

  /* ---------- one-shots and loops ---------- */
  function pick(name, E) {
    const f = E.f || []; if (!f.length) return null;
    if (f.length === 1) return f[0];
    const ready = f.filter(x => buffers[x]); const pool = ready.length ? ready : f;
    let i = Math.floor(Math.random() * pool.length);
    if (pool.length > 1 && pool[i] === lastPick.get(name)) i = (i + 1) % pool.length;
    lastPick.set(name, pool[i]);
    return pool[i];
  }
  const handleOf = (name, src, g) => {
    let done = false;
    const h = {
      name,
      stop(fadeMs) {
        if (done) return; done = true;
        try {
          const t = ctx.currentTime, f = Math.max(0.005, (fadeMs === undefined ? 60 : +fadeMs || 0) / 1000);
          g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + f);
          src.stop(t + f + 0.02);
        } catch (e) { /* already ended */ }
        forget(name, h);
        if (holds.delete(h)) duckSet();
      },
    };
    return h;
  };
  function remember(name, h) { let s = live.get(name); if (!s) live.set(name, (s = new Set())); s.add(h); }
  function forget(name, h) { const s = live.get(name); if (s) s.delete(h); }
  const EMPTY = { name: '', stop() {} };
  // the common start of play() and loop(): null when nothing should sound
  function prepare(name) {
    if (hidden || !speedOk()) return null;
    const E = EV[name]; if (!E) return null;
    if (!setup() || !soundOn()) return null;
    const file = pick(name, E); if (!file) return null;
    if (!buffers[file]) { one(file); return null; }          // not here yet: fetched now, heard next time
    return { E, file, buf: buffers[file] };
  }
  // play(name, { rate, gain, delay (ms), pan }) -> a handle with stop(fadeMs), or null
  function play(name, o) {
    try {
      o = o || {};
      const p = prepare(name); if (!p) return null;
      const { E, file, buf } = p;
      if (E.g === 'music') return null;                      // music only through music()
      const t0 = nowMs(), delay = Math.max(0, +o.delay || 0) / 1000;
      const gap = E.gap === undefined ? 25 : E.gap;            // the same event twice within gap ms (and no delay): once
      if (!delay && gap && t0 - (lastStart.get(name) || -1e9) < gap) return null;
      const big = E.g === 'sting';
      if (!big && voices >= MAX_VOICES) return null;
      lastStart.set(name, t0);
      const src = ctx.createBufferSource(); src.buffer = buf;
      let rate = clamp(+o.rate || 1, 0.25, 4); if (E.rj) rate *= 1 + (Math.random() * 2 - 1) * E.rj;
      src.playbackRate.value = rate;
      const g = ctx.createGain(); g.gain.value = clamp((E.v === undefined ? 1 : E.v) * (o.gain === undefined ? 1 : +o.gain), 0, 2);
      let tail = g;
      const pan = o.pan === undefined ? E.pan || 0 : +o.pan;
      if (pan && ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = clamp(pan, -1, 1); g.connect(pn); tail = pn; }
      src.connect(g); tail.connect(bus.groups[E.g] || bus.groups.fx);
      // one voice per channel: the magpie's calls cut each other
      if (E.ch && chans[E.ch]) { chans[E.ch].stop(40); chans[E.ch] = null; }
      const at = ctx.currentTime + delay, len = buf.duration / rate;
      src.start(at);
      // turbo: a long one-shot that would run on after the faster animation fades out early (its pitch never changes)
      if (speed < 1 && E.trim && len > E.trim) { const keep = Math.max(E.trim, len * speed); g.gain.setValueAtTime(g.gain.value, at + keep); g.gain.linearRampToValueAtTime(0, at + keep + 0.08); src.stop(at + keep + 0.1); }
      if (E.duck) duckFor(Math.min(len, E.duckMs ? E.duckMs / 1000 : len), E.duck, delay);
      const h = handleOf(name, src, g);
      if (!big) voices++;
      src.onended = () => { if (!big) voices = Math.max(0, voices - 1); forget(name, h); if (E.ch && chans[E.ch] === h) chans[E.ch] = null; };
      remember(name, h);
      if (E.ch) chans[E.ch] = h;
      return h;
    } catch (e) { return null; }
  }
  // loop(name, { rate, gain, pan }) -> a handle with stop(fadeMs); an empty handle while the file is not loaded
  function loop(name, o) {
    try {
      o = o || {};
      const p = prepare(name); if (!p) return EMPTY;
      const { E, file, buf } = p;
      const F = FILES[file] || {};
      const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
      // a looping file holds pad seconds of its own end before the loop and of its start after it: it loops from pad to
      // pad + len, away from the file's edges (a decoder may drop or add a few samples there)
      const pad = F.pad || 0; if (pad) { src.loopStart = pad; src.loopEnd = pad + (F.len || buf.duration - 2 * pad); }
      src.playbackRate.value = clamp(+o.rate || 1, 0.25, 4);
      const g = ctx.createGain(); const v = clamp((E.v === undefined ? 1 : E.v) * (o.gain === undefined ? 1 : +o.gain), 0, 2);
      const t = ctx.currentTime, fin = (E.fin === undefined ? 40 : E.fin) / 1000;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + fin);
      let tail = g;
      if (o.pan && ctx.createStereoPanner) { const pn = ctx.createStereoPanner(); pn.pan.value = clamp(+o.pan, -1, 1); g.connect(pn); tail = pn; }
      src.connect(g); tail.connect(bus.groups[E.g] || bus.groups.loop);
      src.start(t, pad);
      const h = handleOf(name, src, g);
      src.onended = () => { forget(name, h); if (holds.delete(h)) duckSet(); };
      remember(name, h);
      if (E.duck) { holds.set(h, E.duck); duckSet(); }        // the music stays down while the loop runs
      return h;
    } catch (e) { return EMPTY; }
  }
  // stop every sound of an event that is still playing
  function stop(name, fadeMs) { const s = live.get(name); if (!s) return; for (const h of [...s]) h.stop(fadeMs); }

  /* ---------- music: base, bonus, gold, off; a soft cross-fade between them ---------- */
  // a state lists its tracks as event names, or [event, gain in that state]
  const tracksOf = st => [].concat(MUS[st] || []).map(t => (Array.isArray(t) ? t[0] : t));
  const gainIn = (st, name) => { for (const t of [].concat(MUS[st] || [])) if (Array.isArray(t) && t[0] === name) return +t[1] >= 0 ? +t[1] : 1; return 1; };
  function startTrack(name, at, fadeIn, sync, st) {
    const E = EV[name] || {}, file = (E.f || [])[0], buf = file && buffers[file]; if (!buf) return null;
    const F = FILES[file] || {}, pad = F.pad || 0, L = F.len || buf.duration - 2 * pad;
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    if (pad) { src.loopStart = pad; src.loopEnd = pad + L; }
    const v = (E.v === undefined ? 1 : E.v) * gainIn(st, name);
    const g = ctx.createGain(); g.gain.setValueAtTime(0, ctx.currentTime); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(v, at + fadeIn);
    src.connect(g); g.connect(bus.music);
    // a layer of the same length joins the one already playing at the same point of the loop
    let off = 0; if (sync && Math.abs(sync.L - L) < 0.002) off = (((at - sync.t0) % L) + L) % L;
    src.start(at, pad + off);
    return { name, src, gain: g, v, L, t0: at - off };
  }
  function fadeNode(n, sec) { try { const t = ctx.currentTime, g = n.gain.gain; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0, t + sec); n.src.stop(t + sec + 0.05); } catch (e) { /* ended */ } }
  // Moves the music to musicWant. Tracks the new state keeps play on (their level moves); tracks it does not have fade
  // out over 1.6 s; its new tracks fade in, a layer in step with the track it belongs to. A track that has not arrived yet
  // is fetched and joins from onLoaded(); while nothing of the new state can sound, the old music plays on.
  const fileOf = name => ((EV[name] || {}).f || [])[0];
  function applyMusic() {
    if (!ctx || !bus) return;
    const want = musicWant; if (!want) return;
    const cur = musicNow;
    if (cur && cur.state === want && !cur.pending) return;
    const t = ctx.currentTime, playing = cur ? cur.nodes : [];
    if (want === 'off') { playing.forEach(n => fadeNode(n, 1.2)); musicNow = null; return; }
    const names = tracksOf(want).filter(fileOf); if (!names.length) return;
    const isKept = name => playing.some(n => n.name === name);
    if (!names.some(n => isKept(n) || buffers[fileOf(n)])) { names.forEach(n => one(fileOf(n))); return; }
    const nodes = [];
    for (const n of playing) {
      if (!names.includes(n.name)) { fadeNode(n, 1.6); continue; }
      const v = ((EV[n.name] || {}).v === undefined ? 1 : EV[n.name].v) * gainIn(want, n.name), g = n.gain.gain;
      try { g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + 0.8); } catch (e) { /* ignore */ }
      nodes.push(n);
    }
    let pending = false; const first = !playing.length;
    for (const name of names) {
      if (isKept(name)) continue;
      if (!buffers[fileOf(name)]) { one(fileOf(name)); pending = true; continue; }
      const n = startTrack(name, t + (first ? 0.05 : 0.25), first ? 1.2 : 1.1, nodes[0] || null, want); if (n) nodes.push(n);
    }
    musicNow = { state: want, nodes, pending };
  }
  function music(state) {
    try {
      musicWant = state === 'off' || !state ? 'off' : MUS[state] ? state : 'base';
      startPoll();
      if (!setup()) return;
      applyMusic();
    } catch (e) { /* the game plays on without music */ }
  }
  // The music's dip: the lowest of a timed dip (a stinger, duck(ms): until duckEnd) and of the loops that hold it down
  // while they run (the anticipation, the big win's count). Down in 150 ms; back over 800 ms when the dip ends.
  function duckSet() {
    if (!bus) return;
    try {
      const g = bus.duck.gain, t = ctx.currentTime, hold = holds.size ? Math.min(...holds.values()) : 1, timed = t < duckEnd ? duckDepth : 1, now = Math.min(hold, timed);
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(now, t + (now < g.value ? 0.15 : 0.8));
      if (timed < hold) { const end = Math.max(t + 0.15, duckEnd); g.setValueAtTime(now, end); g.linearRampToValueAtTime(hold, end + 0.8); }
    } catch (e) { /* ignore */ }
  }
  function duckFor(sec, depth, delay) {
    if (!bus) return;
    if (delay > 0.01) { setTimeout(() => duckFor(sec, depth, 0), delay * 1000); return; }   // a delayed sound dips when it starts
    const t = ctx.currentTime;
    duckDepth = t < duckEnd ? Math.min(duckDepth, depth) : depth; duckEnd = Math.max(duckEnd, t + Math.max(0.05, sec));
    duckSet();
  }
  function duck(ms) { try { if (setup()) duckFor(Math.max(0, +ms || 0) / 1000, 0.3, 0); } catch (e) { /* ignore */ } }

  /* ---------- turbo, a hidden tab ---------- */
  // k < 1: the game runs faster (turbo). No sound changes its pitch; long one-shots marked trim fade out sooner.
  function setSpeed(k) { speed = clamp(+k || 1, 0.1, 1); }
  // A hidden tab: everything fades out in 120 ms, effects and loops stop, and the audio context is suspended (the music
  // keeps its place). Visible again: the context resumes and the music fades back in.
  let sleepTimer = 0;
  function onVisibility() {
    hidden = !!document.hidden;
    if (!bus) return;
    try { const g = bus.show.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(hidden ? 0 : 1, t + (hidden ? 0.12 : 0.5)); } catch (e) { /* ignore */ }
    clearTimeout(sleepTimer);
    if (hidden) {
      for (const s of live.values()) for (const h of [...s]) h.stop(100);   // loops and tails do not wait in the dark
      sleepTimer = setTimeout(() => { try { if (hidden && ctx.state === 'running') ctx.suspend(); } catch (e) { /* ignore */ } }, 180);
    } else { try { if (ctx.state === 'suspended') ctx.resume(); } catch (e) { /* ignore */ } }
  }
  try { document.addEventListener('visibilitychange', onVisibility); hidden = !!document.hidden; } catch (e) { /* no document */ }

  return {
    init(api) { try { if (api && api.sound) shell = api.sound; setup(); } catch (e) { /* the game plays without sound */ } },
    loadFirst() { try { return loadFirst(); } catch (e) { return Promise.resolve(); } },
    loadRest() { try { return loadRest(); } catch (e) { return Promise.resolve(); } },
    play, loop, stop, music, duck, setSpeed,
    // for the checks (tools/sound/test-mixer.mjs)
    stats() { return { ctx: !!ctx, decoded: Object.keys(buffers).length, files: Object.keys(FILES).length, missing: Object.keys(missing), voices, music: musicNow && musicNow.state, pending: !!(musicNow && musicNow.pending), want: musicWant, speed, hidden, ext: EXT }; },
    events: () => Object.keys(EV),
  };
})();
