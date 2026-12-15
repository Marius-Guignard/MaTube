// Prépare dist/app/ : exécutable Windows + resources.neu (l'icône est portée par les raccourcis de l'installateur).
const fs = require('fs');
const path = require('path');
const root = path.join(__dirname, '..');
const out = path.join(root, 'dist', 'app');
fs.mkdirSync(out, { recursive: true });
fs.copyFileSync(path.join(root, 'bin', 'neutralino-win_x64.exe'), path.join(out, 'MaTube.exe'));
fs.copyFileSync(path.join(root, 'dist', 'MaTube', 'resources.neu'), path.join(out, 'resources.neu'));
console.log('dist/app prêt');
