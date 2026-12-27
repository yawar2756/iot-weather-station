const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function worker() {
  const store = new Map();
  const context = {
    self: {addEventListener() {}}, URL, Headers, Response,
    caches: {open: async () => ({
      put: async (k, v) => store.set(k.url, v),
      match: async k => store.get(k.url)?.clone()
    })},
    fetch: async () => {throw new Error('offline')}
  };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../static/service-worker.js'), 'utf8'), context);
  return context;
}
test('offline readings cannot appear online and retain zeros', async () => {
  const w = worker(), req = {url:'https://example.test/api/latest'};
  const offline = w.fetch;
  assert.equal((await w.networkFirstApi(req)).status,503);
  w.fetch = async () => Response.json({device_status:'Online',temperature:0,last_seen_seconds:12});
  assert.equal((await (await w.networkFirstApi(req)).json()).device_status,'Online');
  w.fetch = offline;
  const data = await (await w.networkFirstApi(req)).json();
  assert.equal(data.device_status,'Offline');
  assert.equal(data.cached,true);
  assert.equal(data.temperature,0);
  assert(data.last_seen_seconds >= 12);
});
test('offline charts mark saved history and keep ranges separate', async () => {
  const w = worker(), req = {url:'https://example.test/api/history?mode=hourly'};
  const offline = w.fetch;
  w.fetch = async () => Response.json([{temperature:1}]);
  await w.networkFirstApi(req);
  w.fetch = offline;
  assert.equal((await w.networkFirstApi(req)).headers.get('X-Weather-Cached'),'1');
  assert.equal((await w.networkFirstApi({url:'https://example.test/api/history?mode=daily'})).status,503);
});
