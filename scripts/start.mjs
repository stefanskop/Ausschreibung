#!/usr/bin/env node
/**
 * Startet das Ausschreibungsprogramm für Tests ohne Entwicklerkenntnisse:
 * installiert bei Bedarf die Abhängigkeiten, baut die Oberfläche, startet den
 * Server und öffnet den Browser.
 *
 *   node scripts/start.mjs                 Einzelplatz (ohne Anmeldung)
 *   node scripts/start.mjs --mehrbenutzer  Mehrbenutzer im lokalen Netzwerk (mit Anmeldung)
 *
 * Unter Windows erledigen das start.bat bzw. start-mehrbenutzer.bat.
 */
import { spawn, spawnSync } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mehrbenutzer = process.argv.includes('--mehrbenutzer');
const port = Number(process.env.PORT ?? 3000);
const windows = process.platform === 'win32';
const PNPM = 'pnpm@10.28.0';

const [major] = process.versions.node.split('.').map(Number);
if (major < 22) {
  console.error(`\nNode.js ${process.versions.node} ist zu alt. Bitte die aktuelle LTS-Version von https://nodejs.org installieren.\n`);
  process.exit(1);
}

function pnpm(args, titel) {
  console.log(`\n» ${titel} …`);
  const r = spawnSync(windows ? 'npx.cmd' : 'npx', ['--yes', PNPM, ...args], { cwd: root, stdio: 'inherit', shell: windows });
  if (r.status !== 0) {
    console.error(`\nFehler bei: ${titel}. Bitte die Meldungen oben prüfen (Internetverbindung nötig für die Erstinstallation).`);
    process.exit(1);
  }
}

pnpm(['install', '--frozen-lockfile'], 'Programmteile installieren (beim ersten Mal einige Minuten)');
pnpm(['--filter', '@ausschreibung/web', 'build'], 'Oberfläche erstellen');

const env = { ...process.env, PORT: String(port), DATA_DIR: process.env.DATA_DIR ?? join(root, 'daten') };
if (mehrbenutzer) env.HOST ??= '0.0.0.0';
else env.EINZELPLATZ = '1';

console.log(`\n» Server starten (${mehrbenutzer ? 'Mehrbenutzer' : 'Einzelplatz'}) …`);
const server = spawn(process.execPath, [join(root, 'apps/server/node_modules/tsx/dist/cli.mjs'), 'src/main.ts'], {
  cwd: join(root, 'apps/server'), env, stdio: 'inherit',
});
server.on('exit', (code) => process.exit(code ?? 0));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => server.kill(s));

const url = `http://localhost:${port}/`;
for (let i = 0; i < 60; i++) {
  await new Promise((r) => setTimeout(r, 1000));
  try { if ((await fetch(url + 'api/auth/status')).ok) break; } catch { /* noch nicht bereit */ }
}
console.log('\n============================================================');
console.log(` Ausschreibung läuft: ${url}`);
if (mehrbenutzer) {
  for (const a of Object.values(networkInterfaces()).flat()) {
    if (a && a.family === 'IPv4' && !a.internal) console.log(` Für andere im Netzwerk: http://${a.address}:${port}/`);
  }
  console.log(' Beim ersten Aufruf legen Sie das Administrator-Konto an.');
}
console.log(` Daten werden gespeichert in: ${env.DATA_DIR}`);
console.log(' Zum Beenden dieses Fenster schließen (oder Strg+C).');
console.log('============================================================\n');
if (!process.env.KEIN_BROWSER) {
  const cmd = windows ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try { spawn(cmd[0], cmd[1], { stdio: 'ignore', detached: true }).on('error', () => {}).unref(); } catch { /* kein Browser */ }
}
