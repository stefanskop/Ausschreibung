#!/usr/bin/env node
/**
 * Baut ein fertiges Programmpaket, das nur Node.js braucht (keine Installation,
 * keine nachgeladenen Programmteile, keine nativen Binärdateien):
 *
 *   paket/Ausschreibung/
 *     start.mjs          Startet Server und Browser (node start.mjs [--mehrbenutzer])
 *     server.mjs         Server als eine Datei (inkl. aller Bibliotheken)
 *     web/               Oberfläche
 *     node_modules/@electric-sql/pglite   eingebettete Datenbank (WebAssembly)
 *
 * Aufruf: node scripts/paket.mjs   (danach paket/Ausschreibung.zip)
 */
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { zipSync } from 'fflate';
import { readdirSync, statSync } from 'node:fs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ziel = join(root, 'paket', 'Ausschreibung');
rmSync(join(root, 'paket'), { recursive: true, force: true });
mkdirSync(ziel, { recursive: true });

console.log('» Oberfläche bauen …');
execFileSync(process.execPath, [join(root, 'apps/web/node_modules/vite/bin/vite.js'), 'build'], { cwd: join(root, 'apps/web'), stdio: 'inherit' });
cpSync(join(root, 'apps/web/dist'), join(ziel, 'web'), { recursive: true });

console.log('» Server bündeln …');
await build({
  entryPoints: [join(root, 'apps/server/src/main.ts')],
  outfile: join(ziel, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  // swagger-ui liefert eigene Dateien (Oberfläche der API-Dokumentation) aus und bleibt deshalb ungebündelt
  external: ['@electric-sql/pglite', 'pg-native', 'pdfmake', 'pdfmake/*', '@fastify/swagger-ui'],
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  legalComments: 'none',
  logLevel: 'warning',
});

console.log('» Laufzeit-Bibliotheken kopieren (PGlite, pdfmake, swagger-ui) …');
// pnpm-Struktur: .pnpm/<paket@version>/node_modules/<paket> mit den Abhängigkeiten als Geschwister
const kopiert = new Set();
function kopieren(name, vonNodeModules) {
  if (kopiert.has(name)) return;
  const quelle = realpathSync(join(vonNodeModules, name));
  kopiert.add(name);
  cpSync(quelle, join(ziel, 'node_modules', name), { recursive: true, dereference: true });
  const pkg = JSON.parse(readFileSync(join(quelle, 'package.json'), 'utf8'));
  const geschwister = join(quelle, ...name.split('/').map(() => '..'));
  for (const dep of Object.keys({ ...pkg.dependencies, ...pkg.optionalDependencies })) {
    if (existsSync(join(geschwister, dep))) kopieren(dep, geschwister);
  }
}
kopieren('@electric-sql/pglite', join(root, 'apps/server/node_modules'));
kopieren('pdfmake', join(root, 'packages/core/node_modules'));
kopieren('@fastify/swagger-ui', join(root, 'apps/server/node_modules'));
console.log(`  ${kopiert.size} Pakete`);
writeFileSync(join(ziel, 'package.json'), JSON.stringify({ name: 'ausschreibung-paket', private: true, type: 'module', version: JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version }, null, 2));

cpSync(join(root, 'scripts/paket-start.mjs'), join(ziel, 'start.mjs'));
writeFileSync(join(ziel, 'LIESMICH.txt'), [
  'Ausschreibung – Programmpaket',
  '',
  'Voraussetzung: Node.js (LTS) von https://nodejs.org',
  '',
  'Starten: In diesem Ordner Rechtsklick auf eine freie Stelle -> "Im Terminal öffnen", dann eingeben:',
  '',
  '    node start.mjs',
  '',
  'Mit mehreren Personen im Netzwerk:  node start.mjs --mehrbenutzer',
  '',
  'Die Daten liegen im Unterordner "daten". Bei einer neuen Version diesen Ordner in den neuen Programmordner kopieren.',
  '',
].join('\r\n'));

console.log('» ZIP erstellen …');
const dateien = {};
const sammeln = (abs, rel) => {
  for (const n of readdirSync(abs)) {
    const a = join(abs, n), r = rel ? `${rel}/${n}` : n;
    if (statSync(a).isDirectory()) sammeln(a, r); else dateien[`Ausschreibung/${r}`] = readFileSync(a);
  }
};
sammeln(ziel, '');
writeFileSync(join(root, 'paket', 'Ausschreibung.zip'), zipSync(dateien, { level: 6 }));
console.log(`✓ paket/Ausschreibung.zip (${Object.keys(dateien).length} Dateien)`);
