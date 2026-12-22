/**
 * Ablage der Stammdaten (Preislisten, Betriebsmittel, Lieferanten, Bauelemente) als JSON-Dokumente je Art.
 */
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { StammdatenArt } from '@ausschreibung/core';
import type { Db } from './db.js';

export const STAMMDATEN_ARTEN: StammdatenArt[] = ['preisliste', 'betriebsmittel', 'lieferant', 'bauelement', 'lohntafel', 'k3satz', 'preisindex'];

export interface StammdatenDokument { id: string; mandantId?: string; [k: string]: unknown }

export interface StammdatenRepository {
  liste(art: StammdatenArt): Promise<StammdatenDokument[]>;
  get(art: StammdatenArt, id: string): Promise<StammdatenDokument | undefined>;
  speichern(art: StammdatenArt, d: StammdatenDokument): Promise<void>;
  loeschen(art: StammdatenArt, id: string): Promise<boolean>;
}

const sicher = (id: string) => id.replace(/[^\w-]/g, '_');

export class FileStammdatenRepository implements StammdatenRepository {
  constructor(private dir: string) {}
  private pfad(art: StammdatenArt, id?: string) { return id ? join(this.dir, art, `${sicher(id)}.json`) : join(this.dir, art); }
  async liste(art: StammdatenArt) {
    let namen: string[] = [];
    try { namen = (await readdir(this.pfad(art))).filter((n) => n.endsWith('.json')); } catch { return []; }
    const out: StammdatenDokument[] = [];
    for (const n of namen) { try { out.push(JSON.parse(await readFile(join(this.pfad(art), n), 'utf8'))); } catch { /* defekte Datei überspringen */ } }
    return out;
  }
  async get(art: StammdatenArt, id: string) {
    try { return JSON.parse(await readFile(this.pfad(art, id), 'utf8')) as StammdatenDokument; } catch { return undefined; }
  }
  async speichern(art: StammdatenArt, d: StammdatenDokument) {
    await mkdir(this.pfad(art), { recursive: true });
    await writeFile(this.pfad(art, d.id), JSON.stringify(d));
  }
  async loeschen(art: StammdatenArt, id: string) {
    try { await rm(this.pfad(art, id)); return true; } catch { return false; }
  }
}

export class PgStammdatenRepository implements StammdatenRepository {
  constructor(private db: Db) {}
  async liste(art: StammdatenArt) {
    return (await this.db.query<{ daten: StammdatenDokument | string }>(`SELECT daten FROM stammdaten WHERE art = $1 ORDER BY geaendert_am`, [art]))
      .map((r) => (typeof r.daten === 'string' ? JSON.parse(r.daten) : r.daten));
  }
  async get(art: StammdatenArt, id: string) {
    const r = (await this.db.query<{ daten: StammdatenDokument | string }>(`SELECT daten FROM stammdaten WHERE art = $1 AND id = $2`, [art, id]))[0];
    return r ? (typeof r.daten === 'string' ? JSON.parse(r.daten) : r.daten) : undefined;
  }
  async speichern(art: StammdatenArt, d: StammdatenDokument) {
    await this.db.query(
      `INSERT INTO stammdaten (art, id, mandant_id, daten, geaendert_am) VALUES ($1, $2, $3, $4::jsonb, now())
       ON CONFLICT (art, id) DO UPDATE SET mandant_id = $3, daten = $4::jsonb, geaendert_am = now()`,
      [art, d.id, d.mandantId ?? null, JSON.stringify(d)]);
  }
  async loeschen(art: StammdatenArt, id: string) {
    return (await this.db.query(`DELETE FROM stammdaten WHERE art = $1 AND id = $2 RETURNING id`, [art, id])).length > 0;
  }
}
