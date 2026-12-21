/**
 * Datenbankzugriff: PostgreSQL (Mehrbenutzer-Server) oder eingebettetes
 * PGlite (gleiche SQL-Syntax, läuft ohne separaten Datenbankserver –
 * für Einzelplatz, Desktop-App und Tests).
 */
import type { PGlite } from '@electric-sql/pglite';
import type { Pool } from 'pg';

export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  /** Führt `fn` in einer Transaktion aus. */
  tx<R>(fn: (db: Db) => Promise<R>): Promise<R>;
  close(): Promise<void>;
}

export async function openDb(url: string): Promise<Db> {
  const db = url.startsWith('pglite:') || url === 'memory' ? await openPglite(url) : await openPg(url);
  await migrate(db);
  return db;
}

async function openPg(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const pool: Pool = new pg.Pool({ connectionString: url });
  const wrap = (q: { query: Pool['query'] }): Omit<Db, 'tx' | 'close'> => ({
    query: async (sql, params) => (await q.query(sql, params as unknown[])).rows,
  });
  return {
    ...wrap(pool),
    tx: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query('BEGIN');
        const r = await fn({
          ...wrap(client as unknown as Pool),
          tx: () => { throw new Error('Verschachtelte Transaktionen werden nicht unterstützt'); },
          close: async () => {},
        });
        await client.query('COMMIT');
        return r;
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

async function openPglite(url: string): Promise<Db> {
  const { PGlite } = await import('@electric-sql/pglite');
  const dir = url === 'memory' || url === 'pglite:memory' ? undefined : url.slice('pglite:'.length);
  if (dir) {
    const { mkdirSync } = await import('node:fs');
    const { dirname } = await import('node:path');
    mkdirSync(dirname(dir), { recursive: true });
  }
  const pg: PGlite = dir ? new PGlite(dir) : new PGlite();
  // PGlite verarbeitet Anfragen nacheinander; Transaktionen über pg.transaction
  const db: Db = {
    query: async (sql, params) => (await pg.query(sql, params as unknown[])).rows as never,
    tx: (fn) =>
      pg.transaction(async (t) =>
        fn({
          query: async (sql, params) => (await t.query(sql, params as unknown[])).rows as never,
          tx: () => { throw new Error('Verschachtelte Transaktionen werden nicht unterstützt'); },
          close: async () => {},
        }),
      ),
    close: () => pg.close(),
  };
  return db;
}

/** Schema-Migrationen, fortlaufend nummeriert. Nie bestehende Einträge ändern! */
const MIGRATIONS: string[] = [
  `CREATE TABLE benutzer (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL,
     rolle TEXT NOT NULL CHECK (rolle IN ('admin', 'bearbeiter', 'leser')),
     passwort_hash TEXT NOT NULL,
     aktiv BOOLEAN NOT NULL DEFAULT TRUE,
     erstellt_am TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE TABLE sitzungen (
     token_hash TEXT PRIMARY KEY,
     benutzer_id TEXT NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
     ablauf TIMESTAMPTZ NOT NULL
   );
   CREATE TABLE lvs (
     id TEXT PRIMARY KEY,
     art TEXT NOT NULL,
     lv_code TEXT,
     vorhaben TEXT,
     lv_bezeichnung TEXT,
     quelle TEXT,
     daten JSONB NOT NULL,
     version INTEGER NOT NULL,
     geaendert_am TIMESTAMPTZ NOT NULL DEFAULT now(),
     geaendert_von TEXT REFERENCES benutzer(id) ON DELETE SET NULL
   );
   CREATE INDEX lvs_art ON lvs (art);
   CREATE TABLE lv_protokoll (
     id BIGSERIAL PRIMARY KEY,
     lv_id TEXT NOT NULL,
     version INTEGER NOT NULL,
     aktion TEXT NOT NULL,
     benutzer_id TEXT REFERENCES benutzer(id) ON DELETE SET NULL,
     zeitpunkt TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   CREATE INDEX lv_protokoll_lv ON lv_protokoll (lv_id, id);`,
  `CREATE TABLE projekte (
     id TEXT PRIMARY KEY,
     nummer TEXT,
     name TEXT NOT NULL,
     bauherr TEXT,
     ort TEXT,
     beschreibung TEXT,
     erstellt_am TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   ALTER TABLE lvs ADD COLUMN projekt_id TEXT REFERENCES projekte(id) ON DELETE SET NULL;
   CREATE INDEX lvs_projekt ON lvs (projekt_id);`,
  `ALTER TABLE projekte ADD COLUMN kostenplan JSONB;`,
  `CREATE TABLE mandanten (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL UNIQUE,
     erstellt_am TIMESTAMPTZ NOT NULL DEFAULT now()
   );
   ALTER TABLE benutzer ADD COLUMN mandant_id TEXT REFERENCES mandanten(id) ON DELETE RESTRICT;
   ALTER TABLE projekte ADD COLUMN mandant_id TEXT REFERENCES mandanten(id) ON DELETE RESTRICT;
   ALTER TABLE lvs ADD COLUMN mandant_id TEXT REFERENCES mandanten(id) ON DELETE RESTRICT;
   CREATE INDEX lvs_mandant ON lvs (mandant_id);`,
  `ALTER TABLE projekte ADD COLUMN module JSONB;`,
  `CREATE TABLE bim_modelle (
     id TEXT PRIMARY KEY,
     lv_id TEXT NOT NULL REFERENCES lvs(id) ON DELETE CASCADE,
     daten JSONB NOT NULL
   );
   CREATE INDEX bim_modelle_lv ON bim_modelle (lv_id);`,
  `ALTER TABLE lvs ADD COLUMN externe_id TEXT;
   CREATE INDEX lvs_externe_id ON lvs (externe_id);
   ALTER TABLE projekte ADD COLUMN externe_id TEXT;
   CREATE INDEX projekte_externe_id ON projekte (externe_id);
   CREATE TABLE api_schluessel (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     token_hash TEXT NOT NULL UNIQUE,
     praefix TEXT NOT NULL,
     benutzer_id TEXT NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
     rolle TEXT NOT NULL CHECK (rolle IN ('admin', 'bearbeiter', 'leser')),
     erstellt_am TIMESTAMPTZ NOT NULL DEFAULT now(),
     zuletzt_genutzt TIMESTAMPTZ
   );
   CREATE TABLE webhooks (
     id TEXT PRIMARY KEY,
     url TEXT NOT NULL,
     ereignisse JSONB NOT NULL,
     geheimnis TEXT NOT NULL,
     aktiv BOOLEAN NOT NULL DEFAULT TRUE,
     beschreibung TEXT,
     mandant_id TEXT REFERENCES mandanten(id) ON DELETE CASCADE,
     erstellt_am TIMESTAMPTZ NOT NULL DEFAULT now(),
     letzter_versand TIMESTAMPTZ,
     letzter_status TEXT
   );`,
  `CREATE TABLE stammdaten (
     art TEXT NOT NULL,
     id TEXT NOT NULL,
     mandant_id TEXT REFERENCES mandanten(id) ON DELETE CASCADE,
     daten JSONB NOT NULL,
     geaendert_am TIMESTAMPTZ NOT NULL DEFAULT now(),
     PRIMARY KEY (art, id)
   );`,
  `ALTER TABLE bim_modelle ADD COLUMN netz TEXT;`,
  // Einmal-Links zum Festlegen bzw. Zurücksetzen des Passworts (nur als Hash gespeichert)
  `CREATE TABLE passwort_links (
     token_hash TEXT PRIMARY KEY,
     benutzer_id TEXT NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
     zweck TEXT NOT NULL,
     ablauf TIMESTAMPTZ NOT NULL
   );`,
  // Rechte je Projekt: beschränkte Benutzer sehen nur freigegebene Projekte
  `ALTER TABLE benutzer ADD COLUMN projekte_beschraenkt BOOLEAN NOT NULL DEFAULT false;
   CREATE TABLE projekt_rechte (
     benutzer_id TEXT NOT NULL REFERENCES benutzer(id) ON DELETE CASCADE,
     projekt_id TEXT NOT NULL,
     rolle TEXT NOT NULL,
     PRIMARY KEY (benutzer_id, projekt_id)
   );`,
];

async function migrate(db: Db): Promise<void> {
  await db.query(`CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)`);
  const rows = await db.query<{ version: number }>(`SELECT version FROM schema_version`);
  let current = rows[0]?.version ?? 0;
  if (!rows.length) await db.query(`INSERT INTO schema_version VALUES (0)`);
  for (; current < MIGRATIONS.length; current++) {
    const sql = MIGRATIONS[current]!;
    await db.tx(async (t) => {
      for (const stmt of sql.split(/;\s*\n/).map((x) => x.trim()).filter(Boolean)) await t.query(stmt);
      await t.query(`UPDATE schema_version SET version = $1`, [current + 1]);
    });
  }
}
