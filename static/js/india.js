(() => {
  const get = (id) => document.getElementById(id);
  const app = get('weather-app');
  const fallback = JSON.parse(app.dataset.default);
  const date = new Intl.DateTimeFormat('en-IN', {
    weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC'
  });
  const names = {
    0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast',
    45: 'Fog', 48: 'Freezing fog', 51: 'Light drizzle', 53: 'Drizzle',
    55: 'Heavy drizzle', 56: 'Freezing drizzle', 57: 'Heavy freezing drizzle',
    61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 66: 'Freezing rain',
    67: 'Heavy freezing rain', 71: 'Light snow', 73: 'Snow', 75: 'Heavy snow',
    77: 'Snow grains', 80: 'Light showers', 81: 'Showers', 82: 'Heavy showers',
    85: 'Snow showers', 86: 'Heavy snow showers', 95: 'Thunderstorm',
    96: 'Thunderstorm with hail', 99: 'Thunderstorm with heavy hail'
  };
  let selected = fallback;
  try {
    const saved = JSON.parse(localStorage.getItem('skywatch-location') ||
      localStorage.getItem('atmosiq-location') ||
      localStorage.getItem('yawar-location') ||
      localStorage.getItem('gpca-india-location'));
    if (saved && typeof saved.name === 'string' &&
        Number.isFinite(saved.latitude) && Number.isFinite(saved.longitude) &&
        saved.latitude >= 6 && saved.latitude <= 38 &&
        saved.longitude >= 67 && saved.longitude <= 98) selected = saved;
  } catch { /* Storage may be unavailable. */ }
  let forecastRequest;
  let searchRequest;
  let shownLocation;
  let historyRows = [];

  function element(tag, text) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function format(value, unit = '') {
    return Number.isFinite(value) ? String(value) + unit : '—';
  }

  function label(place) {
    return [place.name, place.region].filter(Boolean).join(', ');
  }

  function sameLocation(a, b) {
    return a && a.name === b.name && a.latitude === b.latitude && a.longitude === b.longitude;
  }

  async function json(path, params, signal) {
    const response = await fetch(path + '?' + new URLSearchParams(params), { signal, cache: 'no-store' });
    const data = await response.json();
    if (response.status === 503 && data.forecast_params) {
      const forecast = await json('https://api.open-meteo.com/v1/forecast',
        data.forecast_params, signal);
      return { ...forecast, fetched_at: new Date().toISOString() };
    }
    if (response.status === 503 && path === '/api/india/locations') {
      const places = await json('https://geocoding-api.open-meteo.com/v1/search',
        { name: params.q.trim(), countryCode: 'IN', language: 'en', count: 10 }, signal);
      const locations = (places.results || []).filter(place => place.country_code === 'IN')
        .map(({ name, admin1, latitude, longitude }) => ({
          name, region: admin1 || '', latitude, longitude
        }));
      return { locations };
    }
    if (!response.ok) throw new Error(data.error || 'Request failed.');
    return data;
  }

  function dailyRows(daily, today, past) {
    return daily.time.flatMap((day, index) => {
      if ((day < today) !== past) return [];
      return [{
        day, condition: names[daily.weather_code[index]] || 'Unavailable',
        low: daily.temperature_2m_min[index], high: daily.temperature_2m_max[index],
        rain: daily.precipitation_sum[index], chance: daily.precipitation_probability_max[index],
        uv: daily.uv_index_max[index]
      }];
    });
  }

  function renderDays(id, rows, past) {
    get(id).replaceChildren(...rows.map((day) => {
      const row = element('tr');
      const heading = element('th', date.format(new Date(day.day + 'T00:00:00Z')));
      heading.scope = 'row';
      const rain = format(day.rain, ' mm');
      row.append(heading, ...[
        day.condition, format(day.low, '°') + ' / ' + format(day.high, '°'),
        past ? rain : format(day.chance, '%') + ' · ' + rain, format(day.uv)
      ].map((value) => element('td', value)));
      return row;
    }));
  }

  function render(data, place) {
    const current = data.current;
    const today = current.time.slice(0, 10);
    const todayIndex = data.daily.time.indexOf(today);
    get('place').textContent = label(place);
    get('condition').textContent = names[current.weather_code] || 'Conditions unavailable';
    get('temperature').textContent = format(current.temperature_2m, '°C');
    get('as-of').textContent = 'Model conditions · ' + current.time.replace('T', ' ') + ' IST';
    const solarTime = (key) => data.daily[key][todayIndex]?.slice(11) || '—';
    get('metrics').replaceChildren(...[
      ['Feels like', format(current.apparent_temperature, '°C')],
      ['Humidity', format(current.relative_humidity_2m, '%')],
      ['Wind', format(current.wind_speed_10m, ' km/h') + ' · ' + format(current.wind_direction_10m, '°')],
      ['Wind gusts', format(current.wind_gusts_10m, ' km/h')],
      ['Cloud cover', format(current.cloud_cover, '%')],
      ['Surface pressure', format(current.surface_pressure, ' hPa')],
      ['Sunrise', solarTime('sunrise')], ['Sunset', solarTime('sunset')]
    ].map(([title, value]) => {
      const item = element('div');
      item.append(element('dt', title), element('dd', value));
      return item;
    }));
    const hourly = data.hourly;
    const hours = hourly.time.map((time, i) => ({ time, i }))
      .filter(({ time }) => time >= current.time).slice(0, 24);
    get('hourly').replaceChildren(...hours.map(({ time, i }) => {
      const item = element('li');
      item.append(element('strong', (time.slice(0, 10) === today ? '' :
        date.format(new Date(time.slice(0, 10) + 'T00:00:00Z')) + ' ') + time.slice(11)),
        element('span', names[hourly.weather_code[i]] || 'Unavailable'),
        element('strong', format(hourly.temperature_2m[i], '°C')),
        element('span', 'Precip. ' + format(hourly.precipitation_probability[i], '%')));
      return item;
    }));
    historyRows = dailyRows(data.daily, today, true);
    renderDays('daily', dailyRows(data.daily, today, false), false);
    renderDays('past', historyRows, true);
    get('export').disabled = !historyRows.length;
    get('forecast').hidden = false;
  }

  async function forecast(place) {
    forecastRequest?.abort();
    const controller = new AbortController();
    forecastRequest = controller;
    const same = sameLocation(shownLocation, place);
    get('forecast').hidden = !same;
    get('retry').hidden = true;
    get('forecast-status').textContent = 'Loading weather for ' + label(place) + '…';
    try {
      const data = await json('/api/india/forecast', {
        lat: place.latitude, lon: place.longitude
      }, controller.signal);
      if (controller.signal.aborted) return;
      render(data, place);
      shownLocation = place;
      const fetched = new Date(data.fetched_at).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit'
      });
      get('forecast-status').textContent = (data.stale ? 'Provider unavailable · Cached forecast fetched at ' :
        'Forecast fetched at ') + fetched + ' IST';
    } catch {
      if (controller.signal.aborted) return;
      get('forecast-status').textContent = same
        ? 'Refresh failed. Showing previously loaded weather.'
        : 'Forecast unavailable for ' + label(place) + '.';
      get('retry').hidden = false;
    }
  }

  get('location-search').addEventListener('submit', async (event) => {
    event.preventDefault();
    searchRequest?.abort();
    const controller = new AbortController();
    searchRequest = controller;
    get('results').replaceChildren();
    get('search-status').textContent = 'Searching…';
    try {
      const data = await json('/api/india/locations', { q: get('query').value }, controller.signal);
      if (controller.signal.aborted) return;
      get('search-status').textContent = data.locations.length ? 'Choose a location' : 'No matching locations in India.';
      get('results').replaceChildren(...data.locations.map((place) => {
        const item = element('li');
        const button = element('button', label(place));
        button.type = 'button';
        button.addEventListener('click', () => {
          selected = place;
          try { localStorage.setItem('skywatch-location', JSON.stringify(place)); } catch {}
          get('query').focus();
          get('results').replaceChildren();
          get('search-status').textContent = '';
          forecast(place);
        });
        item.append(button);
        return item;
      }));
    } catch (error) {
      if (!controller.signal.aborted) get('search-status').textContent = error.message;
    }
  });

  get('retry').addEventListener('click', () => forecast(selected));
  get('export').addEventListener('click', () => {
    const rows = historyRows.map(({ day, low, high, rain, uv }) => [day, low, high, rain, uv].join(','));
    const file = new Blob([['date,min_c,max_c,precipitation_mm,uv_max', ...rows].join('\r\n')], { type: 'text/csv' });
    const link = element('a');
    link.href = URL.createObjectURL(file);
    link.download = 'skywatch-' + shownLocation.name.replace(/[^\w-]+/g, '-') + '.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  });
  forecast(selected);
  setInterval(() => {
    if (!document.hidden) forecast(selected);
  }, 10 * 60 * 1000);
})();
