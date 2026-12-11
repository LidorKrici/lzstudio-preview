/* Tonic Boom mixer (production standard chapter 6; adapted from Anvil Heart's front/sound.js).
 * Every sound is a real recording (sound/CREDITS-sound.md): nothing is synthesised and nothing is AI-generated.
 * The game only emits events (TBSound.emit(name, arg)); all levels, pools, pitch and pan live in CFG below (standard 6.2).
 *   buses: master 0.9 -> limiter -> the shell's sound.out (so the speaker button silences everything)
 *          fx 1.0 (ducks the music by its own level, release 130 ms) | voice 0.8 (Doc: one channel that cuts itself)
 *          music 0.3 -> low-pass (suspense) -> duck -> hold | ambience 0.16 (day / night, cross-fade 500 ms)
 *   voices: at most 10 one-shots, 30 ms minimum between two starts of the same file, a rate limit per action.
 *   music:  full-mix layers of identical length on one timeline: up on the next beat, down only after 8 beats, never
 *           down inside the show. A new set fades the old one out over 2 s and starts on a beat.
 *           base (The Easy Winners): 0 idle, 1 playing, 2 a win of CFG.excite.base[0]x, 3 a win of CFG.excite.base[1]x.
 *           show / elixir (Maple Leaf Rag): the level follows the show's running total (CFG.excite.show / .elixir).
 *   loading (first load): wake() on PLAY fetches only the CORE set (click, landings, spin, first wins, pop, count).
 *           loadFirst() adds the intro, the first two base layers and the day ambience; loadRest() everything else,
 *           in batches of 4 with a frame between them. Music that is not loaded yet simply starts later, in sync.
 * Files: assets/snd/<id>.webm (Opus); assets/snd/<id>.mp4 (AAC) where Opus cannot be played (older Safari). */
window.TBSound = (() => {
  'use strict';
  const MAN = window.TB_SND || { files: {}, music: {}, intro: null };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const pick = (n, i) => clamp(i | 0, 1, n);
  const colPan = a => (a.col === undefined || a.col === null ? 0 : ((a.col | 0) - 2.5) * 0.16);   // 6 columns: -0.4 .. +0.4
  // tonic multipliers in three bands (standard 6.6): one sound family per band, the pitch climbs inside a band
  const BANDS = [[2, 3, 5, 8], [10, 15, 25, 50], [100, 250, 500, 1000]];
  const band = v => (v <= 8 ? 0 : v <= 50 ? 1 : 2);
  const bandStep = v => { const b = BANDS[band(v)]; let i = 0; while (i < b.length - 1 && v > b[i]) i++; return i; };
  const signStep = t => clamp(Math.round(Math.log2(Math.max(2, t || 2))), 1, 10);              // x2 -> 1 ... x1024 and up -> 10
  const CFG = {
    pools: {
      click: ['ui_click_1', 'ui_click_2', 'ui_click_3'], spin: ['spin_1', 'spin_2', 'spin_3'], land: ['land_1', 'land_2', 'land_3', 'land_4'],
      tonicLandS: ['tonic_land_s_1', 'tonic_land_s_2'], pop: ['pop_1', 'pop_2', 'pop_3', 'pop_4'],
      tonicPopS: ['tonic_pop_s_1', 'tonic_pop_s_2', 'tonic_pop_s_3'], tonicPopM: ['tonic_pop_m_1', 'tonic_pop_m_2'], tonicPopL: ['tonic_pop_l_1', 'tonic_pop_l_2'],
      fizzle: ['fizzle_1', 'fizzle_2'], rattle: ['doc_rattle_1', 'doc_rattle_2', 'doc_rattle_3'], laugh: ['doc_laugh_1', 'doc_laugh_2'], sigh: ['doc_sigh_1', 'doc_sigh_2'], shock: ['doc_shock_1', 'doc_shock_2'],
    },
    // event -> actions. s: sound or pool (or function of the event's argument); v: volume; p: cents (number or function);
    // r: random +- cents; d: delay s (or function); pan: function -> -1..1; rate: ms between starts; duck: music dip 0..1;
    // ch: an exclusive channel (a new sound on it cuts the one before); skip: chance 0..1 of staying silent (standard 6.8)
    events: {
      click:       [{ s: 'click', v: .5, r: 60, rate: 45 }],
      betUp:       [{ s: 'bet_up', v: .9, p: a => Math.round(300 * clamp(+a.level || 0, 0, 1)), rate: 50 }],
      betDown:     [{ s: 'bet_down', v: .9, p: a => Math.round(300 * clamp(+a.level || 0, 0, 1)), rate: 50 }],
      menuOpen:    [{ s: 'menu_open', v: .6, duck: .2, rate: 150 }],
      menuClose:   [{ s: 'menu_close', v: .55, duck: .2, rate: 150 }],
      spin:        [{ s: 'spin', v: .55, r: 80, rate: 120 }],
      // symbols land on the wagon's shelves: wood on wood, a little higher per column, louder the more land at once
      land:        [{ s: 'land', v: a => Math.min(.85, .42 + .09 * (a.n || 1)), p: a => (a.col | 0) * 35, r: 150, d: a => a.when || 0, pan: colPan, rate: 14 }],
      tonicLand:   [{ s: a => ['tonicLandS', 'tonic_land_m', 'tonic_land_l'][band(a.value || 2)], v: a => [.7, .6, .95][band(a.value || 2)], p: a => bandStep(a.value || 2) * 60, r: 40, d: a => a.when || 0, pan: colPan, rate: 30, duck: a => [.15, .25, .45][band(a.value || 2)] }],
      specialLand: [{ s: a => (a.kind === 'cure' ? 'special_land_cure' : 'special_land_dose'), v: a => (a.kind === 'cure' ? .9 : .7), duck: .4, pan: colPan, rate: 60 }],
      // tickets 1..6: a card and a bell climbing the A flat chord, heavier each time (4 opens the show, 6 the Grand Elixir)
      ticketLand:  [{ s: a => 'ticket_land_' + pick(6, a.count), v: a => CFG.ticketVol[pick(6, a.count) - 1], duck: a => (pick(6, a.count) >= 4 ? .7 : .4), pan: a => colPan(a) * .6, rate: 60 }],
      // the win ladder: each tumble of the chain is the next step up A flat pentatonic (8 baked steps, then the top step raised)
      win:         [{ s: a => 'win_' + pick(8, a.step || 1), v: a => clamp(.5 + .035 * (pick(11, a.step || 1) - 1) + .008 * ((a.n || 8) - 8), .5, .9), p: a => [0, 300, 500, 800][clamp((a.step | 0) - 8, 0, 3)], duck: .4, rate: 80 }],
      pop:         [{ s: 'pop', v: a => clamp(.5 + .01 * ((a.n || 8) - 8), .5, .7), p: a => Math.min(480, ((a.step || 1) - 1) * 60), r: 120, rate: 60 }],
      cure:        [{ s: 'cure', v: .75, duck: .6, rate: 400 }],
      tonicPop:    [{ s: a => ['tonicPopS', 'tonicPopM', 'tonicPopL'][band(a.value || 2)], v: a => [1, .75, 1][band(a.value || 2)], p: a => [[0, 100, 200, 300], [0, 200, 400, 700], [0, 0, 0, 0]][band(a.value || 2)][bandStep(a.value || 2)], r: a => [40, 0, 0][band(a.value || 2)], pan: a => colPan(a) * [1, .7, .3][band(a.value || 2)], duck: a => [.3, .5, .8][band(a.value || 2)], rate: 60 }],
      dosePop:     [{ s: 'dose_pop', v: .95, duck: .6, rate: 200 }],
      // the sign's total: ten steps up A flat pentatonic by the size of the total (x2 ... x1024 and more)
      signUp:      [{ s: a => 'sign_' + signStep(a.total), v: a => CFG.signVol[signStep(a.total) - 1], rate: 40 }],
      coins:       [{ s: a => ((a.n || 0) < 12 ? 'coins_1' : (a.n || 0) < 30 ? 'coins_2' : 'coins_3'), v: a => ((a.n || 0) < 12 ? .9 : (a.n || 0) < 30 ? .7 : 1), duck: .3, rate: 300 }],
      fizzle:      [{ s: 'fizzle', v: .4, r: 30, rate: 400 }],
      // Doc: no voice, his moves are played by a clarinet, a trombone, a spring and a real rattlesnake's rattle
      docLaugh:    [{ s: 'laugh', v: .6, r: 40, ch: 'doc', rate: 500 }],
      docRattle:   [{ s: 'rattle', v: .6, r: 80, ch: 'doc', rate: 300 }],
      docSigh:     [{ s: 'sigh', v: .7, r: 30, ch: 'doc', rate: 800, skip: .35 }],     // losing moments: about one in three stays silent (6.8)
      docShock:    [{ s: 'shock', v: .85, r: 40, ch: 'doc', rate: 500 }],
      docBow:      [{ s: 'doc_bow', v: .7, ch: 'doc', rate: 600 }],
      bonusTrigger: [{ s: a => (a.kind === 'elixir' ? 'trigger_elixir' : 'trigger_show'), v: 1, duck: .9, force: true }],
      nightOn:     [{ s: 'night_on', v: .62, duck: .5, rate: 500 }],
      nightOff:    [{ s: 'night_off', v: .62, duck: .4, rate: 500 }],
      titleCard:   [{ s: 'title_card', v: .85, duck: .7, rate: 500 }],
      fsSpin:      [{ s: 'spin', v: .5, r: 80, rate: 120 }, { s: a => (a.of && a.at === a.of ? 'fs_last' : null), v: .7, duck: .3 }],
      retrigger:   [{ s: 'retrigger', v: .85, duck: .7, force: true }],
      bonusEnd:    [{ s: a => ((a.good === undefined ? (a.x || 0) >= CFG.bonusGoodX : a.good) ? 'bonus_end_good' : 'bonus_end_plain'), v: a => ((a.good === undefined ? (a.x || 0) >= CFG.bonusGoodX : a.good) ? 1 : .68), duck: .8, force: true }],
    },
    ticketVol: [.32, .38, .48, .8, .85, 1],   // the six tickets grow louder as well as higher (their files are all peak-normalised)
    signVol: [.45, .45, .55, .6, .6, .75, .8, .7, .85, .65],   // evens out the ten steps of the sign (measured with tools/sound/loudness.mjs)
    bonusGoodX: 30,                      // bonusEnd: a total of 30x and more gets the band and the audience, less gets the pianist's gag
    // count-up rise per tier (cents, 6.5), the tier by win / play amount, and the closing sound
    countRise: [400, 800, 1200, 2000, 2400],
    countTier: x => (x < 2 ? 0 : x < 10 ? 1 : x < 50 ? 2 : x < 200 ? 3 : 4),
    countEnd: x => (x <= 1 ? 'count_end_low' : x <= 10 ? 'count_end_mid' : x <= 100 ? 'count_end_over' : 'count_end_high'),
    countEndVol: x => (x <= 1 ? .35 : x <= 10 ? .7 : x <= 100 ? .68 : .92),
    // big wins: the stinger of tier t builds for bigMs[t] seconds (the game's count) and lands its last chord there
    bigMs: [1.7, 2.6, 3.6, 5.2],
    bigVol: [.8, .9, .95, 1],
    teaseVol: .65,
    // music: excitement (win / play amount) -> layer. base: [level 2 from, level 3 from]; the show's levels 1..3 by its running total
    excite: { base: [2, 15], show: [10, 40, 100], elixir: [50, 200, 400] },
    exciteHold: 17,                      // seconds a win keeps its layer in the base game (Dojo's window)
    idleAfter: 20,                       // seconds without a spin until the pianist drops to the left hand alone
    levelGain: { base: [.82, .95, 1, 1.05], show: [1, 1, 1.03, 1.06], elixir: [1, 1.03, 1.06, 1.1] },
    hold: { count: .7, big: .05 },       // music level while a win is counted / during a big win (6.1)
    amb: { day: 'amb_day', night: 'amb_night' }, ambGain: { day: 1, night: 1.7 },
    core: Object.keys(MAN.files).filter(n => MAN.files[n].core),
    // the order loadRest() fetches the rest in: what the base game needs first, the show last
    restFirst: [/^mus_intro/, /^mus_base_1/, /^mus_base_2/, /^amb_day/, /^(win_|tonic_|sign_|count_|coins_1|fizzle|doc_|tease|ticket_|special_|bet_|menu_|dose_|cure)/, /^mus_base/, /^(?!mus_)/, /./],
  };

  let shell = null, ctx = null, bus = null, voices = 0, restAsked = false, coreP = null, restP = null, firstP = null;
  const buffers = {}, lastStart = new Map(), lastFile = new Map(), chans = {}, holds = {};
  let music = null, wantMusic = null, wantLevel = 0, downTimer = 0, tense = null, paused = false;
  let amb = null, ambMode = null, wantAmb = null, counting = null, big = null, coinsLoop = null;
  let lastSpin = -1e9, exciteAt = -1e9, exciteLevel = 0, bonusLevel = 0, ticker = 0, started = false, startAsked = false;
  const ext = (() => { try { const a = document.createElement('audio'); return a.canPlayType && a.canPlayType('audio/webm; codecs="opus"') ? '.webm' : '.mp4'; } catch (e) { return '.mp4'; } })();
  const nowS = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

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
    const voice = ctx.createGain(); voice.gain.value = .8; voice.connect(fx);
    const mus = ctx.createGain(); mus.gain.value = .3;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = .7;
    const duck = ctx.createGain(); duck.gain.value = 1;
    const hold = ctx.createGain(); hold.gain.value = 1;
    const pause = ctx.createGain(); pause.gain.value = 1;
    mus.connect(lp); lp.connect(duck); duck.connect(hold); hold.connect(pause); pause.connect(master);
    const ambBus = ctx.createGain(); ambBus.gain.value = .16; ambBus.connect(pause);
    bus = { master, fx, voice, music: mus, lp, duck, hold, amb: ambBus, pause };
    coreP = loadList(CFG.core.filter(n => MAN.files[n]));
    if (restAsked) setTimeout(loadRest, 0);
    if (startAsked) setTimeout(start, 0);
    if (!ticker && typeof setInterval === 'function') ticker = setInterval(tick, 1000);
    return true;
  }
  // fetch + decode one file (webm, or mp4 where Opus is missing or fails); XHR when fetch is refused (file://)
  function get(url) {
    return fetch(url).then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); }).catch(() => new Promise((res, rej) => {
      const x = new XMLHttpRequest(); x.open('GET', url); x.responseType = 'arraybuffer';
      x.onload = () => ((x.status === 0 || x.status === 200) && x.response ? res(x.response) : rej(new Error('xhr ' + x.status))); x.onerror = rej; x.send();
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
  // idempotent: the game may call it more than once (after its first round, and again as a fallback 30 s after PLAY).
  // Called before the audio context exists (sound off), it is remembered and runs as soon as sound is switched on.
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
  // what the game opens with (the intro, the first two base layers, the day ambience), right after PLAY
  function loadFirst() {
    if (firstP) return firstP;
    if (!setup()) return Promise.resolve();
    const want = Object.keys(MAN.files).filter(n => /^(mus_intro|mus_base_1|mus_base_2|amb_day)$/.test(n));
    firstP = (coreP || Promise.resolve()).then(() => loadList(want, 2));
    return firstP;
  }
  // a layer that arrives while its set is playing joins the loop at the same point of the bar
  function attachLayer(n) {
    if (!music || !ctx) return; const M = MAN.music[music.name]; if (!M) return;
    const i = M.layers.indexOf(n); if (i < 0 || music.nodes[i] || !buffers[n]) return;
    // while the set has not started yet (the intro is still playing) the layer is scheduled with the others, on the set's start
    const t = Math.max(ctx.currentTime + .05, music.start), pad = M.pad || 0, into = (t - music.start) % M.loopSeconds;
    const src = ctx.createBufferSource(); src.buffer = buffers[n]; src.loop = true; if (pad) { src.loopStart = pad; src.loopEnd = pad + M.loopSeconds; }
    const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(bus.music); src.start(t, pad + into);
    music.nodes[i] = { src, gain: g };
    if (wantLevel > music.level && i <= wantLevel) setLevel(wantLevel);
  }
  function onLoaded(n) {
    if (/^mus_/.test(n)) attachLayer(n);
    if (wantMusic && (!music || music.name !== wantMusic) && setReady(wantMusic)) playMusic(wantMusic, wantLevel);   // a set that was asked for before it had loaded
    if (wantAmb && ambMode !== wantAmb && n === CFG.amb[wantAmb]) ambience(wantAmb);
    if (tense && !tense.node && n === 'tease_loop') tension(true);
  }
  const setReady = name => { const M = MAN.music[name]; return !!M && !!buffers[M.layers[0]]; };   // a set can start on its first layer; the others join in sync

  function duckFx(amount) {
    if (!bus || !amount) return;
    const g = bus.duck.gain, t = ctx.currentTime, floor = Math.max(0, 1 - amount);
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(Math.min(g.value, floor), t + .001); g.setTargetAtTime(1, t + .06, .13 / 3);
  }
  function play(name, { v = 1, cents = 0, delay = 0, loop = false, dest, force = false, pan = 0 } = {}) {
    if (!setup()) return null;
    const buf = buffers[name]; if (!buf || (!force && voices >= 10)) return null;
    const now = nowS() * 1000;
    if (!loop && !force && now - (lastFile.get(name) || -1e9) < 30 && !delay) return null;
    lastFile.set(name, now);
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = loop;
    src.playbackRate.value = Math.pow(2, cents / 1200);
    const g = ctx.createGain(); g.gain.value = v;
    let tail = g;
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); g.connect(p); tail = p; }
    src.connect(g); tail.connect(dest || bus.fx);
    if (!force && !loop) { voices++; src.onended = () => { voices--; }; }
    const at = ctx.currentTime + Math.max(0, delay);
    src.start(at);
    return { src, gain: g, at };
  }
  function stopNode(n, fade = .08) { if (!n || !ctx) return; try { const t = ctx.currentTime; n.gain.gain.cancelScheduledValues(t); n.gain.gain.setTargetAtTime(0, t, fade / 3); n.src.stop(t + fade + .05); } catch (e) { /* ended */ } }
  const val = (x, a) => (typeof x === 'function' ? x(a) : x);
  // what each event does besides its sounds
  const SPECIAL = {
    spin() { lastSpin = nowS(); tick(); },
    fsSpin() { lastSpin = nowS(); },
    teaseOn() { tension(true); },
    teaseOff(a) { tension(false, !!a.hit); },
    countStart(a) { if (counting) counting(); counting = count((a.ms || 1000) / 1000, CFG.countTier(a.x || 0)); },
    countEnd(a) { if (counting) { counting(); counting = null; } if (a.x === undefined || a.x > 0) countEnd(a.x === undefined ? 1 : a.x); },
    bigWin(a) { bigWin(a.tier | 0, a.ms); },
    bigWinEnd() { bigWinEnd(); },
    nightOn() { ambience('night'); },
    nightOff() { ambience('day'); },
    music(a, raw) { playMusic(typeof raw === 'string' ? raw : a.set || a.kind || 'base'); },
    excite(a, raw) { excite(typeof raw === 'number' ? raw : +a.x || 0); },
  };
  function emit(event, arg) {
    const a = arg && typeof arg === 'object' ? arg : { n: arg, step: arg, tier: arg, level: arg, kind: arg, col: undefined, x: arg, value: arg, total: arg, count: arg };
    if (SPECIAL[event]) { try { SPECIAL[event](a, arg); } catch (e) { /* never break the game */ } }
    const acts = CFG.events[event]; if (!acts || !speedOk() || !setup()) return;
    acts.forEach((x, i) => {
      const key = event + ':' + i, now = nowS() * 1000;
      if (x.rate && now - (lastStart.get(key) || -1e9) < x.rate) return;
      const s = val(x.s, a); if (!s) return;
      if (x.skip && Math.random() < x.skip) return;
      lastStart.set(key, now);
      const pool = CFG.pools[s], name = pool ? pool[Math.floor(Math.random() * pool.length)] : s;
      let cents = val(x.p, a) || 0; const r = val(x.r, a) || 0; if (r) cents += (Math.random() * 2 - 1) * r;
      const v = val(x.v, a) ?? 1;
      if (x.ch && chans[x.ch]) { stopNode(chans[x.ch], .06); chans[x.ch] = null; }
      const node = play(name, { v, cents, delay: val(x.d, a) || 0, pan: x.pan ? x.pan(a) : 0, force: !!x.force || !!x.ch, dest: x.ch ? bus.voice : undefined });
      if (x.ch) chans[x.ch] = node;
      if (node) duckFx(val(x.duck, a) ?? Math.min(.45, v * .3));
    });
  }

  /* ---------- music: sets base (4 layers), show (4), elixir (the show's layers 2-4 and its own top layer) ---------- */
  const gainOf = (name, level) => { const g = CFG.levelGain[name]; return g ? g[Math.min(level, g.length - 1)] : 1; };
  function playMusic(name, level, opt) {
    if (!MAN.music[name]) return;
    const isNew = wantMusic !== name; wantMusic = name;
    if (isNew) bonusLevel = 0;
    if (level === undefined) level = name === 'base' ? targetLevel() : bonusLevel;
    if (music && music.name === name) { setLevel(level); return; }
    wantLevel = level;
    if (!setup() || !setReady(name)) return;          // not loaded yet: starts from onLoaded()
    const M = MAN.music[name], t = ctx.currentTime;
    // M.offset: where beat 1 sits inside the loop (the seam is half a 16th before the downbeat, so no attack sits on it)
    const off = M.offset || 0;
    let start = t + .4, fadeIn = 1.2;
    if (opt && opt.beat1At) { start = opt.beat1At - off; fadeIn = .03; }
    if (music) {
      const old = music, beat = 60 / old.bpm;
      old.nodes.forEach(n => { if (!n) return; n.gain.gain.cancelScheduledValues(t); n.gain.gain.setValueAtTime(n.gain.gain.value, t); n.gain.gain.linearRampToValueAtTime(0, t + 2); n.src.stop(t + 2.1); });
      start = old.beat0 + Math.ceil((t + .05 + off - old.beat0) / beat) * beat - off;   // the new set's beat 1 lands on the old one's beat
      fadeIn = .6;
    }
    let lv = Math.min(level, M.layers.length - 1); while (lv > 0 && !buffers[M.layers[lv]]) lv--;
    const nodes = M.layers.map((l, i) => {
      if (!buffers[l]) return null;   // not loaded yet: attachLayer() adds it in sync
      // every music file holds pad seconds before and after the loop: it loops between pad and pad + loopSeconds
      const src = ctx.createBufferSource(); src.buffer = buffers[l]; src.loop = true;
      const pad = M.pad || 0; if (pad) { src.loopStart = pad; src.loopEnd = pad + M.loopSeconds; }
      const g = ctx.createGain(); g.gain.value = 0;
      // after the intro the loop opens on its first beat: the half 16th before it (the tail of the loop's last bar) stays silent
      if (i === lv && opt && opt.beat1At) { g.gain.setValueAtTime(0, start); g.gain.setValueAtTime(0, opt.beat1At - .012); g.gain.linearRampToValueAtTime(gainOf(name, lv), opt.beat1At - .002); }
      else if (i === lv) { g.gain.setValueAtTime(0, start); g.gain.linearRampToValueAtTime(gainOf(name, lv), start + fadeIn); }
      src.connect(g); g.connect(bus.music); src.start(start, pad);
      return { src, gain: g };
    });
    clearTimeout(downTimer); downTimer = 0;
    music = { name, start, beat0: start + off, bpm: M.bpm, nodes, level: lv, feature: name !== 'base' };
  }
  function nextBeat() { const beat = 60 / music.bpm, t = ctx.currentTime + .02; return Math.max(music.start, music.beat0 + Math.ceil((t - music.beat0) / beat) * beat); }
  function crossTo(level, when) {
    while (level > 0 && !music.nodes[level]) level--;   // a layer still loading: the highest one there
    music.nodes.forEach((n, i) => { if (!n) return; const g = n.gain.gain; g.cancelScheduledValues(when); g.setValueAtTime(g.value, when); g.linearRampToValueAtTime(i === level ? gainOf(music.name, level) : 0, when + .2); });
    music.level = level;
  }
  function setLevel(level) {
    wantLevel = level;
    if (!music || !ctx) return;
    level = Math.min(level, music.nodes.length - 1);
    if (level > music.level) { clearTimeout(downTimer); downTimer = 0; crossTo(level, nextBeat()); }
    else if (level < music.level && !music.feature && !downTimer) downTimer = setTimeout(() => { downTimer = 0; if (music && !music.feature && wantLevel < music.level) crossTo(Math.min(wantLevel, music.nodes.length - 1), nextBeat()); }, 8 * 60 / music.bpm * 1000);
    else if (level >= music.level) { clearTimeout(downTimer); downTimer = 0; }
  }
  // the base game's layer: 0 idle, 1 playing, 2 / 3 while a win of that size is fresh (CFG.exciteHold seconds)
  function targetLevel() {
    const t = nowS(), active = t - lastSpin < CFG.idleAfter ? 1 : 0;
    return Math.max(active, t - exciteAt < CFG.exciteHold ? exciteLevel : 0);
  }
  function tick() { if (music && !music.feature && !big) setLevel(targetLevel()); }
  // excitement = the round's win / the play amount (in the show: its running total). Chooses the music layer.
  function excite(x) {
    const name = wantMusic || 'base', th = CFG.excite[name] || CFG.excite.base;
    if (name === 'base') {
      const lv = x >= th[1] ? 3 : x >= th[0] ? 2 : x > 0 ? 1 : 0;
      if (lv >= exciteLevel || nowS() - exciteAt >= CFG.exciteHold) { exciteLevel = lv; if (lv > 1) exciteAt = nowS(); }
      if (x > 0) lastSpin = nowS();
      setLevel(targetLevel());
    } else {
      let lv = 0; while (lv < th.length && x >= th[lv]) lv++;
      bonusLevel = Math.max(bonusLevel, lv);            // inside the show the layer never goes down (6.3)
      setLevel(bonusLevel);
    }
  }
  // the musical intro once (the rag's own four introduction bars), running straight into the base loop on its first beat
  function start() {
    if (!setup()) { startAsked = true; return; }     // sound is off: remembered, runs when sound is switched on
    startAsked = false; lastSpin = nowS();
    if (started) return; started = true;
    const go = () => { try { startNow(); } catch (e) { /* never break the game */ } };
    loadFirst().then(go, go);                         // the intro is a few hundred milliseconds away: wait for it
  }
  function startNow() {
    if (music || wantMusic) return;                    // the game has already asked for a set: no intro over it
    lastSpin = nowS();
    const I = MAN.intro, t0 = ctx.currentTime + .4;
    if (I && buffers[I.id]) {
      const n = play(I.id, { v: 1, dest: bus.music, force: true, delay: .4 });
      if (n && setReady('base')) { playMusic('base', 1, { beat1At: t0 + I.lead }); return; }
      if (n) { wantMusic = 'base'; wantLevel = 1; setTimeout(() => { if (!music) playMusic('base', 1); }, I.lead * 1000); return; }
    }
    playMusic('base', 1);
  }

  /* ---------- suspense (6.4): music low-pass 20 kHz -> 150 Hz in 0.7 s, the rattlesnake's rattle over a drum roll;
     on release the filter opens in 0.3 s and a cymbal (the ticket came) or a soft thud (it did not) answers ---------- */
  function tension(on, hit) {
    if (!setup()) return;
    const f = bus.lp.frequency, t = ctx.currentTime;
    if (on) {
      if (!tense) { tense = { node: null }; f.cancelScheduledValues(t); f.setValueAtTime(Math.max(150, f.value), t); f.exponentialRampToValueAtTime(150, t + .7); }
      if (!tense.node && buffers.tease_loop && speedOk()) { const n = play('tease_loop', { v: CFG.teaseVol, loop: true, force: true }); if (n) { n.gain.gain.setValueAtTime(0, t); n.gain.gain.linearRampToValueAtTime(CFG.teaseVol, t + .25); tense.node = n; } }
    } else {
      if (!tense) return;
      const n = tense.node; tense = null;
      f.cancelScheduledValues(t); f.setValueAtTime(Math.max(150, f.value), t); f.exponentialRampToValueAtTime(20000, t + .3);
      if (n) { n.gain.gain.cancelScheduledValues(t); n.gain.gain.setTargetAtTime(0, t, .05); n.src.stop(t + .4); }
      if (speedOk()) play(hit ? 'tease_hit' : 'tease_miss', { v: hit ? .45 : .6, force: true });
    }
  }
  // a music dip held for a reason ('count' 0.7, 'big' 0.05, or any name with a level); null releases it (6.1)
  function hold(name, level) {
    if (typeof name === 'number') { level = name; name = 'game'; }          // hold(0.05) / hold(1), as in Anvil Heart
    if (level === null || level === undefined || level >= 1) delete holds[name]; else holds[name] = level;
    if (!bus) return;
    const target = Math.min(1, ...Object.values(holds)), g = bus.hold.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(target, t + (target < g.value ? .15 : .6));
  }
  // the count of a win: the coin-tick loop with its pitch climbing countRise[tier]; returns stop() (also stops on its own)
  function count(seconds, tier = 0) {
    const noop = () => {};
    if (!speedOk() || !setup()) return noop;
    const rise = CFG.countRise[clamp(tier, 0, CFG.countRise.length - 1)];
    const n = play('count_loop', { v: .5, loop: true, force: true }); if (!n) return noop;
    const t = ctx.currentTime, r = n.src.playbackRate, d = Math.max(.1, seconds);
    r.setValueAtTime(1, t); r.linearRampToValueAtTime(Math.pow(2, rise / 1200), t + d);
    hold('count', CFG.hold.count);
    let done = false;
    const stop = () => { if (done) return; done = true; hold('count', null); try { n.gain.gain.setTargetAtTime(0, ctx.currentTime, .02); n.src.stop(ctx.currentTime + .1); } catch (e) { /* ended */ } };
    setTimeout(stop, (d + .05) * 1000);
    return stop;
  }
  function countEnd(x) { if (speedOk() && setup()) { const n = play(CFG.countEnd(x), { v: CFG.countEndVol(x), force: true }); if (n) duckFx(x <= 1 ? .2 : .5); } }
  // a big win: the tier's stinger (it lands its last chord when the count ends), the count's ticks, the music held down
  function bigWin(tier, ms) {
    if (!setup()) return;
    tier = clamp(tier, 0, 3);
    if (big) bigWinEnd(true);
    hold('big', CFG.hold.big);
    if (!speedOk()) { big = { tier, t0: nowS(), node: null, stopCount: () => {} }; return; }
    const node = play('big_' + (tier + 1), { v: CFG.bigVol[tier], force: true });
    const stopCount = count(ms ? ms / 1000 : CFG.bigMs[tier], tier + 1);
    hold('count', null);
    if (tier >= 3 && buffers.coins_loop) { coinsLoop = play('coins_loop', { v: .3, loop: true, force: true }); }
    big = { tier, t0: nowS(), node, stopCount };
    if (music && !music.feature) setLevel(3);
  }
  function bigWinEnd(silent) {
    if (!big) return;
    const b = big; big = null;
    b.stopCount();
    if (coinsLoop) { stopNode(coinsLoop, .5); coinsLoop = null; }
    const early = nowS() - b.t0 < CFG.bigMs[b.tier] - .08;                 // closed before the last chord: cut the build, play the chord
    if (early && b.node) { stopNode(b.node, .12); if (!silent && speedOk()) play('big_end', { v: .9, force: true }); }
    hold('big', null);
    exciteLevel = 3; exciteAt = nowS();
  }
  // the desert town: 'day' (a light wind, far birds) or 'night' (crickets); false stops it. Cross-fade 500 ms.
  // The loop is not left to the decoder: each pass is its own source, and the next pass starts one loop length later,
  // so the 2 x pad seconds that the file holds twice (its end before the loop, its start after it) overlap and are
  // cross-faded. A wind this smooth would show the smallest difference between two encodings of the same instant.
  function ambPass(a, when) {
    const F = MAN.files[a.name], pad = F.pad || 0, L = F.dur - 2 * pad, x = Math.max(.02, 2 * pad);
    const src = ctx.createBufferSource(); src.buffer = buffers[a.name];
    const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(a.out);
    g.gain.setValueAtTime(a.first ? 1 : 0, when); if (!a.first) g.gain.linearRampToValueAtTime(1, when + x);
    g.gain.setValueAtTime(1, when + L); g.gain.linearRampToValueAtTime(0, when + L + x);
    src.start(when); a.first = false; a.srcs.push(src); if (a.srcs.length > 3) a.srcs.shift();
    a.next = when + L;
    a.timer = setTimeout(() => { if (amb === a) ambPass(a, Math.max(a.next, ctx.currentTime + .03)); }, Math.max(0, (a.next - ctx.currentTime - 1.5) * 1000));
  }
  function ambience(mode) {
    mode = mode === false ? null : mode === 'night' ? 'night' : 'day';
    wantAmb = mode;
    if (!setup()) return;
    const t = ctx.currentTime;
    if (amb && ambMode !== mode) { const o = amb; amb = null; ambMode = null; clearTimeout(o.timer); o.out.gain.cancelScheduledValues(t); o.out.gain.setTargetAtTime(0, t, .5 / 3); o.srcs.forEach(s => { try { s.stop(t + 1.2); } catch (e) { /* ended */ } }); }
    if (!mode || amb || !buffers[CFG.amb[mode]]) return;
    const out = ctx.createGain(); out.gain.value = 0; out.connect(bus.amb);
    out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(CFG.ambGain[mode] || 1, t + .5);
    amb = { name: CFG.amb[mode], out, srcs: [], first: true, timer: 0, next: 0 }; ambMode = mode;
    ambPass(amb, t + .01);
  }
  // tab hidden: music and ambience fade out (effects are short); back: fade in
  function pause(p) {
    paused = !!p; if (!bus) return;
    const g = bus.pause.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(paused ? 0 : 1, t + (paused ? .15 : .8));
    // a hidden tab's timers are throttled: if the ambience missed its next pass meanwhile, start it now
    if (!paused && amb && amb.next < t + .1) { clearTimeout(amb.timer); ambPass(amb, t + .03); }
  }
  try { document.addEventListener('visibilitychange', () => pause(document.hidden)); } catch (e) { /* no document */ }
  // player settings (6.1): separate music and effects volume, 0..1
  function volumes({ music: m, fx } = {}) {
    if (!setup()) return;
    const t = ctx.currentTime;
    if (m !== undefined) bus.music.gain.setTargetAtTime(.3 * clamp(m, 0, 1), t, .05);
    if (fx !== undefined) bus.fx.gain.setTargetAtTime(clamp(fx, 0, 1), t, .05);
  }

  return {
    init(api) { if (api && api.sound) shell = api.sound; },
    get ok() { return !!getShell(); },
    wake() { setup(); },            // PLAY: the audio context exists now; fetches the core set only
    loadFirst, loadRest,
    emit, start, music: playMusic, level: setLevel, excite, tension, hold, count, countEnd, bigWin, bigWinEnd, ambience, pause, volumes,
    events: () => [...new Set([...Object.keys(CFG.events), ...Object.keys(SPECIAL)])],
    config: CFG,
    stats() { return { ctx: !!ctx, decoded: Object.keys(buffers).length, files: Object.keys(MAN.files).length, restAsked, music: music && music.name, level: music && music.level, want: wantLevel, amb: ambMode, voices, ext, holds: { ...holds }, tense: !!tense, big: !!big }; },
  };
})();
