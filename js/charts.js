// NeuroPokret · charts.js — mali grafikon na <canvas> elementu, bez spoljnih biblioteka.
// Radi i uživo (poziva se više puta u sekundi) i za izvještaj (canvas.toDataURL()).

const COLORS = { grid: '#e3e8ec', axis: '#8a96a0', text: '#4a5660' };

function niceStep(range, ticks = 5) {
  const raw = range / ticks;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / p;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
}

/**
 * opts: {
 *   series: [{ x:[], y:[], color, width, points:boolean, label }],
 *   markers: [{ x, y, color }], hlines: [{ y, color, label, dash }],
 *   xMin, xMax, yMin, yMax, xLabel, yLabel, xTickFormat
 * }
 */
export function lineChart(canvas, opts) {
  const dpr = window.devicePixelRatio || 1;
  const W = opts.width || canvas.clientWidth || canvas.width, H = opts.height || canvas.clientHeight || canvas.height;
  if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }
  const c = canvas.getContext('2d');
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, W, H);
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);

  const xs = opts.series.flatMap((s) => s.x).filter(Number.isFinite);
  const ys = [...opts.series.flatMap((s) => s.y), ...(opts.hlines || []).map((h) => h.y)].filter(Number.isFinite);
  let xMin = opts.xMin ?? (xs.length ? Math.min(...xs) : 0);
  let xMax = opts.xMax ?? (xs.length ? Math.max(...xs) : 1);
  let yMin = opts.yMin ?? (ys.length ? Math.min(...ys) : 0);
  let yMax = opts.yMax ?? (ys.length ? Math.max(...ys) : 1);
  if (xMax === xMin) xMax = xMin + 1;
  if (yMax === yMin) { yMax += 1; yMin -= 1; }
  if (opts.yMax === undefined) yMax += (yMax - yMin) * 0.08;

  const L = 44, R = 12, T = 12, B = opts.xLabel ? 34 : 22;
  const pw = W - L - R, ph = H - T - B;
  const X = (v) => L + ((v - xMin) / (xMax - xMin)) * pw;
  const Y = (v) => T + ph - ((v - yMin) / (yMax - yMin)) * ph;

  c.font = '11px system-ui, sans-serif';
  c.lineWidth = 1;
  // mreža i oznake
  const ys_ = niceStep(yMax - yMin, Math.max(2, Math.floor(ph / 40)));
  c.textAlign = 'right'; c.textBaseline = 'middle';
  for (let v = Math.ceil(yMin / ys_) * ys_; v <= yMax + 1e-9; v += ys_) {
    c.strokeStyle = COLORS.grid; c.beginPath(); c.moveTo(L, Y(v)); c.lineTo(L + pw, Y(v)); c.stroke();
    c.fillStyle = COLORS.text; c.fillText(+v.toFixed(2) + '', L - 6, Y(v));
  }
  const xs_ = niceStep(xMax - xMin, Math.max(2, Math.floor(pw / 70)));
  c.textAlign = 'center'; c.textBaseline = 'top';
  for (let v = Math.ceil(xMin / xs_) * xs_; v <= xMax + 1e-9; v += xs_) {
    c.fillStyle = COLORS.text;
    c.fillText(opts.xTickFormat ? opts.xTickFormat(v) : +v.toFixed(2) + '', X(v), T + ph + 5);
  }
  c.strokeStyle = COLORS.axis; c.beginPath(); c.moveTo(L, T); c.lineTo(L, T + ph); c.lineTo(L + pw, T + ph); c.stroke();
  if (opts.xLabel) { c.fillStyle = COLORS.text; c.fillText(opts.xLabel, L + pw / 2, T + ph + 19); }
  if (opts.yLabel) {
    c.save(); c.translate(11, T + ph / 2); c.rotate(-Math.PI / 2);
    c.textBaseline = 'middle'; c.fillText(opts.yLabel, 0, 0); c.restore();
  }

  c.save();
  c.beginPath(); c.rect(L, T, pw, ph); c.clip();
  for (const h of opts.hlines || []) {
    c.strokeStyle = h.color || '#999'; c.setLineDash(h.dash || [5, 4]); c.lineWidth = 1;
    c.beginPath(); c.moveTo(L, Y(h.y)); c.lineTo(L + pw, Y(h.y)); c.stroke();
    c.setLineDash([]);
    if (h.label) { c.fillStyle = h.color; c.textAlign = 'left'; c.textBaseline = 'bottom'; c.fillText(h.label, L + 4, Y(h.y) - 2); }
  }
  for (const s of opts.series) {
    c.strokeStyle = s.color || '#0b7a75'; c.lineWidth = s.width || 2; c.lineJoin = 'round';
    c.beginPath();
    let pen = false;
    for (let i = 0; i < s.x.length; i++) {
      if (!Number.isFinite(s.y[i])) { pen = false; continue; }
      const px = X(s.x[i]), py = Y(s.y[i]);
      if (pen) c.lineTo(px, py); else { c.moveTo(px, py); pen = true; }
    }
    c.stroke();
    if (s.points) {
      c.fillStyle = s.color || '#0b7a75';
      for (let i = 0; i < s.x.length; i++) {
        if (!Number.isFinite(s.y[i])) continue;
        c.beginPath(); c.arc(X(s.x[i]), Y(s.y[i]), 3.5, 0, 2 * Math.PI); c.fill();
      }
    }
  }
  for (const m of opts.markers || []) {
    c.fillStyle = m.color || '#d9480f';
    c.beginPath(); c.arc(X(m.x), Y(m.y), 3.5, 0, 2 * Math.PI); c.fill();
  }
  c.restore();
}
