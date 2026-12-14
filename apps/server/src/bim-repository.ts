/**
 * Ablage der eingelesenen BIM-Modelle (Bauteile mit Mengen) getrennt vom LV,
 * damit das LV beim Bearbeiten klein bleibt.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { BimModell, BimNetz } from '@ausschreibung/core';
import type { Db } from './db.js';

export interface BimRepository {
  speichern(lvId: string, m: BimModell, netz?: BimNetz): Promise<void>;
  laden(lvId: string, modellId: string): Promise<BimModell | undefined>;
  /** Dreiecksnetz für die 3D-Ansicht als JSON-Text (fehlt bei älteren Modellen) */
  netz(lvId: string, modellId: string): Promise<string | undefined>;
  loeschen(lvId: string, modellId: string): Promise<boolean>;
  alleLoeschen(lvId: string): Promise<void>;
}

const SAFE_ID = /^[a-z0-9]+$/i;
const pruefen = (...ids: string[]) => { for (const id of ids) if (!SAFE_ID.test(id)) throw new Error('Ungültige ID'); };

export class FileBimRepository implements BimRepository {
  constructor(private dir: string) {}
  private pfad(lvId: string, id?: string) { pruefen(lvId, ...(id ? [id] : [])); return id ? join(this.dir, lvId, `${id}.json`) : join(this.dir, lvId); }

  private netzPfad(lvId: string, id: string) { pruefen(lvId, id); return join(this.dir, lvId, `${id}-netz.json`); }
  async speichern(lvId: string, m: BimModell, netz?: BimNetz) {
    await mkdir(this.pfad(lvId), { recursive: true });
    await writeFile(this.pfad(lvId, m.id), JSON.stringify(m));
    if (netz) await writeFile(this.netzPfad(lvId, m.id), JSON.stringify(netz));
  }
  async netz(lvId: string, id: string) {
    try { return await readFile(this.netzPfad(lvId, id), 'utf8'); } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
  }
  async laden(lvId: string, id: string) {
    try { return JSON.parse(await readFile(this.pfad(lvId, id), 'utf8')) as BimModell; } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
  }
  async loeschen(lvId: string, id: string) {
    const da = !!(await this.laden(lvId, id));
    await rm(this.pfad(lvId, id), { force: true });
    await rm(this.netzPfad(lvId, id), { force: true });
    return da;
  }
  async alleLoeschen(lvId: string) { await rm(this.pfad(lvId), { recursive: true, force: true }); }
}

export class PgBimRepository implements BimRepository {
  constructor(private db: Db) {}
  async speichern(lvId: string, m: BimModell, netz?: BimNetz) {
    await this.db.query(
      `INSERT INTO bim_modelle (id, lv_id, daten, netz) VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET daten = EXCLUDED.daten, netz = EXCLUDED.netz`, [m.id, lvId, JSON.stringify(m), netz ? JSON.stringify(netz) : null]);
  }
  async netz(lvId: string, id: string) {
    const r = await this.db.query<{ netz: string | null }>(`SELECT netz FROM bim_modelle WHERE id = $1 AND lv_id = $2`, [id, lvId]);
    return r[0]?.netz ?? undefined;
  }
  async laden(lvId: string, id: string) {
    const r = await this.db.query<{ daten: BimModell | string }>(`SELECT daten FROM bim_modelle WHERE id = $1 AND lv_id = $2`, [id, lvId]);
    const d = r[0]?.daten;
    return d === undefined ? undefined : typeof d === 'string' ? (JSON.parse(d) as BimModell) : d;
  }
  async loeschen(lvId: string, id: string) {
    const r = await this.db.query<{ id: string }>(`DELETE FROM bim_modelle WHERE id = $1 AND lv_id = $2 RETURNING id`, [id, lvId]);
    return r.length > 0;
  }
  async alleLoeschen(lvId: string) { await this.db.query(`DELETE FROM bim_modelle WHERE lv_id = $1`, [lvId]); }
}
