// Run with:  node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { levelOf, subIndexIN, indiaAqiSeries, cigarettes, bestWindow, dailySummary, weatherNotes } from '../js/aqi.js';

test('US AQI levels', () => {
  assert.equal(levelOf('us', 42).label, 'Good');
  assert.equal(levelOf('us', 100).label, 'Moderate');
  assert.equal(levelOf('us', 101).label, 'Unhealthy for sensitive groups');
  assert.equal(levelOf('us', 184).label, 'Unhealthy');
  assert.equal(levelOf('us', 420).label, 'Hazardous');
  assert.equal(levelOf('us', null), null);
});

test('India AQI sub-indices follow CPCB breakpoints', () => {
  assert.equal(subIndexIN('pm2_5', 30), 50);
  assert.equal(subIndexIN('pm2_5', 60), 100);
  assert.equal(subIndexIN('pm2_5', 90), 200);
  assert.equal(subIndexIN('pm2_5', 105), 250);
  assert.equal(subIndexIN('pm10', 100), 100);
  assert.equal(subIndexIN('pm10', 250), 200);
  assert.equal(subIndexIN('carbon_monoxide', 2000), 100); // 2 mg/m³
  assert.equal(levelOf('in', 250).label, 'Poor');
  assert.equal(levelOf('in', 450).label, 'Severe');
});

test('India AQI series uses 24h averages and needs 3 pollutants incl. PM', () => {
  const n = 30;
  const hourly = { pm2_5: Array(n).fill(75), pm10: Array(n).fill(120), nitrogen_dioxide: Array(n).fill(30) };
  const { values, dominant } = indiaAqiSeries(hourly);
  assert.equal(values[29], 150); // PM2.5 75 → 150 beats PM10 120 → 113
  assert.equal(dominant[29], 'pm2_5');
  const missing = indiaAqiSeries({ pm2_5: Array(n).fill(75), pm10: Array(n).fill(80) });
  assert.equal(missing.values[29], null);
});

test('cigarette equivalent', () => {
  assert.equal(cigarettes(22), 1);
  assert.equal(cigarettes(110), 5);
  assert.equal(cigarettes(null), null);
});

test('best window prefers clean daytime hours and skips night', () => {
  const hours = Array.from({ length: 24 }, (_, h) => ({ time: `2026-12-16T${String(h).padStart(2, '0')}:00`, aqi: h === 3 || h === 4 ? 5 : h === 14 || h === 15 ? 40 : 150 }));
  const b = bestWindow(hours, { len: 2 });
  assert.equal(b.start, 14);
  assert.equal(b.avg, 40);
});

test('best window avoids rain when similar', () => {
  const hours = Array.from({ length: 24 }, (_, h) => ({ time: `2026-12-16T${String(h).padStart(2, '0')}:00`, aqi: 60, rain: h >= 9 && h <= 12 ? 90 : 0 }));
  hours[10].aqi = 55; hours[11].aqi = 55;
  const b = bestWindow(hours, { len: 2 });
  assert.ok(b.start < 9 || b.start > 12);
});

test('daily summary needs at least 12 hours', () => {
  const times = [...Array.from({ length: 24 }, (_, h) => `2026-12-16T${String(h).padStart(2, '0')}:00`), '2026-12-17T00:00'];
  const vals = [...Array(24).fill(0).map((_, i) => 100 + i), 300];
  const d = dailySummary(times, vals);
  assert.equal(d.length, 1);
  assert.deepEqual([d[0].min, d[0].max], [100, 123]);
});

test('weather notes explain stagnant air', () => {
  const notes = weatherNotes({ wind: 3, rainProb: 0, humidity: 90, temp: 12, uvMax: 2, level: 3 });
  assert.ok(notes.some((n) => /linger/.test(n)));
  assert.ok(notes.some((n) => /traps smog/.test(n)));
});
