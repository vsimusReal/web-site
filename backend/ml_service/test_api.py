import os
import unittest
from pathlib import Path
os.environ['ML_API_TOKEN'] = 'test-only'
from fastapi.testclient import TestClient
from main import app

class ApiTest(unittest.TestCase):
    def test_recognition(self):
        c = TestClient(app)
        f = {'file': ('ap.png', Path(__file__).with_name('ap001.png').read_bytes(), 'image/png')}
        h = {'Authorization': 'Bearer test-only'}
        self.assertEqual(c.get('/health').status_code, 200)
        self.assertEqual(c.post('/recognize', files=f).status_code, 401)
        r = c.post('/recognize', files=f, headers=h)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()['class'], 'ap')
        self.assertEqual(c.post('/recognize', files={'file': ('bad.png', b'bad')}, headers=h).status_code, 400)
