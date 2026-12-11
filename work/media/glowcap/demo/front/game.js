/* Glowcap: the game front end. The LZ shell (lz-core.js) owns the wallet, the bet bar (LZ.Bar), rules and settlement;
 * this file draws the night garden (scene.js) and plays back the events of a round from the book. Nothing here decides a result.
 * Events (math/game.mjs): grow {i,spot,kind,value,basket} · bonus {kind,harvests,picks,patches,total}
 *   · bgrow {h,i,spot,kind,value,mult,add,basket,level} · rgrow {h,i,spot,kind,value,grow,add,basket} (rain) · harvest {h,basket,rotted,total} · final {payout,capped} */
(() => {
  'use strict';
  const PICKS = { nibble: 3, forage: 5, feast: 8 };
  // value multiplier of the good mushrooms per mode: a copy of RISK_MULT in math/game.mjs (keep the two the same)
  const RISK = { nibble1: 0.5, nibble2: 0.65, nibble3: 0.9, nibble4: 1.2, nibble5: 1.65, forage1: 0.35, forage2: 0.6, forage3: 0.9, forage4: 1.5, forage5: 2.65, feast1: 0.3, feast2: 0.6, feast3: 1.3, feast4: 3, feast5: 7.75 };
  // a mode is basket + risk (how many rotten mushrooms hide among the 15 sprouts), e.g. forage3 (Lidor 2026-12-10)
  const basketOf = m => String(m || 'forage3').replace(/\d+$/, '') || 'forage';
  const rotOf = m => +(String(m || '').match(/\d+$/) || [3])[0];
  const pickMode = (b, r) => { const s = $(`#lzModes button[data-mode="${b}${r}"]`); if (s) s.click(); };
  const GOOD = { dew: 1, bluecap: 1, violet: 1, lantern: 1, gold: 1 };
  const LEVEL_MULT = [1, 2, 3, 5, 10, 25, 50, 100];
  // Win tiers named from the world (7.1). The thresholds come from tuning.json (winTiersX, standard 3.3).
  const TIER_NAMES = ['BRIGHT HARVEST', 'BLOOMING HARVEST', 'MOONLIT HARVEST', 'STARFALL', 'TOXIC SHROOM!'];
  const FALLBACK = { music: { level_1: 2, level_2: 5, level_3: 100 }, bigWinReactionX: 10, winTiersX: [10, 25, 50, 100, 1000] };
  let api, scene, bar, tuning = {}, ui = {}, amount = 0, busy = false;
  const $ = s => document.querySelector(s);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  const snd = (fn, ...a) => { const G = window.GCSound; if (G && typeof G[fn] === 'function') try { return G[fn](...a); } catch (e) { /* sound never breaks a round */ } };
  const emit = (n, a) => snd('emit', n, a);
  const tune = m => (tuning.modes && tuning.modes[m]) || FALLBACK;
  const wait = ms => api.sleep(ms);

  // ---------- layout: the canvas fills the window, the board keeps clear of the top bar and the bet bar ----------
  function layoutAll() {
    if (!scene) return;
    const css = getComputedStyle(document.documentElement);
    // Big screens (Lidor 2026-12-10: "the symbols are too small"): the controls grow with the window height,
    // so a 4K screen looks like 1600x900 and not like a tiny HUD on a huge garden. Phones upright stay 1.
    const ui = innerWidth / innerHeight < .9 ? 1 : Math.max(1, Math.min(2.4, innerHeight / 900));
    document.documentElement.style.setProperty('--gc-ui', ui.toFixed(3));
    const bar = $('.lzb');
    const strip = bar ? bar.getBoundingClientRect().height : (parseFloat(css.getPropertyValue('--lzb-strip')) || 0);
    const top = document.body.classList.contains('gc-intro') ? 0 : (($('.lz-top') || {}).offsetHeight || 0) + 8;
    const extra = innerWidth / innerHeight < .9 ? 92 : 0;          // phones upright: the basket choice sits above the bar
    scene.layout(innerWidth, innerHeight, strip + extra, top);
  }
  function track() {
    requestAnimationFrame(track);
    if (!scene) return;
    if (ui.amt && ui.amt.style.opacity !== '0') { const p = scene.basketScreen(); ui.amt.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-100%)`; }
    if (ui.play && scene.introOn) {
      const p = scene.introCapScreen(), r = Math.max(46, scene.introCapRadius() * .78);
      ui.play.style.transform = `translate(${p.x}px,${p.y}px) translate(-50%,-50%)`; ui.play.style.width = r * 2 + 'px'; ui.play.style.height = r * 1.15 + 'px';
      ui.play.style.fontSize = Math.max(18, r * .42) + 'px';
    }
  }

  // ---------- intro (8.3): the moon climbs its arc while a sprout grows; the lantern mushroom's cap is PLAY ----------
  function buildIntro() {
    const host = $('#lzIntro'); if (!host) return;
    let skip = false; try { skip = localStorage.getItem('gc-skip-intro') === '1'; } catch (e) { /* private mode */ }
    const box = el('div', 'gc-intro');
    box.innerHTML = `
      <img class="gc-logo" src="assets/logo.webp" alt="TOXIC SHROOM" draggable="false">
      <div class="gc-lines"><p><i></i>PICK YOUR BASKET<i></i></p><p><i></i>POISON ENDS THE ROUND<i></i></p><p><i></i>MOON BONUS: GLOW PATCHES MULTIPLY<i></i></p></div>
      <div class="gc-vol"><span>VOLATILITY</span><div class="gc-phases"><b class="p1"></b><b class="p2"></b><b class="p3"></b><b class="p4"></b><b class="p5 off"></b></div></div>
      <div class="gc-load"><span>THE MOON IS RISING</span><em>0%</em></div>
      <label class="gc-again"><input type="checkbox"${skip ? ' checked' : ''}><span class="gc-moonbox"></span>DON'T SHOW AGAIN</label>`;
    host.append(box);
    ui.load = box.querySelector('.gc-load em'); ui.loadBox = box.querySelector('.gc-load');
    box.querySelector('input').addEventListener('change', e => { try { localStorage.setItem('gc-skip-intro', e.target.checked ? '1' : '0'); } catch (err) { /* ignore */ } });
    const play = $('#lzIntroPlay'); ui.play = play; box.append(play);
    document.body.classList.add('gc-intro');
    // PLAY is enabled by the shell when the art and the RGS are ready: then the moon is full and the small mushrooms pop up.
    new MutationObserver((l, o) => {
      if (play.disabled) return; o.disconnect();
      box.classList.add('ready'); play.textContent = 'PLAY';
      scene.introReady(); snd('loading', 1);
      if (skip) setTimeout(() => play.click(), 150);
    }).observe(play, { attributes: true, attributeFilter: ['disabled'] });
  }
  function setLoad(p) { if (ui.load) ui.load.textContent = Math.round(p * 100) + '%'; scene.introProgress(p); snd('loading', p); }

  // ---------- the HUD in the garden ----------
  function buildHud(stage) {
    const hud = el('div', 'gc-hud'); stage.append(hud);
    // the basket choice (fix 21: the decision is a scene object): pouch, basket, cart
    const pick = el('div', 'gc-pick');
    [['nibble', 'pouch', 'POUCH', '3 PICKS'], ['forage', 'basket', 'BASKET', '5 PICKS'], ['feast', 'cart', 'CART', '8 PICKS']].forEach(([m, img, name, n]) => {
      const b = el('button', 'gc-pk', `<img src="assets/pick-${img}.webp" alt="" draggable="false"><b>${name}</b><small>${n}</small>`);
      b.type = 'button'; b.dataset.basket = m;
      b.addEventListener('click', () => { if (busy) return; pickMode(m, rotOf(api.mode)); });
      pick.append(b);
    });
    // the risk: how many rotten mushrooms hide among the sprouts
    const risk = el('div', 'gc-risk', '<b>ROTTEN</b><div class="gc-risk-row"></div>');
    [1, 2, 3, 4, 5].forEach(n => {
      const b = el('button', 'gc-rk', `<img src="assets/rot-icon.webp" alt="" draggable="false"><span>${n}</span>`);
      b.type = 'button'; b.dataset.rot = n; b.setAttribute('aria-label', n + ' rotten');
      b.addEventListener('click', () => { if (busy) return; pickMode(basketOf(api.mode), n); });
      risk.querySelector('.gc-risk-row').append(b);
    });
    pick.append(risk); ui.risk = risk;
    hud.append(pick); ui.pick = pick;
    ui.auto = el('button', 'gc-autopick', '<span class="gc-sw"><i></i></span><b>AUTO PICK</b>'); ui.auto.type = 'button';
    ui.auto.addEventListener('click', () => { emit('click'); setAutoPick(!autoPick); });
    pick.append(ui.auto); setAutoPick(autoPick);
    // the bonus button (8.4): a moon, beside the garden
    const buys = el('div', 'gc-buys'); hud.append(buys);
    const buy = el('button', 'gc-buy', '<span class="gc-buy-moon"></span><b>MOON</b><small>BONUS</small>'); buy.type = 'button';
    buy.addEventListener('click', () => { if (busy) return; emit('buyOpen'); openBuy('moon'); });
    // RAIN (Lidor 2026-12-09): its own designed button, a rain cloud
    const rain = el('button', 'gc-buy rain', '<span class="gc-buy-rain"></span><b>RAIN</b><small>BONUS</small>'); rain.type = 'button';
    rain.addEventListener('click', () => { if (busy) return; emit('buyOpen'); openBuy('rain'); });
    buys.append(buy, rain); ui.buy = buy;
    // the amount on the basket (fix 20: the amount sits on the hero)
    ui.amt = el('div', 'gc-amt', '<b></b><small></small>'); ui.amt.style.opacity = '0'; document.body.append(ui.amt);
    ui.fx = el('div', 'gc-fx'); document.body.append(ui.fx);
    // the pick prompt, with a way to let the garden choose
    ui.hint = el('div', 'gc-hint', '<b></b><button type="button">PICK FOR ME</button><button type="button" class="gc-hint-auto"><span class="gc-sw"><i></i></span>AUTO</button>'); hud.append(ui.hint);
    // AUTO in the pick bar too (Lidor 2026-12-10): turns auto pick on and picks this sprout at once
    ui.hintAuto = ui.hint.querySelector('.gc-hint-auto');
    ui.hintAuto.addEventListener('click', () => { emit('click'); setAutoPick(!autoPick); });
    ui.hint.querySelector('button').addEventListener('click', () => { if (picking) { emit('click'); picking(freeSpot()); } });
    // bonus banner
    ui.bonus = el('div', 'gc-bonus', '<small>MOON HARVEST</small><b></b>'); hud.append(ui.bonus);
    // big win
    ui.big = el('div', 'gc-big', '<div class="gc-big-in"><div class="gc-big-cap"></div><p class="gc-big-name"></p><p class="gc-big-amt"></p><small>TAP TO SKIP</small></div>');
    document.body.append(ui.big);
    // buy menu
    ui.menu = el('div', 'gc-menu', `<div class="gc-menu-in"><button class="gc-x" type="button" aria-label="Close">×</button><h3>MOON BONUS</h3><div class="gc-cards"></div></div>`);
    ui.menu.querySelector('.gc-x').addEventListener('click', () => ui.menu.classList.remove('on'));
    ui.menu.addEventListener('click', e => { if (e.target === ui.menu) ui.menu.classList.remove('on'); });
    document.body.append(ui.menu);
  }
  const COST = { moon: 100, fullmoon: 400, rain: 50 };
  // Stake.us (social): no bet/buy/pay words on screen
  const social = () => !!(api && api.social) || /^(XSC|XGC|XEC|XRC|WRW)$/.test(String(((window.LZ && LZ.params) || {}).currency || ''));
  function openBuy(which) {
    const cards = ui.menu.querySelector('.gc-cards'); cards.innerHTML = '';
    ui.menu.querySelector('h3').textContent = which === 'rain' ? 'RAIN BONUS' : 'MOON BONUS';
    (which === 'rain' ? [['rain', 'RAIN', 'Rain falls on the garden: 5 harvests of 5 picks. Every mushroom grows in the rain, ×2, ×3 or ×5. No wilted mushrooms.', 3]] :
    [['moon', 'MOON', 'The moon rises: 8 harvests of 5 picks. Every good mushroom lights a glow patch that multiplies.', 4],
     ['fullmoon', 'FULL MOON', 'All 15 glow patches start lit at x5. 7 harvests of 5 picks.', 5]]).forEach(([m, name, text, vol]) => {
      const cost = COST[m];
      const c = el('div', 'gc-card ' + m, `${m === 'rain' ? '<span class="gc-buy-rain big"></span>' : '<span class="gc-card-moon"></span>'}<b>${name}</b><p>${text}</p>
        <div class="gc-phases small">${[1, 2, 3, 4, 5].map(i => `<b class="${i > vol ? 'off' : ''}"></b>`).join('')}</div>
        <button type="button">${social() ? 'PLAY' : 'BUY'} ${api.money(Math.round(api.amount * cost))}</button>`);
      c.querySelector('button').addEventListener('click', () => { ui.menu.classList.remove('on'); emit('click'); const f = $(`.lz-feat[data-mode="${m}"]`); if (f) f.click(); });
      cards.append(c);
    });
    ui.menu.classList.add('on');
  }
  function markMode(m) {
    if (!ui.pick) return;
    ui.pick.querySelectorAll('.gc-pk').forEach(b => b.classList.toggle('on', b.dataset.basket === basketOf(m)));
    ui.pick.querySelectorAll('.gc-rk').forEach(b => b.classList.toggle('on', +b.dataset.rot <= rotOf(m)));
  }

  // ---------- floating value labels ----------
  function label(spot, text, cls, y) {
    const p = scene.spotScreen(spot, y || 1.6);
    const e = el('div', 'gc-val ' + (cls || ''), text);
    e.style.left = p.x + 'px'; e.style.top = p.y + 'px';
    ui.fx.append(e); setTimeout(() => e.remove(), 1500);
  }
  function setBasket(units, how) {
    const b = ui.amt.querySelector('b'), s = ui.amt.querySelector('small');
    ui.amt.style.opacity = '1';
    b.textContent = api.winMoney(units); s.textContent = how === 'rot' ? 'ROTTEN' : how === 'half' ? 'HALVED' : how === 'double' ? 'DOUBLED' : how === 'win' ? 'WINS' : '';
    ui.amt.classList.remove('pop', 'sad', 'rot', 'win'); void ui.amt.offsetWidth;
    ui.amt.classList.add(how === 'rot' ? 'rot' : how === 'half' ? 'sad' : how === 'win' ? 'win' : 'pop');
  }
  function hideBasket() { ui.amt.style.opacity = '0'; }

  // music level (6.3) from the basket against the thresholds of the mode (tuning.json)
  function musicFor(x, mode) { const m = tune(mode).music; snd('level', x >= m.level_3 ? 3 : x >= m.level_2 ? 2 : 1); }

  // ---------- the player's own pick (base game) ----------
  // The book decides WHAT grows; the player decides WHERE. In the base game the place never changes a result
  // (math/game.mjs draws the spots at random), so any free sprout the player taps takes the next event.
  // Autoplay and replays pick by themselves; in the moon bonus the spores are drawn to the glow patches, so the moon picks.
  let picking = null;
  // AUTO PICK (a switch that stays): the garden picks every sprout by itself.
  let autoPick = false; try { autoPick = localStorage.getItem('gc-autopick') === '1'; } catch (e) { /* private mode */ }
  const manual = ctx => !autoPick && !ctx.replay && !(window.LZ && LZ.state && LZ.state.auto);
  function setAutoPick(on) {
    autoPick = on; try { localStorage.setItem('gc-autopick', on ? '1' : '0'); } catch (e) { /* ignore */ }
    [ui.auto, ui.hintAuto].forEach(b => { if (b) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', on ? 'true' : 'false'); } });
    if (on && picking) picking(freeSpot());               // switched on in the middle of a round: it takes over at once
  }
  function waitPick(left) {
    return new Promise(res => {
      ui.hint.querySelector('b').textContent = left > 1 ? `PICK A SPROUT · ${left} LEFT` : 'LAST PICK';
      document.body.classList.add('gc-picking');
      picking = i => { picking = null; document.body.classList.remove('gc-picking'); document.body.style.cursor = ''; scene.hover(-1); res(i); };
    });
  }
  function freeSpot() { const free = []; for (let i = 0; i < 15; i++) if (scene.hitSpot && !scene.isPicked(i)) free.push(i); return free[Math.floor(Math.random() * free.length)]; }
  const blocked = t => !t || !t.closest || !!t.closest('button, a, input, label, select, .lzb, .gc-pick, .gc-buy, .gc-hint, .lz-top, .gc-menu, .gc-big, [role="dialog"], .lz-modal, .lz-sheet');
  addEventListener('pointermove', e => {
    if (!picking || !scene) return;
    const i = blocked(e.target) ? -1 : scene.hitSpot(e.clientX, e.clientY);
    scene.hover(i); document.body.style.cursor = i >= 0 ? 'pointer' : '';
  });
  addEventListener('pointerup', e => {
    if (!picking || !scene || blocked(e.target)) return;
    const i = scene.hitSpot(e.clientX, e.clientY);
    if (i >= 0) { emit('click'); picking(i); }
  });

  // ---------- one pick ----------
  async function pick(e, ctx, inBonus, last) {
    const units = ctx.units(e.basket), tense = last || (!inBonus && e.basket >= 300);
    emit('sprout', { tense });
    await scene.light(e.spot, tense);
    if (e.kind === 'poison' && !e.caught) emit('poisonWarn');
    await scene.grow(e.spot, e.kind);
    scene.relax();
    if (GOOD[e.kind]) {
      const add = e.add ?? e.value;
      emit('grow', { kind: e.kind, value: e.value, n: e.i });
      label(e.spot, '+' + api.fmtX(add / 100), e.kind, e.kind === 'lantern' || e.kind === 'gold' ? 2.0 : 1.5);
      if (inBonus === 'rain') { label(e.spot, '×' + e.grow, 'grow', .5); await scene.swell(e.spot, e.grow); }
      else if (inBonus && e.mult > 1) label(e.spot, '×' + e.mult, 'mult', .5);
      await wait(e.kind === 'gold' ? 360 : 180);
      emit('toBasket', { n: e.i });
      await scene.toBasket(e.spot);
      setBasket(units);
      if (inBonus === true) { scene.setPatch(e.spot, e.level); emit('patch', { level: e.level }); }
    } else if (e.kind === 'wilted') {
      emit('wilted'); label(e.spot, '½', 'wilted', 1.2);
      await scene.wilt(e.spot);
      setBasket(units, 'half');
    } else if (e.kind === 'redcap') {
      emit('redcap'); label(e.spot, '×2', 'redx', 2.1); scene.shroom('grumpy');
      await scene.double(e.spot);
      setBasket(units, 'double');
    } else if (e.kind === 'coral') {
      emit('grow', { kind: 'dew', value: 0, n: e.i }); label(e.spot, 'SHIELD', 'coral', 1.9);
      await scene.guard(e.spot);
    } else if (e.kind === 'poison' && e.caught) {
      emit('redcap'); label(e.spot, 'SAVED', 'coral', 1.6);
      await scene.caught(e.spot);
    } else if (e.kind === 'earthstar') {
      emit('grow', { kind: 'violet', value: 0, n: e.i }); label(e.spot, '+' + e.extra + ' PICKS', 'earthstar', 1.7);
      await scene.puff(e.spot);
    } else if (e.kind === 'poison') {
      emit('poison');
      scene.shroom('laugh');   // the Toxic Shroom cackles when the poison gets you (Lidor 2026-12-11)
      await scene.poison(e.spot);
      setBasket(0, 'rot'); emit('basketRot');
    } else if (e.kind === 'moon') {
      emit('moon'); label(e.spot, 'MOON', 'moon', 2.1);
      await wait(700);
    } else if (e.kind === 'cloud') {
      emit('moon'); label(e.spot, 'RAIN', 'rain', 2.1);
      await wait(700);
    }
    if (!inBonus) musicFor(e.basket / 100, ctx.mode);
  }

  // ---------- the moon bonus ----------
  async function bonusIn(e, ctx) {
    if (bar) bar.show(false);
    emit('trigger');
    hideBasket();
    ui.bonus.querySelector('b').textContent = `1 / ${e.harvests}`;
    ui.bonus.querySelector('small').textContent = e.kind === 'rain' ? 'RAIN HARVEST' : 'MOON HARVEST';
    document.body.classList.toggle('gc-rain', e.kind === 'rain');
    await (e.kind === 'rain' ? scene.rainMood(true) : scene.moonRise(true));
    snd('music', 'moon', 0);
    await scene.reset();
    if (e.patches) { e.patches.forEach((l, i) => scene.setPatch(i, l, false)); if (e.patches.some(Boolean)) emit('patch', { level: Math.max(...e.patches) }); }
    scene.setContainer('forage');
    document.body.classList.add('gc-in-bonus');
    if (bar) { bar.set({ state: 'bonus', bonus: { label: 'HARVEST', value: `1 / ${e.harvests}` } }); bar.show(true); }
    if (e.total > 0) ctx.setWin(Math.min(ctx.units(e.total), ctx.winUnits), true);
    await wait(500);
  }
  async function bonusOut(ctx, kind) {
    document.body.classList.remove('gc-in-bonus');
    emit('featureEnd', { good: ctx.winX >= 20 || ctx.winX >= ctx.cost });
    await wait(600);
    await (kind === 'rain' ? scene.rainMood(false) : scene.moonRise(false));
    document.body.classList.remove('gc-rain');
    scene.setContainer(basketOf(api.mode));
    snd('music', 'base', 0);
    if (bar) bar.set({ state: 'ready' });
  }

  // ---------- celebration (7.1, 7.4): tiers named from the world, the count climbs through them ----------
  async function celebrate(ctx) {
    const x = ctx.winX / (ctx.cost || 1) * (ctx.cost || 1), tiers = tune(ctx.mode).winTiersX;
    const top = tiers.reduce((n, t, i) => x >= t ? i : n, -1);
    if (top < 0) {
      setBasket(ctx.winUnits, 'win');
      const react = tune(ctx.mode).bigWinReactionX;
      emit(ctx.winX < ctx.cost ? 'lossSmall' : x >= react * .5 ? 'winB' : x >= 2 ? 'winM' : 'winS');
      if (ctx.winX >= ctx.cost) { scene.fountain(0); if (ctx.winX >= ctx.cost * 2) scene.shroom('grumpy'); }
      await wait(ctx.winX >= ctx.cost ? 900 : 500);
      return;
    }
    let skip = false;
    const big = ui.big, name = big.querySelector('.gc-big-name'), amt = big.querySelector('.gc-big-amt');
    const onTap = () => { skip = true; };
    big.addEventListener('click', onTap);
    big.classList.add('on'); snd('hold', .05); scene.shroom('grumpy');
    const total = ctx.winUnits, per = ctx.fast() ? 900 : 1700;
    let shown = 0;
    for (let t = 0; t <= top; t++) {
      const target = t === top ? total : Math.round(ctx.amount * tiers[t + 1] * .999);
      name.textContent = TIER_NAMES[Math.min(t, TIER_NAMES.length - 1)];
      big.dataset.tier = t; big.classList.remove('step'); void big.offsetWidth; big.classList.add('step');
      emit('bigWin', { tier: t + 1 }); scene.fountain(t + 1); scene.shake(.15 + t * .08, .3);
      const stop = snd('count', per / 1000, t + 1);
      const from = shown, t0 = performance.now();
      while (!skip) {
        const k = Math.min(1, (performance.now() - t0) / per);
        shown = Math.round(from + (target - from) * (1 - Math.pow(1 - k, 2)));
        amt.textContent = api.winMoney(shown);
        if (k >= 1) break;
        await new Promise(r => requestAnimationFrame(r));
      }
      if (typeof stop === 'function') stop();
      if (skip) break;
    }
    shown = total; amt.textContent = api.winMoney(total);
    if (skip) { name.textContent = TIER_NAMES[Math.min(top, TIER_NAMES.length - 1)]; big.dataset.tier = top; }
    snd('countEnd', ctx.winX / (ctx.cost || 1));
    emit('bigEnd', { tier: top + 1 });
    await new Promise(r => { const tm = setTimeout(r, skip ? 600 : 1800); big.addEventListener('click', () => { clearTimeout(tm); r(); }, { once: true }); });
    big.removeEventListener('click', onTap);
    big.classList.remove('on'); snd('hold', 1);
    setBasket(total, 'win');
  }

  // ---------- the round ----------
  // End of a base round (Lidor 2026-12-10): every sprout left opens, faded, like the board of Mines.
  // The rotten ones are the real count still hidden (the mode's rotten minus the ones found); what the good ones
  // were is only a picture: the math decides nothing about sprouts that were never picked.
  const REVEAL = [['dew', 32], ['bluecap', 26], ['violet', 13.5], ['wilted', 8], ['coral', 7.5], ['earthstar', 6.6], ['redcap', 4.6], ['lantern', 4.45], ['gold', .27]];
  const REVEAL_SUM = REVEAL.reduce((a, [, w]) => a + w, 0);
  async function revealRest(events, ctx) {
    const free = []; for (let i = 0; i < 15; i++) if (!scene.isPicked(i)) free.push(i);
    if (!free.length) return;
    for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [free[i], free[j]] = [free[j], free[i]]; }
    const found = events.filter(e => e.type === 'grow' && e.kind === 'poison').length;
    const rot = Math.max(0, Math.min(free.length, rotOf(ctx.mode) - found));
    const list = free.map((i, n) => {
      if (n < rot) return { i, kind: 'poison' };
      let r = Math.random() * REVEAL_SUM; const k = REVEAL.find(([, w]) => (r -= w) < 0) || REVEAL[0];
      return { i, kind: k[0] };
    }).sort((a, b) => a.i - b.i);
    emit('sprout', { tense: false });
    await scene.reveal(list);
    await wait(500);
  }

  async function play(events, ctx) {
    busy = true; amount = ctx.amount;
    document.body.classList.add('gc-busy');
    scene.setSpeed(ctx.speed());
    await scene.reset();
    hideBasket();
    snd('level', 1);
    let feature = false, picks = PICKS[basketOf(ctx.mode)] || 5, bonus = null;
    for (const e of events) {
      if (e.type === 'grow') { const g = manual(ctx) ? { ...e, spot: await waitPick(picks - e.i) } : e; await pick(g, ctx, false, e.i === picks - 1); if (e.kind === 'earthstar') picks = e.picks; }
      else if (e.type === 'bonus') { feature = true; bonus = e; picks = e.picks; await bonusIn(e, ctx); }
      else if (e.type === 'bgrow' || e.type === 'rgrow') {
        if (e.i === 0) picks = bonus.picks;
        if (e.i === 0 && e.h > 0) {
          ui.bonus.querySelector('b').textContent = `${e.h + 1} / ${bonus.harvests}`;
          if (bar) bar.set({ state: 'bonus', bonus: { label: 'HARVEST', value: `${e.h + 1} / ${bonus.harvests}` } });
          hideBasket(); await scene.reset();
        }
        await pick(e, ctx, e.type === 'rgrow' ? 'rain' : true, e.i === picks - 1);
        if (e.kind === 'earthstar') picks = e.picks;
      } else if (e.type === 'harvest') {
        if (!e.rotted && e.basket > 0) { emit('harvest', { good: true }); await scene.bank(); }
        else if (e.rotted) emit('harvest', { good: false });
        ctx.setWin(Math.min(ctx.units(e.total), ctx.winUnits), true);
        const m = tune(ctx.mode).music, x = e.total / 100;
        snd('level', x >= m.level_2 ? 2 : x >= m.level_1 ? 1 : 0);
        await wait(450);
      }
    }
    if (feature) await bonusOut(ctx, bonus && bonus.kind);
    else await revealRest(events, ctx);
    if (ctx.winUnits > 0) await celebrate(ctx);
    snd('level', 0); snd('loadRest');
    busy = false; document.body.classList.remove('gc-busy');
    return { feature };
  }

  const RULES = `<h3>How to play</h3>
    <p>Choose your basket and how many rotten mushrooms hide in the garden (1 to 5), then press PLAY. Pick the sprouts yourself, or tap PICK FOR ME. Where you pick never changes the result: it is decided before the round is shown. Good mushrooms go into the basket and add their value. When all the picks are done, the basket wins its total × the play amount.</p>
    <h3>Rotten mushrooms</h3><p>1 to 5 rotten mushrooms hide among the 15 sprouts. The more rotten mushrooms, the more every good mushroom is worth: its value is multiplied by the garden multiplier of your choice (shown in the table). A rotten mushroom rots the basket and the round ends with no win, unless a coral guards it.</p>
    <p>When a round ends, the sprouts you did not pick open, faded: the rotten mushrooms still hidden show where they were. The good mushrooms shown there are only a picture and do not change any result.</p>
    <table><thead><tr><th>Rotten</th><th>Pouch</th><th>Basket</th><th>Cart</th></tr></thead><tbody>${[1, 2, 3, 4, 5].map(n => `<tr><td>${n}</td>${['nibble', 'forage', 'feast'].map(b => `<td>×${RISK[b + n]}</td>`).join('')}</tr>`).join('')}</tbody></table>
    <table><thead><tr><th>Basket</th><th>Picks</th></tr></thead><tbody><tr><td>Pouch</td><td>3</td></tr><tr><td>Basket</td><td>5</td></tr><tr><td>Cart</td><td>8</td></tr></tbody></table>
    <table><thead><tr><th>Mushroom</th><th>Does</th></tr></thead><tbody>
      <tr><td>Dew cap (turquoise)</td><td>+0.20×</td></tr><tr><td>Blue cap</td><td>+0.50×</td></tr><tr><td>Violet cap</td><td>+1×</td></tr>
      <tr><td>Lantern</td><td>+2×, +3× or +5×</td></tr><tr><td>Gold</td><td>+10×, +25× or +50×</td></tr>
      <tr><td>Wilted</td><td>Halves the basket; picking goes on</td></tr><tr><td>Red cap</td><td>Doubles the basket; picking goes on (also in the Moon bonus)</td></tr><tr><td>Poison</td><td>The basket rots: the round ends with no win</td></tr>
      <tr><td>Moon</td><td>Keeps the basket and starts the Moon bonus</td></tr><tr><td>Rain cloud</td><td>Keeps the basket and starts the Rain bonus</td></tr>
      <tr><td>Coral</td><td>Guards the basket: the next poison is caught by it and picking goes on (in a bonus, for that harvest)</td></tr><tr><td>Earthstar</td><td>Puffs spores: 2 more sprouts grow this round (in a bonus, in that harvest)</td></tr></tbody></table>
    <h3>Moon bonus</h3><p>8 harvests of 5 picks. Each good mushroom lights a glow patch on its sprout. A mushroom that grows on a lit patch is multiplied by it, and the patch goes up a step: ×2, ×3, ×5, ×10, ×25, ×50, ×100. Lit sprouts are more likely to grow again. Poison rots only that harvest's basket; the bonus goes on. FULL MOON: all 15 patches start at ×5, 7 harvests.</p>
    <h3>Rain bonus</h3><p>5 harvests of 5 picks. Rain falls on the garden and every good mushroom grows in it: its value is multiplied by ×2, ×3 or ×5. There are no wilted mushrooms in the rain. The red cap still doubles the basket. Poison rots only that harvest's basket; the bonus goes on. Start it for 50× the play amount, or find a rain cloud in the garden.</p>
    <p>The maximum win is 10,000× the play amount. The result of every round is decided by the game server before it is shown.</p>`;

  LZ.boot({
    id: 'glowcap', title: 'Toxic Shroom', tagline: 'A night garden of glowing mushrooms, with rotten ones hiding among them.', rtp: '96.30', layout: 'bar', shell: 2, celebrate: false,
    logo: '<img src="assets/logo.webp" alt="TOXIC SHROOM">',
    modeGroupLabel: 'Basket and rotten',
    modes: [
      ...[['nibble', 'POUCH', 3], ['forage', 'BASKET', 5], ['feast', 'CART', 8]].flatMap(([b, l, p]) => [1, 2, 3, 4, 5].map(n => ({ name: b + n, label: l + ' · ' + n + ' ROTTEN', note: p + ' picks', cost: 1, maxWin: 10000 }))),
      { name: 'moon', kind: 'feature', label: 'MOON', cost: 100, maxWin: 10000, blurb: 'The moon rises: 8 harvests of 5 picks, with glow patches that multiply.', confirmTitle: 'Start the MOON bonus?', confirmLabel: 'Start' },
      { name: 'fullmoon', kind: 'feature', label: 'FULL MOON', cost: 400, maxWin: 10000, blurb: 'All 15 glow patches start at ×5. 7 harvests of 5 picks.', confirmTitle: 'Start the FULL MOON bonus?', confirmLabel: 'Start' },
      { name: 'rain', kind: 'feature', label: 'RAIN', cost: 50, maxWin: 10000, blurb: 'Rain falls: 5 harvests of 5 picks. Every mushroom grows ×2, ×3 or ×5. No wilted mushrooms.', confirmTitle: 'Start the RAIN bonus?', confirmLabel: 'Start' }
    ],
    introCards: [
      { title: 'PICK YOUR BASKET', text: 'Pouch, basket or cart: 3, 5 or 8 picks.' },
      { title: 'POISON ENDS THE ROUND', text: 'A poisonous mushroom rots the basket.' },
      { title: 'MOON BONUS', text: 'Glow patches multiply, up to ×100.' }
    ],
    featureName: 'a moon bonus', statLabel: 'Moons',
    rules: RULES, play,
    preload: ['assets/logo.webp', 'assets/backdrop.webp'],
    async mount(stage, a) {
      api = a;
      const cv = el('canvas', 'gc-canvas'); document.body.prepend(cv); const rfx = el('div', 'gc-rainfx', '<div class="gc-rain-fall far"></div><div class="gc-rain-clouds"></div><div class="gc-rain-fall"></div>');
      cv.after(rfx, el('div', 'gc-fg gc-fg-l'), el('div', 'gc-fg gc-fg-r'));
      scene = window.GCScene.create(cv);
      window.__GC = scene;                                   // QA / CSP check
      buildIntro(); buildHud(stage);
      layoutAll(); addEventListener('resize', layoutAll); requestAnimationFrame(track);
      if (window.GCSound && GCSound.init) GCSound.init(a);
      fetch('tuning.json').then(r => r.json()).then(j => { tuning = j; }).catch(() => {});
      // The models are the loading bar: the moon climbs as they arrive.
      let shown = 0, goal = 0;
      const tick = () => { shown += (goal - shown) * .12; setLoad(Math.min(.92, shown)); if (shown < .91) requestAnimationFrame(tick); };
      requestAnimationFrame(tick);
      await scene.load(p => { goal = p * .92; });
      if (!$('#lzModes .on, #lzModes [aria-pressed="true"]') || api.mode === 'nibble1') pickMode('forage', 3);
      scene.setContainer(basketOf(api.mode), true); markMode(api.mode);
    },
    reset() { busy = false; document.body.classList.remove('gc-busy', 'gc-in-bonus'); if (scene) scene.reset(true); },
    onStart() {
      document.body.classList.remove('gc-intro'); document.body.classList.add('gc-on');
      layoutAll();
      snd('wake'); snd('start'); snd('ambience', true);
      setTimeout(() => snd('loadRest'), 30000);
      if (scene.introOn) { emit('click'); scene.introExit(); }
    },
    onSound(on) { snd('wake'); },
    onMode(m) { markMode(m); if (scene) scene.setContainer(basketOf(m)); emit('pickBasket', { mode: m }); }
  });
  bar = LZ.Bar.attachShell({
    accent: '#FFD36B', oneRow: 640, onLayout: layoutAll,
    onSpin: () => emit('click'), onTurbo: () => emit('click'), onAuto: () => emit('click'), onSound: () => emit('click'),
    onAmount: v => { emit(v > amount ? 'betUp' : 'betDown', { level: .5 }); amount = v; }
  });
  // The Glowcap bar (direction C): minus and plus either side of the amount, in place of the up and down arrows
  const ICO = d => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true">' + d + '</svg>';
  document.querySelectorAll('.lzb [data-k="minus"]').forEach(b => { b.innerHTML = ICO('<path d="M6 12h12"/>'); });
  document.querySelectorAll('.lzb [data-k="plus"]').forEach(b => { b.innerHTML = ICO('<path d="M6 12h12M12 6v12"/>'); });
  document.addEventListener('visibilitychange', () => snd('pause', document.hidden));
})();
