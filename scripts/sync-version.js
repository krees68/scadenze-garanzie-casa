// Legge versionName/versionCode da android/app/build.gradle e genera www/js/version.js (+ allinea package.json).
// Eseguito automaticamente da `npm run copy:libs` / `npm run sync`. NON modificare version.js a mano.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const gradle = fs.readFileSync(path.join(root, 'android/app/build.gradle'), 'utf8');
const name = (gradle.match(/versionName\s+["']([^"']+)["']/) || [])[1];
const code = (gradle.match(/versionCode\s+(\d+)/) || [])[1];
if (!name || !code) { console.error('sync-version: versionName/versionCode non trovati in build.gradle'); process.exit(1); }
fs.writeFileSync(path.join(root, 'www/js/version.js'),
  `// File generato da scripts/sync-version.js: non modificare a mano.\nwindow.APP_VERSION = { name: ${JSON.stringify(name)}, code: ${Number(code)} };\n`);
const pkgPath = path.join(root, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
if (pkg.version !== name) { pkg.version = name; fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n'); }
console.log(`OK versione ${name} (build ${code}) -> www/js/version.js`);
