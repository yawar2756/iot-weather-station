'use strict';
const $ = id => document.getElementById(id);
const campus = {name:'Anantnag, India', lat:33.73068, lon:75.15418};
const stationObservations={};
let observationRefresh=0;
let place=campus, mode='auto', hours=12, selected, station, virtual, model, map, pin;
const initialMode = new URLSearchParams(location.search).get('source');
if (['virtual','hardware','model'].includes(initialMode)) mode=initialMode;
let forecastId=0, searchId=0, checking=false, fetching=false, lastNotification='';
let stationHistory=[], historyTime=0, nextModel=0, nextVirtual=0, nextStation=0;
const units=['°C','%',' km/h'];
const fmt=(n,u='')=>Number.isFinite(n) ? Number(n.toFixed(1))+u : '—';
const sources={hardware:'Campus ESP8266',model:'Open-Meteo',virtual:'Virtual ESP8266'};
const names={hardware:'Physical sensor',model:'Weather model',virtual:'Simulated data'};
const endpoint='https://api.open-meteo.com/v1/forecast';
const params={
  current:'temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code,is_day,apparent_temperature,wind_direction_10m',
  hourly:'temperature_2m,relative_humidity_2m,wind_speed_10m',
  daily:'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
  timezone:'auto',past_days:7,forecast_days:7
};

async function json(url,ms=8000){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),ms);
  try {
    const response=await fetch(url,{signal:controller.signal});
    if(!response.ok) throw Error('Unavailable');
    return await response.json();
  } finally {clearTimeout(timer)}
}
function description(code){
  if(!Number.isFinite(code)) return 'Unavailable';
  if(code===0) return 'Clear sky';
  if(code<=2) return 'Partly cloudy';
  if(code===3) return 'Overcast';
  if(code<=48) return 'Fog';
  if(code<=57) return 'Drizzle';
  if(code<=67) return 'Rain';
  if(code<=77 || code===85 || code===86) return 'Snow';
  return code>=95?'Thunderstorms':'Showers';
}
function icon(code){
  const cloud='<path d="M14 34a8 8 0 0 1-1-16 12 12 0 0 1 23-1 9 9 0 0 1 0 17Z" fill="#c9e4f4"/>';
  const sun='<circle cx="24" cy="22" r="11" fill="#ffcf70"/><path d="M24 4v3m0 30v3M6 22h3m30 0h3M11 9l3 3m20 20 3 3M11 35l3-3M34 12l3-3" stroke="#ffcf70" stroke-width="3" stroke-linecap="round"/>';
  let shape=code===0?sun:code<3?'<g transform="translate(-4 -3) scale(.8)">'+sun+'</g>'+cloud:cloud;
  if(code>=95) shape+='<path fill="#ffcf70" d="M24 26h9l-7 8h6L19 47l4-10h-6Z"/>';
  else if(description(code)==='Snow') shape+='<path stroke="#eafaff" stroke-width="4" stroke-linecap="round" d="M14 40h.1M24 43h.1M34 40h.1"/>';
  else if(code>=51) shape+='<path stroke="#5ab8ff" stroke-width="3" stroke-linecap="round" d="M17 38l-3 5m12-5-3 5m12-5-3 5"/>';
  return '<svg viewBox="0 0 48 48" aria-hidden="true">'+shape+'</svg>';
}
function parseModel(raw){
  const c=raw.current,h=raw.hourly,d=raw.daily;
  if(!Number.isFinite(c.temperature_2m)||!d.time.includes(c.time.slice(0,10))) throw Error('Incomplete data');
  const rows=h.time.map((t,i)=>[t,h.temperature_2m[i],h.relative_humidity_2m[i],h.wind_speed_10m[i]])
    .filter(row=>row[0]<=c.time).slice(-168);
  const start=d.time.indexOf(c.time.slice(0,10));
  const days=d.time.slice(start,start+7).map((date,i)=>{
    const k=start+i;
    return {date,code:d.weather_code[k],hi:d.temperature_2m_max[k],lo:d.temperature_2m_min[k],rain:d.precipitation_probability_max[k]};
  });
  if(days.length!==7 || !rows.length) throw Error('Incomplete history');
  return {source:'model',time:c.time,epoch:Date.parse(c.time+'Z')-raw.utc_offset_seconds*1000,zone:raw.timezone,history:rows,days,code:c.weather_code,day:c.is_day,
    values:[c.temperature_2m,c.relative_humidity_2m,c.wind_speed_10m],
    apparent:c.apparent_temperature,direction:c.wind_direction_10m,rain:description(c.weather_code)};
}
function forecast(){
  const el=$('forecast');
  el.replaceChildren();
  el.classList.toggle('empty',!model?.days.length);
  if(model && !model.days.length){
    el.textContent='Open-Meteo forecast unavailable. Retrying automatically.';
    return;
  }
  if(!model){
    el.textContent=fetching?'Loading forecast…':'Forecast service unavailable. Retrying in 30 seconds.';
    return;
  }
  if(model.cached){
    const label=document.createElement('span');
    label.style.gridColumn='1/-1';
    label.textContent='Saved forecast · '+model.time.replace('T',' ')+' · '+model.zone;
    el.append(label);
  }
  model.days.forEach(({date,code,hi,lo,rain},i)=>{
    const day=document.createElement('div');
    day.className='day';
    const label=i||model.cached?new Date(date+'T12:00:00Z').toLocaleDateString('en',{weekday:'short',timeZone:'UTC'}):'Today';
    day.innerHTML='<b>'+label+'</b>'+icon(code)+'<strong>'+fmt(hi,'°')+' / '+fmt(lo,'°')+'</strong><span>'+description(code)+'</span><em>'+fmt(rain,'%')+' precip.</em>';
    el.append(day);
  });
}
const recentModels=new Map();
function recent(key){
  const saved=recentModels.get(key);
  return saved && Date.now()-saved.savedAt < 3600000 ? {...saved,cached:true} : null;
}
async function loadModel(){
  const id=++forecastId, {lat,lon}=place;
  fetching=true;
  nextModel=Date.now()+900000;
  if(!model)forecast();
  $('retry').hidden=true;
  try{
    const query=new URLSearchParams({latitude:lat,longitude:lon,...params});
    const now=Date.now();
    const quarter=Math.floor(now/900000)*900000;
    const guidance=loadTemperatureGuidance(lat,lon,url=>json(url,7000),quarter).catch(()=>null);
    const met=json('/api/met?lat='+lat+'&lon='+lon,7000).then(data=>data.hours).catch(()=>null);
    const open=withBackup(
      ()=>json(endpoint+'?'+query,13000).then(parseModel),
      ()=>json('/api/outlook?lat='+lat+'&lon='+lon,9500).then(parseModel)
    ).catch(()=>null);
    const [primary,hours,temperature]=await Promise.all([open,met,guidance]);
    if(id!==forecastId)return;
    const fallback=metCurrent(hours,now);
    const target=primary?.epoch ?? quarter;
    const estimate=selectTemperature(temperature,hours,primary?.values[0],target);
    const result=primary || fallback || (estimate && {
      source:'model',time:new Date(target).toISOString().slice(0,16),zone:'UTC',
      history:[],days:[],values:[estimate.temp,null,null]
    });
    if(!result)throw Error('No current data');
    if(estimate){
      result.estimate=estimate;
      result.values[0]=estimate.temp;
      if(!primary && fallback && (estimate.models || estimate.provider==='MET Norway')){
        result.time=new Date(target).toISOString().slice(0,16);
      }
    }
    if(!primary)result.rain=description(result.code);
    if(!primary || !estimate?.models)nextModel=Date.now()+120000;
    model={...result,savedAt:Date.now()};
    recentModels.set(lat+','+lon,model);
    if(recentModels.size>12)recentModels.delete(recentModels.keys().next().value);
  } catch {
    if(id===forecastId){model=recent(lat+','+lon);nextModel=Date.now()+30000}
  } finally {
    if(id===forecastId){fetching=false;forecast();render();poll()}
  }
}
async function checkStation(){
  checking=true;
  nextStation=Date.now()+10000;
  try{
    const data=await json('/api/station',6500);
    if(data.status==='online' && (Date.now()-historyTime>300000 || station?.status!=='online')){
      const full=await json('/api/station?history=1');
      station=full;stationHistory=full.history||[];historyTime=Date.now();
    } else station=data;
    if(station.status!=='online')nextStation=Date.now()+60000;
  } catch {station={status:'unavailable'};nextStation=Date.now()+60000}
  finally {checking=false;render()}
}
async function loadVirtual(){
  nextVirtual=Date.now()+10000;
  try{virtual=await json('/api/virtual')}
  catch{virtual=null;nextVirtual=Date.now()+30000}
  render();
}
function poll(){
  if(document.hidden)return;
  const now=Date.now();
  if(!checking && now>=nextStation)checkStation();
  if(!fetching && now>=nextModel)loadModel();
  if(nearSrinagar() && now>=observationRefresh){
    observationRefresh=now+300000;
    for(const endpoint of ['imd-observation','regional-observation']){
      json('/api/'+endpoint,7000)
        .then(data=>{stationObservations[endpoint]=data.observation;renderObservation()})
        .catch(()=>{renderObservation()});
    }
  }
  if((mode==='virtual'||(mode==='auto'&&!model&&!fetching&&station?.status!=='online')) && now>=nextVirtual)loadVirtual();
}
function selectMode(next){
  mode=next;
  if(mode!=='model' && place!==campus) locate(campus,mode);
  else {
    if(mode==='virtual') nextVirtual=0;
    if(mode==='hardware') nextStation=0;
    if(mode==='model'&&!model)nextModel=0;
    render();poll();
  }
}
function locate(location,next='model'){
  ++searchId;place=location;mode=next;model=null;nextModel=0;
  if(next==='hardware')nextStation=0;
  if(next==='virtual')nextVirtual=0;
  $('results').hidden=true;$('city').value='';
  if(map)map.setView([place.lat,place.lon],10);
  loadModel();render();poll();
}
function alerts(data){
  const [t,,w]=data?.values||[];
  const list=[];
  if(Number.isFinite(t)&&t<=5)list.push('Cold conditions');
  if(t>=40)list.push('High temperature');
  if(w>=30)list.push('Strong wind');
  if(/rain|drizzle|shower|thunder|snow/i.test(data?.rain||'') && !/^no rain/i.test(data.rain))list.push('Precipitation');
  const msg=list.join(' · ');
  $('alerts').textContent=data?(data.source==='virtual'?'Simulation · ':'')+(msg||'No thresholds crossed'):'No current readings';
  if(!msg||data.source==='virtual'){lastNotification='';return}
  const key=place.name+data.source+msg;
  if(key!==lastNotification && window.Notification?.permission==='granted' && localStorageAllowed()){
    try{new Notification(place.name,{body:msg+' · '+names[data.source],tag:'gpca-weather'});lastNotification=key}catch{}
  }
}
function localStorageAllowed(){
  try{return localStorage.getItem('gpca-notify')==='yes'}catch{return false}
}
function notifyLabel(){
  $('notify').hidden=!('Notification' in window) || !window.isSecureContext;
  $('notify').textContent=localStorageAllowed()?'Disable notifications':'Enable notifications';
}
$('notify').onclick=async()=>{
  try{
    if(localStorageAllowed()){localStorage.removeItem('gpca-notify');$('notify-status').textContent=''}
    else if(await Notification.requestPermission()==='granted'){
      localStorage.setItem('gpca-notify','yes');
      $('notify-status').textContent='While this dashboard is open. Simulations excluded.';
    } else $('notify-status').textContent='Notifications blocked by browser settings.';
  }catch{$('notify-status').textContent='Notifications unavailable in this browser.'}
  notifyLabel();alerts(selected);
};
function nearSrinagar(){
  return Math.abs(place.lat-33.987)<0.85 && Math.abs(place.lon-74.774)<1;
}
function renderObservation(){
  const container=$('regional-weather');
  const readings=[
    ['imd-reading',stationObservations['imd-observation'],21600000],
    ['regional-reading',stationObservations['regional-observation'],7200000]
  ];
  container.hidden=true;
  if(!nearSrinagar())return;
  for(const [id,obs,maxAge] of readings){
    const el=$(id);
    const age=obs?Date.now()-obs.time*1000:Infinity;
    el.hidden=age<0 || age>maxAge;
    if(el.hidden)continue;
    const radians=Math.PI/180;
    const hav=Math.sin((place.lat-obs.lat)*radians/2)**2 +
      Math.cos(place.lat*radians)*Math.cos(obs.lat*radians)*Math.sin((place.lon-obs.lon)*radians/2)**2;
    const km=Math.round(12742*Math.asin(Math.sqrt(hav)));
    const localTime=new Intl.DateTimeFormat('en-IN',{
      day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'
    }).format(obs.time*1000);
    el.textContent=obs.station+' · '+fmt(obs.temp,'°C')+' · '+localTime+' IST · '+km+' km away';
    container.hidden=false;
  }
}

function render(){
  const online=station?.status==='online';
  const physical=online?{...station,history:stationHistory}:null;
  selected=mode==='auto'?(place===campus && physical || model || (!fetching && virtual) || null):
    mode==='hardware'?physical:mode==='model'?model:virtual;
  const key=selected?.source, [t,h,w]=selected?.values||[];
  updateWeatherSky({...selected,speed:w});
  $('place').textContent=place.name;
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',String(mode===b.dataset.mode)));
  $('health').textContent=({online:'Online',offline:'Offline',unconfigured:'Not connected',unavailable:'Unavailable'})[station?.status]||'Checking';
  $('last').textContent=station?.time?station.time.slice(0,16).replace('T',' ')+' IST':'No recent data';
  $('notice').textContent=key==='virtual'?(mode==='auto'?'Weather service unavailable. ':'')+'Simulated readings for demonstration only. The forecast is separate.':
    key==='model'?'Open-Meteo estimates for this location · refreshed every 15 minutes.':
    key==='hardware'?'Live campus readings · checked every 10 seconds. Forecast from Open-Meteo.':
    mode==='hardware'?'No fresh hardware readings. Select Auto to continue without a device.':
    fetching?'Loading local weather…':'No readings available. Retrying automatically.';
  renderObservation();
  const ensemble=key==='model' && model.estimate?.models;
  const provider=key==='model' && (model.estimate?.provider || (model.metOnly?'MET Norway':'Open-Meteo Best Match'));
  if(ensemble){
    const conditions=model.metOnly?'MET Norway':model.days.length?'Open-Meteo Best Match':null;
    $('notice').textContent='Temperature median · '+ensemble.map(([name,value])=>name+' '+fmt(value,'°C')).join(' · ')+
      (conditions?'. Other conditions from '+conditions+'.':'. Other conditions are temporarily unavailable.');
  }else if(provider){
    $('notice').textContent='Temperature from '+provider+' · Three-model guidance unavailable. Retrying automatically.'+
      (provider==='MET Norway'&&!model.metOnly?' Other conditions from Open-Meteo Best Match.':'');
  }
  $('retry').hidden=fetching || !!(model&&!model.cached&&ensemble&&model.days.length);
  if(key==='model'&&model.cached)$('notice').textContent='Showing saved weather from '+model.time.replace('T',' ')+' · '+model.zone+'. Retrying automatically.';
  if(mode==='model'&&!model&&!fetching)$('notice').textContent='Could not reach the weather service for this location.';
  $('source').textContent=selected?.cached?'Saved weather model':names[key]||'No current source';
  $('feed').textContent=ensemble?'Three-model temperature':provider||sources[key]||'—';
  $('temp').textContent=fmt(t,'°C');$('humidity').textContent=fmt(h,'%');$('wind').textContent=fmt(w,' km/h');
  $('condition').textContent=selected?.rain||'—';
  $('extra-label').textContent=key==='model'?((ensemble||provider==='MET Norway')&&model.days.length?'Feels like (Open-Meteo)':'Feels like'):'Light level';
  $('extra').textContent=key==='model'?fmt(selected.apparent,'°C'):fmt(selected?.light,'%');
  $('stamp').textContent=selected?selected.time.slice(0,16).replace('T',' ')+' · '+(selected.zone||'IST')+
    (selected.direction!=null?' · '+(key==='model'?fmt(selected.direction,'°'):selected.direction):''):'';
  if(pin){
    pin.setLatLng([place.lat,place.lon]);
    const label=document.createElement('span');
    label.textContent=place.name+' · '+fmt(t,'°C')+' · '+(names[key]||'Unavailable');
    pin.bindPopup(label,{autoPan:false,closeButton:false}).openPopup();
  }
  alerts(selected?.cached?null:selected);draw();
}
function draw(){
  const k=$('metric').selectedIndex, unit=units[k];
  const rows=selected?.history||[], chart=$('chart');
  $('csv').disabled=!rows.length;
  $('history-label').textContent=(selected?.source==='model' && rows.length?'Open-Meteo':names[selected?.source]||'No source')+' · '+(hours===12?'Hourly':'Daily means');
  chart.replaceChildren();
  $('range-stats').textContent='';
  if(!rows.length){chart.textContent='No history available.';return}
  const end=Date.parse(selected.time.slice(0,13)+':00Z');
  const step=hours===12?3600000:86400000, length=hours===12?12:7;
  const last=Math.floor(end/step);
  const series=Array.from({length},(_,i)=>{
    const bucket=last-length+1+i;
    const values=rows.filter(r=>Math.floor(Date.parse(r[0]+'Z')/step)===bucket)
      .map(r=>r[k+1]).filter(Number.isFinite);
    const iso=new Date(bucket*step).toISOString();
    return {label:hours===12?iso.slice(11,16):iso.slice(5,10),value:values.length?values.reduce((a,b)=>a+b,0)/values.length:null};
  });
  const values=series.map(v=>v.value).filter(Number.isFinite);
  if(!values.length){chart.textContent='No samples for this metric.';return}
  const low=Math.min(...values),high=Math.max(...values);
  $('range-stats').textContent='Low '+fmt(low,unit)+' · Mean '+fmt(values.reduce((a,b)=>a+b)/values.length,unit)+' · High '+fmt(high,unit);
  const bottom=low-1,top=high+1;
  let svg='<svg role="img" aria-label="History for the selected metric" viewBox="0 0 650 206">';
  for(let i=0;i<4;i++){
    const y=16+i*48;
    svg+='<text x="0" y="'+(y+4)+'">'+fmt(top-(top-bottom)*i/3)+'</text><path stroke="#355063" stroke-opacity=".6" d="M56 '+y+'H619"/>';
  }
  let path='',dots='',move=true;
  series.forEach(({label,value},i)=>{
    const x=60+i*555/(length-1);
    if(i%2===0 && (length!==12 || i!==10) || i===length-1)
      svg+='<text x="'+x+'" y="191" text-anchor="middle">'+label+'</text>';
    if(value===null){move=true;return}
    const y=16+(top-value)/(top-bottom)*144;
    path+=(move?'M':'L')+x+' '+y;move=false;
    dots+='<circle cx="'+x+'" cy="'+y+'" r="4.5" fill="#61e4cc"><title>'+label+' · '+fmt(value,unit)+'</title></circle>';
  });
  chart.innerHTML=svg+'<path stroke="#61e4cc" stroke-width="3" fill="none" d="'+path+'"/>'+dots+'</svg>';
}
$('csv').onclick=()=>{
  if(!selected)return;
  const csv=[['Source','Latitude','Longitude','Local time','Time zone','Temperature C','Humidity %','Wind km/h'],
    ...selected.history.map(([ts,...values])=>[names[selected.source],place.lat,place.lon,ts,selected.zone||'Asia/Kolkata',...values])];
  const encode=value=>{
    const s=String(value??'');
    return '"'+(typeof value==='string' && /^[\s=+@-]/.test(s)?"'":'')+s.replaceAll('"','""')+'"';
  };
  const file=new Blob([csv.map(row=>row.map(encode).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');
  a.href=URL.createObjectURL(file);a.download='GPCA-'+selected.source+'-hourly.csv';a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),5000);
};
$('print').onclick=()=>window.print();
$('metric').onchange=draw;
document.querySelectorAll('[data-range]').forEach(b=>b.onclick=()=>{
  hours=Number(b.dataset.range);
  document.querySelectorAll('[data-range]').forEach(item=>item.setAttribute('aria-pressed',String(item===b)));
  draw();
});
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>selectMode(b.dataset.mode));
$('home').onclick=()=>locate(campus,'auto');
$('retry').onclick=()=>{if(!fetching)loadModel()};
const results=$('results');
$('search').onsubmit=async e=>{
  e.preventDefault();
  const q=$('city').value.trim();
  if(q.length<2)return;
  const id=++searchId;
  results.hidden=false;results.textContent='Finding cities…';
  try{
    const data=await withBackup(
      ()=>json('https://geocoding-api.open-meteo.com/v1/search?'+new URLSearchParams({name:q,count:6,language:'en'}),13000),
      ()=>json('/api/places?'+new URLSearchParams({name:q}),9000)
    );
    if(id!==searchId)return;
    results.textContent=data.results?.length?'':'No matches. Try another name or use the map.';
    for(const city of data.results||[]){
      const b=document.createElement('button');b.type='button';
      const name=cityLabel(city), lat=city.latitude, lon=city.longitude;
      if(!Number.isFinite(lat)||!Number.isFinite(lon))continue;
      b.textContent=name;
      const detail=document.createElement('span');
      detail.textContent=lat.toFixed(4)+'°, '+lon.toFixed(4)+'°'+
        (Number.isFinite(city.elevation)?' · '+city.elevation+' m elevation':'');
      b.append(detail);
      b.onclick=()=>locate({name,lat,lon});
      results.append(b);
    }
  }catch{if(id===searchId)results.textContent='Search unavailable. Select a point on the map.'}
};
document.addEventListener('click',e=>{if(!e.target.closest('#search'))results.hidden=true});
document.addEventListener('keydown',e=>{if(e.key==='Escape')results.hidden=true});
function createMap(){
  if(!window.L){$('map').textContent='Map unavailable. Use city search.';return}
  map=L.map('map',{scrollWheelZoom:false}).setView([place.lat,place.lon],10);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(map);
  pin=L.circleMarker([place.lat,place.lon],{radius:8,fillColor:'#14bc91',color:'#082630',fillOpacity:1}).addTo(map);
  map.on('click',e=>{
    const pos=e.latlng.wrap(),lat=Number(pos.lat.toFixed(4)),lon=Number(pos.lng.toFixed(4));
    locate({name:lat+'°, '+lon+'°',lat,lon});
  });
  render();
}
document.addEventListener('DOMContentLoaded',createMap);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)return;
  if(Date.now()>=nextStation)station=null;
  if(Date.now()>=nextModel)model=recent(place.lat+','+place.lon);
  if(Date.now()>=nextVirtual)virtual=null;
  poll();render();
});
notifyLabel();poll();render();setInterval(poll,5000);
