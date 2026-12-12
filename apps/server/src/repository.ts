/**
 * Speicherung der Leistungsverzeichnisse.
 *
 * Phase 1: Dateiablage (JSON je LV) – ohne Datenbank lauffähig, ideal für
 * Einzelplatz/Desktop. Phase 2 ergänzt eine PostgreSQL-Implementierung
 * derselben Schnittstelle für den Mehrbenutzer-Server.
 */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Leistungsverzeichnis } from '@ausschreibung/core';

export interface LvSummary {
  id: string;
  lvCode?: string;
  vorhaben?: string;
  lvBezeichnung?: string;
  quelle?: string;
  geaendertAm: string;
  version: number;
}

export interface StoredLv {
  lv: Leistungsverzeichnis;
  geaendertAm: string;
  /** Optimistische Sperre für gleichzeitiges Bearbeiten */
  version: number;
}

export class VersionConflictError extends Error {
  constructor(public current: number) {
    super(`Das LV wurde inzwischen von jemand anderem geändert (Version ${current}).`);
  }
}

export interface LvRepository {
  list(): Promise<LvSummary[]>;
  get(id: string): Promise<StoredLv | undefined>;
  /** Speichert; bei `expectedVersion` wird auf Konflikte geprüft. */
  save(lv: Leistungsverzeichnis, expectedVersion?: number): Promise<StoredLv>;
  delete(id: string): Promise<boolean>;
}

const SAFE_ID = /^[a-z0-9]+$/i;

export class FileLvRepository implements LvRepository {
  constructor(private dir: string) {}

  private path(id: string) {
    if (!SAFE_ID.test(id)) throw new Error('Ungültige ID');
    return join(this.dir, `${id}.json`);
  }

  async list(): Promise<LvSummary[]> {
    await mkdir(this.dir, { recursive: true });
    const files = (await readdir(this.dir)).filter((f) => f.endsWith('.json'));
    const out: LvSummary[] = [];
    for (const f of files) {
      const s = await this.get(f.slice(0, -5)).catch(() => undefined);
      if (!s) continue;
      out.push({
        id: s.lv.id,
        lvCode: s.lv.kenndaten.lvCode,
        vorhaben: s.lv.kenndaten.vorhaben,
        lvBezeichnung: s.lv.kenndaten.lvBezeichnung,
        quelle: s.lv.quelle?.dateiname,
        geaendertAm: s.geaendertAm,
        version: s.version,
      });
    }
    return out.sort((a, b) => b.geaendertAm.localeCompare(a.geaendertAm));
  }

  async get(id: string): Promise<StoredLv | undefined> {
    try {
      return JSON.parse(await readFile(this.path(id), 'utf8')) as StoredLv;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
  }

  async save(lv: Leistungsverzeichnis, expectedVersion?: number): Promise<StoredLv> {
    await mkdir(this.dir, { recursive: true });
    const current = await this.get(lv.id);
    if (current && expectedVersion !== undefined && current.version !== expectedVersion) {
      throw new VersionConflictError(current.version);
    }
    const stored: StoredLv = { lv, geaendertAm: new Date().toISOString(), version: (current?.version ?? 0) + 1 };
    const target = this.path(lv.id);
    const tmp = `${target}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(stored));
    await rename(tmp, target);
    return stored;
  }

  async delete(id: string): Promise<boolean> {
    const exists = await this.get(id);
    if (!exists) return false;
    await rm(this.path(id));
    return true;
  }
}
