/**
 * Speicherung der Leistungsverzeichnisse.
 *
 * Phase 1: Dateiablage (JSON je LV) – ohne Datenbank lauffähig, ideal für
 * Einzelplatz/Desktop. Phase 2 ergänzt eine PostgreSQL-Implementierung
 * derselben Schnittstelle für den Mehrbenutzer-Server.
 */
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Bautagebuch, Kostenplan, Leistungsverzeichnis, Projektkonto, Projektpartner } from '@ausschreibung/core';

export interface LvSummary {
  id: string;
  lvCode?: string;
  vorhaben?: string;
  lvBezeichnung?: string;
  quelle?: string;
  art: Leistungsverzeichnis['art'];
  projektId?: string;
  mandantId?: string;
  externeId?: string;
  /** Auftrags-LV: Ausschreibungs-LV, aus dem es erstellt wurde */
  ausschreibungId?: string;
  /** Auftrags-LV aus einer Teilvergabe: beauftragte Leistungsgruppen */
  auftragLgs?: string[];
  /** Auftrags-LV: beauftragter Bieter der Ausschreibung */
  auftragBieterId?: string;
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
  /** Nur LVs dieses Projekts; '' = ohne Projekt */
  projektId?: string;
  /** Nur LVs mit dieser externen Kennung */
  externeId?: string;
}

export interface Projekt {
  id: string;
  nummer?: string;
  name: string;
  bauherr?: string;
  ort?: string;
  beschreibung?: string;
  /** Kennung in einem verbundenen Fremdprogramm (z.B. Projektmanagement) */
  externeId?: string;
  erstelltAm: string;
  /** Mandant (getrennter Datenbereich); ohne = für Benutzer ohne Mandant */
  mandantId?: string;
  /** Kostenplan nach ÖNORM B 1801-1 */
  kostenplan?: Kostenplan;
  /** Projektmodule (Bautagebuch, Projektpartner, Projektkonto), in der DB gemeinsam gespeichert */
  bautagebuch?: Bautagebuch;
  partner?: Projektpartner;
  konto?: Projektkonto;
}

/** Namen der Projektmodule, die über /api/projekte/:id/modul/:name gespeichert werden */
export const PROJEKT_MODULE = ['bautagebuch', 'partner', 'konto'] as const;
export type ProjektModul = (typeof PROJEKT_MODULE)[number];

export interface ProjektRepository {
  list(): Promise<Projekt[]>;
  get(id: string): Promise<Projekt | undefined>;
  save(p: Projekt): Promise<Projekt>;
  /** Entfernt das Projekt; zugeordnete LVs bleiben ohne Projekt erhalten. */
  remove(id: string): Promise<boolean>;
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
    projektId: s.lv.projektId,
    mandantId: s.lv.mandantId,
    externeId: s.lv.externeId,
    ausschreibungId: s.lv.ausschreibungId,
    auftragLgs: s.lv.auftragLgs,
    auftragBieterId: s.lv.auftragBieterId,
    geaendertAm: s.geaendertAm,
    geaendertVon: s.geaendertVon,
    version: s.version,
  };
}

export function matches(lv: Pick<Leistungsverzeichnis, 'art' | 'projektId' | 'externeId'>, f: ListFilter = {}): boolean {
  const art = lv.art;
  if (f.externeId !== undefined && lv.externeId !== f.externeId) return false;
  if (f.projektId !== undefined && (lv.projektId ?? '') !== f.projektId) return false;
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
      if (!s || !matches(s.lv, filter)) continue;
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

export class FileProjektRepository implements ProjektRepository {
  constructor(private file: string, private lvs: FileLvRepository) {}

  private async all(): Promise<Projekt[]> {
    try {
      return JSON.parse(await readFile(this.file, 'utf8')) as Projekt[];
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  private async write(list: Projekt[]) {
    await mkdir(join(this.file, '..'), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    await writeFile(tmp, JSON.stringify(list, null, 1));
    await rename(tmp, this.file);
  }

  async list() {
    return (await this.all()).sort((a, b) => (a.nummer ?? a.name).localeCompare(b.nummer ?? b.name));
  }

  async get(id: string) {
    return (await this.all()).find((p) => p.id === id);
  }

  async save(p: Projekt) {
    const list = (await this.all()).filter((x) => x.id !== p.id);
    list.push(p);
    await this.write(list);
    return p;
  }

  async remove(id: string) {
    const list = await this.all();
    if (!list.some((p) => p.id === id)) return false;
    await this.write(list.filter((p) => p.id !== id));
    for (const s of await this.lvs.list({ projektId: id })) {
      const stored = await this.lvs.get(s.id);
      if (stored) { stored.lv.projektId = undefined; await this.lvs.save(stored.lv); }
    }
    return true;
  }
}
