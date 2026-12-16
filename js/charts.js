import { SCALES, levelOf } from './aqi.js';

const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const hourOf = (t) => +t.slice(11, 13);
export const fmtHour = (h) => (h === 0 ? '12 am' : h === 12 ? '12 pm' : h < 12 ? `${h} am` : `${h - 12} pm`);
export const dayName = (date) => WEEKDAY[new Date(date + 'T12:00:00Z').getUTCDay()];

function niceMax(v, scaleId) {
  const steps = scaleId === 'eu' ? [40, 60, 80, 100, 120, 150] : [100, 150, 200, 300, 400, 500];
  return steps.find((s) => s >= v * 1.12) || Math.ceil((v * 1.12) / 100) * 100;
}

let ro = null;
export function drawTimeline(box, model) {
  if (ro) ro.disconnect();
  const draw = () => render(box, model);
  ro = new ResizeObserver(draw);
  ro.observe(box);
  draw();
}

function render(box, { hours, nowIndex, scaleId, best }) {
  const W = box.clientWidth, H = box.clientHeight;
  if (!W || !H) return;
  const span = hours.slice(nowIndex, nowIndex + 48).filter((h) => h[scaleId] != null);
  if (!span.length) { box.textContent = 'No forecast available.'; return; }
  const scale = SCALES[scaleId];
  const m = { t: 34, r: 6, b: 34, l: 34 };
  const pw = W - m.l - m.r, ph = H - m.t - m.b;
  const n = span.length;
  const vmax = Math.max(...span.map((h) => h[scaleId]));
  const ymax = niceMax(vmax, scaleId);
  const x = (i) => m.l + (i * pw) / n;
  const bw = pw / n;
  const y = (v) => m.t + ph - (Math.min(v, ymax) / ymax) * ph;
  const gap = bw > 8 ? 2 : 1;
  let s = `<svg viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">`;

  // night shading
  span.forEach((h, i) => { if (h.isDay === 0) s += `<rect class="night" x="${x(i)}" y="${m.t}" width="${bw + 0.5}" height="${ph}"/>`; });

  // category boundaries as gridlines
  const bounds = scale.levels.map((l) => l.max).filter((v) => v < ymax && Number.isFinite(v));
  let lastY = Infinity;
  bounds.forEach((v) => {
    s += `<line class="grid-line" x1="${m.l}" x2="${W - m.r}" y1="${y(v)}" y2="${y(v)}" stroke-dasharray="3 4"/>`;
    if (lastY - y(v) >= 15) { s += `<text x="${m.l - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`; lastY = y(v); }
  });
  s += `<line class="grid-line" x1="${m.l}" x2="${W - m.r}" y1="${m.t + ph}" y2="${m.t + ph}"/>`;

  // bars
  span.forEach((h, i) => {
    const v = h[scaleId];
    const lv = levelOf(scaleId, v);
    const top = y(v);
    s += `<rect class="bar" data-i="${i}" x="${x(i) + gap / 2}" y="${top}" width="${Math.max(1, bw - gap)}" height="${m.t + ph - top}" rx="${Math.min(3, bw / 3)}" fill="${lv.color}"/>`;
  });

  // best window bracket
  if (best && best.start - nowIndex >= 0 && best.end - nowIndex < n) {
    const a = best.start - nowIndex, b = best.end - nowIndex;
    const bx1 = x(a) + 1, bx2 = x(b + 1) - 1;
    const by = m.t - 12;
    s += `<path d="M${bx1} ${by + 7}V${by}H${bx2}V${by + 7}" fill="none" stroke="currentColor" stroke-width="2" style="color:var(--ink)"/>`;
    const label = 'Best';
    const lx = Math.min(Math.max((bx1 + bx2) / 2, m.l + 18), W - m.r - 18);
    s += `<text class="best-label" x="${lx}" y="${by - 5}" text-anchor="middle">${label}</text>`;
  }

  // peak value label
  let peak = 0;
  span.forEach((h, i) => { if (h[scaleId] > span[peak][scaleId]) peak = i; });
  if (peak > 2) s += `<text class="val" x="${x(peak) + bw / 2}" y="${y(span[peak][scaleId]) - 6}" text-anchor="middle">${Math.round(span[peak][scaleId])}</text>`;

  // now marker
  s += `<line x1="${x(0) + 0.5}" x2="${x(0) + 0.5}" y1="${m.t - 4}" y2="${m.t + ph}" stroke="var(--ink)" stroke-width="1.5"/>`;
  s += `<text class="now-label" x="${x(0)}" y="${m.t + ph + 18}">Now</text>`;

  // x labels: every 6h, day name at midnight
  const every = W < 420 ? 12 : 6;
  span.forEach((h, i) => {
    const hr = hourOf(h.time);
    if (i === 0) return;
    if (hr % every === 0) {
      const lx = x(i);
      if (lx > W - 22 || lx < x(0) + 34) return;
      s += `<line class="grid-line" x1="${lx}" x2="${lx}" y1="${m.t + ph}" y2="${m.t + ph + 4}"/>`;
      s += `<text x="${lx}" y="${m.t + ph + 18}" text-anchor="middle"${hr === 0 ? ' class="now-label"' : ''}>${hr === 0 ? dayName(h.time.slice(0, 10)) : fmtHour(hr)}</text>`;
    }
  });
  s += '</svg>';
  box.innerHTML = s;

  // tooltip
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  box.append(tip);
  const svg = box.querySelector('svg');
  const move = (clientX) => {
    const r = svg.getBoundingClientRect();
    const i = Math.floor(((clientX - r.left) - m.l) / bw);
    if (i < 0 || i >= n) { tip.hidden = true; return; }
    const h = span[i];
    const lv = levelOf(scaleId, h[scaleId]);
    const extra = [h.temp != null ? `${Math.round(h.temp)}°` : '', h.rain ? `${h.rain}% rain` : ''].filter(Boolean).join(' · ');
    tip.textContent = `${i === 0 ? 'Now' : `${dayName(h.time.slice(0, 10))} ${fmtHour(hourOf(h.time))}`}: ${Math.round(h[scaleId])} · ${lv.label}${extra ? ' · ' + extra : ''}`;
    tip.hidden = false;
    tip.style.left = `${Math.min(Math.max(x(i) + bw / 2, 90), W - 90)}px`;
    tip.style.top = `${y(h[scaleId])}px`;
  };
  svg.addEventListener('pointermove', (e) => move(e.clientX));
  svg.addEventListener('pointerleave', () => { tip.hidden = true; });
}
