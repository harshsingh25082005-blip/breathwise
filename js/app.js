import { SCALES, levelOf, HEADLINES, ACTIVITIES, POLLUTANTS, WHO, cigarettes, bestWindow, dailySummary, weatherNotes } from './aqi.js';
import { fetchConditions, searchPlaces, reverseGeocode } from './api.js';
import { drawTimeline, fmtHour, hourOf, dayName } from './charts.js';

// ── helpers ──────────────────────────────────────────────────────────────────
const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k, d = null) { try { const v = localStorage.getItem('bw:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('bw:' + k, JSON.stringify(v)); } catch { /* private mode */ } },
};
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2600); }
const onColor = (hex) => { const n = parseInt(hex.slice(1), 16); const [r, g, b] = [n >> 16, (n >> 8) & 255, n & 255]; return (0.299 * r + 0.587 * g + 0.114 * b) > 165 ? '#14171c' : '#ffffff'; };
const keyOf = (p) => `${(+p.lat).toFixed(2)},${(+p.lon).toFixed(2)}`;

const ICONS = {
  run: '<circle cx="15" cy="4.5" r="2"/><path d="M8 21l3-6 3 2v5M6 12l3-4 4 1 2 4 3 1"/>',
  kids: '<circle cx="8" cy="5" r="2"/><circle cx="17" cy="7" r="1.6"/><path d="M8 7v7M5 10h6M6 21l2-7 2 7M17 9v5l-2 6M17 14l2 6"/>',
  walk: '<circle cx="13" cy="4" r="2"/><path d="M11 21l2-7-3-3 1-4 3 3 3 1M9 21l1-5"/>',
  window: '<rect x="4" y="3" width="16" height="18" rx="1.5"/><path d="M12 3v18M4 12h16"/>',
  mask: '<path d="M4 9c3-2 13-2 16 0v4c0 4-4 6-8 6s-8-2-8-6zM4 10H2.5M20 10h1.5M8 12h8M8 15h8"/>',
  fan: '<rect x="4" y="3" width="16" height="18" rx="3"/><circle cx="12" cy="11" r="4"/><path d="M8 18h8"/>',
};
const WMO = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain', 67: 'Freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow', 77: 'Snow grains', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 85: 'Snow showers', 86: 'Snow showers', 95: 'Thunderstorm', 96: 'Thunderstorm, hail', 99: 'Thunderstorm, hail' };
const COMPASS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

// ── state ────────────────────────────────────────────────────────────────────
const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })();
const state = {
  scale: store.get('scale') || (/Kolkata|Calcutta/.test(tz) ? 'in' : /^Europe\//.test(tz) ? 'eu' : 'us'),
  place: null,
  data: null,
};

// ── theme ────────────────────────────────────────────────────────────────────
if (store.get('theme')) document.documentElement.dataset.theme = store.get('theme');
$('#theme').addEventListener('click', () => {
  const cur = document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = cur === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  store.set('theme', next);
  if (state.data) render();
});

// ── scale toggle ─────────────────────────────────────────────────────────────
function paintScale() { document.querySelectorAll('#scale button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scale === state.scale))); }
$('#scale').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-scale]');
  if (!b) return;
  state.scale = b.dataset.scale; store.set('scale', state.scale); paintScale();
  if (state.data) render();
  renderPlaces();
});
paintScale();

// ── loading ──────────────────────────────────────────────────────────────────
let loadSeq = 0;
async function load(place, { silent = false } = {}) {
  state.place = place;
  store.set('last', place);
  history.replaceState(null, '', `#${keyOf(place)},${encodeURIComponent(place.name)}`);
  $('#place-name').textContent = place.name;
  $('#place-region').textContent = place.region || '';
  const cached = store.get('cache:' + keyOf(place));
  if (cached && Date.now() - cached.fetchedAt < 6 * 3600e3) { state.data = cached; render(); }
  else if (!silent) document.body.classList.add('skeleton');
  const seq = ++loadSeq;
  try {
    const data = await fetchConditions(place.lat, place.lon);
    if (seq !== loadSeq) return;
    state.data = data;
    store.set('cache:' + keyOf(place), data);
    $('#state').hidden = true;
    render();
  } catch (err) {
    if (seq !== loadSeq) return;
    const st = $('#state');
    st.hidden = false;
    st.innerHTML = `<b>Couldn’t load fresh data.</b> ${state.data ? 'Showing the last saved reading. ' : ''}Check your connection. <button class="btn small" type="button" id="retry">Try again</button>`;
    $('#retry').onclick = () => load(place);
  } finally {
    if (seq === loadSeq) document.body.classList.remove('skeleton');
  }
}

// ── rendering ────────────────────────────────────────────────────────────────
function render() {
  const d = state.data;
  if (!d) return;
  const sc = state.scale;
  const val = d.now[sc] != null ? Math.round(d.now[sc]) : null;
  const lv = levelOf(sc, val) || { index: 0, label: 'No data', color: '#8b93a3', ink: '#3b414c' };
  const root = document.documentElement.style;
  root.setProperty('--lvl', lv.color);
  root.setProperty('--lvl-ink', lv.ink);
  root.setProperty('--lvl-on', onColor(lv.color));
  document.querySelector('meta[name="theme-color"]').setAttribute('content', lv.color);

  $('#aqi-num').textContent = val ?? '--';
  $('#scale-name').textContent = SCALES[sc].name;
  $('#level').textContent = lv.label;
  const advice = levelOf('us', d.now.us) || lv;
  $('#headline').textContent = HEADLINES[advice.index] || '';
  const localHour = d.now.time ? hourOf(d.now.time) : null;
  $('#stamp').textContent = `${d.now.time ? `Reading for ${dayName(d.now.time.slice(0, 10))} ${fmtHour(localHour)} local time` : ''} · model data, updated hourly`;
  document.title = `${val ?? '--'} ${SCALES[sc].short} AQI · ${state.place.name} · Breathwise`;

  // facts
  const dom = dominantPollutant(d, sc);
  const pmRatio = d.now.pm2_5 != null ? d.now.pm2_5 / WHO.pm2_5 : null;
  const facts = [];
  if (dom) facts.push(`<span class="fact">Main pollutant <b>${esc(dom)}</b></span>`);
  if (d.now.pm2_5 != null) facts.push(`<span class="fact">PM2.5 <b>${Math.round(d.now.pm2_5)}</b> µg/m³${pmRatio > 1.05 ? ` · <b>${pmRatio.toFixed(pmRatio < 10 ? 1 : 0)}×</b> WHO limit` : ''}</span>`);
  if (sc !== 'us' && d.now.us != null) facts.push(`<span class="fact">US AQI <b>${Math.round(d.now.us)}</b></span>`);
  if (sc !== 'in' && d.now.in != null) facts.push(`<span class="fact">India AQI <b>${Math.round(d.now.in)}</b></span>`);
  $('#facts').innerHTML = facts.join('');

  // timeline + best window
  const hrs = d.hours.map((h) => ({ ...h, aqi: h[sc] }));
  const best = bestWindow(hrs, { startIndex: d.nowIndex, horizon: 24, len: 2 });
  drawTimeline($('#timeline'), { hours: d.hours, nowIndex: d.nowIndex, scaleId: sc, best });
  $('#legend').innerHTML = SCALES[sc].levels.map((l) => `<span><i style="background:${l.color}"></i>${esc(l.label)}</span>`).join('');
  if (best) {
    const bl = levelOf(sc, best.avg);
    const when = best.start <= d.nowIndex ? 'Right now' : `${dayName(hrs[best.start].time.slice(0, 10)) !== dayName(d.now.time.slice(0, 10)) ? 'Tomorrow ' : ''}${fmtHour(hourOf(hrs[best.start].time))}–${fmtHour((hourOf(hrs[best.end].time) + 1) % 24)}`;
    const allBad = bl.index >= 3;
    $('#best').innerHTML = `Cleanest daytime window: <b>${esc(when)}</b> (${best.avg}, ${esc(bl.label.toLowerCase())})${allBad ? '. Even the best hours are unhealthy.' : ''}`;
  } else $('#best').textContent = '';

  renderActivities(advice.index);
  renderCigarettes(d);
  renderPollutants(d);
  renderWeather(d, advice.index);
  renderOutlook(d, sc);
  renderPlaces();
}

function dominantPollutant(d, sc) {
  const names = Object.fromEntries(POLLUTANTS.map((p) => [p.id, p.name]));
  if (sc === 'in' && d.now.inDominant) return names[d.now.inDominant];
  let best = null, ratio = 0;
  for (const p of POLLUTANTS) {
    const v = d.now[p.id];
    if (v == null) continue;
    const r = v / WHO[p.id];
    if (r > ratio) { ratio = r; best = p.name; }
  }
  return ratio > 1 ? best : null;
}

function renderActivities(i) {
  $('#activities').innerHTML = ACTIVITIES.map((a) => {
    const [st, txt] = a.advice[Math.min(i, 5)];
    const label = st === 'ok' ? 'Yes' : st === 'care' ? 'Careful' : 'No';
    const badge = a.id === 'mask' ? (st === 'ok' ? 'No need' : 'Wear one') : a.id === 'purifier' ? (st === 'ok' ? 'Optional' : 'Run it') : label;
    return `<li class="act"><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[a.icon]}</svg><div><strong>${a.label}</strong><span>${txt}</span></div><b class="badge ${st}">${badge}</b></li>`;
  }).join('');
}

function renderCigarettes(d) {
  const c = cigarettes(d.now.pm25DayMean);
  $('#cig-num').textContent = c == null ? '–' : c < 0.1 ? '0' : c < 10 ? c.toFixed(1) : Math.round(c);
  const row = [];
  if (c != null) {
    const shown = Math.min(Math.ceil(c), 14);
    for (let k = 0; k < shown; k++) {
      const frac = Math.min(1, c - k);
      row.push(`<span class="cig" style="--fill:${Math.round(frac * 100)}%;--ember:${frac >= 1 ? 1 : 0}"></span>`);
    }
    if (Math.ceil(c) > 14) row.push(`<b class="small">+${Math.ceil(c) - 14}</b>`);
  }
  $('#cig-row').innerHTML = row.join('');
  $('#cig-note').textContent = c != null && c < 0.25
    ? 'The air here has very little fine-particle pollution right now. Enjoy it.'
    : 'Based on the last 24 hours of PM2.5, using Berkeley Earth’s rule of thumb (22 µg/m³ for a day ≈ 1 cigarette).';
}

function renderPollutants(d) {
  $('#pollutants').innerHTML = POLLUTANTS.map((p) => {
    const v = d.now[p.id];
    if (v == null) return '';
    const ratio = v / WHO[p.id];
    const col = ratio <= 1 ? 'var(--ok)' : ratio <= 2 ? '#e6b800' : ratio <= 4 ? '#ff8c00' : 'var(--no)';
    const shown = p.id === 'carbon_monoxide' ? `${(v / 1000).toFixed(1)} <small>mg/m³</small>` : `${Math.round(v)} <small>µg/m³</small>`;
    const pct = Math.min(100, (ratio / 4) * 100);
    return `<li class="pol" title="${esc(p.about)}"><b>${p.name}</b><div class="meter" aria-hidden="true"><i style="width:${Math.max(2, pct)}%;background:${col}"></i><span class="who" style="left:25%"></span></div><span class="val">${shown}</span>`
      + `<p>${esc(p.long)} · <span class="mult" style="color:${col}">${ratio < 1 ? 'within' : ratio.toFixed(ratio < 10 ? 1 : 0) + '×'} WHO guideline</span></p></li>`;
  }).join('');
}

function renderWeather(d, levelIndex) {
  const w = d.weather;
  if (!w) { $('#wx').innerHTML = '<p class="muted">Weather unavailable.</p>'; $('#notes').innerHTML = ''; return; }
  const today = w.daily.find((x) => d.now.time && x.date === d.now.time.slice(0, 10)) || w.daily[1] || w.daily[0];
  const cells = [
    ['Now', `${Math.round(w.temp)}°C`, WMO[w.code] || ''],
    ['Feels like', `${Math.round(w.feels)}°C`],
    ['Humidity', `${Math.round(w.humidity)}%`],
    ['Wind', `${Math.round(w.wind)} km/h`, COMPASS[Math.round(w.windDir / 45) % 8]],
    ['UV max', today && today.uvMax != null ? Math.round(today.uvMax) : '–'],
    ['Rain chance', today && today.rainMax != null ? `${today.rainMax}%` : '–'],
  ];
  $('#wx').innerHTML = cells.map(([k, v, s]) => `<div><span>${k}</span><b>${esc(v)}</b>${s ? ` <span>${esc(s)}</span>` : ''}</div>`).join('');
  const next = d.hours.slice(d.nowIndex, d.nowIndex + 12);
  const rainProb = Math.max(0, ...next.map((h) => h.rain ?? 0));
  const notes = weatherNotes({ wind: w.wind, rainProb, humidity: w.humidity, temp: w.temp, uvMax: today && today.uvMax, level: levelIndex });
  const pollenNames = { alder: 'Alder', birch: 'Birch', grass: 'Grass', mugwort: 'Mugwort', olive: 'Olive', ragweed: 'Ragweed' };
  for (const [k, v] of Object.entries(d.pollen || {})) {
    if (v >= 10) notes.push(`${pollenNames[k]} pollen is ${v >= 50 ? 'high' : 'moderate'} today (${Math.round(v)} grains/m³). Allergy sufferers take note.`);
  }
  $('#notes').innerHTML = notes.map((n) => `<li>${esc(n)}</li>`).join('');
}

function renderOutlook(d, sc) {
  const days = dailySummary(d.hours.map((h) => h.time), d.hours.map((h) => h[sc]));
  const todayKey = d.now.time ? d.now.time.slice(0, 10) : days[0]?.date;
  const fromToday = days.filter((x) => x.date >= todayKey).slice(0, 5);
  $('#days').innerHTML = fromToday.map((x, i) => {
    const lv = levelOf(sc, x.max);
    const lo = levelOf(sc, x.min);
    const wx = d.weather && d.weather.daily.find((w) => w.date === x.date);
    return `<div class="day"><span>${i === 0 ? 'Today' : i === 1 ? 'Tmrw' : dayName(x.date)}</span><span class="dot" style="background:${lv.color};color:${onColor(lv.color)}" title="Worst hour ${x.max}">${x.max}</span><small>${esc(lv.label.replace('Unhealthy for sensitive groups', 'Sensitive'))}</small>`
      + `<em title="Cleanest hour"><i style="background:${lo.color}"></i>best ${x.min}</em>`
      + (wx ? `<small class="t">${Math.round(wx.tmax)}° / ${Math.round(wx.tmin)}°${wx.rainMax >= 50 ? ` · ${wx.rainMax}% rain` : ''}</small>` : '') + '</div>';
  }).join('');
}

// ── saved places ─────────────────────────────────────────────────────────────
const SUGGEST = [
  { name: 'New Delhi', region: 'Delhi, India', lat: 28.61, lon: 77.21 },
  { name: 'Mumbai', region: 'Maharashtra, India', lat: 19.08, lon: 72.88 },
  { name: 'Lahore', region: 'Punjab, Pakistan', lat: 31.55, lon: 74.34 },
  { name: 'Beijing', region: 'China', lat: 39.9, lon: 116.4 },
  { name: 'London', region: 'England, United Kingdom', lat: 51.51, lon: -0.13 },
  { name: 'Los Angeles', region: 'California, United States', lat: 34.05, lon: -118.24 },
];
const placeAqi = new Map();
async function fetchPlaceAqi(p) {
  const k = keyOf(p);
  const hit = placeAqi.get(k);
  if (hit && Date.now() - hit.t < 30 * 60e3) return hit.d;
  const cached = store.get('cache:' + k);
  if (cached && Date.now() - cached.fetchedAt < 30 * 60e3) { placeAqi.set(k, { t: cached.fetchedAt, d: cached }); return cached; }
  const d = await fetchConditions(p.lat, p.lon);
  store.set('cache:' + k, d);
  placeAqi.set(k, { t: Date.now(), d });
  return d;
}

function renderPlaces() {
  const saved = store.get('places', []);
  const list = saved.length ? saved : SUGGEST.slice(0, 5);
  const cur = state.place ? keyOf(state.place) : '';
  $('#save-place').hidden = !state.place || saved.some((p) => keyOf(p) === cur);
  $('#place-list').innerHTML = list.map((p, i) => `<li data-i="${i}" class="${keyOf(p) === cur ? 'current' : ''}"><span class="pn">${esc(p.name)} <span class="muted small">${esc((p.region || '').split(', ').slice(-1)[0])}</span></span><span class="pv" data-k="${keyOf(p)}" style="background:var(--line-2)">…</span>${saved.length ? `<button class="rm" type="button" aria-label="Remove ${esc(p.name)}" data-rm="${i}">×</button>` : '<span></span>'}</li>`).join('');
  if (!saved.length) $('#place-list').insertAdjacentHTML('afterbegin', '<li class="muted small" style="cursor:default;background:none;border:0;padding:0 2px">Popular cities. Save your own to replace these.</li>');
  list.forEach(async (p) => {
    try {
      const d = await fetchPlaceAqi(p);
      const v = d.now[state.scale];
      const el = document.querySelector(`.pv[data-k="${keyOf(p)}"]`);
      if (!el) return;
      const lv = levelOf(state.scale, v);
      el.textContent = v != null ? Math.round(v) : '–';
      if (lv) { el.style.background = lv.color; el.style.color = onColor(lv.color); }
    } catch { /* leave placeholder */ }
  });
}
$('#place-list').addEventListener('click', (e) => {
  const saved = store.get('places', []);
  const list = saved.length ? saved : SUGGEST.slice(0, 5);
  const rm = e.target.closest('[data-rm]');
  if (rm) { saved.splice(+rm.dataset.rm, 1); store.set('places', saved); renderPlaces(); return; }
  const li = e.target.closest('li[data-i]');
  if (li) { load(list[+li.dataset.i]); window.scrollTo({ top: 0, behavior: 'smooth' }); }
});
$('#save-place').addEventListener('click', () => {
  const saved = store.get('places', []);
  if (!state.place || saved.some((p) => keyOf(p) === keyOf(state.place))) return;
  saved.unshift({ name: state.place.name, region: state.place.region, lat: +state.place.lat, lon: +state.place.lon });
  store.set('places', saved.slice(0, 8));
  toast(`Saved ${state.place.name}`);
  renderPlaces();
});

// ── search ───────────────────────────────────────────────────────────────────
const q = $('#q'), results = $('#results');
let found = [], sel = -1, st;
function showResults() {
  results.hidden = !found.length;
  q.setAttribute('aria-expanded', String(!!found.length));
  results.innerHTML = found.map((p, i) => `<li role="option" id="opt-${i}" aria-selected="${i === sel}" data-i="${i}">${esc(p.name)}<span>${esc(p.region)}</span></li>`).join('');
}
q.addEventListener('input', () => {
  clearTimeout(st);
  st = setTimeout(async () => {
    try { found = await searchPlaces(q.value); sel = found.length ? 0 : -1; showResults(); } catch { found = []; showResults(); }
  }, 250);
});
q.addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') { e.preventDefault(); sel = Math.min(found.length - 1, sel + 1); showResults(); }
  else if (e.key === 'ArrowUp') { e.preventDefault(); sel = Math.max(0, sel - 1); showResults(); }
  else if (e.key === 'Escape') { found = []; showResults(); }
});
$('#search').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (found[sel]) { pick(found[sel]); return; }
  if (q.value.trim().length < 2) return;
  clearTimeout(st);
  try { const r = await searchPlaces(q.value); if (r[0]) pick(r[0]); else toast('No place found with that name'); } catch { toast('Search failed. Check your connection.'); }
});
results.addEventListener('pointerdown', (e) => { const li = e.target.closest('li[data-i]'); if (li) { e.preventDefault(); pick(found[+li.dataset.i]); } });
q.addEventListener('blur', () => setTimeout(() => { found = []; showResults(); }, 150));
function pick(p) { found = []; showResults(); q.value = ''; q.blur(); load(p); window.scrollTo({ top: 0, behavior: 'smooth' }); }

// ── geolocation ──────────────────────────────────────────────────────────────
$('#locate').addEventListener('click', () => {
  if (!navigator.geolocation) { toast('Location isn’t available in this browser. Search for your city instead.'); return; }
  toast('Finding your location…');
  navigator.geolocation.getCurrentPosition(async (pos) => {
    const lat = +pos.coords.latitude.toFixed(2), lon = +pos.coords.longitude.toFixed(2);
    const where = await reverseGeocode(lat, lon);
    load({ ...where, lat, lon });
  }, () => toast('Couldn’t get your location. Search for your city instead.'), { maximumAge: 10 * 60e3, timeout: 10000 });
});

// ── boot ─────────────────────────────────────────────────────────────────────
function fromHash() {
  const m = location.hash.slice(1).match(/^(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)(?:,(.*))?$/);
  if (!m) return null;
  let name = 'Selected location';
  try { if (m[3]) name = decodeURIComponent(m[3]); } catch { /* keep default */ }
  return { name, region: '', lat: +m[1], lon: +m[2] };
}
async function defaultPlace() {
  // Start with the city of the device's time zone, e.g. "Asia/Kolkata" → Kolkata
  const city = tz.split('/').pop()?.replace(/_/g, ' ');
  if (city && city !== 'UTC') {
    try { const r = await searchPlaces(city === 'Calcutta' ? 'Kolkata' : city); if (r[0]) return r[0]; } catch { /* fall back */ }
  }
  return SUGGEST[4];
}
(async () => {
  const p = fromHash() || store.get('last') || await defaultPlace();
  load(p);
})();
window.addEventListener('hashchange', () => { const p = fromHash(); if (p && (!state.place || keyOf(p) !== keyOf(state.place))) load(p); });
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.place && state.data && Date.now() - state.data.fetchedAt > 30 * 60e3) load(state.place, { silent: true });
});

if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js').catch(() => {});
