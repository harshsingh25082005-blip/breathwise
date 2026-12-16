# 🌬️ Breathwise: is the air safe to go outside?

**Live air quality for any city, in plain language.** Breathwise tells you whether it’s OK to run, let kids play or open the windows, finds the **cleanest hours of the day**, and shows how many cigarettes the air you’re breathing equals.

![Breathwise](icons/og.png)

## Why

Air pollution is the world’s biggest environmental health risk. Winter smog in South Asia, wildfire smoke in North America and Europe, and dust storms in the Middle East affect billions of people. AQI apps usually show a number and a colour. People need to know **what to do and when**. Breathwise answers that directly.

## Features

- **Current AQI** in three standards you can switch between: **US EPA AQI**, **India National AQI** (computed from raw concentrations using CPCB breakpoints and 24-hour/8-hour averaging), and the **European AQI**.
- **48-hour hourly timeline** in official category colours, with night shading, the peak hour, and a **“best window”** bracket: the cleanest 2-hour daytime slot in the next 24 hours, avoiding rain.
- **“Should I…”** guidance for running, kids playing, walking/commuting, opening windows, masks and air purifiers, based on US EPA health messaging, so the advice stays the same whichever scale you display.
- **Cigarette equivalent** of the last 24 hours of PM2.5 (Berkeley Earth’s 22 µg/m³ ≈ 1 cigarette).
- **Pollutant breakdown** (PM2.5, PM10, NO₂, O₃, SO₂, CO) as multiples of the **WHO 2021 guidelines**.
- **Weather & why**: wind, humidity, rain and UV, with notes on how they affect pollution (stagnant air, inversions, rain washout), plus pollen levels where available (Europe).
- **5-day outlook** with the worst and best hour each day.
- **Saved places** to compare cities, plus shareable links (`#lat,lon,Name`).
- Search any city worldwide, or use your location. Installable PWA, light/dark theme, responsive down to 360 px.

## Data sources (free, no API keys)

| What | Source |
|---|---|
| Air quality (hourly, 5-day forecast) | [Copernicus Atmosphere Monitoring Service](https://atmosphere.copernicus.eu/) via the [Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api), CC BY 4.0 |
| Weather | [Open-Meteo Forecast API](https://open-meteo.com/) |
| City search | Open-Meteo Geocoding (GeoNames) |
| “My location” name | [BigDataCloud](https://www.bigdatacloud.com/) client-side reverse geocoding |

Open-Meteo is free for **non-commercial** use with attribution (shown in the footer). For commercial use, get an Open-Meteo API subscription and add `&apikey=…` in `js/api.js`.

> Air-quality values are **model estimates** on a ~10–40 km grid. They describe the general air over an area and can differ from a single nearby monitoring station. The site says so in the footer.

## Deploy (static, no build step)

- **Netlify** (hosts the live site): drag the folder onto <https://app.netlify.com/drop>, connect the repo, or run `npx netlify-cli deploy --prod --dir .`.
- **GitHub Pages**: Settings → Pages → Source: *Deploy from a branch* (`main`, `/`). `.github/workflows/tests.yml` only runs the tests.
- **Vercel**: `npx vercel --prod`.
- **Cloudflare Pages**: `npx wrangler pages deploy .`

Security headers (strict CSP allowing only the data APIs above) are in `_headers` / `vercel.json`, and a matching meta CSP is in `index.html` for hosts that can’t set headers.

## Develop

```bash
npm start   # http://localhost:5174, zero-dependency static server
npm test    # unit tests for AQI maths (CPCB breakpoints, best window, summaries)
```

```
js/aqi.js     scales, India AQI from concentrations, advice, best window (pure, tested)
js/api.js     Open-Meteo + geocoding fetchers, data normalisation
js/charts.js  48-hour SVG timeline
js/app.js     state, search, saved places, rendering
```

## License

MIT
