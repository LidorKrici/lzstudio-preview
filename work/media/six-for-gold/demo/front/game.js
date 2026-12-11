/* Six for Gold: the round. Plugs into the LZ shell (lz-core.js) and plays a round's events back on the picture
 * (sfg-view.js). The shell owns the wallet, the controls and the settlement. Nothing here decides a result. */
(() => {
  'use strict';
  const V = window.SFGView, D = window.SFG_DATA, CAP_X = D.cap / 100, ROWS = D.rows, REELS = D.reels;
  const NAMES = { U: 'Button', M: 'Marble', P: 'Bottle cap', T: 'Thimble', K: 'Key', O: 'Pocket watch', L: 'Pearls', R: 'Ruby ring', D: 'Diamond' };
  // the board before the first PLAY: no win on it, two coins and a nest to show what the game is about
  const FIRST = ['UOKD' + 'MCTL' + 'PRNK' + 'TLCM' + 'KDOP', [[5, 500], [14, 2500]]];
  let api, bar, busy = false, bonus = null;
  // Sound: the game only says what happened. The mixer (sound.js) decides what is heard.
  const S = () => window.SFGSound;
  const snd = (name, o) => { const m = S(); if (m && m.play) try { return m.play(name, o); } catch (e) { /* sound never stops a round */ } return null; };
  const loop = (name, o) => { const m = S(); if (m && m.loop) try { return m.loop(name, o); } catch (e) { /* ignore */ } return null; };
  const quiet = (h, ms) => { if (h && h.stop) try { h.stop(ms); } catch (e) { /* ignore */ } };
  const music = st => { const m = S(); if (m && m.music) try { m.music(st); } catch (e) { /* ignore */ } };
  V.sfx = snd;

  /* ---------- rules: every number comes from the math (sfg-data.js) ---------- */
  const x = v => (v / 100).toString();
  const oftener = (D.stats.base.featureOneIn / D.stats.earlybird.featureOneIn).toFixed(1);
  const ico = (name, px = 52) => `<i class="sfg-ico" data-ico="${name}" data-px="${px}"></i>`;
  const list = a => a.map(v => v + '×').join(', ');
  const LADDER = D.ladder.filter(([, m]) => m > 1);          // [[2,2],[5,3],[6,5],[7,10]]
  const RULES = `
    <h3>How to play</h3>
    <p>Choose your play amount and press PLAY. Five reels with four rows turn and stop. Matching symbols on neighbouring reels, from the first reel on the left, win. Coins carry a value, and the MAGPIE collects them.</p>
    <h3>Win table: ${Math.pow(ROWS, REELS).toLocaleString('en-US')} ways</h3>
    <p>A symbol wins when it is on three, four or five reels in a row, starting from the first reel on the left. Its position on a reel does not matter. Every combination is one way: the number of ways is the number of that symbol on each of those reels, multiplied together. The win of a symbol is the value below, times the play amount, times its ways. Only the longest run of each symbol counts, and the wins of all symbols are added together.</p>
    <div class="sfg-pays">
    ${[...D.syms].reverse().map(s => `<div class="sfg-pay">${ico('s_' + s, 58)}<b>${NAMES[s]}</b><dl>${[5, 4, 3].map(n => `<dt>${n}</dt><dd>${x(D.pays[s][n - 3])}×</dd>`).join('')}</dl></div>`).join('')}
    </div>
    <h3>The magpie</h3>
    <div class="sfg-feat">${ico('s_W', 56)}<p>The MAGPIE is WILD: she stands in for every symbol of the win table. She lands on reels 2 to 5, at most one on a reel. She also COLLECTS: every magpie on the board takes the value of every coin on the board. Two magpies collect twice.</p></div>
    <h3>Coins</h3>
    <div class="sfg-feat">${ico('coin_c', 46)}${ico('coin_s', 46)}${ico('coin_g', 46)}<p>A coin shows its value as a multiple of the play amount. A coin is worth nothing by itself: it wins only when a magpie collects it. Copper coins are worth up to 3×, silver coins 5× to 15×, gold coins 25× and more. Coin values in a normal spin: ${list(D.coins.base)}. In a SHINY SPIN: ${list(D.coins.shiny)}. In THE HOARD: ${list(D.coins.hoard)}. In THE GRAND HOARD: ${list(D.coins.grand)}.</p></div>
    <h3>Swoop and Loose Change</h3>
    <div class="sfg-feat">${ico('feather', 46)}<p>After the reels stop, one of two things can happen at random. <b>SWOOP</b>: there are coins on the board and no magpie, and a magpie lands on one of the symbols on reels 2 to 5. <b>LOOSE CHANGE</b>: there is a magpie on the board and no coins, and 2 to 5 coins drop onto symbols on the board. The wins and the collection are then read from the board as it is.</p></div>
    <h3>The Hoard</h3>
    <div class="sfg-feat">${ico('s_N', 56)}<p>A reel holds at most one NEST. 3 nests anywhere in a normal spin start THE HOARD with ${D.freeSpins} free spins. 4 nests start it with 2 magpies already on the wire. 5 nests start THE GRAND HOARD, with 4 magpies already on the wire. The win of the spin that brought the nests is kept.</p></div>
    <div class="sfg-feat">${ico('bird1', 50)}<p>Above the board is a wire with ${D.wire} places. In the free spins every magpie that lands (also one from a SWOOP) takes a place on the wire and adds 1 free spin. The number of magpies on the wire sets the multiplier of every collection: ${LADDER.map(([n, m]) => `from ${n} magpies ×${m}`).join(', ')}. A magpie first takes her place, and then collects with the multiplier she has just reached. After the wire is full, more magpies still add a spin and collect at ×${LADDER[LADDER.length - 1][1]}. There are no nests in the free spins. One round has at most ${D.maxSpins} free spins.</p></div>
    <table class="sfg-ladder"><tr><th>Magpies on the wire</th><th>Collection</th><th></th></tr>
      <tr><td>0 – 1</td><td>×1</td><td></td></tr><tr><td>2 – 4</td><td>×2</td><td>TWO FOR JOY</td></tr><tr><td>5</td><td>×3</td><td>FIVE FOR SILVER</td></tr><tr><td>6</td><td>×5</td><td>SIX FOR GOLD</td></tr><tr><td>7 and more</td><td>×10</td><td>SEVEN FOR A SECRET</td></tr></table>
    <h3>Features</h3>
    <p><b>EARLY BIRD</b> is played for ${D.cost.earlybird}× the play amount on every spin. Nests land more often: THE HOARD starts about ${oftener} times as often.</p>
    <p><b>SHINY SPIN</b> is played for ${D.cost.shiny}× the play amount: one spin that always shows at least ${D.shinyNeed.W} magpie and at least ${D.shinyNeed.C} coins, so there is always a collection. There are no nests in this spin.</p>
    <p><b>THE HOARD</b> is played for ${D.cost.hoard}× the play amount: it is instantly triggered with ${D.freeSpins} free spins and an empty wire.</p>
    <p><b>THE GRAND HOARD</b> is played for ${D.cost.grand}× the play amount: it is instantly triggered with ${D.freeSpins} free spins and 4 magpies already on the wire.</p>
    <h3>Maximum win</h3>
    <p>A round can win up to ${CAP_X.toLocaleString('en-US')}× the play amount. When the total reaches it, the round ends there.</p>`;

  /* ---------- helpers ---------- */
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  // a symbol's picture, cut from the symbols atlas
  const SYM_AT = window.SFG_ASSETS.atlases.find(a => a.file === 'sym.webp');
  const paint = (i, name, px) => { const f = SYM_AT.frames[name]; if (!f) return i; const k = px / Math.max(f.w, f.h); i.style.cssText = 'width:' + f.w * k + 'px;height:' + f.h * k + 'px;background:url(assets/sym.webp) ' + (-f.x * k) + 'px ' + (-f.y * k) + 'px/' + SYM_AT.w * k + 'px ' + SYM_AT.h * k + 'px no-repeat'; return i; };
  const icon = (name, px) => paint(el('i', 'sfg-ico'), name, px);
  const paintIcons = root => { if (root) root.querySelectorAll('i[data-ico]').forEach(i => { if (!i.style.width) paint(i, i.dataset.ico, Number(i.dataset.px) || 48); }); };
  // How big a win is for its mode. The tiers come from the math, by how often a winning round reaches them.
  const tierOf = (win, ctx) => { const t = D.tiers[ctx.mode] || D.tiers.base, v = win / 100; return v >= t[2] ? 2 : v >= t[1] ? 1 : v >= t[0] ? 0 : -1; };   // tiers and win: x of the play amount
  const multOf = n => { let m = 1; for (const [from, v] of D.ladder) if (n >= from) m = v; return m; };
  const LEVEL = { 2: ['cap_joy', 'level_joy'], 3: ['cap_silver', 'level_silver'], 5: ['cap_gold', 'level_gold'], 10: ['cap_secret', 'level_secret'] };
  const barBonus = () => { if (!bar) return; if (bonus) bar.set({ state: 'bonus', bonus: { label: 'FREE SPINS', value: String(Math.max(0, bonus.left)) } }); else if (bar.state === 'bonus') bar.set({ state: 'ready' }); };
  const hudBonus = () => { V.hud(bonus ? { left: Math.max(0, bonus.left), mult: multOf(bonus.birds) } : null); document.body.classList.toggle('sfg-fs', !!bonus); barBonus(); };

  /* ---------- one spin ---------- */
  // the cells of the ways wins on a board: for every winning symbol, its cells (and the magpies) on the first k reels
  function winCells(g, wins) {
    const out = new Set();
    for (const [sym, k] of wins) for (let c = 0; c < k; c++) for (let r = 0; r < ROWS; r++) { const ch = g[c * ROWS + r]; if (ch === sym || ch === 'W') out.add(c * ROWS + r); }
    return [...out].map(i => [Math.floor(i / ROWS), i % ROWS]);
  }
  async function spin(e, ctx, total, shown) {
    const free = !!e.f, turbo = ctx.fast(), vals = new Map(e.cv || []);
    V.speed = ctx.speed();
    if (bonus) { bonus.left--; hudBonus(); }
    snd('spin_start'); const whirr = loop('reel_spin');
    V.spinStart();
    await ctx.sleep(turbo ? 160 : 480);
    // the reels land left to right. When two nests are down and a third would open the bonus, the reels still turning
    // are held longer: the tension is real, the next reel can bring it.
    const stops = []; let nests = 0, tease = null;
    const colOf = c => [0, 1, 2, 3].map(r => ({ code: e.g[c * ROWS + r], v: vals.get(c * ROWS + r) || 0 }));
    const landed = c => {
      if (!turbo) snd('reel_stop', { rate: 0.94 + c * 0.03 });
      for (let r = 0; r < ROWS; r++) { const ch = e.g[c * ROWS + r]; if (ch === 'C') { V.land(c, r); snd('land_coin', { delay: r * 20 }); } else if (ch === 'W') { V.land(c, r); snd('land_wild'); } else if (ch === 'N') { V.land(c, r); snd('land_nest_' + Math.min(3, ++nests)); } }
    };
    for (let c = 0; c < REELS; c++) {
      const can = !free && nests >= 2 && !turbo;                      // the third nest is one reel away
      if (can) {
        await Promise.all(stops);
        if (!tease) { tease = loop('anticipation'); V.mag('peer'); }
        await ctx.sleep(1000);
      } else if (c > 0 && !turbo) await ctx.sleep(150);
      stops.push(V.stopReel(c, colOf(c)).then(() => landed(c)));
      if (can) await stops[stops.length - 1];
    }
    await Promise.all(stops);
    quiet(whirr, 80); quiet(tease, 200); if (turbo) snd('reel_stop_all');
    // the board as it is read: the reels, then the random feature
    const g = [...e.g], coins = new Map(e.cv || []);
    if (e.fx) {
      await ctx.sleep(180);
      if (e.fx.k === 'swoop') { snd('swoop'); V.callout('cap_swoop'); await V.swoop(e.fx.at); g[e.fx.at] = 'W'; snd('land_wild'); }
      else { snd('loose_change'); V.callout('cap_loose'); await V.drop(e.fx.c); for (const [cell, v] of e.fx.c) { g[cell] = 'C'; coins.set(cell, v); } }
      await ctx.sleep(120);
    }
    const bet = 100 * ctx.cost; let won = 0;
    // 1. the ways wins: the winning symbols play their animation together
    if (e.w && e.w.length) {
      const pay = e.w.reduce((t, w) => t + w[3], 0), cells = winCells(g, e.w), high = e.w.some(w => 'OLRD'.includes(w[0]));
      snd(pay < bet ? 'win_small' : pay < bet * 5 ? 'win_1' : pay < bet * 20 ? 'win_2' : 'win_3'); snd(high ? 'sym_high' : 'sym_low');
      const mid = { x: V.HOLE.x + V.HOLE.w / 2, y: V.HOLE.y + V.HOLE.h / 2 };
      V.popup(ctx.winMoney(ctx.units(pay)), mid, V.CH * (pay < bet ? 0.36 : 0.52));
      if (turbo) await ctx.sleep(420); else await V.showWins(cells);
      V.undim();
      won += pay; ctx.setWin(shown(total + won), true);
    }
    // 2. the magpies: in the free spins each one first takes her place on the wire, then collects
    const magpies = []; g.forEach((ch, cell) => { if (ch === 'W') magpies.push(cell); });
    const perch = new Map(e.pr || []), col = new Map((e.col || []).map(([cell, m, a]) => [cell, [m, a]])), coinList = [...coins.entries()].sort((a, b) => a[0] - b[0]);
    for (const cell of magpies) {
      if (bonus && perch.has(cell)) {
        const n = perch.get(cell), before = multOf(bonus.birds), after = multOf(n);
        snd('perch'); await V.perch(cell, n);
        bonus.birds = n; bonus.left++; snd('extra_spin'); hudBonus();
        if (!(after > before && LEVEL[after])) V.callout('cap_plus1', 0.12);
        if (after > before && LEVEL[after]) {                         // a step of the ladder
          const [cap, sound] = LEVEL[after];
          snd(sound); V.mag('cheer'); if (after >= 5) { V.mood('gold'); music('gold'); }
          await V.levelUp(cap, after);
        }
      }
      if (col.has(cell)) {
        const [m, amount] = col.get(cell); let i = 0;
        snd('collect_start'); V.mag('act'); V.callout('cap_collect', 0.82);
        await V.collect(cell, coinList, m, ctx.winMoney(ctx.units(amount)), { onCoin: () => snd('collect_coin_' + Math.min(8, ++i)), onMult: () => snd('win_2'), onTotal: () => snd('collect_total') });
        won += amount; ctx.setWin(shown(total + won), true);
      }
    }
    // 3. three nests: the bonus is on its way
    if (e.n) {
      snd('bonus_trigger'); V.mag('cheer');
      const acts = []; g.forEach((ch, cell) => { if (ch === 'N') acts.push(V.act(Math.floor(cell / ROWS), cell % ROWS)); });
      await Promise.all(acts); await ctx.sleep(300);
    }
    // a big win of a normal spin gets its celebration (in the bonus the celebration comes once, at the end)
    if (!bonus && !e.n && won > 0 && tierOf(won, ctx) >= 0 && shown(total + won) === ctx.units(total + won)) await celebrate(tierOf(won, ctx), won, ctx);
    return total + won;
  }
  async function celebrate(tier, amount, ctx) {
    const m = S(); if (m && m.duck) try { m.duck(4000); } catch (e) { /* ignore */ }
    snd(tier >= 3 ? 'maxwin' : 'bigwin_' + (tier + 1));
    let count = null;
    await V.celebrate(tier, amount, v => ctx.winMoney(ctx.units(v)), { onCount: () => { count = loop('bigwin_loop'); }, onLand: () => { quiet(count, 60); snd('bigwin_end'); } });
  }
  // What the first screen and the first round do not need (the symbols' animations, three of the magpie's clips, most of
  // the sound, the living street) is fetched once, in the background.
  let restAsked = false;
  function loadLater(ms) {
    if (restAsked) return; restAsked = true;
    setTimeout(() => { V.loadAnims(); V.loadClips(); V.liveBg(); const m = S(); if (m && m.loadRest) try { m.loadRest(); } catch (e) { /* ignore */ } }, ms);
  }

  /* ---------- a round ---------- */
  async function play(events, ctx) {
    busy = true; V.busy = true; document.body.classList.add('sfg-busy');
    const shown = h => Math.min(ctx.units(h), ctx.winUnits);       // the running win, never above the final (capped) win
    let total = 0, feature = false;
    for (const e of events) {
      if (e.t === 's') total = await spin(e, ctx, total, shown);
      else if (e.t === 'b') {
        feature = true; bonus = { kind: e.k, left: e.spins, birds: e.birds || 0 };
        loadLater(0);
        if (bar) bar.show(false);
        V.mood('hoard'); music('bonus'); snd('bonus_card');
        V.setWire(bonus.birds);
        await V.card([e.k === 'grand' ? 'cap_grand' : 'cap_hoard', 'cap_free'], V.digits(String(e.spins), 120), 1500);
        hudBonus(); if (bar) bar.show(true);
      } else if (e.t === 'e') {
        if (bar) bar.show(false);
        const tier = tierOf(total, ctx);
        if (!ctx.capped) {
          if (tier >= 0) await celebrate(tier, total, ctx);
          else { snd('bonus_end'); await V.card(['cap_total'], ctx.winMoney(Math.min(ctx.units(total), ctx.winUnits)), 1600); }
        }
        endBonus();
      }
    }
    if (ctx.capped) await celebrate(3, D.cap, ctx);
    if (bonus) endBonus();
    ctx.setWin(ctx.winUnits, true);
    loadLater(1500);                                               // the first round is over: the rest comes in the background
    return { feature };
  }
  function endBonus() { bonus = null; V.hud(null); document.body.classList.remove('sfg-fs'); barBonus(); if (bar) bar.show(true); V.setWire(0); V.mood(''); music('base'); }
  function reset() { busy = false; V.busy = false; document.body.classList.remove('sfg-busy'); bonus = null; if (V.ready) { V.hud(null); V.setWire(0); V.mood(''); V.setBoard(FIRST[0], FIRST[1]); } barBonus(); }

  /* ---------- the features menu: the jeweller's window ---------- */
  function bonusMenu(stage) {
    const btn = el('button', 'sfg-bonus'); btn.type = 'button'; btn.setAttribute('aria-label', 'Bonus');
    const veil = el('div', 'sfg-veil'); veil.hidden = true;
    const panel = el('div', 'sfg-menu'); veil.append(panel); stage.append(btn, veil);
    const rows = [
      { mode: 'earlybird', seat: true, title: 'EARLY BIRD', ico: 's_N', vol: 3, text: 'Nests land more often: THE HOARD starts about ' + oftener + ' times as often. It stays on until you switch it off.' },
      { mode: 'shiny', title: 'SHINY SPIN', ico: 'coin_g', vol: 2, text: 'One spin with at least ' + D.shinyNeed.W + ' magpie and at least ' + D.shinyNeed.C + ' coins: there is always a collection.' },
      { mode: 'hoard', title: 'THE HOARD', ico: 'bird1', vol: 4, text: D.freeSpins + ' free spins. Every magpie sits on the wire, adds a spin and raises the collection up to ×10.' },
      { mode: 'grand', title: 'THE GRAND HOARD', ico: 'bird3', vol: 5, text: D.freeSpins + ' free spins with 4 magpies already on the wire: the next one is FIVE FOR SILVER.' },
    ];
    const close = () => { if (!veil.hidden) snd('ui_close'); veil.hidden = true; document.body.classList.remove('sfg-menu-open'); };
    const open = () => {
      if (busy || (LZ.state && (LZ.state.busy || LZ.state.auto))) return;
      panel.replaceChildren(el('div', 'sfg-menu-title', 'FEATURES'));
      for (const r of rows) {
        const shell = r.seat ? document.querySelector('#lzModes button[data-mode="' + r.mode + '"]') : document.querySelector('.lz-feat[data-mode="' + r.mode + '"]');
        if (!shell || shell.hidden || shell.disabled) continue;
        const on = r.seat && api.mode === r.mode;
        const card = el('div', 'sfg-row' + (on ? ' on' : '')), mid = el('div', 'sfg-row-mid'), side = el('div', 'sfg-row-side'), pips = el('div', 'sfg-pips');
        for (let i = 0; i < 5; i++) pips.append(el('i', i < r.vol ? 'f' : ''));
        mid.append(el('b', '', r.title), el('p', '', r.text));
        const go = el('button', 'sfg-go', r.seat ? (on ? 'ON' : 'OFF') : 'START'); go.type = 'button';
        side.append(el('span', 'sfg-price', api.money(Math.round(LZ.state.amount * D.cost[r.mode]))), pips, go);
        card.append(icon(r.ico, 58), mid, side);
        card.addEventListener('click', () => { close(); if (r.seat) document.querySelector('#lzModes button[data-mode="' + (on ? 'base' : r.mode) + '"]').click(); else shell.click(); });
        panel.append(card);
      }
      const xb = el('button', 'sfg-x', 'CLOSE'); xb.type = 'button'; xb.addEventListener('click', close); panel.append(xb);
      veil.hidden = false; document.body.classList.add('sfg-menu-open'); snd('ui_open');
    };
    btn.addEventListener('click', open);
    veil.addEventListener('click', e => { if (e.target === veil) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !veil.hidden) close(); });
    // the button hangs beside the board on a wide window, and under it on an upright phone
    V.onLayout = L => {
      const F = window.SFG_ASSETS.frame, s = L.s;
      if (L.wide) { const w = Math.max(46, Math.min(150, L.sideW * 0.6)); btn.style.cssText = `width:${w}px;left:${(L.sideW - w) / 2}px;top:${Math.min(L.H * 0.46, L.H - w)}px`; btn.hidden = L.sideW < 60; }
      else { const w = Math.max(64, Math.min(110, L.W * 0.24)), y = L.by + F.h * s + 6; btn.style.cssText = `width:${w}px;left:${L.W * 0.04}px;top:${Math.min(y, L.H - w * 0.72)}px`; btn.hidden = false; }
    };
  }

  /* ---------- the replay card, in the words Engine's own example uses ---------- */
  function replayCard() {
    const P = (window.LZ && LZ.params) || {}; if (!P.replay) return;
    const bx = document.getElementById('lzReplay'); if (!bx) return;
    const social = !!(api && api.social) || /^(XSC|XGC|XEC|XRC|WRW)$/.test(String(P.currency || ''));
    const L0 = social ? ['Mode', 'Base Play', 'Feature Multiplier', 'Total Play Worth', 'Final Multiplier', 'Total Win'] : ['Mode', 'Base Bet', 'Cost Multiplier', 'Total Bet Cost', 'Payout Multiplier', 'Total Win'];
    const dl = el('dl', 'lz-facts sfg-replay');
    const dd = L0.map(l => { const w = el('span', 'sfg-fact'), d = el('dd', '', '–'); w.append(el('dt', '', l), d); dl.append(w); return d; });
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
    id: 'six-for-gold', title: 'Six for Gold', tagline: 'Five for silver, six for gold.', rtp: '96.30',
    layout: 'bar', shell: 2, celebrate: false,
    logo: '<img src="assets/logo.webp" alt="Six for Gold">',
    modes: [
      { name: 'base', label: 'NORMAL', cost: D.cost.base, maxWin: CAP_X, note: '1×' },
      { name: 'earlybird', label: 'EARLY BIRD', cost: D.cost.earlybird, maxWin: CAP_X, note: D.cost.earlybird + '×' },
      { name: 'shiny', kind: 'feature', label: 'SHINY SPIN', cost: D.cost.shiny, maxWin: CAP_X, blurb: 'One spin with at least ' + D.shinyNeed.W + ' magpie and at least ' + D.shinyNeed.C + ' coins: there is always a collection.', confirmTitle: 'Take a shiny spin?', confirmLabel: 'Start' },
      { name: 'hoard', kind: 'feature', label: 'THE HOARD', cost: D.cost.hoard, maxWin: CAP_X, blurb: D.freeSpins + ' free spins. Every magpie sits on the wire, adds a spin and raises the collection up to ×10.', confirmTitle: 'Open the Hoard?', confirmLabel: 'Start' },
      { name: 'grand', kind: 'feature', label: 'THE GRAND HOARD', cost: D.cost.grand, maxWin: CAP_X, blurb: D.freeSpins + ' free spins with 4 magpies already on the wire.', confirmTitle: 'Open the Grand Hoard?', confirmLabel: 'Start' },
    ],
    modeGroupLabel: 'Spin', featureName: 'the Hoard', statLabel: 'Hoards',
    playLabel: 'PLAY', busyLabel: 'PLAYING',
    introCards: [
      { title: 'COINS', text: 'Coins carry a value. The magpie is wild and collects every coin on the board.' },
      { title: 'THE WIRE', text: 'In the free spins every magpie sits on the wire, adds a spin and raises the collection up to ×10.' },
      { title: '1024 WAYS', text: 'Matching symbols on neighbouring reels win, from the first reel on the left.' },
    ],
    rules: RULES,
    preload: ['assets/logo.webp', 'assets/bg-wide.webp', 'assets/bg-tall.webp', 'assets/frame.webp', 'assets/cells.webp', 'assets/sym.webp', 'assets/blur.webp', 'assets/caps.webp', 'assets/magpie-still.webp', 'assets/ui/panel.webp', 'assets/ui/plaque.webp', 'assets/ui/btn.webp', 'assets/ui/btnOn.webp', 'assets/ui/spin.webp', 'assets/ui/sign.webp'],
    async mount(stage, a) {
      api = a;
      stage.classList.add('sfg-stage'); document.querySelector('.lz-app').classList.add('sfg-app');
      await V.init(stage, { debug: /[?&]sfgdebug=1/.test(location.search) });
      document.addEventListener('keydown', e => { if ((e.code === 'Space' || e.key === ' ') && V.onSkip) V.onSkip(); });
      V.setBoard(FIRST[0], FIRST[1]);
      if (!(LZ.params && LZ.params.replay)) bonusMenu(stage);
      V.layout();
      replayCard();
    },
    // PLAY on the intro: the sound wakes with its small first set, the rest follows after the first round
    onStart() { const m = S(); if (m) try { if (m.init) m.init(api); if (m.loadFirst) m.loadFirst().then(() => music('base')).catch(() => {}); } catch (e) { /* the game plays without sound */ } },
    onFast(on) { const m = S(); if (m && m.setSpeed) try { m.setSpeed(on ? 0.5 : 1); } catch (e) { /* ignore */ } },
    play, reset,
    idle() { busy = false; V.busy = false; document.body.classList.remove('sfg-busy'); },
    onMode(m) { document.body.classList.toggle('sfg-earlybird', m === 'earlybird'); if (bar) bar.set({}); },
  });

  /* ---------- the intro: the shop window's notice ---------- */
  (function intro() {
    const box = document.getElementById('lzIntroCards'), wrap = document.getElementById('lzIntro'), playB = document.getElementById('lzIntroPlay'); if (!box || !wrap) return;
    wrap.classList.add('sfg-intro');
    const acts = [
      ['coin_g', 'COINS AND THE MAGPIE', 'Coins carry a value. The magpie is wild, and she collects every coin on the board.'],
      ['bird3', 'THE WIRE', 'In the free spins every magpie sits on the wire and adds a spin. The collection climbs: ×2, ×3, ×5, ×10.'],
      ['s_N', 'THE HOARD', 'Three nests open ' + D.freeSpins + ' free spins. Five nests open THE GRAND HOARD.'],
    ];
    const poster = el('div', 'sfg-poster');
    for (const [ic, title, text] of acts) { const row = el('div', 'sfg-act'), t = el('div', 'sfg-act-t'); t.append(el('b', '', title), el('span', '', text)); row.append(icon(ic, 50), t); poster.append(row); }
    const foot = el('div', 'sfg-poster-foot'), pips = el('span', 'sfg-pips'); for (let i = 0; i < 5; i++) pips.append(el('i', i < 4 ? 'f' : ''));
    foot.append(el('span', '', 'VOLATILITY'), pips, el('span', 'sfg-max', 'WINS UP TO ' + CAP_X.toLocaleString('en-US') + '×'));
    poster.append(foot);
    box.append(el('i', 'sfg-intro-mag'), poster); box.hidden = false;
    // whatever the window, the whole intro (with its PLAY button) is scaled to fit inside it
    const inn = wrap.querySelector('.lz-intro-in');
    const fitIn = () => {
      inn.style.transform = '';
      const footH = wrap.clientHeight > 330 ? 26 : 0;
      const r = inn.getBoundingClientRect(), W = wrap.clientWidth, H = wrap.clientHeight - footH, k = Math.min(1, (H - 12) / r.height, (W - 14) / r.width);
      if (k > 0.999 && r.bottom <= H) return;
      inn.style.transformOrigin = '0 0';
      inn.style.transform = 'translate(' + ((W - k * r.width) / 2 - r.left).toFixed(1) + 'px,' + ((H - k * r.height) / 2 - r.top).toFixed(1) + 'px) scale(' + k.toFixed(3) + ')';
    };
    new ResizeObserver(fitIn).observe(wrap); new ResizeObserver(fitIn).observe(inn); fitIn();
    // "do not show again": the next visits go straight to the game
    let skip = false; try { skip = localStorage.getItem('six-for-gold-intro') === 'off'; } catch (e) { /* storage may be closed */ }
    const lab = el('label', 'sfg-skip'), cb = el('input'); cb.type = 'checkbox'; lab.append(cb, el('span', '', "DON'T SHOW AGAIN")); inn.append(lab);
    cb.addEventListener('change', () => { try { localStorage.setItem('six-for-gold-intro', cb.checked ? 'off' : 'on'); } catch (e) { /* ignore */ } });
    if (skip && playB) new MutationObserver((l, o) => { if (!playB.disabled) { o.disconnect(); setTimeout(() => playB.click(), 120); } }).observe(playB, { attributes: true, attributeFilter: ['disabled'] });
  })();

  // The info screen: paint the symbols into the sheet the shell has built (and again if the shell rebuilds it).
  // The shell's list of controls describes its own classic buttons. This game shows its own bar and its BONUS sign, and
  // Stake's guideline 235 asks for a guide to every button that is really on the screen: so the list says what is there.
  const CONTROLS = [
    '<b>PLAY</b> (the round gold button) starts a round with the selected play amount. The space bar does the same.',
    'The <b>arrows</b> next to AMOUNT raise and lower the play amount. Press the amount itself to choose from the whole list.',
    '<b>TURBO</b> (the lightning) speeds up the animations. It does not change any result.',
    '<b>AUTO</b> (the two circling arrows) opens the autoplay panel. Choose how many plays, and optionally stop when a single win reaches a size you pick, when your balance falls by a set amount, or when the Hoard starts. Nothing starts until you press Start autoplay. Press STOP (or the space bar) at any time; the current round finishes first. Autoplay also stops if your balance is too low for the next play.',
    'The <b>BONUS</b> sign opens FEATURES. <b>EARLY BIRD</b> is switched ON and OFF there: while it is ON, PLAY and autoplay play every spin in EARLY BIRD mode for ' + D.cost.earlybird + '× the play amount, and AMOUNT shows that total.',
    '<b>SHINY SPIN</b> (' + D.cost.shiny + '× the play amount), <b>THE HOARD</b> (' + D.cost.hoard + '×) and <b>THE GRAND HOARD</b> (' + D.cost.grand + '×) are started from the same sign: START opens a confirmation that shows the price, and nothing is played until you confirm.',
    'The <b>menu</b> button (the three lines) opens <b>Game rules</b>, which is this page, and the <b>Sound</b> switch, which turns all sound on or off.',
    '<b>WIN</b> shows what the round has won so far, and the final win at the end. <b>BALANCE</b> updates when the round is settled.',
    'A tap on a big win takes its count straight to the end. It does not change any result.',
  ];
  const fixControls = root => {
    const h = root && [...root.querySelectorAll('h3')].find(n => n.textContent.trim().toLowerCase() === 'controls'), ul = h && h.nextElementSibling;
    if (!ul || ul.tagName !== 'UL' || ul.dataset.sfg) return;
    ul.dataset.sfg = '1'; ul.innerHTML = CONTROLS.map(t => '<li>' + t + '</li>').join('');
  };
  { const body = document.getElementById('lzRulesBody'); if (body) { paintIcons(body); fixControls(body); new MutationObserver(() => { paintIcons(body); fixControls(body); }).observe(body, { childList: true, subtree: true }); }
    const t = document.getElementById('lzRulesTitle'); if (t) t.textContent = 'HOW IT WORKS'; }

  // Stake's guideline 228: the space bar is the PLAY button and nothing else. While a menu, a notice or a list is open it
  // does nothing at all. The shell only knows its own notices, so without this the space bar would start a round behind
  // this game's features menu and behind the bar's lists.
  {
    const anyOpen = () => document.body.classList.contains('sfg-menu-open') || !!document.querySelector('.lz-modal:not([hidden]), .lzb-pop:not([hidden])');
    const isSpace = e => e.code === 'Space' || e.key === ' ', typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '');
    let eaten = false;
    window.addEventListener('keydown', e => { if (isSpace(e) && !typing(e) && anyOpen()) { eaten = true; e.preventDefault(); e.stopImmediatePropagation(); } }, true);
    window.addEventListener('keyup', e => { if (isSpace(e) && !typing(e) && (eaten || anyOpen())) { e.preventDefault(); e.stopImmediatePropagation(); setTimeout(() => { eaten = false; }, 60); } }, true);
    window.addEventListener('click', e => { if (eaten && e.detail === 0) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
  }

  // the interface's sounds: every button clicks, the amount arrows climb and fall with the amount
  document.addEventListener('click', e => {
    const b = e.target && e.target.closest ? e.target.closest('button') : null; if (!b || b.disabled) return;
    if (b.matches('.lzb-arrow[data-k]')) setTimeout(() => snd(b.dataset.k === 'plus' ? 'amount_up' : 'amount_down'), 0);
    else if (b.id === 'lzInfo') snd('ui_open');
    else if (b.id === 'lzRulesClose') snd('ui_close');
    else if (!b.matches('.lzb-spin,#lzIntroPlay,#lzAction,.sfg-bonus,.sfg-x')) snd('ui_click');
  }, true);

  // The shared bar keeps the mechanism (wallet, amounts, autoplay, the four layouts); its look is this game's own kit.
  // In EARLY BIRD every spin is played for twice the play amount: the bar shows what a spin really takes.
  const seat = () => (LZ.api && LZ.api.mode === 'earlybird' ? D.cost.earlybird : 1);
  Object.assign(LZ.Bar.SIZES.desk, { b: 52, s: 100 }); Object.assign(LZ.Bar.SIZES.port, { b: 46, s: 92 });
  Object.assign(LZ.Bar.SIZES.land, { b: 44, s: 84 }); Object.assign(LZ.Bar.SIZES.tiny, { b: 34, s: 66 });
  bar = LZ.Bar.attachShell({
    accent: '#ffcf4a',
    onLayout: res => { V.reserve = res || V.reserve; if (V.ready) V.layout(); },
    onSpin: () => { if (V.onSkip) V.onSkip(); },
    money: u => LZ.api.money(Math.round(u * seat())),
  });
  if (bar && bar.reserve) V.reserve = bar.reserve;
})();
