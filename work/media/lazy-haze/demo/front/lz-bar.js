/* LZ.Bar: the studio's one bet bar (2026-12-02).
 * Generic, quiet and clear, like the Hacksaw bar (Lidor's reference picture, docs in README.md): floating dark
 * rectangular boxes over the game, white type, a round turbo button and a big round spin button with a white ring.
 * No world material on it. Every game uses the same bar and may only change the accent.
 *
 * Desktop, left to right: (turbo) [menu  BALANCE ............ WIN] [AMOUNT up/down] [autoplay (SPIN)]
 * Sound and the game rules are in the menu, as in Hacksaw games.
 * States (standard 8.2 + 1.11): nothing on the bar changes while a round is playing. The arrows and the amount
 * simply ignore taps during a round. One win counter only.
 *
 *   const bar = LZ.Bar.mount(host, { accent: '#f5c542', money: n => '$' + n.toFixed(2), onSpin() {}, ... });
 *   bar.set({ balance, amount, levels, busy, turbo, sound, auto, state, bonus });
 *   bar.win(12.5, { count: 900, big: true });   bar.balance(1012.5, { count: true });   bar.show(false);
 *
 * Inside a game built on lz-core, one line wires it to the shell (load this file AFTER lz-core.js):
 *   LZ.boot({...}); const bar = LZ.Bar.attachShell({ accent: '#f5c542' });
 * See README.md next to this file. */
(() => {
  'use strict';

  /* ---------- Icons: our own, drawn on a 24px grid ---------- */
  const ico = (d, w = 1.8) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const ICON = {
    menu: ico('<path d="M4 6.5h16M4 12h16M4 17.5h16"/>', 3),
    up: ico('<path d="m6 15 6-6 6 6"/>', 2.6),
    down: ico('<path d="m6 9 6 6 6-6"/>', 2.6),
    turbo: ico('<path d="M13.4 3 5.8 13.3h5.6l-.9 7.7 7.7-10.3h-5.7z"/>', 1.6),
    auto: ico('<path d="M18.6 9.2A7.2 7.2 0 0 0 5.9 7.3"/><path d="M5.4 14.8a7.2 7.2 0 0 0 12.7 1.9"/><path d="M5.7 3.9v3.6h3.6M18.3 20.1v-3.6h-3.6"/><path d="m9.7 15.1 2.3-6.2 2.3 6.2M10.5 13h3"/>', 2),
    spin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.2 12A7.2 7.2 0 1 1 12 4.8" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/><path d="M11.2 1.2 16.6 4.8l-5.4 3.6z" fill="currentColor"/></svg>',
    caret: ico('<path d="m7 10 5 5 5-5"/>', 2.2)
  };

  /* ---------- Sizes: b = box height (and turbo), s = spin button ---------- */
  const SIZES = {
    desk: { b: 54, s: 90 },     // desktop and popouts from 800x450 up
    port: { b: 52, s: 92 },     // phone (or narrow window) upright; b shrinks to fit, never under 44
    land: { b: 46, s: 82 },     // phone on its side
    tiny: { b: 36, s: 62 }      // desktop popout S (400x225)
  };

  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    if (attrs) for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === 'class') e.className = v; else if (k === 'html') e.innerHTML = v; else if (k === 'text') e.textContent = v;
      else e.setAttribute(k, v === true ? '' : String(v));
    }
    for (const k of kids.flat()) if (k != null) e.append(k);
    return e;
  }
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = () => window.matchMedia('(pointer: coarse)').matches;
  const defaultMoney = n => '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  // Dark or light ink on the accent, from the accent's own brightness.
  function inkFor(color) {
    const m = String(color).trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (!m) return null;
    let x = m[1]; if (x.length === 3) x = x.replace(/./g, c => c + c);
    const [r, g, b] = [0, 2, 4].map(i => parseInt(x.slice(i, i + 2), 16) / 255).map(c => c <= 0.04 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.32 ? '#0c0d10' : '#ffffff';
  }

  /* ---------- The bar ---------- */
  function mount(host, o = {}) {
    host = host || document.body;
    const money = o.money || defaultMoney;
    const st = { balance: 0, amount: 0, levels: [], busy: false, turbo: false, sound: true, auto: 0, state: 'ready',
      bonus: null, shown: true, noTurbo: false, noAuto: false, size: '' };
    const shown = { balance: 0, win: 0 };
    const timers = { balance: 0, win: 0 };

    const el = {};
    el.menu = h('button', { type: 'button', class: 'lzb-menu-b', 'data-k': 'menu', 'aria-label': 'Menu', 'aria-haspopup': 'menu', 'aria-expanded': 'false', html: ICON.menu });
    el.balL = h('span', { class: 'lzb-lbl', text: o.balanceLabel || 'BALANCE' });
    el.balV = h('b', { class: 'lzb-num', text: money(0) });
    el.bal = h('div', { class: 'lzb-v lzb-bal' }, el.balL, el.balV);
    el.winV = h('b', { class: 'lzb-num', text: money(0) });
    el.win = h('div', { class: 'lzb-v lzb-win', role: 'status' }, h('span', { class: 'lzb-lbl', text: o.winLabel || 'WIN' }), el.winV);
    el.amtL = h('span', { class: 'lzb-lbl', text: o.amountLabel || 'AMOUNT' });
    el.amtV = h('b', { class: 'lzb-num', text: money(0) });
    el.amt = h('button', { type: 'button', class: 'lzb-v lzb-amt', 'data-k': 'amount', 'aria-label': 'Choose amount', 'aria-haspopup': 'dialog' },
      el.amtL, h('span', { class: 'lzb-amt-row' }, el.amtV, h('i', { class: 'lzb-caret', html: ICON.caret })));
    el.up = h('button', { type: 'button', class: 'lzb-arrow', 'data-k': 'plus', 'aria-label': 'Raise amount', html: ICON.up });
    el.down = h('button', { type: 'button', class: 'lzb-arrow', 'data-k': 'minus', 'aria-label': 'Lower amount', html: ICON.down });
    el.turbo = h('button', { type: 'button', class: 'lzb-turbo', 'data-k': 'turbo', 'aria-label': 'Turbo', 'aria-pressed': 'false', html: ICON.turbo });
    el.autoN = h('span', { class: 'lzb-auto-n' });
    el.auto = h('button', { type: 'button', class: 'lzb-box lzb-auto', 'data-k': 'auto', 'aria-label': 'Autoplay' }, h('span', { class: 'lzb-auto-i', html: ICON.auto }), el.autoN);
    el.spinI = h('span', { class: 'lzb-spin-i', html: ICON.spin });
    el.spin = h('button', { type: 'button', class: 'lzb-spin', 'data-k': 'spin', 'aria-label': o.spinLabel || 'Play' }, el.spinI);

    el.body = h('div', { class: 'lzb-body' });
    el.note = h('div', { class: 'lzb-note', role: 'alert', hidden: true });
    el.menuPop = h('div', { class: 'lzb-pop lzb-menu', role: 'menu', hidden: true });
    el.pickPop = h('div', { class: 'lzb-pop lzb-pick', role: 'dialog', 'aria-label': 'Amount', hidden: true });
    el.root = h('div', { class: 'lzb' + (o.fixed ? ' is-fixed' : ''), 'data-state': 'ready', dir: 'ltr' }, el.body, el.note, el.menuPop, el.pickPop);
    function setAccent(color, ink) {
      if (!color) { el.root.style.removeProperty('--lzb-accent'); el.root.style.removeProperty('--lzb-accent-ink'); return; }
      el.root.style.setProperty('--lzb-accent', color);
      ink = ink || inkFor(color);
      if (ink) el.root.style.setProperty('--lzb-accent-ink', ink);
    }
    if (o.accent) setAccent(o.accent, o.accentInk);
    host.append(el.root);

    /* The same buttons, arranged per size. */
    function arrange(size) {
      const box = (cls, ...kids) => h('div', { class: 'lzb-box ' + cls }, ...kids);
      const arrows = () => h('div', { class: 'lzb-arrows' }, size === 'land' ? [el.down, el.up] : [el.up, el.down]);
      if (size === 'desk') {
        el.body.replaceChildren(el.turbo, box('lzb-main', el.menu, el.bal, el.win), box('lzb-amtbox', el.amt, arrows()), h('div', { class: 'lzb-go' }, el.auto, el.spin));
      } else if (size === 'port') {
        el.body.replaceChildren(h('div', { class: 'lzb-row1' }, el.turbo, el.down, el.spin, el.up, el.auto), box('lzb-main', el.menu, el.bal, el.amt, el.win));
      } else {
        el.col = h('div', { class: 'lzb-col' }, el.auto, el.spin, el.turbo);
        el.body.replaceChildren(el.col, h('div', { class: 'lzb-row' }, box('lzb-main', el.menu, el.bal, el.win), box('lzb-amtbox', el.amt, arrows())));
      }
      el.down.classList.toggle('lzb-box', size === 'port');
      el.up.classList.toggle('lzb-box', size === 'port');
    }

    /* Menu: game rules, sound, then whatever the game adds ({ label, onClick }). */
    function buildMenu() {
      const items = [];
      if (o.onInfo) items.push({ label: 'Game rules', onClick: o.onInfo });
      items.push({ label: 'Sound', toggle: true, on: st.sound, onClick: () => { st.sound = !st.sound; render(); if (o.onSound) o.onSound(st.sound); } });
      for (const it of o.menu || []) items.push(it);
      el.menuPop.replaceChildren(...items.map((it, i) => h('button', { type: 'button', class: 'lzb-mi', role: it.toggle ? 'menuitemcheckbox' : 'menuitem', 'aria-checked': it.toggle ? String(!!it.on) : null, 'data-k': 'mi', 'data-i': i },
        h('span', { text: it.label }), it.toggle ? h('i', { class: 'lzb-sw' + (it.on ? ' on' : ''), text: it.on ? 'ON' : 'OFF' }) : null)),
        o.hint === false ? null : h('p', { class: 'lzb-hint', text: o.hint || 'Space bar = play' }));
      el.menuPop._items = items;
    }
    function buildPicker() {
      el.pickPop.replaceChildren(...st.levels.map(v => h('button', { type: 'button', class: 'lzb-chip' + (v === st.amount ? ' on' : ''), 'data-k': 'pick', 'data-v': v, text: money(v) })));
    }
    // Left edge of a node inside the bar (offsets add up; works inside a scaled preview too).
    function leftIn(node) { let x = 0; for (let n = node; n && n !== el.root; n = n.offsetParent) x += n.offsetLeft; return x; }
    function place(pop, anchor, centre) {
      const rw = el.root.clientWidth, pw = pop.offsetWidth, ax = leftIn(anchor);
      const x = centre ? ax + anchor.offsetWidth / 2 - pw / 2 : ax;
      pop.style.left = Math.max(8, Math.min(rw - pw - 8, x)) + 'px';
    }
    function closePops() { el.menuPop.hidden = true; el.pickPop.hidden = true; el.menu.setAttribute('aria-expanded', 'false'); }
    function openPop(pop) {
      const was = !pop.hidden; closePops(); if (was) return;
      if (pop === el.pickPop) { buildPicker(); pop.hidden = false; place(pop, el.amt, true); const on = pop.querySelector('.on'); if (on) on.focus({ preventScroll: true }); }
      else { buildMenu(); pop.hidden = false; place(pop, el.menu, false); el.menu.setAttribute('aria-expanded', 'true'); }
    }

    /* ---------- Numbers ---------- */
    function count(key, elNum, to, ms) {
      cancelAnimationFrame(timers[key]);
      const from = shown[key]; shown[key] = to;
      if (typeof to !== 'number') { elNum.textContent = to; return; }
      if (!ms || reduced() || typeof from !== 'number' || from === to) { elNum.textContent = money(to); return; }
      const t0 = performance.now();
      const step = now => {
        const t = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - t, 3);
        elNum.textContent = money(t >= 1 ? to : Math.round((from + (to - from) * e) * 100) / 100);
        if (t < 1) timers[key] = requestAnimationFrame(step);
      };
      timers[key] = requestAnimationFrame(step);
    }
    function replay(node, cls) { node.classList.remove(cls); void node.offsetWidth; node.classList.add(cls); }

    /* ---------- Render ---------- */
    const locked = () => st.busy || st.auto > 0 || st.state !== 'ready';
    function render() {
      el.root.dataset.state = st.state;
      el.turbo.classList.toggle('on', st.turbo);
      el.turbo.setAttribute('aria-pressed', String(st.turbo));
      el.turbo.hidden = st.noTurbo;
      el.auto.hidden = st.noAuto;
      el.auto.classList.toggle('on', st.auto > 0);
      el.autoN.textContent = st.auto > 0 ? String(st.auto) : '';
      el.auto.setAttribute('aria-label', st.auto > 0 ? 'Stop autoplay (' + st.auto + ' left)' : 'Autoplay');
      if (st.state === 'bonus' && st.bonus) {
        el.amtL.textContent = st.bonus.label || 'BONUS';
        el.amtV.textContent = st.bonus.value == null ? '' : String(st.bonus.value);
      } else {
        el.amtL.textContent = o.amountLabel || 'AMOUNT';
        el.amtV.textContent = typeof st.amount === 'number' ? money(st.amount) : String(st.amount);
      }
      if (st.state === 'replay') { el.balL.textContent = 'ROUND'; el.balV.textContent = 'REPLAY'; shown.balance = null; }
      else if (el.balL.textContent !== (o.balanceLabel || 'BALANCE')) {
        el.balL.textContent = o.balanceLabel || 'BALANCE';
        el.balV.textContent = typeof st.balance === 'number' ? money(st.balance) : String(st.balance); shown.balance = st.balance;
      }
      const i = st.levels.indexOf(st.amount);
      el.down.classList.toggle('edge', st.levels.length > 0 && i <= 0);
      el.up.classList.toggle('edge', st.levels.length > 0 && i >= st.levels.length - 1);
      if (!el.pickPop.hidden) buildPicker();
      if (!el.menuPop.hidden) buildMenu();
    }

    /* ---------- Size ---------- */
    function sizeOf(w, ht) {
      const touch = o.touch != null ? o.touch : coarse();
      if (ht >= w && w < 700) return 'port';
      if (touch && w > ht && ht < 520) return 'land';
      if (ht < 330) return 'tiny';
      return 'desk';
    }
    function layout() {
      const w = o.fixed ? window.innerWidth : host.clientWidth, ht = o.fixed ? window.innerHeight : host.clientHeight;
      if (!w || !ht) return;
      let size = o.size || sizeOf(w, ht);
      const z = { ...SIZES[size] };
      // o.oneRow (px, opt-in, off by default): a short screen at least this wide keeps every button in the one bottom row,
      // with the boxes of its own size, instead of the column on the right above the row (Lidor 2026-12-08, Slingbug only)
      if (!o.size && o.oneRow && (size === 'land' || size === 'tiny') && w >= o.oneRow) size = 'desk';
      // Phones upright: five buttons in a row around the spin button. Narrow phones get smaller boxes, never under 44px.
      if (size === 'port') z.b = Math.max(44, Math.min(z.b, Math.floor((w - 24 - z.s - 4 * 6) / 4)));
      el.root.style.setProperty('--b', z.b + 'px');
      el.root.style.setProperty('--s', z.s + 'px');
      if (size !== st.size) { st.size = size; el.root.dataset.size = size; closePops(); arrange(size); }
      // The room the game must leave free: `strip` at the bottom, and for phones on their side and popout S,
      // `side` x `over` on the right above it (the column of buttons).
      const res = { size, strip: el.root.offsetHeight, over: 0, side: 0 };
      if (size === 'land' || size === 'tiny') {
        res.side = el.col.offsetWidth + 16;            // the column is out of the flow: it sits above the row
        res.over = el.col.offsetHeight + 8;
      }
      api.reserve = res;
      if (o.fixed) {
        const r = document.documentElement.style;
        r.setProperty('--lzb-strip', res.strip + 'px'); r.setProperty('--lzb-over', res.over + 'px'); r.setProperty('--lzb-side', res.side + 'px');
      }
      if (o.onLayout) o.onLayout(res);
    }
    const ro = 'ResizeObserver' in window ? new ResizeObserver(layout) : null;
    if (ro) ro.observe(o.fixed ? document.documentElement : host); else window.addEventListener('resize', layout);

    /* ---------- Input ---------- */
    function step(dir) {
      if (st.levels.length) {
        const n = st.levels[st.levels.indexOf(st.amount) + dir];
        if (n === undefined) return;
        st.amount = n; render();
        if (o.onAmount) o.onAmount(n);
      } else if (o.onStep) o.onStep(dir);
    }
    el.root.addEventListener('click', e => {
      const b = e.target.closest('[data-k]');
      if (!b || !el.root.contains(b)) return;
      const k = b.dataset.k;
      if (k === 'menu') return openPop(el.menuPop);
      if (k === 'turbo') { st.turbo = !st.turbo; render(); if (o.onTurbo) o.onTurbo(st.turbo); return; }
      if (k === 'minus' || k === 'plus') { if (!locked()) step(k === 'plus' ? 1 : -1); return; }
      if (k === 'amount') { if (locked()) return; if (o.onAmountTap) o.onAmountTap(); else if (st.levels.length) openPop(el.pickPop); return; }
      if (k === 'pick') { const v = Number(b.dataset.v); closePops(); if (v !== st.amount) { st.amount = v; render(); if (o.onAmount) o.onAmount(v); } return; }
      if (k === 'mi') {
        const it = el.menuPop._items[Number(b.dataset.i)];
        if (it && it.toggle) { it.onClick(); return; }          // a switch keeps the menu open
        closePops(); if (it && it.onClick) it.onClick(); return;
      }
      if (k === 'spin') { closePops(); if (!reduced()) replay(el.spinI, 'go'); if (o.onSpin) o.onSpin(); return; }
      if (k === 'auto') {
        if (st.state === 'replay' || (st.busy && !st.auto)) return;
        closePops(); if (o.onAuto) o.onAuto(st.auto > 0);
      }
    });
    const outside = e => { if (!el.root.contains(e.target)) closePops(); };
    const esc = e => { if (e.key === 'Escape') closePops(); };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', esc);

    /* ---------- Public ---------- */
    let noteTimer = 0;
    const api = {
      el: el.root,
      reserve: null,
      get size() { return st.size; },
      get state() { return st.state; },
      /* balance, amount (numbers, or ready-made strings), levels, busy, turbo, sound, auto (plays left, 0 = off),
       * state ('ready' | 'bonus' | 'replay'), bonus ({ label, value }), noTurbo, noAuto. */
      set(p) {
        if (!p) return api;
        if ('busy' in p && p.busy && !st.busy) closePops();      // standard 8.2: menus close when a round starts
        for (const k of ['amount', 'levels', 'busy', 'turbo', 'sound', 'auto', 'state', 'bonus', 'noTurbo', 'noAuto']) if (k in p) st[k] = p[k];
        if (p.levels) st.levels = p.levels.slice();
        st.auto = Number(st.auto) || 0;
        if ('balance' in p) api.balance(p.balance);
        if ('win' in p) api.win(p.win, { on: p.winOn });
        render();
        return api;
      },
      // The one win counter. count: ms to count up from what is shown (true = 600). big: a short glow.
      win(v, opt = {}) {
        const has = opt.on != null ? !!opt.on : (typeof v === 'number' ? v > 0 : !/^\D*0+([.,]0+)?\D*$/.test(String(v)));
        const ms = opt.count === true ? 600 : opt.count || 0;
        if (has && typeof v === 'number' && ms && (shown.win || 0) > v) shown.win = 0;
        count('win', el.winV, v, has ? ms : 0);
        el.win.classList.toggle('has', has);
        el.win.classList.toggle('big', !!opt.big && has);
        if (has && opt.pop !== false && (ms || opt.pop)) replay(el.win, 'pop');
        return api;
      },
      balance(v, opt = {}) {
        const up = typeof v === 'number' && typeof shown.balance === 'number' && v > shown.balance;
        st.balance = v;
        if (st.state === 'replay') { shown.balance = v; return api; }
        count('balance', el.balV, v, opt.count ? (opt.count === true ? 700 : opt.count) : 0);
        if (up && opt.count) replay(el.bal, 'up');
        return api;
      },
      // A short line over the bar ("Your balance is too low ..."). Empty text hides it.
      note(text, ms = 3200) {
        clearTimeout(noteTimer);
        el.note.textContent = text || ''; el.note.hidden = !text;
        if (text && ms) noteTimer = setTimeout(() => { el.note.hidden = true; }, ms);
        return api;
      },
      // Hide for the way into and out of a bonus (standard 8.2), then show again.
      show(on) { st.shown = !!on; el.root.classList.toggle('is-hidden', !on); el.root.inert = !on; if (!on) closePops(); return api; },
      // The one colour a game may change (menu icon, turbo/autoplay on, the win). Ink is picked for you.
      accent(color, ink) { setAccent(color, ink); return api; },
      close: closePops,
      layout,
      destroy() {
        if (ro) ro.disconnect(); else window.removeEventListener('resize', layout);
        document.removeEventListener('pointerdown', outside, true);
        document.removeEventListener('keydown', esc);
        el.root.remove();
      }
    };
    render();
    layout();
    return api;
  }

  /* ---------- Wiring to the lz-core shell ----------
   * Call right after LZ.boot({...}) (the shell markup exists by then). The shell keeps doing everything it does:
   * wallet, rounds, autoplay panel, rules, sound, jurisdiction flags. The bar replaces only what the player sees:
   * the side panel and the wallet/rules/sound buttons in the top bar are hidden, and the bar clicks them for you. */
  function attachShell(opt = {}) {
    const LZ = window.LZ, $ = id => document.getElementById(id);
    if (!LZ || !LZ.state || !$('lzApp')) { console.warn('LZ.Bar.attachShell: call it after LZ.boot()'); return null; }
    const S = LZ.state, P = LZ.params || {};
    document.body.classList.add('lzb-shell');
    const click = id => () => { const b = $(id); if (b) b.click(); };
    const bar = mount(document.body, {
      fixed: true,
      money: units => LZ.api.money(units),
      onInfo: click('lzInfo'),
      ...opt,
      onSpin: () => { click('lzAction')(); if (opt.onSpin) opt.onSpin(); },
      onAmount: v => { const sel = $('lzAmtSel'); sel.value = String(v); sel.dispatchEvent(new Event('change')); if (opt.onAmount) opt.onAmount(v); },
      onTurbo: on => { click('lzFast')(); if (opt.onTurbo) opt.onTurbo(on); },
      onSound: on => { click('lzSound')(); if (opt.onSound) opt.onSound(on); },
      onAuto: running => { click('lzAuto')(); if (opt.onAuto) opt.onAuto(running); }
    });
    let lastBal = null, lastWin = null, lastBalUnits = 0, fromShell = false, queued = 0;
    function sync() {
      queued = 0;
      const winText = $('lzWin').textContent, balText = $('lzBalance').textContent;
      bar.set({
        levels: S.levels, amount: S.amount, busy: !!S.busy, turbo: !!S.fast, sound: !!S.sound,
        // plays left, counting the one that is running (the shell counts down before each play)
        auto: S.auto ? S.auto.left + (S.busy ? 1 : 0) : 0,
        state: P.replay ? 'replay' : (bar.state === 'bonus' ? 'bonus' : 'ready'),
        noTurbo: $('lzFast').hidden, noAuto: $('lzAuto').hidden
      });
      // The shell already counts the win and the balance up: show its text as it is.
      if (winText !== lastWin) { lastWin = winText; bar.win(winText, { on: $('lzWinBox').classList.contains('has') }); }
      if (balText !== lastBal) {
        const up = lastBal !== null && lastBal !== '–' && S.balance > lastBalUnits;
        lastBal = balText; lastBalUnits = S.balance; bar.balance(balText);
        if (up) { const b = bar.el.querySelector('.lzb-bal'); b.classList.remove('up'); void b.offsetWidth; b.classList.add('up'); }
      }
      const msg = $('lzMsg'), has = !msg.hidden && !!msg.textContent;
      if (has) bar.note(msg.textContent, 0); else if (fromShell) bar.note('');
      fromShell = has;
    }
    const queue = () => { if (!queued) queued = requestAnimationFrame(sync); };
    const mo = new MutationObserver(queue);
    for (const id of ['lzWin', 'lzBalance', 'lzAmt', 'lzAction', 'lzAuto', 'lzFast', 'lzSound', 'lzMsg', 'lzWinBox'])
      if ($(id)) mo.observe($(id), { attributes: true, childList: true, characterData: true, subtree: true });
    sync();
    return bar;
  }

  const Bar = { mount, attachShell, SIZES, ICON, version: '1.1.0' };
  (window.LZ = window.LZ || {}).Bar = Bar;
})();
