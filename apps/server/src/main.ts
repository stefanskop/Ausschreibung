import { join, resolve } from 'node:path';
import { buildApp } from './app.js';
import { BenutzerService } from './auth.js';
import { openDb } from './db.js';
import { PgLvRepository, PgProjektRepository } from './pg-repository.js';
import { FileBimRepository, PgBimRepository, type BimRepository } from './bim-repository.js';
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
let benutzer: BenutzerService | undefined;
let modus: string;
if (process.env.EINZELPLATZ === '1') {
  const fileRepo = new FileLvRepository(join(dataDir, 'lvs'));
  repo = fileRepo;
  projekte = new FileProjektRepository(join(dataDir, 'projekte.json'), fileRepo);
  bim = new FileBimRepository(join(dataDir, 'bim'));
  modus = `Einzelplatz (Dateiablage ${dataDir})`;
} else {
  const url = process.env.DATABASE_URL ?? `pglite:${join(dataDir, 'db')}`;
  const db = await openDb(url);
  repo = new PgLvRepository(db);
  projekte = new PgProjektRepository(db);
  bim = new PgBimRepository(db);
  benutzer = new BenutzerService(db);
  modus = url.startsWith('pglite:') ? `Mehrbenutzer (eingebettete Datenbank ${url.slice(7)})` : 'Mehrbenutzer (PostgreSQL)';
  if (process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORT && (await benutzer.anzahl()) === 0) {
    await benutzer.anlegen({ email: process.env.ADMIN_EMAIL, name: process.env.ADMIN_NAME ?? 'Administrator', rolle: 'admin', passwort: process.env.ADMIN_PASSWORT });
  }
}

const app = await buildApp({ repo, projekte, bim, benutzer, webDir, logger: true, secureCookies: process.env.SECURE_COOKIES === '1' });
await app.listen({ port, host });
app.log.info(`Betriebsart: ${modus}`);
