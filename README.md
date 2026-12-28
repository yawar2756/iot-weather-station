# 🌩️ GPCA Smart Weather Station

> Weather forecasts, virtual IoT and optional campus sensors at Government Polytechnic College Anantnag
> *Engineered by Yawar Nazir Sheikh & Muhammad Yaseen — CSE Department*

---

<p align="center">
  <img src="https://img.shields.io/badge/ESP8266-Platform-000?style=for-the-badge&logo=espressif" alt="ESP8266" />
  <img src="https://img.shields.io/badge/Flask-Python-000?style=for-the-badge&logo=flask" alt="Flask" />
  <img src="https://img.shields.io/badge/PostgreSQL-Cloud-000?style=for-the-badge&logo=postgresql" alt="PostgreSQL" />
  <img src="https://img.shields.io/badge/Chart.js-Realtime-000?style=for-the-badge&logo=chartdotjs" alt="Chart.js" />
  <img src="https://img.shields.io/badge/Render-Deploy-000?style=for-the-badge&logo=render" alt="Render" />
</p>

---

## Explore the station

[Open dashboard](https://gpca-weather-station.onrender.com/dashboard) · [Try virtual IoT](https://gpca-weather-station.onrender.com/dashboard?source=virtual)

The dashboard works without a board, database or write key. Choose a source above the readings.

| Mode | What you see |
|---|---|
| Auto | The GPCA device if it reported in the last 35 seconds, then weather models for Anantnag, then a labeled simulation during an outage |
| Weather API | Modeled weather for a searched city or a point selected on the map |
| Virtual IoT | Simulated temperature, humidity, wind, day/night and rain for a virtual ESP8266 in Anantnag |
| Hardware | Only fresh readings from GPCA-STATION-01. Offline status and the last signal remain visible when available. |

Selecting Auto, Hardware or Virtual IoT returns to Anantnag. The seven-day forecast always comes from [Open-Meteo](https://open-meteo.com/). It remains separate from the active readings. When unavailable, the forecast stays empty.

## Hybrid API

| GET endpoint | Result |
|---|---|
| /api/station | Physical sensor status, last signal, age in seconds and readings when available |
| /api/station?history=1 | Also includes hourly aggregates for the same device over the last seven days |
| /api/virtual | Simulated values and 168 hourly samples generated without writing to PostgreSQL |
| /api/met?lat=33.73068&lon=75.15418 | MET Norway hourly estimates, UTC timestamps, Celsius and m/s. |
| /api/outlook?lat=33.73068&lon=75.15418 | Open-Meteo current, hourly and daily JSON. Invalid coordinates return 400. Provider errors return 503. |

Station and simulation responses use the same order for values (°C, humidity %, wind km/h). History rows begin with the local timestamp in IST. Null means unavailable. A hardware status other than online excludes the reading from current conditions. The original database APIs below remain available for firmware clients and diagnostics.

The browser refreshes model data every 15 minutes. If the direct request fails, Flask retries through a bounded 64-entry, 15-minute process cache. Physical devices are checked every 10 seconds when online and every minute when disconnected. Virtual readings refresh every 10 seconds. Background tabs pause polling.

Use the history selector to compare temperature, humidity and wind. The 12-hour chart uses hourly samples. Seven-day means include the current partial day and skip missing values. CSV exports contain the active source's hourly history. Use Print / Save PDF for a dashboard report.

Condition alerts are simple thresholds (≤5 °C, ≥40 °C, wind ≥30 km/h and reported precipitation). Optional browser notifications require permission and an open dashboard. Simulated readings never send notifications. Consult official local warnings for safety decisions.

City queries go to [Open-Meteo geocoding](https://open-meteo.com/en/docs/geocoding-api) using GeoNames. Selected coordinates go to Open-Meteo and, rounded to four decimals via Flask, [MET Norway](https://api.met.no/) ([CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Current air temperature uses a time-matched median of ECMWF, NOAA GFS and DWD ICON guidance. The browser requests these three models directly, with the server as backup. MET Norway supplies the fallback temperature when available, followed by Open-Meteo Best Match. The dashboard labels the active source. Other forecast metrics use Open-Meteo. The Kashmir dashboard shows recent IMD Qazi Gund and Srinagar Airport observations independently. The map uses [Leaflet](https://leafletjs.com/) and [OpenStreetMap](https://www.openstreetmap.org/copyright). This educational deployment uses the [free noncommercial weather service](https://open-meteo.com/en/terms).

## Run without hardware

Install Python 3.11 or later and run these commands from the repository root.

```sh
python -m pip install -r requirements.txt
python -m flask --app app run
```

Visit http://127.0.0.1:5000/dashboard. Run the backend suite with python -m unittest discover -s tests and the JavaScript suite with node --test tests/*.test.js.

## 🛠️ Hardware Specification

| Component | Sensor | Pin |
|-----------|--------|-----|
| Microcontroller | ESP8266 Wi-Fi SoC | — |
| Temperature & Humidity | DHT11 | D4 |
| Precipitation | Rain Detection Module | D6 |
| Wind Speed | Anemometer Pulse Counter (GPIO Interrupt) | D5 |
| Light level | LDR module (digital: dark / bright) | D2 |

### Known sensor limits (read before trusting the numbers)

- **DHT11 reads 0–50 °C only (±2 °C, ±5 % RH).** It cannot report sub-zero temperatures. For Kashmir winters use a DHT22 or BME280.
- **Light level is not visibility.** The LDR module is a day/night switch (25 % / 90 %). Because of that, the "Low Visibility" alert is disabled unless you set `VISIBILITY_ALERT_ENABLED=1`.
- **Rain is wet / dry only.** The intensity value is a fixed placeholder, not a measurement.
- **Wind speed** assumes 2.4 km/h per pulse-per-second. Set `WIND_KMH_PER_HZ` in the firmware to match your anemometer's datasheet.
- **No wind vane**, so wind direction is not measured (shown as N/A).
- A sensor that is not fitted can be switched off with the `HAS_*` flags at the top of `weather_station.ino`. Missing data is sent as `null` and shown as `--`, never as a fake number.

All sensor data is packaged as JSON via ArduinoJson and transmitted securely over HTTPS with TLS certificate fingerprint validation to prevent MITM attacks.

---

## 📁 Repository Structure

```
iot-weather-station/
├── app.py                      # Flask backend (API, DB, seeding)
├── Procfile                    # Render WSGI entry point
├── weather_station.ino         # ESP8266 firmware
├── config.h                    # Placeholder template only (safe to commit)
├── config.private.h.example    # Copy to config.private.h and fill in secrets (git-ignored)
├── templates/
│   ├── index.html              # Landing page
│   ├── dashboard.html          # Live monitoring dashboard
│   └── about.html              # System architecture docs
├── static/
│   ├── css/
│   │   ├── main.css            # Shared design system
│   │   ├── index.css           # Landing page styles
│   │   ├── dashboard.css       # Dashboard styles
│   │   └── about.css           # Docs page styles
│   ├── js/
│   │   ├── dashboard.js        # Polling, rendering, chart
│   │   ├── index.js            # Landing page status badge
│   │   └── about.js            # Service worker registration
│   ├── favicon.png             # 128x128
│   ├── icon-192.png            # PWA icons
│   ├── icon-512.png
│   ├── manifest.json
│   └── service-worker.js       # Offline support (network-first for pages and API)
├── CHANGES.md                  # What changed in the v2 review pass
└── README.md                   # You are here
```

---

## 🚀 Getting Started

### Prerequisites

- Python 3.11+
- PostgreSQL only for storing hardware readings
- ESP8266 (for hardware deployment)

### ESP8266 Hardware Setup

```bash
# 1. Copy the template and fill in YOUR values
cp config.private.h.example config.private.h
# 2. Edit config.private.h with your secrets
#    - API_KEY (must match Render env var)
#    - WIFI_SSID / WIFI_PASS
#    - SERVER_URL (your Render URL)
# 3. Open weather_station.ino in Arduino IDE / PlatformIO
# 4. Upload to ESP8266
```

⚠️ **Never commit `config.private.h`** — it's in `.gitignore` for your security.

---

## 🔌 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/` | Landing page |
| `GET` | `/dashboard` | Live monitoring dashboard |
| `GET` | `/about` | System documentation |
| `GET` | `/api/latest` | Latest sensor reading |
| `GET` | `/api/history?mode=hourly\|daily` | Chart history (12h / 7d) |
| `POST` | `/api/data` | Receive sensor data (ESP8266) |
| `GET` | `/api/export` | Download CSV (last 7 days) |
| `POST` | `/api/seed?live=1` | Insert a live demo reading (needs `ENABLE_SEED=1` + `x-api-key` header) |
| `POST` | `/api/seed?days=7` | Backfill 7 days of demo data (same requirements) |
| `DELETE` | `/api/seed` | Clear all demo rows (same requirements) |

---

## Legacy demo rows

Leave ENABLE_SEED disabled. The virtual mode needs no seeding. Older DEMO-SIM records can appear in legacy database exports and /api/latest. The hybrid hardware endpoint selects only GPCA-STATION-01.

## ☁️ Deployment (Render)

1. Connect your GitHub repo to [Render](https://render.com)
2. Add environment variables:

   | Variable | Required | Purpose |
   |---|---|---|
   | `DATABASE_URL` | hardware only | PostgreSQL connection string |
   | `API_KEY` | hardware only | Shared secret the ESP8266 sends in `x-api-key` |
   | `ENABLE_SEED` | no | `1` enables the demo-data endpoints |
   | `RETENTION_DAYS` | no | Delete readings older than this (default 90, `0` = keep forever) |
   | `VISIBILITY_ALERT_ENABLED` | no | `1` re-enables the light-based "Low Visibility" alert |
3. Deploy using the included `Procfile`:
   ```
   web: gunicorn app:app --workers 1 --bind 0.0.0.0:${PORT:-8000}
   ```

   Render's free tier sleeps after ~15 minutes without traffic. The first visit after inactivity can take longer.
4. Visit your Render URL and start monitoring

---

## 🤝 Contributors

<table>
  <tr>
    <td align="center"><b>Yawar Nazir Sheikh</b></td>
    <td align="center"><b>Muhammad Yaseen</b></td>
  </tr>
  <tr>
    <td>CSE Department</td>
    <td>CSE Department</td>
  </tr>
  <tr>
    <td>GPC Anantnag</td>
    <td>GPC Anantnag</td>
  </tr>
</table>

---

## 📄 License

© GPCA Smart Weather Station Project — Government Polytechnic College Anantnag. No open-source license has been chosen yet; add a `LICENSE` file if you want others to reuse the code.

---

<p align="center">
  Made with ⚡ and ☔ by IoT Lab @ GPCA
</p>
