// Après compilation CommonJS : marque dist/ comme CommonJS et corrige les
// extensions .ts restées dans les fichiers de déclaration.
const fs = require('fs');
const path = require('path');
const dist = path.join(__dirname, '..', 'dist');
fs.writeFileSync(path.join(dist, 'package.json'), '{"type":"commonjs"}\n');
for (const f of fs.readdirSync(dist).filter((f) => f.endsWith('.d.ts'))) {
  const p = path.join(dist, f);
  fs.writeFileSync(p, fs.readFileSync(p, 'utf8').replace(/from '(\.\/[^']+)\.ts'/g, "from '$1.js'"));
}
