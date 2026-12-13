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
  art: Leistungsverzeichnis['art'];
  geaendertAm: string;
  geaendertVon?: string;
  version: number;
}

export interface StoredLv {
  lv: Leistungsverzeichnis;
  geaendertAm: string;
  /** Name des Benutzers, der zuletzt gespeichert hat */
  geaendertVon?: string;
  /** Optimistische Sperre für gleichzeitiges Bearbeiten */
  version: number;
}

export interface ListFilter {
  /** Nur LVs einer bestimmten Art (z.B. 'leistungsbuch') */
  art?: Leistungsverzeichnis['art'];
  /** Leistungsbücher ausschließen (Standard bei der LV-Übersicht) */
  ohneLeistungsbuecher?: boolean;
}

export interface Bearbeiter {
  id: string;
  name: string;
}

export function summarize(s: StoredLv): LvSummary {
  return {
    id: s.lv.id,
    lvCode: s.lv.kenndaten.lvCode,
    vorhaben: s.lv.kenndaten.vorhaben,
    lvBezeichnung: s.lv.kenndaten.lvBezeichnung,
    quelle: s.lv.quelle?.dateiname,
    art: s.lv.art,
    geaendertAm: s.geaendertAm,
    geaendertVon: s.geaendertVon,
    version: s.version,
  };
}

export function matches(art: Leistungsverzeichnis['art'], f: ListFilter = {}): boolean {
  if (f.art && art !== f.art) return false;
  if (f.ohneLeistungsbuecher && art === 'leistungsbuch') return false;
  return true;
}

export class VersionConflictError extends Error {
  constructor(public current: number) {
    super(`Das LV wurde inzwischen von jemand anderem geändert (Version ${current}).`);
  }
}

export interface LvRepository {
  list(filter?: ListFilter): Promise<LvSummary[]>;
  get(id: string): Promise<StoredLv | undefined>;
  /** Speichert; bei `expectedVersion` wird auf Konflikte geprüft. */
  save(lv: Leistungsverzeichnis, expectedVersion?: number, von?: Bearbeiter): Promise<StoredLv>;
  delete(id: string): Promise<boolean>;
}

const SAFE_ID = /^[a-z0-9]+$/i;

export class FileLvRepository implements LvRepository {
  constructor(private dir: string) {}

  private path(id: string) {
    if (!SAFE_ID.test(id)) throw new Error('Ungültige ID');
    return join(this.dir, `${id}.json`);
  }

  async list(filter: ListFilter = {}): Promise<LvSummary[]> {
    await mkdir(this.dir, { recursive: true });
    const files = (await readdir(this.dir)).filter((f) => f.endsWith('.json'));
    const out: LvSummary[] = [];
    for (const f of files) {
      const s = await this.get(f.slice(0, -5)).catch(() => undefined);
      if (!s || !matches(s.lv.art, filter)) continue;
      out.push(summarize(s));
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

  async save(lv: Leistungsverzeichnis, expectedVersion?: number, von?: Bearbeiter): Promise<StoredLv> {
    await mkdir(this.dir, { recursive: true });
    const current = await this.get(lv.id);
    if (current && expectedVersion !== undefined && current.version !== expectedVersion) {
      throw new VersionConflictError(current.version);
    }
    const stored: StoredLv = {
      lv,
      geaendertAm: new Date().toISOString(),
      geaendertVon: von?.name,
      version: (current?.version ?? 0) + 1,
    };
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
