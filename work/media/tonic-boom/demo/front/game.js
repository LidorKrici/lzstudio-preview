/* Tonic Boom (folder: Snake Oil): the round. Plugs into the LZ shell (lz-core.js) and plays back a round's events on the picture (so-view.js).
 * The shell owns the wallet, the controls and the settlement. Nothing here decides a result. */
(() => {
  'use strict';
  const V = window.SOView, D = window.SO_DATA, CAP_X = D.cap / 100;
  const NAMES = { C: 'Clover', H: 'Horseshoe', D: 'Dice', A: 'Ace', R: 'Rabbit foot', T: 'Teeth', E: 'Glass eye', W: 'Gold watch' };
  const FIRST = ['HRECA' + 'CWTHR' + 'DBABD' + 'AHBEW' + 'TDRTC' + 'ECWDH', [50, 500, 5]];   // the board before the first PLAY: no win on it
  let api, bar, busy = false, bonus = null;
  // Sound: the game only says what happened. The mixer (sound.js) and its config decide what is heard.
  const snd = (name, arg) => { const S = window.TBSound; if (S) try { S.emit(name, arg); } catch (e) { /* sound never stops a round */ } };
  V.sfx = snd;

  /* ---------- rules: every number comes from the math (so-data.js) ---------- */
  const x = v => (v / 100).toString();
  const oftener = (D.stats.base.featureOneIn / D.stats.frontrow.featureOneIn).toFixed(1);
  // <i data-ico> is painted with the symbol's picture after the shell has built the sheet (paintIcons): no inline styles.
  const ico = (name, px = 52) => `<i class="so-ico" data-ico="${name}" data-px="${px}"></i>`;
  const PIC = { C: 'C', H: 'H', D: 'D', A: 'A', R: 'R', T: 'T_whole', E: 'E_whole', W: 'W_whole' };
  const RULES = `
    <h3>How to play</h3>
    <p>Choose your play amount and press PLAY. Thirty symbols drop into the wagon. ${D.minCount} or more of the same symbol anywhere on the board win. The winning symbols leave, the symbols above them fall, new symbols drop in from the top and the board is read again. This repeats until no new win appears. All the wins of a spin are added together.</p>
    <h3>Win table</h3>
    <p>Wins are multiples of the play amount, by how many of the symbol are on the board.</p>
    <div class="so-pays">
    ${[...D.syms].reverse().map(s => `<div class="so-pay">${ico(PIC[s], 56)}<b>${NAMES[s]}</b><dl>${['15+', '12–14', '10–11', '8–9'].map((n, i) => `<dt>${n}</dt><dd>${x(D.pays[s][3 - i])}×</dd>`).join('')}</dl></div>`).join('')}
    </div>
    <h3>Tonics</h3>
    <div class="so-feat">${ico('bottle_g', 44)}${ico('bottle_p', 44)}${ico('bottle_y', 44)}<p>A tonic bottle carries a multiplier from ×2 to ×1000. Bottles stay on the board while it falls. When the spin has won, every bottle on the board is opened: their multipliers are added together and the total multiplies the win of the spin. If the spin has not won, the bottles do nothing.</p></div>
    <div class="so-feat">${ico('X', 50)}<p><b>Double Dose</b> doubles the total of the bottles. On its own it counts as ×2.</p></div>
    <div class="so-feat">${ico('M', 50)}<p><b>Miracle Cure</b>: when no win is left on the board it is poured, and every charm (clover, horseshoe, dice and ace) turns into the same charm. The flask is used up.</p></div>
    <h3>The Medicine Show</h3>
    <div class="so-feat">${ico('S', 54)}<p>A column never holds more than one ticket. ${D.tickets.show} tickets start THE MEDICINE SHOW with ${D.spins.show} free spins, ${D.tickets.long} tickets with ${D.spins.long} free spins. In the show every opened tonic is poured into the barrel. The barrel never empties: its total multiplies every win until the show ends. A Double Dose doubles the whole barrel. ${D.tickets.more} or more tickets during the show add ${D.spins.extra} free spins, up to 60 spins in one show.</p></div>
    <h3>The Grand Elixir</h3>
    <div class="so-feat">${ico('bottle_y', 50)}<p>${D.tickets.elixir} tickets start THE GRAND ELIXIR with ${D.spins.grand} free spins: the barrel starts at ×${D.elixirStart} and every tonic is ×10 or more.</p></div>
    <h3>Features</h3>
    <p><b>FRONT ROW</b> is played for ${D.cost.frontrow}× the play amount on every spin. Tickets land more often: the show starts about ${oftener} times as often.</p>
    <p><b>TONIC SPIN</b> is played for ${D.cost.tonic}× the play amount: one spin that starts with at least two tonics and a win.</p>
    <p><b>THE MEDICINE SHOW</b> is played for ${D.cost.show}× the play amount: the show is instantly triggered with ${D.spins.show} free spins.</p>
    <p><b>THE GRAND ELIXIR</b> is played for ${D.cost.elixir}× the play amount: it is instantly triggered with ${D.spins.elixir} free spins, the barrel at ×${D.elixirStart} and every tonic ×10 or more.</p>
    <h3>Maximum win</h3>
    <p>A round can win up to ${CAP_X.toLocaleString('en-US')}× the play amount. When the total reaches it, the round ends there.</p>`;

  /* ---------- helpers ---------- */
  // money as the drawn gold glyphs can show it: digits, comma, period and the dollar sign
  const gold = (ctx, hundredths) => ctx.money(ctx.units(hundredths)).replace(/[^0-9.,$]/g, '');
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // a symbol's picture, cut from the symbols atlas with the stylesheet's object model (no inline style attributes)
  const SYM_AT = window.SO_ASSETS.atlases.find(a => a.file === 'sym.webp');
  const paint = (i, name, px) => { const f = SYM_AT.frames[name]; if (!f) return i; const k = px / Math.max(f.w, f.h); i.style.cssText = 'width:' + f.w * k + 'px;height:' + f.h * k + 'px;background:url(assets/sym.webp) ' + (-f.x * k) + 'px ' + (-f.y * k) + 'px/' + SYM_AT.w * k + 'px ' + SYM_AT.h * k + 'px no-repeat'; return i; };
  const icon = (name, px) => paint(el('i', 'so-ico'), name, px);
  const paintIcons = root => { if (root) root.querySelectorAll('i[data-ico]').forEach(i => { if (!i.style.width) paint(i, i.dataset.ico, Number(i.dataset.px) || 48); }); };
  // How big a win is for its mode. The tiers come from the math, by how often a round of the mode reaches them
  // (so-data.js): the first about once in 45 rounds, the top one about once in 450.
  const tierOf = (win, ctx) => { const t = D.tiers[ctx.mode] || D.tiers.base, x = win / (100 * ctx.cost); return x >= t[2] ? 2 : x >= t[1] ? 1 : x >= t[0] ? 0 : -1; };
  const barBonus = () => { if (!bar) return; if (bonus) bar.set({ state: 'bonus', bonus: { label: 'FREE SPINS', value: bonus.at + ' / ' + bonus.spins } }); else if (bar.state === 'bonus') bar.set({ state: 'ready' }); };
  // A tap in the middle of a spin (on the stage, on the spin button, or the space bar) hurries the rest of it along,
  // and a tap on a celebration takes it to its end.
  let hurry = false;
  const rush = () => { if (!busy) return; hurry = true; V.tap(); };
  const pace = ctx => ctx.speed() * (hurry ? 0.3 : 1);
  const nap = (ctx, ms) => ctx.sleep(hurry ? ms * 0.3 : ms);

  /* ---------- one spin ---------- */
  async function spin(e, ctx, total, shown) {
    const win = e.x || 0, steps = (e.k || []).filter(st => st.w.length).length;
    // A win under the play amount is over quickly: no pause on it and no count-up (the studio's rule).
    const small = !bonus && win > 0 && win < 100 * ctx.cost, quick = small ? Math.min(0.5, 0.3 / Math.max(1, steps)) : 1;
    if (bonus) { hurry = false; V.rush = false; bonus.at = e.f; barBonus(); }       // in the show a tap hurries one spin, not all of them
    V.speed = pace(ctx);
    V.sign(bonus && bonus.barrel ? 'x' + bonus.barrel : '', false);
    const need = bonus ? D.tickets.more : D.tickets.show, bet = 100 * ctx.cost; let teased = false, step = 0;
    snd(bonus ? 'fsSpin' : 'spin', bonus ? { at: e.f, of: bonus.spins } : undefined);
    await V.dropOut();
    await V.dropIn(e.g, e.b || [], { need, onTease: () => { teased = true; V.doc('shock'); snd('teaseOn'); } });
    if (teased) snd('teaseOff', { hit: V.count('S') >= need });
    const last = (e.k || []).length - 1;
    for (const [si, st] of (e.k || []).entries()) {
      V.speed = pace(ctx) * quick;
      let cured = -1;
      if (st.c) { V.doc('act'); snd('cure'); cured = await V.cure(st.c); await nap(ctx, small ? 40 : 140); }
      if (st.w.length) {
        const pay = st.w.reduce((t, w) => t + w[2], 0), n = st.w.reduce((t, w) => t + w[1], 0);
        snd('win', { step: ++step, n, x: pay / bet });
        const at = await V.showWins(st.w.map(w => w[0]));
        V.doc('act');
        V.popup(gold(ctx, pay), at.x, at.y, false);
        await nap(ctx, small ? 40 : 560);
        snd('pop', { step, n });
      }
      // The last fall of a small win is not waited for: the round is settled while the new symbols are still landing.
      const falls = V.collapse(st.w.map(w => w[0]), st.n, st.nb || [], cured);
      if (!(small && si === last && !((e.m || 1) > 1))) await falls; else falls.catch(() => {});
      if (!small) await nap(ctx, 70);
    }
    V.speed = pace(ctx) * quick;
    const tonics = V.tonics();
    if (win) {
      if ((e.m || 1) > 1) {
        // the tonics are opened one by one and add up on the sign
        let run = bonus ? bonus.barrel : 0;
        V.doc('act');
        for (const b of tonics) {
          const dose = b.s.code === 'X', big = !dose && b.s.val >= 100;
          await V.popTonic(b, big);
          run = dose ? Math.max(1, run) * 2 : run + b.s.val;
          V.sign('x' + run); snd('signUp', { total: run });
          await nap(ctx, small ? 30 : big ? 260 : 90);
        }
        if (bonus) bonus.barrel = e.m;
        V.sign('x' + e.m);
        if (small) V.popup(gold(ctx, win), V.HOLE.w / 2, V.HOLE.h * 0.48, true);
        else {
          await nap(ctx, 260);
          V.doc('laugh');
          snd('countStart', { x: win / bet, ms: 620 * pace(ctx) });
          V.countUp(Math.round(win / e.m), win, v => gold(ctx, v), V.HOLE.w / 2, V.HOLE.h * 0.48, () => snd('countEnd', { x: win / bet }));
          if (win >= 500 * ctx.cost) { const coins = Math.min(60, 6 + Math.floor(win / bet)); V.coins(coins); snd('coins', { n: coins }); }
          await nap(ctx, 1280);
        }
      }
      // a big win of a normal spin gets its celebration (in the show, the celebration comes once, at the end)
      if (!bonus && tierOf(win, ctx) >= 0 && shown(total + win) === ctx.units(total + win)) await celebrate(tierOf(win, ctx), win, ctx);
      else if (win >= 200 * ctx.cost) V.doc('laugh');
      total += win;
      ctx.setWin(shown(total), true);
      snd('excite', total / bet);
    } else if (tonics.length) { V.fizzle(); snd('fizzle'); if (!bonus) V.doc('sigh'); await nap(ctx, 260); }
    if (e.r) { V.doc('laugh'); snd('retrigger'); await V.card(null, ['+' + e.r, 'cap_free'], 1000); bonus.spins += e.r; barBonus(); }
    V.speed = pace(ctx);
    return total;
  }

  // the big win: Doc laughs, the music and the fanfare of its tier, the count under the medallion
  async function celebrate(tier, amount, ctx) {
    V.doc('laugh');
    // the tier's music starts with the count and lands its last chord with the number; a skipped count cuts to that chord
    await V.celebrate(tier, amount, v => gold(ctx, v), { onCount: ms => snd('bigWin', { tier, ms }), onLand: () => snd('bigWinEnd') });
  }
  // What the first screen and the first round do not need (most of the sound, four of Doc's clips) is fetched once,
  // in the background: a few seconds after the first round, or at once when a show opens.
  let restAsked = false;
  function loadLater(ms) {
    if (restAsked) return; restAsked = true;
    setTimeout(() => { V.loadClips(); const S = window.TBSound; if (S && S.loadRest) S.loadRest(); }, ms);
  }

  /* ---------- a round ---------- */
  async function play(events, ctx) {
    busy = true; V.busy = true; hurry = false; V.rush = false; document.body.classList.add('so-busy');
    const shown = h => Math.min(ctx.units(h), ctx.winUnits);     // the running win, never above the final (capped) win
    let total = 0, feature = false;
    for (const e of events) {
      if (e.t === 's') {
        total = await spin(e, ctx, total, shown);
        if (!bonus && (e.s || 0) >= D.tickets.show) {                 // the tickets that open the show
          V.doc('shock'); snd('bonusTrigger', { kind: e.s >= D.tickets.elixir ? 'elixir' : 'show', tickets: e.s });
          V.find('S').forEach(({ s }) => { V.tw(s, { s: 1.25 }, 220, 'back'); });
          await nap(ctx, 700);
        }
      } else if (e.t === 'b') {
        feature = true;
        bonus = { kind: e.k, spins: e.n, at: 0, barrel: e.c || 0 };
        loadLater(0);                                              // the show's music and Doc's bow are needed now
        if (bar) bar.show(false);
        V.doc('show'); snd('nightOn'); snd('music', e.k);
        await V.night(true);
        snd('titleCard');
        await V.card(e.k === 'elixir' ? 'cap_elixir' : 'cap_show', [String(e.n), 'cap_free'], 1500);
        barBonus(); if (bar) bar.show(true);
        V.sign(bonus.barrel ? 'x' + bonus.barrel : '', true);
      } else if (e.t === 'e') {
        if (bar) bar.show(false);
        hurry = false; V.rush = false;
        const tier = tierOf(total, ctx);
        if (tier >= 0 && !ctx.capped) await celebrate(tier, total, ctx);
        else if (!ctx.capped) { snd('bonusEnd', { x: total / (100 * ctx.cost) }); await V.card('cap_total', [gold(ctx, total)], 1500); }
        bonus = null; barBonus(); if (bar) bar.show(true);
        V.sign('', false);
        snd('nightOff'); snd('music', 'base');
        await V.night(false);
      }
    }
    if (ctx.capped) await celebrate(3, D.cap, ctx);
    if (bonus) { bonus = null; barBonus(); if (bar) bar.show(true); V.sign('', false); snd('nightOff'); snd('music', 'base'); await V.night(false); }
    ctx.setWin(ctx.winUnits, true);
    loadLater(4000);                                               // the first round is over: the rest comes in the background, a little later
    return { feature };
  }
  function reset() { busy = false; V.busy = false; hurry = false; V.rush = false; bonus = null; barBonus(); document.body.classList.remove('so-busy'); if (V.ready) { V.sign('', false); V.setBoard(FIRST[0], FIRST[1]); V.night(false); } }

  /* ---------- the bonus menu: the show's notice board ---------- */
  function bonusMenu(stage) {
    const btn = el('button', 'so-bonus-btn'); btn.type = 'button'; btn.setAttribute('aria-label', 'Bonus'); btn.append(icon('S', 40), el('span', '', 'BONUS'));
    const veil = el('div', 'so-veil'); veil.hidden = true;
    const panel = el('div', 'so-menu'); veil.append(panel); stage.append(btn, veil);
    const rows = [
      { mode: 'frontrow', seat: true, title: 'FRONT ROW', ico: 'S', vol: 3, text: 'Tickets land more often: the show starts about ' + oftener + ' times as often. It stays on until you switch it off.' },
      { mode: 'tonic', title: 'TONIC SPIN', ico: 'bottle_g', vol: 2, text: 'One spin that starts with at least two tonics and a win.' },
      { mode: 'show', title: 'THE MEDICINE SHOW', ico: 'bottle_p', vol: 4, text: D.spins.show + ' free spins. Every opened tonic goes into the barrel, and the barrel multiplies every win.' },
      { mode: 'elixir', title: 'THE GRAND ELIXIR', ico: 'bottle_y', vol: 5, text: D.spins.elixir + ' free spins. The barrel starts at ×' + D.elixirStart + ' and every tonic is ×10 or more.' },
    ];
    const close = () => { if (!veil.hidden) snd('menuClose'); veil.hidden = true; document.body.classList.remove('so-menu-open'); };
    const open = () => {
      if (busy || (LZ.state && (LZ.state.busy || LZ.state.auto))) return;
      panel.replaceChildren(el('div', 'so-menu-title', 'TONIGHT AT THE SHOW'));
      for (const r of rows) {
        const shell = r.seat ? document.querySelector('#lzModes button[data-mode="' + r.mode + '"]') : document.querySelector('.lz-feat[data-mode="' + r.mode + '"]');
        if (!shell || shell.hidden || shell.disabled) continue;
        const on = r.seat && api.mode === r.mode;
        const card = el('div', 'so-row' + (on ? ' on' : '')), mid = el('div', 'so-row-mid'), side = el('div', 'so-row-side'), pips = el('div', 'so-pips');
        for (let i = 0; i < 5; i++) pips.append(el('i', i < r.vol ? 'f' : ''));
        mid.append(el('b', '', r.title), el('p', '', r.text));
        const go = el('button', 'so-go', r.seat ? (on ? 'ON' : 'OFF') : 'START'); go.type = 'button';
        side.append(el('span', 'so-price', api.money(Math.round(LZ.state.amount * D.cost[r.mode]))), pips, go);
        card.append(icon(r.ico, 58), mid, side);
        card.addEventListener('click', () => {
          close();
          if (r.seat) document.querySelector('#lzModes button[data-mode="' + (on ? 'base' : r.mode) + '"]').click();
          else shell.click();
        });
        panel.append(card);
      }
      const x = el('button', 'so-x', 'CLOSE'); x.type = 'button'; x.addEventListener('click', close); panel.append(x);
      veil.hidden = false; document.body.classList.add('so-menu-open');      // the bar steps aside while the notice is up
      snd('menuOpen');
    };
    btn.addEventListener('click', open);
    veil.addEventListener('click', e => { if (e.target === veil) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !veil.hidden) close(); });
  }

  /* ---------- the replay card, in the words Engine's own example uses ---------- */
  function replayCard() {
    const P = (window.LZ && LZ.params) || {}; if (!P.replay) return;
    const bx = document.getElementById('lzReplay'); if (!bx) return;
    const social = !!(api && api.social) || /^(XSC|XGC|XEC|XRC|WRW)$/.test(String(P.currency || ''));
    const L0 = social ? ['Mode', 'Base Play', 'Feature Multiplier', 'Total Play Worth', 'Final Multiplier', 'Total Win'] : ['Mode', 'Base Bet', 'Cost Multiplier', 'Total Bet Cost', 'Payout Multiplier', 'Total Win'];
    const dl = el('dl', 'lz-facts so-replay');
    const dd = L0.map(l => { const w = el('span', 'so-fact'), d = el('dd', '', '–'); w.append(el('dt', '', l), d); dl.append(w); return d; });
    const g = id => (document.getElementById(id) || {}).textContent || '–';
    const sync = () => {
      dd[0].textContent = g('lzRpMode'); dd[1].textContent = g('lzRpAmount'); dd[2].textContent = g('lzRpX'); dd[3].textContent = g('lzRpCost'); dd[4].textContent = g('lzRpMult');
      const a = LZ.state.amount, xv = parseFloat(g('lzRpMult').replace(/[^0-9.]/g, ''));
      dd[5].textContent = Number.isFinite(xv) && a ? api.winMoney(Math.round(a * xv)) : '–';
    };
    const old = bx.querySelector('dl'); if (old) old.hidden = true;
    bx.append(dl);
    const mo = new MutationObserver(sync);
    ['lzRpMode', 'lzRpAmount', 'lzRpX', 'lzRpCost', 'lzRpMult'].forEach(id => { const n = document.getElementById(id); if (n) mo.observe(n, { childList: true, characterData: true, subtree: true }); });
    sync();
  }

  LZ.boot({
    id: 'tonic-boom', title: 'Tonic Boom', tagline: 'Step right up. Every bottle is a multiplier.', rtp: '96.30',
    layout: 'bar', shell: 2, celebrate: false,
    logo: '<img src="assets/logo.webp" alt="Tonic Boom">',
    modes: [
      { name: 'base', label: 'NORMAL', cost: D.cost.base, maxWin: CAP_X, note: '1×' },
      { name: 'frontrow', label: 'FRONT ROW', cost: D.cost.frontrow, maxWin: CAP_X, note: D.cost.frontrow + '×' },
      { name: 'tonic', kind: 'feature', label: 'TONIC SPIN', cost: D.cost.tonic, maxWin: CAP_X, blurb: 'One spin that starts with at least two tonics and a win.', confirmTitle: 'Take a sip?', confirmLabel: 'Start' },
      { name: 'show', kind: 'feature', label: 'THE MEDICINE SHOW', cost: D.cost.show, maxWin: CAP_X, blurb: D.spins.show + ' free spins. Every opened tonic goes into the barrel, and the barrel multiplies every win.', confirmTitle: 'Open the show?', confirmLabel: 'Start' },
      { name: 'elixir', kind: 'feature', label: 'THE GRAND ELIXIR', cost: D.cost.elixir, maxWin: CAP_X, blurb: D.spins.elixir + ' free spins. The barrel starts at ×' + D.elixirStart + ' and every tonic is ×10 or more.', confirmTitle: 'Pour the Grand Elixir?', confirmLabel: 'Start' },
    ],
    modeGroupLabel: 'Seat', featureName: 'the show', statLabel: 'Shows',
    playLabel: 'PLAY', busyLabel: 'PLAYING',
    introCards: [
      { title: 'TONICS', text: 'Every bottle is a multiplier. When the spin wins they are opened and ADD up.' },
      { title: 'SIDE EFFECTS', text: 'A Double Dose doubles the total. A Miracle Cure turns every charm into one.' },
      { title: 'THE MEDICINE SHOW', text: 'Four tickets open the free spins, where the barrel never empties.' },
    ],
    rules: RULES,
    preload: ['assets/logo.webp', 'assets/bg-day.webp', 'assets/bg-night.webp', 'assets/wagon.webp', 'assets/sym.webp', 'assets/ui.webp', 'assets/doc-still.webp', 'assets/ui/medal.webp', 'assets/ui/panel.webp', 'assets/ui/go.webp', 'assets/ui/plaque.webp', 'assets/ui/btn.webp', 'assets/ui/spin.webp'],
    async mount(stage, a) {
      api = a;
      stage.classList.add('so-stage'); document.querySelector('.lz-app').classList.add('so-app');
      await V.init(stage, { debug: /[?&]sodebug=1/.test(location.search) });
      V.onTap = rush;
      document.addEventListener('keydown', e => { if (e.code === 'Space') rush(); });
      V.setBoard(FIRST[0], FIRST[1]);
      if (!(LZ.params && LZ.params.replay)) bonusMenu(stage);
      replayCard();
    },
    // PLAY on the intro: the sound wakes with its small core set, the rag's introduction starts, the rest follows later
    onStart() { const S = window.TBSound; if (!S) return; try { S.wake(); S.start(); S.ambience('day'); setTimeout(() => S.loadRest(), 30000); } catch (e) { /* the game plays without sound */ } },
    onSound(on) { const S = window.TBSound; if (on && S) try { S.wake(); } catch (e) { /* ignore */ } },
    play, reset,
    idle() { busy = false; V.busy = false; hurry = false; V.rush = false; document.body.classList.remove('so-busy'); },
    onMode(m) { document.body.classList.toggle('so-frontrow', m === 'frontrow'); if (bar) bar.set({}); },
  });
  /* ---------- the intro: the show's poster ---------- */
  (function intro() {
    const box = document.getElementById('lzIntroCards'), wrap = document.getElementById('lzIntro'), play = document.getElementById('lzIntroPlay'); if (!box || !wrap) return;
    wrap.classList.add('so-intro');
    const acts = [
      ['bottle_y', 'THE TONICS', 'Every bottle is a multiplier, from ×2 to ×1000. When the spin wins, they are opened and ADD up.'],
      ['M', 'SIDE EFFECTS', 'A Double Dose doubles the total. A Miracle Cure turns every charm into the same charm.'],
      ['S', 'THE MEDICINE SHOW', 'Four tickets open the free spins. The barrel keeps every tonic and multiplies every win.'],
    ];
    const poster = el('div', 'so-poster');
    poster.append(el('div', 'so-poster-head', 'TONIGHT ON STAGE'));
    for (const [ico, title, text] of acts) { const row = el('div', 'so-act'), t = el('div', 'so-act-t'); t.append(el('b', '', title), el('span', '', text)); row.append(icon(ico, 46), t); poster.append(row); }
    const foot = el('div', 'so-poster-foot'), pips = el('span', 'so-pips'); for (let i = 0; i < 5; i++) pips.append(el('i', i < 4 ? 'f' : ''));
    foot.append(el('span', '', 'VOLATILITY'), pips, el('span', 'so-max', 'WINS UP TO ' + CAP_X.toLocaleString('en-US') + '×'));
    poster.append(foot);
    box.append(el('i', 'so-intro-doc'), poster); box.hidden = false;
    // whatever the window, the whole intro (with its PLAY button) is scaled to fit inside it
    const inn = wrap.querySelector('.lz-intro-in');
    const fit = () => {
      inn.style.transform = '';
      const foot = wrap.clientHeight > 330 ? 26 : 0;                 // the studio's line at the bottom keeps its room
      const r = inn.getBoundingClientRect(), W = wrap.clientWidth, H = wrap.clientHeight - foot, k = Math.min(1, (H - 12) / r.height, (W - 14) / r.width);
      if (k > 0.999 && r.bottom <= H) return;
      inn.style.transformOrigin = '0 0';
      inn.style.transform = 'translate(' + ((W - k * r.width) / 2 - r.left).toFixed(1) + 'px,' + ((H - k * r.height) / 2 - r.top).toFixed(1) + 'px) scale(' + k.toFixed(3) + ')';
    };
    new ResizeObserver(fit).observe(wrap); new ResizeObserver(fit).observe(inn); fit();
    // "do not show again": the next visits go straight to the game
    let skip = false; try { skip = localStorage.getItem('tonic-boom-intro') === 'off'; } catch (e) { /* storage may be closed */ }
    const lab = el('label', 'so-skip'), cb = el('input'); cb.type = 'checkbox'; lab.append(cb, el('span', '', "DON'T SHOW AGAIN")); wrap.querySelector('.lz-intro-in').append(lab);
    cb.addEventListener('change', () => { try { localStorage.setItem('tonic-boom-intro', cb.checked ? 'off' : 'on'); } catch (e) { /* ignore */ } });
    if (skip && play) new MutationObserver((l, o) => { if (!play.disabled) { o.disconnect(); setTimeout(() => play.click(), 120); } }).observe(play, { attributes: true, attributeFilter: ['disabled'] });
  })();

  // the info screen: paint the symbols into the sheet the shell has built (and again if the shell rebuilds it)
  // The shell's list of controls describes its own classic buttons (MIN, MAX, the row of modes, the round counters).
  // This game hides those behind its own bar and its BONUS sign, and Stake's guideline 235 asks for a guide to every
  // button that is really on the screen. So the list says what this game shows.
  const CONTROLS = [
    '<b>PLAY</b> (the round red button) starts a round with the selected play amount. The space bar does the same. Pressed during a round, either one hurries that round along. It does not change any result.',
    'The <b>arrows</b> next to AMOUNT raise and lower the play amount. Press the amount itself to choose from the whole list.',
    '<b>TURBO</b> (the lightning) speeds up the animations. It does not change any result.',
    '<b>AUTO</b> (the two circling arrows) opens the autoplay panel. Choose how many plays, and optionally stop when a single win reaches a size you pick, when your balance falls by a set amount, or when the show starts. Nothing starts until you press Start autoplay. Press STOP (or the space bar) at any time; the current round finishes first. Autoplay also stops if your balance is too low for the next play.',
    'The <b>BONUS</b> sign opens TONIGHT AT THE SHOW. <b>FRONT ROW</b> is switched ON and OFF there: while it is ON, PLAY and autoplay play every spin in FRONT ROW mode for ' + D.cost.frontrow + '× the play amount, and AMOUNT shows that total.',
    '<b>TONIC SPIN</b> (' + D.cost.tonic + '× the play amount), <b>THE MEDICINE SHOW</b> (' + D.cost.show + '×) and <b>THE GRAND ELIXIR</b> (' + D.cost.elixir + '×) are started from the same sign: START opens a confirmation that shows the price, and nothing is played until you confirm.',
    'The <b>menu</b> button (the three lines) opens <b>Game rules</b>, which is this page, and the <b>Sound</b> switch, which turns all sound on or off.',
    '<b>WIN</b> shows what the round has won so far, and the final win at the end. <b>BALANCE</b> updates when the round is settled.',
  ];
  const fixControls = root => {
    const h = root && [...root.querySelectorAll('h3')].find(x => x.textContent.trim().toLowerCase() === 'controls'), ul = h && h.nextElementSibling;
    if (!ul || ul.tagName !== 'UL' || ul.dataset.so) return;
    ul.dataset.so = '1'; ul.innerHTML = CONTROLS.map(t => '<li>' + t + '</li>').join('');
  };
  { const body = document.getElementById('lzRulesBody'); if (body) { paintIcons(body); fixControls(body); new MutationObserver(() => { paintIcons(body); fixControls(body); }).observe(body, { childList: true, subtree: true }); }
    const t = document.getElementById('lzRulesTitle'); if (t) t.textContent = 'HOW THE SHOW WORKS'; }

  // Stake's guideline 228: the space bar is the PLAY button and nothing else. While a menu, a notice or a list is open it
  // does nothing at all. The shell only knows its own notices, so without this the space bar started a round behind this
  // game's bonus menu and behind the bar's lists; and on a notice it "pressed" the focused button, as a browser does
  // (that started a feature from its confirmation). Enter still presses a focused button, and a tick box still ticks.
  {
    const anyOpen = () => document.body.classList.contains('so-menu-open') || !!document.querySelector('.lz-modal:not([hidden]), .lzb-pop:not([hidden])');
    const isSpace = e => e.code === 'Space' || e.key === ' ', typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '');
    let eaten = false;
    window.addEventListener('keydown', e => { if (isSpace(e) && !typing(e) && anyOpen()) { eaten = true; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    window.addEventListener('keyup', e => { if (isSpace(e) && !typing(e) && (eaten || anyOpen())) { e.preventDefault(); e.stopImmediatePropagation(); setTimeout(() => { eaten = false; }, 60); } }, true);
    window.addEventListener('click', e => { if (eaten && e.detail === 0) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }

  // the shared bar (LZ.Bar): only the accent is ours, the gold of the tonics
  // The interface's sounds: every button clicks, the amount arrows climb and fall with the amount.
  const level = () => { const L = (LZ.state && LZ.state.levels) || [], i = L.indexOf(LZ.state.amount); return L.length > 1 && i >= 0 ? i / (L.length - 1) : 0.5; };
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('button') : null; if (!b || b.disabled) return;
    if (b.matches('.lzb-arrow[data-k]')) { const up = b.dataset.k === 'plus'; setTimeout(() => snd(up ? 'betUp' : 'betDown', { level: level() }), 0); }
    else if (b.id === 'lzInfo') snd('menuOpen');
    else if (b.id === 'lzRulesClose') snd('menuClose');
    else if (!b.matches('.lzb-spin,#lzIntroPlay,#lzAction,.so-bonus-btn,.so-x')) snd('click');
  }, true);

  // The spin button is the hero of the bar: about 2.1 times the other buttons, on every layout (the studio's rule: 2 to 2.4).
  Object.assign(LZ.Bar.SIZES.desk, { b: 54, s: 112 }); Object.assign(LZ.Bar.SIZES.port, { b: 46, s: 96 });
  Object.assign(LZ.Bar.SIZES.land, { b: 44, s: 90 }); Object.assign(LZ.Bar.SIZES.tiny, { b: 36, s: 74 });
  // In FRONT ROW every spin is played for twice the play amount: the bar shows what a spin really takes.
  const seat = () => (LZ.api && LZ.api.mode === 'frontrow' ? D.cost.frontrow : 1);
  bar = LZ.Bar.attachShell({ accent: '#ffc93c', onLayout: () => { if (V.ready) V.layout(); }, onSpin: rush, money: u => LZ.api.money(Math.round(u * seat())) });
})();
