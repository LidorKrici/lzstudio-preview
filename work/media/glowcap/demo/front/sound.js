/* Glowcap mixer (production standard chapter 6; copied from Anvil Heart's front/sound.js and adapted).
 * Every sound is a real recording (sound/CREDITS-sound.md). The game only emits events; all levels, pools, pitch and
 * pan live in CFG below (standard 6.2).
 *   buses: master 0.9 -> limiter -> the shell's sound.out (so the speaker button silences everything)
 *          fx 1.0 (ducks the music by its own level, release 130 ms) | music 0.3 -> low-pass (tension) -> duck
 *          ambience 0.14 (the night garden: crickets, a soft low wind, a far owl)
 *   voices: at most 10 one-shots, 30 ms minimum between two starts of the same file, a rate limit per action.
 *   music:  full-mix layers of identical length on one timeline: up on the next beat, down only after 8 beats, never
 *           down inside a feature. A new set fades the old one out over 2 s and starts on a beat.
 *           sets: base (4 layers, D Lydian 94 BPM), moon (3 layers, D Lydian 80 BPM).
 *   tension: a sprout emitted with { tense: true } closes the music filter and starts the suspense loop by itself;
 *           whatever grows from it (grow, wilted, poison, moon) opens it again. tension(on) still works by hand.
 *   loading (first load): loading(p) plays the loading bed (its pitch rises with p) and fetches what PLAY needs;
 *           loading(1) ends it with the full-moon chime. wake() on PLAY fetches the CORE set (manifest core: true).
 *           Everything else is fetched by loadRest(), in batches of 4 with a frame between them.
 * Files: assets/snd/<id>.webm (Opus); assets/snd/<id>.mp4 (AAC) where Opus cannot be played (older Safari). */
window.GCSound = (() => {
  'use strict';
  const MAN = window.GC_SND || { files: {}, music: {} };
  // scale steps in cents for runtime ladders: D Lydian, two octaves (the key of all the music)
  const LYD = [0, 200, 400, 600, 700, 900, 1100, 1200, 1400, 1600, 1800, 1900, 2100, 2300, 2400];
  const at = (a, i) => a[Math.max(0, Math.min(a.length - 1, i | 0))];
  const pick = (n, i) => Math.max(1, Math.min(n, i | 0));
  const xOf = a => (a.mult ? +a.mult : (+a.value || 0) / 100);               // game.js sends value in hundredths of x
  const tier3 = (x, b) => (x <= b[0] ? 1 : x <= b[1] ? 2 : 3);
  const panOf = a => (typeof a.x === 'number' ? Math.max(-1, Math.min(1, a.x)) * .45 : 0);   // a.x: -1 (left) .. 1 (right) on screen
  const SIZE = { nibble: 'ui_size_nibble', forage: 'ui_size_forage', feast: 'ui_size_feast', pouch: 'ui_size_nibble', basket: 'ui_size_forage', cart: 'ui_size_feast' };
  const CFG = {
    pools: {
      click: ['ui_click_1', 'ui_click_2', 'ui_click_3'], hover: ['ui_hover_1', 'ui_hover_2'],
      sprout: ['sprout_1', 'sprout_2', 'sprout_3'], fly: ['fly_1', 'fly_2'],
      dew: ['grow_dew_1', 'grow_dew_2'], bluecap: ['grow_bluecap_1', 'grow_bluecap_2'], violet: ['grow_violet_1', 'grow_violet_2'],
      wilt: ['wilt_1', 'wilt_2'], poison: ['poison_1', 'poison_2'],
      winS: ['win_s_1', 'win_s_2', 'win_s_3'], winM: ['win_m_1', 'win_m_2'], winB: ['win_b_1', 'win_b_2'],
    },
    // event -> actions. s: sound or pool (or function of the event's argument); v: volume; p: cents (number or function);
    // r: random +- cents; d: delay s (or function); pan: function -> -1..1; rate: ms between starts; duck: music dip 0..1
    events: {
      click:      [{ s: 'click', v: .55, r: 60, rate: 45 }],
      hover:      [{ s: 'hover', v: .3, r: 50, rate: 90 }],
      betUp:      [{ s: 'bet_up', v: .6, p: a => Math.round(1200 * Math.max(0, Math.min(1, a.level || 0))), rate: 50 }],   // level 0..1: the pitch rises up to an octave (6.6)
      betDown:    [{ s: 'bet_down', v: .6, p: a => Math.round(1200 * Math.max(0, Math.min(1, a.level || 0))), rate: 50 }],
      pickBasket: [{ s: a => SIZE[a.mode || a.size] || 'click', v: .7, rate: 120 }],   // pouch / basket / cart
      buyOpen:    [{ s: 'buy_open', v: .7, duck: .4 }],
      buyConfirm: [{ s: 'buy_confirm', v: .9, duck: .7 }],
      // a sprout lights up (short anticipation); n: pick index 0..7 lifts it one D Lydian step per pick
      sprout:     [{ s: 'sprout', v: .55, r: 30, p: a => (a.n === undefined ? 0 : at(LYD, a.n)), pan: panOf, rate: 90 }],
      poisonWarn: [{ s: 'poison_warn', v: .7, duck: .3, rate: 600 }],
      // what grows: three small glowing kinds, the lantern (x2 / x3 / x5) and gold (x10 / x25 / x50), each bigger
      grow:       [{ s: a => (a.kind === 'lantern' ? 'grow_lantern_' + tier3(xOf(a), [2, 3]) : a.kind === 'gold' ? 'grow_gold_' + tier3(xOf(a), [10, 25]) : CFG.pools[a.kind] ? a.kind : 'dew'),
                     v: a => (a.kind === 'gold' ? .95 : a.kind === 'lantern' ? .85 : .7), r: 25, pan: panOf, duck: a => (a.kind === 'gold' ? .6 : a.kind === 'lantern' ? .45 : .25), rate: 60 }],
      fly:        [{ s: 'fly', v: .35, r: 80, pan: panOf, rate: 60 }],
      // into the basket: a woody knock and a kalimba note, rising D Lydian by pick (n: 0..7)
      toBasket:   [{ s: a => 'basket_in_' + pick(8, (a.n | 0) + 1), v: .6, rate: 40 }],
      wilted:     [{ s: 'wilt', v: .7, r: 40, pan: panOf, duck: .4, rate: 300 }],
      poison:     [{ s: 'poison', v: .95, r: 40, pan: panOf, duck: .8, rate: 400 }],
      // the red cap doubles the basket: a bright gold bloom, then the glow-patch chime two steps up
      redcap:     [{ s: 'grow_gold_2', v: .9, r: 20, pan: panOf, duck: .6, rate: 600 }, { s: 'patch_4', v: .8, d: .45 }],
      basketRot:  [{ s: 'basket_rot', v: .75, d: .25, duck: .5, rate: 600 }],
      moon:       [{ s: 'moon', v: 1, pan: panOf, duck: .9, rate: 1500 }],   // the moon mushroom grows (the bonus is won)
      trigger:    [{ s: 'moon_rise', v: .9, duck: .9, rate: 1500 }],          // the full moon rises over the garden (bonus begins)
      moonFull:   [{ s: 'moon_full', v: .85, duck: .6, rate: 1500 }],         // loading done (also played by loading(1))
      // bonus: the glow patches light and climb x2 .. x100 (level 1..7), the end of each harvest
      patch:      [{ s: a => 'patch_' + pick(7, a.level || (a.mult ? [2, 3, 5, 10, 25, 50, 100].indexOf(+a.mult) + 1 : 1)), v: .65, d: a => a.when || 0, duck: .3, rate: 70 }],
      harvest:    [{ s: a => (a.good ? 'harvest_good' : 'harvest_rot'), v: .7, duck: .4, rate: 300 }],
      winS:       [{ s: 'winS', v: .55, r: 30, duck: .4, rate: 80 }],
      winM:       [{ s: 'winM', v: .7, r: 30, duck: .5, rate: 80 }],
      winB:       [{ s: 'winB', v: .8, r: 20, duck: .6, rate: 80 }],
      bigWin:     [{ s: a => 'big_' + pick(5, a.tier), v: 1, duck: .95 }],
      bigEnd:     [{ s: a => ((a.tier | 0) >= 3 ? 'big_end_2' : 'big_end_1'), v: 1, duck: .9 }],
      featureEnd: [{ s: a => (a.good ? 'end_good' : 'end_plain'), v: .9, duck: .7 }],
      start:      [{ s: 'start', v: .75 }],
      lossSmall:  [{ s: 'lose_soft', v: .12, rate: 400 }],   // a win below what the round cost: a quiet close (6.8)
    },
    alias: { wilt: 'wilted', toBasketFly: 'fly', harvestEnd: 'harvest', basket: 'pickBasket', bonus: 'trigger' },
    autoTension: { on: 'sprout', off: ['grow', 'wilted', 'redcap', 'poisonWarn', 'moon'] },
    // count-up rise per tier (cents, 6.5) and the closing sound by win / round cost
    countRise: [400, 800, 1200, 2000, 2400],
    countEnd: x => (x <= 1 ? 'count_end_low' : x <= 10 ? 'count_end_mid' : x <= 100 ? 'count_end_over' : 'count_end_high'),
    bed: { v: .55, rise: 700 },                                // loading bed: volume on the music bus, pitch rise (cents) at p = 1
    // the order loadRest() fetches the rest in: base music and ambience first, then the round, the moon set last
    restFirst: [/^mus_intro/, /^mus_base_1/, /^amb_/, /^mus_base_2/, /^(grow_|sprout|basket_|fly|wilt|poison|tension|count|win_|lose|ui_|bet_)/, /^mus_base/, /^(?!mus_)/, /./],
  };
  const CORE = Object.keys(MAN.files).filter(n => MAN.files[n].core);
  const INTRO = ['intro_bed', 'moon_full', 'start'];

  let shell = null, ctx = null, bus = null, voices = 0, holdDuck = 1, restAsked = false, coreP = null, restP = null;
  const buffers = {}, lastStart = new Map(), lastFile = new Map();
  let music = null, wantMusic = null, wantLevel = 0, downTimer = 0, amb = null, wantAmb = false, tense = null, paused = false, bed = null, bedP = 0, bedDone = false;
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
    const mus = ctx.createGain(); mus.gain.value = .3;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = .7;
    const duck = ctx.createGain(); duck.gain.value = 1;
    const pause = ctx.createGain(); pause.gain.value = 1;
    mus.connect(lp); lp.connect(duck); duck.connect(pause); pause.connect(master);
    const ambBus = ctx.createGain(); ambBus.gain.value = .14; ambBus.connect(pause);
    bus = { master, fx, music: mus, lp, duck, amb: ambBus, pause };
    coreP = loadList(CORE);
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
  const pending = {};
  function one(n) {
    if (buffers[n] || !ctx || !MAN.files[n]) return Promise.resolve();
    if (pending[n]) return pending[n];
    return (pending[n] = (async () => {
      try { buffers[n] = await decode(await get('assets/snd/' + n + ext)); }
      catch (e) { if (ext === '.webm') { try { buffers[n] = await decode(await get('assets/snd/' + n + '.mp4')); } catch (e2) { /* silent */ } } }
      if (buffers[n]) onLoaded(n);
    })());
  }
  const frame = () => new Promise(r => (window.requestAnimationFrame ? requestAnimationFrame(() => setTimeout(r, 0)) : setTimeout(r, 16)));
  async function loadList(names, batch = 4) { for (let i = 0; i < names.length; i += batch) { await Promise.all(names.slice(i, i + batch).map(one)); await frame(); } }
  // idempotent: the game may call it more than once (after its first round, and again as a fallback 30 s after PLAY).
  // Called before the audio context exists (sound off), it is remembered and runs as soon as sound is switched on.
  function loadRest() {
    if (restP) return restP;
    restAsked = true;
    if (!setup()) return Promise.resolve();
    const rest = Object.keys(MAN.files).filter(n => !CORE.includes(n));
    const rank = n => CFG.restFirst.findIndex(re => re.test(n));
    rest.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b, 'en', { numeric: true }));
    restP = (coreP || Promise.resolve()).then(() => loadList(rest, 4));
    return restP;
  }
  // the music the game opens with (intro, the calm base layer, the garden ambience): start() asks for it, so the music
  // is not silent until the first round is over; the other base layers join in sync when they arrive
  let firstP = null;
  function loadFirst() {
    if (firstP) return firstP;
    if (!setup()) return Promise.resolve();
    firstP = (coreP || Promise.resolve()).then(() => loadList(Object.keys(MAN.files).filter(n => /^(mus_intro|mus_base_1|amb_)/.test(n)), 2));
    return firstP;
  }
  let baseRestP = null;
  function loadBase() { if (baseRestP || !setup()) return baseRestP; baseRestP = loadList(Object.keys(MAN.files).filter(n => /^mus_base_[2-9]/.test(n)), 2); return baseRestP; }
  function attachLayer(n) {
    if (!music || !ctx) return; const M = MAN.music[music.name]; if (!M) return;
    const i = M.layers.indexOf(n); if (i < 0 || music.nodes[i] || !buffers[n]) return;
    const t = ctx.currentTime + .05, pad = M.pad || 0, into = Math.max(0, t - music.start) % M.loopSeconds;
    const src = ctx.createBufferSource(); src.buffer = buffers[n]; src.loop = true; if (pad) { src.loopStart = pad; src.loopEnd = pad + M.loopSeconds; }
    const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(bus.music); src.start(t, pad + into);
    music.nodes[i] = { src, gain: g };
    if (wantLevel > music.level && i <= wantLevel) setLevel(wantLevel);
  }
  function onLoaded(n) {
    if (/^mus_/.test(n)) attachLayer(n);
    if (wantMusic && (!music || music.name !== wantMusic) && setReady(wantMusic)) playMusic(wantMusic, wantLevel);   // a set that was asked for before it had loaded
    if (wantAmb && !amb && /^amb_/.test(n)) ambience(true);
    if (tense && !tense.node && n === 'tension_loop') tension(true);
    if (n === 'intro_bed' && !bedDone && bedP >= 0 && !bed) loading(bedP);
  }
  const setReady = name => { const M = MAN.music[name]; return M && (name === 'base' ? !!buffers[M.layers[0]] : M.layers.every(l => buffers[l])); };   // base can start on its first layer

  function duckFx(amount) {
    if (!bus || !amount) return;
    const g = bus.duck.gain, t = ctx.currentTime, floor = Math.min(holdDuck, 1 - amount);
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(floor, t + .001); g.setTargetAtTime(holdDuck, t + .06, .13 / 3);
  }
  function play(name, { v = 1, cents = 0, delay = 0, loop = false, dest, force = false, pan = 0 } = {}) {
    if (!setup()) return null;
    const buf = buffers[name]; if (!buf || (!force && voices >= 10)) return null;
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
  function emit(event, arg) {
    event = CFG.alias[event] || event;
    const acts = CFG.events[event]; if (!acts || !speedOk() || !setup()) return;
    const a = arg && typeof arg === 'object' ? arg : { n: arg, tier: arg, mult: arg, level: arg, kind: arg, mode: arg, good: arg };
    if (CFG.autoTension) {
      if (event === CFG.autoTension.on && a.tense) tension(true);
      else if (tense && CFG.autoTension.off.includes(event)) tension(false, event !== 'grow');
    }
    acts.forEach((x, i) => {
      const key = event + ':' + i, now = performance.now();
      if (x.rate && now - (lastStart.get(key) || -1e9) < x.rate) return;
      lastStart.set(key, now);
      const s = val(x.s, a), pool = CFG.pools[s], name = pool ? pool[Math.floor(Math.random() * pool.length)] : s;
      let cents = val(x.p, a) || 0; if (x.r) cents += (Math.random() * 2 - 1) * x.r;
      const v = val(x.v, a) ?? 1;
      play(name, { v, cents, delay: val(x.d, a) || 0, pan: x.pan ? x.pan(a) : 0 });
      duckFx(val(x.duck, a) ?? Math.min(.45, v * .3));
    });
  }

  /* ---------- music: sets base (4 layers) and moon (3) ---------- */
  function playMusic(name, level = 0) {
    if (!MAN.music[name]) return;
    wantMusic = name;
    if (music && music.name === name) { setLevel(level); return; }
    wantLevel = level;
    if (!setup()) return;
    if (!setReady(name)) { loadList(MAN.music[name].layers, 3); return; }   // not loaded yet: starts from onLoaded()
    const M = MAN.music[name], t = ctx.currentTime;
    // M.offset: where beat 1 sits inside the loop (the seam is half a 16th before the downbeat, so no attack sits on it)
    const off = M.offset || 0;
    let start = t + .4;
    if (music) {
      const old = music, beat = 60 / old.bpm;
      old.nodes.forEach(n => { if (!n) return; n.gain.gain.cancelScheduledValues(t); n.gain.gain.setValueAtTime(n.gain.gain.value, t); n.gain.gain.linearRampToValueAtTime(0, t + 2); n.src.stop(t + 2.1); });
      start = old.beat0 + Math.ceil((t + .05 + off - old.beat0) / beat) * beat - off;   // the new set's beat 1 lands on the old one's beat
    }
    const lv = Math.min(level, M.layers.length - 1);
    const nodes = M.layers.map((l, i) => {
      if (!buffers[l]) return null;   // not loaded yet: attachLayer() adds it in sync
      // every music file holds pad seconds before and after the loop: it loops between pad and pad + loopSeconds
      const src = ctx.createBufferSource(); src.buffer = buffers[l]; src.loop = true;
      const pad = M.pad || 0; if (pad) { src.loopStart = pad; src.loopEnd = pad + M.loopSeconds; }
      const g = ctx.createGain(); g.gain.value = 0;
      if (i === lv) { g.gain.setValueAtTime(0, start); g.gain.linearRampToValueAtTime(1, start + (music ? .6 : 1.2)); }
      src.connect(g); g.connect(bus.music); src.start(start, M.pad || 0);
      return { src, gain: g };
    });
    music = { name, start, beat0: start + off, bpm: M.bpm, nodes, level: lv, feature: name !== 'base' };
    if (name === 'base') loadBase();
  }
  function nextBeat() { const beat = 60 / music.bpm, t = ctx.currentTime + .02; return Math.max(music.start, music.beat0 + Math.ceil((t - music.beat0) / beat) * beat); }
  function crossTo(level, when) {
    while (level > 0 && !music.nodes[level]) level--;   // a layer still loading: the highest one there
    music.nodes.forEach((n, i) => { if (!n) return; const g = n.gain.gain; g.cancelScheduledValues(when); g.setValueAtTime(g.value, when); g.linearRampToValueAtTime(i === level ? 1 : 0, when + .2); });
    music.level = level;
  }
  function setLevel(level) {
    wantLevel = level;
    if (!music || !ctx) return;
    level = Math.min(level, music.nodes.length - 1);
    clearTimeout(downTimer);
    if (level > music.level) crossTo(level, nextBeat());
    else if (level < music.level && !music.feature) downTimer = setTimeout(() => { if (music && wantLevel < music.level) crossTo(Math.min(wantLevel, music.nodes.length - 1), nextBeat()); }, 8 * 60 / music.bpm * 1000);
  }
  // PLAY: the lantern cap pressed, the musical intro once, then the base game music (6.3: the loop starts 0.4 s later at the earliest)
  function start() {
    if (!setup()) return;
    loading(1, true);
    emit('start');
    loadFirst();
    const go = () => {
      const n = play('mus_intro', { v: 1, dest: bus.music, force: true });
      const wait = n ? Math.max(.4, buffers.mus_intro.duration - 1.6) : .4;
      setTimeout(() => playMusic('base', wantLevel || 0), wait * 1000);
    };
    if (buffers.mus_intro) setTimeout(go, 250);
    else one('mus_intro').then(go);
  }

  /* ---------- the loading bed (the moon climbs, the first sprout grows): p 0..1; 1 ends it with the full-moon chime ---------- */
  function loading(p, quiet) {
    p = Math.max(0, Math.min(1, +p || 0));
    if (bedDone) return;
    bedP = p;
    if (!setup()) return;
    if (p >= 1) {
      bedDone = true;
      if (bed) { const o = bed, t = ctx.currentTime; bed = null; o.gain.gain.cancelScheduledValues(t); o.gain.gain.setValueAtTime(o.gain.gain.value, t); o.gain.gain.linearRampToValueAtTime(0, t + .9); o.src.stop(t + 1); }
      if (!quiet) emit('moonFull');
      return;
    }
    if (!buffers.intro_bed) { loadList(INTRO, 3); return; }
    const t = ctx.currentTime, r = Math.pow(2, (CFG.bed.rise * p) / 1200);
    if (!bed) {
      bed = play('intro_bed', { v: 0, loop: true, dest: bus.music, force: true }); if (!bed) return;
      bed.src.playbackRate.setValueAtTime(r, t);
      bed.gain.gain.setValueAtTime(0, t); bed.gain.gain.linearRampToValueAtTime(CFG.bed.v, t + 1.2);
    } else { bed.src.playbackRate.cancelScheduledValues(t); bed.src.playbackRate.setTargetAtTime(r, t, .25); }
  }

  /* ---------- tension (6.4): music low-pass 20 kHz -> 150 Hz in 0.7 s and the suspense loop; on release the filter opens in 0.3 s ---------- */
  function tension(on, silentEnd) {
    if (!setup()) return;
    const f = bus.lp.frequency, t = ctx.currentTime;
    if (on) {
      if (!tense) { tense = { node: null }; f.cancelScheduledValues(t); f.setValueAtTime(Math.max(150, f.value), t); f.exponentialRampToValueAtTime(150, t + .7); }
      if (!tense.node && buffers.tension_loop) { const n = play('tension_loop', { v: .8, loop: true, force: true }); if (n) { n.gain.gain.setValueAtTime(0, t); n.gain.gain.linearRampToValueAtTime(.8, t + .25); tense.node = n; } }
    } else {
      if (!tense) return;
      const n = tense.node; tense = null;
      f.cancelScheduledValues(t); f.setValueAtTime(Math.max(150, f.value), t); f.exponentialRampToValueAtTime(20000, t + .3);
      if (n) { n.gain.gain.cancelScheduledValues(t); n.gain.gain.setTargetAtTime(0, t, .05); n.src.stop(t + .4); }
      if (!silentEnd) play('tension_end', { v: .4 });
    }
  }
  // music dip held for the length of a big win (6.1: 0.05) and released after
  function hold(level) {
    holdDuck = level;
    if (!bus) return;
    const g = bus.duck.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(level, t + (level < 1 ? .15 : .6));
  }
  // the count of a win: the tap loop with its pitch climbing countRise[tier]; returns stop() (also stops on its own)
  function count(seconds, tier = 0) {
    const noop = () => {};
    if (!speedOk() || !setup()) return noop;
    const rise = CFG.countRise[Math.max(0, Math.min(tier, CFG.countRise.length - 1))];
    const n = play('count_loop', { v: .5, loop: true, force: true }); if (!n) return noop;
    const t = ctx.currentTime, r = n.src.playbackRate, d = Math.max(.1, seconds);
    r.setValueAtTime(1, t); r.linearRampToValueAtTime(Math.pow(2, rise / 1200), t + d);
    duckFx(.3);
    let done = false;
    const stop = () => { if (done) return; done = true; try { n.gain.gain.setTargetAtTime(0, ctx.currentTime, .02); n.src.stop(ctx.currentTime + .1); } catch (e) { /* ended */ } };
    setTimeout(stop, (d + .05) * 1000);
    return stop;
  }
  function countEnd(ratio) { if (speedOk() && setup()) { play(CFG.countEnd(ratio), { v: .8 }); duckFx(.5); } }
  // the night garden: crickets, a soft low wind, a far owl; one loop for every state
  function ambience(on) {
    wantAmb = on !== false;
    if (!setup()) return;
    if (!wantAmb) { if (amb) { const o = amb; amb = null; o.gain.gain.setTargetAtTime(0, ctx.currentTime, .3); o.src.stop(ctx.currentTime + 2); } return; }
    if (amb) return;
    if (!buffers.amb_garden) { one('amb_garden'); return; }
    const t = ctx.currentTime, node = play('amb_garden', { v: 1, loop: true, dest: bus.amb, force: true }); if (!node) return;
    node.gain.gain.setValueAtTime(0, t); node.gain.gain.linearRampToValueAtTime(1, t + 1.5);
    amb = node;
  }
  // tab hidden: music and ambience fade out (effects are short); back: fade in
  function pause(p) {
    paused = !!p; if (!bus) return;
    const g = bus.pause.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(paused ? 0 : 1, t + (paused ? .15 : .8));
  }
  // player settings (6.1): separate music and effects volume, 0..1
  function volumes({ music: m, fx } = {}) {
    if (!setup()) return;
    const t = ctx.currentTime;
    if (m !== undefined) bus.music.gain.setTargetAtTime(.3 * Math.max(0, Math.min(1, m)), t, .05);
    if (fx !== undefined) bus.fx.gain.setTargetAtTime(Math.max(0, Math.min(1, fx)), t, .05);
  }

  return {
    init(api) { if (api && api.sound) shell = api.sound; },
    get ok() { return !!getShell(); },
    wake() { setup(); },            // PLAY: the audio context exists now; fetches the core set only
    loadRest,                       // after the first round: everything else, in batches of 4
    loadFirst, loadBase,            // start() calls these itself: the intro, the base music and the ambience
    loading,                        // the loading bed: loading(p) with p 0..1, loading(1) = the moon is full
    emit, start, music: playMusic, level: setLevel, tension, hold, count, countEnd, ambience, pause, volumes,
    events: () => Object.keys(CFG.events),
    stats() { return { ctx: !!ctx, decoded: Object.keys(buffers).length, files: Object.keys(MAN.files).length, restAsked, music: music && music.name, level: music && music.level, voices, ext, tense: !!tense, bed: !!bed }; },
  };
})();
