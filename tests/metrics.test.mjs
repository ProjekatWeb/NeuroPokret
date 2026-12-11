// Pokretanje: node tests/metrics.test.mjs
import { tapAmplitude, tappingMetrics, jointAngles, RepCounter, rehabSummary, angleAt } from '../js/metrics.js';
import { makeTappingDemo, makeRehabDemo, DEMO_ASPECT } from '../js/demo.js';

let fail = 0;
const check = (name, ok, info = '') => { console.log(`${ok ? 'OK  ' : 'FAIL'} ${name} ${info}`); if (!ok) fail++; };

// Geometrija
check('pravi ugao', Math.abs(angleAt({ x: 1, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 1 }) - 90) < 1e-9);
check('ispružen ugao', Math.abs(angleAt({ x: -1, y: 0 }, { x: 0, y: 0 }, { x: 1, y: 0 }) - 180) < 1e-9);

// Modul A na sintetičkim nizovima sa poznatim brojem kucanja
for (const profile of ['normal', 'slowing']) {
  const d = makeTappingDemo(profile, 10);
  const raw = d.frames.filter((f) => f.t <= 10000).map((f) => ({ t: f.t / 1000, a: f.landmarks ? tapAmplitude(f.landmarks, DEMO_ASPECT) : NaN }));
  const m = tappingMetrics(raw, { duration: 10, pauseMs: 600 });
  check(`kucanje ${profile}: |app − tačno| ≤ 1`, Math.abs(m.count - d.truth) <= 1, `(app ${m.count}, tačno ${d.truth}, CV ${m.rhythmCV.toFixed(1)}%, opadanje ${m.amplitudeDecrement.toFixed(0)}%, zastoji ${m.pauses})`);
  if (profile === 'slowing') check('slowing: opadanje amplitude < −20%', m.amplitudeDecrement < -20);
  if (profile === 'slowing') check('slowing: prepoznata 2 zastoja', m.pauses === 2, `(${m.pauses})`);
  if (profile === 'normal') check('normal: bez zastoja', m.pauses === 0, `(${m.pauses})`);
}

// Modul B
for (const ex of ['shoulder', 'elbow']) {
  const d = makeRehabDemo(ex);
  const rc = ex === 'shoulder' ? new RepCounter({ lower: 30, upper: 70, target: 90 }) : new RepCounter({ lower: 30, upper: 80, target: 120 });
  const series = [];
  for (const f of d.frames) {
    const a = jointAngles(f.landmarks, 'left', DEMO_ASPECT)[ex];
    series.push({ t: f.t / 1000, a });
    rc.update(f.t / 1000, a);
  }
  const s = rehabSummary(rc.reps, rc.target, series);
  check(`${ex}: broj ponavljanja`, s.count === d.truth, `(app ${s.count}, tačno ${d.truth})`);
  const errs = rc.reps.map((r, i) => Math.abs(r.peak - d.peaks[i]));
  check(`${ex}: vrhovi uglova blizu zadatih (<8°)`, Math.max(...errs) < 8, `(max greška ${Math.max(...errs).toFixed(1)}°)`);
  check(`${ex}: trzaj prepoznat kao neujednačen`, ex !== 'shoulder' || rc.reps[4].smooth === false, `(promjene smjera: ${rc.reps.map((r) => r.directionChanges).join(',')}, kvalitet ${s.quality})`);
}
console.log(fail ? `\n${fail} test(ova) palo` : '\nSvi testovi prošli');
process.exit(fail ? 1 : 0);
