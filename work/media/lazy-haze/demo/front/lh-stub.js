/* Stand-in numbers, in the exact shape of front/lh-data.js (docs/spec.md, section 10).
 * It only fills window.LH_DATA when the math's own file has not set it. The published game loads lh-data.js
 * (written by tools/build-data.mjs from the math) and never this file. */
window.LH_DATA = window.LH_DATA || {
  stub: true,
  cols: 7, rows: 5, minCluster: 5, winCapX: 25000,
  syms: 'abcdePBLJ',
  sizes: [5, 6, 7, 8, 9, 10, 12, 15, 20],
  pays: {
    a: [10, 15, 20, 30, 40, 50, 100, 250, 1000],
    b: [10, 15, 20, 30, 40, 60, 120, 300, 1200],
    c: [15, 20, 25, 40, 50, 75, 150, 400, 1500],
    d: [15, 20, 30, 40, 60, 80, 200, 500, 2000],
    e: [20, 25, 35, 50, 70, 100, 250, 600, 2500],
    P: [30, 40, 60, 80, 110, 150, 400, 1000, 4000],
    B: [40, 60, 80, 110, 150, 200, 600, 1500, 6000],
    L: [60, 90, 120, 160, 220, 300, 900, 2500, 10000],
    J: [100, 150, 200, 300, 400, 600, 2000, 6000, 25000]
  },
  seedValues: [2, 4, 8, 16, 32, 64, 128],
  plantValues: [100, 200, 300, 500, 1000, 2500, 5000, 10000],
  scatters: { slowgrow: 3, hotbox: 4 },
  hotboxSpins: 10, retrigger: { n: 3, add: 5 }, maxSpins: 30,
  modes: { base: { cost: 1 }, greenthumb: { cost: 2, label: 'GREEN THUMB' }, puff: { cost: 10, label: 'PUFF SPIN' },
    slowgrow: { cost: 100, label: 'SLOW GROW' }, hotbox: { cost: 250, label: 'HOTBOX' } },
  rtp: 96.3,
  tiers: [5, 20, 60]
};
