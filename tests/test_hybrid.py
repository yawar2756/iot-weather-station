import os
import unittest
from datetime import datetime
from unittest.mock import MagicMock, patch

with patch.dict(os.environ, {"API_KEY": "", "DATABASE_URL": ""}):
    from app import app
from weather_sources import IST, virtual, register_sources, outlook
from flask import Flask


class HybridTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_dashboard(self):
        self.assertIn(b'Virtual IoT', self.client.get('/dashboard').data)
        self.assertIn(b'hybrid.js', self.client.get('/dashboard').data)

    def test_public_pages(self):
        for path in ('/', '/about', '/dashboard'):
            page = self.client.get(path)
            self.assertEqual(page.status_code, 200)
            self.assertIn(b'/static/css/hybrid.css', page.data)
            self.assertIn(b'class="brand"', page.data)
            self.assertIn(b'id="sky"', page.data)
        self.assertIn(b'id="api"', self.client.get('/about').data)
        self.assertIn(b'/dashboard?source=virtual', self.client.get('/').data)

    def test_no_secrets(self):
        self.assertEqual(self.client.get('/api/station').json['status'], 'unconfigured')
        self.assertEqual(self.client.post('/api/data', headers={'x-api-key':'anything'}).status_code, 401)
        self.assertEqual(self.client.get('/api/virtual').json['source'], 'virtual')

    def test_virtual(self):
        when = datetime(2026, 1, 2, 3, 4, 5, tzinfo=IST)
        data = virtual(when)
        self.assertEqual(data, virtual(when))
        self.assertEqual(len(data['history']), 168)
        self.assertEqual(data['history'][-1][0], '2026-01-02T03:00')
        self.assertTrue(all(0 <= h <= 100 and w >= 0 for _, _, h, w in data['history']))

    @patch('weather_sources.urlopen')
    def test_city_backup(self, fetch):
        fetch.return_value.__enter__.return_value.read.return_value = b'{"results":[{"name":"Qazigund"}]}'
        self.assertEqual(self.client.get('/api/places?name=Qazigund').json['results'][0]['name'], 'Qazigund')
        self.assertEqual(self.client.get('/api/places?name=a').status_code, 400)
        fetch.side_effect = TimeoutError()
        self.assertEqual(self.client.get('/api/places?name=Nitte').status_code, 503)

    def test_coordinates(self):
        for query in ('', '?lat=nan&lon=0', '?lat=91&lon=-1', '?lat=0&lon=181'):
            self.assertEqual(self.client.get('/api/outlook'+query).status_code, 400)

    @patch('weather_sources.urlopen')
    def test_proxy(self, fetch):
        outlook.cache_clear()
        fetch.return_value.__enter__.return_value.read.return_value = b'{"current":{},"daily":{},"hourly":{}}'
        for _ in range(2):
            self.assertEqual(self.client.get('/api/outlook?lat=0&lon=0').status_code, 200)
        self.assertEqual(fetch.call_count, 1)
        fetch.side_effect = TimeoutError()
        self.assertEqual(self.client.get('/api/outlook?lat=1&lon=2').status_code, 503)
        outlook.cache_clear()

    def test_sensor(self):
        testapp = Flask('station')
        cursor = MagicMock()
        cur = cursor.return_value.__enter__.return_value
        register_sources(testapp, cursor, 'GPCA-STATION-01', 35, True)
        client = testapp.test_client()
        cur.fetchone.return_value = None
        self.assertEqual(client.get('/api/station').json['status'], 'offline')
        for age, status in [(35, 'online'), (36, 'offline'), (-5, 'offline')]:
            cur.fetchone.return_value = (datetime(2026,1,1),0,70,0,'Dry',0,None,age)
            cur.fetchall.return_value = [(datetime(2026,1,1,5),0,70,0)]
            data = client.get('/api/station?history=1').json
            self.assertEqual(data['status'], status)
            self.assertEqual(data['history'][0][1:], [0,70,0])
            self.assertEqual(data['light'], 0)
        for call in cur.execute.call_args_list:
            self.assertIn('device = %s',call.args[0])
            self.assertEqual(call.args[1], ('GPCA-STATION-01',))

    @patch('weather_sources.urlopen')
    def test_met(self, fetch):
        from weather_sources import met_cache
        met_cache.clear()
        self.addCleanup(met_cache.clear)
        response = fetch.return_value.__enter__.return_value
        response.headers = {}
        response.read.return_value = b'{"properties":{"timeseries":[{"time":"2026-12-28T06:00:00Z","data":{"instant":{"details":{"air_temperature":0,"wind_speed":2}}}}]}}'
        for _ in range(2):
            data = self.client.get('/api/met?lat=33.63828&lon=75.14261').json
            self.assertEqual(data['hours'][0]['temp'], 0)
        self.assertEqual(fetch.call_count, 1)
        self.assertIn('lat=33.6383&lon=75.1426', fetch.call_args.args[0].full_url)
        self.assertEqual(self.client.get('/api/met?lat=nan&lon=0').status_code, 400)
        response.read.return_value = b'{}'
        self.assertEqual(self.client.get('/api/met?lat=0&lon=1').status_code, 503)
        fetch.side_effect = TimeoutError()
        self.assertEqual(self.client.get('/api/met?lat=0&lon=2').status_code, 503)
