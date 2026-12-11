// NeuroPokret · common.js — opisi testova, formatiranje i redovi metrika (dijele ih ekran i izvještaj).

export const TESTS = {
  tapping: {
    title: 'Kucanje prstima',
    module: 'Modul A',
    kind: 'hand',
    instructions: [
      'Sjedite i oslonite lakat. Podignite šaku ispred kamere na 40–60 cm, dlanom okrenutim prema kameri, tako da se cijela šaka vidi.',
      'Svjetlo neka bude spreda i ravnomjerno; izbjegavajte pozadinu boje kože i jako svjetlo iza leđa.',
      'Kalibracija (preporučeno): 3 sekunde nekoliko puta polako potpuno otvorite i zatvorite palac i kažiprst. Tako aplikacija postavi pragove za vašu šaku.',
      'Poslije odbrojavanja kucajte vrhom kažiprsta o vrh palca što brže i što šire, sve do kraja testa.',
      'Ostale prste držite mirno i ne izlazite iz kadra. Test traje 10 sekundi (može i 15).',
    ],
    defaults: { duration: 10, pauseMs: 600, hand: 'desna' },
  },
  shoulder: {
    title: 'Podizanje ruke u stranu',
    module: 'Modul B',
    kind: 'pose',
    joint: 'Rame (abdukcija)',
    instructions: [
      'Stanite licem prema kameri, 2–3 m od nje, tako da se vidi tijelo bar do kukova (kuk je potreban za ugao ramena: tačke 23, 11, 13).',
      'Počnite sa rukom uz tijelo, laktom ispruženim i dlanom okrenutim naprijed.',
      'Polako podignite ruku u stranu što više možete (ili do cilja) i spustite je. Jedno ponavljanje = ugao pređe gornji, pa donji prag.',
      'Aplikacija broji ponavljanja naglas. Test se završava poslije zadatog broja ponavljanja, dugmetom Završi ili poslije 60 s.',
    ],
    defaults: { side: 'left', lower: 30, upper: 70, target: 90, maxReps: 10, voice: true },
  },
  elbow: {
    title: 'Savijanje lakta',
    module: 'Modul B',
    kind: 'pose',
    joint: 'Lakat (fleksija)',
    instructions: [
      'Stanite tako da se rame, lakat i šaka izabrane ruke jasno vide, a da se lakat savija u ravni ekrana (bočno prema kameri ili sa rukom malo odmaknutom u stranu), ne prema kameri.',
      'Nadlaktica miruje uz tijelo; ruka počinje ispružena (0°).',
      'Savijte lakat što više možete, pa ga potpuno ispružite. Ugao se računa iz tačaka 11, 13 i 15 (lijeva) ili 12, 14 i 16 (desna).',
      'Aplikacija broji ponavljanja naglas. Test se završava poslije zadatog broja ponavljanja, dugmetom Završi ili poslije 60 s.',
    ],
    defaults: { side: 'left', lower: 30, upper: 80, target: 120, maxReps: 10, voice: true },
  },
};

export const SIDE_LABEL = { left: 'lijeva', right: 'desna' };

export function fmt(v, d = 1) {
  return Number.isFinite(v) ? v.toFixed(d).replace('.', ',') : '—';
}
export function fmtSigned(v, d = 1) {
  return Number.isFinite(v) ? (v > 0 ? '+' : '') + fmt(v, d) : '—';
}
export function fmtDate(iso, withTime = true) {
  const d = new Date(iso);
  const p = (n) => String(n).padStart(2, '0');
  const s = `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}.`;
  return withTime ? `${s} ${p(d.getHours())}:${p(d.getMinutes())}` : s;
}
export function dayKey(iso) {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Glavna metrika testa (za istoriju i napredak po danima). */
export function mainMetric(rec) {
  return rec.type === 'tapping'
    ? { label: 'Broj kucanja', value: rec.metrics.count, unit: '', d: 0 }
    : { label: 'Najveći raspon', value: rec.metrics.maxRange, unit: '°', d: 0 };
}

/** Redovi metrika: [naziv, vrijednost, jedinica, objašnjenje, broj decimala]. */
export function metricRows(rec) {
  const m = rec.metrics, s = rec.settings || {};
  if (rec.type === 'tapping') {
    return [
      ['Broj kucanja', m.count, '', `u ${s.duration ?? 10} s`, 0],
      ['Frekvencija', m.frequency, '/s', 'kucanja u sekundi', 2],
      ['Prosječna amplituda', m.meanAmplitude, '×', 'razmak tačaka 4–8 / razmak 0–9 (veličina šake)', 2],
      ['Ritam (CV razmaka)', m.rhythmCV, '%', 'koeficijent varijacije razmaka između kucanja; niže = pravilnije', 1],
      ['Promjena amplitude', m.amplitudeDecrement, '%', 'posljednja naspram prve trećine testa; negativno = opadanje', 0],
      ['Promjena brzine', m.speedDecrement, '%', 'broj kucanja u posljednjoj naspram prve trećine', 0],
      ['Zastoji', m.pauses, '', `pauze duže od ${s.pauseMs ?? 600} ms`, 0],
    ];
  }
  return [
    ['Ponavljanja', m.count, '', 'ugao pređe gornji, pa donji prag', 0],
    ['Najveći raspon', m.maxRange, '°', 'najveći ugao u testu', 0],
    ['Prosječni vrh', m.meanPeak, '°', 'prosjek najvećih uglova po ponavljanju', 0],
    ['Ciljni ugao', m.target, '°', 'zadat u podešavanjima', 0],
    ['Dostignut cilj', m.pctTarget, '%', 'udio ponavljanja koja su dostigla cilj', 0],
    ['Ujednačen pokret', m.pctSmooth, '%', 'udio ponavljanja bez zastoja i trzaja (jedna promjena smjera)', 0],
    ['Varijabilnost raspona', m.cvPeak, '%', 'CV vrhova po ponavljanju; niže = ujednačenije', 1],
    ['Prosječno trajanje', m.meanDuration, 's', 'jednog ponavljanja', 1],
    ['Ocjena kvaliteta', m.quality, '/100', '50% cilj + 25% ujednačenost + 25% stalnost raspona', 0],
  ];
}

export function testLabel(rec) {
  const t = TESTS[rec.type];
  const side = rec.type === 'tapping' ? `${rec.settings?.hand ?? ''} ruka` : `${SIDE_LABEL[rec.settings?.side] ?? ''} strana`;
  return { title: t.title, side };
}
