/* Glowcap: the 3D night garden (three.js). It only shows what game.js tells it; nothing here decides a result.
 * window.GCScene.create(canvas) -> scene object. Models: assets/3d/<name>.glb (Tripo H3.1, compressed by tools/build-models.mjs). */
(() => {
  'use strict';
  const T = window.THREE;

  // GLB textures without blob: URLs (Stake's CSP forbids blob: images). Same plugin as Topple's TP_gltfNoBlob.
  function noBlob(loader) {
    loader.register(parser => {
      const orig = parser.loadImageSource.bind(parser);
      parser.loadImageSource = function (index, imgLoader) {
        if (this.sourceCache[index] !== undefined) return this.sourceCache[index].then(t => t.clone());
        const def = this.json.images[index];
        if (def.bufferView === undefined || typeof createImageBitmap === 'undefined') return orig(index, imgLoader);
        const p = this.getDependency('bufferView', def.bufferView)
          .then(buf => createImageBitmap(new Blob([buf], { type: def.mimeType }), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
          .then(bmp => { const t = new T.Texture(bmp); t.needsUpdate = true; t.userData.mimeType = def.mimeType; return t; })
          .catch(() => orig(index, imgLoader));
        this.sourceCache[index] = p; return p;
      };
      return { name: 'GC_noBlob' };
    });
    return loader;
  }

  // ---------- look ----------
  const COL = { dew: 0x3ff2d8, bluecap: 0x4aa8ff, violet: 0xc77dff, lantern: 0xa55cff, gold: 0xffc23d, wilted: 0x8a7f8f, poison: 0x9bff2e, moon: 0xcfe3ff, redcap: 0xff5a4a, crystals: 0xffc23d, giant: 0xa55cff, cloud: 0x8fd0ff, coral: 0xff9fb8, earthstar: 0x3fd8c0 };
  const HEIGHT = { dew: 1.35, bluecap: 1.55, violet: 1.75, lantern: 2.4, gold: 2.25, wilted: 1.7, poison: 2.05, moon: 2.55, basket: 2.0, pouch: 1.55, cart: 2.25, bud: .4, redcap: 2.2, cloud: 2.4, coral: 2.5, earthstar: 1.75 };
  const EMIT = { dew: 0.62, bluecap: 0.6, violet: 0.55, lantern: 0.6, gold: 0.7, wilted: 0.04, poison: 0.42, moon: 0.85, basket: 0.07, pouch: 0.08, cart: 0.07, bud: 0.2, redcap: 0.3, crystals: 0.75, giant: 0.5, stump: 0.05, cloud: 0.4, coral: 0.38, earthstar: 0.36 };
  const TINT = { dew: 0x7dfff0, bluecap: 0x7ab8ff, violet: 0xd49bff, lantern: 0xc08bff, gold: 0xffd27a, cloud: 0x9fd8ff };   // glow colour (the texture still gives the pattern)
  const MODEL_OF = {};   // kind -> model, when a kind borrows another's model
  const VAR_COL = { giantteal: 0x3fd8e8, giantamber: 0xffa040 };   // halo colour of a colour variant
  const LOAD_ORDER = ['lantern', 'dew', 'bluecap', 'violet', 'basket', 'bud', 'gold', 'poison', 'wilted', 'moon', 'pouch', 'cart', 'redcap', 'crystals', 'giant', 'stump', 'budteal', 'budblue', 'budamber', 'giantteal', 'giantamber', 'cloud', 'coral', 'earthstar'];
  // pouch / basket / cart. `top`: where a picked mushroom lands, `h`: the top of the whole thing (for the win counter above it)
  const CONTAINER = { nibble: { model: 'pouch', top: 1.0, h: 1.6 }, forage: { model: 'basket', top: 1.05, h: 2.05 }, feast: { model: 'cart', top: 1.15, h: 2.3 } };

  const ease = {
    out: t => 1 - Math.pow(1 - t, 3),
    inOut: t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2,
    back: t => { const c = 1.9; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
    elastic: t => t === 0 || t === 1 ? t : Math.pow(2, -9 * t) * Math.sin((t * 10 - .75) * 2.0944) + 1,
    in: t => t * t * t, lin: t => t
  };

  function canvasTex(size, draw, srgb = true) {
    const c = document.createElement('canvas'); c.width = c.height = size;
    draw(c.getContext('2d'), size);
    const t = new T.CanvasTexture(c); if (srgb) t.colorSpace = T.SRGBColorSpace; return t;
  }
  const glowTex = () => canvasTex(128, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.22, 'rgba(255,255,255,.55)'); r.addColorStop(.55, 'rgba(255,255,255,.12)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
  const dotTex = () => canvasTex(64, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.35, 'rgba(255,255,255,.7)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  });
  function seeded(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
  const shadowTex = () => canvasTex(128, (g, s) => {
    const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    r.addColorStop(0, 'rgba(0,0,0,.85)'); r.addColorStop(.45, 'rgba(0,0,0,.5)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = r; g.fillRect(0, 0, s, s);
  }, false);
  // a clump of grass blades, dark at the root and teal at the tips
  const grassTex = () => canvasTex(256, (g, s) => {
    const R = seeded(21);
    for (let i = 0; i < 26; i++) {
      const x0 = s * (.2 + R() * .6), h = s * (.45 + R() * .5), bend = (R() - .5) * s * .5, w = 3 + R() * 6;
      const gr = g.createLinearGradient(0, s, 0, s - h);
      const tip = R() < .3 ? '110,240,210' : R() < .5 ? '170,120,255' : '120,200,120';
      gr.addColorStop(0, 'rgba(14,30,26,1)'); gr.addColorStop(.6, 'rgba(40,96,74,1)'); gr.addColorStop(1, 'rgba(' + tip + ',1)');
      g.fillStyle = gr; g.beginPath(); g.moveTo(x0 - w, s); g.quadraticCurveTo(x0 + bend * .3, s - h * .5, x0 + bend, s - h); g.quadraticCurveTo(x0 + bend * .3 + w * .3, s - h * .5, x0 + w, s); g.fill();
    }
  });
  // a fern frond: a curved rib with paired leaflets, bottom of the texture = the stalk
  const fernTex = () => canvasTex(512, (g, s) => {
    const N = 22;
    for (let i = 0; i < N; i++) {
      const k = i / N, y = s * (.96 - k * .9), len = s * .34 * Math.sin(Math.PI * (.12 + k * .88)) * (1 - k * .35), w = s * .022 * (1 - k * .5);
      [-1, 1].forEach(sd => {
        const gr = g.createLinearGradient(s / 2, y, s / 2 + sd * len, y - len * .35);
        gr.addColorStop(0, '#1d4a3c'); gr.addColorStop(.7, '#2f7a5e'); gr.addColorStop(1, '#5fd0a8');
        g.fillStyle = gr; g.beginPath(); g.moveTo(s / 2, y + w);
        g.quadraticCurveTo(s / 2 + sd * len * .5, y - len * .05 + w * 2, s / 2 + sd * len, y - len * .32);
        g.quadraticCurveTo(s / 2 + sd * len * .5, y - len * .2 - w * 2, s / 2, y - w); g.fill();
      });
    }
    g.strokeStyle = '#173a2e'; g.lineWidth = s * .012; g.beginPath(); g.moveTo(s / 2, s); g.lineTo(s / 2, s * .04); g.stroke();
  });
  const soilTex = () => {
    const t = canvasTex(1024, (g, s) => {
      const R = seeded(7);
      g.fillStyle = '#24161a'; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 300; i++) {                         // soft earth blotches
        const x = R() * s, y = R() * s, r = 10 + R() * 40;
        g.fillStyle = R() < .5 ? 'rgba(66,44,48,' + (.15 + R() * .25) + ')' : 'rgba(16,10,16,' + (.15 + R() * .25) + ')';
        g.beginPath(); g.ellipse(x, y, r, r * (.5 + R() * .5), R() * 3, 0, 7); g.fill();
      }
      for (let i = 0; i < 520; i++) {                         // cobbles: rounded, lit from the top
        const x = R() * s, y = R() * s, r = 4 + R() * R() * 16, sq = .55 + R() * .4, a = R() * 3;
        const gr = g.createRadialGradient(x - r * .3, y - r * .35, r * .1, x, y, r);
        const v = 36 + R() * 30; gr.addColorStop(0, 'rgb(' + (v + 26) + ',' + (v - 2) + ',' + (v - 4) + ')'); gr.addColorStop(1, 'rgb(' + (v * .45) + ',' + (v * .32) + ',' + (v * .4) + ')');
        g.fillStyle = 'rgba(8,5,10,.6)'; g.beginPath(); g.ellipse(x + 1.5, y + 2, r, r * sq, a, 0, 7); g.fill();
        g.fillStyle = gr; g.beginPath(); g.ellipse(x, y, r, r * sq, a, 0, 7); g.fill();
      }
      for (let i = 0; i < 1400; i++) { const m = R() < .3; g.fillStyle = m ? 'rgba(70,140,90,' + R() * .35 + ')' : 'rgba(150,120,130,' + R() * .18 + ')'; g.fillRect(R() * s, R() * s, 2, 2); }
    });
    t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(7, 7); t.anisotropy = 8; return t;
  };
  const moonTex = () => canvasTex(512, (g, s) => {
    const R = seeded(3), c = s / 2, rad = s * .46;
    const base = g.createRadialGradient(c - rad * .25, c - rad * .3, rad * .1, c, c, rad);
    base.addColorStop(0, '#fffdf4'); base.addColorStop(.6, '#f2ecd8'); base.addColorStop(1, '#d9d2bb');
    g.fillStyle = base; g.beginPath(); g.arc(c, c, rad, 0, 7); g.fill();
    g.save(); g.beginPath(); g.arc(c, c, rad, 0, 7); g.clip();
    for (let i = 0; i < 34; i++) {
      const a = R() * 7, d = Math.sqrt(R()) * rad * .92, x = c + Math.cos(a) * d, y = c + Math.sin(a) * d, r = 6 + R() * R() * 46;
      const cr = g.createRadialGradient(x + r * .2, y + r * .2, r * .2, x, y, r);
      cr.addColorStop(0, 'rgba(150,140,118,.28)'); cr.addColorStop(.8, 'rgba(170,160,135,.18)'); cr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = cr; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    }
    g.restore();
  });

  function create(canvas) {
    const mobile = matchMedia('(pointer:coarse)').matches;
    const iOS = /iP(hone|ad|od)/.test(navigator.userAgent);
    const R = new T.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
    R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.0; R.outputColorSpace = T.SRGBColorSpace;
    const dprMax = iOS ? 1.5 : mobile ? 2 : 2;
    const scene = new T.Scene();
    scene.background = new T.Color(0x0d0b22);
    scene.fog = new T.FogExp2(0x231d4a, 0.017);
    const pm = new T.PMREMGenerator(R);
    scene.environment = pm.fromScene(new T.RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.26;
    const cam = new T.PerspectiveCamera(36, 16 / 9, 0.1, 200);

    const hemi = new T.HemisphereLight(0x5a78e8, 0x3a2014, 0.5); scene.add(hemi);
    const moonLight = new T.DirectionalLight(0xcfe3ff, 1.1); moonLight.position.set(-3, 9, -7); scene.add(moonLight);
    const fill = new T.DirectionalLight(0x9a7dff, 0.45); fill.position.set(2, 5, 10); scene.add(fill);
    const rim = new T.DirectionalLight(0xffc670, 0); rim.position.set(0, 7, -8); scene.add(rim); scene.add(rim.target);
    const pool = []; for (let i = 0; i < 6; i++) { const L = new T.PointLight(0xffffff, 0, 4.2, 1.6); L.userData.busy = 0; scene.add(L); pool.push(L); }
    const takeLight = (color) => { const L = pool.reduce((a, b) => a.userData.busy <= b.userData.busy ? a : b); L.userData.busy = performance.now(); L.color.setHex(color); return L; };

    // composer
    const comp = new T.EffectComposer(R);
    comp.addPass(new T.RenderPass(scene, cam));
    const bloom = new T.UnrealBloomPass(new T.Vector2(512, 512), 0.78, 0.5, 0.78);
    comp.addPass(bloom); comp.addPass(new T.OutputPass());

    // backdrop (painted far garden), moon and sky
    const GLOW = glowTex(), DOT = dotTex();
    const back = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ color: 0xffffff, fog: false, depthWrite: false }));
    back.renderOrder = -10; scene.add(cam); cam.add(back);
    new T.TextureLoader().load('assets/backdrop.webp', t => { t.colorSpace = T.SRGBColorSpace; back.material.map = t; back.material.needsUpdate = true; fitBack(); });
    const moon = new T.Group();
    const moonDisc = new T.Sprite(new T.SpriteMaterial({ map: moonTex(), fog: false, depthWrite: false, color: 0xffffff }));
    const moonHalo = new T.Sprite(new T.SpriteMaterial({ map: GLOW, fog: false, depthWrite: false, color: 0xbfd4ff, blending: T.AdditiveBlending, opacity: .8 }));
    moonHalo.scale.setScalar(2.4); moon.add(moonHalo, moonDisc); moon.renderOrder = -9; moonDisc.renderOrder = -8; moonHalo.renderOrder = -9;
    cam.add(moon);

    // ground
    const groundFade = canvasTex(256, (g, s) => { const r = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2); r.addColorStop(0, '#fff'); r.addColorStop(.62, '#fff'); r.addColorStop(1, '#000'); g.fillStyle = r; g.fillRect(0, 0, s, s); }, false);
    const ground = new T.Mesh(new T.CircleGeometry(38, 72), new T.MeshStandardMaterial({ map: soilTex(), alphaMap: groundFade, transparent: true, depthWrite: true, color: 0xffd2b8, roughness: 0.95, metalness: 0 }));
    ground.rotation.x = -Math.PI / 2; scene.add(ground);
    new T.TextureLoader().load('assets/ground.webp', t => { t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(9, 9); t.anisotropy = 8; ground.material.map = t; ground.material.color.setHex(0xb8a8b8); ground.material.needsUpdate = true; });
    const clearing = new T.Mesh(new T.CircleGeometry(9, 48), new T.MeshBasicMaterial({ map: GLOW, color: 0x3a6a8a, transparent: true, opacity: .35, depthWrite: false, blending: T.AdditiveBlending }));
    clearing.rotation.x = -Math.PI / 2; clearing.position.set(0, .01, .8); clearing.scale.set(1.25, 1, 1); scene.add(clearing);

    // contact shadows: every mushroom, bud and the basket sits on the soil
    const SHADOW = shadowTex(), shadowGeo = new T.PlaneGeometry(1, 1);
    function addShadow(o, r, op = .75) {
      const m = new T.Mesh(shadowGeo, new T.MeshBasicMaterial({ map: SHADOW, transparent: true, opacity: op, depthWrite: false }));
      m.rotation.x = -Math.PI / 2; m.position.y = .012; m.scale.set(r * 2, r * 2, 1); m.renderOrder = 1; o.add(m); return m;
    }
    // grass around the clearing and between the beds (instanced, two crossed cards per clump)
    const grassGeo = (() => { const a = new T.PlaneGeometry(1, 1).translate(0, .5, 0), b = a.clone().rotateY(Math.PI / 2); const g = new T.BufferGeometry();
      const pos = [...a.attributes.position.array, ...b.attributes.position.array], uv = [...a.attributes.uv.array, ...b.attributes.uv.array], nor = [...a.attributes.normal.array, ...b.attributes.normal.array];
      const idx = [...a.index.array, ...b.index.array.map(i => i + 4)];
      g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx); return g; })();
    const grassMat = new T.MeshStandardMaterial({ map: grassTex(), alphaTest: .45, side: T.DoubleSide, roughness: .8, emissive: 0x1a6a58, emissiveIntensity: .25 });
    const GR = seeded(31), GN = 520, grass = new T.InstancedMesh(grassGeo, grassMat, GN), gm = new T.Matrix4(), gq = new T.Quaternion(), gs = new T.Vector3(), gp = new T.Vector3();
    for (let i = 0; i < GN; i++) {
      let x, z, k = 0;
      do { const a = GR() * Math.PI * 2, r = 6 + Math.pow(GR(), .7) * 20; x = Math.cos(a) * r * 1.15; z = Math.sin(a) * r * .8; k++; }
      while (k < 30 && Math.abs(x) < 10.5 && z > -6.2 && z < 6.4);
      const h = .35 + GR() * .55; gp.set(x, 0, z); gq.setFromAxisAngle(new T.Vector3(0, 1, 0), GR() * 6); gs.set(h * (.9 + GR() * .5), h, h);
      grass.setMatrixAt(i, gm.compose(gp, gq, gs));
    }
    scene.add(grass);
    // ferns framing the clearing
    const fernMat = new T.MeshStandardMaterial({ map: fernTex(), alphaTest: .4, side: T.DoubleSide, roughness: .7, emissive: 0x0e3a2e, emissiveIntensity: .35 });
    const fernGeo = (() => { const g = new T.PlaneGeometry(1, 1, 1, 8).translate(0, .5, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setZ(i, y * y * .9); p.setY(i, y * (1 - y * .25)); } g.computeVertexNormals(); return g; })();
    const ferns = new T.Group(); scene.add(ferns);
    [[-10.5, -4.5, 3.4], [-12, 1, 4.2], [-10.8, 5.2, 3.6], [10.6, -4.8, 3.5], [12.2, .5, 4.4], [10.9, 5.6, 3.8], [-5.5, -7.4, 3], [5.8, -7.6, 3.2], [0, -8.6, 2.6], [-7.6, 8.8, 4.6], [7.8, 9, 4.8]].forEach(([x, z, h], j) => {
      const c = new T.Group(); c.position.set(x, 0, z);
      for (let n = 0; n < 7; n++) { const pv = new T.Group(), m = new T.Mesh(fernGeo, fernMat); m.scale.set(h * .62, h * (.8 + (n % 3) * .12), h); m.rotation.x = .55 + (n % 2) * .25; pv.rotation.y = n / 7 * Math.PI * 2 + j; pv.add(m); c.add(pv); }
      ferns.add(c);
    });

    // painted plants (ferns, leafy clumps, glow-grass, a flowering bush) standing among the grass round the clearing
    const plants = new T.Group(); scene.add(plants);
    [0, 1, 2, 3, 4, 5].forEach(n => new T.TextureLoader().load('assets/plants/p' + n + '.webp', t => {
      t.colorSpace = T.SRGBColorSpace;
      const ar = t.image.width / t.image.height, PR = seeded(50 + n);
      for (let k = 0; k < 6; k++) {
        let x, z, j = 0;
        do { const a = PR() * Math.PI * 2, r = 9 + PR() * 9; x = Math.cos(a) * r * 1.2; z = Math.sin(a) * r * .75; j++; } while (j < 40 && ((Math.abs(x) < 10.5 && z > -7 && z < 7.6) || (Math.abs(x) < 8 && z > 3)));
        const sp = new T.Sprite(new T.SpriteMaterial({ map: t, color: 0xb8c0d8, transparent: true, alphaTest: .2, depthWrite: true }));
        const h = (n < 2 ? 1.7 : n === 3 ? 1.5 : 1.1) * (.8 + PR() * .5);
        sp.center.set(.5, .04); sp.scale.set(h * ar, h, 1); sp.position.set(x, 0, z); plants.add(sp);
      }
    }));

    // fireflies and drifting spores (5.3: nothing stands still)
    const FF = 140, ffGeo = new T.BufferGeometry(), ffPos = new Float32Array(FF * 3), ffCol = new Float32Array(FF * 3), ffSeed = new Float32Array(FF * 4);
    const ffColors = [new T.Color(0xffe08a), new T.Color(0x3ff2d8), new T.Color(0xc79bff)];
    for (let i = 0; i < FF; i++) {
      ffSeed.set([(Math.random() - .5) * 22, .3 + Math.random() * 4.5, -9 + Math.random() * 15, Math.random() * 100], i * 4);
      const c = ffColors[i % 3]; ffCol.set([c.r, c.g, c.b], i * 3);
    }
    ffGeo.setAttribute('position', new T.BufferAttribute(ffPos, 3)); ffGeo.setAttribute('color', new T.BufferAttribute(ffCol, 3));
    const ffMat = new T.PointsMaterial({ size: .13, map: DOT, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: .9 });
    scene.add(new T.Points(ffGeo, ffMat));

    // poison spore cloud and sparkle bursts: one pooled particle system
    const PN = 260, pGeo = new T.BufferGeometry(), pPos = new Float32Array(PN * 3), pCol = new Float32Array(PN * 3), pVel = new Float32Array(PN * 3), pLife = new Float32Array(PN * 2);
    pGeo.setAttribute('position', new T.BufferAttribute(pPos, 3)); pGeo.setAttribute('color', new T.BufferAttribute(pCol, 3));
    const pMat = new T.PointsMaterial({ size: .22, map: DOT, vertexColors: true, transparent: true, depthWrite: false, blending: T.AdditiveBlending });
    const pts = new T.Points(pGeo, pMat); pts.frustumCulled = false; scene.add(pts);
    for (let i = 0; i < PN; i++) pPos[i * 3 + 1] = -50;
    let pNext = 0;
    function burst(at, color, n, speed, up, life, size) {
      const c = new T.Color(color);
      for (let k = 0; k < n; k++) {
        const i = pNext; pNext = (pNext + 1) % PN;
        const a = Math.random() * Math.PI * 2, s = speed * (.35 + Math.random() * .65), e = Math.random() * .9;
        pPos.set([at.x, at.y, at.z], i * 3);
        pVel.set([Math.cos(a) * s * Math.cos(e), up * (.4 + Math.random()) + Math.sin(e) * s * .5, Math.sin(a) * s * Math.cos(e)], i * 3);
        pLife[i * 2] = 0; pLife[i * 2 + 1] = life * (.6 + Math.random() * .6);
        pCol.set([c.r, c.g, c.b], i * 3);
      }
      pMat.size = size || .22;
    }

    // ---------- tweens ----------
    let speed = 1;                     // 1 normal, <1 turbo (durations shrink)
    const tweens = [];
    function tw(ms, fn, e = ease.out) {
      return new Promise(res => tweens.push({ t0: performance.now(), dur: Math.max(1, ms * speed), fn, e, res }));
    }
    const wait = ms => tw(ms, () => {});

    // ---------- models ----------
    const tmpl = {};
    const loader = noBlob(new T.GLTFLoader()); loader.setMeshoptDecoder(T.MeshoptDecoder);
    let curMode = 'forage';
    const contModels = {};
    function addContainer(n) { if (contModels[n] || !tmpl[n]) return; const o = spawn(n); if (n === 'basket') addShadow(o, 1.35, .8); contModels[n] = o; o.visible = (CONTAINER[curMode] || CONTAINER.forage).model === n; basketG.add(o); }
    function prep(name, g) {
      const m = g.scene, box = new T.Box3().setFromObject(m), size = box.getSize(new T.Vector3()), c = box.getCenter(new T.Vector3());
      const root = new T.Group(); m.position.set(-c.x, -box.min.y, -c.z); root.add(m);
      root.userData.h = size.y;
      m.traverse(o => { if (o.isMesh) { o.material.emissive = new T.Color(0xffffff); o.material.emissiveMap = o.material.map; o.material.emissiveIntensity = EMIT[name] || .3; o.material.envMapIntensity = .8; } });
      tmpl[name] = root;
    }
    function load(onProgress) {
      let done = 0;
      return Promise.all(LOAD_ORDER.map(n => fetch('assets/3d/' + n + '.glb').then(r => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); })
        .then(buf => new Promise((res, rej) => loader.parse(buf, '', g => { prep(n, g); if (n === 'basket' || n === 'pouch' || n === 'cart') addContainer(n); if (n.startsWith('bud')) budModels(n); done++; decorate(); if (onProgress) onProgress(done / LOAD_ORDER.length, n); res(); }, rej)))));
    }
    // Living mushrooms (Lidor: "אנימציות"). The mesh itself bends from its foot and breathes in the
    // vertex shader (the foot stays planted, the cap leads, the stem follows: one soft body, no parts turning).
    // No light effects in code (Lidor 2026-12-09): a shine, if wanted, comes painted from Higgsfield.
    const STILL = { basket: 1, pouch: 1, cart: 1, stump: 1 };
    const wobbly = new Set();
    let tNow = 0;
    function living(holder, kind) {
      const w = { bend: { value: new T.Vector2() }, breath: { value: 0 }, amp: kind === 'giant' ? .018 : kind === 'crystals' ? 0 : kind === 'bud' ? .05 : .045,
        br: kind === 'crystals' ? 0 : kind === 'giant' ? .012 : .022, ph: Math.random() * 6.28 };
      holder.traverse(x => {
        if (!x.isMesh) return;
        if (!x.geometry.boundingBox) x.geometry.computeBoundingBox();
        const bb = x.geometry.boundingBox;
        const u = { uBend: w.bend, uBreath: w.breath, uYR: { value: new T.Vector2(bb.min.y, Math.max(1e-4, bb.max.y - bb.min.y)) }, uC: { value: new T.Vector2((bb.min.x + bb.max.x) / 2, (bb.min.z + bb.max.z) / 2) } };
        x.material.onBeforeCompile = sh => {
          Object.assign(sh.uniforms, u);
          sh.vertexShader = 'uniform vec2 uBend; uniform float uBreath; uniform vec2 uYR; uniform vec2 uC;\n' + sh.vertexShader.replace('#include <begin_vertex>',
            '#include <begin_vertex>\n float hN = clamp((transformed.y - uYR.x) / uYR.y, 0.0, 1.0);\n' +
            ' transformed.y = uYR.x + (transformed.y - uYR.x) * (1.0 + uBreath * (0.3 + 0.7 * hN));\n' +
            ' transformed.xz = uC + (transformed.xz - uC) * (1.0 - uBreath * 0.5 * hN);\n' +
            ' transformed.xz += uBend * hN * hN * uYR.y;');
        };
      });
      holder.userData.wob = w; wobbly.add(holder);
    }
    function wobble(dt) {
      const gust = 1 + .45 * Math.sin(tNow * .37) + .25 * Math.sin(tNow * .91 + 1);
      wobbly.forEach(o => {
        if (!o.parent) { if (o.userData.seen) wobbly.delete(o); return; }
        o.userData.seen = true;
        const w = o.userData.wob, p = w.ph, a = w.amp * gust;
        w.bend.value.set(Math.sin(tNow * 1.3 + p) * a + Math.sin(tNow * 2.9 + p * 1.7) * a * .25, Math.sin(tNow * 1.05 + p * .6) * a * .55);
        w.breath.value = Math.sin(tNow * 2.1 + p) * w.br;
      });
    }
    // A fresh copy of a model, `h` world units tall, its materials its own (so one can wilt or rot without the others).
    function spawn(kind, h, model) {
      const src = tmpl[model || MODEL_OF[kind] || kind], o = src.clone(true);
      o.traverse(x => { if (x.isMesh) { x.material = x.material.clone(); if (kind === 'moon') { x.material.color.setHex(0xe8f0ff); x.material.emissive.setHex(0xcfe3ff); } else if (TINT[kind]) { x.material.emissive.setHex(TINT[kind]); x.material.color.multiplyScalar(.72); } x.material.emissiveIntensity = EMIT[kind] * (TINT[kind] ? 1.5 : 1); } });
      const holder = new T.Group(); const hh = h || HEIGHT[kind]; o.scale.setScalar(hh / src.userData.h); holder.add(o);
      if (kind !== 'basket' && kind !== 'bud') holder.userData.shadow = addShadow(holder, hh * .42, .7);
      holder.userData.inner = o; holder.userData.kind = kind;
      if (!STILL[kind]) living(holder, kind);
      return holder;
    }
    const mats = o => { const a = []; o.traverse(x => { if (x.isMesh) a.push(x.material); }); return a; };

    // ---------- garden: 15 sprouts ----------
    const garden = new T.Group(); scene.add(garden);
    const soilMat = new T.MeshStandardMaterial({ color: 0x3a2a30, roughness: 1 });
    const stoneMat = new T.MeshStandardMaterial({ color: 0x5a4c5e, roughness: .8 });
    const stemMat = new T.MeshStandardMaterial({ color: 0x9a8fa8, roughness: .55 });
    const V = (x, y) => new T.Vector2(x, y);
    const capGeo = new T.LatheGeometry([V(0, 0), V(.13, .005), V(.2, .045), V(.215, .1), V(.195, .16), V(.14, .215), V(.07, .243), V(0, .25)], 28);
    const stemGeo = new T.LatheGeometry([V(0, 0), V(.095, 0), V(.088, .04), V(.07, .11), V(.064, .16), V(0, .16)], 16);
    const moundGeo = new T.SphereGeometry(.42, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), pebbleGeo = new T.DodecahedronGeometry(.07, 0);
    function makeBud(capMat, sc) { const b = new T.Group(); b.userData.proc = true; const st = new T.Mesh(stemGeo, stemMat), cp = new T.Mesh(capGeo, capMat); cp.position.y = .12; b.add(st, cp); b.scale.setScalar(sc); return b; }
    const spots = [];
    for (let i = 0; i < 15; i++) {
      const g = new T.Group();
      const mound = new T.Mesh(moundGeo, soilMat); mound.scale.set(1.5, .22, 1.3);
      const sprout = new T.Group();
      const capMat = new T.MeshStandardMaterial({ color: 0x4e3a58, roughness: .28, emissive: 0x2fd8c0, emissiveIntensity: .05 });
      const bud = { mats: [capMat] };
      sprout.add(makeBud(capMat, 1));
      if (i % 3 !== 1) { const b2 = makeBud(capMat, .68); b2.position.set(.2, 0, .08); b2.rotation.z = -.22; sprout.add(b2); }
      sprout.rotation.y = Math.random() * 6;
      for (let k = 0; k < 4; k++) { const p = new T.Mesh(pebbleGeo, stoneMat); const a = k * 1.7 + i; p.position.set(Math.cos(a) * .55, .02, Math.sin(a) * .45); p.scale.set(1 + (k % 2) * .6, .55, 1); p.rotation.y = a; g.add(p); }
      addShadow(sprout, .38, .6);
      const halo = new T.Sprite(new T.SpriteMaterial({ map: GLOW, color: 0x3ff2d8, transparent: true, opacity: .25, depthWrite: false, blending: T.AdditiveBlending }));
      halo.scale.setScalar(.7); halo.position.y = .55;
      const patch = new T.Mesh(new T.CircleGeometry(1.2, 32), new T.MeshBasicMaterial({ map: GLOW, color: 0x3ff2d8, transparent: true, opacity: 0, depthWrite: false, blending: T.AdditiveBlending }));
      patch.rotation.x = -Math.PI / 2; patch.position.y = .16; patch.renderOrder = 2;
      g.add(patch, mound, sprout, halo); garden.add(g);
      sprout.scale.setScalar(2.1);
      spots.push({ g, sprout, bud, halo, patch, phase: Math.random() * 6.28, lit: 0, hover: 0, picked: false, item: null, level: 0 });
    }
    const BUD_OF = ['budteal', 'bud', 'budamber', 'budblue', 'budteal', 'budblue', 'budamber', 'bud', 'budteal', 'budblue', 'bud', 'budteal', 'budamber', 'budblue', 'budteal'];
    function budModels(n) {
      spots.forEach((s, i) => {
        const want = BUD_OF[i];
        if (s.bud.model === want || (n !== want && s.bud.model) || !tmpl[n]) return;
        s.sprout.children.filter(c => c.userData.proc || c.userData.budModel).forEach(c => s.sprout.remove(c));
        const b = spawn('bud', .48 * (.9 + (i * 37 % 11) / 11 * .25), n); b.rotation.y = i * 2.3; b.userData.budModel = 1;
        s.bud.mats = mats(b); s.bud.model = n; s.sprout.add(b);
      });
    }
    let portrait = false;
    function placeSpots() {
      const Rn = seeded(11);
      for (let i = 0; i < 15; i++) {
        let x, z;
        if (portrait) { const r = Math.floor(i / 3), c = i % 3; x = (c - 1) * 2.45 + (r % 2 ? .4 : -.4); z = (r - 2) * 2.05 - .8; }
        else { const r = Math.floor(i / 5), c = i % 5; x = (c - 2) * 2.2 + (r === 1 ? .55 : -.2); z = (r - 1) * 2.45 - .6; }
        spots[i].g.position.set(x + (Rn() - .5) * .35, 0, z + (Rn() - .5) * .3);
      }
    }

    // ---------- basket ----------
    const basketG = new T.Group(); scene.add(basketG);
    let basketScale = 1, rotten = 0, basketItems = [], cont = CONTAINER.forage, contShown = 'basket';
    function showContainer(mode) { cont = CONTAINER[mode] || CONTAINER.forage; contShown = cont.model; for (const k in contModels) contModels[k].visible = k === cont.model; }
    // Changing the container: the old one ducks into the soil, the new one springs up in its place.
    function setContainer(mode, instant) {
      const next = (CONTAINER[mode] || CONTAINER.forage).model;
      if (instant) { showContainer(mode); basketG.scale.setScalar(1); return; }
      const swap = next !== contShown && basketG.scale.x > .05;
      const grow = () => { const from = swap ? 0 : basketG.scale.x; showContainer(mode); return tw(440, k => { const v = Math.max(.001, from + (1 - from) * k); basketG.scale.set(v, v * (1 - .12 * Math.sin(k * Math.PI)), v); }, ease.back); };
      if (swap) { burst(basketG.position.clone().add(new T.Vector3(0, .3, 0)), 0x6a4632, 14, 1.4, 1, .6, .12); tw(170, k => { const v = Math.max(.001, 1 - k); basketG.scale.set(v, v * (1 + .2 * k), v); }, ease.in).then(grow); }
      else grow();
    }
    // the container sits at the front left, turned toward the garden (Lidor: "לצד שמאל, שלא יהיה ממש באמצע")
    function placeBasket() { if (portrait) basketG.position.set(-1.9, 0, 6.0); else basketG.position.set(-4.1, 0, 6.6); basketG.rotation.y = portrait ? .15 : .4; }

    // ---------- decoration: small glowing mushrooms around the clearing (not part of the round) ----------
    const deco = new T.Group(); scene.add(deco);
    const DECO = [['bluecap', -9.2, -3.2, 1.7], ['dew', -8.1, -2.4, 1.0], ['gold', -9.9, -1.4, 1.1], ['dew', -7.6, 3.2, .9], ['violet', -8.8, 2.6, 1.5],
      ['dew', 9.4, -3.4, 1.6], ['bluecap', 8.3, -2.6, .95], ['violet', 10.1, -1.8, 1.9], ['bluecap', -4.2, -5.6, 1.0], ['gold', -3.0, -6.0, .75],
      ['dew', 3.6, -5.8, 1.2], ['bluecap', 4.6, -5.3, .85], ['dew', 0.6, -6.4, .9], ['lantern', -12.5, -6.5, 3.6], ['bluecap', 12.8, -6.8, 3.0],
      ['dew', -8.6, 6.8, 2.1], ['bluecap', -7.3, 7.6, 1.5], ['gold', -9.8, 7.9, 1.0], ['bluecap', 9.4, 7.2, 1.8], ['dew', 8.3, 8.0, 1.05], ['violet', 10.6, 6.4, 1.4],
      ['giant', -15.5, -10.5, 7.5], ['giant', 16, -11, 6.2, 'giantteal'], ['giant', 7.5, -14, 5.4, 'giantamber'], ['giant', -7.5, -14.5, 4.8, 'giantteal'], ['stump', -11.8, 3.8, 1.9], ['stump', 12.4, -.8, 1.7], ['crystals', -10.6, -1.0, 1.3], ['crystals', 10.4, 4.4, 1.1], ['crystals', 6.6, -7.4, 1.2],
      // the back row: clusters of every colour along the edge of the forest
      ['dew', -11, -9.5, 2.4], ['bluecap', -9.6, -10.4, 3.0], ['gold', -8.2, -9.2, 1.6], ['dew', -6.4, -10.8, 2.0], ['bluecap', -4.8, -11.6, 3.4], ['dew', -3.2, -10.2, 1.5],
      ['gold', -1.2, -11.4, 2.2], ['dew', .8, -12.2, 2.8], ['bluecap', 2.6, -10.6, 1.8], ['dew', 4.4, -11.8, 3.2], ['crystals', 5.8, -10.0, 1.4], ['bluecap', 7.4, -11.0, 2.6],
      ['dew', 9.0, -9.8, 1.9], ['gold', 10.4, -10.8, 1.7], ['bluecap', 12.0, -9.6, 2.2], ['violet', -13.4, -8.6, 2.2], ['violet', 13.8, -8.2, 2.0]];
    function decorate() {
      DECO.forEach((d, i) => {
        const model = d[4] || d[0];
        if (d.done || !tmpl[model]) return; d.done = true;
        const o = spawn(d[0], d[3] * .9, model); o.position.set(d[1], 0, d[2]); o.rotation.y = i * 1.3;
        o.traverse(x => { if (x.isMesh) x.material.emissiveIntensity *= .8; });
        if (COL[d[0]]) { const halo = new T.Sprite(new T.SpriteMaterial({ map: GLOW, color: VAR_COL[model] || COL[d[0]], transparent: true, opacity: d[0] === 'giant' ? .2 : .32, depthWrite: false, blending: T.AdditiveBlending }));
        halo.scale.setScalar(Math.min(5, d[3] * 2.2)); halo.position.y = d[3] * .75; o.add(halo); }
        o.userData.phase = i; deco.add(o);
      });
    }

    // ---------- intro garden ----------
    const intro = new T.Group(); scene.add(intro);
    let introBig = null, introSmall = [], introSprout = null, introOn = true;

    // ---------- layout / camera ----------
    let W = 1, H = 1, barFrac = 0, topFrac = 0;
    const pose = { pos: new T.Vector3(0, 6, 12), look: new T.Vector3(0, .4, 0) };
    const camGame = { pos: new T.Vector3(), look: new T.Vector3() }, camIntro = { pos: new T.Vector3(), look: new T.Vector3() };
    let camBlend = 0;                                // 0 = intro pose, 1 = game pose
    const push = { to: new T.Vector3(), k: 0 };       // camera push toward a sprout (anticipation)
    let shakeT = 0, shakeAmp = 0;
    function fitBack() {
      const d = 70, hh = 2 * Math.tan(cam.fov * Math.PI / 360) * d;
      const img = back.material.map && back.material.map.image, ar = img ? img.width / img.height : 16 / 9;
      const sw = Math.max(hh * cam.aspect, hh * ar) * 1.06;
      back.scale.set(sw, sw / ar, 1);
      back.position.set(0, (sw / ar - hh) * (portrait ? .1 : .32) + hh * (portrait ? .02 : .06), -d);
    }
    function fitGame() {
      // The camera looks at the garden (and the basket) from above-front, as close as it can while all of it stays
      // between the side controls, the top bar and the bet bar; then it re-aims so the garden sits centred in that window.
      const elev = portrait ? .62 : .36;
      const pts = [];
      spots.forEach(s => { pts.push(s.g.position.clone().add(new T.Vector3(0, 1.4, 0)), s.g.position.clone().add(new T.Vector3(0, 0, .6))); });
      const bp = basketG.position; pts.push(bp.clone().add(new T.Vector3(0, 2.4, 0)), bp.clone().add(new T.Vector3(1.1, 0, 1.1)), bp.clone().add(new T.Vector3(-1.1, 0, 1.1)));
      const box = new T.Box3().setFromPoints(pts), ctr = box.getCenter(new T.Vector3()); ctr.y = .3;
      const dir = new T.Vector3(0, Math.sin(elev), Math.cos(elev));
      const yLo = -1 + 2 * barFrac + .02, yHi = portrait ? 1 - 2 * topFrac - .03 : .42, xLim = portrait ? .94 : .74, yMid = (yLo + yHi) / 2;
      const look = ctr.clone();
      let dist = 20;
      for (let pass = 0; pass < 6; pass++) {
        let lo = 3, hi = 80;
        for (let it = 0; it < 22; it++) {
          const d = (lo + hi) / 2; cam.position.copy(look).addScaledVector(dir, d); cam.lookAt(look); cam.updateMatrixWorld();
          let y0 = 9, y1 = -9, okX = true;
          pts.forEach(p => { const v = p.clone().project(cam); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); if (Math.abs(v.x) > xLim) okX = false; });
          const ok = okX && (y1 - y0) < (yHi - yLo);
          if (ok) hi = d; else lo = d;
        }
        dist = hi;
        cam.position.copy(look).addScaledVector(dir, dist); cam.lookAt(look); cam.updateMatrixWorld();
        let y0 = 9, y1 = -9; pts.forEach(p => { const v = p.clone().project(cam); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); });
        const off = (y0 + y1) / 2 - yMid;                         // NDC: positive = garden too high, aim higher to push it down
        look.y += off * dist * Math.tan(cam.fov * Math.PI / 360) * .95;
      }
      camGame.pos.copy(look).addScaledVector(dir, dist); camGame.look.copy(look);
    }
    function fitIntro() {
      camIntro.pos.set(0, portrait ? 2.2 : 1.8, portrait ? 18 : 13);
      camIntro.look.set(0, portrait ? 3.6 : 3.05, 0);
    }
    function layout(w, h, bar, top) {
      W = w; H = h; barFrac = (bar || 0) / h; topFrac = (top || 0) / h;
      portrait = w / h < .9;
      R.setPixelRatio(Math.min(dprMax, devicePixelRatio || 1));
      R.setSize(w, h, false); comp.setSize(w, h);
      bloom.resolution.set(w * (mobile ? .5 : .75), h * (mobile ? .5 : .75));
      cam.aspect = w / h; cam.fov = portrait ? 46 : 36; cam.updateProjectionMatrix();
      placeSpots(); placeBasket(); fitGame(); fitIntro(); fitBack();
      if (introBig) introBig.position.set(0, 0, portrait ? 2.2 : 3.2);
    }

    // ---------- sky moon path ----------
    const moonState = { k: 0, full: 0 };      // k: 0..1 along the rising arc, full: 0 small and far, 1 the big bonus moon
    // The moon lives in screen space (it rides with the camera, in front of the painted backdrop):
    // in the intro it climbs an arc to stand behind the mushroom (the loading bar); in the game it hangs small, top left;
    // in the bonus it is full, big and centred.
    function placeMoon() {
      const k = moonState.k, f = moonState.full, d = 60, hh = Math.tan(cam.fov * Math.PI / 360) * d, hw = hh * cam.aspect;
      const a = Math.PI * (1 - k * .5);
      const ix = Math.cos(a) * (portrait ? .85 : 1.0), iy = (portrait ? .12 : .0) - (1 - Math.sin(a)) * .6;
      const gx = -.6 * (1 - f), gy = portrait ? .62 - .05 * f : .8 - .1 * f;
      const x = ix + (gx - ix) * camBlend, y = iy + (gy - iy) * camBlend;
      const sIntro = portrait ? Math.min(.3, .7 * cam.aspect) : .42, sGame = (portrait ? .1 : .15) + (portrait ? .12 : .15) * f;
      const frac = sIntro + (sGame - sIntro) * camBlend, sz = frac * 2 * hh;
      moon.position.set(x * hw, y * hh, -d);
      moonDisc.scale.setScalar(sz); moonHalo.scale.setScalar(sz * (2.1 + f * .6));
      moonHalo.material.opacity = (.5 + f * .4) * (.45 + .55 * camBlend);
      moonDisc.material.color.setScalar(.84 + .16 * camBlend);
    }

    // ---------- frame loop ----------
    let last = performance.now(), running = true, t = 0;
    const tmpV = new T.Vector3();
    function frame(now) {
      if (!running) return;
      requestAnimationFrame(frame);
      const dt = Math.min(.05, (now - last) / 1000); last = now; t += dt; tNow = t;
      wobble(dt);
      for (let i = tweens.length - 1; i >= 0; i--) {
        const w = tweens[i], k = Math.min(1, (now - w.t0) / w.dur);
        w.fn(w.e(k), k);
        if (k >= 1) { tweens.splice(i, 1); w.res(); }
      }
      // fireflies
      for (let i = 0; i < FF; i++) {
        const s = i * 4, ph = ffSeed[s + 3];
        ffPos[i * 3] = ffSeed[s] + Math.sin(t * .23 + ph) * 1.2;
        ffPos[i * 3 + 1] = ffSeed[s + 1] + Math.sin(t * .51 + ph * 1.7) * .35;
        ffPos[i * 3 + 2] = ffSeed[s + 2] + Math.cos(t * .19 + ph) * 1.0;
        ffCol[i * 3] = ffCol[i * 3]; // colour stays
      }
      ffGeo.attributes.position.needsUpdate = true;
      ffMat.opacity = .65 + Math.sin(t * 2.1) * .2;
      // particles
      for (let i = 0; i < PN; i++) {
        if (pLife[i * 2 + 1] <= 0) continue;
        pLife[i * 2] += dt;
        const life = pLife[i * 2] / pLife[i * 2 + 1];
        if (life >= 1) { pLife[i * 2 + 1] = 0; pPos[i * 3 + 1] = -50; continue; }
        pVel[i * 3] *= .96; pVel[i * 3 + 1] = pVel[i * 3 + 1] * .96 + .25 * dt; pVel[i * 3 + 2] *= .96;
        pPos[i * 3] += pVel[i * 3] * dt; pPos[i * 3 + 1] += pVel[i * 3 + 1] * dt; pPos[i * 3 + 2] += pVel[i * 3 + 2] * dt;
      }
      pGeo.attributes.position.needsUpdate = true;
      // sprouts breathe, grown mushrooms sway
      spots.forEach(s => {
        s.hover += ((s.hoverT || 0) - s.hover) * Math.min(1, dt * 12);
        const lit = Math.max(s.lit, s.hover * .45);
        { const e = .14 + Math.sin(t * 1.6 + s.phase) * .06 + lit * 1.5; s.bud.mats.forEach(m => { m.emissiveIntensity = e; }); }
        s.halo.material.opacity = .05 + Math.sin(t * 1.6 + s.phase) * .03 + lit * .7;
        s.halo.scale.setScalar(.6 + lit * 1.6);
        if (!s.picked) s.sprout.scale.setScalar(2.1 * (1 + s.hover * .08));
        if (s.level > 0) s.patch.material.opacity = .85 + Math.sin(t * 2 + s.phase) * .12;
      });
      basketItems.forEach((o, i) => { o.position.y = o.userData.y + Math.sin(t * 2 + i) * .012; });
      if (introBig) { introBig.rotation.y = Math.sin(t * .4) * .12;  }
      placeMoon();
      bloom.strength = .46 + .32 * camBlend; R.toneMappingExposure = .84 + .16 * camBlend;
      // camera: blend between intro and game, plus anticipation push, idle drift and shake
      tmpV.lerpVectors(camIntro.pos, camGame.pos, camBlend);
      const look = new T.Vector3().lerpVectors(camIntro.look, camGame.look, camBlend);
      if (push.k > 0) { tmpV.lerp(push.to, push.k * .18); look.lerp(push.to, push.k * .22); }
      tmpV.x += Math.sin(t * .17) * .12; tmpV.y += Math.sin(t * .23) * .06;
      if (shakeT > 0) { shakeT -= dt; const a = shakeAmp * Math.max(0, shakeT) * 4; tmpV.x += (Math.random() - .5) * a; tmpV.y += (Math.random() - .5) * a; }
      cam.position.copy(tmpV); cam.lookAt(look);
      pool.forEach(L => { if (L.userData.busy === 0 && L.intensity > 0) L.intensity = Math.max(0, L.intensity - dt * 6); });
      comp.render();
    }
    requestAnimationFrame(frame);
    document.addEventListener('visibilitychange', () => { if (document.hidden) running = false; else if (!running) { running = true; last = performance.now(); requestAnimationFrame(frame); } });

    // ---------- intro ----------
    function introBuild() {
      if (!tmpl.lantern || introBig) return;
      introBig = spawn('lantern', 3.2); introBig.traverse(x => { if (x.isMesh) { x.material.emissiveIntensity = .12; x.material.color.multiplyScalar(.75); x.material.envMapIntensity = .35; x.material.roughness = Math.max(x.material.roughness, .45); } }); introBig.position.set(0, 0, portrait ? 2.2 : 3.2); introBig.scale.setScalar(0.001);
      intro.add(introBig);
      const L = takeLight(COL.lantern); L.position.set(0, 1.4, 3.6); L.intensity = 0; L.userData.intro = true; introBig.userData.light = L;
    }
    function introSmallBuild() {
      if (!introBig || introSmall.length || !tmpl.dew || !tmpl.bluecap || !tmpl.violet) return;
      const set = [['dew', -1.55, .55, .75], ['violet', -1.05, -.1, 1.0], ['bluecap', -2.05, -.35, .9], ['bluecap', 1.15, .5, .85], ['dew', 1.85, -.05, .7], ['violet', 1.5, -.55, 1.1]];
      set.forEach(([k, x, z, h]) => { const o = spawn(k, h * 1.05); o.traverse(m => { if (m.isMesh) m.material.emissiveIntensity *= .5; }); o.position.set(x * 1.1, 0, (portrait ? 2.2 : 3.2) + z); o.scale.setScalar(.001); o.userData.target = 1; intro.add(o); introSmall.push(o); });
    }
    // p: 0..1 loading progress. The moon climbs the arc; the sprout grows; at the end the big mushroom stands.
    let introP = 0;
    function introProgress(p) {
      introP = Math.max(introP, p);
      moonState.k = .15 + introP * .85;
      introBuild();
      if (introBig) { const s = Math.max(.001, ease.out(Math.min(1, introP * 1.05))); introBig.scale.setScalar(.15 + s * .85); introBig.userData.light.intensity = 1.2 * s; rim.intensity = 1.6 * s; }
    }
    async function introReady() {
      introProgress(1); introSmallBuild();
      moonState.k = 1;
      introSmall.forEach((o, i) => setTimeout(() => tw(520, k => o.scale.setScalar(Math.max(.001, k)), ease.back), 90 * i));
      await wait(700);
    }
    // PLAY pressed: the intro mushrooms bow back into the soil, the camera dives to the garden, the sprouts pop up.
    async function introExit() {
      introOn = false;
      spots.forEach(s => s.g.scale.setScalar(.001));
      const all = [introBig, ...introSmall].filter(Boolean);
      all.forEach((o, i) => tw(520 + i * 40, k => o.scale.setScalar(Math.max(.001, 1 - k)), ease.in));
      if (introBig) { const L = introBig.userData.light; tw(500, k => { L.intensity = 1.2 * (1 - k); rim.intensity = 1.6 * (1 - k); }).then(() => { L.userData.busy = 0; }); burst(new T.Vector3(0, 2.2, introBig.position.z), COL.lantern, 60, 2.2, .8, 1.1, .2); }
      const from = moonState.k;
      tw(1100, k => { camBlend = k; moonState.k = from - (from - .5) * k; }, ease.inOut);
      spots.forEach((s, i) => setTimeout(() => tw(420, k => s.g.scale.setScalar(Math.max(.001, k)), ease.back), 420 + i * 28));
      basketG.scale.setScalar(.001);
      setTimeout(() => setContainer(curMode), 600);
      await wait(1150);
      all.forEach(o => intro.remove(o)); introBig = null; introSmall = [];
    }
    function skipIntro() { introOn = false; rim.intensity = 0; camBlend = 1; spots.forEach(s => s.g.scale.setScalar(1)); setContainer(curMode, true); moonState.k = .5; if (introBig) { introBig.userData.light.intensity = 0; introBig.userData.light.userData.busy = 0; } intro.clear(); introBig = null; introSmall = []; }

    // ---------- the round ----------
    function spotPos(i, y = 0) { return spots[i].g.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, y, 0)); }
    function toScreen(v) { const p = v.clone().project(cam); return { x: (p.x + 1) / 2 * W, y: (1 - p.y) / 2 * H, z: p.z }; }
    function basketTop() { return basketG.position.clone().add(new T.Vector3(0, cont.top, 0)); }
    function basketScreen() { return toScreen(basketG.position.clone().add(new T.Vector3(0, cont.h * 1.05, 0))); }

    // A sprout lights up before it grows. `tense`: the camera leans in (last pick, or a lot in the basket).
    async function light(i, tense) {
      const s = spots[i];
      if (tense) { push.to.copy(spotPos(i, .6)); tw(380, k => { push.k = k; }, ease.inOut); }
      await tw(tense ? 520 : 200, k => { s.lit = k; }, ease.out);
    }
    function relax() { const k0 = push.k; if (k0 > 0) tw(450, k => { push.k = k0 * (1 - k); }, ease.inOut); }

    // A ring of light that runs out over the soil when a mushroom is born.
    const RING = canvasTex(128, (g, n) => { const r = g.createRadialGradient(n / 2, n / 2, n * .3, n / 2, n / 2, n / 2); r.addColorStop(0, 'rgba(255,255,255,0)'); r.addColorStop(.7, 'rgba(255,255,255,.9)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, n, n); });
    function shock(at, color, size) {
      const m = new T.Mesh(shadowGeo, new T.MeshBasicMaterial({ map: RING, color, transparent: true, opacity: .9, depthWrite: false, blending: T.AdditiveBlending }));
      m.rotation.x = -Math.PI / 2; m.position.copy(at); m.position.y = .05; scene.add(m);
      tw(560, k => { const r = .4 + size * k; m.scale.set(r, r, 1); m.material.opacity = .9 * (1 - k); }, ease.out).then(() => { scene.remove(m); m.material.dispose(); });
    }

    // The birth of a mushroom: the bud tenses and shivers, bursts open with a puff of soil, and the mushroom
    // leaps out of the ground, stretched tall, lands with a squash and settles on a spring. One smooth motion, no cuts.
    async function grow(i, kind) {
      const s = spots[i];
      s.picked = true;
      const o = spawn(kind); o.userData.sway = true; s.g.add(o); s.item = o;
      const L = takeLight(COL[kind]); L.position.copy(spotPos(i, .7)); o.userData.light = L;
      const big = kind === 'lantern' || kind === 'gold' || kind === 'moon', bad = kind === 'wilted' || kind === 'poison';
      const col = kind === 'wilted' ? 0x9a8f80 : COL[kind], peak = kind === 'wilted' ? .8 : kind === 'gold' ? 9 : 5;
      o.scale.setScalar(.001);
      // 1. the bud tenses: it sinks a little, swells, and shivers
      await tw(big ? 260 : 170, (k, raw) => {
        const q = ease.in(raw);
        s.sprout.scale.set(2.1 * (1 + .22 * q), 2.1 * (1 - .28 * q), 2.1 * (1 + .22 * q));
        s.sprout.position.x = Math.sin(raw * (big ? 90 : 70)) * .035 * q;
      }, ease.lin);
      // 2. it bursts: soil flies, light runs out over the ground
      s.sprout.scale.setScalar(.001); s.sprout.position.x = 0; s.lit = 0;
      const at = spotPos(i, .12);
      burst(at, 0x6a4632, big ? 26 : 16, 1.8, 1.5, .7, .11);
      burst(spotPos(i, .35), col, big ? 34 : bad ? 10 : 18, 1.4, 1.1, .9, .15);
      shock(at, col, big ? 3.4 : 2.4);
      if (big) { shakeT = .22; shakeAmp = .22; }
      // 3. the leap: up out of the soil (stretched thin), down (squash), then a damped spring to rest
      const hop = big ? .75 : .5, up = .2, down = .16, land = up + down, dur = big ? 1150 : 950;
      let landed = false;
      await tw(dur, (k, raw) => {
        const t = raw * dur / 1000;
        let y = 0, sy = 1, sx = 1, g = 1;
        if (t < land) {
          const u = t / land;
          y = hop * 4 * u * (1 - u);
          g = Math.min(1, .35 + t / up * .65);                   // it grows to full size on the way up
          const v = t < up ? 1 - t / up : -(t - up) / down;       // + rising, - falling
          sy = 1 + .32 * Math.abs(v); sx = 1 - .16 * Math.abs(v);
        } else {
          if (!landed) { landed = true; burst(at, 0x6a4632, 10, 1.1, .5, .5, .09); }
          const e = t - land, amp = Math.exp(-e * 7.5) * Math.cos(e * 19);
          sy = 1 - .3 * amp; sx = 1 + .17 * amp;
        }
        o.position.y = y;
        o.scale.set(Math.max(.001, g * sx), Math.max(.001, g * sy), Math.max(.001, g * sx));
        L.intensity = peak * Math.min(1, raw * 3);
      }, ease.lin);
      o.position.y = 0; o.scale.setScalar(1);
      return o;
    }

    // A good mushroom: hop, then fly into the basket and stay there, small.
    async function toBasket(i) {
      const s = spots[i], o = s.item; if (!o) return;
      const L = o.userData.light; s.item = null;
      const start = o.getWorldPosition(new T.Vector3()), end = basketTop();
      end.x += (Math.random() - .5) * .5 * basketScale; end.z += (Math.random() - .5) * .4 * basketScale;
      scene.attach(o); o.userData.sway = false; if (o.userData.shadow) o.userData.shadow.visible = false;
      const s0 = o.scale.x, s1 = .34;
      tw(300, k => { L.intensity *= .9; }).then(() => { L.userData.busy = 0; });
      await tw(430, (k, raw) => {
        o.position.lerpVectors(start, end, k); o.position.y += Math.sin(raw * Math.PI) * 1.6;
        o.scale.setScalar(s0 + (s1 - s0) * k); o.rotation.y = raw * 3;
      }, ease.inOut);
      basketG.attach(o); o.userData.y = o.position.y - .25; o.position.y = o.userData.y; basketItems.push(o);
      tw(320, k => { basketG.scale.set(basketScale * (1 + .1 * Math.sin(k * Math.PI)), basketScale * (1 - .13 * Math.sin(k * Math.PI)), basketScale * (1 + .1 * Math.sin(k * Math.PI))); }, ease.lin);
      burst(end, 0xffe6a8, 14, 1.1, .8, .6, .12);
    }
    // The wilted one: it droops and greys, and the basket gives a sad dip.
    async function wilt(i) {
      const s = spots[i], o = s.item; if (!o) return;
      const ms = mats(o), L = o.userData.light;
      await tw(460, k => {
        o.userData.inner.rotation.x = .55 * k; o.scale.y = 1 - .32 * k;
        ms.forEach(m => { m.color.setRGB(1 - .45 * k, 1 - .5 * k, 1 - .45 * k); m.emissiveIntensity = EMIT.wilted * (1 - k); });
        L.intensity = .8 * (1 - k);
      }, ease.out);
      L.userData.busy = 0;
      tw(380, k => { basketG.rotation.z = Math.sin(k * Math.PI * 3) * .06 * (1 - k); }, ease.lin);
    }
    // The red cap doubles the basket: it swells twice like a heartbeat, throws red and white sparks, jumps into the
    // basket, and the basket pumps up with a burst of gold.
    async function double(i) {
      const s = spots[i], o = s.item; if (!o) return;
      const at = spotPos(i, 1.2);
      for (let n = 0; n < 2; n++) {
        await tw(210, (k, raw) => { const p = Math.sin(raw * Math.PI); o.scale.set(1 + .2 * p, 1 + .14 * p, 1 + .2 * p); o.userData.light.intensity = 5 + 9 * p; }, ease.lin);
        burst(at, n ? 0xffffff : COL.redcap, n ? 26 : 34, 2.2, 1.3, .9, .15);
      }
      shakeT = .18; shakeAmp = .18;
      await toBasket(i);
      const top = basketTop();
      burst(top, 0xffc23d, 46, 2.6, 2.4, 1.1, .18); burst(top, COL.redcap, 24, 2, 1.8, .9, .14);
      await tw(420, (k, raw) => { const p = Math.sin(raw * Math.PI); basketG.scale.set(1 + .22 * p, 1 + .3 * p, 1 + .22 * p); }, ease.lin);
    }
    // The poisonous one: it swells, bursts into a green spore cloud and the basket rots.
    async function poison(i) {
      const s = spots[i], o = s.item; if (!o) return;
      const L = o.userData.light;
      await tw(330, k => { const w = 1 + .28 * k + Math.sin(k * 40) * .04 * k; o.scale.set(w, 1 + .12 * k, w); L.intensity = 5 + 10 * k; }, ease.in);
      const at = spotPos(i, .8);
      burst(at, COL.poison, 120, 3.4, 1.4, 1.6, .34);
      burst(at, 0x5b2a7a, 50, 2.2, .8, 1.8, .3);
      shakeT = .35; shakeAmp = .5;
      tw(140, k => o.scale.setScalar(Math.max(.001, 1 - k)));
      const fogFrom = scene.fog.color.getHex();
      tw(900, (k, raw) => { const a = Math.sin(raw * Math.PI); scene.fog.color.setRGB(.165 + .03 * a, .141 + .16 * a, .345 - .2 * a); L.intensity = 15 * (1 - k); }, ease.lin)
        .then(() => { scene.fog.color.setHex(fogFrom); L.userData.busy = 0; });
      await wait(160);
      rot();
      await wait(380);
    }
    // The coral (Lidor 2026-12-09: a special mushroom): it pulses pink and goes into the basket as a guard.
    async function guard(i) {
      const s = spots[i], o = s.item; if (!o) return;
      await tw(380, (k, raw) => { const p = Math.sin(raw * Math.PI); o.scale.set(1 + .14 * p, 1 + .1 * p, 1 + .14 * p); o.userData.light.intensity = 4 + 7 * p; }, ease.lin);
      burst(spotPos(i, 1), COL.coral, 22, 1.6, 1.2, .8, .14);
      await toBasket(i);
      const c = basketItems[basketItems.length - 1]; if (c) c.userData.coral = true;
    }
    // A poison caught by the coral: it swells, but the coral in the basket breaks and the poison shrivels away.
    async function caught(i) {
      const s = spots[i], o = s.item; if (!o) return;
      const L = o.userData.light;
      await tw(300, k => { const w = 1 + .2 * k + Math.sin(k * 40) * .03 * k; o.scale.set(w, 1 + .08 * k, w); L.intensity = 4 + 6 * k; }, ease.in);
      const ci = basketItems.map(x => !!x.userData.coral).lastIndexOf(true);
      if (ci >= 0) {
        const cr = basketItems.splice(ci, 1)[0], p = cr.getWorldPosition(new T.Vector3());
        burst(p, COL.coral, 40, 2.2, 1.6, 1, .18);
        tw(360, k => cr.scale.setScalar(Math.max(.001, .34 * (1 - k)))).then(() => cr.parent && cr.parent.remove(cr));
      }
      const at = spotPos(i, .8);
      burst(at, COL.coral, 46, 2.4, 1.2, 1, .2); burst(at, COL.poison, 24, 1.2, .5, .9, .2);
      shakeT = .16; shakeAmp = .12;
      await tw(420, k => { o.scale.setScalar(Math.max(.001, 1.2 * (1 - k))); L.intensity = 10 * (1 - k); }, ease.in);
      o.visible = false; L.userData.busy = 0;
    }
    // The earthstar puffs a cloud of spores up into the air: more sprouts will grow this round.
    async function puff(i) {
      const s = spots[i], o = s.item; if (!o) return;
      await tw(240, (k, raw) => { const p = Math.sin(raw * Math.PI); o.scale.set(1 + .12 * p, 1 - .2 * p, 1 + .12 * p); }, ease.lin);
      const at = spotPos(i, 1);
      burst(at, COL.earthstar, 60, 1.4, 3.2, 1.6, .2); burst(at, 0xd8fff4, 24, 1, 2.6, 1.4, .14);
      await tw(300, (k, raw) => { o.userData.light.intensity = 3 + 8 * Math.sin(raw * Math.PI); }, ease.lin);
    }
    function rot() {
      rotten = 1;
      const ms = mats(basketG);
      tw(700, k => ms.forEach(m => { if (!m.userData.c0) m.userData.c0 = m.color.clone(); m.color.copy(m.userData.c0).lerp(new T.Color(0x4a5a2a), k * .75); }));
      basketItems.forEach(o => tw(500, k => o.scale.setScalar(Math.max(.001, .38 * (1 - k)))));
      burst(basketTop(), COL.poison, 40, 1.6, 1, 1.2, .26);
      tw(500, k => { basketG.rotation.z = Math.sin(k * Math.PI * 4) * .08 * (1 - k); }, ease.lin);
    }
    // The bonus harvest is banked: the mushrooms in the basket rise as sparks to the moon.
    async function bank() {
      const items = basketItems.splice(0);
      items.forEach(o => { const p = o.getWorldPosition(new T.Vector3()); burst(p, 0xfff2c8, 6, .8, 1.6, 1, .14); tw(380, k => o.scale.setScalar(Math.max(.001, .38 * (1 - k)))).then(() => o.parent && o.parent.remove(o)); });
      await wait(400);
    }
    // Clear the garden for the next round.
    async function reset(instant) {
      push.k = 0;
      const items = basketItems.splice(0);
      const ms = mats(basketG);
      const fade = instant ? 1 : 260;
      tw(fade, k => ms.forEach(m => { if (m.userData.c0) m.color.copy(m.userData.c0).lerp(new T.Color(0x4a5a2a), .75 * rotten * (1 - k)); }));
      rotten = 0;
      items.forEach(o => tw(fade, k => o.scale.setScalar(Math.max(.001, .38 * (1 - k)))).then(() => o.parent && o.parent.remove(o)));
      spots.forEach(s => {
        if (s.item) { const o = s.item, L = o.userData.light; s.item = null; tw(fade, k => { o.scale.setScalar(Math.max(.001, 1 - k)); if (L) L.intensity *= .8; }).then(() => { o.parent && o.parent.remove(o); if (L) { L.intensity = 0; L.userData.busy = 0; } }); }
        if (s.picked) { s.picked = false; tw(instant ? 1 : 380, k => s.sprout.scale.setScalar(Math.max(.001, 2.1 * k)), ease.back); }
        s.lit = 0;
      });
      if (!instant) await wait(300);
    }

    // ---------- bonus ----------
    const LEVEL_COL = [0x3ff2d8, 0x3ff2d8, 0x4aa8ff, 0xa55cff, 0xc77dff, 0xff7ad9, 0xffc23d, 0xffe9a8];
    function setPatch(i, level, instant) {
      const s = spots[i]; s.level = level;
      s.patch.material.color.setHex(LEVEL_COL[Math.min(level, 7)]);
      const sc = .9 + level * .14;
      if (instant) { s.patch.scale.setScalar(sc); s.patch.material.opacity = level ? .6 : 0; return; }
      tw(420, k => s.patch.scale.setScalar(sc * (1 + .5 * Math.sin(k * Math.PI))), ease.out);
      if (level) burst(spotPos(i, .1), LEVEL_COL[Math.min(level, 7)], 16, 1.4, .5, .7, .14);
    }
    async function moonRise(on) {
      const from = moonState.full, fk = moonState.k;
      const hemiA = hemi.color.clone(), hemiB = new T.Color(on ? 0x9ab8ff : 0x5a78e8);
      await tw(1300, k => {
        moonState.full = from + ((on ? 1 : 0) - from) * k;
        moonState.k = fk + ((on ? 1 : .5) - fk) * k;
        hemi.color.copy(hemiA).lerp(hemiB, k); hemi.intensity = .55 + (on ? .25 : 0) * k + (on ? 0 : .25) * (1 - k) * (from ? 1 : 0);
        moonLight.intensity = 1.1 + (on ? .6 : 0) * k;
      }, ease.inOut);
      if (!on) spots.forEach(s => { if (s.level) { s.level = 0; tw(400, k => { s.patch.material.opacity = .6 * (1 - k); }); } });
    }

    // ---------- the rain (Lidor 2026-12-09: "RAIN... הפטריות יגדלו ממש") ----------
    // The garden turns to a cool wet night. The rain itself (drops, cloud) comes from Higgsfield, not from code.
    const FOG0 = scene.fog.color.getHex();
    async function rainMood(on) {
      const hemiA = hemi.color.clone(), hemiB = new T.Color(on ? 0x5f9be0 : 0x5a78e8);
      const fogA = scene.fog.color.clone(), fogB = new T.Color(on ? 0x162a48 : FOG0);
      const mA = moonLight.intensity, mB = on ? .75 : 1.1;
      await tw(1300, k => { hemi.color.copy(hemiA).lerp(hemiB, k); scene.fog.color.copy(fogA).lerp(fogB, k); moonLight.intensity = mA + (mB - mA) * k; }, ease.inOut);
    }
    // A mushroom grows in the rain: it swells up for real (x2 a bit, x3 more, x5 a lot), with a soft overshoot.
    async function swell(i, grow) {
      const s = spots[i], o = s.item; if (!o) return;
      const s0 = o.scale.x, s1 = s0 * (grow >= 5 ? 1.9 : grow >= 3 ? 1.55 : 1.3);
      burst(spotPos(i, .3), 0x8fd0ff, 10 + grow * 4, 1.2, .9, .7, .14);
      shakeAmp = grow >= 5 ? .05 : 0; shakeT = .3;
      await tw(620, k => o.scale.setScalar(s0 + (s1 - s0) * k), ease.back);
    }

    // ---------- celebration fountain ----------
    function fountain(tier) {
      const n = 30 + tier * 25, at = basketScreen ? basketTop() : new T.Vector3();
      burst(at.clone().add(new T.Vector3(0, .5, 0)), 0xffc23d, Math.min(120, n), 2.6 + tier * .5, 3 + tier, 1.8, .2);
      burst(at.clone().add(new T.Vector3(0, .5, 0)), 0x3ff2d8, Math.min(80, n * .6), 2.2 + tier * .4, 2.6 + tier, 1.6, .18);
    }

    spots.forEach(s => s.g.scale.setScalar(.001)); basketG.scale.setScalar(.001);
    layout(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight, 0, 0);
    return {
      load, layout, introProgress, introReady, introExit, skipIntro, get introOn() { return introOn; },
      setContainer(m, instant) { curMode = m; if (!introOn) setContainer(m, instant); else showContainer(m); },
      light, relax, grow, toBasket, wilt, poison, double, reset, bank, setPatch, moonRise, rainMood, swell, fountain, guard, caught, puff,
      shake(a, s) { shakeAmp = a; shakeT = s; },
      setSpeed(v) { speed = v; },
      spotScreen: (i, y = 1.4) => toScreen(spotPos(i, y)), basketScreen,
      // The player's own pick: the free sprout nearest the pointer, within about half the gap to its neighbours.
      hitSpot(x, y) {
        let best = -1, bd = 1e9;
        const ps = spots.map((s, i) => toScreen(spotPos(i, .35)));
        const gap = Math.hypot(ps[1].x - ps[0].x, ps[1].y - ps[0].y) || 80;
        ps.forEach((p, i) => { if (spots[i].picked) return; const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = i; } });
        return bd < gap * .6 ? best : -1;
      },
      isPicked: i => spots[i].picked,
      hover(i) { spots.forEach((s, k) => { s.hoverT = k === i && !s.picked ? 1 : 0; }); },
      introCapScreen: () => introBig ? toScreen(introBig.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 2.62, 0))) : toScreen(new T.Vector3(0, 2.6, portrait ? 2.2 : 3.2)),
      introCapRadius: () => { const a = toScreen(new T.Vector3(-1.45, 2.6, portrait ? 2.2 : 3.2)), b = toScreen(new T.Vector3(1.45, 2.6, portrait ? 2.2 : 3.2)); return Math.abs(b.x - a.x) / 2; },
      debug: { scene, cam, R, spots, tmpl }
    };
  }
  window.GCScene = { create, COL };
})();
