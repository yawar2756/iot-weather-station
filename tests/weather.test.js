const test=require('node:test');
const assert=require('node:assert/strict');
const {selectTemperature,loadTemperatureGuidance,metCurrent,cityLabel,ensembleTemperature}=require('../static/js/weather.js');
const hours=[{time:'2026-12-28T06:00:00Z',temp:1,wind:2,symbol:'snow'},
             {time:'2026-12-28T07:00:00Z',temp:3}];
const target=Date.parse('2026-12-28T12:00:00+05:30');

test('prefer MET Norway without averaging the default model when consensus fails',()=>{
  assert.deepEqual(selectTemperature(null,hours,-2.2,target),{temp:2,provider:'MET Norway'});
  assert.deepEqual(selectTemperature(null,hours,0,target+3600000),{temp:0,provider:'Open-Meteo Best Match'});
  assert.equal(selectTemperature(null,hours,null,target+3600000),null);
  assert.equal(metCurrent(hours,target+7200000),null);
});
test('hourly fallback converts wind, preserves snow and omits history',()=>{
  const m=metCurrent(hours,target);
  assert.equal(m.values[2],7.2);
  assert.equal(m.code,71);
  assert.deepEqual(m.history,[]);
});
test('distinguish places by district',()=>{
  for(const district of ['Anantnag','Pulwama']){
    assert.equal(cityLabel({name:'Qazigund',admin2:district,country:'India'}),'Qazigund, '+district+', India');
  }
});

test('interpolate and take the median of three models at one instant',()=>{
  const guidance={
    time:['2026-12-28T05:00','2026-12-28T06:00'],
    temperature_2m_ecmwf_ifs025:[-2,0],
    temperature_2m_gfs_seamless:[1,2],
    temperature_2m_icon_seamless:[2,3]
  };
  assert.equal(ensembleTemperature(guidance,Date.parse('2026-12-28T11:00:00+05:30')).temp,1.5);
  assert.equal(ensembleTemperature(guidance,Date.parse('2026-12-28T12:00:00+05:30')),null);
});

test('direct three-model guidance works when the Render proxy returns 503',async()=>{
  const hourly={
    time:['2026-12-28T08:00','2026-12-28T09:00'],
    temperature_2m_ecmwf_ifs025:[1.5,1.7],
    temperature_2m_gfs_seamless:[0.6,0.8],
    temperature_2m_icon_seamless:[3,3]
  };
  const time=Date.parse('2026-12-28T14:00:00+05:30');
  const result=await loadTemperatureGuidance(33.73,75.15,async url=>{
    if(url.startsWith('/api/'))throw Error('503');
    return {hourly};
  },time);
  assert.equal(selectTemperature(result,[], -2.2,time).temp,1.6);
  assert.deepEqual(await loadTemperatureGuidance(33.73,75.15,async url=>{
    if(!url.startsWith('/api/'))throw Error('network');
    return hourly;
  },time),hourly);
});
