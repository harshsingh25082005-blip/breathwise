// Data sources (free, no API key, CORS-enabled):
//  • Open-Meteo Air Quality API (Copernicus CAMS model data)   https://open-meteo.com/en/docs/air-quality-api
//  • Open-Meteo Forecast + Geocoding APIs                       https://open-meteo.com
//  • BigDataCloud client-side reverse geocoding                 https://www.bigdatacloud.com
import { indiaAqiSeries } from './aqi.js';

const AQ = 'https://air-quality-api.open-meteo.com/v1/air-quality';
const WX = 'https://api.open-meteo.com/v1/forecast';
const GEO = 'https://geocoding-api.open-meteo.com/v1/search';
const REV = 'https://api-bdc.io/data/reverse-geocode-client';

const POLL = ['pm2_5', 'pm10', 'nitrogen_dioxide', 'ozone', 'sulphur_dioxide', 'carbon_monoxide'];
const POLLEN = ['alder_pollen', 'birch_pollen', 'grass_pollen', 'mugwort_pollen', 'olive_pollen', 'ragweed_pollen'];

async function getJSON(url, { timeout = 12000 } = {}) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeout);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
}

const fix = (n) => Number(n).toFixed(3);

export async function fetchConditions(lat, lon) {
  const aqUrl = `${AQ}?latitude=${fix(lat)}&longitude=${fix(lon)}&current=us_aqi,european_aqi,${POLL.join(',')},dust,uv_index`
    + `&hourly=us_aqi,european_aqi,${POLL.join(',')},uv_index,${POLLEN.join(',')}&timezone=auto&past_days=1&forecast_days=5`;
  const wxUrl = `${WX}?latitude=${fix(lat)}&longitude=${fix(lon)}&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m,is_day`
    + `&hourly=temperature_2m,precipitation_probability,weather_code,wind_speed_10m,is_day&daily=sunrise,sunset,temperature_2m_max,temperature_2m_min,uv_index_max,precipitation_probability_max&timezone=auto&past_days=1&forecast_days=5`;
  const [aq, wx] = await Promise.all([getJSON(aqUrl), getJSON(wxUrl).catch(() => null)]);
  return normalise(aq, wx);
}

function normalise(aq, wx) {
  const h = aq.hourly;
  const india = indiaAqiSeries(h);
  const times = h.time;
  // index of the current hour in the hourly arrays
  const nowKey = (aq.current && aq.current.time ? aq.current.time : times[0]).slice(0, 13);
  let nowIndex = times.findIndex((t) => t.slice(0, 13) === nowKey);
  if (nowIndex < 0) nowIndex = 0;

  const wxIndex = wx ? new Map(wx.hourly.time.map((t, i) => [t, i])) : new Map();
  const hours = times.map((t, i) => {
    const wi = wxIndex.get(t);
    return {
      time: t,
      us: h.us_aqi[i], eu: h.european_aqi[i], in: india.values[i], inDominant: india.dominant[i],
      pm2_5: h.pm2_5[i], pm10: h.pm10[i], uv: h.uv_index ? h.uv_index[i] : null,
      temp: wi != null ? wx.hourly.temperature_2m[wi] : null,
      rain: wi != null ? wx.hourly.precipitation_probability[wi] : null,
      code: wi != null ? wx.hourly.weather_code[wi] : null,
      wind: wi != null ? wx.hourly.wind_speed_10m[wi] : null,
      isDay: wi != null ? wx.hourly.is_day[wi] : null,
    };
  });

  const pollen = {};
  for (const p of POLLEN) {
    const arr = h[p];
    if (!arr || arr.every((v) => v == null)) continue;
    const next24 = arr.slice(nowIndex, nowIndex + 24).filter((v) => v != null);
    if (next24.length) pollen[p.replace('_pollen', '')] = Math.max(...next24);
  }

  const cur = aq.current || {};
  const pmDay = hours.slice(Math.max(0, nowIndex - 23), nowIndex + 1).map((x) => x.pm2_5).filter((v) => v != null);
  return {
    timezone: aq.timezone, tzAbbr: aq.timezone_abbreviation, utcOffset: aq.utc_offset_seconds, elevation: aq.elevation,
    lat: aq.latitude, lon: aq.longitude,
    now: {
      time: cur.time, us: cur.us_aqi, eu: cur.european_aqi, in: india.values[nowIndex], inDominant: india.dominant[nowIndex],
      pm2_5: cur.pm2_5, pm10: cur.pm10, nitrogen_dioxide: cur.nitrogen_dioxide, ozone: cur.ozone, sulphur_dioxide: cur.sulphur_dioxide, carbon_monoxide: cur.carbon_monoxide, dust: cur.dust, uv: cur.uv_index,
      pm25DayMean: pmDay.length ? pmDay.reduce((a, b) => a + b, 0) / pmDay.length : null,
    },
    weather: wx ? {
      temp: wx.current.temperature_2m, feels: wx.current.apparent_temperature, humidity: wx.current.relative_humidity_2m, wind: wx.current.wind_speed_10m,
      windDir: wx.current.wind_direction_10m, code: wx.current.weather_code, isDay: wx.current.is_day,
      daily: wx.daily.time.map((d, i) => ({ date: d, sunrise: wx.daily.sunrise[i], sunset: wx.daily.sunset[i], tmax: wx.daily.temperature_2m_max[i], tmin: wx.daily.temperature_2m_min[i], uvMax: wx.daily.uv_index_max[i], rainMax: wx.daily.precipitation_probability_max[i] })),
    } : null,
    hours, nowIndex, pollen,
    fetchedAt: Date.now(),
  };
}

export async function searchPlaces(q) {
  if (!q || q.trim().length < 2) return [];
  const j = await getJSON(`${GEO}?name=${encodeURIComponent(q.trim())}&count=7&language=en&format=json`, { timeout: 8000 });
  return (j.results || []).map((r) => ({
    name: r.name, region: [r.admin1, r.country].filter(Boolean).join(', '), country: r.country_code,
    lat: r.latitude, lon: r.longitude, population: r.population || 0,
  }));
}

export async function reverseGeocode(lat, lon) {
  try {
    const j = await getJSON(`${REV}?latitude=${fix(lat)}&longitude=${fix(lon)}&localityLanguage=en`, { timeout: 6000 });
    const name = j.city || j.locality || j.principalSubdivision || 'Your location';
    return { name, region: [j.principalSubdivision !== name ? j.principalSubdivision : null, j.countryName].filter(Boolean).join(', '), country: j.countryCode };
  } catch {
    return { name: 'Your location', region: `${Number(lat).toFixed(2)}, ${Number(lon).toFixed(2)}` };
  }
}
