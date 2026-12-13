#!/usr/bin/env node
/**
 * Startdatei des fertigen Programmpakets.
 *   node start.mjs                 Einzelplatz (ohne Anmeldung)
 *   node start.mjs --mehrbenutzer  Mehrbenutzer im lokalen Netzwerk (mit Anmeldung)
 */
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const hier = dirname(fileURLToPath(import.meta.url));
const mehrbenutzer = process.argv.includes('--mehrbenutzer');
const port = Number(process.env.PORT ?? 3000);
const [major] = process.versions.node.split('.').map(Number);
if (major < 22) {
  console.error(`\nNode.js ${process.versions.node} ist zu alt. Bitte die aktuelle LTS-Version von https://nodejs.org installieren.\n`);
  process.exit(1);
}
process.env.PORT = String(port);
process.env.DATA_DIR ??= join(hier, 'daten');
process.env.WEB_DIR ??= join(hier, 'web');
if (mehrbenutzer) process.env.HOST ??= '0.0.0.0';
else process.env.EINZELPLATZ = '1';

console.log(`\n» Ausschreibung wird gestartet (${mehrbenutzer ? 'Mehrbenutzer' : 'Einzelplatz'}) …`);
await import('./server.mjs');

const url = `http://localhost:${port}/`;
console.log('\n============================================================');
console.log(` Ausschreibung läuft: ${url}`);
if (mehrbenutzer) {
  for (const a of Object.values(networkInterfaces()).flat()) {
    if (a && a.family === 'IPv4' && !a.internal) console.log(` Für andere im Netzwerk: http://${a.address}:${port}/`);
  }
  console.log(' Beim ersten Aufruf legen Sie das Administrator-Konto an.');
}
console.log(` Daten: ${process.env.DATA_DIR}`);
console.log(' Zum Beenden dieses Fenster schließen (oder Strg+C).');
console.log('============================================================\n');
if (!process.env.KEIN_BROWSER) {
  const cmd = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* kein Browser */ }
}
