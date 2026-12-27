(() => {
  const hero = document.querySelector('.hero');
  const snapshot = document.getElementById('snapshot');
  const localHour = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23'
  });
  const updateSky = () => {
    const hour = Number(localHour.format(new Date()));
    hero.classList.toggle('night', hour < 6 || hour >= 18);
  };
  updateSky();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/static/service-worker.js').catch(() => {});
  }
  if (!snapshot) return;
  let pending = false;
  let refreshAt = 0;
  async function refresh() {
    if (pending || document.hidden || Date.now() < refreshAt) return;
    pending = true;
    updateSky();
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 9000);
    try {
      const params = new URLSearchParams({
        latitude:'33.73068', longitude:'75.15418', timezone:'Asia/Kolkata',
        current:'temperature_2m,relative_humidity_2m,wind_speed_10m'
      });
      const response = await fetch('https://api.open-meteo.com/v1/forecast?' + params, {signal:abort.signal});
      if (!response.ok) throw Error('Weather unavailable');
      const {current} = await response.json();
      const {temperature_2m:t, relative_humidity_2m:h, wind_speed_10m:w, time} = current;
      const stamp = Date.parse(time + '+05:30');
      if (![t,h,w,stamp].every(Number.isFinite) || Math.abs(Date.now()-stamp)>3600000) throw Error('Missing or outdated values');
      document.getElementById('local-temp').textContent = t + '°C';
      document.getElementById('local-rh').textContent = h + '%';
      document.getElementById('local-wind').textContent = w + ' km/h';
      const label = document.getElementById('local-time');
      label.dateTime = time + '+05:30';
      label.textContent = time.slice(11,16) + ' IST';
      snapshot.hidden = false;
      refreshAt = Date.now()+900000;
    } catch {
      snapshot.hidden = true;
      refreshAt = Date.now()+120000;
    } finally {
      clearTimeout(timer);
      pending = false;
    }
  }
  refresh();
  document.addEventListener('visibilitychange', refresh);
  setInterval(refresh,60000);
})();
