// NeuroPokret · report.js — izvještaj za ljekara/fizioterapeuta.
// Pravi se kao stranica sa stilovima za štampu; u prozoru za štampu izaberite "Sačuvaj kao PDF".
// (Tako su naša slova č, ć, đ, š, ž ispravna bez ugrađivanja fontova.)
import { lineChart } from './charts.js';
import { TESTS, fmt, fmtSigned, fmtDate, esc, metricRows, mainMetric, testLabel, dayKey } from './common.js';

function chartImage(opts, w = 900, h = 300) {
  const c = document.createElement('canvas');
  lineChart(c, { ...opts, width: w, height: h });
  return c.toDataURL('image/png');
}

export function resultChartOpts(rec) {
  const t = rec.series.t, a = rec.series.a;
  if (rec.type === 'tapping') {
    const thr = rec.metrics.thresholds;
    return {
      series: [{ x: t, y: a, color: '#0b6e69', width: 2 }],
      markers: (rec.taps || []).map((x) => ({ x: x.t, y: x.amp, color: '#d9480f' })),
      hlines: thr ? [{ y: thr.open, color: '#7c8a93', label: 'prag otvoreno' }, { y: thr.closed, color: '#7c8a93', label: 'prag zatvoreno' }] : [],
      xMin: 0, xMax: rec.settings?.duration ?? 10, yMin: 0,
      xLabel: 'vrijeme (s)', yLabel: 'amplituda (× šaka)',
    };
  }
  const s = rec.settings;
  return {
    series: [{ x: t, y: a, color: '#0b6e69', width: 2 }],
    markers: (rec.reps || []).map((r) => ({ x: r.peakT ?? r.start, y: r.peak, color: r.reachedTarget ? '#0b6e69' : '#d9480f' })),
    hlines: [
      { y: s.target, color: '#0b6e69', label: `cilj ${s.target}°`, dash: [2, 3] },
      { y: s.upper, color: '#7c8a93', label: 'gornji prag' },
      { y: s.lower, color: '#7c8a93', label: 'donji prag' },
    ],
    xMin: 0, yMin: 0, yMax: Math.max(180, ...a.filter(Number.isFinite)),
    xLabel: 'vrijeme (s)', yLabel: 'ugao (°)',
  };
}

export function progressChartOpts(records) {
  const byDay = new Map();
  for (const r of records) {
    const k = dayKey(r.date);
    if (!byDay.has(k)) byDay.set(k, []);
    byDay.get(k).push(mainMetric(r).value);
  }
  const days = [...byDay.keys()].sort();
  const vals = days.map((d) => { const v = byDay.get(d).filter(Number.isFinite); return v.reduce((s, x) => s + x, 0) / v.length; });
  const labels = days.map((d) => d.slice(8, 10) + '.' + d.slice(5, 7) + '.');
  return {
    series: [{ x: days.map((_, i) => i), y: vals, color: '#0b6e69', width: 2.5, points: true }],
    xMin: -0.3, xMax: Math.max(0.3, days.length - 0.7), yMin: 0,
    xTickFormat: (v) => (Number.isInteger(Math.round(v)) && Math.abs(v - Math.round(v)) < 1e-6 ? labels[Math.round(v)] ?? '' : ''),
    xLabel: 'dan (prosjek dnevnih mjerenja)',
    yLabel: records[0] ? mainMetric(records[0]).label + (records[0].type === 'tapping' ? '' : ' (°)') : '',
  };
}

export async function printReport(el, rec, history) {
  const L = testLabel(rec);
  const rows = metricRows(rec)
    .map(([k, v, u, note, d]) => `<tr><td>${esc(k)}</td><td><b>${fmt(v, d)}</b> ${esc(u)}</td><td>${esc(note)}</td></tr>`)
    .join('');
  const prev = history.filter((r) => r.date < rec.date).slice(-1)[0];
  let compare = '<p>Nema prethodnog mjerenja iste osobe za ovaj test.</p>';
  if (prev) {
    const cr = metricRows(prev);
    compare = `<table><tr><th>Metrika</th><th>${fmtDate(prev.date)}</th><th>${fmtDate(rec.date)}</th><th>Razlika</th></tr>` +
      metricRows(rec).slice(0, 5).map(([k, v, u, , d], i) =>
        `<tr><td>${esc(k)}</td><td>${fmt(cr[i][1], d)} ${esc(u)}</td><td>${fmt(v, d)} ${esc(u)}</td><td>${fmtSigned(v - cr[i][1], d)}</td></tr>`).join('') +
      '</table>';
  }
  const hist = history.slice(-10);
  const histRows = hist.map((r) => {
    const mm = mainMetric(r);
    return `<tr><td>${fmtDate(r.date)}</td><td>${fmt(mm.value, mm.d)}${mm.unit}</td><td>${r.type === 'tapping' ? fmt(r.metrics.rhythmCV, 1) + ' %' : fmt(r.metrics.quality, 0) + '/100'}</td><td>${r.demo ? 'demo' : 'kamera'}</td></tr>`;
  }).join('');

  const img1 = chartImage(resultChartOpts(rec));
  const img2 = hist.length > 1 ? chartImage(progressChartOpts(history), 900, 240) : null;
  const ref = rec.type === 'shoulder'
    ? 'Referentni opseg (AAOS): abdukcija ramena 0–180°.'
    : rec.type === 'elbow' ? 'Referentni opseg (AAOS): fleksija lakta 0–150°.'
    : 'Test kucanja prstima odgovara stavci 3.4 skale MDS-UPDRS (ovdje kao sopstveni protokol od 10 s).';

  el.innerHTML = `
    <div class="r-head">
      <div><h1>NeuroPokret · izvještaj o mjerenju</h1><div>${esc(TESTS[rec.type].module)} · ${esc(L.title)}</div></div>
      <div style="text-align:right;font-size:9.5pt">Izvještaj napravljen<br>${fmtDate(new Date().toISOString())}</div>
    </div>
    <table>
      <tr><th>Šifra osobe</th><td>${esc(rec.code || '—')}</td><th>Datum mjerenja</th><td>${fmtDate(rec.date)}</td></tr>
      <tr><th>Test</th><td>${esc(L.title)}</td><th>Strana</th><td>${esc(L.side)}</td></tr>
      <tr><th>Izvor</th><td>${rec.demo ? 'demo (snimljeni niz tačaka)' : 'kamera uređaja'}</td><th>Kvalitet snimka</th><td>${fmt(rec.metrics.fps, 0)} slika/s · prepoznato ${fmt(rec.metrics.detectionRate, 0)} % kadrova</td></tr>
    </table>
    <h2>Metrike</h2>
    <table><tr><th>Metrika</th><th>Vrijednost</th><th>Objašnjenje</th></tr>${rows}</table>
    <div class="avoid-break"><h2>${rec.type === 'tapping' ? 'Amplituda kroz vrijeme (tačke = prepoznata kucanja)' : 'Ugao kroz vrijeme (tačke = vrh svakog ponavljanja)'}</h2>
    <img src="${img1}" alt="grafikon"></div>
    <div class="avoid-break"><h2>Poređenje sa prethodnim mjerenjem</h2>${compare}</div>
    ${hist.length > 1 ? `<div class="avoid-break"><h2>Napredak po danima</h2><img src="${img2}" alt="napredak">
      <table><tr><th>Datum</th><th>${esc(mainMetric(rec).label)}</th><th>${rec.type === 'tapping' ? 'Ritam CV' : 'Kvalitet'}</th><th>Izvor</th></tr>${histRows}</table></div>` : ''}
    <p style="font-size:10pt">${esc(ref)}</p>
    <p style="margin-top:18px">Napomena ljekara / fizioterapeuta: ________________________________________________</p>
    <div class="r-warn"><b>NeuroPokret nije medicinski uređaj i ne postavlja dijagnozu.</b> Brojevi služe za praćenje trenda iste osobe kroz vrijeme, ne za poređenje sa drugim osobama ni za ocjenu bolesti. Video nije snimljen ni sačuvan; aplikacija je obradila samo tačke skeleta na uređaju.</div>
    <div class="r-note">Metoda: MediaPipe ${rec.type === 'tapping' ? 'Hands (21 tačka). Amplituda = razmak vrha palca (4) i kažiprsta (8) podijeljen razmakom zgloba (0) i baze srednjeg prsta (9); signal izglađen pokretnim prosjekom od 3 kadra; kucanje = prelazak praga otvoreno pa zatvoreno (histereza).' : 'Pose (33 tačke). Ugao u zglobu B između vektora BA i BC; rame: 23–11–13 (desno 24–12–14), lakat: 180° − ugao 11–13–15 (desno 12–14–16). Ponavljanje = ugao pređe gornji, pa donji prag.'}
    Ograničenja: osvjetljenje, ugao kamere, odjeća i zaklonjena šaka utiču na tačnost.</div>`;

  await Promise.all([...el.querySelectorAll('img')].map((i) => i.decode().catch(() => {})));
  window.print();
}
