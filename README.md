# SkyWatch Weather

[Live dashboard](https://skywatch-weather.onrender.com/dashboard)

A Flask weather app by Yawar Nazir Sheikh and Muhammad Yaseen. The public dashboard uses Open-Meteo for model-based conditions and forecasts across India and opens in Anantnag by default.

- Search for a city or town through Open-Meteo's India-filtered geocoder.
- View current conditions, the next 24 hours, a seven-day forecast, and seven days of recent model estimates.
- Download past daily estimates as CSV. All display times use IST.
- Forecast responses are cached for 10 minutes per process. If the provider fails, a cached forecast up to three hours old is labeled explicitly.
- Search results depend on locality coverage in the geocoder. Model estimates can differ from conditions measured at a specific site.

## Run locally

```sh
python -m pip install -r requirements.txt
python -m flask --app app run
```

Open [the dashboard](http://127.0.0.1:5000/dashboard). An internet connection is required for data. The dashboard uses Open-Meteo's non-commercial public endpoints and needs no API key, database, or ESP8266. Review [Open-Meteo's terms](https://open-meteo.com/en/terms) before other uses.

## Deploy

Use the existing Render/Gunicorn entry point in the Procfile. The forecast feature needs outbound HTTPS access to Open-Meteo.

## Original personal station

The original sensor dashboard is available at `/station`. Its ingestion, history, and export endpoints still use PostgreSQL and the configured `API_KEY`. Provider forecasts and model history are separate from personal sensor and demo data.

See [the original hardware documentation](https://github.com/yawar2756/skywatch/blob/59dadcdf1961832d619a49000c1fa6b694f1b931/README.md) for wiring and firmware setup.
