/* Slingbug: the living meadow (v6, 2026-12-11). Stake's reviewers marked "Poor animations" three times out of three,
 * and at rest the meadow was a painting: strips that slid a little and nothing that moved by itself.
 *   - Single plants (art/v6/plants-*.png) stand in rows in front of the painted strips. Every plant leans from its
 *     root: a wind that travels across the field, a gust now and then, and a spring of its own, so it sways back and
 *     settles. When the beetle passes low over a plant it is pushed over and springs back, and a dandelion lets a few
 *     seeds go. A plant is always a whole drawing that moves as one body (no code-drawn light, no parts turned).
 *   - Clouds drift by themselves in two layers.
 *   - Butterflies flutter over the flowers (a sheet of drawn frames, front/sprites.js) and dart away from the beetle.
 *   - Dandelion seeds drift across on the wind.
 *   - v6.1: a ladybug sits on the moss in front of the sling. Now and then, and when the beetle is shot past her, she lifts
 *     her wing cases, spreads her wings and folds them back (one drawn action, front/sprites.js).
 * Everything is placed by a fixed recipe from its index, so the field is endless and the same every time. */
window.SBMeadow = cfg => {
  'use strict';
  const { PIX, tex, GROUND, anim, clear } = cfg;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // a fixed number in 0..1 from two whole numbers (the recipe of the field)
  const rnd = (i, salt) => { let t = Math.imul(i ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(salt + 1, 0xC2B2AE35); t ^= t >>> 15; t = Math.imul(t, 0x2C1B3C6D); t ^= t >>> 12; t = Math.imul(t, 0x297A2D39); t ^= t >>> 15; return (t >>> 0) / 4294967296; };
  // what grows in a row: [texture, how often, how easily it bends]
  const TALL = [['pl-poppy-1', 3, 0.9], ['pl-poppy-2', 2, 0.9], ['pl-poppy-3', 2, 0.9], ['pl-poppy-4', 2, 0.85], ['pl-bud', 2, 1.1], ['pl-poppy-5', 2, 1],
    ['pl-dand-1', 3, 1], ['pl-dand-2', 3, 1.05], ['pl-dand-4', 2, 1.1], ['pl-cloverf-1', 2, 0.8], ['pl-spike', 2, 0.95], ['pl-grass-2', 3, 1.25], ['pl-blade-1', 2, 1.4], ['pl-blade-2', 2, 1.4]];
  const LOW = [['pl-grass-1', 4, 1.2], ['pl-grass-3', 4, 1.2], ['pl-grass-4', 4, 1.15], ['pl-clover-1', 3, 0.7], ['pl-clover-2', 3, 0.7], ['pl-clover-3', 2, 0.7],
    ['pl-cloverf-2', 2, 0.75], ['pl-cloverf-3', 2, 0.75], ['pl-daisy', 3, 0.9], ['pl-fern', 2, 1], ['pl-rosette', 1, 0.5], ['pl-poppy-5', 2, 1], ['pl-dand-4', 2, 1.1]];
  // The rows, back to front. p = how fast the row passes (1 = with the ground she flies over), y = where its roots are,
  // k = size, gap = world px between plants, mix = what grows there, tint = the haze of distance.
  const ROWS = [
    { layer: 'back', p: 0.55, y: GROUND - 14, k: 0.36, gap: 120, mix: TALL, tint: 0xdfe9d6, salt: 11 },
    { layer: 'near', p: 0.82, y: GROUND + 30, k: 0.62, gap: 230, mix: TALL, tint: 0xffffff, salt: 23 },
    { layer: 'world', p: 1, y: GROUND + 44, k: 0.5, gap: 150, mix: LOW, tint: 0xffffff, salt: 37 },
  ];
  ROWS.forEach(R => { R.bag = []; R.mix.forEach((m, j) => { if (tex[m[0]]) for (let c = 0; c < m[1]; c++) R.bag.push(j); }); R.live = new Map(); R.pool = []; });
  let viewW = 1600, t = 0, tintNow = 0xffffff, lifeK = 1, gustAt = 4, gust = null;
  const L = {}, clouds = [], flies = [], seeds = [], loose = [];
  let bug = null;
  const still = () => !!(cfg.still && cfg.still());          // reduced motion: the ladybug only sits

  // the wind at a place: two slow waves that travel right, and a gust front now and then
  function wind(x) {
    let w = 0.03 * Math.sin(0.0042 * x - 1.15 * t) + 0.017 * Math.sin(0.0113 * x - 2.4 * t + 1.3) + 0.012;
    if (gust) { const d = gust.x - x; if (d > -120 && d < 1500) w += gust.a * (d < 0 ? 1 + d / 120 : Math.exp(-d / 520)) * (0.82 + 0.18 * Math.sin(0.02 * x + 9 * t)); }
    return w;
  }
  // nothing grows right behind the slingshot (the nearer rows): she and the fork stay clear
  const blocked = (R, i) => { if (!clear || R.p < 0.8) return false; const x = i * R.gap + (rnd(i, R.salt + 3) - 0.5) * R.gap * 0.7; return x > clear[0] && x < clear[1]; };
  function plantAt(R, i) {
    const j = R.bag[Math.floor(rnd(i, R.salt) * R.bag.length)], m = R.mix[j], s = R.pool.pop() || new PIX.Sprite();
    s.texture = tex[m[0]]; s.anchor.set(0.5, 0.97);
    const k = R.k * (0.82 + rnd(i, R.salt + 1) * 0.42), flipX = rnd(i, R.salt + 2) < 0.5 ? -1 : 1;
    s.scale.set(k * flipX, k); s.x = i * R.gap + (rnd(i, R.salt + 3) - 0.5) * R.gap * 0.7; s.y = R.y + (rnd(i, R.salt + 4) - 0.5) * 16;
    s.tint = R.tint === 0xffffff ? tintNow : mulTint(R.tint, tintNow); s.skew.set(0, 0);
    return { s, a: 0, v: 0, flex: m[2] * (0.9 + rnd(i, R.salt + 5) * 0.3), name: m[0], top: s.y - s.texture.height * k, gave: 0 };
  }
  const mulTint = (a, b) => ((((a >> 16) * (b >> 16)) / 255) << 16) | (((((a >> 8) & 255) * ((b >> 8) & 255)) / 255) << 8) | (((a & 255) * (b & 255)) / 255 | 0);

  function build(layers) {
    Object.assign(L, layers);
    // clouds: [texture, x in 0..1 of the span, height above the ground, size, speed, how fast it passes, layer]
    const C = [['cloud-2', 0.08, 640, 0.95, 9, 0.05, 0], ['cloud-5', 0.3, 720, 0.7, 7, 0.04, 0], ['cloud-4', 0.55, 590, 0.85, 8, 0.05, 0], ['cloud-6', 0.8, 690, 0.8, 7, 0.04, 0],
      ['cloud-1', 0.18, 470, 1.15, 16, 0.09, 1], ['cloud-3', 0.62, 520, 1.05, 14, 0.08, 1], ['cloud-5', 0.92, 430, 1.2, 17, 0.1, 1]];
    for (const [n, x, h, k, v, p, far] of C) { if (!tex[n] || !L.clouds) continue; const s = new PIX.Sprite(tex[n]); s.anchor.set(0.5); s.scale.set(k); s.alpha = far ? 0.96 : 0.8; L.clouds.addChild(s); clouds.push({ s, x, h, v, p }); }
    if (anim.has('butterfly') && L.life) for (let k = 0; k < 3; k++) {
      const b = anim.loop('butterfly', { phase: true }); b.sp.scale.set(0.5 + k * 0.07); L.life.addChild(b.sp);
      flies.push({ b, k0: b.sp.scale.x, x: 300 + k * 620, y: GROUND - 150 - k * 70, dir: k % 2 ? -1 : 1, v: 46 + k * 11, ph: k * 2.1, home: GROUND - 150 - k * 70, wait: k * 3, fx: 0, fy: 0 });
    }
    // the ladybug: cfg.bug = [x, y of her feet, size] in world px, on the ground she flies over
    if (anim.act && anim.has('ladybug') && L.bug && cfg.bug) {
      const a = anim.act('ladybug', { ax: 0.5, ay: 1 }); a.sp.x = cfg.bug[0]; a.sp.y = cfg.bug[1]; a.sp.scale.set(cfg.bug[2] || 0.55);
      L.bug.addChild(a.sp); bug = { a, wait: 2.5 };
    }
    if (tex.seed && L.life) for (let k = 0; k < 6; k++) {
      const s = new PIX.Sprite(tex.seed); s.anchor.set(0.5, 0.2); s.scale.set(0.09 + rnd(k, 5) * 0.07); s.alpha = 0.8;   // far-off fluff, much smaller than a seed she can pick L.life.addChild(s);
      seeds.push({ s, x: rnd(k, 6), y: GROUND - 120 - rnd(k, 7) * 520, v: 22 + rnd(k, 8) * 30, ph: rnd(k, 9) * 6.28 });
    }
  }
  function layout(w) { viewW = w; }
  // k = 0 day, 1 night: the plants take the night's tint with the painted strips; clouds, butterflies and drifting
  // seeds belong to the day (the night has its own clouds, stars and fireflies)
  function night(tint, k) {
    tintNow = tint; lifeK = 1 - k;
    for (const R of ROWS) for (const pl of R.live.values()) pl.s.tint = R.tint === 0xffffff ? tint : mulTint(R.tint, tint);
    if (L.clouds) { L.clouds.alpha = lifeK; L.clouds.visible = lifeK > 0.01; }
    if (L.life) { L.life.alpha = lifeK; L.life.visible = lifeK > 0.01; }
    if (bug) bug.a.sp.tint = tint;
  }
  // a gust on demand (the launch): a front that leaves the slingshot and runs ahead of her
  function blow(x, a = 0.16, v = 1500) { gust = { x, v, a, end: x + viewW * 3 + 2600 }; if (bug && !bug.a.busy && !still()) { bug.a.start(); bug.wait = 6 + rnd(Math.floor(t), 43) * 4; } }

  // once a frame. cam = the camera's x, hero = { x, y, vx, on } in world px (on = she is out of the sling)
  function update(dtMs, cam, hero, quiet) {
    const dt = Math.min(0.05, dtMs / 1000); t += dt;
    // the wind's own gusts, every 6 to 11 seconds, from behind the left edge
    gustAt -= dt;
    if (gustAt <= 0 && !gust) { gust = { x: cam - 300, v: 820 + rnd(Math.floor(t), 3) * 300, a: 0.07 + rnd(Math.floor(t), 4) * 0.06, end: cam + viewW + 1900 }; gustAt = 6 + rnd(Math.floor(t), 5) * 5; }
    if (gust) { gust.x += gust.v * dt; if (gust.x > gust.end) gust = null; }
    for (const R of ROWS) {
      const C = L[R.layer]; if (!C) continue;
      const off = cam * (1 - R.p);                               // the row's own x of the screen's left edge is cam * p; in its layer that is x - off
      if (R.layer !== 'world') C.x = -cam * R.p;
      const x0 = R.layer === 'world' ? cam : cam * R.p, i0 = Math.floor((x0 - 260) / R.gap), i1 = Math.ceil((x0 + viewW + 260) / R.gap);
      for (const [i, pl] of R.live) if (i < i0 || i > i1) { C.removeChild(pl.s); R.pool.push(pl.s); R.live.delete(i); }
      for (let i = i0; i <= i1; i++) if (!R.live.has(i) && rnd(i, R.salt + 9) > 0.12 && !blocked(R, i)) { const pl = plantAt(R, i); C.addChild(pl.s); R.live.set(i, pl); }
      // her place in this row's own coordinates (a far row passes slower, so she is "over" another part of it)
      const hx = hero.on ? hero.x - off * (R.layer === 'world' ? 0 : 1) : NaN;
      for (const pl of R.live.values()) {
        const s = pl.s, wx = s.x + (R.layer === 'world' ? 0 : off);     // where the plant stands in the world she flies through
        let target = wind(wx) * pl.flex;
        if (hero.on) {
          const dx = s.x - hx, reach = 150 + Math.abs(hero.vx) * 0.05, dy = pl.top - hero.y;
          if (Math.abs(dx) < reach && dy < 190 && dy > -260 && R.p > 0.6) {
            const near = (1 - Math.abs(dx) / reach) * clamp(1 - (dy - 30) / 160, 0, 1);
            pl.v += near * clamp(hero.vx / 900, -1.4, 1.4) * 9 * dt * 60 * 0.06 * pl.flex;
            if (near > 0.45 && /^pl-dand/.test(pl.name) && t - pl.gave > 3 && Math.abs(hero.vx) > 200) { pl.gave = t; puff(R, pl, Math.sign(hero.vx) || 1); }
          }
        }
        pl.v += ((target - pl.a) * 46 - pl.v * 5.2) * dt; pl.a += pl.v * dt; pl.a = clamp(pl.a, -0.6, 0.6);
        s.skew.x = -pl.a * Math.sign(s.scale.x);                  // a positive lean is to the right, whichever way the drawing faces
      }
    }
    // the ladybug opens her wings every 7 to 13 seconds
    if (bug) { bug.wait -= dt; if (bug.wait <= 0) { if (!still()) bug.a.start(); bug.wait = 7 + rnd(Math.floor(t), 41) * 6; } bug.a.tick(1); }
    // a dandelion's seeds, let go as she passes: they lift, drift with the wind and fade
    for (let k = loose.length - 1; k >= 0; k--) {
      const q = loose[k]; q.age += dt; q.vy += 26 * dt; q.vx *= Math.pow(0.4, dt); q.s.x += (q.vx + 40) * dt; q.s.y += q.vy * dt + Math.sin(q.age * 5 + q.ph) * 0.4;
      q.s.rotation = Math.sin(q.age * 3 + q.ph) * 0.4; q.s.alpha = clamp(1.6 - q.age * 0.8, 0, 1);
      if (q.age > 2) { q.s.destroy(); loose.splice(k, 1); }
    }
    if (L.clouds && L.clouds.visible) { const W = viewW + 900; for (const c of clouds) { c.s.x = ((((c.x * W + t * c.v - cam * c.p) % W) + W) % W) - 450; c.s.y = GROUND - c.h + Math.sin(t * 0.13 + c.x * 9) * 5; } }
    if (L.life && L.life.visible) {
      L.life.x = -cam * 0.9;
      const hx = hero.on ? hero.x - cam * 0.1 : NaN, left = cam * 0.9 - 160, right = cam * 0.9 + viewW + 160;
      for (const f of flies) {
        if (f.wait > 0) { f.wait -= dt; f.b.sp.visible = false; if (f.wait <= 0) { f.dir = rnd(Math.floor(t * 7), f.ph * 10 | 0) < 0.5 ? -1 : 1; f.x = f.dir > 0 ? left + 10 : right - 10; f.b.sp.visible = true; } continue; }
        // away from the beetle, fast, then back to its own height
        if (hero.on) { const dx = f.x - hx, dy = f.y - hero.y, d = Math.hypot(dx, dy); if (d < 240) { const k = (1 - d / 240) * 900 * dt; f.fx += (dx / (d || 1)) * k; f.fy += (dy / (d || 1) - 0.4) * k; } }
        f.fx *= Math.pow(0.12, dt); f.fy *= Math.pow(0.12, dt);
        f.x += (f.dir * f.v * (0.75 + 0.35 * Math.sin(t * 0.9 + f.ph)) + f.fx) * dt;
        f.y += ((f.home + Math.sin(t * 1.25 + f.ph) * 46 + Math.sin(t * 3.3 + f.ph * 2) * 12 - f.y) * 1.6 + f.fy) * dt;
        f.b.sp.x = f.x; f.b.sp.y = f.y; f.b.sp.scale.x = f.k0 * (f.dir + f.fx * 0.004 >= 0 ? 1 : -1); f.b.sp.rotation = clamp(f.fy * 0.0012, -0.35, 0.35) * f.dir;
        f.b.tick(1);
        if (f.x < left - 40 || f.x > right + 40) f.wait = 2 + rnd(Math.floor(t * 3), 77) * 6;
      }
      const W = viewW + 400;
      for (const q of seeds) { const x = ((((q.x * W + t * q.v) % W) + W) % W) - 200; q.s.x = cam * 0.9 + x; q.s.y = q.y + Math.sin(t * 0.7 + q.ph) * 26 + wind(q.s.x) * 240; q.s.rotation = Math.sin(t * 1.1 + q.ph) * 0.35 + wind(q.s.x) * 3; }
    }
  }
  function puff(R, pl, dir) {
    const C = L[R.layer]; if (!C || !tex.seed) return;
    if (tex['pl-dand-3'] && pl.name !== 'pl-dand-3') { const h0 = pl.s.texture.height; pl.s.texture = tex['pl-dand-3']; pl.s.scale.set(pl.s.scale.x * h0 / tex['pl-dand-3'].height, pl.s.scale.y * h0 / tex['pl-dand-3'].height); pl.name = 'pl-dand-3'; }
    for (let k = 0; k < 5; k++) {
      const s = new PIX.Sprite(tex.seed); s.anchor.set(0.5, 0.2); s.scale.set((0.2 + Math.random() * 0.14) * R.k / 0.5); s.x = pl.s.x + (Math.random() - 0.5) * 30; s.y = pl.top + 20 + Math.random() * 30; s.tint = tintNow;
      C.addChild(s); loose.push({ s, vx: dir * (120 + Math.random() * 160), vy: -(60 + Math.random() * 90), age: 0, ph: Math.random() * 6 });
    }
  }
  return { build, layout, update, night, blow, wind, rows: ROWS };
};
