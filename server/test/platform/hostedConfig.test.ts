import test from 'node:test';
import assert from 'node:assert/strict';
import { loadPlatformConfig } from '../../platform/kernel/config.js';
test('hosted engine rejects implicit local authentication', () => {
  assert.throws(() => loadPlatformConfig({ FLUTTERFORGE_HOSTED_ENGINE: '1' }), /hosted engines require jwt authentication/);
});
test('hosted engine accepts explicitly configured JWT verification', () => {
  const config = loadPlatformConfig({ FLUTTERFORGE_HOSTED_ENGINE: '1', FLUTTERFORGE_AUTH_MODE: 'jwt', FLUTTERFORGE_JWT_SECRET: 'a'.repeat(32), FLUTTERFORGE_JWT_ISSUER: 'https://issuer.example' });
  assert.equal(config.auth.mode, 'jwt');
});
