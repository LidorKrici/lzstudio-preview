/* Lazy Haze: the interface around the board. The features button and its menu, the intro, the info screen, the replay
 * card and the dress of the bar. The shell (lz-core.js) and the shared bar (LZ.Bar) keep the mechanism: wallet, amounts,
 * autoplay, confirmation, rules sheet. Everything the player sees of them is drawn for this game (game.css, assets/ui).
 * Every number in a text comes from the math (window.LH_DATA). */
(() => {
  'use strict';
  const A = window.LH_ASSETS, V = window.LHView;
  let api, D, H = {}, T = null;
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const x = v => String(+(v / 100).toFixed(2));              // a table value (hundredths) as a multiple of the play amount
  const big = n => Number(n).toLocaleString('en-US');
  // a picture cut from an atlas with the stylesheet's object model (no inline style attributes in the markup)
  const frameOf = name => { for (const a of A.atlases) if (a.frames[name]) return [a, a.frames[name]]; return null; };
  const paint = (i, name, px, byWidth) => { const hit = frameOf(name); if (!hit) return i; const [a, f] = hit, k = px / (byWidth ? f.w : Math.max(f.w, f.h)); i.style.cssText = 'width:' + (f.w * k).toFixed(1) + 'px;height:' + (f.h * k).toFixed(1) + 'px;background:url(assets/' + a.file + ') ' + (-f.x * k).toFixed(1) + 'px ' + (-f.y * k).toFixed(1) + 'px/' + (a.w * k).toFixed(1) + 'px ' + (a.h * k).toFixed(1) + 'px no-repeat'; return i; };
  const icon = (name, px, byWidth) => paint(el('i', 'lh-ico'), name, px, byWidth);
  const ico = (name, px = 52) => `<i class="lh-ico" data-ico="${name}" data-px="${px}"></i>`;
  const paintIcons = root => { if (root) root.querySelectorAll('i[data-ico]').forEach(i => { if (!i.style.width) paint(i, i.dataset.ico, Number(i.dataset.px) || 48); }); };

  /* ---------- the words: one place, every number from the math ---------- */
  function texts(d) {
    D = d; if (T) return T;
    const S = D.scatters, often = D.stats && D.stats.base && D.stats.greenthumb ? (D.stats.base.featureOneIn / D.stats.greenthumb.featureOneIn).toFixed(1) : '3';
    T = {
      often,
      greenthumb: 'BONUS badges land more often: a bonus opens about ' + often + ' times as often. It stays on until you switch it off.',
      puff: 'One spin that starts with at least 2 joints.',
      slowgrow: 'Straight into SLOW GROW: 35 pots, 3 lives, and every plant grows on every respin.',
      hotbox: D.hotboxSpins + ' free spins. The grow spots never reset.',
      intro: [
        ['plant-3', 'GROW SPOTS', 'Every winning pane grows a plant. Each new win on that pane doubles its multiplier, up to ×1024.'],
        ['sym-Y', 'THE PUFF', 'A joint makes the sloth blow a cloud over 9 panes. Every symbol under it becomes the same symbol.'],
        ['sym-S', 'TWO BONUSES', S.slowgrow + ' badges open SLOW GROW, where every plant grows on every respin. ' + S.hotbox + ' badges open HOTBOX free spins.'],
      ],
    };
    return T;
  }
  const NAMES = { a: '10', b: 'J', c: 'Q', d: 'K', e: 'A', P: 'Brownie', B: 'Rolling papers', L: 'Glass pipe', J: 'Stash jar' };
  const sizeLabel = i => { const s = D.sizes, n = s[i], m = s[i + 1]; return m == null ? n + '+' : m - n > 1 ? n + '–' + (m - 1) : String(n); };
  // The info screen: four pages. The win table is the math's own table.
  function infoPages() {
    const S = D.scatters, M = D.modes, cap = big(D.winCapX), rt = D.retrigger;
    // a card rank is its own picture: only the four weed objects carry a name
    const card = s => `<div class="lh-pay" aria-label="${NAMES[s]}">${ico('sym-' + s, 62)}<b>${'abcde'.includes(s) ? '' : NAMES[s]}</b><dl>${D.sizes.map((n, i) => `<dt>${sizeLabel(i)}</dt><dd>${x(D.pays[s][i])}×</dd>`).join('')}</dl></div>`;
    const feat = (icons, title, text) => `<div class="lh-feat"><span class="lh-feat-i">${icons.map(n => ico(n, 54)).join('')}</span><div><b>${title}</b><p>${text}</p></div></div>`;
    const mode = (name, pic, text) => `<div class="lh-feat"><span class="lh-feat-i">${ico(pic, 54)}</span><div><b>${M[name].label}</b><p>${text}</p><p class="lh-facts">Played for ${M[name].cost}× the play amount · RTP ${Number(D.rtp).toFixed(2)}% · wins up to ${cap}×</p></div></div>`;
    return [
      ['SYMBOLS', `<p>${D.minCluster} or more of the same symbol, touching side by side or one above the other, are a winning cluster. The table shows what a cluster wins by its size, as a multiple of the play amount.</p>
        <div class="lh-pays">${[...D.syms].reverse().map(card).join('')}</div>
        ${feat(['sym-G'], 'GOLDEN SEED', 'Wild: it joins every cluster it touches, and can be part of two clusters at once. A cluster needs at least one symbol that is not a seed. A seed lands with a value from ×' + D.seedValues[0] + ' to ×' + D.seedValues[D.seedValues.length - 1] + ' and plants it in its pane.')}
        ${feat(['sym-Y'], 'JOINT', 'Never part of a cluster. When nothing wins and a joint is on the board, the sloth takes a PUFF.')}
        ${feat(['sym-S'], 'BONUS BADGE', 'Never part of a cluster and never removed. A column holds one badge at most. Badges are counted when the spin ends.')}`],
      ['FEATURES', `${feat(['pane-marked', 'plant-2'], 'GROW SPOTS', 'Every pane of a winning cluster is marked. From its second win on, the pane carries a multiplier that doubles with each further win on it: ×2, ×4, ×8 and so on, up to ×1024. The multipliers under a cluster are added together and multiply what the cluster wins. A pane grows after the win it was part of has been counted. In the normal game every pane starts clean on every spin.')}
        ${feat(['sym-G', 'tag'], 'GOLDEN SEED', 'When a seed lands, its pane gets at least the multiplier written on the seed, so the value counts in the first cluster the seed joins. The seed leaves with the winners; its multiplier stays in the pane.')}
        ${feat(['sym-Y', 'haze-big'], 'THE PUFF', 'When no cluster is left and a joint is on the board, the sloth blows a cloud over a 3 by 3 block around the joint. Every pane of the block grows one step, and every symbol in it (the joint too) becomes the same symbol. Badges and seeds in the block stay. Then the board is read again. Joints are used one at a time.')}
        ${feat(['sym-a', 'sym-P'], 'FALLING SYMBOLS', 'Winning symbols leave, the symbols above them fall and new symbols drop in from the top. This repeats until no new cluster appears. All the wins of a spin are added together.')}`],
      ['BONUSES', `${feat(['sym-S', 'pot'], 'SLOW GROW · ' + S.slowgrow + ' badges', 'The board is cleared to 35 empty pots and you get 3 lives. On every respin each plant already on the board grows by the value it landed with. Then new things may land in empty pots: a plant with a value, a grow light or a basket. A respin where anything lands gives all 3 lives back; a respin where nothing lands takes one life. The bonus ends when no life is left or when every pot is full. It wins the sum of every value on the board.')}
        ${feat(['light', 'basket', 'jar-pot'], 'LIGHT, BASKET AND JAR', 'A grow light doubles every plant and jar in its column, and then leaves. A basket adds up every value on the board and becomes a jar that holds the sum; the plants keep their own values. A jar does not grow, but a grow light doubles it. FULL GARDEN: if all 35 pots are full, the total is doubled.')}
        ${feat(['sym-S', 'plant-3'], 'HOTBOX · ' + S.hotbox + ' or more badges', D.hotboxSpins + ' free spins with the rules of the normal game, except that the grow spots never reset: every multiplier stays in its pane until the bonus ends. ' + rt.n + ' or more badges during the bonus add ' + rt.add + ' free spins, up to ' + D.maxSpins + ' spins in one bonus.')}
        ${mode('greenthumb', 'can', T.greenthumb)}${mode('puff', 'sym-Y', T.puff)}${mode('slowgrow', 'plant-pot-big', 'SLOW GROW is instantly triggered.')}${mode('hotbox', 'plant-3', 'HOTBOX is instantly triggered with ' + D.hotboxSpins + ' free spins.')}`],
      ['RULES', `<h3>How to play</h3><p>Choose your play amount and press the spin button. Thirty-five symbols drop onto the greenhouse wall. Clusters win, grow their panes and fall away, and the board is read again until nothing new wins. The normal game is played for 1× the play amount, RTP ${Number(D.rtp).toFixed(2)}%.</p>
        <h3>Maximum win</h3><p>A round can win up to ${cap}× the play amount. When the total reaches it, the round ends there.</p>
        <h3>Controls</h3><ul>
        <li>The <b>spin button</b> starts a round with the amount shown. The space bar does the same.</li>
        <li>The <b>arrows</b> beside the amount raise and lower the play amount. A tap on the amount opens the list of amounts.</li>
        <li>The <b>lightning</b> button is TURBO: it speeds up the animations. It does not change any result.</li>
        <li>The <b>autoplay</b> button opens the autoplay window. Choose how many plays, and optionally stop on a win of a size you pick, when your balance falls by a set amount, or when a bonus starts. Nothing starts until you confirm. Press it again (or the space bar) to stop; the current round finishes first.</li>
        <li><b>FEATURES</b> opens the four features with what each is played for. A feature starts only after you confirm it. GREEN THUMB is switched on and off there.</li>
        <li>The <b>menu</b> button holds these rules and the sound switch.</li>
        <li><b>WIN</b> shows what the round has won so far, and the final win at the end. <b>BALANCE</b> updates when the round is settled.</li></ul>
        <h3>General</h3><p>There are no choices during a round. The whole round is decided by the game server when you press the spin button; the animation shows that result. Win = play amount × the round's multiplier.</p>
        <p>Malfunction voids all wins and plays. A consistent internet connection is required. In the event of a disconnection, reload the game to finish any uncompleted rounds. The expected return is calculated over many plays. The game display is not representative of any physical device and is for illustrative purposes only. Winnings are settled according to the amount received from the Remote Game Server and not from events within the web browser. TM and © 2026 Engine.</p>`],
    ];
  }

  /* ---------- the features button and its menu ---------- */
  let featBtn = null, veil = null;
  function featureMenu(stage) {
    featBtn = el('button', 'lh-feat-btn'); featBtn.type = 'button'; featBtn.setAttribute('aria-label', 'Features'); const cap = el('i', 'lh-feat-cap'); featBtn.append(el('i', 'lh-lamp'), cap);
    // the drawn FEATURES caption under the lamp follows the button's width (a share of the atlas, not pixels)
    { const hit = frameOf('cap-features'); if (hit) { const [a, f] = hit; cap.style.cssText = 'aspect-ratio:' + f.w + '/' + f.h + ';background:url(assets/' + a.file + ') ' + (f.x / (a.w - f.w) * 100).toFixed(3) + '% ' + (f.y / (a.h - f.h) * 100).toFixed(3) + '%/' + (a.w / f.w * 100).toFixed(2) + '% ' + (a.h / f.h * 100).toFixed(2) + '% no-repeat'; } }
    veil = el('div', 'lh-veil'); veil.hidden = true;
    const panel = el('div', 'lh-menu'); veil.append(panel); stage.append(featBtn, veil);
    const rows = [
      { mode: 'greenthumb', keep: true, cap: 'cap-greenthumb', ico: 'can', vol: 3, text: T.greenthumb },
      { mode: 'puff', cap: 'cap-puffspin', ico: 'sym-Y', vol: 3, text: T.puff },
      { mode: 'slowgrow', cap: 'cap-slowgrow', ico: 'plant-pot-big', vol: 4, text: T.slowgrow },
      { mode: 'hotbox', cap: 'cap-hotbox', ico: 'plant-3', vol: 5, text: T.hotbox },
    ];
    const close = () => { if (!veil.hidden) H.snd('ui-close'); veil.hidden = true; document.body.classList.remove('lh-menu-open'); };
    const open = () => {
      if (H.isBusy() || (LZ.state && (LZ.state.busy || LZ.state.auto))) return;       // nothing opens while a round plays
      // three sizes of the drawn captions: a full window, a small one, the smallest popout (its cards stand two by two)
      const tiny = stage.clientHeight < 300, small = tiny || stage.clientHeight < 430 || stage.clientWidth < 500, head = el('div', 'lh-menu-head'); head.append(icon('cap-features', tiny ? 104 : small ? 150 : 250, true));
      panel.replaceChildren(head);
      for (const r of rows) {
        const shell = r.keep ? document.querySelector('#lzModes button[data-mode="' + r.mode + '"]') : document.querySelector('.lz-feat[data-mode="' + r.mode + '"]');
        if (!shell || shell.hidden || shell.disabled || (!r.keep && document.getElementById('lzFeats').hidden)) continue;
        const on = r.keep && api.mode === r.mode;
        const card = el('div', 'lh-row' + (on ? ' on' : '')), mid = el('div', 'lh-row-mid'), side = el('div', 'lh-row-side'), pips = el('div', 'lh-pips');
        for (let i = 0; i < 5; i++) pips.append(el('i', i < r.vol ? 'f' : ''));
        const title = el('b', 'lh-row-title'); title.append(icon(r.cap, tiny ? 72 : small ? 104 : 168, true)); title.setAttribute('aria-label', D.modes[r.mode].label);
        mid.append(title, el('p', '', r.text));
        const go = el('button', 'lh-go', r.keep ? (on ? 'ON' : 'OFF') : 'START'); go.type = 'button';
        side.append(el('span', 'lh-price', api.money(Math.round(LZ.state.amount * D.modes[r.mode].cost))), pips, go);
        card.append(icon(r.ico, tiny ? 24 : small ? 40 : 64), mid, side);
        card.addEventListener('click', () => { close(); if (r.keep) document.querySelector('#lzModes button[data-mode="' + (on ? 'base' : r.mode) + '"]').click(); else shell.click(); });
        panel.append(card);
      }
      const xb = el('button', 'lh-x', 'CLOSE'); xb.type = 'button'; xb.addEventListener('click', close); panel.append(xb);
      veil.hidden = false; document.body.classList.add('lh-menu-open');      // the bar steps aside while the menu is up
      H.snd('ui-open');
    };
    featBtn.addEventListener('click', open);
    veil.addEventListener('click', e => { if (e.target === veil) close(); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !veil.hidden) close(); });
    // The button hangs in the free column beside the board (the side the sloth is not on), under the logo when the logo is there.
    V.onLayout = L => {
      const s = featBtn.style; let w, cx, top;
      if (L.tall) { w = Math.max(64, Math.min(L.W * 0.3, 132)); cx = L.pad * 2 + w / 2; top = Math.min(L.hole.y - w * 0.95, Math.max(L.logo.y + L.logo.h + 4, L.hole.y * 0.5)); }
      else {
        // the free column on the left of the board. On the smallest window the sloth hangs there too: the button stands under his feet.
        const col = L.colL, room = Math.max(40, col - 8);
        w = Math.max(44, Math.min(room, L.uhS * 0.3, 200)); cx = col / 2;
        top = L.left ? L.seen + 2 : L.onRoof ? L.uhS * 0.36 : Math.max(L.logo.y + L.logo.h + L.uhS * 0.05, L.uhS * 0.3);
        if (top + w * 0.95 > L.uhS - 2) { w = Math.max(40, Math.min(w, (L.uhS - 2 - top) / 0.95)); if (top + w * 0.95 > L.uhS - 2) top = Math.max(2, L.uhS - 2 - w * 0.95); }
      }
      s.width = w.toFixed(1) + 'px'; s.left = (cx - w / 2).toFixed(1) + 'px'; s.top = top.toFixed(1) + 'px';
    };
  }

  /* ---------- the replay card, in the words Engine's own example uses ---------- */
  function replayCard() {
    const P = (window.LZ && LZ.params) || {}; if (!P.replay) return;
    const bx = document.getElementById('lzReplay'); if (!bx) return;
    const social = !!(api && api.social) || /^(XSC|XGC|XEC|XRC|WRW)$/.test(String(P.currency || ''));
    const L0 = social ? ['Mode', 'Base Play', 'Feature Multiplier', 'Total Play Worth', 'Final Multiplier', 'Total Win'] : ['Mode', 'Base Bet', 'Cost Multiplier', 'Total Bet Cost', 'Payout Multiplier', 'Total Win'];
    const dl = el('dl', 'lz-facts lh-replay');
    const dd = L0.map(l => { const w = el('span', 'lh-fact'), d = el('dd', '', '–'); w.append(el('dt', '', l), d); dl.append(w); return d; });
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
    // the card and its button float over the stage in replay: the bar has no spin of its own to offer there
    document.body.classList.add('lh-replay-on');
  }

  /* ---------- the intro: tonight's grow, pinned up in the greenhouse ---------- */
  function intro() {
    const box = document.getElementById('lzIntroCards'), wrap = document.getElementById('lzIntro'), play = document.getElementById('lzIntroPlay'); if (!box || !wrap) return;
    wrap.classList.add('lh-intro');
    const poster = el('div', 'lh-poster');
    for (const [pic, title, text] of T.intro) { const row = el('div', 'lh-act'), t = el('div', 'lh-act-t'); t.append(el('b', '', title), el('span', '', text)); row.append(icon(pic, 58), t); poster.append(row); }
    const foot = el('div', 'lh-poster-foot'), pips = el('span', 'lh-pips'); for (let i = 0; i < 5; i++) pips.append(el('i', i < 4 ? 'f' : ''));
    foot.append(el('span', '', 'VOLATILITY'), pips, el('span', 'lh-max', 'WINS UP TO ' + big(D.winCapX) + '×'));
    poster.append(foot);
    box.append(el('i', 'lh-intro-med'), poster); box.hidden = false;
    // whatever the window, the whole intro (with its PLAY button) is scaled to fit inside it
    const inn = wrap.querySelector('.lz-intro-in');
    const fit = () => {
      inn.style.transform = '';
      const foot2 = wrap.clientHeight > 330 ? 26 : 0;                // the studio's line at the bottom keeps its room
      const r = inn.getBoundingClientRect(), W = wrap.clientWidth, Hh = wrap.clientHeight - foot2, k = Math.min(1, (Hh - 12) / r.height, (W - 14) / r.width);
      if (k > 0.999 && r.bottom <= Hh) return;
      inn.style.transformOrigin = '0 0';
      inn.style.transform = 'translate(' + ((W - k * r.width) / 2 - r.left).toFixed(1) + 'px,' + ((Hh - k * r.height) / 2 - r.top).toFixed(1) + 'px) scale(' + k.toFixed(3) + ')';
    };
    new ResizeObserver(fit).observe(wrap); new ResizeObserver(fit).observe(inn); fit();
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(fit).catch(() => {});
    // "do not show again": the next visits go straight to the game
    let skip = false; try { skip = localStorage.getItem('lazy-haze-intro') === 'off'; } catch (e) { /* storage may be closed */ }
    const lab = el('label', 'lh-skip'), cb = el('input'); cb.type = 'checkbox'; lab.append(cb, el('i', 'lh-box'), el('span', '', "DON'T SHOW AGAIN")); inn.append(lab);
    cb.addEventListener('change', () => { try { localStorage.setItem('lazy-haze-intro', cb.checked ? 'off' : 'on'); } catch (e) { /* ignore */ } });
    if (skip && play) new MutationObserver((l, o) => { if (!play.disabled) { o.disconnect(); setTimeout(() => play.click(), 120); } }).observe(play, { attributes: true, attributeFilter: ['disabled'] });
  }

  /* ---------- the info screen: four pages behind tabs, the heading and the close button stay put ---------- */
  function info() {
    const body = document.getElementById('lzRulesBody'), title = document.getElementById('lzRulesTitle'); if (!body) return;
    const pages = infoPages(), tabs = el('div', 'lh-tabs'), holder = el('div', 'lh-pages');
    if (title) { const im = new Image(); im.src = 'assets/logo.webp'; im.alt = 'Lazy Haze'; title.className = 'lh-info-title'; title.replaceChildren(im); }
    const show = k => { tabs.querySelectorAll('button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === k))); holder.querySelectorAll('.lh-page').forEach((p, i) => { p.hidden = i !== k; }); holder.scrollTop = 0; };
    pages.forEach(([name, html], k) => {
      const b = el('button', '', name); b.type = 'button'; b.addEventListener('click', () => { show(k); H.snd('ui-click'); }); tabs.append(b);
      const p = el('div', 'lh-page'); p.innerHTML = html; holder.append(p);
    });
    body.replaceChildren(tabs, holder); body.classList.add('lh-info');
    paintIcons(body); show(0);
    document.getElementById('lzRules').querySelector('.lz-sheet').classList.add('lh-info-sheet');
  }

  window.LHUI = {
    texts,
    preload: ['assets/logo.webp', 'assets/bg-base.webp', 'assets/frame.webp', 'assets/sym.webp', 'assets/ui.webp', 'video/sloth-still.webp', 'assets/ui/medal.webp', 'assets/ui/panel.webp', 'assets/ui/pill.webp', 'assets/ui/round.webp', 'assets/ui/spin.webp', 'assets/ui/lamp.webp'],
    mount(stage, a, hooks) { api = a; H = hooks; if (!(LZ.params && LZ.params.replay)) featureMenu(stage); replayCard(); },
    onMode(m) { if (featBtn) featBtn.classList.toggle('on', m === 'greenthumb'); },
    // Runs right after LZ.boot(): the shell's markup exists by then.
    afterBoot(hooks) {
      H = { ...H, ...hooks };
      intro(); info();
      // The interface's sounds: every button clicks, the amount arrows say which way the amount went.
      document.addEventListener('click', e => {
        const b = e.target && e.target.closest ? e.target.closest('button') : null; if (!b || b.disabled) return;
        if (b.matches('.lzb-arrow[data-k],.lzb-chip')) setTimeout(() => { const L = LZ.state.levels || [], i = L.indexOf(LZ.state.amount); H.snd('amount', L.length > 1 && i >= 0 ? i / (L.length - 1) : 0.5); }, 0);
        else if (b.id === 'lzBuyYes') H.snd('feature-confirm');
        else if (b.id === 'lzInfo' || b.matches('.lzb-menu-b,.lzb-amt')) H.snd('ui-open');
        else if (b.id === 'lzRulesClose' || b.id === 'lzBuyNo' || b.id === 'lzApCancel') H.snd('ui-close');
        else if (!b.matches('.lzb-spin,#lzAction,.lh-feat-btn,.lh-x,.lh-row,.lh-go')) H.snd('ui-click');
      }, true);
      // The spin button is the hero of the bar: about 2.1 times the other buttons, on every layout (the studio's rule: 2 to 2.4).
      Object.assign(LZ.Bar.SIZES.desk, { b: 54, s: 112 }); Object.assign(LZ.Bar.SIZES.port, { b: 46, s: 96 });
      Object.assign(LZ.Bar.SIZES.land, { b: 44, s: 90 }); Object.assign(LZ.Bar.SIZES.tiny, { b: 36, s: 74 });
      // With GREEN THUMB on, every spin is played for more than the play amount: the bar shows what a spin really takes.
      const care = () => (LZ.api && LZ.api.mode === 'greenthumb' ? D.modes.greenthumb.cost : 1);
      // A wide window can be low (a popout, a phone on its side): the bar's row keeps its share of the height. The buttons
      // never go under 44px where fingers press them.
      let bar = null, again = false;
      const fitBar = () => {
        const touch = window.matchMedia('(pointer: coarse)').matches, b = Math.round(Math.max(touch ? 44 : 36, Math.min(54, window.innerHeight * 0.082))), z = LZ.Bar.SIZES.desk;
        if (z.b !== b && bar && !again) { z.b = b; z.s = Math.round(b * 2.07); again = true; bar.layout(); again = false; return; }
        hooks.layout();
      };
      { const b = Math.round(Math.max(36, Math.min(54, window.innerHeight * 0.082))); LZ.Bar.SIZES.desk.b = b; LZ.Bar.SIZES.desk.s = Math.round(b * 2.07); }
      bar = LZ.Bar.attachShell({ accent: '#b6ff1a', oneRow: 640, onLayout: fitBar, onSpin: hooks.rush, money: u => LZ.api.money(Math.round(u * care())) });
      return bar;
    },
  };
})();
