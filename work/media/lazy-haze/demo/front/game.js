/* Lazy Haze: the round. Plugs into the LZ shell (lz-core.js) and plays back a round's events (docs/spec.md, section 9)
 * on the picture (lh-view.js). The shell owns the wallet, the controls and the settlement. Nothing here decides a
 * result: every symbol, level, value and win on the screen is read from the book. */
(() => {
  'use strict';
  const V = window.LHView, D = window.LH_DATA, UI = window.LHUI, CELLS = 35, CAP = D.winCapX * 100;
  const TAP_HURRY = true;      // a tap in the middle of a spin hurries the rest of it along. false: only TURBO changes the speed
  // the board before the first PLAY: no win on it, no specials
  const FIRST = 'abcPd' + 'ceBaL' + 'dPbec' + 'JacdB' + 'bedPa' + 'LcaeJ' + 'edBcb';
  let api, bar, busy = false, bonus = null, hurry = false;
  const lv = new Array(CELLS).fill(0);                       // the spot level of every pane, rebuilt from the book's steps
  // Sound: the game only says what happened (docs/spec.md, section 12). The mixer decides what is heard, and the
  // game plays the same without it.
  const snd = (name, data) => { const S = window.LHSound; if (!S) return; try { if (S.emit) S.emit(name, data); else if (S.play) S.play(name, data); } catch (e) { /* sound never stops a round */ } };
  V.sfx = snd;

  /* ---------- helpers ---------- */
  // money as the drawn golden glyphs can show it: digits, comma, period and the dollar sign
  const gold = (ctx, hundredths) => ctx.money(ctx.units(hundredths)).replace(/[^0-9.,$]/g, '');
  const short = s => s.replace(/[.,]00$/, '');               // a value on a pot: whole amounts lose their cents
  const lvOf = v => Math.round(Math.log2(v)) + 1;            // a seed's value as a spot level: x2 is level 2 ... x128 is level 8
  // How big a win is for what the round was played for. The tiers come from the math (lh-data.js).
  // modeTiers: every mode's own thresholds in multiples of the play amount. Without it: `tiers`, in multiples of what the round was played for.
  const tierOf = (win, ctx) => { const own = D.modeTiers && D.modeTiers[ctx.mode], t = own || D.tiers, x = win / (own ? 100 : 100 * ctx.cost); return x >= t[2] ? 2 : x >= t[1] ? 1 : x >= t[0] ? 0 : -1; };
  const sizeTier = n => { let t = 0; D.sizes.forEach((s, i) => { if (n >= s) t = i; }); return t; };
  const barBonus = () => {
    if (!bar) return;
    if (bonus && bonus.kind === 'hotbox') bar.set({ state: 'bonus', bonus: { label: 'FREE SPINS', value: bonus.at + ' / ' + bonus.spins } });
    else if (bonus) bar.set({ state: 'bonus', bonus: { label: 'SLOW GROW', value: 'RESPIN ' + Math.max(1, bonus.at) } });
    else if (bar.state === 'bonus') bar.set({ state: 'ready' });
  };
  // A tap in the middle of a spin (on the stage, on the spin button, or the space bar) hurries the rest of it along,
  // and a tap on a celebration takes it to its end.
  const rush = () => { if (!busy) return; if (TAP_HURRY) hurry = true; V.tap(); };
  const pace = ctx => ctx.speed() * (hurry ? 0.3 : 1);
  const nap = (ctx, ms) => ctx.sleep(hurry ? ms * 0.3 : ms);
  const setLv = (i, l, grow) => { lv[i] = l; V.setSpot(i, l, grow); };
  // `l` on a step: every spot level after the step, as the math counted it. Whatever the picture has differently is put right.
  const trueLevels = l => { if (!l) return; for (let i = 0; i < CELLS; i++) { const x = parseInt(l[i], 36) || 0; if (x !== lv[i]) setLv(i, x, x > lv[i]); } };

  /* ---------- one spin ---------- */
  // The golden seeds that have just landed plant their values: the pane's level becomes at least the value's level.
  async function plantSeeds(gv, ctx) {
    if (!gv || !gv.length) return;
    if (gv.some(g => g[1] >= 16)) V.sloth('shock');
    await Promise.all(gv.map(([c, v], n) => nap(ctx, n * 90).then(() => { const l = Math.max(lv[c], lvOf(v)); lv[c] = l; return V.plantSeed(c, l); })));
    await nap(ctx, 120);
  }
  // One win step: the clusters light up with their amounts, their multipliers join in, the winners pop, every winning
  // pane grows one level, and the board falls.
  async function winStep(st, ctx, run, small) {
    const cl = st.c.map(([sym, cells, base, mult, win]) => ({ sym, cells, base, mult, win })), pay = cl.reduce((t, c) => t + c.win, 0);
    snd('win', sizeTier(Math.max(...cl.map(c => c.cells.length))));
    const motion = await V.showClusters(cl);
    await Promise.all(cl.map(c => V.clusterWin(c, v => gold(ctx, v))));
    run.total += pay; ctx.setWin(run.shown(run.total), true);
    await nap(ctx, small ? 80 : Math.max(360, Math.min(motion * 0.45, 720)));       // the symbols' own motion gets its moment
    snd('pop'); V.clearClusters();
    const gone = [...new Set(cl.flatMap(c => c.cells))];
    await V.pop(gone);
    for (const i of gone) setLv(i, Math.min(11, lv[i] + 1), true);
    await nap(ctx, small ? 30 : 190);
    snd('fall');
    await V.refill(st.n, st.gv);
    // new seeds plant their values, and a seed that fell to a new pane plants its value there too (mv)
    await plantSeeds([...(st.mv || []).map(([, to, v]) => [to, v]), ...(st.gv || [])], ctx);
    trueLevels(st.l);
  }
  // A PUFF: the sloth's long drag, the cloud over the nine panes, and under it the symbols turn into one.
  // It is the moment of the game: it keeps step with his clip and the cloud's own frames. In TURBO he skips the long drag.
  async function puffStep([joint, to, changed, area], l, ctx) {
    V.speed = ctx.speed() * (hurry ? 0.6 : 1);
    await V.puff(joint, area, { quick: ctx.fast() || hurry, onCover: () => {
      for (const i of area) setLv(i, Math.min(11, lv[i] + 1), true);
      for (const i of changed) V.swap(i, to);
    } });
    trueLevels(l);
    V.speed = pace(ctx);
    await nap(ctx, 120);
  }
  async function spin(e, ctx, run) {
    const win = e.w || 0, bet = 100 * ctx.cost, steps = e.k || [], wins = steps.filter(s => s.c).length;
    // A win under the play amount is over quickly: no pause on it, no count-up and no party (the studio's rule).
    const small = !bonus && win > 0 && win < bet;
    if (bonus) { hurry = false; V.rush = false; bonus.at = e.f || bonus.at + 1; barBonus(); }    // in a bonus a tap hurries one spin, not all of them
    V.speed = pace(ctx);
    // the spots: a normal spin starts clean, a HOTBOX spin starts from the levels the book gives
    if (e.fl) { for (let i = 0; i < CELLS; i++) { const l = parseInt(e.fl[i], 36) || 0; if (l !== lv[i]) setLv(i, l); } }
    else if (lv.some(Boolean) || !bonus) { lv.fill(0); V.clearSpots(); }
    const need = bonus ? D.retrigger.n : D.scatters.slowgrow; let teased = false;
    snd('spin');
    const out = V.dropOut(); await nap(ctx, 60);              // the new board is on its way while the old one leaves: the wall is never empty
    await V.dropIn(e.g, e.gv, { need, onTease: () => { teased = true; V.sloth('shock'); snd('tease'); } });
    await out;
    if (teased) snd('tease', { on: false, hit: V.count('S') >= need });
    await plantSeeds(e.gv, ctx);
    const from = run.total;
    for (const st of steps) {
      if (st.p) await puffStep(st.p, st.l, ctx);
      else if (st.c) await winStep(st, ctx, run, small);
    }
    run.total = from + win;                                    // the book's own total for the spin is the truth
    ctx.setWin(run.shown(run.total), true);
    const sc = e.sc || 0;
    if (teased && sc < need) { V.sloth('sigh'); }
    if (win > 0 && !small) {
      const tier = bonus ? -1 : tierOf(win, ctx);              // in a bonus the party comes once, at the end
      if (tier >= 0 && run.shown(run.total) === ctx.units(run.total)) await celebrate(tier, win, ctx);
      else if (wins > 1 || steps.some(s => s.c && s.c.length > 1)) {
        if (win >= bet * 2) V.sloth('cheer');
        snd('count', true);
        await V.countUp(0, win, v => gold(ctx, v), bonus ? 420 : 560, () => snd('count', false));
      }
    }
    if (sc >= need) {                                          // the badges that open a bonus (or add spins) show themselves
      for (const i of V.find('S')) { const s = V.symAt(i); V.tw(s, { s: 1.2 }, 220, 'back').then(() => V.tw(s, { s: 1 }, 260)); }
      await nap(ctx, 620);
    }
  }

  // the big win: the sloth cheers, and the count climbs the tiers under the medallion, each with its own fanfare
  // (the mixer's rule: send each tier when it is reached). The lines between the tiers come from the math.
  const tierLines = ctx => { const own = D.modeTiers && D.modeTiers[ctx.mode], t = own || D.tiers, unit = own ? 100 : 100 * ctx.cost; return t.map(x => x * unit); };
  async function celebrate(tier, amount, ctx) {
    V.sloth('cheer'); snd('music', 'celebrate');
    const x = amount / (100 * ctx.cost);
    await V.celebrate(tier, amount, v => gold(ctx, v), {
      lines: tierLines(ctx),
      onTier: k => { if (k >= 3) snd('max-win'); else snd('big-win', k + 1); },
      onCount: ms => snd('count', { on: true, ms, x }), onLand: () => snd('count', { on: false, x }),
    });
    snd('music', bonus ? bonus.kind : 'base');
  }

  /* ---------- SLOW GROW ---------- */
  const potText = (ctx, v) => short(gold(ctx, v));
  // One respin, in the order of the rules: every plant grows by its seed value, new things land, grow lights double
  // their column and leave, baskets gather everything into a jar, and a life is lost or all three come back.
  async function respin(e, ctx, run) {
    const g = bonus.g; hurry = false; V.rush = false; V.speed = pace(ctx); bonus.at = e.i; barBonus();
    const show = (c, how) => { const o = g.get(c), t = potText(ctx, o.v); V.potText(c, t); return V.potValue(c, o.v, t, how); };
    snd('respin');
    if (e.i > 1) {
      const plants = [...g].filter(([, o]) => o.k === 'p');
      if (plants.length) { snd('grow-tick'); await Promise.all(plants.map(([c, o], n) => nap(ctx, Math.min(n * 24, 400)).then(() => { o.v += o.seed; return show(c, 1); }))); }
    }
    await V.potsHop();
    if (e.land && e.land.length) {
      await Promise.all(e.land.map(([c, k, v], n) => nap(ctx, n * 80).then(() => { g.set(c, { k, v: v || 0, seed: v || 0 }); const t = k === 'p' ? potText(ctx, v) : ''; V.potText(c, t); return V.potLand(c, k, v || 0, t); })));
      await nap(ctx, 160);
    }
    for (const a of e.act || []) {
      if (a[0] === 'l') { await V.potLight(a[1], () => Promise.all((a[2] || []).map(c => { const o = g.get(c); if (!o) return 0; o.v *= 2; return show(c, 2); }))); g.delete(a[1]); }
      else { const src = [...g].filter(([c, o]) => c !== a[1] && (o.k === 'p' || o.k === 'j')).map(([c]) => c), t = potText(ctx, a[2]); await V.potBasket(a[1], src, t); g.set(a[1], { k: 'j', v: a[2], seed: 0 }); V.potText(a[1], t); }
      await nap(ctx, 140);
    }
    // the book's own list of what stands on the board is the truth: anything that differs is put right
    let sum = 0;
    for (const [c, k, v] of e.v || []) { sum += v; const o = g.get(c); if (!o) { g.set(c, { k, v, seed: v }); await V.potLand(c, k, v, potText(ctx, v)); } else if (o.v !== v) { o.v = v; show(c, 0); } }
    if (e.lives < bonus.lives) { snd('life-lost'); if (e.lives > 0) V.sloth('sigh'); }
    V.lives(e.lives); bonus.lives = e.lives; bonus.sum = Math.min(CAP, sum);
    ctx.setWin(run.shown(run.total + bonus.sum), true);
    await nap(ctx, e.land && e.land.length ? 260 : 420);
  }

  // What the first screen and the first round do not need (the sloth's other clips, the symbols' motion that is still
  // on its way, most of the sound) is fetched once, in the background.
  let restAsked = false;
  function loadLater(ms) {
    if (restAsked) return; restAsked = true;
    setTimeout(() => { V.loadClips(); V.loadAnims(); V.liveBg('base'); const S = window.LHSound; if (S && S.loadRest) try { S.loadRest(); } catch (e) { /* ignore */ } }, ms);
  }

  /* ---------- a round ---------- */
  async function play(events, ctx) {
    busy = true; V.busy = true; hurry = false; V.rush = false; document.body.classList.add('lh-busy');
    const run = { total: 0, shown: h => Math.min(ctx.units(h), ctx.winUnits) };     // the running win never goes above the final (capped) win
    let feature = false;
    for (const e of events) {
      if (!e || e.type === 'final') continue;
      if (e.t === 's') await spin(e, ctx, run);
      else if (e.t === 'b') {
        feature = true; hurry = false; V.rush = false; V.speed = ctx.speed();
        bonus = { kind: e.kind, spins: e.spins || 0, at: 0, lives: 3, sum: 0, g: new Map() };
        loadLater(0);                                              // the bonus needs its music, its room and the sloth's clips now
        if (bar) bar.show(false);
        V.sloth('bonus'); snd('bonus-open', e.kind); snd('music', e.kind);
        const room = V.scene(e.kind);
        await V.card(e.kind === 'hotbox' ? 'cap-hotbox' : 'cap-slowgrow', e.kind === 'hotbox' ? [String(e.spins || D.hotboxSpins), 'cap-freespins'] : ['ico:drop-full', 'ico:drop-full', 'ico:drop-full'], 1500);
        await room;
        V.banner(e.kind === 'hotbox' ? 'cap-hotbox' : 'cap-slowgrow');
        if (e.kind === 'slowgrow') { lv.fill(0); await V.gardenOn(D.plantValues[0], D.plantValues[D.plantValues.length - 1] * 4); V.livesOn(3); }
        barBonus(); if (bar) bar.show(true);
      } else if (e.t === 'r') {
        V.sloth('cheer'); snd('scatter', 5);
        await V.card(null, ['+' + e.add, 'cap-freespins'], 900, { dim: 0.5 });
        if (bonus) { bonus.spins = e.total; barBonus(); }
      } else if (e.t === 'g' && bonus) await respin(e, ctx, run);
      else if (e.t === 'be') {
        hurry = false; V.rush = false; V.speed = ctx.speed();
        if (e.kind === 'slowgrow' && e.full) { snd('scatter', 5); V.sloth('cheer'); V.potsCheer(); await V.card('cap-fullgarden', ['x2'], 1300, { dim: 0.5 }); }
        run.total += e.total || 0; ctx.setWin(run.shown(run.total), true);
        if (bar) bar.show(false);
        const tier = tierOf(run.total, ctx);
        if (!ctx.capped) {
          if (tier >= 0) await celebrate(tier, run.total, ctx);
          else { snd('bonus-total', run.total / 100); if (run.total >= 100 * ctx.cost) V.sloth('cheer'); await V.card('cap-totalwin', [gold(ctx, run.total)], 1700); }
        }
        await endBonus();
      }
    }
    if (ctx.capped) await celebrate(3, CAP, ctx);
    if (bonus) await endBonus();
    ctx.setWin(ctx.winUnits, true);
    loadLater(3500);                                               // the first round is over: the rest comes in the background, a little later
    return { feature };
  }
  // The way back from a bonus: the room turns back to night while the bonus's own things leave the wall (the garden
  // sinks away, or the grown spots wither), and the board's symbols drop back in.
  async function endBonus() {
    const k = bonus && bonus.kind; bonus = null;
    V.banner(null); barBonus(); if (bar) bar.show(true);
    snd('music', 'base');
    const room = V.scene('base');
    if (k === 'slowgrow') { await V.gardenOut(); lv.fill(0); await V.dropIn(FIRST); }
    else { lv.fill(0); await V.fadeSpots(); }
    await room;
  }
  function reset() {
    busy = false; V.busy = false; hurry = false; V.rush = false; bonus = null; barBonus(); document.body.classList.remove('lh-busy');
    if (V.ready) { V.gardenOff(); V.clearClusters(); lv.fill(0); V.clearSpots(); V.banner(null); V.setBoard(FIRST); V.scene('base'); if (bar) bar.show(true); }
  }

  const cost = m => D.modes[m].cost, X = D.winCapX;
  const T = UI.texts(D);
  LZ.boot({
    id: 'lazy-haze', title: 'Lazy Haze', tagline: 'Slow hands. Big harvest.', rtp: String(D.rtp.toFixed ? D.rtp.toFixed(2) : D.rtp),
    layout: 'bar', shell: 2, celebrate: false,
    logo: '<img src="assets/logo.webp" alt="Lazy Haze">',
    modes: [
      { name: 'base', label: 'NORMAL', cost: cost('base'), maxWin: X, note: '1×' },
      { name: 'greenthumb', label: D.modes.greenthumb.label, cost: cost('greenthumb'), maxWin: X, note: cost('greenthumb') + '×' },
      { name: 'puff', kind: 'feature', label: D.modes.puff.label, cost: cost('puff'), maxWin: X, blurb: T.puff, confirmTitle: 'Light one up?', confirmLabel: 'Start' },
      { name: 'slowgrow', kind: 'feature', label: D.modes.slowgrow.label, cost: cost('slowgrow'), maxWin: X, blurb: T.slowgrow, confirmTitle: 'Start the Slow Grow?', confirmLabel: 'Start' },
      { name: 'hotbox', kind: 'feature', label: D.modes.hotbox.label, cost: cost('hotbox'), maxWin: X, blurb: T.hotbox, confirmTitle: 'Close the door?', confirmLabel: 'Start' },
    ],
    modeGroupLabel: 'Care', featureName: 'a bonus', statLabel: 'Bonuses',
    playLabel: 'PLAY', busyLabel: 'PLAY',
    introCards: T.intro.map(([, title, text]) => ({ title, text })),
    rules: '',                                                    // the info screen is built by lh-ui.js from the math's numbers
    preload: UI.preload,
    async mount(stage, a) {
      api = a;
      stage.classList.add('lh-stage'); document.querySelector('.lz-app').classList.add('lh-app');
      await V.init(stage, { debug: /[?&]lhdebug=1/.test(location.search) });
      V.onTap = rush;
      document.addEventListener('keydown', e => { if (e.code === 'Space') rush(); });
      V.setBoard(FIRST);
      UI.mount(stage, a, { snd, isBusy: () => busy });
      const S = window.LHSound; if (S && S.init) try { S.init(a); } catch (e) { /* the game plays without sound */ }
    },
    // PLAY on the intro: the sound wakes, the room's music starts, the rest follows later
    onStart() { const S = window.LHSound; snd('music', 'base'); if (S) try { if (S.wake) S.wake(); if (S.start) S.start(); } catch (e) { /* the game plays without sound */ } V.rest.then(() => V.liveBg('base')); },
    onSound(on) { const S = window.LHSound; if (S) try { if (on && S.wake) S.wake(); if (S.mute) S.mute(!on); } catch (e) { /* ignore */ } },
    play, reset,
    idle() { busy = false; V.busy = false; hurry = false; V.rush = false; document.body.classList.remove('lh-busy'); },
    onMode(m) { document.body.classList.toggle('lh-greenthumb', m === 'greenthumb'); if (bar) bar.set({}); UI.onMode(m); },
  });
  bar = UI.afterBoot({ snd, rush, layout: () => { if (V.ready) V.layout(); } });
})();
