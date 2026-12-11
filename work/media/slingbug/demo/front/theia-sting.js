/* THEIA Studio sting, "The Gaze" (approved by Lidor 2026-12-05). Source of truth: Games/_shared/core/theia-sting.js.
 * One file, no images, no fonts to load (the letters are paths). An eye opens in the dark, glances aside, finds you,
 * blinks and reopens as the THEIA mark, then the mark flies at the camera and opens a window onto the page beneath.
 *
 *   TheiaSting.play({ under, hold, sound, once, zIndex }) -> Promise (resolves when the sting is gone)
 *     under:  an element to settle from 1.15 to 1.0 while the window opens (the game's or the site's first screen)
 *     hold:   a promise: the line of light breathes until it resolves (the page is loading), then the eye opens
 *     sound:  'auto' (default: only if the page may already play audio), true, or false
 *     once:   a sessionStorage key: play at most once per tab session (the site uses this)
 *   A click, tap or key cuts to the mark and flies in. Skipped for prefers-reduced-motion, automated browsers
 *   (unless ?lzsting=1), ?lzsting=0, and when WebGL is missing. */
(() => {
  'use strict';
  if (window.TheiaSting) return;

  const G = {"T":{"upm":2000,"asc":1590,"desc":480,"cap":1350,"g":[{"x":0,"a":1257,"d":"M473 0L780 0L780 -1141L1184 -1141L1184 -1350L68 -1350L68 -1141L473 -1141Z"},{"x":1257,"a":1340,"d":"M80 0L387 0L387 -575L912 -575L912 0L1218 0L1218 -1350L912 -1350L912 -784L387 -784L387 -1350L80 -1350Z"},{"x":2597,"a":1137,"d":"M76 0L1040 0L1040 -209L382 -209L382 -586L995 -586L995 -785L382 -785L382 -1141L1040 -1141L1040 -1350L76 -1350Z"},{"x":3734,"a":567,"d":"M132 0L437 0L437 -1350L132 -1350Z"},{"x":4301,"a":1426,"d":"M60 0L376 0L475 -340L953 -340L1050 0L1366 0L930 -1352L496 -1352ZM525 -543L712 -1172L716 -1172L903 -543Z"}]},"S":{"upm":1000,"asc":1000,"desc":200,"cap":800,"g":[{"x":0,"a":750,"d":"M193 -204Q208 -143 257 -111Q306 -79 384 -79Q465 -79 512 -117Q558 -155 558 -221Q558 -274 526 -305Q493 -336 426 -343L324 -355Q215 -369 160 -424Q104 -480 104 -577Q104 -649 139 -702Q174 -756 238 -785Q301 -815 386 -815Q470 -815 534 -786Q597 -758 634 -705Q671 -652 676 -576L579 -576Q565 -646 515 -683Q465 -721 386 -721Q300 -721 251 -682Q202 -644 202 -577Q202 -524 236 -493Q269 -463 334 -455L436 -443Q546 -430 601 -374Q656 -318 656 -221Q656 -150 623 -96Q589 -43 528 -14Q466 15 384 15Q299 15 236 -11Q173 -37 137 -86Q100 -135 95 -204Z"},{"x":750,"a":750,"d":"M325 0L325 -706L66 -706L66 -800L684 -800L684 -706L425 -706L425 0Z"},{"x":1500,"a":750,"d":"M96 -800L196 -800L196 -282Q196 -186 244 -132Q291 -79 377 -79Q463 -79 511 -132Q558 -186 558 -282L558 -800L654 -800L654 -274Q654 -134 583 -59Q511 15 375 15Q239 15 168 -59Q96 -134 96 -274Z"},{"x":2250,"a":750,"d":"M106 0L106 -800L338 -800Q508 -800 596 -698Q684 -596 684 -400Q684 -205 596 -102Q508 0 338 0ZM206 -94L338 -94Q459 -94 522 -171Q584 -249 584 -400Q584 -552 522 -629Q459 -706 338 -706L206 -706Z"},{"x":3000,"a":750,"d":"M106 0L106 -94L325 -94L325 -706L106 -706L106 -800L644 -800L644 -706L425 -706L425 -94L644 -94L644 0Z"},{"x":3750,"a":750,"d":"M375 15Q222 15 144 -89Q66 -194 66 -400Q66 -606 144 -710Q222 -815 375 -815Q528 -815 606 -710Q684 -606 684 -400Q684 -194 606 -89Q528 15 375 15ZM375 -79Q481 -79 533 -158Q584 -237 584 -400Q584 -563 533 -642Q481 -721 375 -721Q269 -721 218 -642Q166 -563 166 -400Q166 -237 218 -158Q269 -79 375 -79Z"}]}};
  const BONE = '#e8e9e4', MUTE = '#a9aaa4', INK = '#09090b';
  const T = { line: [0.05, 0.55], open: [0.50, 1.25], pupil: [0.85, 1.45], look1: [1.38, 1.47], look2: [1.70, 1.80],
    close: [2.02, 2.13], morph: [2.13, 2.21], box: [2.21, 2.70], word: [2.42, 3.05], studio: [2.85, 3.35],
    glint: [3.05, 3.75], exit: [3.95, 4.65], end: 4.72 };
  const SCALE = 0.165, CY = 0.075;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const seg = (t, [a, b]) => clamp((t - a) / (b - a));
  const eOutExpo = x => x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
  const eInExpo = x => x <= 0 ? 0 : Math.pow(2, 10 * x - 10);
  const eOutCubic = x => 1 - Math.pow(1 - x, 3);
  const eInOutCubic = x => x < .5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
  const eOutBack = (x, s = 1.70158) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2);
  const mix = (a, b, k) => a + (b - a) * k;
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  // the colours of our games run through the iris while it opens, then it settles on the ember iris
  const GAMES = ['#ff2e88', '#19f08b', '#7a5cff', '#c8372d', '#ff6fb5', '#ff8a2a', '#ff8a2a'].map(hex);

  function state(t) {
    const s = {};
    s.W = 1.34 * eOutExpo(seg(t, T.line));
    s.spark = t < 1.05 ? Math.sin(Math.PI * clamp((t - 0.05) / 1.0)) : 0;
    s.open = eInOutCubic(seg(t, T.open)) * (1 - Math.pow(seg(t, T.close), 2.6));      // a real blink accelerates hard
    s.morph = eInOutCubic(seg(t, T.morph));
    s.box = eOutBack(seg(t, T.box), 1.25);
    s.glow = clamp((t - 0.55) / 0.7);
    const find = Math.sin(Math.PI * clamp((t - 1.80) / 0.35)) * 0.06;
    s.pupil = mix(0.64, 0.33, eOutCubic(seg(t, T.pupil))) + find + 0.014 * Math.sin(t * 2.6) * clamp((t - 1.3) / 0.4);
    const g1 = eInOutCubic(seg(t, T.look1)), g2 = eOutBack(seg(t, T.look2), 2.2);
    s.gx = mix(-0.30 * g1, 0, g2); s.gy = mix(0.07 * g1, 0, g2);
    s.gather = t >= 2.20 && t <= 2.70 ? seg(t, [2.22, 2.62]) : -1;                     // sparks gather into the dot
    const dotScale = eOutBack(seg(t, [2.56, 2.76]), 2.2);
    s.iris = mix(0.70, 0.30, s.morph) * (s.morph > 0.5 ? dotScale : 1);
    s.dotPulse = Math.exp(-Math.pow((t - 2.68) / 0.16, 2));
    s.glint = t >= T.glint[0] && t <= T.glint[1] ? eInOutCubic(seg(t, T.glint)) : -1;
    const k = seg(t, [0.55, 1.30]) * (GAMES.length - 2), i = Math.min(GAMES.length - 2, Math.floor(k)), f = eInOutCubic(k - i);
    const j2 = Math.min(i + 2, GAMES.length - 1), j3 = Math.min(i + 3, GAMES.length - 1);
    s.tintA = GAMES[i].map((c, j) => mix(c, GAMES[i + 1][j], f));
    s.tintB = GAMES[j2].map((c, j) => mix(c, GAMES[j3][j], f));
    s.tintW = 1 - eInOutCubic(seg(t, [1.20, 1.55]));
    s.push = 1 + 0.07 * eInOutCubic(seg(t, [1.70, 2.05])) * (1 - seg(t, [2.13, 2.20]));   // it sees you
    s.wave = t >= 1.78 && t <= 2.5 ? eOutCubic(seg(t, [1.78, 2.45])) : -1;
    s.spark2 = Math.exp(-Math.pow((t - 1.86) / 0.09, 2));
    s.drop = t > 1.9 ? 0.24 * (1 - s.open) * (1 - s.morph) : 0;                          // the upper lid travels further
    s.exit = eInExpo(seg(t, T.exit));
    s.wordFade = 1 - seg(t, [3.95, 4.15]);
    return s;
  }

  const VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  const FS = `precision highp float;
uniform vec2 uRes;uniform float uTime,uScale,uCY,uW,uOpen,uMorph,uBox,uIris,uPupil,uGlow,uSpark,uGlint,uDotPulse;uniform vec2 uGaze;
uniform float uWave,uSpark2,uDrop,uGather,uExit,uTintW;uniform vec3 uTintA,uTintB;
const vec3 BONE=vec3(.910,.914,.894);const vec3 EMBER=vec3(1.,.294,.122);
float hash(vec3 p){p=fract(p*.3183099+.1);p*=17.;return fract(p.x*p.y*p.z*(p.x+p.y+p.z));}
float noise(vec3 x){vec3 i=floor(x),f=fract(x);f=f*f*(3.-2.*f);
 return mix(mix(mix(hash(i),hash(i+vec3(1,0,0)),f.x),mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
            mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x),mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z);}
float fbm(vec3 p){float v=0.,a=.5;for(int k=0;k<4;k++){v+=a*noise(p);p*=2.03;a*=.5;}return v;}
float sdEye(vec2 p,float W,float H){p=abs(p.yx);float r=.5*(W*W/H+H),d=.5*(W*W/H-H);
 return ((p.y-W)*d>p.x*W)?length(p-vec2(0.,W)):length(p-vec2(-d,0.))-r;}
float sdRBox(vec2 p,vec2 b,float r){vec2 q=abs(p)-b+r;return length(max(q,0.))+min(max(q.x,q.y),0.)-r;}
void main(){
 float m=min(uRes.x,uRes.y);
 vec2 uv=(gl_FragCoord.xy-.5*uRes)/m;
 vec2 p=(uv-vec2(0.,uCY))/uScale;
 float aa=1.6/(m*uScale);
 float W=max(uW,.001),H=max(.66*uOpen,.0035),Hb=max(uBox,.0035);
 vec2 pe=p+vec2(0.,uDrop);
 float d=mix(sdEye(pe,W,H),sdRBox(p,vec2(1.,Hb),min(.48,Hb)),uMorph);
 float tx=clamp(abs(p.x)/W,0.,1.);
 float lw=mix(.046*(1.-.85*tx*tx)+.006,.116,uMorph);
 float line=1.-smoothstep(lw-aa,lw+aa,abs(d));
 float inside=1.-smoothstep(-aa,aa,d+lw*.5);
 vec3 col=vec3(.034,.034,.040);
 col+=vec3(.55,.28,.12)*exp(-length(uv-vec2(0.,uCY))*2.2)*.10*uGlow*(.4+.6*uOpen+.6*uBox);
 float shade=smoothstep(0.,-.32*max(uOpen,.15),d);
 vec3 sclera=vec3(.13,.12,.115)*(.25+.75*shade)*(1.-uMorph)*uGlow;
 vec3 inner=mix(sclera,col,uMorph);
 vec2 q=p-uGaze;
 float R=max(uIris,.0005),rr=length(q)/R;
 float a=atan(q.y,q.x)+.05*sin(uTime*.7);
 vec3 ca=vec3(cos(a),sin(a),0.);
 float fib=fbm(vec3(ca.xy*7.,rr*1.7-uTime*.27));
 float hair=noise(vec3(ca.xy*38.,rr*2.4-uTime*.10));
 float zone=smoothstep(.34,.80,rr+(fib-.5)*.35);
 vec3 core=mix(vec3(1.,.42,.10),vec3(1.,.70,.28),fib);
 vec3 rim=mix(vec3(.05,.46,.52),vec3(.20,.14,.48),smoothstep(.6,1.,rr)+(fib-.5)*.6);
 core=mix(core,uTintA*(.55+.9*fib),uTintW);
 rim=mix(rim,uTintB*(.45+.6*fib),uTintW);
 vec3 iris=mix(core,rim,zone);
 iris*=.45+.95*hair*(.6+.4*fib);
 iris+=vec3(1.,.66,.30)*exp(-pow((rr-.45-.07*(fib-.5))/.05,2.))*.55;
 iris*=1.-.80*smoothstep(.74,1.,rr);
 float pupilM=smoothstep(uPupil-.02,uPupil+.035,rr);
 iris*=pupilM;
 iris+=vec3(.25,.04,.02)*(1.-pupilM)*exp(-rr*3.);
 vec2 cp=(q-vec2(-.30,.30)*R)/(R*.085);
 float cmark=1.-smoothstep(-.06,.06,abs(sdRBox(cp,vec2(1.),.48))-.13);
 cmark+=1.-smoothstep(.22,.36,length(cp));
 iris+=BONE*cmark*.95;
 iris+=BONE*(1.-smoothstep(.0,.05,length(q-vec2(.26,-.22)*R)/R))*.5;
 iris*=.55+.45*shade;
 iris=mix(iris,EMBER*(1.08+.6*uDotPulse),uMorph);
 float irisA=1.-smoothstep(1.-aa/R,1.+aa/R,rr);
 inner=mix(inner,iris,irisA*uGlow);
 col=mix(col,inner,inside);
 col+=EMBER*exp(-rr*rr*.9)*(.16+.55*uDotPulse)*uMorph*uBox*step(.02,uIris);
 col+=EMBER*exp(-abs(d)*8.)*.18*uGlow*(1.-.5*uMorph);
 col+=vec3(1.,.8,.6)*exp(-abs(d)*40.)*.22*(1.-uMorph*.6);
 col=mix(col,BONE*(.85+.15*uGlow),line);
 if(uGlint>=0.){float gx=(p.x+p.y*.55)-mix(-2.4,2.4,uGlint);
  col+=vec3(1.)*exp(-gx*gx*9.)*line*.9;
  col+=vec3(1.,.85,.7)*exp(-gx*gx*2.)*line*.15;}
 if(uWave>=0.){float rw=mix(.30,3.4,uWave),wd=.035+.12*uWave;
  col+=vec3(1.,.62,.32)*exp(-pow((length(q)-rw)/wd,2.))*pow(1.-uWave,1.6)*.75;}
 if(uSpark2>.001){vec2 c5=q-vec2(-.30,.30)*R;
  float star=exp(-abs(c5.y)*110.)*exp(-abs(c5.x)*6.)+exp(-abs(c5.x)*110.)*exp(-abs(c5.y)*6.)+exp(-dot(c5,c5)*500.)*1.5;
  col+=vec3(1.,.97,.9)*star*uSpark2;}
 if(uGather>=0.){
  for(int i=0;i<30;i++){
   float fi=float(i),h1=hash(vec3(fi,1.,2.)),h2=hash(vec3(fi,4.,5.)),h3=hash(vec3(fi,7.,3.));
   float k=clamp((uGather-h1*.30)/.70,0.,1.),e=k*k*(3.-2.*k);
   float ang=fi*2.39996+(1.-e)*2.4,rad=mix(.9+1.5*h2,0.,e);
   vec2 sp=uGaze+vec2(cos(ang),sin(ang))*rad;
   float sz=.045*(1.-.45*e);
   vec3 c=h3<.3?vec3(1.,.42,.10):h3<.55?vec3(1.,.75,.30):h3<.8?vec3(.10,.70,.75):vec3(.45,.30,.95);
   col+=c*exp(-dot(p-sp,p-sp)/(sz*sz))*1.5*(1.-smoothstep(.92,1.,k))*smoothstep(0.,.08,k+.02);}}
 col+=vec3(1.,.62,.36)*exp(-abs(uv.y-uCY)*m*.022)*exp(-abs(uv.x)*2.4)*.55*uSpark;
 col+=vec3(1.,.9,.8)*exp(-length((uv-vec2(0.,uCY))*vec2(1.,3.))*14.)*.6*uSpark*(1.-uOpen);
 col*=1.-.35*smoothstep(.45,1.2,length(uv*vec2(.9,1.)))*(1.-uExit);
 col+=(hash(vec3(gl_FragCoord.xy,floor(uTime*24.)))-.5)*.018;
 float hole=(1.-smoothstep(-aa,aa,d+lw))*uMorph*smoothstep(0.,.25,uExit);
 gl_FragColor=vec4(clamp(col,0.,1.),1.-hole);
}`;
  const UN = ['uRes', 'uTime', 'uScale', 'uCY', 'uW', 'uOpen', 'uMorph', 'uBox', 'uIris', 'uPupil', 'uGlow', 'uSpark', 'uGlint', 'uDotPulse',
    'uGaze', 'uWave', 'uSpark2', 'uDrop', 'uGather', 'uExit', 'uTintW', 'uTintA', 'uTintB'];

  /* ---------- sound, made here in code (no samples, no AI) ---------- */
  function impulse(a, sec) {
    const n = Math.floor(a.sampleRate * sec), b = a.createBuffer(2, n, a.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2.4); }
    return b;
  }
  function score(a, out, from) {           // `from`: seconds into the sting when the sound starts (0, or later after a skip)
    const t0 = a.currentTime + 0.03 - from, at = x => t0 + x;
    const rev = a.createConvolver(); rev.buffer = impulse(a, 2.6);
    const wet = a.createGain(); wet.gain.value = 0.32; rev.connect(wet); wet.connect(out);
    const bus = a.createGain(); bus.connect(out); bus.connect(rev);
    const ok = s => s >= a.currentTime;
    const tone = (f, start, dur, g, type = 'sine', att = 0.01, to) => {
      if (!ok(start)) return;
      const o = a.createOscillator(), e = a.createGain(); o.type = type; o.frequency.setValueAtTime(f, start);
      if (to) o.frequency.exponentialRampToValueAtTime(to, start + dur);
      e.gain.setValueAtTime(0.0001, start); e.gain.exponentialRampToValueAtTime(g, start + att); e.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(e); e.connect(bus); o.start(start); o.stop(start + dur + 0.05);
    };
    const air = (start, dur, f, to, g, att) => {
      if (!ok(start)) return;
      const n = Math.floor(a.sampleRate * dur), b = a.createBuffer(1, n, a.sampleRate), d = b.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
      const s = a.createBufferSource(), fl = a.createBiquadFilter(), e = a.createGain();
      s.buffer = b; fl.type = 'bandpass'; fl.Q.value = 0.8; fl.frequency.setValueAtTime(f, start); fl.frequency.exponentialRampToValueAtTime(to, start + dur);
      e.gain.setValueAtTime(0.0001, start); e.gain.exponentialRampToValueAtTime(g, start + att); e.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      s.connect(fl); fl.connect(e); e.connect(bus); s.start(start);
    };
    air(at(0.05), 1.1, 500, 2600, 0.09, 0.45);                                                   // the line of light breathes in
    [220, 329.63, 493.88, 659.25].forEach(f => { tone(f, at(0.5), 1.9, 0.022, 'sine', 0.6); tone(f * 1.004, at(0.5), 1.9, 0.016, 'triangle', 0.7); });
    tone(1760, at(1.80), 1.4, 0.035); tone(2637, at(1.81), 1.1, 0.018);                          // it sees you: a glass ping
    tone(95, at(2.08), 0.16, 0.22, 'sine', 0.005, 48); air(at(2.08), 0.05, 3500, 2500, 0.03, 0.004);   // the blink
    const land = 2.66;                                                                           // the mark lands
    tone(110, at(land), 2.8, 0.20, 'sine', 0.006); tone(165, at(land), 2.4, 0.08); tone(220, at(land), 2.2, 0.07);
    tone(880, at(land), 1.6, 0.035); tone(1318.5, at(land + 0.01), 1.3, 0.022); tone(1975.5, at(land + 0.02), 1.0, 0.012);
    for (let i = 0; i < 5; i++) tone(2300 + i * 120, at(T.word[0] + i * 0.07 + 0.12), 0.06, 0.012, 'triangle', 0.003);
    air(at(3.95), 0.75, 300, 4000, 0.10, 0.6);                                                   // flying into the page
  }

  /* ---------- the letters, as paths (Anybody 640 and Martian Mono 300, both OFL) ---------- */
  const SVGNS = 'http://www.w3.org/2000/svg';
  function word(svg, w, fill) {
    return w.g.map(gl => { const p = document.createElementNS(SVGNS, 'path'); p.setAttribute('d', gl.d); p.setAttribute('fill', fill); svg.append(p); return p; });
  }

  function play(opt = {}) {
    return new Promise(resolve => {
      const Q = new URLSearchParams(location.search), force = Q.get('lzsting') === '1';
      const reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
      let seen = false;
      if (opt.once) try { seen = sessionStorage.getItem(opt.once) === '1'; sessionStorage.setItem(opt.once, '1'); } catch (e) { /* storage blocked */ }
      if (!force && (Q.get('lzsting') === '0' || reduced || navigator.webdriver || seen)) return resolve(false);

      const box = document.createElement('div');
      box.className = 'theia-sting';
      box.setAttribute('aria-hidden', 'true');
      box.style.cssText = `position:fixed;inset:0;z-index:${opt.zIndex || 2147483000};background:${INK};cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent`;
      const cv = document.createElement('canvas');
      cv.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
      const svg = document.createElementNS(SVGNS, 'svg');
      svg.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none';
      box.append(cv, svg);
      const gl = cv.getContext('webgl', { antialias: false, alpha: true, premultipliedAlpha: false, powerPreference: 'high-performance' });
      if (!gl) return resolve(false);
      const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return resolve(false);
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const U = {}; for (const n of UN) U[n] = gl.getUniformLocation(prog, n);
      (opt.parent || document.body).append(box);

      const tl = word(svg, G.T, BONE), sl = word(svg, G.S, MUTE);
      let M = 0, VW = 0, VH = 0;
      function layout() {
        VW = box.clientWidth || innerWidth; VH = box.clientHeight || innerHeight; M = Math.min(VW, VH);
        // full sharpness on phones (up to 3x), within a pixel budget that keeps very large screens smooth
        const dpr = Math.min(window.devicePixelRatio || 1, 3, Math.sqrt(3.7e6 / (VW * VH)));
        cv.width = Math.max(1, Math.round(VW * dpr)); cv.height = Math.max(1, Math.round(VH * dpr));
        gl.viewport(0, 0, cv.width, cv.height);
        svg.setAttribute('viewBox', `0 0 ${VW} ${VH}`);
      }
      layout();
      addEventListener('resize', layout);

      const under = opt.under || null, underTf = under ? under.style.transform : '';
      let actx = null, out = null;
      const wantSound = opt.sound === undefined ? 'auto' : opt.sound;
      if (wantSound) {
        try {
          actx = new (window.AudioContext || window.webkitAudioContext)();
          if (wantSound === 'auto' && actx.state !== 'running') { actx.close(); actx = null; }
        } catch (e) { actx = null; }
      }
      const startSound = from => {
        if (!actx) return;
        if (actx.state === 'suspended') actx.resume();
        if (out) { out.gain.setTargetAtTime(0, actx.currentTime, 0.04); }
        out = actx.createGain(); out.gain.value = 0.9; out.connect(actx.destination);
        score(actx, out, from);
      };

      // The sting keeps its own clock: a frame that arrives late (the page is busy loading) moves it by at most 1/30 s,
      // so a stall pauses the animation instead of skipping its beats. With opt.hold, the line of light breathes
      // (a loading light) until the hold resolves, and in any case until frames have run smoothly for a moment,
      // so the eye opens on a calm page (a game's first heavy render often stalls just after its loading ends).
      const HOLD_AT = 0.45, HOLD_MAX = 12;
      let tt = 0, clock = 0, last = null, done = false, held = !!opt.hold, heard = false, br = 1, calm = 0;
      if (opt.hold) Promise.resolve(opt.hold).then(() => { held = false; }, () => { held = false; });
      const skip = e => {
        if (e) { e.preventDefault(); e.stopPropagation(); }
        if (done) return;
        held = false;
        if (tt < T.exit[0] - 0.05) { tt = T.exit[0]; heard = true; startSound(T.exit[0]); }
      };
      const onKey = e => { if (!done && (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape')) skip(e); };
      box.addEventListener('pointerdown', skip);
      addEventListener('keydown', onKey, true);

      function draw(t, breath = 1) {
        const s = state(t), f1 = (n, v) => gl.uniform1f(U[n], v);
        gl.uniform2f(U.uRes, cv.width, cv.height);
        f1('uTime', clock); f1('uScale', SCALE * s.push * Math.exp(s.exit * 3.4)); f1('uCY', CY);
        f1('uW', s.W); f1('uOpen', s.open); f1('uMorph', s.morph); f1('uBox', s.box);
        f1('uIris', s.iris); f1('uPupil', s.pupil * (1 - s.morph)); f1('uGlow', s.glow); f1('uSpark', s.spark * breath);
        f1('uGlint', s.glint); f1('uDotPulse', s.dotPulse); gl.uniform2f(U.uGaze, s.gx, s.gy);
        f1('uWave', s.wave); f1('uSpark2', s.spark2); f1('uDrop', s.drop); f1('uGather', s.gather);
        f1('uExit', s.exit); f1('uTintW', s.tintW); gl.uniform3fv(U.uTintA, s.tintA); gl.uniform3fv(U.uTintB, s.tintB);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        if (under) under.style.transform = s.exit > 0 ? `scale(${1.15 - 0.15 * s.exit})` : underTf;
        // THEIA: each letter springs up from a flat line; STUDIO tightens its spacing as it fades in
        const markBottom = VH / 2 + (-CY + SCALE) * M;
        const fs = 0.088 * M, k = fs / G.T.upm, top = markBottom + 0.085 * M;
        const w = (G.T.g[4].x + G.T.g[4].a) * k + 4 * 0.2 * fs, x0 = VW / 2 - w / 2, yc = top + 0.5 * fs;
        tl.forEach((p, i) => {
          const kk = seg(t, [T.word[0] + i * 0.07, T.word[0] + i * 0.07 + 0.34]);
          const sy = Math.max(0.001, eOutBack(kk, 1.6));
          p.setAttribute('transform', `translate(${(x0 + G.T.g[i].x * k + i * 0.2 * fs).toFixed(2)} ${yc.toFixed(2)}) scale(${k} ${k * sy}) translate(0 ${0.2775 * G.T.upm})`);
          p.setAttribute('opacity', (clamp(kk * 3) * s.wordFade).toFixed(3));
        });
        const fs2 = 0.024 * M, k2 = fs2 / G.S.upm, ks = eOutCubic(seg(t, T.studio)), ls = mix(1.1, 0.62, ks);
        const adv = G.S.g[0].a / G.S.upm + ls, w2 = (6 * G.S.g[0].a / G.S.upm + 5 * ls) * fs2, x2 = VW / 2 - w2 / 2;
        const base2 = top + fs * 1.18 + 0.9 * fs2;
        sl.forEach((p, i) => {
          p.setAttribute('transform', `translate(${(x2 + i * adv * fs2).toFixed(2)} ${base2.toFixed(2)}) scale(${k2})`);
          p.setAttribute('opacity', (ks * s.wordFade).toFixed(3));
        });
      }

      function finish() {
        if (done) return; done = true;
        removeEventListener('resize', layout); removeEventListener('keydown', onKey, true);
        if (under) under.style.transform = underTf;
        const lose = gl.getExtension('WEBGL_lose_context'); if (lose) lose.loseContext();
        box.remove();
        if (actx) setTimeout(() => actx.close().catch(() => {}), 1500);
        resolve(true);
      }
      function frame(now) {
        if (done) return;
        // a phone turned sideways (or a browser bar sliding away) does not always send a usable resize event:
        // check the size every frame, so the picture is never stretched
        if (box.clientWidth !== VW || box.clientHeight !== VH) layout();
        const dt = last === null ? 0 : Math.min(Math.max(now - last, 0) / 1000, 1 / 30);
        const gap = last === null ? 1 : (now - last) / 1000;
        last = now; clock += dt;
        calm = gap < 0.1 ? calm + gap : 0;
        if (held && clock > HOLD_MAX) held = false;
        const waiting = (held || calm < 0.3) && clock < HOLD_MAX && tt < HOLD_AT + 1e-6 && tt + dt >= HOLD_AT;
        tt = waiting ? Math.max(tt, HOLD_AT) : tt + dt;
        if (!waiting && !heard && tt >= HOLD_AT) { heard = true; startSound(tt); }     // the score starts as the eye starts to open
        br += ((waiting ? 0.78 + 0.22 * Math.cos((clock - HOLD_AT) * 2.6) : 1) - br) * Math.min(1, dt * 10);
        draw(Math.min(tt, T.end), br);
        if (tt > T.exit[0]) box.style.background = 'transparent';    // the window through the mark shows the page
        if (tt >= T.end) return finish();
        requestAnimationFrame(frame);
      }
      draw(0);
      requestAnimationFrame(frame);
    });
  }

  window.TheiaSting = { play, version: '1.0.0' };
})();
