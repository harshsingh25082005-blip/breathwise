// Air-quality maths: AQI scales, India's National AQI (CPCB) from raw concentrations,
// health advice, "best time to go outside" and cigarette equivalents. Pure functions.

// ── Scales ───────────────────────────────────────────────────────────────────
// Each level has a shared 0–5 severity so advice works the same on every scale.
export const SCALES = {
  us: {
    id: 'us', name: 'US AQI', short: 'US', max: 500,
    levels: [
      { max: 50, label: 'Good', color: '#00b85c', ink: '#0b5f34' },
      { max: 100, label: 'Moderate', color: '#f2c200', ink: '#7a5d00' },
      { max: 150, label: 'Unhealthy for sensitive groups', color: '#ff7e00', ink: '#8a4300' },
      { max: 200, label: 'Unhealthy', color: '#e8262b', ink: '#8f1013' },
      { max: 300, label: 'Very unhealthy', color: '#8f3f97', ink: '#5d1e64' },
      { max: Infinity, label: 'Hazardous', color: '#7e0023', ink: '#5a0019' },
    ],
  },
  in: {
    id: 'in', name: 'India AQI', short: 'IN', max: 500,
    levels: [
      { max: 50, label: 'Good', color: '#00a651', ink: '#05582d' },
      { max: 100, label: 'Satisfactory', color: '#8dc63f', ink: '#466d10' },
      { max: 200, label: 'Moderate', color: '#f2c200', ink: '#7a5d00' },
      { max: 300, label: 'Poor', color: '#ff8c00', ink: '#8a4300' },
      { max: 400, label: 'Very poor', color: '#e8262b', ink: '#8f1013' },
      { max: Infinity, label: 'Severe', color: '#a50021', ink: '#6b0015' },
    ],
  },
  eu: {
    id: 'eu', name: 'European AQI', short: 'EU', max: 120,
    levels: [
      { max: 20, label: 'Good', color: '#3fc9b9', ink: '#11685e' },
      { max: 40, label: 'Fair', color: '#4cae86', ink: '#1d5e43' },
      { max: 60, label: 'Moderate', color: '#e6cf2e', ink: '#6f6100' },
      { max: 80, label: 'Poor', color: '#ff5a50', ink: '#8f1a13' },
      { max: 100, label: 'Very poor', color: '#a3123a', ink: '#6b0a24' },
      { max: Infinity, label: 'Extremely poor', color: '#7d2181', ink: '#511355' },
    ],
  },
};

export function levelOf(scaleId, value) {
  const scale = SCALES[scaleId];
  if (value == null || Number.isNaN(value)) return null;
  const i = scale.levels.findIndex((l) => value <= l.max);
  return { index: i, ...scale.levels[i] };
}

// ── India National AQI (CPCB breakpoints) ─────────────────────────────────────
// [concLow, concHigh, indexLow, indexHigh]
const IN_BP = {
  pm2_5: [[0, 30, 0, 50], [30, 60, 50, 100], [60, 90, 100, 200], [90, 120, 200, 300], [120, 250, 300, 400], [250, 500, 400, 500]],
  pm10: [[0, 50, 0, 50], [50, 100, 50, 100], [100, 250, 100, 200], [250, 350, 200, 300], [350, 430, 300, 400], [430, 600, 400, 500]],
  nitrogen_dioxide: [[0, 40, 0, 50], [40, 80, 50, 100], [80, 180, 100, 200], [180, 280, 200, 300], [280, 400, 300, 400], [400, 800, 400, 500]],
  ozone: [[0, 50, 0, 50], [50, 100, 50, 100], [100, 168, 100, 200], [168, 208, 200, 300], [208, 748, 300, 400], [748, 1000, 400, 500]],
  carbon_monoxide: [[0, 1, 0, 50], [1, 2, 50, 100], [2, 10, 100, 200], [10, 17, 200, 300], [17, 34, 300, 400], [34, 50, 400, 500]], // mg/m³
  sulphur_dioxide: [[0, 40, 0, 50], [40, 80, 50, 100], [80, 380, 100, 200], [380, 800, 200, 300], [800, 1600, 300, 400], [1600, 2400, 400, 500]],
};
// averaging windows used by CPCB (hours)
const IN_AVG = { pm2_5: 24, pm10: 24, nitrogen_dioxide: 24, sulphur_dioxide: 24, ozone: 8, carbon_monoxide: 8 };

export function subIndexIN(pollutant, conc) {
  if (conc == null || Number.isNaN(conc)) return null;
  const c = pollutant === 'carbon_monoxide' ? conc / 1000 : conc; // µg/m³ → mg/m³
  for (const [cl, ch, il, ih] of IN_BP[pollutant]) {
    if (c <= ch) return Math.round(il + ((ih - il) / (ch - cl)) * (Math.max(c, cl) - cl));
  }
  return 500;
}

function rollingMean(arr, end, hours) {
  let sum = 0, n = 0;
  for (let i = Math.max(0, end - hours + 1); i <= end; i++) if (arr[i] != null) { sum += arr[i]; n++; }
  return n ? sum / n : null;
}

// hourly: { pm2_5:[], pm10:[], ... }  → array of NAQI values (null when not enough data)
export function indiaAqiSeries(hourly) {
  const len = (hourly.pm2_5 || hourly.pm10 || []).length;
  const out = new Array(len).fill(null);
  const dominant = new Array(len).fill(null);
  for (let i = 0; i < len; i++) {
    let best = null, who = null, count = 0, hasPm = false;
    for (const p of Object.keys(IN_BP)) {
      if (!hourly[p]) continue;
      const mean = rollingMean(hourly[p], i, IN_AVG[p]);
      const si = subIndexIN(p, mean);
      if (si == null) continue;
      count++;
      if (p === 'pm2_5' || p === 'pm10') hasPm = true;
      if (best == null || si > best) { best = si; who = p; }
    }
    if (count >= 3 && hasPm) { out[i] = best; dominant[i] = who; }
  }
  return { values: out, dominant };
}

// ── Health guidance ──────────────────────────────────────────────────────────
export const HEADLINES = [
  'Air quality is great. Perfect for being outside.',
  'Air is acceptable. Unusually sensitive people should take it easy.',
  'Sensitive groups (asthma, heart or lung disease, children, older adults, pregnancy) should cut back long or intense outdoor activity.',
  'Everyone may begin to feel effects. Limit time outside and move workouts indoors.',
  'Health alert: everyone should avoid prolonged outdoor exertion.',
  'Emergency conditions. Stay indoors with windows closed and run an air purifier if you can.',
];

// [status, text] — status: ok | care | no
export const ACTIVITIES = [
  { id: 'run', icon: 'run', label: 'Running & sport', advice: [['ok', 'Go for it'], ['ok', 'Fine for most people'], ['care', 'Shorten it, or go indoors if sensitive'], ['no', 'Move it indoors'], ['no', 'Indoors only'], ['no', 'Skip outdoor exercise']] },
  { id: 'kids', icon: 'kids', label: 'Kids playing outside', advice: [['ok', 'Great day for it'], ['ok', 'Fine'], ['care', 'Keep it short, take breaks'], ['no', 'Keep play indoors'], ['no', 'Indoors only'], ['no', 'Keep children indoors']] },
  { id: 'walk', icon: 'walk', label: 'Walking & commuting', advice: [['ok', 'Enjoy it'], ['ok', 'Fine'], ['ok', 'Fine, but avoid busy roads'], ['care', 'Keep it brief, wear an N95'], ['no', 'Only if necessary, wear an N95'], ['no', 'Avoid going out']] },
  { id: 'windows', icon: 'window', label: 'Opening windows', advice: [['ok', 'Air out your home'], ['ok', 'Fine to ventilate'], ['care', 'Air out briefly'], ['no', 'Keep closed'], ['no', 'Keep closed, run a purifier'], ['no', 'Seal gaps, run a purifier']] },
  { id: 'mask', icon: 'mask', label: 'Mask outdoors', advice: [['ok', 'Not needed'], ['ok', 'Not needed'], ['care', 'N95/FFP2 if sensitive'], ['care', 'N95/FFP2 recommended'], ['no', 'N95/FFP2 essential'], ['no', 'N95/FFP2 essential']] },
  { id: 'purifier', icon: 'fan', label: 'Air purifier', advice: [['ok', 'Not needed'], ['ok', 'Not needed'], ['care', 'Helpful for sensitive people'], ['care', 'Run it on high'], ['no', 'Run it on high, all day'], ['no', 'Run it on high, all day']] },
];

// WHO 2021 air-quality guideline levels (24-hour unless noted), µg/m³
export const WHO = { pm2_5: 15, pm10: 45, nitrogen_dioxide: 25, ozone: 100 /* 8h */, sulphur_dioxide: 40, carbon_monoxide: 4000 };

export const POLLUTANTS = [
  { id: 'pm2_5', name: 'PM2.5', long: 'Fine particles', about: 'Tiny particles from smoke, traffic and industry that reach deep into the lungs and bloodstream. The most harmful common pollutant.' },
  { id: 'pm10', name: 'PM10', long: 'Coarse particles', about: 'Dust, pollen and construction particles. They irritate the nose, throat and airways.' },
  { id: 'nitrogen_dioxide', name: 'NO₂', long: 'Nitrogen dioxide', about: 'Mostly from vehicle exhaust. It inflames airways and worsens asthma. Highest near busy roads.' },
  { id: 'ozone', name: 'O₃', long: 'Ozone', about: 'Forms in sunlight from traffic and industrial fumes. It peaks on sunny afternoons and hurts lungs during exercise.' },
  { id: 'sulphur_dioxide', name: 'SO₂', long: 'Sulphur dioxide', about: 'From burning coal and oil. It triggers asthma symptoms.' },
  { id: 'carbon_monoxide', name: 'CO', long: 'Carbon monoxide', about: 'From incomplete burning, mostly traffic. It reduces how much oxygen your blood carries.' },
];

// Berkeley Earth rule of thumb: breathing 22 µg/m³ of PM2.5 for a day ≈ smoking one cigarette.
export function cigarettes(pm25DayMean) {
  if (pm25DayMean == null) return null;
  return Math.max(0, pm25DayMean / 22);
}

// ── Best window to be outside ────────────────────────────────────────────────
// hours: [{ time: Date-like string, aqi, rain, uv, temp, isDay }]
// Looks at the next `horizon` hours, daytime only (06–21 local), for a block of `len` hours.
export function bestWindow(hours, { len = 2, horizon = 24, startIndex = 0 } = {}) {
  let best = null;
  const end = Math.min(hours.length, startIndex + horizon);
  for (let i = startIndex; i + len <= end; i++) {
    const block = hours.slice(i, i + len);
    if (block.some((h) => h.aqi == null)) continue;
    const hourOfDay = (h) => +h.time.slice(11, 13);
    if (block.some((h) => hourOfDay(h) < 6 || hourOfDay(h) > 21)) continue;
    const avg = block.reduce((s, h) => s + h.aqi, 0) / len;
    const rainy = block.some((h) => (h.rain ?? 0) >= 60);
    const harshUv = block.some((h) => (h.uv ?? 0) >= 8);
    const score = avg * (rainy ? 1.25 : 1) * (harshUv ? 1.1 : 1);
    if (!best || score < best.score) best = { start: i, end: i + len - 1, avg: Math.round(avg), score, rainy, harshUv };
  }
  return best;
}

export function worstHour(hours, { horizon = 24, startIndex = 0 } = {}) {
  let worst = null;
  for (let i = startIndex; i < Math.min(hours.length, startIndex + horizon); i++) {
    if (hours[i].aqi != null && (!worst || hours[i].aqi > worst.aqi)) worst = { index: i, aqi: hours[i].aqi };
  }
  return worst;
}

// Daily summaries for the outlook
export function dailySummary(times, values) {
  const days = new Map();
  times.forEach((t, i) => {
    const d = t.slice(0, 10);
    if (values[i] == null) return;
    const e = days.get(d) || { date: d, max: -Infinity, min: Infinity, sum: 0, n: 0 };
    e.max = Math.max(e.max, values[i]); e.min = Math.min(e.min, values[i]); e.sum += values[i]; e.n++;
    days.set(d, e);
  });
  return [...days.values()].filter((d) => d.n >= 12).map((d) => ({ date: d.date, max: Math.round(d.max), min: Math.round(d.min), mean: Math.round(d.sum / d.n) }));
}

// Plain-language "why" from weather
export function weatherNotes({ wind, rainProb, humidity, temp, uvMax, level }) {
  const notes = [];
  if (level >= 2 && wind != null && wind < 8) notes.push('Very little wind, so pollution is likely to linger and build up.');
  if (level >= 2 && wind != null && wind >= 20) notes.push('Strong winds should help disperse pollution.');
  if (level >= 2 && rainProb != null && rainProb >= 60) notes.push('Rain is likely. It washes particles out of the air.');
  if (level >= 2 && humidity != null && humidity >= 85 && temp != null && temp < 18) notes.push('Cold, humid air traps smog close to the ground, especially in the morning and late evening.');
  if (uvMax != null && uvMax >= 8) notes.push(`UV is very high today (max ${Math.round(uvMax)}). Use sun protection around midday.`);
  return notes;
}
