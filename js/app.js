// NeuroPokret · app.js — tri ekrana, tok mjerenja, istorija, provjera tačnosti.
import { tapAmplitude, tappingMetrics, jointAngles, RepCounter, rehabSummary, percentile, POSE_SIDES, mean, sd, cv } from './metrics.js';
import { CameraTracker, DemoPlayer, drawSkeleton } from './tracker.js';
import { makeTappingDemo, makeRehabDemo, DEMO_ASPECT } from './demo.js';
import { lineChart } from './charts.js';
import { db } from './db.js';
import { TESTS, SIDE_LABEL, fmt, fmtSigned, fmtDate, esc, metricRows, mainMetric, testLabel } from './common.js';
import { printReport, resultChartOpts, progressChartOpts } from './report.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

// ---------- Stanje ----------
const store = {
  get(k, d) { try { const v = localStorage.getItem('np.' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('np.' + k, JSON.stringify(v)); } catch { /* privatni režim */ } },
  clear() { try { Object.keys(localStorage).filter((k) => k.startsWith('np.')).forEach((k) => localStorage.removeItem(k)); } catch { /* */ } },
};

const S = {
  test: store.get('test', null),
  settings: Object.fromEntries(Object.entries(TESTS).map(([k, t]) => [k, { ...t.defaults, ...store.get('settings.' + k, {}) }])),
  demo: store.get('demo', false),
  code: store.get('code', ''),
  source: null, // 'camera' | 'demo'
  phase: 'idle', // idle | preview | calibrating | countdown | recording
  raw: [], recStart: 0, calib: null, calibBuf: [], calibStart: 0,
  rc: null, lastVal: NaN, lastLm: null, mirror: false,
  fpsTimes: [], detWin: [], frameNo: 0,
  records: [], snapshots: [], currentId: null,
};

const camera = new CameraTracker($('#video'));
const player = new DemoPlayer();
const overlay = $('#overlay');
const octx = overlay.getContext('2d');

// ---------- Pomoćno ----------
function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function say(text) {
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(String(text));
    const v = speechSynthesis.getVoices().find((x) => /^(sr|hr|bs)/i.test(x.lang));
    if (v) u.voice = v;
    u.lang = v?.lang || 'sr-RS'; u.rate = 1.1;
    speechSynthesis.speak(u);
  } catch { /* govor nije dostupan */ }
}
function stats(el, items) {
  el.innerHTML = items.map((i) => `<div class="stat ${i.hero ? 'hero' : ''}"><div class="k">${esc(i.k)}</div><div class="v">${i.v}<small>${esc(i.u || '')}</small></div></div>`).join('');
}
function setBig(msg) { const b = $('#bigMsg'); if (msg) { b.textContent = msg; b.classList.remove('hidden'); } else b.classList.add('hidden'); }
const T = () => TESTS[S.test];
const cfg = () => S.settings[S.test];

// ---------- Navigacija ----------
function showView(name) {
  $$('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view-' + name));
  if (name !== 'measure') stopAll();
  if (name === 'measure') enterMeasure();
  if (name === 'results') renderResults(S.currentId);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}
$$('.tabs button').forEach((b) => b.addEventListener('click', () => showView(b.dataset.view)));

// ---------- 1. Početni ekran ----------
$('#subject').value = S.code;
$('#subject').addEventListener('input', (e) => { S.code = e.target.value.trim().toUpperCase(); store.set('code', S.code); });
$('#demoMode').checked = S.demo;
$('#demoMode').addEventListener('change', (e) => { S.demo = e.target.checked; store.set('demo', S.demo); });

$$('.test-card').forEach((c) => c.addEventListener('click', () => selectTest(c.dataset.test, true)));

function field(label, html) { return `<div class="field"><label>${label}</label>${html}</div>`; }
function selectTest(test, scroll) {
  S.test = test; store.set('test', test);
  $$('.test-card').forEach((c) => c.classList.toggle('selected', c.dataset.test === test));
  $('#setup').classList.remove('hidden');
  $('#setupTitle').textContent = `Uputstvo: ${T().title}`;
  $('#instructions').innerHTML = T().instructions.map((i) => `<li>${esc(i)}</li>`).join('');
  const s = cfg();
  let html = '';
  if (test === 'tapping') {
    html += field('Trajanje testa', `<select data-k="duration"><option value="10">10 s</option><option value="15">15 s</option></select>`);
    html += field('Ruka', `<select data-k="hand"><option value="desna">desna</option><option value="lijeva">lijeva</option></select>`);
    html += field('Granica zastoja (ms)', `<input type="number" data-k="pauseMs" min="200" max="3000" step="50">`);
  } else {
    html += field('Strana tijela', `<select data-k="side"><option value="left">lijeva</option><option value="right">desna</option></select>`);
    html += field('Donji prag (°)', `<input type="number" data-k="lower" min="5" max="90">`);
    html += field('Gornji prag (°)', `<input type="number" data-k="upper" min="20" max="170">`);
    html += field('Ciljni ugao (°)', `<input type="number" data-k="target" min="20" max="180">`);
    html += field('Broj ponavljanja', `<input type="number" data-k="maxReps" min="1" max="30">`);
    html += field('Glasno brojanje', `<input type="checkbox" data-k="voice">`);
  }
  html += `<p class="muted" style="font-size:.85rem;margin:.6em 0 0">Pragovi su hipoteze za provjeru na volonterima; mijenjajte ih po potrebi.</p>`;
  $('#settingsFields').innerHTML = html;
  $$('#settingsFields [data-k]').forEach((el) => {
    const k = el.dataset.k;
    if (el.type === 'checkbox') el.checked = !!s[k]; else el.value = s[k];
    el.addEventListener('change', () => {
      s[k] = el.type === 'checkbox' ? el.checked : el.type === 'number' || k === 'duration' ? Number(el.value) : el.value;
      if (s.upper <= s.lower) { s.upper = s.lower + 10; }
      store.set('settings.' + test, s);
    });
  });
  if (scroll) $('#setup').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
$('#goMeasure').addEventListener('click', () => showView('measure'));

// ---------- 2. Ekran mjerenja ----------
function enterMeasure() {
  stopAll();
  if (!S.test) selectTest('tapping');
  const t = T();
  $('#mTitle').textContent = `${t.module} · ${t.title}`;
  const who = S.code ? `Šifra ${S.code}` : 'Bez šifre (upišite je na početnom ekranu)';
  const side = S.test === 'tapping' ? `${cfg().hand} ruka, ${cfg().duration} s` : `${SIDE_LABEL[cfg().side]} strana, cilj ${cfg().target}°`;
  $('#mSub').textContent = `${who} · ${side} · ${S.demo ? 'demo režim' : 'kamera'}`;

  const demoSel = $('#demoSeq');
  demoSel.classList.toggle('hidden', !S.demo);
  demoSel.innerHTML = S.test === 'tapping'
    ? '<option value="normal">Demo: ravnomjerno kucanje</option><option value="slowing">Demo: usporavanje i zastoji</option>'
    : '<option value="default">Demo: 6 ponavljanja, lijeva ruka</option>';
  $('#btnCamera').classList.toggle('hidden', S.demo);
  $('#btnCamera').disabled = false;
  $('#btnCamera').textContent = 'Uključi kameru';
  $('#btnFlip').classList.add('hidden');
  $('#btnCalib').classList.add('hidden');
  $('#btnStart').textContent = S.demo ? '▶ Pusti demo' : 'Počni test';
  $('#btnStart').disabled = !S.demo;
  $('#btnStop').classList.add('hidden');
  $('#btnSnap').classList.add('hidden');
  $('#repList').innerHTML = '';
  $('#hudMode').textContent = S.demo ? 'Demo režim' : 'Kamera isključena';
  $('#hudFps').textContent = '— FPS';
  $('#hudDetect').textContent = '—';
  $('#hint').textContent = S.demo
    ? 'Demo pušta unaprijed snimljene nizove tačaka kroz iste algoritme kao kamera.'
    : 'Kliknite „Uključi kameru". Pregledač će tražiti dozvolu; slika ostaje na uređaju.';
  S.phase = 'idle'; S.calib = null; S.raw = []; S.source = null;
  clearStage();
  renderLive();
}

function clearStage() {
  overlay.width = 640; overlay.height = 480;
  octx.fillStyle = '#0f1d24'; octx.fillRect(0, 0, 640, 480);
  $('#stage').classList.remove('mirror');
  setBig(null);
}

function stopAll() {
  player.stop(); camera.stop();
  clearInterval(S.countdownTimer);
  S.phase = 'idle';
  if ('speechSynthesis' in window) speechSynthesis.cancel();
}

$('#btnCamera').addEventListener('click', async () => {
  const btn = $('#btnCamera');
  btn.disabled = true;
  setBig('Učitavam model…');
  $('#hudMode').textContent = 'Učitavam MediaPipe…';
  try {
    await camera.start(T().kind, onFrame);
    S.source = 'camera'; S.phase = 'preview';
    S.mirror = camera.facing === 'user';
    $('#stage').classList.toggle('mirror', S.mirror);
    $('#hudMode').textContent = 'Kamera uključena · ' + (S.mirror ? 'ogledalo' : 'zadnja');
    $('#btnStart').disabled = false;
    $('#btnFlip').classList.remove('hidden');
    $('#btnCalib').classList.toggle('hidden', S.test !== 'tapping');
    btn.textContent = 'Kamera radi';
    setBig(null);
    $('#hint').textContent = S.test === 'tapping'
      ? 'Postavite šaku u kadar. Preporuka: kalibracija, pa „Počni test".'
      : 'Stanite tako da se vide rame, lakat, šaka i kuk izabrane strane.';
  } catch (e) {
    console.error(e);
    setBig(null);
    $('#hudMode').textContent = 'Kamera nije dostupna';
    $('#hint').innerHTML = `<b>Greška:</b> ${esc(e.message || e.name || e)}. Provjerite dozvolu za kameru, https vezu i internet (za prvo učitavanje modela) ili uključite demo režim na početnom ekranu.`;
    btn.disabled = false;
  }
});

$('#btnFlip').addEventListener('click', async () => {
  camera.facing = camera.facing === 'user' ? 'environment' : 'user';
  $('#btnCamera').disabled = false;
  $('#btnCamera').click();
});

$('#btnCalib').addEventListener('click', () => {
  if (S.phase !== 'preview') return;
  S.calibBuf = []; S.calibStart = performance.now(); S.phase = 'calibrating';
  setBig('Otvarajte i zatvarajte prste…');
});

function finishCalib() {
  const v = S.calibBuf;
  S.phase = 'preview';
  setBig(null);
  if (v.length < 15) { toast('Kalibracija nije uspjela: šaka nije bila dovoljno vidljiva.'); return; }
  const min = percentile(v, 0.05), max = percentile(v, 0.95);
  if (max - min < 0.15) { toast('Pokret je bio premali. Pokušajte ponovo, prste otvorite širom.'); return; }
  S.calib = { min, max };
  toast(`Kalibracija gotova: zatvoreno ≈ ${fmt(min, 2)}, otvoreno ≈ ${fmt(max, 2)} × veličine šake.`);
  $('#hint').textContent = 'Kalibrisano. Kliknite „Počni test".';
}

$('#btnStart').addEventListener('click', () => {
  if (S.demo) return startDemo();
  if (S.phase !== 'preview') return;
  S.phase = 'countdown';
  let n = 3;
  setBig(n);
  $('#btnStart').disabled = true;
  S.countdownTimer = setInterval(() => {
    n--;
    if (n > 0) { setBig(n); return; }
    clearInterval(S.countdownTimer);
    setBig('Kreni!');
    setTimeout(() => { if (S.phase === 'recording') setBig(null); }, 600);
    beginRecording(performance.now());
  }, 1000);
});

$('#btnStop').addEventListener('click', () => { if (S.phase === 'recording') finishTest(); });

$('#btnSnap').addEventListener('click', async () => {
  if (!Number.isFinite(S.lastVal)) { toast('Ugao trenutno nije izmjeren (zglobovi nisu vidljivi).'); return; }
  await db.add('snapshots', { date: new Date().toISOString(), code: S.code, joint: S.test, side: cfg().side, appAngle: Math.round(S.lastVal * 10) / 10, refAngle: null, demo: S.source === 'demo' });
  toast(`Zabilježeno: ${fmt(S.lastVal, 1)}°. Uporedni ugao sa fotografije upišite u Rezultati → Provjera tačnosti.`);
});

function beginRecording(t0) {
  S.raw = []; S.recStart = t0; S.phase = 'recording';
  if (S.test !== 'tapping') {
    const c = cfg();
    S.rc = new RepCounter({ lower: c.lower, upper: c.upper, target: c.target });
    $('#btnSnap').classList.remove('hidden');
  }
  $('#repList').innerHTML = '';
  $('#btnStop').classList.toggle('hidden', S.test === 'tapping');
  $('#btnStart').disabled = true;
}

function startDemo() {
  stopAll();
  const seqName = $('#demoSeq').value;
  const seq = S.test === 'tapping' ? makeTappingDemo(seqName, cfg().duration) : makeRehabDemo(S.test);
  S.source = 'demo'; S.mirror = false; S.calib = null;
  S.demoSeq = seqName; S.demoTruth = seq.truth;
  $('#stage').classList.remove('mirror');
  $('#hudMode').textContent = 'Demo: snimljeni niz tačaka';
  if (S.test !== 'tapping') { const c = cfg(); c.side = 'left'; } // demo niz je za lijevu ruku
  beginRecording(0);
  player.start(seq, DEMO_ASPECT, onFrame, () => { if (S.phase === 'recording') finishTest(); });
}

// ---------- Obrada svakog kadra ----------
function onFrame(f) {
  S.frameNo++;
  S.fpsTimes.push(f.t);
  while (S.fpsTimes.length && f.t - S.fpsTimes[0] > 1000) S.fpsTimes.shift();
  S.detWin.push(f.landmarks ? 1 : 0);
  if (S.detWin.length > 30) S.detWin.shift();

  const lm = f.landmarks;
  let val = NaN, extra = null;
  if (lm && T().kind === 'hand') val = tapAmplitude(lm, f.aspect);
  if (lm && T().kind === 'pose') {
    extra = jointAngles(lm, cfg().side, f.aspect);
    val = extra[S.test];
  }
  S.lastVal = val; S.lastLm = lm;
  draw(f, val);

  if (S.frameNo % 10 === 0) updateHud(f, lm, extra);

  if (S.phase === 'calibrating') {
    if (Number.isFinite(val)) S.calibBuf.push(val);
    if (f.t - S.calibStart >= 3000) finishCalib();
    return;
  }
  if (S.phase !== 'recording') return;

  const t = f.demo ? f.rel / 1000 : (f.t - S.recStart) / 1000;
  if (t < 0) return;
  if (S.test === 'tapping') {
    const dur = cfg().duration;
    if (t > dur) return finishTest();
    S.raw.push({ t, a: val });
    if (S.frameNo % 3 === 0) renderLive();
  } else {
    S.raw.push({ t, a: val });
    const rep = S.rc.update(t, val);
    if (rep) {
      if (cfg().voice) say(rep.n);
      renderReps();
    }
    if (S.frameNo % 3 === 0 || rep) renderLive();
    if (S.rc.reps.length >= cfg().maxReps || t >= 60) finishTest();
  }
}

function draw(f, val) {
  if (overlay.width !== f.width || overlay.height !== f.height) { overlay.width = f.width; overlay.height = f.height; }
  const w = overlay.width, h = overlay.height;
  octx.clearRect(0, 0, w, h);
  if (f.demo) {
    octx.fillStyle = '#13242c'; octx.fillRect(0, 0, w, h);
    octx.strokeStyle = 'rgba(255,255,255,0.05)'; octx.lineWidth = 1;
    for (let x = 0; x < w; x += 40) { octx.beginPath(); octx.moveTo(x, 0); octx.lineTo(x, h); octx.stroke(); }
    for (let y = 0; y < h; y += 40) { octx.beginPath(); octx.moveTo(0, y); octx.lineTo(w, y); octx.stroke(); }
    octx.fillStyle = 'rgba(255,255,255,0.45)'; octx.font = '14px system-ui'; octx.fillText('DEMO · snimljeni niz tačaka, bez kamere', 14, h - 14);
  }
  const lm = f.landmarks;
  if (!lm) return;
  const kind = T().kind;
  let hi = [], hiE = [], labelAt = null, label = '';
  if (kind === 'hand') {
    hi = [0, 4, 8, 9]; hiE = [[4, 8], [0, 9]];
    labelAt = { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 };
    label = Number.isFinite(val) ? fmt(val, 2) + '×' : '';
  } else {
    const s = POSE_SIDES[cfg().side];
    const pts = S.test === 'shoulder' ? [s.hip, s.shoulder, s.elbow] : [s.shoulder, s.elbow, s.wrist];
    hi = pts; hiE = [[pts[0], pts[1]], [pts[1], pts[2]]];
    labelAt = lm[pts[1]];
    label = Number.isFinite(val) ? Math.round(val) + '°' : '';
  }
  drawSkeleton(octx, lm, kind, w, h, hi, hiE);
  if (label && labelAt) {
    const x = labelAt.x * w + (S.mirror ? -18 : 18), y = labelAt.y * h - 12;
    octx.save(); octx.translate(x, y); if (S.mirror) octx.scale(-1, 1);
    octx.font = 'bold 22px system-ui'; octx.lineWidth = 5; octx.strokeStyle = 'rgba(0,0,0,.6)'; octx.fillStyle = '#ffb703';
    octx.textAlign = S.mirror ? 'right' : 'left';
    octx.strokeText(label, 0, 0); octx.fillText(label, 0, 0);
    octx.restore();
  }
}

function updateHud(f, lm, extra) {
  const fps = S.fpsTimes.length > 1 ? (S.fpsTimes.length - 1) / ((S.fpsTimes[S.fpsTimes.length - 1] - S.fpsTimes[0]) / 1000) : 0;
  const fpsEl = $('#hudFps');
  fpsEl.textContent = `${Math.round(fps)} FPS`;
  fpsEl.className = 'pill ' + (fps >= 15 ? 'ok' : 'bad');
  const det = (S.detWin.reduce((s, v) => s + v, 0) / S.detWin.length) * 100;
  const dEl = $('#hudDetect');
  dEl.textContent = `${T().kind === 'hand' ? 'šaka' : 'tijelo'} ${Math.round(det)} %`;
  dEl.className = 'pill ' + (det >= 85 ? 'ok' : 'bad');
  if (S.phase === 'recording' || S.source === 'demo') return;
  let hint = '';
  if (!lm) hint = T().kind === 'hand' ? 'Šaka nije pronađena: podignite je u kadar, dlanom prema kameri.' : 'Tijelo nije pronađeno: odmaknite se od kamere.';
  else if (T().kind === 'hand') {
    const xs = lm.map((p) => p.x), ys = lm.map((p) => p.y);
    const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * 100;
    hint = size < 12 ? `Šaka je mala u kadru (${Math.round(size)} %): približite je kameri.`
      : size > 70 ? 'Šaka je preblizu: udaljite je malo od kamere.'
      : `Šaka zauzima oko ${Math.round(size)} % kadra. U redu.`;
  } else if (extra && !extra.visible) hint = 'Ne vide se rame, lakat, šaka i kuk izabrane strane. Odmaknite se ili okrenite.';
  else hint = 'Zglobovi su vidljivi. Možete početi test.';
  if (fps && fps < 15) hint += ' Malo slika u sekundi: zatvorite druge kartice ili pojačajte svjetlo.';
  $('#hint').textContent = hint;
}

// ---------- Prikaz uživo ----------
function renderLive() {
  const el = $('#liveStats'), chart = $('#liveChart');
  if (S.test === 'tapping') {
    const dur = cfg().duration;
    const m = tappingMetrics(S.raw, { duration: dur, pauseMs: cfg().pauseMs, calib: S.calib });
    const tNow = S.raw.length ? S.raw[S.raw.length - 1].t : 0;
    const elapsed = Math.max(tNow, 0.001);
    stats(el, [
      { k: 'Broj kucanja', v: m.count, hero: true },
      { k: 'Preostalo', v: fmt(Math.max(0, dur - tNow), 1), u: ' s' },
      { k: 'Frekvencija', v: fmt(S.phase === 'recording' ? m.count / elapsed : m.frequency, 2), u: ' /s' },
      { k: 'Amplituda sada', v: fmt(S.lastVal, 2), u: ' ×' },
      { k: 'Ritam (CV)', v: fmt(m.rhythmCV, 1), u: ' %' },
      { k: 'Zastoji', v: m.pauses },
    ]);
    $('#liveChartTitle').textContent = 'Amplituda (razmak 4–8 / razmak 0–9) kroz vrijeme · tačke = kucanja';
    lineChart(chart, {
      series: [{ x: m.samples.map((s) => s.t), y: m.samples.map((s) => s.a), color: '#0b6e69' }],
      markers: m.taps.map((t) => ({ x: t.t, y: t.amp })),
      hlines: m.thresholds ? [{ y: m.thresholds.open, color: '#9aa6ae' }, { y: m.thresholds.closed, color: '#9aa6ae' }] : [],
      xMin: 0, xMax: dur, yMin: 0, xLabel: 'vrijeme (s)',
    });
  } else {
    const c = cfg();
    const reps = S.rc ? S.rc.reps : [];
    const sum = rehabSummary(reps, c.target, S.raw);
    stats(el, [
      { k: `Ugao: ${TESTS[S.test].joint}`, v: Number.isFinite(S.lastVal) ? Math.round(S.lastVal) : '—', u: '°', hero: true },
      { k: 'Ponavljanja', v: `${reps.length}<small>/${c.maxReps}</small>` },
      { k: 'Najveći raspon', v: fmt(sum.maxRange, 0), u: '°' },
      { k: 'Cilj', v: c.target, u: '°' },
      { k: 'Kvalitet', v: reps.length ? sum.quality : '—', u: reps.length ? '/100' : '' },
    ]);
    $('#liveChartTitle').textContent = 'Ugao kroz vrijeme (posljednjih 20 s)';
    const tEnd = S.raw.length ? S.raw[S.raw.length - 1].t : 0;
    const win = S.raw.filter((s) => s.t >= tEnd - 20);
    lineChart(chart, {
      series: [{ x: win.map((s) => s.t), y: win.map((s) => s.a), color: '#0b6e69' }],
      markers: reps.filter((r) => r.peakT >= tEnd - 20).map((r) => ({ x: r.peakT, y: r.peak, color: r.reachedTarget ? '#0b6e69' : '#d9480f' })),
      hlines: [{ y: c.target, color: '#0b6e69', label: 'cilj', dash: [2, 3] }, { y: c.upper, color: '#9aa6ae' }, { y: c.lower, color: '#9aa6ae' }],
      xMin: Math.max(0, tEnd - 20), xMax: Math.max(20, tEnd), yMin: 0, yMax: 180, xLabel: 'vrijeme (s)',
    });
  }
}

function renderReps() {
  $('#repList').innerHTML = S.rc.reps.map((r) =>
    `<span class="rep ${r.reachedTarget ? '' : 'miss'}" title="${r.smooth ? 'ujednačen' : 'neujednačen'} pokret">#${r.n} · ${Math.round(r.peak)}°${r.smooth ? '' : ' ~'}</span>`).join('');
}

// ---------- Kraj testa i čuvanje ----------
async function finishTest() {
  if (S.phase !== 'recording') return;
  S.phase = S.source === 'camera' ? 'preview' : 'idle';
  player.stop();
  $('#btnStop').classList.add('hidden');
  $('#btnSnap').classList.add('hidden');
  $('#btnStart').disabled = false;
  setBig('Gotovo ✓');
  setTimeout(() => setBig(null), 900);

  const c = { ...cfg() };
  const r3 = (v, d = 3) => (Number.isFinite(v) ? Math.round(v * 10 ** d) / 10 ** d : null);
  let rec;
  if (S.test === 'tapping') {
    const m = tappingMetrics(S.raw, { duration: c.duration, pauseMs: c.pauseMs, calib: S.calib });
    const { samples, taps, pauseList, ...metrics } = m;
    rec = {
      type: 'tapping', metrics, calib: S.calib,
      series: { t: samples.map((s) => r3(s.t)), a: samples.map((s) => r3(s.a)) },
      taps: taps.map((t) => ({ t: r3(t.t), amp: r3(t.amp) })), pauses: pauseList,
    };
  } else {
    const metrics = rehabSummary(S.rc.reps, c.target, S.raw);
    rec = {
      type: S.test, metrics,
      series: { t: S.raw.map((s) => r3(s.t, 2)), a: S.raw.map((s) => r3(s.a, 1)) },
      reps: S.rc.reps,
    };
  }
  Object.assign(rec, {
    date: new Date().toISOString(), code: S.code || '', settings: c,
    demo: S.source === 'demo', demoSeq: S.source === 'demo' ? S.demoSeq : null,
    demoTruth: S.source === 'demo' ? S.demoTruth : null, manualCount: null,
  });
  // series: null vrijednosti nazad u NaN pri crtanju
  try {
    S.currentId = await db.add('measurements', rec);
    toast('Mjerenje je sačuvano u ovom pregledaču.');
  } catch (e) {
    console.error(e); toast('Čuvanje nije uspjelo (IndexedDB nedostupan?). Rezultat je prikazan, ali nije sačuvan.');
    S.records.push({ ...rec, id: -1 }); S.currentId = -1;
  }
  setTimeout(() => showView('results'), 1100);
}

// ---------- 3. Rezultati ----------
const fixSeries = (r) => ({ ...r, series: { t: r.series.t, a: r.series.a.map((v) => (v === null ? NaN : v)) } });

async function loadAll() {
  try {
    S.records = (await db.all('measurements')).map(fixSeries).sort((a, b) => a.date.localeCompare(b.date));
    S.snapshots = (await db.all('snapshots')).sort((a, b) => a.date.localeCompare(b.date));
  } catch (e) { console.error(e); S.records = S.records || []; S.snapshots = []; }
}

async function renderResults(id) {
  await loadAll();
  const recs = S.records;
  const sel = $('#resultSelect');
  sel.innerHTML = [...recs].reverse().map((r) =>
    `<option value="${r.id}">${fmtDate(r.date)} · ${esc(r.code || 'bez šifre')} · ${esc(TESTS[r.type].title)}${r.demo ? ' (demo)' : ''}</option>`).join('');
  const rec = recs.find((r) => r.id === id) || recs[recs.length - 1];
  $('#resultEmpty').classList.toggle('hidden', !!rec);
  $('#resultCard').classList.toggle('hidden', !rec);
  $('#btnPdf').disabled = !rec;
  sel.classList.toggle('hidden', !rec);
  if (rec) { S.currentId = rec.id; sel.value = rec.id; renderResultCard(rec); }

  // filteri istorije
  const codes = [...new Set(recs.map((r) => r.code || ''))];
  const hc = $('#hCode');
  const prevCode = hc.value || (rec ? rec.code : S.code) || '__all';
  hc.innerHTML = '<option value="__all">Sve šifre</option>' + codes.map((c) => `<option value="${esc(c)}">${esc(c || 'bez šifre')}</option>`).join('');
  hc.value = codes.includes(prevCode) || prevCode === '__all' ? prevCode : '__all';
  if (rec && !$('#hType').dataset.touched) $('#hType').value = rec.type;
  renderHistory();
  renderValidation();
}

function renderResultCard(rec) {
  const L = testLabel(rec);
  $('#rTitle').textContent = `${TESTS[rec.type].module} · ${L.title}`;
  $('#rMeta').innerHTML = `${fmtDate(rec.date)} · šifra <b>${esc(rec.code || '—')}</b> · ${esc(L.side)} ${rec.demo ? '<span class="badge">demo</span>' : ''}`;
  const rows = metricRows(rec);
  stats($('#rStats'), rows.map(([k, v, u, , d], i) => ({ k, v: fmt(v, d), u: u ? ' ' + u : '', hero: i === 0 })));
  $('#rChartTitle').textContent = rec.type === 'tapping' ? 'Amplituda kroz vrijeme · narandžaste tačke = prepoznata kucanja' : 'Ugao kroz vrijeme · tačke = vrh svakog ponavljanja (narandžasto = cilj nije dostignut)';
  lineChart($('#rChart'), resultChartOpts(rec));

  const same = S.records.filter((r) => r.type === rec.type && (r.code || '') === (rec.code || '') && r.date < rec.date);
  const prev = same[same.length - 1];
  if (prev) {
    const pr = metricRows(prev);
    const parts = rows.slice(0, rec.type === 'tapping' ? 5 : 3).map(([k, v, u, , d], i) => `${k}: ${fmt(pr[i][1], d)} → <b>${fmt(v, d)}</b>${u === '%' || u === '°' ? ' ' + u : ''} (${fmtSigned(v - pr[i][1], d)})`);
    $('#rCompare').innerHTML = `<b>Poređenje sa prethodnim mjerenjem (${fmtDate(prev.date)}):</b><br>${parts.join(' · ')}<br><span class="muted">Aplikacija prikazuje trend iste osobe i ne ocjenjuje bolest.</span>`;
  } else {
    $('#rCompare').innerHTML = '<span class="muted">Ovo je prvo mjerenje ove osobe za ovaj test; poređenje će se pojaviti poslije sljedećeg.</span>';
  }
  const w = [];
  if (Number.isFinite(rec.metrics.fps) && rec.metrics.fps < 15) w.push(`Prosječno ${fmt(rec.metrics.fps, 0)} slika u sekundi (ispod 15): rezultat može biti nepouzdan.`);
  if (rec.metrics.detectionRate < 85) w.push(`${rec.type === 'tapping' ? 'Šaka' : 'Tijelo'} prepoznato u samo ${fmt(rec.metrics.detectionRate, 0)} % kadrova.`);
  if (rec.type === 'tapping' && !rec.metrics.thresholds) w.push('Nije prepoznat dovoljno širok pokret prstiju; ponovite test sa kalibracijom.');
  if (rec.type !== 'tapping' && rec.metrics.count === 0) w.push('Nije prepoznato nijedno ponavljanje; provjerite pragove i vidljivost zglobova.');
  $('#rWarnings').innerHTML = w.map((x) => '⚠ ' + esc(x)).join('<br>');
}

$('#resultSelect').addEventListener('change', (e) => { const r = S.records.find((x) => x.id === Number(e.target.value)); if (r) { S.currentId = r.id; renderResultCard(r); } });
$('#btnDeleteOne').addEventListener('click', async () => {
  if (!S.currentId || !confirm('Obrisati ovo mjerenje? Ovo se ne može vratiti.')) return;
  await db.remove('measurements', S.currentId); S.currentId = null; toast('Mjerenje obrisano.'); renderResults(null);
});
$('#btnPdf').addEventListener('click', async () => {
  const rec = S.records.find((r) => r.id === S.currentId);
  if (!rec) return;
  const hist = S.records.filter((r) => r.type === rec.type && (r.code || '') === (rec.code || '') && r.date <= rec.date);
  toast('U prozoru za štampu izaberite „Sačuvaj kao PDF".', 4000);
  await printReport($('#report'), rec, hist);
});

function historyRecords() {
  const code = $('#hCode').value, type = $('#hType').value;
  return S.records.filter((r) => r.type === type && (code === '__all' || (r.code || '') === code));
}
function renderHistory() {
  const list = historyRecords();
  const chart = $('#hChart');
  if (list.length) {
    lineChart(chart, progressChartOpts(list));
  } else {
    lineChart(chart, { series: [{ x: [], y: [] }], xMin: 0, xMax: 1, yMin: 0, yMax: 1 });
  }
  const type = $('#hType').value;
  $('#hTable').innerHTML = `<tr><th>Datum</th><th>Šifra</th><th>${type === 'tapping' ? 'Kucanja' : 'Najveći raspon'}</th><th>${type === 'tapping' ? 'Amplituda' : 'Ponavljanja'}</th><th>${type === 'tapping' ? 'Ritam CV' : 'Kvalitet'}</th><th>${type === 'tapping' ? 'Zastoji' : 'Cilj dostignut'}</th><th></th></tr>` +
    (list.length ? [...list].reverse().map((r) => {
      const m = r.metrics;
      const cells = type === 'tapping'
        ? [m.count, fmt(m.meanAmplitude, 2) + ' ×', fmt(m.rhythmCV, 1) + ' %', m.pauses]
        : [fmt(m.maxRange, 0) + '°', m.count, m.quality + '/100', fmt(m.pctTarget, 0) + ' %'];
      return `<tr class="click" data-id="${r.id}"><td>${fmtDate(r.date)}</td><td>${esc(r.code || '—')}</td>${cells.map((c) => `<td>${c}</td>`).join('')}<td>${r.demo ? '<span class="badge">demo</span>' : ''}</td></tr>`;
    }).join('') : '<tr><td colspan="7" class="muted">Nema mjerenja za ovaj izbor.</td></tr>');
  $$('#hTable tr.click').forEach((tr) => tr.addEventListener('click', () => {
    const r = S.records.find((x) => x.id === Number(tr.dataset.id));
    if (r) { S.currentId = r.id; $('#resultSelect').value = r.id; renderResultCard(r); window.scrollTo({ top: 0, behavior: 'smooth' }); }
  }));
  renderRepeatability();
}
$('#hCode').addEventListener('change', renderHistory);
$('#hType').addEventListener('change', (e) => { e.target.dataset.touched = '1'; renderHistory(); });

// ---------- Provjera tačnosti ----------
function renderValidation() {
  // Kucanje
  const taps = S.records.filter((r) => r.type === 'tapping');
  $('#vTap').innerHTML = '<tr><th>Datum</th><th>Šifra</th><th>Aplikacija</th><th>Ručno</th><th>Razlika</th></tr>' +
    (taps.length ? taps.map((r) => {
      const diff = Number.isFinite(r.manualCount) ? r.metrics.count - r.manualCount : NaN;
      return `<tr><td>${fmtDate(r.date)}${r.demo ? '<span class="badge">demo</span>' : ''}</td><td>${esc(r.code || '—')}</td><td>${r.metrics.count}</td>
        <td><input type="number" min="0" max="200" data-id="${r.id}" value="${Number.isFinite(r.manualCount) ? r.manualCount : ''}" placeholder="${r.demoTruth ?? ''}" title="${r.demoTruth != null ? 'Sintetički tačan broj: ' + r.demoTruth : ''}"></td>
        <td class="${Math.abs(diff) <= 1 ? 'good' : Number.isFinite(diff) ? 'bad' : ''}">${fmtSigned(diff, 0)}</td></tr>`;
    }).join('') : '<tr><td colspan="5" class="muted">Još nema testova kucanja.</td></tr>');
  $$('#vTap input').forEach((inp) => inp.addEventListener('change', async () => {
    const r = S.records.find((x) => x.id === Number(inp.dataset.id));
    const v = inp.value === '' ? null : Number(inp.value);
    const raw = await db.get('measurements', r.id);
    raw.manualCount = v; await db.put('measurements', raw);
    r.manualCount = v; renderValidation();
  }));
  const pairs = taps.filter((r) => Number.isFinite(r.manualCount)).map((r) => r.metrics.count - r.manualCount);
  $('#vTapSum').innerHTML = pairs.length
    ? `n = ${pairs.length} · prosječna apsolutna razlika <b>${fmt(mean(pairs.map(Math.abs)), 2)}</b> kucanja · najveća ${Math.max(...pairs.map(Math.abs))} · u granici ±1: <b class="${pairs.every((d) => Math.abs(d) <= 1) ? 'good' : 'bad'}">${fmt((pairs.filter((d) => Math.abs(d) <= 1).length / pairs.length) * 100, 0)} %</b> (cilj: razlika najviše 1 kucanje)`
    : 'Upišite ručno prebrojana kucanja u kolonu „Ručno". Za demo nizove placeholder pokazuje tačan sintetički broj.';

  // Uglovi
  const snaps = S.snapshots;
  $('#vAng').innerHTML = '<tr><th>Datum</th><th>Šifra</th><th>Zglob</th><th>Aplikacija</th><th>Fotografija</th><th>Greška</th><th></th></tr>' +
    (snaps.length ? snaps.map((s) => {
      const err = Number.isFinite(s.refAngle) ? s.appAngle - s.refAngle : NaN;
      return `<tr><td>${fmtDate(s.date)}</td><td>${esc(s.code || '—')}</td><td>${s.joint === 'shoulder' ? 'rame' : 'lakat'}</td><td>${fmt(s.appAngle, 1)}°</td>
        <td><input type="number" min="0" max="180" step="0.5" data-sid="${s.id}" value="${Number.isFinite(s.refAngle) ? s.refAngle : ''}"></td>
        <td>${fmtSigned(err, 1)}${Number.isFinite(err) ? '°' : ''}</td><td><button class="btn ghost small" data-del="${s.id}" title="Obriši">✕</button></td></tr>`;
    }).join('') : '<tr><td colspan="7" class="muted">Tokom vježbe kliknite „📐 Zabilježi ugao" u trenutku kad fotografišete pozu.</td></tr>');
  $$('#vAng input').forEach((inp) => inp.addEventListener('change', async () => {
    const s = S.snapshots.find((x) => x.id === Number(inp.dataset.sid));
    s.refAngle = inp.value === '' ? null : Number(inp.value);
    await db.put('snapshots', s); renderValidation();
  }));
  $$('#vAng [data-del]').forEach((b) => b.addEventListener('click', async () => {
    await db.remove('snapshots', Number(b.dataset.del)); await loadAll(); renderValidation();
  }));
  const errs = snaps.filter((s) => Number.isFinite(s.refAngle)).map((s) => s.appAngle - s.refAngle);
  $('#vAngSum').innerHTML = errs.length
    ? `n = ${errs.length} · prosječna apsolutna greška <b>${fmt(mean(errs.map(Math.abs)), 1)}°</b> · sistematsko odstupanje ${fmtSigned(mean(errs), 1)}° · najveća ${fmt(Math.max(...errs.map(Math.abs)), 1)}°`
    : 'Upišite ugao izmjeren na fotografiji (npr. goniometrom ili u programu za uglove).';
}

function renderRepeatability() {
  const list = historyRecords().slice(-3);
  if (list.length < 3) { $('#vRep').textContent = 'Potrebna su bar 3 mjerenja iste osobe i testa (izaberite šifru i test u istoriji iznad).'; return; }
  const mm = list.map((r) => mainMetric(r));
  const vals = mm.map((m) => m.value);
  $('#vRep').innerHTML = `${esc(mm[0].label)}: ${vals.map((v) => fmt(v, mm[0].d)).join(' · ')} → prosjek <b>${fmt(mean(vals), 1)}</b>, SD ${fmt(sd(vals), 2)}, CV <b>${fmt(cv(vals), 1)} %</b>, raspon ${fmt(Math.max(...vals) - Math.min(...vals), 1)}${mm[0].unit}`;
}

// ---------- Izvoz i brisanje ----------
$('#btnCsv').addEventListener('click', () => {
  const q = (v) => (v === null || v === undefined || (typeof v === 'number' && !Number.isFinite(v)) ? '' : typeof v === 'number' ? String(Math.round(v * 1000) / 1000) : `"${String(v).replace(/"/g, '""')}"`);
  const head = ['id', 'datum', 'sifra', 'test', 'strana_ruka', 'demo', 'broj', 'frekvencija', 'amplituda', 'ritam_cv', 'promjena_amplitude', 'promjena_brzine', 'zastoji', 'najveci_raspon', 'prosjecni_vrh', 'dostignut_cilj', 'ujednacen', 'kvalitet', 'fps', 'detekcija', 'rucno_brojanje', 'demo_tacno'];
  const rows = S.records.map((r) => {
    const m = r.metrics;
    return [r.id, r.date, r.code, r.type, r.type === 'tapping' ? r.settings.hand : r.settings.side, r.demo ? 1 : 0, m.count, m.frequency, m.meanAmplitude, m.rhythmCV, m.amplitudeDecrement, m.speedDecrement, m.pauses, m.maxRange, m.meanPeak, m.pctTarget, m.pctSmooth, m.quality, m.fps, m.detectionRate, r.manualCount, r.demoTruth].map(q).join(',');
  });
  const snapHead = ['id', 'datum', 'sifra', 'zglob', 'ugao_aplikacija', 'ugao_fotografija'];
  const snapRows = S.snapshots.map((s) => [s.id, s.date, s.code, s.joint, s.appAngle, s.refAngle].map(q).join(','));
  const csv = '﻿' + [head.join(','), ...rows, '', snapHead.join(','), ...snapRows].join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `neuropokret-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
});

$('#btnWipe').addEventListener('click', async () => {
  if (!confirm('Obrisati SVA mjerenja, zabilježene uglove i podešavanja iz ovog pregledača? Ovo se ne može vratiti.')) return;
  await db.wipe(); store.clear();
  S.records = []; S.snapshots = []; S.currentId = null;
  toast('Svi podaci su obrisani.');
  renderResults(null);
});

// ---------- Start ----------
if (S.test) selectTest(S.test, false);
window.addEventListener('pagehide', stopAll);
document.addEventListener('visibilitychange', () => {
  // kamera se gasi kad korisnik napusti karticu (privatnost i baterija)
  if (document.hidden && S.source === 'camera' && S.phase !== 'recording' && $('#view-measure').classList.contains('active')) enterMeasure();
});
