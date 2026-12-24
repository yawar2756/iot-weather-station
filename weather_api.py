"""India location search and model-based weather forecasts."""
from collections import OrderedDict
from datetime import datetime, timezone
import json
from threading import Lock
from time import monotonic
from urllib.parse import urlencode
from urllib.request import urlopen

from flask import Blueprint, jsonify, request

weather = Blueprint("weather", __name__)
SEARCH = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST = "https://api.open-meteo.com/v1/forecast"
DEFAULT_LOCATION = {"name": "Anantnag", "region": "Jammu and Kashmir",
                    "latitude": 33.73, "longitude": 75.15}
_cache = OrderedDict()
_lock = Lock()
_stripes = [Lock() for _ in range(32)]


def fetch(url, params, ttl, stale_for=0):
    key = url + "?" + urlencode(params)
    with _stripes[hash(key) % len(_stripes)]:
        with _lock:
            cached = _cache.get(key)
            if cached:
                _cache.move_to_end(key)
        now = monotonic()
        if cached and now - cached[0] < ttl:
            return cached[1], False
        try:
            with urlopen(key, timeout=10) as response:
                data = json.load(response)
            if not isinstance(data, dict) or data.get("error"):
                raise ValueError("Invalid provider response")
            if url == FORECAST and not all(
                isinstance(data.get(part), dict) and data[part].get("time")
                for part in ("current", "hourly", "daily")
            ):
                raise ValueError("Incomplete forecast")
        except (OSError, ValueError) as error:
            if cached and now - cached[0] < stale_for:
                return cached[1], True
            raise RuntimeError("Weather provider unavailable") from error

        data["fetched_at"] = datetime.now(timezone.utc).isoformat()
        with _lock:
            _cache[key] = (monotonic(), data)
            if len(_cache) > 256:
                _cache.popitem(last=False)
        return data, False


@weather.get("/api/india/locations")
def locations():
    query = " ".join(request.args.get("q", "").split())
    if not 2 <= len(query) <= 80:
        return jsonify(error="Enter a city or town (2–80 characters)."), 400
    try:
        data, _ = fetch(SEARCH, {"name": query.casefold(), "count": 10,
                                 "countryCode": "IN", "language": "en"}, 3600)
    except RuntimeError:
        return jsonify(error="Location search is temporarily unavailable."), 503
    return jsonify(locations=[
        {"name": place["name"], "region": place.get("admin1", ""),
         "latitude": place["latitude"], "longitude": place["longitude"]}
        for place in data.get("results", [])
        if place.get("country_code") == "IN"
        and all(field in place for field in ("name", "latitude", "longitude"))
    ])


@weather.get("/api/india/forecast")
def forecast():
    try:
        latitude = float(request.args.get("lat", DEFAULT_LOCATION["latitude"]))
        longitude = float(request.args.get("lon", DEFAULT_LOCATION["longitude"]))
    except ValueError:
        return jsonify(error="Invalid forecast coordinates."), 400
    if not (6 <= latitude <= 38 and 67 <= longitude <= 98):
        return jsonify(error="Coordinates are outside the India coverage area."), 400
    params = {
        "latitude": round(latitude, 2), "longitude": round(longitude, 2),
        "timezone": "Asia/Kolkata", "forecast_days": 7, "past_days": 7,
        "current": "temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,wind_direction_10m,wind_gusts_10m,surface_pressure,cloud_cover",
        "hourly": "temperature_2m,precipitation_probability,weather_code",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,uv_index_max,sunrise,sunset",
    }
    try:
        data, stale = fetch(FORECAST, params, 600, 10800)
    except RuntimeError:
        return jsonify(error="Forecast is temporarily unavailable. Please try again.",
                       forecast_params=params), 503
    return jsonify(**data, stale=stale, source="Open-Meteo")
