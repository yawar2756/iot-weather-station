const test=require('node:test');
const assert=require('node:assert/strict');
const {temperatureEstimate,metCurrent,cityLabel,ensembleTemperature}=require('../static/js/weather.js');
const hours=[{time:'2026-12-28T06:00:00Z',temp:1,wind:2,symbol:'snow'},
             {time:'2026-12-28T07:00:00Z',temp:3}];
const target=Date.parse('2026-12-28T12:00:00+05:30');

test('compare models at the same instant, including half-hour offsets',()=>{
  assert.deepEqual(temperatureEstimate(-1,hours,target),{temp:0.5,open:-1,met:2});
  assert.equal(temperatureEstimate(-1,hours,Date.parse(hours[0].time)).temp,0);
});
test('never extrapolate or use old hours',()=>{
  assert.deepEqual(temperatureEstimate(0,null,target),{temp:0});
  assert.deepEqual(temperatureEstimate(3,hours,target+3600000),{temp:3});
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

test('round the Qazigund provider means consistently at half tenths',()=>{
  const at=Date.parse(hours[0].time);
  assert.equal(temperatureEstimate(-0.6,[{time:hours[0].time,temp:1.9}],at).temp,0.7);
  assert.equal(temperatureEstimate(-0.7,[{time:hours[0].time,temp:-0.2}],at).temp,-0.5);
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
