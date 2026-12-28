// Time-align hourly MET Norway values with the Open-Meteo quarter hour.
function metAt(hours, target) {
  if (!Number.isFinite(target) || !Array.isArray(hours)) return null;
  const valid = hours.filter(row => Number.isFinite(row.temp));
  const before = valid.filter(row => Date.parse(row.time) <= target).at(-1);
  const after = valid.find(row => Date.parse(row.time) >= target);
  if (!before || !after) return null;
  const span = Date.parse(after.time) - Date.parse(before.time);
  if (span > 3600000 || span < 0) return null;
  const weight = span ? (target - Date.parse(before.time)) / span : 0;
  const temp = before.temp + weight * (after.temp - before.temp);
  return {...before, temp};
}

function ensembleTemperature(hourly, target) {
  if (!Array.isArray(hourly?.time)) return null;
  const fields = [
    ['ECMWF', 'temperature_2m_ecmwf_ifs025'],
    ['NOAA GFS', 'temperature_2m_gfs_seamless'],
    ['DWD ICON', 'temperature_2m_icon_seamless']
  ];
  const models = fields.map(([name, key]) => {
    const rows = hourly.time.map((time,index) => ({time:time+'Z',temp:hourly[key]?.[index]}));
    const value = metAt(rows,target)?.temp;
    return [name, value];
  });
  if (!models.every(([, value]) => Number.isFinite(value))) return null;
  const median = models.map(([, value]) => value).sort((a,b) => a-b)[1];
  return {temp:Number(median.toFixed(1)), models};
}

function selectTemperature(hourly, hours, open, target) {
  const ensemble = ensembleTemperature(hourly,target);
  if (ensemble) return {...ensemble, provider:'ensemble'};
  const met = metAt(hours,target);
  if (met) return {temp:Number(met.temp.toFixed(1)), provider:'MET Norway'};
  return Number.isFinite(open) ? {temp:open, provider:'Open-Meteo Best Match'} : null;
}

function withBackup(primary,backup){
  let timer, secondary;
  const fallback=()=>secondary??=backup();
  const delayed=new Promise((resolve,reject)=>{
    timer=setTimeout(()=>fallback().then(resolve,reject),3000);
  });
  return Promise.any([primary().catch(fallback),delayed]).finally(()=>clearTimeout(timer));
}

function loadTemperatureGuidance(lat,lon,read,target){
  const coords=new URLSearchParams({lat,lon});
  const query=new URLSearchParams({latitude:lat,longitude:lon,timezone:'GMT',
    hourly:'temperature_2m',past_hours:2,forecast_hours:3,
    models:'ecmwf_ifs025,gfs_seamless,icon_seamless'});
  function validate(hourly){
    if(!ensembleTemperature(hourly,target))throw Error('Incomplete temperature guidance');
    return hourly;
  }
  return withBackup(
    ()=>read('https://api.open-meteo.com/v1/forecast?'+query).then(data=>validate(data.hourly)),
    ()=>read('/api/temperature?'+coords).then(validate)
  );
}

function metCurrent(hours, now=Date.now()) {
  const row = hours?.find(r => Date.parse(r.time) <= now && now-Date.parse(r.time)<3600000);
  if (!row || !Number.isFinite(row.temp)) return null;
  const symbol = row.symbol || '';
  const code = symbol.includes('thunder') ? 95 : /snow|sleet/.test(symbol) ? 71 :
    symbol.includes('rain') ? 61 : symbol.includes('fog') ? 45 :
    symbol.startsWith('clearsky') ? 0 : /fair|partlycloudy/.test(symbol) ? 2 :
    symbol.startsWith('cloudy') ? 3 : null;
  return {source:'model',metOnly:true,time:row.time.slice(0,16),zone:'UTC',
    values:[row.temp,row.humidity,Number.isFinite(row.wind)?row.wind*3.6:null],
    direction:row.direction,day:symbol.endsWith('_night')?0:symbol.endsWith('_day')?1:undefined,
    code,history:[],days:[]};
}

function cityLabel(city) {
  const parts=[city.name,city.admin2,city.admin1,city.country].filter(Boolean);
  return [...new Set(parts)].join(', ');
}

if (typeof module !== 'undefined') module.exports={selectTemperature,loadTemperatureGuidance,metCurrent,cityLabel,ensembleTemperature};
