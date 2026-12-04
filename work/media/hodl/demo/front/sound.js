/* HODL mixer (copied from Anvil Heart's front/sound.js and cut down). Every sound is a real recording
 * (sound/CREDITS-sound.md): squirrels, nuts, wood, snow, ice, wind, and folk instruments (strumstick, pizzicato strings,
 * clarinet, glockenspiel, sleigh bells, hand chimes). The game only emits events; all levels, pools and pitch live in CFG.
 *   buses: master 0.9 -> limiter -> the shell's sound.out (so the speaker button silences everything)
 *          fx 1.0 (ducks the music by its own level, release 130 ms) | music 0.32 -> low-pass (last respin) -> duck
 *          ambience 0.14 (the winter forest: a low wind in the branches)
 *   voices: at most 12 one-shots, 30 ms minimum between two starts of the same file, a rate limit per action.
 *   music:  one set, 3 layers of identical length on one timeline (rest / round / HODL), up on the next beat, down
 *           after 8 beats. Game levels 0..4 map to layers 0,1,2,2,2; level 3 (last respin) also closes the low-pass.
 *   loading: wake() on PLAY fetches only the CORE set. loadRest() (after the first round) fetches the rest in batches of 4.
 * Files: assets/snd/<id>.webm (Opus); assets/snd/<id>.mp4 (AAC) where Opus cannot be played (older Safari). */
window.HDSound = (() => {
  'use strict';
  const MAN = window.HD_SND || { files: {}, music: {} };
  // D major in cents, two octaves (the key of all the music)
  const MAJ = [0, 200, 400, 500, 700, 900, 1100, 1200, 1400, 1600, 1700, 1900, 2100, 2300, 2400];
  const at = (a, i) => a[Math.max(0, Math.min(a.length - 1, i | 0))];
  const pick = (n, i) => Math.max(1, Math.min(n, i | 0));
  const PEEK = { look: 'peekLook', grab: 'peekGrab', duck: 'peekDuck', cheer: 'peekCheer' };
  const CFG = {
    pools: {
      click: ['ui_click_1', 'ui_click_2', 'ui_click_3'], nut: ['nut_1', 'nut_2', 'nut_3', 'nut_4'], roll: ['roll_1', 'roll_2'],
      miss: ['miss_1', 'miss_2'], lock: ['lock_1', 'lock_2', 'lock_3'], peck: ['peck_1', 'peck_2', 'peck_3'],
      peekLook: ['peek_look_1', 'peek_look_2'], peekGrab: ['peek_grab_1', 'peek_grab_2'], peekDuck: ['peek_duck_1', 'peek_duck_2'], peekCheer: ['peek_cheer_1', 'peek_cheer_2'],
    },
    // event -> actions. s: sound or pool (or a function of the event's argument); v: volume; p: cents; r: random +- cents;
    // d: delay s; pan: -1..1; rate: ms between starts; duck: music dip 0..1
    events: {
      click:      [{ s: 'click', v: .6, r: 60, rate: 45 }],
      buyOpen:    [{ s: 'buy_open', v: .75, duck: .4 }],
      buyConfirm: [{ s: 'buy_confirm', v: .9, duck: .7 }],
      // the holes start to turn: a walnut rolling over wood
      roll:       [{ s: 'roll', v: .55, r: 80, rate: 150 }],
      scan:       [{ s: 'scan', v: .35, p: a => at(MAJ, (a.col | 0) * 2), r: 15, rate: 40 }],
      miss:       [{ s: 'miss', v: .3, r: 100, rate: 120 }],
      // a nut drops into its hollow: the nut in a wooden bowl + a strumstick note climbing D major as the board fills
      strike:     [{ s: 'nut', v: a => .55 + .12 * (a.weight | 0), r: 120, pan: a => (a.col === undefined ? 0 : ((a.col | 0) % 5 - 2) * .15), rate: 25 },
                   { s: a => 'strike_' + pick(10, Math.ceil((a.count | 0) / 2)), v: .55, rate: 25 },
                   { s: a => ((a.weight | 0) >= 3 ? 'strike_holo' : (a.weight | 0) >= 2 ? 'strike_gold' : null), v: .8, duck: .4, rate: 60 }],
      tense:      [{ s: 'tense', v: .6, p: a => at(MAJ, a.k | 0), duck: .3, rate: 150 }],
      tick:       [{ s: 'tick', v: .55, p: a => [0, -500, 0, 400][pick(3, a.left)], rate: 60 }],
      heart:      [{ s: 'heart', v: .9, duck: .5, rate: 400 }],
      refill:     [{ s: 'refill', v: .8, duck: .4, rate: 300 }],
      lastOut:    [{ s: 'last_out', v: .7, duck: .4, rate: 400 }],
      lock:       [{ s: 'lock', v: .45, p: a => Math.min(1200, (a.i | 0) * 60), r: 40, rate: 30 }],
      hodl:       [{ s: 'hodl', v: 1, duck: .9 }],
      whale:      [{ s: 'whale', v: .95, duck: .7, rate: 600 }],
      whaleRise:  [{ s: 'whale_rise', v: .85, duck: .4, rate: 200 }],
      whaleHit:   [{ s: 'whale_hit', v: .95, duck: .7, rate: 400 }],
      candle:     [{ s: 'candle', v: .8, duck: .4, rate: 250 }],
      double:     [{ s: 'double', v: .7, p: a => at(MAJ, (a.k | 0) * 2), rate: 70 }],
      upgrade:    [{ s: 'upgrade', v: .7, duck: .3, rate: 120 }],
      diamond:    [{ s: 'diamond', v: .7, p: a => at(MAJ, a.step | 0), rate: 90 }],
      closed:     [{ s: 'closed', v: .8, duck: .5, rate: 800 }],
      moon:       [{ s: 'moon', v: 1, duck: .95 }],
      row:        [{ s: 'row', v: .5, p: a => at(MAJ, (a.k | 0) + 4), rate: 40 }],
      stamp:      [{ s: a => (a.ok ? 'stamp_ok' : 'stamp_no'), v: a => (a.ok ? .8 : .45), duck: .4, rate: 200 }],
      winTick:    [{ s: 'win_tick', v: .4, p: a => Math.round(Math.min(1, Math.max(0, +a.p || 0)) * 1900), r: 20, rate: 50 }],
      winHit:     [{ s: a => 'win_' + pick(4, (a.k | 0) + 1), v: 1, duck: .9 }],
      // the little squirrel peeks out of a hole (look = curious, grab = happy, duck = scared, cheer = delighted)
      peek:       [{ s: a => PEEK[a.mood] || 'peekLook', v: a => (a.mood === 'duck' ? .55 : .6), r: 60, rate: 500 }],
      // the two wheels: FIRST FROST (ice) and WOODPECKER (a beak on wood)
      wheelSpin:  [{ s: a => (a.kind === 'woodpecker' ? 'pecker_spin' : 'frost_spin'), v: .8, duck: .4, rate: 400 }],
      wheelTick:  [{ s: a => (a.kind === 'woodpecker' ? 'pecker_tick' : 'frost_tick'), v: .4, r: 60, rate: 40 }],
      wheelPeck:  [{ s: 'peck', v: .8, r: 80, rate: 60 }],
      wheelStop:  [{ s: a => (a.kind === 'woodpecker' ? 'pecker_stop' : 'frost_stop'), v: .9, duck: .5, rate: 300 }],
      wheelLand:  [{ s: a => (a.big ? 'win_3' : 'win_2'), v: .9, duck: .8, rate: 400 }],
    },
    core: ['ui_click_1', 'ui_click_2', 'ui_click_3', 'roll_1', 'roll_2', 'nut_1', 'nut_2', 'nut_3', 'nut_4', 'strike_1', 'strike_2', 'strike_3', 'strike_4', 'scan', 'miss_1', 'stamp_ok', 'stamp_no', 'peek_look_1'],
    // the order loadRest() fetches the rest in: the music and the ambience first, then the board, then the big moments
    restFirst: [/^mus_base_1/, /^mus_base_2/, /^amb_/, /^(strike_|lock_|tick|hodl|tense|heart|refill|last_out|peek_|win_tick|win_1)/, /^mus_/, /./],
  };

  let shell = null, ctx = null, bus = null, voices = 0, holdDuck = 1, restAsked = false, coreP = null, restP = null;
  const buffers = {}, lastStart = new Map(), lastFile = new Map();
  let music = null, wantMusic = null, wantLevel = 0, downTimer = 0, amb = null, wantAmb = false, tense = false, paused = false;
  const ext = (() => { try { const a = document.createElement('audio'); return a.canPlayType && a.canPlayType('audio/webm; codecs="opus"') ? '.webm' : '.mp4'; } catch (e) { return '.mp4'; } })();

  function getShell() { if (!shell && window.LZ && LZ.api && LZ.api.sound) shell = LZ.api.sound; return shell; }
  function speedOk() { try { return !(window.LZ && LZ.api && LZ.api.speed && LZ.api.speed() < .12); } catch (e) { return true; } }   // QA speed-up: silent
  function setup() {
    if (ctx) return true;
    const sh = getShell(); if (!sh) return false;
    const c = sh.ctx(); if (!c || !sh.out) return false;
    ctx = c;
    const master = ctx.createGain(); master.gain.value = .9;
    const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -1; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = .002; lim.release.value = .08;
    master.connect(lim); lim.connect(sh.out);
    const fx = ctx.createGain(); fx.gain.value = 1; fx.connect(master);
    const mus = ctx.createGain(); mus.gain.value = .32;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = .7;
    const duck = ctx.createGain(); duck.gain.value = 1;
    const pause = ctx.createGain(); pause.gain.value = 1;
    mus.connect(lp); lp.connect(duck); duck.connect(pause); pause.connect(master);
    const ambBus = ctx.createGain(); ambBus.gain.value = .14; ambBus.connect(pause);
    bus = { master, fx, music: mus, lp, duck, amb: ambBus, pause };
    coreP = loadList(CFG.core.filter(n => MAN.files[n]));
    if (restAsked) setTimeout(loadRest, 0);
    return true;
  }
  // fetch + decode one file (webm, or mp4 where Opus is missing or fails); XHR when fetch is refused (file://)
  function get(url) {
    return fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).catch(() => new Promise((res, rej) => {
      const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer';
      x.onload = () => (x.status === 0 || x.status === 200) && x.response ? res(x.response) : rej(new Error('xhr ' + x.status)); x.onerror = rej; x.send();
    }));
  }
  const decode = b => new Promise((res, rej) => { try { const p = ctx.decodeAudioData(b, res, rej); if (p && p.then) p.then(res, rej); } catch (e) { rej(e); } });
  async function one(n) {
    if (buffers[n] || !ctx) return;
    try { buffers[n] = await decode(await get('assets/snd/' + n + ext)); }
    catch (e) { if (ext === '.webm') { try { buffers[n] = await decode(await get('assets/snd/' + n + '.mp4')); } catch (e2) { /* silent */ } } }
    if (buffers[n]) onLoaded(n);
  }
  const frame = () => new Promise(r => (window.requestAnimationFrame ? requestAnimationFrame(() => setTimeout(r, 0)) : setTimeout(r, 16)));
  async function loadList(names, batch = 4) { for (let i = 0; i < names.length; i += batch) { await Promise.all(names.slice(i, i + batch).map(one)); await frame(); } }
  // idempotent; called before the audio context exists (sound off), it is remembered and runs as soon as sound is on
  function loadRest() {
    if (restP) return restP;
    restAsked = true;
    if (!setup()) return Promise.resolve();
    const rest = Object.keys(MAN.files).filter(n => !CFG.core.includes(n));
    const rank = n => CFG.restFirst.findIndex(re => re.test(n));
    rest.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'en', { numeric: true }));
    restP = (coreP || Promise.resolve()).then(() => loadList(rest, 4));
    return restP;
  }
  // the calm music layer and the ambience right after PLAY, so the game is not silent until the first round is over
  let firstP = null;
  function loadFirst() {
    if (firstP) return firstP;
    if (!setup()) return Promise.resolve();
    firstP = (coreP || Promise.resolve()).then(() => loadList(Object.keys(MAN.files).filter(n => /^(mus_base_1|amb_)/.test(n)), 2));
    return firstP;
  }
  function attachLayer(n) {
    if (!music || !ctx) return; const M = MAN.music[music.name]; if (!M) return;
    const i = M.layers.indexOf(n); if (i < 0 || music.nodes[i] || !buffers[n]) return;
    const t = ctx.currentTime + .05, pad = M.pad || 0, into = Math.max(0, t - music.start) % M.loopSeconds;
    const src = ctx.createBufferSource(); src.buffer = buffers[n]; src.loop = true; if (pad) { src.loopStart = pad; src.loopEnd = pad + M.loopSeconds; }
    const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(bus.music); src.start(t, pad + into);
    music.nodes[i] = { src, gain: g };
    if (layerOf(wantLevel) > music.level && i <= layerOf(wantLevel)) setLevel(wantLevel);
  }
  function onLoaded(n) {
    if (/^mus_/.test(n)) attachLayer(n);
    if (wantMusic && (!music || music.name !== wantMusic) && setReady(wantMusic)) playMusic(wantMusic, wantLevel);
    if (wantAmb && !amb && /^amb_/.test(n)) ambience(true);
  }
  const setReady = name => { const M = MAN.music[name]; return M && !!buffers[M.layers[0]]; };   // a set can start on its first layer

  function duckFx(amount) {
    if (!bus || !amount) return;
    const g = bus.duck.gain, t = ctx.currentTime, floor = Math.min(holdDuck, 1 - amount);
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(floor, t + .001); g.setTargetAtTime(holdDuck, t + .06, .13 / 3);
  }
  function play(name, { v = 1, cents = 0, delay = 0, loop = false, dest, force = false, pan = 0 } = {}) {
    if (!setup()) return null;
    const buf = buffers[name]; if (!buf || (!force && voices >= 12)) return null;
    const now = performance.now();
    if (!loop && now - (lastFile.get(name) || -1e9) < 30 && !delay) return null;
    lastFile.set(name, now);
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = loop;
    src.playbackRate.value = Math.pow(2, cents / 1200);
    const g = ctx.createGain(); g.gain.value = v;
    let tail = g;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); tail = p; }
    src.connect(g); tail.connect(dest || bus.fx);
    if (!force && !loop) { voices++; src.onended = () => { voices--; }; }
    src.start(ctx.currentTime + Math.max(0, delay));
    return { src, gain: g };
  }
  const val = (x, a) => (typeof x === 'function' ? x(a) : x);
  // emit(event, args): args is an object; a bare number is read as every numeric field (count, k, i, step, col, left, p)
  function emit(event, arg) {
    const acts = CFG.events[event]; if (!acts || !speedOk() || !setup()) return;
    const a = arg && typeof arg === 'object' ? arg : { count: arg, k: arg, i: arg, step: arg, col: arg, left: arg, p: arg, ok: arg, mood: arg, kind: arg, big: arg };
    acts.forEach((x, i) => {
      const key = event + ':' + i, now = performance.now();
      if (x.rate && now - (lastStart.get(key) || -1e9) < x.rate) return;
      const s = val(x.s, a); if (!s) return;
      lastStart.set(key, now);
      const pool = CFG.pools[s], name = pool ? pool[Math.floor(Math.random() * pool.length)] : s;
      let cents = val(x.p, a) || 0; if (x.r) cents += (Math.random() * 2 - 1) * x.r;
      const v = val(x.v, a) ?? 1;
      play(name, { v, cents, delay: val(x.d, a) || 0, pan: x.pan ? x.pan(a) : 0 });
      duckFx(x.duck ?? Math.min(.45, v * .3));
    });
  }

  /* ---------- music: set 'base', 3 layers (rest, round, HODL) ---------- */
  const layerOf = lv => [0, 1, 2, 2, 2][Math.max(0, Math.min(4, lv | 0))];
  function playMusic(name, level = 0) {
    if (!MAN.music[name]) return;
    wantMusic = name;
    if (music && music.name === name) { setLevel(level); return; }
    wantLevel = level;
    if (!setup() || !setReady(name)) return;          // not loaded yet: starts from onLoaded()
    const M = MAN.music[name], t = ctx.currentTime, start = t + .4, lv = Math.min(layerOf(level), M.layers.length - 1);
    const nodes = M.layers.map((l, i) => {
      if (!buffers[l]) return null;   // not loaded yet: attachLayer() adds it in sync
      const src = ctx.createBufferSource(); src.buffer = buffers[l]; src.loop = true;
      const pad = M.pad || 0; if (pad) { src.loopStart = pad; src.loopEnd = pad + M.loopSeconds; }
      const g = ctx.createGain(); g.gain.value = 0;
      if (i === lv) { g.gain.setValueAtTime(0, start); g.gain.linearRampToValueAtTime(1, start + 1.2); }
      src.connect(g); g.connect(bus.music); src.start(start, pad);
      return { src, gain: g };
    });
    music = { name, start, beat0: start + (M.offset || 0), bpm: M.bpm, nodes, level: nodes[lv] ? lv : 0 };
    lastLevel(level);
  }
  function nextBeat() { const beat = 60 / music.bpm, t = ctx.currentTime + .02; return Math.max(music.start, music.beat0 + Math.ceil((t - music.beat0) / beat) * beat); }
  function crossTo(layer, when) {
    while (layer > 0 && !music.nodes[layer]) layer--;   // a layer still loading: the highest one there
    music.nodes.forEach((n, i) => { if (!n) return; const g = n.gain.gain; g.cancelScheduledValues(when); g.setValueAtTime(g.value, when); g.linearRampToValueAtTime(i === layer ? 1 : 0, when + .2); });
    music.level = layer;
  }
  // level 3 = the last respin: the music closes down to a muffled pulse (low-pass 20 kHz -> 380 Hz) until the level changes
  function lastLevel(level) {
    if (!bus) return;
    const on = level === 3; if (on === tense) return; tense = on;
    const f = bus.lp.frequency, t = ctx.currentTime;
    f.cancelScheduledValues(t); f.setValueAtTime(Math.max(380, f.value), t); f.exponentialRampToValueAtTime(on ? 380 : 20000, t + (on ? .5 : .3));
  }
  function setLevel(level) {
    wantLevel = level;
    if (!setup()) return;
    lastLevel(level);
    if (!music) { if (wantMusic) playMusic(wantMusic, level); return; }
    const layer = Math.min(layerOf(level), music.nodes.length - 1);
    clearTimeout(downTimer);
    if (layer > music.level) crossTo(layer, nextBeat());
    else if (layer < music.level) downTimer = setTimeout(() => { if (music && layerOf(wantLevel) < music.level) crossTo(Math.min(layerOf(wantLevel), music.nodes.length - 1), nextBeat()); }, 8 * 60 / music.bpm * 1000);
  }
  // PLAY: the base music on its calm layer (0.4 s later at the earliest)
  function start() { if (setup()) { loadFirst(); playMusic('base', wantLevel || 0); } }
  // music dip held for the length of a big win (0.05) and released after (1)
  function hold(level) {
    holdDuck = level;
    if (!bus) return;
    const g = bus.duck.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(level, t + (level < 1 ? .15 : .6));
  }
  // the winter forest at dusk: a low wind in the branches, one loop for every state
  function ambience(on) {
    wantAmb = on !== false;
    if (!setup()) return;
    if (!wantAmb) { if (amb) { const o = amb; amb = null; o.gain.gain.setTargetAtTime(0, ctx.currentTime, .3); o.src.stop(ctx.currentTime + 2); } return; }
    if (amb || !buffers.amb_forest) return;
    const t = ctx.currentTime, node = play('amb_forest', { v: 1, loop: true, dest: bus.amb, force: true }); if (!node) return;
    const pad = (MAN.files.amb_forest || {}).pad || 0; if (pad) { node.src.loopStart = pad; node.src.loopEnd = buffers.amb_forest.duration - pad; }
    node.gain.gain.setValueAtTime(0, t); node.gain.gain.linearRampToValueAtTime(1, t + 1.5);
    amb = node;
  }
  // tab hidden: music and ambience fade out; back: fade in
  function pause(p) {
    paused = !!p; if (!bus) return;
    const g = bus.pause.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(paused ? 0 : 1, t + (paused ? .15 : .8));
  }
  function volumes({ music: m, fx } = {}) {
    if (!setup()) return;
    const t = ctx.currentTime;
    if (m !== undefined) bus.music.gain.setTargetAtTime(.32 * Math.max(0, Math.min(1, m)), t, .05);
    if (fx !== undefined) bus.fx.gain.setTargetAtTime(Math.max(0, Math.min(1, fx)), t, .05);
  }

  return {
    init(api) { if (api && api.sound) shell = api.sound; },
    get ok() { return !!getShell(); },
    wake() { setup(); },            // PLAY: the audio context exists now; fetches the core set only
    loadRest, loadFirst,
    emit, start, music: playMusic, level: setLevel, hold, ambience, pause, volumes,
    events: () => Object.keys(CFG.events),
    stats() { return { ctx: !!ctx, decoded: Object.keys(buffers).length, files: Object.keys(MAN.files).length, restAsked, music: music && music.name, level: music && music.level, voices, ext }; },
  };
})();
