(() => {
  const snapshot = document.getElementById('snapshot');
  updateWeatherSky();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/static/service-worker.js').catch(() => {});
  }

  let pending = false;
  let refreshAt = 0;
  async function refresh() {
    if (pending || document.hidden || Date.now() < refreshAt) return;
    pending = true;

    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 9000);
    try {
      const params = new URLSearchParams({
        latitude:'33.73068', longitude:'75.15418', timezone:'Asia/Kolkata',
        current:'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code,is_day'
      });
      const read=async url=>{
        const response=await fetch(url,{signal:abort.signal});
        if(!response.ok)throw Error('Unavailable');
        return response.json();
      };
      const quarter=Math.floor(Date.now()/900000)*900000;
      const [raw,met,guidance]=await Promise.all([
        read('https://api.open-meteo.com/v1/forecast?'+params).catch(()=>null),
        read('/api/met?lat=33.73068&lon=75.15418').catch(()=>null),
        loadTemperatureGuidance(33.73068,75.15418,read,quarter).catch(()=>null)
      ]);
      const fallback=metCurrent(met?.hours);
      const current=raw?.current;
      const useOpen=Number.isFinite(current?.temperature_2m);
      if(!useOpen&&!fallback&&!guidance)throw Error('No readings');
      let time=useOpen?current.time:new Date(quarter+19800000).toISOString().slice(0,16);
      const target=Date.parse(time+'+05:30');
      let estimate=selectTemperature(guidance,met?.hours,current?.temperature_2m,target);
      if(!estimate && fallback){
        estimate={temp:fallback.values[0],provider:'MET Norway'};
        time=new Date(Date.parse(fallback.time+'Z')+19800000).toISOString().slice(0,16);
      }
      if(!estimate)throw Error('No temperature');
      const t=estimate.temp, h=useOpen?current.relative_humidity_2m:fallback?.values[1];
      const w=useOpen?current.wind_speed_10m:Number(fallback?.values[2]?.toFixed(1));
      const stamp = Date.parse(time + '+05:30');
      if (![t,stamp].every(Number.isFinite) || Math.abs(Date.now()-stamp)>3600000) throw Error('Missing or outdated values');
      updateWeatherSky({code:useOpen?current.weather_code:fallback?.code,day:useOpen?current.is_day:fallback?.day,speed:w,time});
      refreshAt = Date.now()+(estimate.models?900000:120000);
      if (!snapshot) return;
      document.getElementById('local-source').textContent=estimate.models?'Three-model temperature ↗':estimate.provider+' ↗';
      document.getElementById('local-temp').textContent = t + '°C';
      document.getElementById('local-rh').textContent = Number.isFinite(h)?h+'%':'—';
      document.getElementById('local-wind').textContent = Number.isFinite(w)?w+' km/h':'—';
      const label = document.getElementById('local-time');
      label.dateTime = time + '+05:30';
      label.textContent = time.slice(11,16) + ' IST';
      snapshot.hidden = false;
    } catch {
      updateWeatherSky();
      if (snapshot) snapshot.hidden = true;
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
