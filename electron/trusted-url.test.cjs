'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { isTrustedUrl } = require('./trusted-url.cjs');
const allowed = ['http://127.0.0.1:17878'];

test('allows application routes on the exact origin', () => {
  assert.equal(isTrustedUrl(`${allowed[0]}/workspace?id=1`, allowed), true);
});
test('rejects prefix lookalikes, credentials, alternate ports and protocols', () => {
  for (const url of ['http://127.0.0.1:178780', 'http://127.0.0.1:17878@evil.example',
    'http://127.0.0.1:17879', 'https://127.0.0.1:17878', 'file:///tmp/index.html',
    'data:text/html,hello', 'invalid']) {
    assert.equal(isTrustedUrl(url, allowed), false, url);
  }
});
test('development origin requires explicit inclusion', () => {
  assert.equal(isTrustedUrl('http://localhost:5173', allowed), false);
  assert.equal(isTrustedUrl('http://localhost:5173', [...allowed, 'http://localhost:5173']), true);
});
test('missing and malformed bases do not grant trust', () => {
  assert.equal(isTrustedUrl(allowed[0], [null, '', 'invalid']), false);
});
