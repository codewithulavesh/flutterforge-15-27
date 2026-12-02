'use strict';
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
for (const name of ['dist/index.html', 'dist-server/index.js', 'electron/main.cjs', 'electron/preload.cjs']) {
  if (!fs.existsSync(path.join(root, name))) throw new Error(`Required desktop build file missing: ${name}`);
}
console.log('Local desktop build inputs verified. No hosted engine URL is required.');
