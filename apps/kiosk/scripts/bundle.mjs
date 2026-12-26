// Prépare le dossier app/ empaqueté par electron-builder : processus principal et scripts de
// préchargement regroupés (esbuild), sans node_modules (le paquet partagé est inclus dans le code).
import { build } from 'esbuild';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const out = join(root, 'app');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const common = { bundle: true, platform: 'node', target: 'node22', external: ['electron'], logLevel: 'warning', legalComments: 'none' };
await build({ ...common, entryPoints: [join(root, 'src/main.ts')], format: 'esm', outfile: join(out, 'main.js') });
for (const name of ['preload', 'setup-preload']) {
  await build({ ...common, entryPoints: [join(root, `src/${name}.cts`)], format: 'cjs', outfile: join(out, `${name}.cjs`) });
}
writeFileSync(
  join(out, 'package.json'),
  JSON.stringify({ name: 'qms-borne', productName: 'QMS Borne', version: pkg.version, description: pkg.description, author: 'QMS', main: 'main.js', type: 'module' }, null, 2),
);
console.log(`app/ prêt (version ${pkg.version})`);
