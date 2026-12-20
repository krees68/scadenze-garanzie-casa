// Copia le librerie JS da node_modules in www/js (zero CDN, 100% offline)
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const libs = [
  ['node_modules/jspdf/dist/jspdf.umd.min.js', 'www/js/jspdf.umd.min.js'],
  ['node_modules/idb-keyval/dist/umd.js', 'www/js/idb-keyval.js']
];
fs.mkdirSync(path.join(root, 'www/js'), { recursive: true });
for (const [src, dest] of libs) {
  fs.copyFileSync(path.join(root, src), path.join(root, dest));
  console.log(`OK ${src} -> ${dest}`);
}
