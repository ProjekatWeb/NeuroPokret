// NeuroPokret · metrics.js
// Čista matematika nad tačkama (bez DOM-a), da bi se mogla testirati i u Node-u.
// Koordinate iz MediaPipe-a su normalizovane (0–1) po širini i visini slike,
// pa x množimo odnosom širina/visina (aspect) da bi razmaci i uglovi bili u istim jedinicama.

// ---------- Indeksi tačaka ----------
export const HAND = { WRIST: 0, THUMB_TIP: 4, INDEX_TIP: 8, MIDDLE_MCP: 9 };
export const POSE_SIDES = {
  left: { shoulder: 11, elbow: 13, wrist: 15, hip: 23 },
  right: { shoulder: 12, elbow: 14, wrist: 16, hip: 24 },
};

// ---------- Osnovna statistika ----------
export const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
export function sd(a) {
  if (a.length < 2) return NaN;
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
}
/** Koeficijent varijacije u procentima (SD / prosjek · 100). */
export const cv = (a) => (a.length < 2 ? NaN : (sd(a) / mean(a)) * 100);
export function percentile(a, p) {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

// ---------- Geometrija ----------
export function dist(a, b, aspect = 1) {
  return Math.hypot((a.x - b.x) * aspect, a.y - b.y);
}

/** Ugao u tački B između vektora BA i BC, u stepenima (0–180). */
export function angleAt(A, B, C, aspect = 1) {
  const v1x = (A.x - B.x) * aspect, v1y = A.y - B.y;
  const v2x = (C.x - B.x) * aspect, v2y = C.y - B.y;
  const n = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
  if (n === 0) return NaN;
  const c = Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / n));
  return (Math.acos(c) * 180) / Math.PI;
}

// ---------- Modul A: kucanje prstima ----------

/** Normalizovana amplituda: razmak 4–8 podijeljen razmakom 0–9 (veličina šake). */
export function tapAmplitude(lm, aspect = 1) {
  const hand = dist(lm[HAND.WRIST], lm[HAND.MIDDLE_MCP], aspect);
  if (!hand) return NaN;
  return dist(lm[HAND.THUMB_TIP], lm[HAND.INDEX_TIP], aspect) / hand;
}

/** Kauzalno glađenje pokretnim prosjekom (isti filter uživo i na kraju). */
export function smooth(values, win = 3) {
  const out = new Array(values.length);
  for (let i = 0; i < values.length; i++) {
    let s = 0, n = 0;
    for (let j = Math.max(0, i - win + 1); j <= i; j++) {
      if (Number.isFinite(values[j])) { s += values[j]; n++; }
    }
    out[i] = n ? s / n : NaN;
  }
  return out;
}

/** Pragovi za prepoznavanje kucanja (histereza). Iz kalibracije ili iz samog signala. */
export function tapThresholds(values, calib) {
  let lo, hi;
  if (calib && Number.isFinite(calib.min) && Number.isFinite(calib.max) && calib.max - calib.min > 0.15) {
    lo = calib.min; hi = calib.max;
  } else {
    const v = values.filter(Number.isFinite);
    if (v.length < 5) return null;
    lo = percentile(v, 0.05); hi = percentile(v, 0.95);
  }
  const range = hi - lo;
  if (!(range > 0.15)) return null; // nema dovoljno pokreta
  return { closed: lo + 0.35 * range, open: lo + 0.65 * range, min: lo, max: hi };
}

/**
 * Prepoznaje kucanja: jedno kucanje = signal je bio iznad praga "otvoreno",
 * pa pao ispod praga "zatvoreno" (dodir prstiju).
 * samples: [{t (s), a}] — a je izglađena amplituda.
 */
export function detectTaps(samples, thr) {
  const taps = [];
  if (!thr) return taps;
  let armed = false, peak = -Infinity, peakT = 0;
  for (const s of samples) {
    if (!Number.isFinite(s.a)) continue;
    if (s.a > peak) { peak = s.a; peakT = s.t; }
    if (s.a > thr.open) armed = true;
    if (armed && s.a < thr.closed) {
      taps.push({ t: s.t, amp: peak, peakT });
      armed = false; peak = -Infinity;
    }
  }
  return taps;
}

/**
 * Sve metrike testa kucanja.
 * raw: [{t (s od početka), a (amplituda ili NaN kad nema šake)}]
 * opts: { duration (s), pauseMs, calib }
 */
export function tappingMetrics(raw, opts = {}) {
  const duration = opts.duration ?? 10;
  const pauseMs = opts.pauseMs ?? 600;
  const sm = smooth(raw.map((s) => s.a));
  const samples = raw.map((s, i) => ({ t: s.t, a: sm[i] }));
  const thr = tapThresholds(samples.map((s) => s.a), opts.calib);
  const taps = detectTaps(samples, thr);

  const times = taps.map((t) => t.t);
  const intervals = times.slice(1).map((t, i) => t - times[i]);
  const amps = taps.map((t) => t.amp);

  const third = duration / 3;
  const firstAmps = taps.filter((t) => t.t < third).map((t) => t.amp);
  const lastAmps = taps.filter((t) => t.t >= 2 * third).map((t) => t.amp);
  const firstN = taps.filter((t) => t.t < third).length;
  const lastN = taps.filter((t) => t.t >= 2 * third).length;

  // Zastoji: razmak između kucanja duži od granice (+ početak i kraj ako je pauza duga)
  const pauses = [];
  intervals.forEach((d, i) => { if (d * 1000 > pauseMs) pauses.push({ start: times[i], dur: d }); });

  const valid = raw.filter((s) => Number.isFinite(s.a)).length;
  const fps = raw.length > 1 ? (raw.length - 1) / (raw[raw.length - 1].t - raw[0].t) : NaN;

  const pct = (a, b) => (Number.isFinite(a) && Number.isFinite(b) && b !== 0 ? ((a - b) / b) * 100 : NaN);

  return {
    count: taps.length,
    frequency: taps.length / duration, // kucanja u sekundi
    meanAmplitude: mean(amps),
    rhythmCV: cv(intervals), // %
    meanInterval: mean(intervals),
    amplitudeDecrement: pct(mean(lastAmps), mean(firstAmps)), // % (negativno = opadanje)
    speedDecrement: pct(lastN, firstN), // % promjena broja kucanja zadnja vs prva trećina
    pauses: pauses.length,
    pauseList: pauses,
    detectionRate: raw.length ? (valid / raw.length) * 100 : 0,
    fps,
    thresholds: thr,
    taps,
    samples,
  };
}

// ---------- Modul B: rehabilitacija ----------

/** Uglovi ramena (abdukcija) i lakta (fleksija) za izabranu stranu. */
export function jointAngles(lm, side = 'left', aspect = 1, minVis = 0.5) {
  const s = POSE_SIDES[side];
  const pts = [s.shoulder, s.elbow, s.wrist, s.hip].map((i) => lm[i]);
  const visible = pts.every((p) => p && (p.visibility === undefined || p.visibility >= minVis));
  if (!visible) return { shoulder: NaN, elbow: NaN, visible: false };
  const [S, E, W, H] = pts;
  return {
    // rame: ugao u tački 11 između kuka (23) i lakta (13) → 0° ruka uz tijelo, 90° vodoravno
    shoulder: angleAt(H, S, E, aspect),
    // lakat: unutrašnji ugao u 13 između 11 i 15 je 180° kad je ruka ispružena;
    // prikazujemo fleksiju = 180° − unutrašnji ugao (0° ispruženo, ~150° savijeno), kao goniometar
    elbow: 180 - angleAt(S, E, W, aspect),
    elbowInner: angleAt(S, E, W, aspect),
    visible: true,
  };
}

/** Broj promjena smjera kretanja (sa histerezom), mjera ujednačenosti jednog ponavljanja. */
export function directionChanges(values, hyst = 4) {
  const v = values.filter(Number.isFinite);
  if (v.length < 2) return 0;
  let dir = 0, ext = v[0], changes = 0;
  for (const x of v) {
    if (dir === 0) {
      if (x - ext > hyst) { dir = 1; ext = x; } else if (ext - x > hyst) { dir = -1; ext = x; }
    } else if (dir === 1) {
      if (x > ext) ext = x; else if (ext - x > hyst) { dir = -1; ext = x; changes++; }
    } else {
      if (x < ext) ext = x; else if (x - ext > hyst) { dir = 1; ext = x; changes++; }
    }
  }
  return changes;
}

/**
 * Brojač ponavljanja sa dva praga (histereza):
 * ponavljanje = ugao pređe gornji prag, pa se vrati ispod donjeg.
 */
export class RepCounter {
  constructor({ lower = 30, upper = 70, target = 90 } = {}) {
    Object.assign(this, { lower, upper, target });
    this.reset();
  }
  reset() {
    this.state = 'low';
    this.reps = [];
    this.buf = [];
    this.peak = -Infinity;
  }
  /** Vraća završeno ponavljanje ili null. */
  update(t, angle) {
    if (!Number.isFinite(angle)) return null;
    if (this.state === 'low') {
      if (angle > this.lower) this.buf.push({ t, a: angle });
      else this.buf = [];
      if (angle > this.upper) {
        this.state = 'high';
        const top = this.buf.reduce((m, b) => (b.a > m.a ? b : m), this.buf[0]);
        this.peak = top.a; this.peakT = top.t;
      }
      return null;
    }
    this.buf.push({ t, a: angle });
    if (angle > this.peak) { this.peak = angle; this.peakT = t; }
    if (angle < this.lower) {
      const vals = this.buf.map((b) => b.a);
      const changes = directionChanges(vals);
      const rep = {
        n: this.reps.length + 1,
        peak: this.peak,
        peakT: this.peakT,
        start: this.buf[0].t,
        end: t,
        duration: t - this.buf[0].t,
        reachedTarget: this.peak >= this.target,
        smooth: changes <= 1, // idealno: gore pa dolje = jedna promjena smjera
        directionChanges: changes,
      };
      this.reps.push(rep);
      this.state = 'low';
      this.buf = [];
      this.peak = -Infinity;
      return rep;
    }
    return null;
  }
}

/** Sažetak vježbe i ocjena kvaliteta 0–100. */
export function rehabSummary(reps, target, series = []) {
  const peaks = reps.map((r) => r.peak);
  const durs = reps.map((r) => r.duration);
  const n = reps.length;
  const pctTarget = n ? (reps.filter((r) => r.reachedTarget).length / n) * 100 : 0;
  const pctSmooth = n ? (reps.filter((r) => r.smooth).length / n) * 100 : 0;
  const cvPeak = n > 1 ? cv(peaks) : 0;
  const consistency = Math.max(0, 1 - cvPeak / 20) * 100; // CV 0% → 100, CV ≥ 20% → 0
  const quality = n ? Math.round(0.5 * pctTarget + 0.25 * pctSmooth + 0.25 * consistency) : 0;
  const valid = series.filter((s) => Number.isFinite(s.a)).length;
  const fps = series.length > 1 ? (series.length - 1) / (series[series.length - 1].t - series[0].t) : NaN;
  return {
    count: n,
    maxRange: n ? Math.max(...peaks) : series.length ? Math.max(...series.map((s) => s.a).filter(Number.isFinite)) : NaN,
    meanPeak: mean(peaks),
    cvPeak: n > 1 ? cvPeak : NaN,
    meanDuration: mean(durs),
    pctTarget,
    pctSmooth,
    quality,
    target,
    detectionRate: series.length ? (valid / series.length) * 100 : 0,
    fps,
  };
}
