/* Lazy Haze mixer (production standard chapter 6; the same architecture as Tonic Boom's front/sound.js).
 * Every sound is a real recording (sound/CREDITS-sound.md): nothing is synthesised and nothing is AI-generated.
 * The game only sends the events of docs/spec.md section 12: LHSound.emit(name, data). All levels, pools, pitch and
 * pan live in CFG below (standard 6.2), so the sound is tuned here and never in game.js.
 *   buses:  master 0.9 -> limiter -> the shell's sound.out (so the speaker button silences everything)
 *           fx 1.0 (ducks the music by its own level, release 130 ms) | music -> low-pass -> duck -> hold
 *   voices: at most 10 one-shots, 30 ms minimum between two starts of the same file, a rate limit per action,
 *           a pool never plays the same take twice in a row.
 *   music:  full-mix layers of identical length on one timeline: up on the next beat, down only after 8 beats,
 *           never down inside a bonus. A new set fades the old one out over 2 s and starts on a beat.
 *           base      0 nobody plays, 1 playing, 2 a good tumble, 3 a hot one (the mixer reads it from the events)
 *           hotbox    the level follows the bonus (wins and grow-spot levels so far) and never goes down
 *           slowgrow  the level follows the garden (plants, grow lights and baskets so far) and never goes down
 *           celebrate one loop
 *   the PUFF: 'puff-in' closes a low-pass on the music (the sloth holds his breath), 'puff-out' opens it again.
 *   loading: wake() on PLAY fetches only the CORE set. start() adds the intro and the base loop; loadRest() everything
 *           else, in batches of 4 with a frame between them. Music that is not loaded yet starts later, in sync.
 * Files: assets/snd/<id>.webm (Opus); assets/snd/<id>.mp4 (AAC) where Opus cannot be played (older Safari). */
window.LHSound = (() => {
  'use strict';
  const MAN = window.LH_SND || { files: {}, music: {}, intro: null };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const pick = (n, i) => clamp(Math.round(+i) || 1, 1, n);
  const COLS = 7;
  const colPan = a => (a.col === undefined || a.col === null || isNaN(+a.col) ? 0 : ((+a.col | 0) - (COLS - 1) / 2) * 0.13);   // 7 columns: -0.39 .. +0.39
  const has = n => !!MAN.files[n];
  // plant values (SLOW GROW) in three bands by their place in the math's own list; without the list, by size in hundredths
  function plantBand(v) {
    v = +v || 0;
    const list = (window.LH_DATA && Array.isArray(LH_DATA.plantValues) && LH_DATA.plantValues.length > 2) ? LH_DATA.plantValues : null;
    if (list) { let i = 0; while (i < list.length - 1 && v > list[i]) i++; const r = i / (list.length - 1); return r < .4 ? 0 : r < .7 ? 1 : 2; }
    return v < 500 ? 0 : v < 2500 ? 1 : 2;
  }
  const seedStep = v => clamp(Math.round(Math.log2(Math.max(2, +v || 2))), 1, 7);          // x2 -> 1 ... x128 -> 7
  const spotStep = l => clamp((Math.round(+l) || 2) - 1, 1, 10);                           // level 2 (x2) -> 1 ... level 11 (x1024) -> 10
  const winTier = a => clamp(Math.round(+a.tier) || 0, 0, 8);
  const CFG = {
    pools: {
      click: ['ui_click_1', 'ui_click_2', 'ui_click_3'], amount: ['amount_1', 'amount_2'],
      spin: ['spin_1', 'spin_2', 'spin_3'], land: ['land_1', 'land_2', 'land_3', 'land_4'], fall: ['fall_1', 'fall_2', 'fall_3'],
      pop: ['pop_1', 'pop_2', 'pop_3', 'pop_4'], sprout: ['spot_plant_1', 'spot_plant_2', 'spot_plant_3'],
      win1: ['win_1', 'win_1b'], win2: ['win_2', 'win_2b'], win3: ['win_3', 'win_3b'],
      respin: ['respin_1', 'respin_2', 'respin_3'], grow: ['grow_tick_1', 'grow_tick_2', 'grow_tick_3'], plantS: ['plant_land_s_1', 'plant_land_s_2'],
    },
    // event -> actions. s: sound or pool (or function of the event's data); v: volume; p: cents (number or function);
    // r: random +- cents; d: delay s (or function); pan: function -> -1..1; rate: ms between starts; duck: music dip 0..1;
    // co: ms: events arriving within that window are merged and only the one with the highest `rank` plays
    // force: plays even when 10 voices are busy
    events: {
      'ui-click':        [{ s: 'click', v: .45, r: 60, rate: 45 }],
      'ui-open':         [{ s: 'ui_open', v: .5, duck: .15, rate: 150 }],
      'ui-close':        [{ s: 'ui_close', v: .6, duck: .15, rate: 150 }],
      'amount':          [{ s: 'amount', v: .6, p: a => Math.round(500 * clamp(+a.level || 0, 0, 1)), rate: 50 }],
      'feature-confirm': [{ s: 'feature_confirm', v: .55, duck: .4, rate: 300 }],
      'spin':            [{ s: 'spin', v: .5, r: 90, rate: 120 }],
      // a symbol lands on its glass pane: a little higher per column, panned by column
      'land':            [{ s: 'land', v: a => Math.min(.8, .5 + .06 * (+a.n || 1)), p: a => (+a.col | 0) * 30, r: 140, d: a => +a.when || 0, pan: colPan, rate: 14 }],
      'fall':            [{ s: 'fall', v: .42, r: 110, rate: 90 }],
      'pop':             [{ s: 'pop', v: .58, p: () => Math.min(420, chain * 45), r: 120, rate: 60 }],
      // the win rises with the size of the cluster: nine steps (5, 6, 7, 8, 9, 10+, 12+, 15+, 20+ cells)
      'win':             [{ s: a => { const t = winTier(a) + 1; return t <= 3 ? 'win' + t : 'win_' + t; }, v: a => CFG.winVol[winTier(a)], duck: a => .3 + .05 * winTier(a), rate: 70, co: 30, rank: a => winTier(a) }],
      'spot-plant':      [{ s: 'sprout', v: .6, r: 120, rate: 80 }],
      // a grow spot doubles: ten steps x2 ... x1024, each one a step up the scale and a little heavier
      'spot-up':         [{ s: a => 'spot_up_' + spotStep(a.level), v: a => CFG.spotVol[spotStep(a.level) - 1], duck: a => (spotStep(a.level) >= 7 ? .5 : .25), rate: 100, co: 30, rank: a => spotStep(a.level) }],
      'seed-land':       [{ s: 'seed_land', v: .8, duck: .35, pan: a => colPan(a) * .6, rate: 80 }],
      'seed-value':      [{ s: a => 'seed_val_' + seedStep(a.value), v: a => CFG.seedVol[seedStep(a.value) - 1], duck: .3, rate: 60, co: 30, rank: a => seedStep(a.value) }],
      'joint-land':      [{ s: 'joint_land', v: .85, duck: .4, pan: a => colPan(a) * .6, rate: 120 }],
      'puff-in':         [{ s: 'puff_in', v: .95, duck: .5, force: true, rate: 400 }],
      'puff-out':        [{ s: 'puff_out', v: 1, duck: .6, force: true, rate: 400 }],
      'transform':       [{ s: 'transform', v: .8, duck: .45, rate: 200 }],
      // BONUS badges 1..5: a knock and a chime climbing the chord, heavier each time (3 opens SLOW GROW, 4 HOTBOX)
      'scatter':         [{ s: a => 'scatter_' + pick(5, a.n), v: a => CFG.scatterVol[pick(5, a.n) - 1], duck: a => (pick(5, a.n) >= 3 ? .7 : .4), pan: a => colPan(a) * .5, rate: 60, force: true }],
      'bonus-open':      [{ s: a => (/^hot/i.test(String(a.kind)) ? 'bonus_open_hotbox' : 'bonus_open_slowgrow'), v: 1, duck: .9, force: true, rate: 500 }],
      'respin':          [{ s: 'respin', v: .4, r: 80, rate: 150 }],
      'plant-land':      [{ s: a => ['plantS', 'plant_land_m', 'plant_land_l'][plantBand(a.value)], v: a => [.8, .6, .9][plantBand(a.value)], r: a => [60, 0, 0][plantBand(a.value)], pan: a => colPan(a) * .7, duck: a => [.2, .3, .5][plantBand(a.value)], rate: 50, co: 30, rank: a => plantBand(a.value) }],
      'grow-tick':       [{ s: 'grow', v: .5, r: 70, rate: 110 }],
      'light':           [{ s: 'light', v: .6, duck: .4, pan: a => colPan(a) * .6, rate: 150 }],
      'basket':          [{ s: 'basket', v: .9, duck: .5, rate: 200 }],
      'life-lost':       [{ s: 'life_lost', v: .45, duck: .25, rate: 300 }],
      'bonus-total':     [{ s: a => ((a.good === undefined ? (+a.x || 0) >= CFG.bonusGoodX : a.good) ? 'bonus_total_big' : 'bonus_total'), v: a => ((a.good === undefined ? (+a.x || 0) >= CFG.bonusGoodX : a.good) ? 1 : .8), duck: .85, force: true, rate: 500 }],
      'big-win':         [{ s: a => 'big_' + pick(3, a.tier), v: a => CFG.bigVol[pick(3, a.tier) - 1], duck: .85, force: true, rate: 250 }],
      'max-win':         [{ s: 'max_win', v: 1, duck: .9, force: true, rate: 1000 }],
    },
    winVol: [.5, .54, .53, .7, .95, .71, .77, .8, .9],       // the nine win steps grow a little louder as well as higher
    spotVol: [.27, .3, .44, .37, .39, .55, .53, .68, .76, 1],  // x2 ... x1024
    seedVol: [.35, .55, .58, .77, .85, .86, .8],                 // x2 ... x128
    scatterVol: [.5, .58, .8, .95, 1],
    bigVol: [.85, .92, 1],
    bonusGoodX: 50,                      // bonus-total with { x }: 50x and more gets the big ending
    // the count of a win: pitch rise per size (cents, standard 6.5), size by win / play amount, and the closing sound
    countRise: [400, 800, 1200, 2000, 2400],
    countTier: x => (x < 2 ? 0 : x < 10 ? 1 : x < 50 ? 2 : x < 200 ? 3 : 4),
    countEnd: x => (x <= 1 ? 'count_end_low' : x <= 10 ? 'count_end_mid' : x <= 100 ? 'count_end_over' : 'count_end_high'),
    countEndVol: x => (x <= 1 ? .32 : x <= 10 ? .6 : x <= 100 ? .75 : .9),
    countSecToX: s => (s < .7 ? .5 : s < 1.6 ? 4 : s < 3.2 ? 30 : 150),   // a count stopped without { x }: its size is read from how long it ran
    teaseVol: .6, teaseMax: 7,           // the suspense bed, and the longest it may stay on by itself (seconds)
    puffHz: 420, puffMax: 6,             // the PUFF: music low-pass while the sloth holds his breath; released by itself after puffMax seconds
    musicGain: .38,                      // the music bus (the house standard is 0.3; the groove is this game's voice, so a little more)
    // base game: what lifts the music. level 2 = a good tumble, level 3 = a hot one
    heat: { tier2: 3, tier3: 6, chain2: 3, chain3: 6, spot2: 4, spot3: 6, seed2: 16, seed3: 64 },
    exciteHold: 17,                      // seconds a hot tumble keeps its layer in the base game
    idleAfter: 20,                       // seconds without a spin until the band drops to bass and drums alone
    // bonuses: score so far -> level 1, 2, 3 (never down). hotbox: wins + best grow-spot step; slowgrow: plants + 2 x lights + 3 x baskets
    bonusAt: { hotbox: [4, 10, 18], slowgrow: [4, 10, 18] },
    levelGain: { base: [.85, .95, 1, 1.05], hotbox: [1, 1, 1.03, 1.06], slowgrow: [.95, 1, 1.03, 1.05], celebrate: [1.1] },
    hold: { count: .75, max: .12, total: .3 },   // music level while a win is counted / under the max win / under the bonus total
    core: Object.keys(MAN.files).filter(n => MAN.files[n].core),
    // the order loadRest() fetches the rest in: what the base game needs first, the bonuses' music last
    restFirst: [/^mus_intro/, /^mus_base_2/, /^mus_base_1/, /^(win_|pop_|fall_|spot_|seed_|joint_|puff_|transform|scatter_|tease|count_|amount|ui_|feature_)/, /^mus_base/, /^(big_|max_|mus_celebrate|bonus_)/, /^(?!mus_)/, /./],
  };

  let shell = null, ctx = null, bus = null, voices = 0, restAsked = false, coreP = null, restP = null, firstP = null;
  const buffers = {}, loading = {}, lastStart = new Map(), lastFile = new Map(), lastPick = new Map(), pending = new Map(), holds = {}, cuts = {}, timers = {};
  let music = null, wantMusic = null, wantLevel = 0, downTimer = 0, tense = null, paused = false;
  let counting = null, countT0 = 0, chain = 0;
  let lastSpin = -1e9, exciteAt = -1e9, exciteLevel = 0, bonusLevel = 0, ticker = 0, started = false, startAsked = false;
  const bonus = { wins: 0, spot: 0, plants: 0, lights: 0, baskets: 0 };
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
    const mus = ctx.createGain(); mus.gain.value = CFG.musicGain;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 20000; lp.Q.value = .7;
    const duck = ctx.createGain(); duck.gain.value = 1;
    const hold = ctx.createGain(); hold.gain.value = 1;
    const pause = ctx.createGain(); pause.gain.value = 1;
    mus.connect(lp); lp.connect(duck); duck.connect(hold); hold.connect(pause); pause.connect(master);
    bus = { master, fx, music: mus, lp, duck, hold, pause };
    coreP = loadList(CFG.core.filter(has));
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
  function one(n) {
    if (buffers[n] || !ctx || !has(n)) return Promise.resolve();
    if (loading[n]) return loading[n];
    loading[n] = (async () => {
      try { buffers[n] = await decode(await get('assets/snd/' + n + ext)); }
      catch (e) { if (ext === '.webm') { try { buffers[n] = await decode(await get('assets/snd/' + n + '.mp4')); } catch (e2) { /* silent */ } } }
      delete loading[n];
      if (buffers[n]) onLoaded(n);
    })();
    return loading[n];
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
  // what the game opens with: the drum fill of the intro and the base loop as it sounds while somebody plays
  function loadFirst() {
    if (firstP) return firstP;
    if (!setup()) return Promise.resolve();
    const want = ['mus_intro', 'mus_base_2', 'mus_base_1'].filter(has);
    firstP = (coreP || Promise.resolve()).then(() => loadList(want.slice(0, 2), 2)).then(() => { loadList(want.slice(2), 1); });
    return firstP;
  }
  // a layer that arrives while its set is playing joins the loop at the same point of the bar
  function attachLayer(n) {
    if (!music || !ctx) return; const M = MAN.music[music.name]; if (!M) return;
    const i = M.layers.indexOf(n); if (i < 0 || music.nodes[i] || !buffers[n]) return;
    const t = Math.max(ctx.currentTime + .05, music.start), pad = M.pad || 0, into = (t - music.start) % M.loopSeconds;
    const src = ctx.createBufferSource(); src.buffer = buffers[n]; src.loop = true; if (pad) { src.loopStart = pad; src.loopEnd = pad + M.loopSeconds; }
    const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(bus.music); src.start(t, pad + into);
    music.nodes[i] = { src, gain: g };
    if (wantLevel !== music.level) setLevel(wantLevel, true);
  }
  function onLoaded(n) {
    if (/^mus_/.test(n)) attachLayer(n);
    if (wantMusic && (!music || music.name !== wantMusic) && setReady(wantMusic)) playMusic(wantMusic, wantLevel);   // a set that was asked for before it had loaded
    if (tense && !tense.node && n === 'tease_loop') tension(true);
  }
  // a set can start on any one of its layers (the nearest to the wanted level); the others join in sync
  const setReady = name => { const M = MAN.music[name]; return !!M && M.layers.some(l => buffers[l]); };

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
  // a pool never gives the same take twice in a row
  function fromPool(key, pool) {
    const ok = pool.filter(n => buffers[n]); if (!ok.length) return pool[0];
    const last = lastPick.get(key); const cand = ok.length > 1 ? ok.filter(n => n !== last) : ok;
    const n = cand[Math.floor(Math.random() * cand.length)]; lastPick.set(key, n); return n;
  }

  /* ---------- the events of spec section 12 ---------- */
  // how a bare value (not an object) is read, per event
  const BARE = { land: 'col', win: 'tier', 'spot-up': 'level', 'seed-value': 'value', scatter: 'n', 'bonus-open': 'kind', 'plant-land': 'value', 'big-win': 'tier', amount: 'level', 'bonus-total': 'x', 'seed-land': 'col', 'joint-land': 'col', light: 'col' };
  const onOff = (a, raw) => { const v = raw && typeof raw === 'object' ? (raw.on !== undefined ? raw.on : raw.state !== undefined ? raw.state : true) : raw; return !(v === false || v === 0 || v === 'stop' || v === 'off' || v === 'end' || v === null); };
  // what each event does besides its sounds
  const SPECIAL = {
    spin() { lastSpin = nowS(); chain = 0; if (tense) tension(false, null); breath(false); tick(); },
    win(a) { chain++; heat('tier', winTier(a)); heat('chain', chain); bonus.wins++; bonusScore(); },
    'spot-up'(a) { const s = spotStep(a.level); heat('spot', s); if (s > bonus.spot) { bonus.spot = s; bonusScore(); } },
    'seed-value'(a) { heat('seed', +a.value || 0); },
    'puff-in'() { breath(true); },
    'puff-out'() { breath(false); },
    scatter() { if (tense) tension(false, true); },
    tease(a, raw) { const on = raw === undefined ? true : onOff(a, raw); tension(on, on ? undefined : (raw && typeof raw === 'object' && raw.hit !== undefined ? raw.hit : false)); },
    'bonus-open'() { if (tense) tension(false, true); bonus.wins = bonus.spot = bonus.plants = bonus.lights = bonus.baskets = 0; bonusLevel = 0; lastSpin = nowS(); },
    respin() { lastSpin = nowS(); },
    'plant-land'() { bonus.plants++; bonusScore(); },
    light() { bonus.lights++; bonusScore(); },
    basket() { bonus.baskets++; bonusScore(); },
    'bonus-total'(a) { holdFor('total', CFG.hold.total, has('bonus_total_big') && (+a.x || 0) >= CFG.bonusGoodX ? 3.6 : 2.6); },
    count(a, raw) { if (onOff(a, raw)) countStart(a); else countStop(a); },
    'big-win'() { exciteLevel = 3; exciteAt = nowS(); if (music && !music.feature) setLevel(3); else if (music && music.feature && music.name !== 'celebrate') { bonusLevel = 3; setLevel(3); } },
    'max-win'() { holdFor('max', CFG.hold.max, 4.6); exciteLevel = 3; exciteAt = nowS(); },
    // the first request for the base state (the game sends it on PLAY) opens with the drummer's pick-up, like start()
    music(a, raw) { const set = typeof raw === 'string' ? raw : a.set || a.kind || a.name || 'base'; if (set === 'off' || set === false || set === null) stopMusic(); else if (set === 'base' && !music && !started) start(); else playMusic(String(set)); },
  };
  function fire(event, x, i, a) {
    const key = event + ':' + i, now = nowS() * 1000;
    if (x.rate && now - (lastStart.get(key) || -1e9) < x.rate) return;
    const s = val(x.s, a); if (!s) return;
    lastStart.set(key, now);
    const pool = CFG.pools[s], name = pool ? fromPool(s, pool) : s;
    let cents = val(x.p, a) || 0; const r = val(x.r, a) || 0; if (r) cents += (Math.random() * 2 - 1) * r;
    const v = val(x.v, a) ?? 1;
    const node = play(name, { v, cents, delay: val(x.d, a) || 0, pan: x.pan ? x.pan(a) : 0, force: !!x.force });
    if (node) duckFx(val(x.duck, a) ?? Math.min(.45, v * .3));
  }
  function emit(event, arg) {
    const a = arg && typeof arg === 'object' ? arg : (BARE[event] ? { [BARE[event]]: arg } : {});
    if (SPECIAL[event]) { try { SPECIAL[event](a, arg); } catch (e) { /* never break the game */ } }
    const acts = CFG.events[event]; if (!acts || !speedOk() || !setup()) return;
    acts.forEach((x, i) => {
      if (!x.co) { fire(event, x, i, a); return; }
      // merged events: several cells report in the same frame; the strongest one speaks for them
      const key = event + ':' + i, p = pending.get(key), rank = val(x.rank, a) || 0;
      if (p) { if (rank > p.rank) { p.rank = rank; p.a = a; } return; }
      const rec = { rank, a }; pending.set(key, rec);
      setTimeout(() => { pending.delete(key); try { fire(event, x, i, rec.a); } catch (e) { /* never break the game */ } }, x.co);
    });
  }

  /* ---------- music: sets base, hotbox, slowgrow (4 layers each) and celebrate ---------- */
  const gainOf = (name, level) => { const g = CFG.levelGain[name]; return g ? g[Math.min(level, g.length - 1)] : 1; };
  const nearestLoaded = (M, level) => { let best = -1; M.layers.forEach((l, i) => { if (buffers[l] && (best < 0 || Math.abs(i - level) < Math.abs(best - level) || (Math.abs(i - level) === Math.abs(best - level) && i < best))) best = i; }); return best; };
  function playMusic(name, level, opt) {
    if (!MAN.music[name]) return;
    const isNew = wantMusic !== name; wantMusic = name;
    if (isNew && name !== 'celebrate') bonusLevel = name === 'base' ? 0 : bonusLevel;
    if (level === undefined) level = name === 'base' ? targetLevel() : name === 'celebrate' ? 0 : bonusLevel;
    if (music && music.name === name) { setLevel(level); return; }
    wantLevel = level;
    if (!setup()) return;
    const M = MAN.music[name];
    if (!setReady(name)) { loadList(M.layers.filter(has).slice().sort((x, y) => Math.abs(M.layers.indexOf(x) - level) - Math.abs(M.layers.indexOf(y) - level)), 2); return; }   // not loaded yet: fetched now, starts from onLoaded()
    const t = ctx.currentTime;
    // M.offset: where beat 1 sits inside the loop (the seam is a little before the downbeat, so no attack sits on it)
    const off = M.offset || 0;
    let start = t + .4, fadeIn = 1.2;
    if (opt && opt.beat1At) { start = opt.beat1At - off; fadeIn = .03; }
    if (music) {
      const old = music, beat = 60 / old.bpm;
      old.nodes.forEach(n => { if (!n) return; n.gain.gain.cancelScheduledValues(t); n.gain.gain.setValueAtTime(n.gain.gain.value, t); n.gain.gain.linearRampToValueAtTime(0, t + 2); n.src.stop(t + 2.1); });
      start = old.beat0 + Math.ceil((t + .05 + off - old.beat0) / beat) * beat - off;   // the new set's beat 1 lands on the old one's beat
      fadeIn = .6;
    }
    const lv = nearestLoaded(M, Math.min(level, M.layers.length - 1));
    const nodes = M.layers.map((l, i) => {
      if (!buffers[l]) return null;   // not loaded yet: attachLayer() adds it in sync
      // every music file holds pad seconds before and after the loop: it loops between pad and pad + loopSeconds
      const src = ctx.createBufferSource(); src.buffer = buffers[l]; src.loop = true;
      const pad = M.pad || 0; if (pad) { src.loopStart = pad; src.loopEnd = pad + M.loopSeconds; }
      const g = ctx.createGain(); g.gain.value = 0;
      // after the intro the loop opens on its first beat: what lies before it (the tail of the loop's last bar) stays silent
      if (i === lv && opt && opt.beat1At) { g.gain.setValueAtTime(0, start); g.gain.setValueAtTime(0, opt.beat1At - .012); g.gain.linearRampToValueAtTime(gainOf(name, lv), opt.beat1At - .002); }
      else if (i === lv) { g.gain.setValueAtTime(0, start); g.gain.linearRampToValueAtTime(gainOf(name, lv), start + fadeIn); }
      src.connect(g); g.connect(bus.music); src.start(start, pad);
      return { src, gain: g };
    });
    clearTimeout(downTimer); downTimer = 0;
    music = { name, start, beat0: start + off, bpm: M.bpm, nodes, level: lv, feature: name !== 'base' };
    M.layers.forEach(l => { if (!buffers[l]) one(l); });   // the layers still missing are fetched now, ahead of the queue
  }
  function stopMusic() {
    wantMusic = null; clearTimeout(downTimer); downTimer = 0;
    if (!music || !ctx) { music = null; return; }
    const t = ctx.currentTime, old = music; music = null;
    old.nodes.forEach(n => { if (!n) return; try { n.gain.gain.cancelScheduledValues(t); n.gain.gain.setValueAtTime(n.gain.gain.value, t); n.gain.gain.linearRampToValueAtTime(0, t + 1.2); n.src.stop(t + 1.3); } catch (e) { /* ended */ } });
  }
  function nextBeat() { const beat = 60 / music.bpm, t = ctx.currentTime + .02; return Math.max(music.start, music.beat0 + Math.ceil((t - music.beat0) / beat) * beat); }
  function crossTo(level, when) {
    if (!music.nodes[level]) { const M = MAN.music[music.name]; level = nearestLoaded(M, level); if (level < 0) return; }   // a layer still loading: the nearest one there
    music.nodes.forEach((n, i) => { if (!n) return; const g = n.gain.gain; g.cancelScheduledValues(when); g.setValueAtTime(g.value, when); g.linearRampToValueAtTime(i === level ? gainOf(music.name, level) : 0, when + .2); });
    music.level = level;
  }
  function setLevel(level, late) {
    wantLevel = level;
    if (!music || !ctx) return;
    level = clamp(level, 0, music.nodes.length - 1);
    if (level > music.level || (late && level !== music.level && music.nodes[level])) { clearTimeout(downTimer); downTimer = 0; crossTo(level, nextBeat()); }
    else if (level < music.level && !music.feature && !downTimer) downTimer = setTimeout(() => { downTimer = 0; if (music && !music.feature && wantLevel < music.level) crossTo(clamp(wantLevel, 0, music.nodes.length - 1), nextBeat()); }, 8 * 60 / music.bpm * 1000);
    else if (level >= music.level) { clearTimeout(downTimer); downTimer = 0; }
  }
  // the base game's layer: 0 nobody plays, 1 playing, 2 / 3 while a good tumble is fresh (CFG.exciteHold seconds)
  function targetLevel() {
    const t = nowS(), active = t - lastSpin < CFG.idleAfter ? 1 : 0;
    return Math.max(active, t - exciteAt < CFG.exciteHold ? exciteLevel : 0);
  }
  function tick() { if (music && !music.feature) setLevel(targetLevel()); }
  // base game: the events themselves tell how hot the tumble is (the size of a cluster, the length of the chain,
  // how far a grow spot has doubled, the value of a golden seed)
  function heat(kind, n) {
    const h = CFG.heat, lv = n >= h[kind + '3'] ? 3 : n >= h[kind + '2'] ? 2 : 0;
    if (!lv) return;
    if (lv >= exciteLevel || nowS() - exciteAt >= CFG.exciteHold) exciteLevel = lv;
    exciteAt = nowS();
    if (music && !music.feature) setLevel(targetLevel());
  }
  // the bonuses: the level follows what has happened so far and never goes down (standard 6.3)
  function bonusScore() {
    const name = music && music.feature && music.name !== 'celebrate' ? music.name : (wantMusic && wantMusic !== 'base' && wantMusic !== 'celebrate' ? wantMusic : null);
    if (!name) return;
    const th = CFG.bonusAt[name]; if (!th) return;
    const score = name === 'slowgrow' ? bonus.plants + 2 * bonus.lights + 3 * bonus.baskets : bonus.wins + Math.max(0, (bonus.spot - 2) * 2);
    let lv = 0; while (lv < th.length && score >= th[lv]) lv++;
    if (lv > bonusLevel) { bonusLevel = lv; if (music && music.name === name) setLevel(bonusLevel); else wantLevel = bonusLevel; }
  }
  // explicit control for the game, if it wants it: excitement = win so far / play amount
  function excite(x) {
    x = +x || 0;
    if (!music || !music.feature) { const lv = x >= 15 ? 3 : x >= 2 ? 2 : 0; if (lv) { if (lv >= exciteLevel || nowS() - exciteAt >= CFG.exciteHold) exciteLevel = lv; exciteAt = nowS(); } if (x > 0) lastSpin = nowS(); if (music) setLevel(targetLevel()); }
    else if (music.name !== 'celebrate') { const lv = x >= 100 ? 3 : x >= 40 ? 2 : x >= 10 ? 1 : 0; if (lv > bonusLevel) { bonusLevel = lv; setLevel(lv); } }
  }
  // the musical intro once (a drum fill), running straight into the base loop on its first beat
  function start() {
    if (!setup()) { startAsked = true; return; }     // sound is off: remembered, runs when sound is switched on
    startAsked = false; lastSpin = nowS();
    if (started) return; started = true;
    const go = () => { try { startNow(); } catch (e) { /* never break the game */ } };
    loadFirst().then(go, go);                         // the intro and the loop are a few hundred milliseconds away: wait for them
  }
  function startNow() {
    if (music || (wantMusic && wantMusic !== 'base')) return;   // the game has already asked for another state: no intro over it
    lastSpin = nowS();
    const I = MAN.intro, t0 = ctx.currentTime + .4;
    if (I && buffers[I.id]) {
      const n = play(I.id, { v: 1, dest: bus.music, force: true, delay: .4 });
      if (n && setReady('base')) { playMusic('base', 1, { beat1At: t0 + I.lead }); return; }
      if (n) { wantMusic = 'base'; wantLevel = 1; setTimeout(() => { if (!music) playMusic('base', 1); }, I.lead * 1000); return; }
    }
    playMusic('base', 1);
  }

  /* ---------- the music's low-pass: two things close it, the suspense (standard 6.4) and the PUFF ---------- */
  function cutoff(name, hz, down, up) {
    if (hz) cuts[name] = hz; else delete cuts[name];
    if (!bus) return;
    const target = Math.min(20000, ...Object.values(cuts)), f = bus.lp.frequency, t = ctx.currentTime;
    f.cancelScheduledValues(t); f.setValueAtTime(clamp(f.value, 100, 20000), t); f.exponentialRampToValueAtTime(target, t + (target < f.value ? down : up));
  }
  // suspense: one BONUS badge is missing. The music sinks behind a low-pass (20 kHz -> 150 Hz in 0.7 s) and the bed comes
  // in: water bubbling, a slow hand drum. hit true: the badge came (its own sound answers); false: a soft sigh; null: silent.
  function tension(on, hit) {
    if (!setup()) return;
    const t = ctx.currentTime;
    if (on) {
      if (!tense) { tense = { node: null }; cutoff('tease', 150, .7, .3); clearTimeout(timers.tease); timers.tease = setTimeout(() => tension(false, null), CFG.teaseMax * 1000); }
      if (!tense.node && buffers.tease_loop && speedOk()) { const n = play('tease_loop', { v: CFG.teaseVol, loop: true, force: true }); if (n) { n.gain.gain.setValueAtTime(0, t); n.gain.gain.linearRampToValueAtTime(CFG.teaseVol, t + .25); tense.node = n; } }
      else if (!buffers.tease_loop) one('tease_loop');
    } else {
      if (!tense) return;
      const n = tense.node; tense = null; clearTimeout(timers.tease);
      cutoff('tease', 0, .7, .3);
      if (n) { n.gain.gain.cancelScheduledValues(t); n.gain.gain.setTargetAtTime(0, t, .05); n.src.stop(t + .4); }
      if (hit === false && speedOk()) play('tease_miss', { v: .55, force: true });
    }
  }
  // the PUFF: while the sloth draws and holds his breath the music goes dull and quiet; the exhale lets it out again
  function breath(inhale) {
    clearTimeout(timers.puff);
    if (inhale) { cutoff('puff', CFG.puffHz, .9, .5); hold('puff', .55); timers.puff = setTimeout(() => breath(false), CFG.puffMax * 1000); }
    else if (cuts.puff || holds.puff !== undefined) { cutoff('puff', 0, .9, .5); hold('puff', null); }
  }
  // a music dip held for a reason ('count', 'max', or any name with a level); null releases it (standard 6.1)
  function hold(name, level) {
    if (typeof name === 'number') { level = name; name = 'game'; }          // hold(0.05) / hold(1)
    if (level === null || level === undefined || level >= 1) delete holds[name]; else holds[name] = level;
    if (!bus) return;
    const target = Math.min(1, ...Object.values(holds)), g = bus.hold.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(target, t + (target < g.value ? .15 : .6));
  }
  function holdFor(name, level, seconds) { hold(name, level); clearTimeout(timers['h_' + name]); timers['h_' + name] = setTimeout(() => hold(name, null), seconds * 1000); }
  // the count of a win: a loop of small ticks whose pitch climbs. { ms, x }: how long the count will run and how big
  // the win is (win / play amount); without them it climbs for three seconds and stays up. Returns stop().
  function countStart(a) {
    if (counting) counting(true);
    countT0 = nowS();
    const noop = () => {};
    if (!speedOk() || !setup()) { counting = noop; return; }
    const x = +a.x || 0, d = Math.max(.1, a.ms ? a.ms / 1000 : 3), rise = CFG.countRise[a.x === undefined ? 2 : CFG.countTier(x)];
    const n = play('count_loop', { v: .46, loop: true, force: true }); if (!n) { counting = noop; return; }
    const t = ctx.currentTime, r = n.src.playbackRate;
    r.setValueAtTime(1, t); r.linearRampToValueAtTime(Math.pow(2, rise / 1200), t + d);
    hold('count', CFG.hold.count);
    let done = false;
    counting = () => { if (done) return; done = true; hold('count', null); clearTimeout(timers.count); try { n.gain.gain.setTargetAtTime(0, ctx.currentTime, .02); n.src.stop(ctx.currentTime + .1); } catch (e) { /* ended */ } };
    clearTimeout(timers.count); timers.count = setTimeout(() => { if (counting) { counting(); counting = null; } }, (a.ms ? d + .05 : 20) * 1000);
  }
  function countStop(a) {
    const ran = nowS() - countT0, was = !!counting;
    if (counting) { counting(); counting = null; }
    if (a.silent || !speedOk() || !setup()) return;
    const x = a.x !== undefined ? +a.x : (was ? CFG.countSecToX(ran) : -1);
    if (x <= 0) return;                               // nothing was won, or no count was running: no closing sound (standard 6.8)
    const n = play(CFG.countEnd(x), { v: CFG.countEndVol(x), force: true }); if (n) duckFx(x <= 1 ? .2 : .5);
  }
  // tab hidden: the music fades out (effects are short); back: fade in
  function pause(p) {
    paused = !!p; if (!bus) return;
    const g = bus.pause.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(paused ? 0 : 1, t + (paused ? .15 : .8));
  }
  try { document.addEventListener('visibilitychange', () => pause(document.hidden)); } catch (e) { /* no document */ }
  // player settings (standard 6.1): separate music and effects volume, 0..1
  function volumes({ music: m, fx } = {}) {
    if (!setup()) return;
    const t = ctx.currentTime;
    if (m !== undefined) bus.music.gain.setTargetAtTime(CFG.musicGain * clamp(m, 0, 1), t, .05);
    if (fx !== undefined) bus.fx.gain.setTargetAtTime(clamp(fx, 0, 1), t, .05);
  }

  return {
    init(api) { if (api && api.sound) shell = api.sound; },
    get ok() { return !!getShell(); },
    wake() { setup(); },            // PLAY: the audio context exists now; fetches the core set only
    loadFirst, loadRest,
    emit, snd: emit, play: emit, start, music: (set, level) => (set === 'off' || set === false || set === null ? stopMusic() : playMusic(set, level)),
    mute() { /* the speaker button is the shell's master gain: nothing to do here */ },
    level: l => { if (music && music.feature) bonusLevel = Math.max(bonusLevel, l | 0); setLevel(l | 0); },
    excite, tension, hold, pause, volumes,
    count: (on, a) => (on === false ? countStop(a || {}) : countStart(typeof on === 'object' && on ? on : a || {})),
    events: () => [...new Set([...Object.keys(CFG.events), ...Object.keys(SPECIAL)])],
    config: CFG,
    stats() { return { ctx: !!ctx, decoded: Object.keys(buffers).length, files: Object.keys(MAN.files).length, restAsked, music: music && music.name, level: music && music.level, want: wantLevel, wantMusic, voices, ext, holds: { ...holds }, cuts: { ...cuts }, tense: !!tense, counting: !!counting, chain, bonus: { ...bonus }, bonusLevel }; },
  };
})();
