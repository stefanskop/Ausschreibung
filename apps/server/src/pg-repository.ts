/**
 * LV-Speicherung in PostgreSQL/PGlite. Das LV liegt als JSONB-Dokument vor,
 * Kopfdaten zusätzlich als Spalten für Übersicht und Suche.
 */
import type { Kostenplan, Leistungsverzeichnis } from '@ausschreibung/core';
import type { Db } from './db.js';
import {
  PROJEKT_MODULE,
  VersionConflictError,
  type Bearbeiter,
  type ListFilter,
  type LvRepository,
  type LvSummary,
  type Projekt,
  type ProjektRepository,
  type StoredLv,
} from './repository.js';

interface Row {
  id: string;
  art: Leistungsverzeichnis['art'];
  lv_code: string | null;
  vorhaben: string | null;
  lv_bezeichnung: string | null;
  quelle: string | null;
  projekt_id?: string | null;
  mandant_id?: string | null;
  externe_id?: string | null;
  daten?: Leistungsverzeichnis | string;
  version: number;
  geaendert_am: Date | string;
  geaendert_von_name: string | null;
  ausschreibung_id?: string | null;
  auftrag_lgs?: string | null;
  auftrag_bieter_id?: string | null;
}

const iso = (d: Date | string) => (d instanceof Date ? d.toISOString() : new Date(d).toISOString());

export class PgLvRepository implements LvRepository {
  constructor(private db: Db) {}

  async list(filter: ListFilter = {}): Promise<LvSummary[]> {
    const where: string[] = [];
    const params: unknown[] = [];
    if (filter.art) { params.push(filter.art); where.push(`l.art = $${params.length}`); }
    if (filter.ohneLeistungsbuecher) where.push(`l.art <> 'leistungsbuch'`);
    if (filter.projektId === '') where.push('l.projekt_id IS NULL');
    else if (filter.projektId !== undefined) { params.push(filter.projektId); where.push(`l.projekt_id = $${params.length}`); }
    if (filter.externeId !== undefined) { params.push(filter.externeId); where.push(`l.externe_id = $${params.length}`); }
    const rows = await this.db.query<Row>(
      `SELECT l.id, l.art, l.lv_code, l.vorhaben, l.lv_bezeichnung, l.quelle, l.projekt_id, l.mandant_id, l.externe_id, l.version, l.geaendert_am,
              l.daten->>'ausschreibungId' AS ausschreibung_id, l.daten->>'auftragLgs' AS auftrag_lgs, l.daten->>'auftragBieterId' AS auftrag_bieter_id, b.name AS geaendert_von_name
         FROM lvs l LEFT JOIN benutzer b ON b.id = l.geaendert_von
        ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
        ORDER BY l.geaendert_am DESC`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      art: r.art,
      lvCode: r.lv_code ?? undefined,
      vorhaben: r.vorhaben ?? undefined,
      lvBezeichnung: r.lv_bezeichnung ?? undefined,
      quelle: r.quelle ?? undefined,
      projektId: r.projekt_id ?? undefined,
      mandantId: r.mandant_id ?? undefined,
      externeId: r.externe_id ?? undefined,
      ausschreibungId: r.ausschreibung_id ?? undefined,
      auftragBieterId: r.auftrag_bieter_id ?? undefined,
      auftragLgs: r.auftrag_lgs ? (JSON.parse(r.auftrag_lgs) as string[]) : undefined,
      geaendertAm: iso(r.geaendert_am),
      geaendertVon: r.geaendert_von_name ?? undefined,
      version: r.version,
    }));
  }

  async get(id: string): Promise<StoredLv | undefined> {
    const [r] = await this.db.query<Row>(
      `SELECT l.daten, l.projekt_id, l.mandant_id, l.version, l.geaendert_am, b.name AS geaendert_von_name
         FROM lvs l LEFT JOIN benutzer b ON b.id = l.geaendert_von WHERE l.id = $1`,
      [id],
    );
    if (!r) return undefined;
    const lv: Leistungsverzeichnis = typeof r.daten === 'string' ? JSON.parse(r.daten) : (r.daten as Leistungsverzeichnis);
    // Die Spalte ist maßgeblich (z.B. nachdem ein Projekt entfernt wurde)
    lv.projektId = r.projekt_id ?? undefined;
    lv.mandantId = r.mandant_id ?? undefined;
    return {
      lv,
      version: r.version,
      geaendertAm: iso(r.geaendert_am),
      geaendertVon: r.geaendert_von_name ?? undefined,
    };
  }

  async save(lv: Leistungsverzeichnis, expectedVersion?: number, von?: Bearbeiter): Promise<StoredLv> {
    return this.db.tx(async (t) => {
      const [cur] = await t.query<{ version: number }>(`SELECT version FROM lvs WHERE id = $1 FOR UPDATE`, [lv.id]);
      if (cur && expectedVersion !== undefined && cur.version !== expectedVersion) {
        throw new VersionConflictError(cur.version);
      }
      const version = (cur?.version ?? 0) + 1;
      const params = [lv.id, lv.art, lv.kenndaten.lvCode ?? null, lv.kenndaten.vorhaben ?? null,
        lv.kenndaten.lvBezeichnung ?? null, lv.quelle?.dateiname ?? null, JSON.stringify(lv), version, von?.id ?? null,
        lv.projektId || null, lv.mandantId || null, lv.externeId || null];
      const [row] = await t.query<{ geaendert_am: Date | string }>(
        `INSERT INTO lvs (id, art, lv_code, vorhaben, lv_bezeichnung, quelle, daten, version, geaendert_von, projekt_id, mandant_id, externe_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12)
         ON CONFLICT (id) DO UPDATE SET art = $2, lv_code = $3, vorhaben = $4, lv_bezeichnung = $5, quelle = $6,
           daten = $7::jsonb, version = $8, geaendert_von = $9, projekt_id = $10, mandant_id = $11, externe_id = $12, geaendert_am = now()
         RETURNING geaendert_am`,
        params,
      );
      await t.query(`INSERT INTO lv_protokoll (lv_id, version, aktion, benutzer_id) VALUES ($1, $2, $3, $4)`,
        [lv.id, version, cur ? 'gespeichert' : 'angelegt', von?.id ?? null]);
      return { lv, version, geaendertAm: iso(row!.geaendert_am), geaendertVon: von?.name };
    });
  }

  async delete(id: string): Promise<boolean> {
    const rows = await this.db.query(`DELETE FROM lvs WHERE id = $1 RETURNING id`, [id]);
    if (rows.length) await this.db.query(`INSERT INTO lv_protokoll (lv_id, version, aktion) VALUES ($1, 0, 'gelöscht')`, [id]);
    return rows.length > 0;
  }

  async protokoll(id: string) {
    return this.db.query<{ version: number; aktion: string; zeitpunkt: string; name: string | null }>(
      `SELECT p.version, p.aktion, p.zeitpunkt, b.name FROM lv_protokoll p LEFT JOIN benutzer b ON b.id = p.benutzer_id
        WHERE p.lv_id = $1 ORDER BY p.id DESC LIMIT 200`,
      [id],
    );
  }
}

interface ProjektRow {
  id: string;
  nummer: string | null;
  name: string;
  bauherr: string | null;
  ort: string | null;
  beschreibung: string | null;
  externe_id?: string | null;
  erstellt_am: Date | string;
  kostenplan: Kostenplan | string | null;
  mandant_id?: string | null;
  module?: Record<string, unknown> | string | null;
}

const moduleJson = (p: Projekt) => {
  const m = Object.fromEntries(PROJEKT_MODULE.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]));
  return Object.keys(m).length ? JSON.stringify(m) : null;
};

const projekt = (r: ProjektRow): Projekt => ({
  id: r.id,
  nummer: r.nummer ?? undefined,
  name: r.name,
  bauherr: r.bauherr ?? undefined,
  ort: r.ort ?? undefined,
  beschreibung: r.beschreibung ?? undefined,
  externeId: r.externe_id ?? undefined,
  erstelltAm: iso(r.erstellt_am),
  mandantId: r.mandant_id ?? undefined,
  ...(r.module == null ? {} : typeof r.module === 'string' ? JSON.parse(r.module) : r.module),
  kostenplan: r.kostenplan == null ? undefined : typeof r.kostenplan === 'string' ? JSON.parse(r.kostenplan) : r.kostenplan,
});

export class PgProjektRepository implements ProjektRepository {
  constructor(private db: Db) {}

  async list() {
    return (await this.db.query<ProjektRow>(`SELECT * FROM projekte ORDER BY coalesce(nummer, name), name`)).map(projekt);
  }

  async get(id: string) {
    const [r] = await this.db.query<ProjektRow>(`SELECT * FROM projekte WHERE id = $1`, [id]);
    return r && projekt(r);
  }

  async save(p: Projekt) {
    const [r] = await this.db.query<ProjektRow>(
      `INSERT INTO projekte (id, nummer, name, bauherr, ort, beschreibung, kostenplan, mandant_id, module, externe_id) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9::jsonb, $10)
       ON CONFLICT (id) DO UPDATE SET nummer = $2, name = $3, bauherr = $4, ort = $5, beschreibung = $6, kostenplan = $7::jsonb, mandant_id = $8, module = $9::jsonb, externe_id = $10
       RETURNING *`,
      [p.id, p.nummer ?? null, p.name, p.bauherr ?? null, p.ort ?? null, p.beschreibung ?? null, p.kostenplan ? JSON.stringify(p.kostenplan) : null, p.mandantId ?? null, moduleJson(p), p.externeId ?? null],
    );
    return projekt(r!);
  }

  async remove(id: string) {
    return (await this.db.query(`DELETE FROM projekte WHERE id = $1 RETURNING id`, [id])).length > 0;
  }
}
