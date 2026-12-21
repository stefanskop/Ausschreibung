import { join, resolve } from 'node:path';
import { buildApp } from './app.js';
import { BenutzerService } from './auth.js';
import { openDb, type Db } from './db.js';
import { PgLvRepository, PgProjektRepository } from './pg-repository.js';
import { FileBimRepository, PgBimRepository, type BimRepository } from './bim-repository.js';
import { FileStammdatenRepository, PgStammdatenRepository, type StammdatenRepository } from './stammdaten-repository.js';
import { FileWebhookRepository, PgWebhookRepository, type WebhookRepository } from './webhooks.js';
import { PmVerbindung } from './pm.js';
import { mailerAusUmgebung } from './mail.js';
import { FileLvRepository, FileProjektRepository, type LvRepository, type ProjektRepository } from './repository.js';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '127.0.0.1';
const dataDir = resolve(process.env.DATA_DIR ?? 'data');
const webDir = resolve(process.env.WEB_DIR ?? '../web/dist');

/**
 * Betriebsarten:
 *  - DATABASE_URL=postgres://…   Mehrbenutzer-Server mit PostgreSQL
 *  - (Standard)                  Mehrbenutzer mit eingebetteter Datenbank (PGlite) in DATA_DIR/db
 *  - EINZELPLATZ=1               Dateiablage ohne Anmeldung
 */
let repo: LvRepository;
let projekte: ProjektRepository;
let bim: BimRepository;
let webhooks: WebhookRepository;
let stammdaten: StammdatenRepository;
let benutzer: BenutzerService | undefined;
let modus: string;
let db: Db | undefined;
if (process.env.EINZELPLATZ === '1') {
  const fileRepo = new FileLvRepository(join(dataDir, 'lvs'));
  repo = fileRepo;
  projekte = new FileProjektRepository(join(dataDir, 'projekte.json'), fileRepo);
  bim = new FileBimRepository(join(dataDir, 'bim'));
  webhooks = new FileWebhookRepository(join(dataDir, 'webhooks.json'));
  stammdaten = new FileStammdatenRepository(join(dataDir, 'stammdaten'));
  modus = `Einzelplatz (Dateiablage ${dataDir})`;
} else {
  const url = process.env.DATABASE_URL ?? `pglite:${join(dataDir, 'db')}`;
  db = await openDb(url);
  repo = new PgLvRepository(db);
  projekte = new PgProjektRepository(db);
  bim = new PgBimRepository(db);
  webhooks = new PgWebhookRepository(db);
  stammdaten = new PgStammdatenRepository(db);
  benutzer = new BenutzerService(db);
  modus = url.startsWith('pglite:') ? `Mehrbenutzer (eingebettete Datenbank ${url.slice(7)})` : 'Mehrbenutzer (PostgreSQL)';
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORT && (await benutzer.anzahl()) === 0) {
    await benutzer.anlegen({ email: process.env.ADMIN_EMAIL, name: process.env.ADMIN_NAME ?? 'Administrator', rolle: 'admin', passwort: process.env.ADMIN_PASSWORT });
  }
}

/**
 * Anbindung an das Projektmanagement:
 *  PM_URL     Adresse vom Server aus, z.B. http://protokollwesen:8080 (im selben Docker-Netz)
 *  PM_ORIGIN  Adresse im Browser, z.B. https://protokoll.firma.at (Standard: wie PM_URL)
 */
const pm = process.env.PM_URL ? new PmVerbindung(process.env.PM_URL, process.env.PM_ORIGIN ?? process.env.PM_URL) : undefined;
const sameSite = (['strict', 'lax', 'none'] as const).find((s) => s === process.env.COOKIE_SAMESITE);

const app = await buildApp({ mailer: mailerAusUmgebung(), oeffentlicheUrl: process.env.OEFFENTLICHE_URL, repo, projekte, bim, webhooks, stammdaten, pm, cookieSameSite: sameSite, einbettenErlaubt: process.env.EINBETTEN_ERLAUBT, benutzer, webDir, fibuDatei: resolve(process.env.FIBU_DATEI ?? join(dataDir, 'fibu', 'Rechnungen.xml')), logger: true, secureCookies: process.env.SECURE_COOKIES === '1' });
await app.listen({ port, host });

/**
 * Sauber beenden bei SIGTERM/SIGINT (docker stop, Synology Container Manager „Stoppen“).
 * Als PID 1 im Container ignoriert Node diese Signale sonst – der Container ließe sich nur per Kill beenden.
 * Offene Verbindungen (Live-Zusammenarbeit) werden getrennt; nach 8 Sekunden wird hart beendet.
 */
let beendet = false;
const beenden = (signal: string) => {
  if (beendet) return;
  beendet = true;
  app.log.info(`${signal} empfangen – Server wird beendet`);
  setTimeout(() => process.exit(0), 8000).unref();
  app.server.closeAllConnections?.();
  app.close()
    .then(() => db?.close())
    .catch((e) => app.log.error(e))
    .finally(() => process.exit(0));
};
process.on('SIGTERM', () => beenden('SIGTERM'));
process.on('SIGINT', () => beenden('SIGINT'));
app.log.info(`Betriebsart: ${modus}`);
if (pm) app.log.info(`Projektmanagement: ${pm.url} (Browser: ${pm.origins.join(', ')})`);
