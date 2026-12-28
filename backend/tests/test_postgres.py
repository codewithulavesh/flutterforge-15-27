"""Real PostgreSQL persistence test; uses an explicitly disposable *_test database."""
import os
import tempfile
import unittest
from pathlib import Path
from urllib.parse import urlsplit
from uuid import uuid4

from flutterforge.contracts import JobInput, ProjectInput
from flutterforge.store import LeaseLost, Missing, Store

URL = os.environ.get('FF_TEST_POSTGRES_URL', '')


@unittest.skipUnless(URL, 'Set FF_TEST_POSTGRES_URL to a disposable PostgreSQL *_test database')
class PostgresIntegration(unittest.TestCase):
    def test_restart_claim_expiry_fencing_and_owner_isolation(self):
        self.assertTrue(urlsplit(URL).path.endswith('_test'), 'Refusing a non-test database')
        with tempfile.TemporaryDirectory() as directory:
            first = Store(Path(directory), URL)
            owner = str(uuid4())
            project = first.create(owner, ProjectInput(name='Postgres acceptance', files={'README.md':'persistent'}))
            queued = first.enqueue(owner, project['id'], 'chat', JobInput(prompt='Inspect', expected_revision=project['revision']))
            claimed = first.claim(1)
            self.assertEqual(claimed['id'], queued['id'])
            first.checkpoint(claimed, 'example', {'persisted': True})
            second = Store(Path(directory), URL)
            self.assertIsNone(second.claim(1))
            self.assertTrue(second.step(claimed, 'example')['persisted'])
            with self.assertRaises(Missing):
                second.project('another-owner', project['id'])
            with first.connect(write=True) as db:
                db('UPDATE ff_jobs SET expires=0 WHERE id=?', (queued['id'],))
            recovered = second.claim(1)
            with self.assertRaises(LeaseLost):
                first.checkpoint(claimed, 'stale', {})
            self.assertTrue(second.step(recovered, 'example')['persisted'])
            second.settle(recovered, 'completed', result={'reply':'persisted'})
            self.assertEqual(first.job(owner, queued['id'])['result']['reply'], 'persisted')
