// NeuroPokret · demo.js
// Demo režim: unaprijed generisani (snimljeni) nizovi tačaka u istom formatu koji daje MediaPipe,
// da se aplikacija može pokazati bez kamere. Nizovi su sintetički i deterministički (isti svaki put),
// a za svaki je poznat tačan broj kucanja/ponavljanja, pa služe i za automatski test algoritma.

function rng(seed) {
  // mulberry32
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const DEMO_ASPECT = 4 / 3; // kao kamera 640×480

// ---------- Ruka (21 tačka) ----------
// Lokalne koordinate: zglob (0) u (0,0), baza srednjeg prsta (9) u (0,-1).
const HAND_OPEN = [
  [0, 0], [-0.35, -0.15], [-0.6, -0.4], [-0.8, -0.65], [-0.95, -0.85],
  [-0.3, -0.95], [-0.35, -1.4], [-0.38, -1.7], [-0.4, -1.95],
  [0, -1], [0.05, -1.35], [0.05, -1.55], [0.03, -1.7],
  [0.27, -0.95], [0.3, -1.25], [0.28, -1.45], [0.25, -1.55],
  [0.5, -0.85], [0.55, -1.1], [0.53, -1.25], [0.5, -1.35],
];
const HAND_CLOSED = HAND_OPEN.map((p, i) => {
  const closed = { 3: [-0.72, -0.8], 4: [-0.68, -1.18], 6: [-0.4, -1.35], 7: [-0.56, -1.42], 8: [-0.7, -1.21] };
  return closed[i] || p;
});

function handFrame(open, cx, cy, scale, r) {
  return HAND_OPEN.map((p, i) => {
    const c = HAND_CLOSED[i];
    const lx = c[0] + (p[0] - c[0]) * open, ly = c[1] + (p[1] - c[1]) * open;
    return {
      x: cx + (lx * scale) / DEMO_ASPECT + (r() - 0.5) * 0.002,
      y: cy + ly * scale + (r() - 0.5) * 0.002,
      z: 0,
    };
  });
}

/**
 * Sintetički test kucanja.
 * profile: 'normal' (brzo, ravnomjerno) ili 'slowing' (usporavanje, opadanje amplitude, zastoji).
 * Vraća { frames: [{t (ms), landmarks|null}], truth: broj kucanja, duration }
 */
export function makeTappingDemo(profile = 'normal', duration = 10, fps = 30) {
  const P = profile === 'normal'
    ? { f0: 4.0, slow: 0.06, ampDecay: 0.06, holds: [], seed: 7 }
    : { f0: 3.2, slow: 0.35, ampDecay: 0.45, holds: [[3.6, 0.9], [7.4, 1.1]], seed: 11 };
  const r = rng(P.seed);
  const frames = [];
  let phase = 0, truth = 0, lastT = 0;
  const total = duration + 0.6; // malo rezerve poslije kraja testa
  for (let i = 0; i * (1 / fps) <= total; i++) {
    const t = i / fps;
    const dt = t - lastT; lastT = t;
    const held = P.holds.some(([s, d]) => t >= s && t < s + d);
    const f = P.f0 * (1 - (P.slow * Math.min(t, duration)) / duration);
    const before = Math.floor(phase / (2 * Math.PI));
    if (!held) phase += 2 * Math.PI * f * dt * (0.92 + 0.16 * r());
    const after = Math.floor(phase / (2 * Math.PI));
    // kucanje = dodir prstiju: faza prolazi kroz 2πk (tada je open = 0)
    if (after > before && t <= duration) truth += after - before;
    const env = 1 - (P.ampDecay * Math.min(t, duration)) / duration;
    const open = Math.pow(0.5 - 0.5 * Math.cos(phase), 0.8) * env;
    const drop = r() < 0.02; // ~2% kadrova bez detekcije, kao u stvarnosti
    frames.push({
      t: t * 1000,
      landmarks: drop ? null : handFrame(open, 0.52 + 0.01 * Math.sin(t), 0.66, 0.2, r),
    });
  }
  return { frames, truth, duration, kind: 'hand' };
}

// ---------- Tijelo (33 tačke) ----------
const BODY = {
  0: [0.5, 0.17], 1: [0.51, 0.155], 2: [0.515, 0.155], 3: [0.52, 0.155], 4: [0.49, 0.155], 5: [0.485, 0.155],
  6: [0.48, 0.155], 7: [0.535, 0.165], 8: [0.465, 0.165], 9: [0.51, 0.19], 10: [0.49, 0.19],
  11: [0.565, 0.29], 12: [0.435, 0.29], 23: [0.545, 0.58], 24: [0.455, 0.58],
  25: [0.55, 0.76], 26: [0.45, 0.76], 27: [0.55, 0.93], 28: [0.45, 0.93],
  29: [0.55, 0.955], 30: [0.45, 0.955], 31: [0.565, 0.97], 32: [0.435, 0.97],
};

function arm(S, upperDeg, foreDeg, sign) {
  // ugao 0° = ruka visi naniže; raste prema van (sign = +1 desna strana slike)
  const L1 = 0.15, L2 = 0.14;
  const d1 = [sign * Math.sin((upperDeg * Math.PI) / 180), Math.cos((upperDeg * Math.PI) / 180)];
  const d2 = [sign * Math.sin((foreDeg * Math.PI) / 180), Math.cos((foreDeg * Math.PI) / 180)];
  const E = [S[0] + (L1 * d1[0]) / DEMO_ASPECT, S[1] + L1 * d1[1]];
  const W = [E[0] + (L2 * d2[0]) / DEMO_ASPECT, E[1] + L2 * d2[1]];
  const H = (k) => [W[0] + (k * 0.035 * d2[0]) / DEMO_ASPECT, W[1] + k * 0.035 * d2[1]];
  return { E, W, h1: H(1), h2: H(1.2), h3: H(0.8) };
}

function bodyFrame(leftUpper, leftFore, r) {
  const pts = new Array(33);
  for (const [k, v] of Object.entries(BODY)) pts[k] = v;
  const L = arm(BODY[11], leftUpper, leftFore, +1); // lijeva ruka osobe je desno na slici
  pts[13] = L.E; pts[15] = L.W; pts[17] = L.h1; pts[19] = L.h2; pts[21] = L.h3;
  const R = arm(BODY[12], 6, 6, -1);
  pts[14] = R.E; pts[16] = R.W; pts[18] = R.h1; pts[20] = R.h2; pts[22] = R.h3;
  return pts.map(([x, y]) => ({ x: x + (r() - 0.5) * 0.002, y: y + (r() - 0.5) * 0.002, z: 0, visibility: 0.98 }));
}

/**
 * Sintetička vježba: 'shoulder' (podizanje ruke u stranu) ili 'elbow' (savijanje lakta), lijeva ruka.
 * Ponavljanja imaju različit raspon; jedno ne dostiže cilj, jedno ima "trzaj" (neujednačeno).
 */
export function makeRehabDemo(exercise = 'shoulder', fps = 30) {
  const r = rng(exercise === 'shoulder' ? 21 : 33);
  const peaks = exercise === 'shoulder' ? [95, 102, 108, 80, 104, 110] : [128, 135, 112, 138, 140, 131];
  const repDur = 3.4, rest = 0.8, base = exercise === 'shoulder' ? 8 : 6;
  const frames = [];
  const total = peaks.length * (repDur + rest) + 1;
  for (let i = 0; i * (1 / fps) <= total; i++) {
    const t = i / fps;
    const k = Math.floor((t - 0.5) / (repDur + rest));
    const local = t - 0.5 - k * (repDur + rest);
    let a = base;
    if (k >= 0 && k < peaks.length && local < repDur) {
      const u = local / repDur;
      a = base + (peaks[k] - base) * (0.5 - 0.5 * Math.cos(2 * Math.PI * u));
      if (k === 4 && u > 0.3 && u < 0.5) a -= 30 * Math.sin(((u - 0.3) / 0.2) * Math.PI); // trzaj (zastoj pa nastavak)
    }
    a += (r() - 0.5) * 1.5;
    const lm = exercise === 'shoulder' ? bodyFrame(a, a, r) : bodyFrame(8, 8 + a, r);
    frames.push({ t: t * 1000, landmarks: lm });
  }
  return { frames, truth: peaks.length, duration: total, kind: 'pose', peaks };
}
