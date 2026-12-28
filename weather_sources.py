"""Read-only sources for the hybrid GPCA dashboard. No synthetic database writes."""
from datetime import datetime, timedelta, timezone
from functools import lru_cache
import json
import math
import random
import time
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from email.utils import parsedate_to_datetime
from collections import OrderedDict

from flask import jsonify, request

IST = timezone(timedelta(hours=5, minutes=30))
METEO = "https://api.open-meteo.com/v1/forecast"
CURRENT = "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code,is_day,apparent_temperature,wind_direction_10m"
HOURLY = "temperature_2m,relative_humidity_2m,wind_speed_10m"
DAILY = "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max"


@lru_cache(maxsize=64)
def outlook(lat, lon, bucket):
    """Small, process-local fallback cache. Never accept a URL from a client."""
    params = dict(latitude=lat, longitude=lon, current=CURRENT, hourly=HOURLY,
                  daily=DAILY, timezone="auto", past_days=7, forecast_days=7)
    with urlopen(METEO + "?" + urlencode(params, safe=","), timeout=5) as response:
        data = json.loads(response.read(300000))
    if not isinstance(data, dict) or not all(k in data for k in ("current", "hourly", "daily")):
        raise ValueError("Invalid forecast")
    return data


@lru_cache(maxsize=128)
def places(name, day):
    query = urlencode(dict(name=name, count=6, language="en"))
    with urlopen("https://geocoding-api.open-meteo.com/v1/search?" + query, timeout=6) as response:
        data = json.loads(response.read(100000))
    if not isinstance(data, dict) or not isinstance(data.get("results", []), list):
        raise ValueError("Invalid location response")
    return data


MET_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
MET_AGENT = "GPCAWeather/1.0 (https://github.com/yawar2756/iot-weather-station)"
met_cache = OrderedDict()


def met_hours(lat, lon):
    key = (round(lat, 4), round(lon, 4))
    now = time.time()
    expires, rows = met_cache.get(key, (0, None))
    if expires > now:
        return expires, rows
    url = MET_URL + "?" + urlencode(dict(lat=key[0], lon=key[1]))
    with urlopen(Request(url, headers={"User-Agent": MET_AGENT}), timeout=5) as response:
        data = json.loads(response.read(500000))
        expiry = response.headers.get("Expires")
        expires = parsedate_to_datetime(expiry).timestamp() if expiry else now + 1800
    rows = []
    for point in data["properties"]["timeseries"][:12]:
        details = point["data"]["instant"]["details"]
        temp = details.get("air_temperature")
        if not isinstance(temp, (float, int)) or not -95 <= temp <= 65:
            continue
        rows.append(dict(time=point["time"], temp=temp, humidity=details.get("relative_humidity"),
                         wind=details.get("wind_speed"), direction=details.get("wind_from_direction"),
                         symbol=point["data"].get("next_1_hours", {}).get("summary", {}).get("symbol_code", "")))
    if not rows:
        raise ValueError("Missing hourly temperatures")
    met_cache[key] = (expires, rows)
    if len(met_cache) > 256:
        met_cache.popitem(last=False)
    return expires, rows


TEMPERATURE_MODELS = ("ecmwf_ifs025", "gfs_seamless", "icon_seamless")
AVIATION = "https://aviationweather.gov/api/data/metar?ids=VISR&format=json"


@lru_cache(maxsize=128)
def guidance(lat, lon, bucket):
    params = dict(latitude=lat, longitude=lon, hourly="temperature_2m", past_hours=2, forecast_hours=3,
                  models=",".join(TEMPERATURE_MODELS), timezone="GMT")
    with urlopen(METEO + "?" + urlencode(params), timeout=5) as response:
        return json.loads(response.read(16000))["hourly"]


@lru_cache(maxsize=4)
def airport_observation(bucket):
    with urlopen(AVIATION, timeout=4) as response:
        reports = json.loads(response.read(24000))
    cutoff = time.time()
    for report in reports:
        stamp, temp = report.get("obsTime"), report.get("temp")
        if (report.get("icaoId") == "VISR" and isinstance(stamp, (int, float))
                and 0 <= cutoff - stamp <= 7200 and isinstance(temp, (int, float))
                and -95 <= temp <= 65):
            return dict(station="Srinagar Airport (VISR)", time=stamp, temp=temp,
                        lat=33.987, lon=74.774)
    return None


IMD_SYNOPS = ("https://wis2box.imd.gov.in/oapi/collections/"
              "urn:wmo:md:in-imd:surface-based-observations.synop/items")


@lru_cache(maxsize=4)
def qazi_observation(bucket):
    query = urlencode(dict(f="json", limit=40, bbox="75.07,33.57,75.10,33.60",
                           sortby="-reportTime"), safe=",")
    with urlopen(IMD_SYNOPS + "?" + query, timeout=5) as response:
        records = json.loads(response.read(100000))["features"]
    for feature in records:
        row = feature["properties"]
        if (row.get("wigos_station_identifier") != "0-20000-0-42044"
                or row.get("name") != "air_temperature" or row.get("units") != "Celsius"):
            continue
        stamp = datetime.fromisoformat(row["phenomenonTime"]).timestamp()
        temp = row["value"]
        if 0 <= time.time() - stamp <= 21600 and isinstance(temp, (int, float)) and -95 <= temp <= 65:
            return dict(station="IMD Qazi Gund", time=stamp, temp=temp,
                        lat=33.58333, lon=75.08333)
    return None


def sample(moment):
    """Stable for each ten-second interval, with correlated daily cycles."""
    seed = int(moment.timestamp()) // 10
    rng = random.Random(seed)
    wave = math.sin((moment.hour + moment.minute / 60 - 9) * math.pi / 12)
    temp = 12 + 7 * wave + 2 * math.sin(moment.timestamp() / 96000)
    return [round(temp + rng.uniform(-.3, .3), 1),
            round(68 - 21 * wave + rng.uniform(-2, 2)),
            round(8 + 4 * wave + rng.uniform(-3, 3), 1)]


def virtual(now):
    start = now.replace(minute=0, second=0, microsecond=0)
    history = []
    for i in reversed(range(168)):
        ts = start - timedelta(hours=i)
        history.append([ts.strftime("%Y-%m-%dT%H:%M"), *sample(ts)])
    return dict(source="virtual", device="DEMO-SIM", time=now.isoformat(timespec="seconds"),
                values=sample(now), history=history,
                rain="Simulated rain" if (int(now.timestamp()) // 3600) % 9 == 0 else "Dry",
                light=90 if 7 <= now.hour < 18 else 25, direction=None)


def register_sources(app, db_cursor, device, timeout, configured):
    @app.get("/api/virtual")
    def simulation():
        response = jsonify(virtual(datetime.now(IST)))
        response.headers["Cache-Control"] = "public, max-age=5"
        return response

    @app.get("/api/places")
    def city_search():
        name = request.args.get("name", "").strip()
        if not 2 <= len(name) <= 80:
            return jsonify(error="Enter a city name"), 400
        try:
            return jsonify(places(name, int(time.time()) // 86400))
        except (OSError, ValueError):
            return jsonify(error="City search unavailable"), 503

    @app.get("/api/temperature")
    def temperature_guidance():
        lat = request.args.get("lat", type=float)
        lon = request.args.get("lon", type=float)
        if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            return jsonify(error="Valid lat and lon are required"), 400
        try:
            return jsonify(guidance(round(lat, 4), round(lon, 4), int(time.time()) // 900))
        except (OSError, ValueError, KeyError, TypeError):
            return jsonify(error="Temperature guidance unavailable"), 503

    @app.get("/api/imd-observation")
    def imd_observation():
        try:
            response = jsonify(observation=qazi_observation(int(time.time()) // 600))
            response.headers["Cache-Control"] = "public, max-age=120"
            return response
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return jsonify(observation=None), 503

    @app.get("/api/regional-observation")
    def regional_observation():
        try:
            response = jsonify(observation=airport_observation(int(time.time()) // 300))
            response.headers["Cache-Control"] = "public, max-age=120"
            return response
        except (OSError, ValueError, TypeError, AttributeError):
            return jsonify(observation=None), 503

    @app.get("/api/met")
    def met_forecast():
        lat = request.args.get("lat", type=float)
        lon = request.args.get("lon", type=float)
        if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            return jsonify(error="Valid lat and lon are required"), 400
        try:
            expires, rows = met_hours(lat, lon)
            response = jsonify(hours=rows)
            response.headers["Cache-Control"] = f"public, max-age={max(0, int(expires-time.time()))}"
            return response
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            return jsonify(error="MET Norway unavailable"), 503

    @app.get("/api/outlook")
    def forecast():
        lat = request.args.get("lat", type=float)
        lon = request.args.get("lon", type=float)
        if lat is None or lon is None or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            return jsonify(error="Valid lat and lon are required"), 400
        try:
            response = jsonify(outlook(round(lat, 4), round(lon, 4), int(time.time()) // 900))
            response.headers["Cache-Control"] = "public, max-age=300"
            return response
        except (OSError, ValueError):
            return jsonify(error="Weather provider unavailable"), 503

    @app.get("/api/station")
    def station():
        if not configured:
            return jsonify(source="hardware", status="unconfigured")
        try:
            with db_cursor() as cur:
                cur.execute("""
                    SELECT created_at, temperature, humidity, wind_speed, rain_status,
                           visibility, wind_direction,
                           EXTRACT(EPOCH FROM ((NOW() AT TIME ZONE 'UTC') - created_at))
                    FROM weather WHERE device = %s ORDER BY created_at DESC LIMIT 1
                """, (device,))
                row = cur.fetchone()
                if not row:
                    return jsonify(source="hardware", status="offline")
                age = int(row[7])
                active = 0 <= age <= timeout and any(v is not None for v in row[1:6])
                data = dict(source="hardware", device=device, age=age,
                            status="online" if active else "offline",
                            time=row[0].replace(tzinfo=timezone.utc).astimezone(IST).isoformat(),
                            values=list(row[1:4]), rain=row[4], light=row[5], direction=row[6])
                if request.args.get("history") == "1":
                    cur.execute("""
                        SELECT date_trunc('hour',created_at + INTERVAL '5 hours 30 minutes'),
                               AVG(temperature), AVG(humidity), AVG(wind_speed)
                        FROM weather WHERE device = %s
                        AND created_at >= (NOW() AT TIME ZONE 'UTC') - INTERVAL '7 days'
                        GROUP BY 1 ORDER BY 1
                    """, (device,))
                    data["history"] = [[ts.strftime("%Y-%m-%dT%H:%M"), t, h, w]
                                       for ts, t, h, w in cur.fetchall()]
                response = jsonify(data)
                response.headers["Cache-Control"] = "no-store"
                return response
        except Exception:
            app.logger.warning("Station storage unavailable")
            return jsonify(source="hardware", status="unavailable"), 503
