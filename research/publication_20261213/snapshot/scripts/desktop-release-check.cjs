'use strict';
const target = process.argv[2];
if (target === 'mac' || target === 'all') {
  const passwordAuth = ['APPLE_ID', 'APPLE_APP_SPECIFIC_PASSWORD', 'APPLE_TEAM_ID'].every(key => process.env[key]);
  const apiAuth = ['APPLE_API_KEY', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER'].every(key => process.env[key]);
  if (!passwordAuth && !apiAuth) throw new Error('macOS releases require Apple notarization credentials in the protected build environment.');
}
console.log('Release configuration checked. Packaging must also pass mandatory code signing.');
