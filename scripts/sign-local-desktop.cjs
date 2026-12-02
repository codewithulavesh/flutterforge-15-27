'use strict';
// Developer builds need a valid ad-hoc signature after Electron is repackaged.
// Release commands use publisher identities instead and do not call this script.
const { execFileSync } = require('node:child_process');
const path = require('node:path');
if (process.platform === 'darwin') {
  const app = path.resolve('release', process.arch === 'arm64' ? 'mac-arm64' : 'mac', 'FlutterForge.app');
  execFileSync('codesign', ['--force', '--deep', '--sign', '-', app], { stdio: 'inherit' });
  execFileSync('codesign', ['--verify', '--deep', '--strict', app], { stdio: 'inherit' });
}
